import logging
from django.conf import settings
from django.core.cache import cache
from .models import DriverProfile, DeliveryTrip
from apps.orders.models import Order
from apps.notifications.services import publish_centrifugo_event
from apps.restaurants.models import haversine_distance_km

logger = logging.getLogger(__name__)

_REDIS_CLIENT = None


def get_redis_client():
    global _REDIS_CLIENT
    if _REDIS_CLIENT is not None:
        return _REDIS_CLIENT
    try:
        import redis
        pool = redis.ConnectionPool.from_url(
            settings.REDIS_URL,
            max_connections=32,
            socket_connect_timeout=2,
            socket_timeout=2,
            retry_on_timeout=True,
        )
        _REDIS_CLIENT = redis.Redis(connection_pool=pool)
        return _REDIS_CLIENT
    except Exception:
        return None

def invalidate_driver_fleet_scope_cache(driver_user_id):
    """Clears cached agency/own-fleet routing scope for a driver after attach/detach."""
    r = get_redis_client()
    if r and driver_user_id:
        try:
            r.delete(f"driver:{driver_user_id}:fleet_scope")
        except Exception:
            pass


def invalidate_driver_active_trips_cache(driver_user_id):
    """Clears cached active trips meta so GPS broadcasts reflect assign/reassign immediately."""
    r = get_redis_client()
    if r and driver_user_id:
        try:
            r.delete(f"driver:{driver_user_id}:active_trips_meta")
        except Exception:
            pass


def update_driver_gps(driver_user, latitude, longitude, heading=0.0, speed=0.0, accuracy=None):
    """Updates driver GPS in Redis Geospatial, filters jitter/spoof jumps, throttles DB write-behind, and broadcasts safely per SMART_BATCH stop."""
    import json
    import time
    lat = float(latitude)
    lon = float(longitude)
    hdg = float(heading or 0.0)
    spd = max(0.0, float(speed or 0.0))
    now_ts = time.time()

    # Reject wildly inaccurate GPS fixes (e.g. coarse cell-tower jumps > 120m)
    if accuracy is not None:
        try:
            acc_val = float(accuracy)
            if acc_val > 120.0:
                return {'status': 'ignored_low_accuracy', 'accuracy': acc_val}
        except (TypeError, ValueError):
            pass

    # Clamp abnormal heading values into [0, 360)
    if hdg < 0.0 or hdg >= 360.0:
        hdg = hdg % 360.0

    # 1. Update Redis Geospatial & Fast In-Memory Location Cache in one pipeline
    r = get_redis_client()
    cached_trips_meta = None
    cached_fleet_scope = None
    trips_meta_key = f"driver:{driver_user.id}:active_trips_meta"
    fleet_scope_key = f"driver:{driver_user.id}:fleet_scope"
    pos_key = f"driver:{driver_user.id}:pos"
    last_seen_key = f"driver:{driver_user.id}:last_seen"
    if r:
        try:
            prev_raw = r.get(pos_key)
            if prev_raw:
                prev_pos = json.loads(prev_raw)
                prev_ts = float(prev_pos.get('timestamp') or 0)
                dt = now_ts - prev_ts
                if 0 < dt < 10.0:
                    jump_km = haversine_distance_km(
                        float(prev_pos['latitude']),
                        float(prev_pos['longitude']),
                        lat,
                        lon,
                    )
                    # > 2.0 km in < 10s (> 720 km/h) indicates fake/spoofed GPS or glitch
                    if jump_km > 2.0:
                        logger.warning(
                            "Rejected improbable GPS jump for driver %s: %.2f km in %.1fs",
                            driver_user.id, jump_km, dt
                        )
                        return {'status': 'ignored_jump'}

            pipe = r.pipeline()
            pipe.geoadd("drivers:active", (lon, lat, str(driver_user.id)))
            pipe.set(
                pos_key,
                json.dumps({
                    'latitude': lat,
                    'longitude': lon,
                    'heading': hdg,
                    'speed': spd,
                    'timestamp': now_ts
                }),
                ex=300
            )
            pipe.set(last_seen_key, str(now_ts), ex=604800)  # 7 days TTL for offline last-seen display
            pipe.get(trips_meta_key)
            pipe.get(fleet_scope_key)
            _, _, _, raw_meta, raw_scope = pipe.execute()
            if raw_meta:
                cached_trips_meta = json.loads(raw_meta)
            if raw_scope:
                cached_fleet_scope = json.loads(raw_scope)
        except Exception as e:
            logger.warning(f"Redis GPS update warning: {e}")

    # 2. Write-behind throttling to PostgreSQL:
    # Only update DB if not updated recently (>= 15s) or distance moved >= 0.5km
    throttle_key = f"driver_gps_throttled_{driver_user.id}"
    last_gps = cache.get(throttle_key)
    should_write_db = False
    if not last_gps:
        should_write_db = True
    else:
        last_lat, last_lon, last_time = last_gps
        elapsed = now_ts - last_time
        dist = haversine_distance_km(lat, lon, last_lat, last_lon)
        if elapsed >= 15.0 or dist >= 0.5:
            should_write_db = True

    if should_write_db and hasattr(driver_user, 'driver_profile'):
        profile = driver_user.driver_profile
        profile.current_latitude = lat
        profile.current_longitude = lon
        profile.save(update_fields=['current_latitude', 'current_longitude'])
        cache.set(throttle_key, (lat, lon, now_ts), timeout=30)

    # 3. Resolve ALL active trips from Redis cache first (15s TTL), ordered by delivery_sequence
    if cached_trips_meta is None:
        active_trips = list(
            DeliveryTrip.objects.filter(
                driver=driver_user,
                status__in=[
                    DeliveryTrip.Status.ACCEPTED,
                    DeliveryTrip.Status.ARRIVED_AT_STORE,
                    DeliveryTrip.Status.PICKED_UP,
                    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER
                ]
            )
            .select_related('order')
            .order_by('delivery_sequence', 'accepted_at', 'offered_at')
        )
        cached_trips_meta = [
            {
                'trip_id': str(t.id),
                'order_id': str(t.order_id),
                'status': t.status,
                'delivery_sequence': t.delivery_sequence or 1,
            }
            for t in active_trips
        ]
        if r:
            try:
                r.set(trips_meta_key, json.dumps(cached_trips_meta), ex=15)
            except Exception:
                pass

    base_loc_data = {
        'driver_id': str(driver_user.id),
        'latitude': lat,
        'longitude': lon,
        'heading': hdg,
        'speed': spd,
        'timestamp': now_ts,
    }

    primary_trip = cached_trips_meta[0] if cached_trips_meta else None

    # Always publish to Supervisor Live Radar channel
    radar_payload = {
        **base_loc_data,
        'trip_id': primary_trip['trip_id'] if primary_trip else None,
        'order_id': primary_trip['order_id'] if primary_trip else None,
        'trip_status': primary_trip['status'] if primary_trip else None,
        'active_trips_count': len(cached_trips_meta),
    }
    publish_centrifugo_event(
        channel="supervisor:radar",
        event_type="DRIVER_LOCATION",
        data=radar_payload,
    )

    # Isolated Partner Fleet Radar broadcast (strictly scoped to driver's own agency or store)
    if cached_fleet_scope is None:
        prof = getattr(driver_user, 'driver_profile', None)
        if prof is None:
            prof = DriverProfile.objects.filter(user=driver_user).only('agency_id', 'own_fleet_restaurant_id').first()
        cached_fleet_scope = {
            'agency_id': str(prof.agency_id) if (prof and prof.agency_id) else None,
            'own_fleet_restaurant_id': str(prof.own_fleet_restaurant_id) if (prof and prof.own_fleet_restaurant_id) else None,
        }
        if r:
            try:
                r.set(fleet_scope_key, json.dumps(cached_fleet_scope), ex=60)
            except Exception:
                pass

    if cached_fleet_scope.get('agency_id'):
        publish_centrifugo_event(
            channel=f"tracking:agency_{cached_fleet_scope['agency_id']}",
            event_type="DRIVER_LOCATION",
            data=radar_payload,
        )
    if cached_fleet_scope.get('own_fleet_restaurant_id'):
        publish_centrifugo_event(
            channel=f"tracking:store_{cached_fleet_scope['own_fleet_restaurant_id']}",
            event_type="DRIVER_LOCATION",
            data=radar_payload,
        )

    # Privacy-safe SMART_BATCH broadcast:
    # - Stop 0 (current active delivery stop) receives live GPS coordinates.
    # - Later stops in the same batch receive a privacy-masked heartbeat (stops_ahead, NO coordinates)
    #   so Stop 2 never sees Stop 1's house location and immediately switches to live GPS once Stop 1 completes.
    for idx, t_meta in enumerate(cached_trips_meta):
        if idx == 0:
            loc_data = {
                **base_loc_data,
                'order_id': t_meta['order_id'],
                'trip_id': t_meta['trip_id'],
                'trip_status': t_meta['status'],
                'stops_ahead': 0,
                'location_hidden': False,
            }
            publish_centrifugo_event(
                channel=f"orders:order_{t_meta['order_id']}",
                event_type="DRIVER_LOCATION",
                data=loc_data
            )
        else:
            masked_data = {
                'driver_id': str(driver_user.id),
                'order_id': t_meta['order_id'],
                'trip_id': t_meta['trip_id'],
                'trip_status': t_meta['status'],
                'stops_ahead': idx,
                'location_hidden': True,
                'timestamp': now_ts,
            }
            publish_centrifugo_event(
                channel=f"orders:order_{t_meta['order_id']}",
                event_type="DRIVER_LOCATION",
                data=masked_data
            )
        publish_centrifugo_event(
            channel=f"trip:{t_meta['trip_id']}",
            event_type="DRIVER_LOCATION",
            data={
                **base_loc_data,
                'order_id': t_meta['order_id'],
                'trip_id': t_meta['trip_id'],
                'trip_status': t_meta['status'],
            }
        )
    return {'status': 'ok'}

def find_nearest_driver(restaurant_lat, restaurant_lon, max_radius_km=10.0):
    """Finds the nearest online, idle, and non-shift-locked driver"""
    from django.db.models import Q
    from django.utils import timezone
    now = timezone.now()
    available_drivers = DriverProfile.objects.filter(
        is_online=True,
        is_busy=False,
        current_latitude__isnull=False,
        current_longitude__isnull=False
    ).filter(
        Q(shift_locked_until__isnull=True) | Q(shift_locked_until__lte=now)
    ).select_related('user')

    best_driver = None
    min_dist = max_radius_km

    for dp in available_drivers:
        dist = haversine_distance_km(restaurant_lat, restaurant_lon, dp.current_latitude, dp.current_longitude)
        if dist < min_dist:
            min_dist = dist
            best_driver = dp.user

    return best_driver, min_dist

def create_and_dispatch_trip(order):
    """Initiates delivery trip and assigns closest driver"""
    from .models import resolve_order_driver_earnings
    trip, created = DeliveryTrip.objects.get_or_create(
        order=order,
        defaults={
            'driver_earnings': resolve_order_driver_earnings(order),
        }
    )

    driver, dist = find_nearest_driver(order.restaurant.latitude, order.restaurant.longitude)
    if driver:
        trip.driver = driver
        trip.distance_km = round(dist, 2)
        trip.status = DeliveryTrip.Status.OFFERED
        trip.save()

        # Mark driver busy
        driver.driver_profile.is_busy = True
        driver.driver_profile.save(update_fields=['is_busy'])

        # Notify driver in real-time
        publish_centrifugo_event(
            channel=f"orders:driver_{driver.id}",
            event_type="NEW_DELIVERY_OFFER",
            data={
                'trip_id': str(trip.id),
                'order_number': order.order_number,
                'restaurant_name': order.restaurant.name,
                'earnings': str(trip.driver_earnings),
                'distance_km': trip.distance_km
            }
        )
        from apps.notifications.services import send_fcm_push_notification_async
        send_fcm_push_notification_async(
            user_id=driver.id,
            title=f"طلب توصيل جديد #{order.order_number}",
            body=f"{order.restaurant.name} • أرباحك {trip.driver_earnings} ج.م",
            data={
                'event': 'NEW_DELIVERY_OFFER',
                'offer_kind': 'delivery',
                'offer_id': str(trip.id),
                'trip_id': str(trip.id),
                'order_number': order.order_number,
            },
            category_id='OFFER_ACTIONS',
            channel_id='offers_urgent_v2',
            priority='high',
            data_only=True,
            ttl_seconds=60,
        )
    return trip


def flush_driver_gps_write_behind():
    """Syncs cached driver GPS locations from Redis to PostgreSQL DriverProfile."""
    import json
    r = get_redis_client()
    if not r:
        return 0

    synced_count = 0
    try:
        keys = []
        if hasattr(r, '_geo') and 'drivers:active' in r._geo:
            keys = [f"driver:{k}:pos" for k in r._geo['drivers:active'].keys()]
        if hasattr(r, '_data'):
            keys = list(set(keys + [k for k in r._data.keys() if k.startswith('driver:') and k.endswith(':pos')]))
        if not keys and hasattr(r, 'keys'):
            try:
                keys = [k.decode('utf-8') if isinstance(k, bytes) else k for k in r.keys('driver:*:pos')]
            except Exception:
                keys = []

        for key in keys:
            pos_raw = r.get(key)
            if pos_raw:
                try:
                    pos = json.loads(pos_raw)
                    lat = pos.get('latitude')
                    lon = pos.get('longitude')
                    parts = key.split(':')
                    if len(parts) >= 2:
                        drv_id = parts[1]
                        if lat is not None and lon is not None:
                            DriverProfile.objects.filter(user_id=drv_id).update(
                                current_latitude=lat,
                                current_longitude=lon
                            )
                            synced_count += 1
                except Exception as ex:
                    logger.warning(f"Error parsing driver pos for {key}: {ex}")
    except Exception as e:
        logger.warning(f"Error in flush_driver_gps_write_behind: {e}")
    return synced_count


sync_driver_gps_to_db = flush_driver_gps_write_behind
persist_driver_locations_to_db = flush_driver_gps_write_behind
sync_redis_driver_locations_to_postgres = flush_driver_gps_write_behind


def apply_general_cash_settlement(driver_user, profile, amount, reference_number=''):
    """
    Deducts deposited amount from driver's general cash_in_hand, auto-settles oldest
    PENDING ShiftSettlement records FIFO, and credits any surplus to the driver's Wallet.
    Must be called inside transaction.atomic() with profile locked.
    """
    from decimal import Decimal
    from django.utils import timezone
    from apps.deliveries.models import ShiftSettlement
    from apps.payments.models import Wallet, Transaction

    amount = Decimal(str(amount))
    balance_before = Decimal(str(profile.cash_in_hand))
    deducted = min(balance_before, amount)
    surplus = max(Decimal('0.00'), amount - balance_before)
    balance_after = balance_before - deducted

    profile.cash_in_hand = balance_after
    profile.save(update_fields=['cash_in_hand'])

    # Auto-settle oldest pending store ShiftSettlement records FIFO
    remaining_for_shifts = deducted
    if remaining_for_shifts > Decimal('0.00'):
        pending_shifts = ShiftSettlement.objects.select_for_update().filter(
            driver=driver_user,
            status=ShiftSettlement.Status.PENDING,
        ).order_by('created_at')
        for s in pending_shifts:
            s_amt = Decimal(str(s.total_goods_amount or '0.00'))
            if s_amt > Decimal('0.00') and remaining_for_shifts >= s_amt:
                s.status = ShiftSettlement.Status.COMPLETED
                s.settled_at = timezone.now()
                s.save(update_fields=['status', 'settled_at'])
                s.orders.update(is_settled_with_merchant=True)
                remaining_for_shifts -= s_amt
            else:
                break

    # Credit surplus to driver's wallet if deposited amount exceeded total custody
    if surplus > Decimal('0.00'):
        wallet, _ = Wallet.objects.select_for_update().get_or_create(
            user=driver_user,
            defaults={'currency': 'EGP', 'balance': Decimal('0.00')},
        )
        wallet.balance = Decimal(str(wallet.balance)) + surplus
        wallet.save(update_fields=['balance', 'updated_at'])
        Transaction.objects.create(
            wallet=wallet,
            amount=surplus,
            transaction_type=Transaction.Types.TOPUP,
            reference_id=reference_number or f"SURPLUS-{timezone.now().strftime('%Y%m%d%H%M')}",
            description=f"فائض توريد نقدي مضاف للمحفظة ({surplus} ج.م)",
        )

    return balance_before, balance_after, surplus


def get_driver_store_pending_custody(driver_user, restaurant):
    """
    Returns pending COD custody owed by driver_user to the given restaurant
    from previously delivered COD orders that have not yet been settled with the merchant.
    """
    from decimal import Decimal
    from django.db.models import Sum
    from apps.orders.models import Order
    from apps.deliveries.models import ShiftSettlement

    if not driver_user or not restaurant:
        return None

    unsettled_qs = Order.objects.filter(
        restaurant=restaurant,
        delivery_trip__driver=driver_user,
        status=Order.Status.DELIVERED,
        payment_method=Order.PaymentMethod.COD,
        is_settled_with_merchant=False,
    )
    orders_count = unsettled_qs.count()
    if orders_count == 0:
        return None

    total_goods = unsettled_qs.aggregate(total=Sum('subtotal'))['total'] or Decimal('0.00')
    pending_shift = ShiftSettlement.objects.filter(
        restaurant=restaurant,
        driver=driver_user,
        status=ShiftSettlement.Status.PENDING,
    ).order_by('-created_at').first()

    return {
        'has_pending_custody': True,
        'restaurant_id': str(restaurant.id),
        'restaurant_name': restaurant.name,
        'orders_count': orders_count,
        'total_amount': float(total_goods),
        'pending_settlement_id': str(pending_shift.id) if pending_shift else None,
        'has_otp': bool(pending_shift and not pending_shift.is_expired),
    }


def build_driver_settlement_route(driver_user, profile, cur_lat=None, cur_lng=None, include_polyline=True):
    """
    Build nearest-neighbor multi-stop settlement route for all unsettled COD stores
    owed by driver_user. Reused by both Driver App and Supervisor Radar/Settlements.
    """
    import math
    from decimal import Decimal
    from apps.orders.models import Order
    from apps.deliveries.models import ShiftSettlement

    unsettled_orders = (
        Order.objects.filter(
            delivery_trip__driver=driver_user,
            status=Order.Status.DELIVERED,
            payment_method=Order.PaymentMethod.COD,
            is_settled_with_merchant=False,
        )
        .select_related('restaurant', 'restaurant__owner')
    )

    by_store = {}
    for o in unsettled_orders:
        r = o.restaurant
        if not r:
            continue
        sid = str(r.id)
        if sid not in by_store:
            by_store[sid] = {
                'restaurant_id': sid,
                'restaurant_name': r.name,
                'address_text': getattr(r, 'address_text', '') or '',
                'phone': getattr(getattr(r, 'owner', None), 'phone_number', '') or '',
                'latitude': float(r.latitude) if r.latitude else None,
                'longitude': float(r.longitude) if r.longitude else None,
                'orders_count': 0,
                'total_goods_amount': Decimal('0.00'),
            }
        by_store[sid]['orders_count'] += 1
        by_store[sid]['total_goods_amount'] += Decimal(str(o.subtotal or '0.00'))

    pending_shifts = {
        str(s.restaurant_id): s
        for s in ShiftSettlement.objects.filter(
            driver=driver_user,
            status=ShiftSettlement.Status.PENDING,
        )
    }

    stops_raw = list(by_store.values())
    for st in stops_raw:
        ps = pending_shifts.get(st['restaurant_id'])
        st['total_goods_amount'] = float(st['total_goods_amount'])
        st['pending_settlement_id'] = str(ps.id) if ps else None
        st['has_otp'] = bool(ps and not ps.is_expired)

    if cur_lat is None and profile and profile.current_latitude:
        cur_lat = float(profile.current_latitude)
    if cur_lng is None and profile and profile.current_longitude:
        cur_lng = float(profile.current_longitude)

    def hav(lat1, lng1, lat2, lng2):
        if lat1 is None or lng1 is None or lat2 is None or lng2 is None:
            return 999999.0
        r = 6371.0
        p1, p2 = math.radians(lat1), math.radians(lat2)
        dp = math.radians(lat2 - lat1)
        dl = math.radians(lng2 - lng1)
        a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))

    ordered_stops = []
    remaining = list(stops_raw)
    ref_lat, ref_lng = cur_lat, cur_lng
    while remaining:
        remaining.sort(key=lambda s: hav(ref_lat, ref_lng, s['latitude'], s['longitude']))
        nxt = remaining.pop(0)
        nxt['distance_from_prev_km'] = round(hav(ref_lat, ref_lng, nxt['latitude'], nxt['longitude']), 2) if (ref_lat and nxt['latitude']) else 0.0
        nxt['stop_order'] = len(ordered_stops) + 1
        ordered_stops.append(nxt)
        if nxt['latitude'] and nxt['longitude']:
            ref_lat, ref_lng = nxt['latitude'], nxt['longitude']

    route_res = None
    if include_polyline and ordered_stops:
        waypoints = []
        if cur_lat is not None and cur_lng is not None:
            waypoints.append((cur_lat, cur_lng))
        for st in ordered_stops:
            if st['latitude'] is not None and st['longitude'] is not None:
                waypoints.append((st['latitude'], st['longitude']))
        if len(waypoints) >= 2:
            from .osrm_service import get_multi_stop_route
            route_res = get_multi_stop_route(waypoints)

    fallback_distance_km = round(
        sum(float(st.get('distance_from_prev_km') or 0.0) for st in ordered_stops),
        2,
    )
    fallback_duration_mins = (
        max(1, round((fallback_distance_km / 25.0) * 60))
        if fallback_distance_km > 0
        else 0
    )

    from datetime import timedelta
    from django.utils import timezone
    recent_cutoff = timezone.now() - timedelta(hours=12)
    completed_qs = (
        ShiftSettlement.objects.filter(
            driver=driver_user,
            status=ShiftSettlement.Status.COMPLETED,
            settled_at__gte=recent_cutoff,
        )
        .select_related('restaurant')
        .order_by('settled_at')
    )
    settled_stops = []
    seen_settled = set()
    for cs in completed_qs:
        r = cs.restaurant
        if not r:
            continue
        sid = str(r.id)
        if sid in by_store or sid in seen_settled:
            continue
        seen_settled.add(sid)
        settled_stops.append({
            'restaurant_id': sid,
            'restaurant_name': r.name,
            'address_text': getattr(r, 'address_text', '') or '',
            'latitude': float(r.latitude) if r.latitude else None,
            'longitude': float(r.longitude) if r.longitude else None,
            'orders_count': cs.orders_count,
            'total_goods_amount': float(cs.total_goods_amount),
            'settled_at': cs.settled_at.isoformat() if cs.settled_at else None,
            'settled': True,
        })

    return {
        'stops': ordered_stops,
        'stops_count': len(ordered_stops),
        'settled_stops': settled_stops,
        'settled_count': len(settled_stops),
        'polyline': route_res['polyline'] if route_res else '',
        'total_distance_km': route_res['distance_km'] if route_res else fallback_distance_km,
        'duration_mins': route_res['duration_mins'] if route_res else fallback_duration_mins,
    }


def get_cached_driver_settlement_route(
    driver_user,
    profile,
    cur_lat=None,
    cur_lng=None,
    include_polyline=True,
    ttl=20,
    prefer_cached_polyline=False,
):
    """
    Returns cached driver settlement route from Redis (default 20s TTL),
    keyed identically to DriverSettlementRouteView so Radar, Settlement Routes,
    and the Driver App share the same OSRM/DB cache.
    """
    route_ver = cache.get(f"settlement_route_v:{driver_user.id}") or 0
    eff_lat = (
        cur_lat
        if cur_lat is not None
        else (float(profile.current_latitude) if profile and profile.current_latitude is not None else None)
    )
    eff_lng = (
        cur_lng
        if cur_lng is not None
        else (float(profile.current_longitude) if profile and profile.current_longitude is not None else None)
    )
    lat_grid = f"{eff_lat:.3f}" if eff_lat is not None else "none"
    lng_grid = f"{eff_lng:.3f}" if eff_lng is not None else "none"

    if prefer_cached_polyline and not include_polyline:
        poly_key = f"settlement_route:{driver_user.id}:v{route_ver}:{lat_grid}:{lng_grid}:1"
        cached_poly = cache.get(poly_key)
        if cached_poly is not None:
            return cached_poly

    cache_key = f"settlement_route:{driver_user.id}:v{route_ver}:{lat_grid}:{lng_grid}:{int(include_polyline)}"
    route_data = cache.get(cache_key)
    if route_data is None:
        route_data = build_driver_settlement_route(
            driver_user,
            profile,
            cur_lat=cur_lat,
            cur_lng=cur_lng,
            include_polyline=include_polyline,
        )
        cache.set(cache_key, route_data, timeout=ttl)
    return route_data

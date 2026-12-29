import logging
from decimal import Decimal
import datetime
from django.utils import timezone
from django.db import transaction
from django.core.cache import cache
from apps.deliveries.models import DriverProfile, DeliveryTrip, DeliveryOffer, DeliveryTripAssistant
from apps.accounts.models import PlatformSetting, User
from apps.orders.models import Order
from apps.restaurants.models import haversine_distance_km
from apps.notifications.services import publish_centrifugo_event

logger = logging.getLogger(__name__)

DISPATCH_TIMEOUT_SECONDS = 45
MAX_DISPATCH_ATTEMPTS = 5
DEFAULT_ASSISTANT_FEE = Decimal('15.00')


def get_rejected_drivers_cache_key(order_id):
    return f"order:{order_id}:rejected_drivers"


def find_candidate_drivers(order, radius_km=5.0, limit=3, exclude_user_ids=None, return_addon_meta=False):
    """
    Finds up to `limit` active, online drivers near the order's restaurant.
    Respects PlatformSetting.dispatch_mode:
      - MANUAL_ONLY: returns [] (all orders go to Supervisor queue)
      - SINGLE: only completely free drivers (active_trips == 0)
      - SMART_BATCH: free drivers first, plus eligible on-route Add-on drivers
        within max_orders_per_driver, detour caps, and COD ceiling.
    """
    from django.db.models import Q
    from apps.deliveries.batching import (
        ADDON_ELIGIBLE_TRIP_STATUSES,
        check_cod_ceiling,
        evaluate_batch_compatibility,
        get_driver_active_trips,
        get_effective_dispatch_settings,
    )

    eff = get_effective_dispatch_settings()
    if eff['effective_mode'] == PlatformSetting.DispatchMode.MANUAL_ONLY and not return_addon_meta:
        return []

    restaurant = order.restaurant
    rest_lat = float(restaurant.latitude)
    rest_lng = float(restaurant.longitude)

    settings = PlatformSetting.get_settings()
    max_cod = Decimal(str(settings.cod_max_ceiling))
    max_orders = max(1, int(eff['effective_max_orders']))
    allow_batch = eff['effective_mode'] == PlatformSetting.DispatchMode.SMART_BATCH and max_orders > 1

    raw_rejected = cache.get(get_rejected_drivers_cache_key(order.id)) or []
    rejected_ids = [uid for uid in raw_rejected if uid and str(uid) != 'None']
    if exclude_user_ids:
        rejected_ids.extend([str(uid) for uid in exclude_user_ids])

    # F14: Exclude drivers who already received an offer for this order (timed out, rejected, or pending)
    prior_offered_ids = list(DeliveryOffer.objects.filter(order=order).values_list('driver_id', flat=True))
    if prior_offered_ids:
        rejected_ids.extend([str(uid) for uid in prior_offered_ids])

    # F23: Leverage Redis GEOSEARCH for driver proximity lookup
    from apps.deliveries.services import get_redis_client
    r = get_redis_client()
    if r:
        try:
            r.geosearch(
                "drivers:active",
                longitude=rest_lng,
                latitude=rest_lat,
                radius=radius_km,
                unit='km'
            )
        except Exception as e:
            logger.warning(f"Redis geosearch query warning: {e}")

    now = timezone.now()
    candidates = DriverProfile.objects.filter(
        user__is_active=True,
        approval_status=DriverProfile.ApprovalStatus.APPROVED,
        suspension_type=DriverProfile.SuspensionType.NONE,
        pending_suspension=False,
        is_online=True,
        cash_in_hand__lte=max_cod
    ).filter(
        Q(shift_locked_until__isnull=True) | Q(shift_locked_until__lte=now)
    )
    if not allow_batch:
        candidates = candidates.filter(is_busy=False)
    if rejected_ids:
        candidates = candidates.exclude(user_id__in=rejected_ids)
    candidates = candidates.select_related('user', 'agency').prefetch_related('agency__assigned_restaurants')

    free_candidates = []
    addon_candidates = []
    addon_meta = {}

    for profile in candidates:
        # Isolate store-own-fleet riders strictly to their own restaurant
        if profile.own_fleet_restaurant_id and str(profile.own_fleet_restaurant_id) != str(order.restaurant_id):
            continue
        # Enforce 3PL FleetAgency active/approved status & store-scoped restaurant assignment
        if profile.agency_id and profile.agency:
            if not profile.agency.is_active or profile.agency.approval_status != 'APPROVED':
                continue
            scoped_ids = {str(r.id) for r in profile.agency.assigned_restaurants.all()}
            if scoped_ids and str(order.restaurant_id) not in scoped_ids:
                continue
        if not (profile.current_latitude and profile.current_longitude):
            continue
        dist = haversine_distance_km(
            rest_lat, rest_lng,
            float(profile.current_latitude), float(profile.current_longitude)
        )
        if dist > radius_km:
            continue
        dist_r = round(dist, 2)

        active_trips = list(get_driver_active_trips(profile.user))
        if not active_trips:
            if not profile.is_busy:
                ok_cod, _, _ = check_cod_ceiling(profile, [order], max_cod=max_cod)
                if ok_cod:
                    free_candidates.append((profile.user, dist_r))
            continue

        if not allow_batch or len(active_trips) >= max_orders:
            continue

        # Only offer add-on while driver hasn't left the store(s) yet
        if not all(t.status in ADDON_ELIGIBLE_TRIP_STATUSES for t in active_trips):
            continue

        ok_cod, _, _ = check_cod_ceiling(profile, [order], max_cod=max_cod)
        if not ok_cod:
            continue

        existing_orders = [t.order for t in active_trips]
        compatible, _reason, metrics = evaluate_batch_compatibility(existing_orders, order, eff)
        if compatible:
            addon_candidates.append((profile.user, dist_r))
            addon_meta[str(profile.user_id)] = {
                'is_addon_offer': True,
                'detour_km': metrics.get('detour_km', 0.0),
                'detour_minutes': metrics.get('detour_minutes', 0.0),
                'extra_drop_bonus': Decimal(str(eff.get('extra_drop_bonus', '10.00'))),
                'existing_batch_id': str(active_trips[0].batch_id) if active_trips[0].batch_id else None,
                'existing_trips_count': len(active_trips),
            }

    free_candidates.sort(key=lambda x: x[1])
    addon_candidates.sort(key=lambda x: (addon_meta[str(x[0].id)]['detour_km'], x[1]))

    # Prefer free drivers first; fill remaining slots with compatible on-route add-on drivers
    combined = (free_candidates + addon_candidates)[:limit]
    if return_addon_meta:
        return combined, addon_meta
    return combined


def broadcast_delivery_offers(
    order,
    candidate_drivers_with_dist,
    batch_number=1,
    timeout_seconds=DISPATCH_TIMEOUT_SECONDS,
    is_manual=False,
    addon_meta_by_driver=None,
    batch_order_ids=None,
):
    """
    Broadcasts DeliveryOffer records to a batch of candidate drivers in parallel.
    Supports normal offers, on-route Add-on offers, and multi-order manual batch offers.
    Returns list of created DeliveryOffer objects.
    """
    now = timezone.now()
    expires_at = now + datetime.timedelta(seconds=timeout_seconds)
    from .models import resolve_order_driver_earnings
    from .batching import serialize_dispatch_settings
    base_driver_earnings = resolve_order_driver_earnings(order)
    dispatch_cfg = serialize_dispatch_settings()
    addon_map = addon_meta_by_driver or {}
    multi_ids = [str(oid) for oid in (batch_order_ids or [])]
    extra_count = max(0, len(multi_ids) - 1) if multi_ids else 0
    created_offers = []

    for driver, dist in candidate_drivers_with_dist:
        meta = addon_map.get(str(driver.id)) or {}
        is_addon = bool(meta.get('is_addon_offer', False))
        detour_km = float(meta.get('detour_km', 0.0) or 0.0)
        detour_min = float(meta.get('detour_minutes', 0.0) or 0.0)
        extra_bonus = Decimal(str(meta.get('extra_drop_bonus') or dispatch_cfg['extra_drop_bonus'] or '0.00'))

        if is_addon:
            driver_earnings = extra_bonus
        elif extra_count > 0:
            driver_earnings = base_driver_earnings + (extra_bonus * extra_count)
        else:
            driver_earnings = base_driver_earnings

        offer = DeliveryOffer.objects.create(
            order=order,
            driver=driver,
            batch_number=batch_number,
            status=DeliveryOffer.Status.PENDING,
            driver_earnings=driver_earnings,
            estimated_distance_km=dist,
            is_manual=is_manual,
            is_addon_offer=is_addon,
            detour_km=detour_km,
            detour_minutes=detour_min,
            extra_drop_bonus=extra_bonus if (is_addon or extra_count > 0) else Decimal('0.00'),
            batch_order_ids=multi_ids if len(multi_ids) > 1 else [],
            expires_at=expires_at
        )
        created_offers.append(offer)

        # Real-time WebSocket event directly to driver's private channel
        trip_data = {
            'id': str(offer.id),
            'order_id': str(order.id),
            'order_number': order.order_number,
            'restaurant': {
                'id': str(order.restaurant.id),
                'name': order.restaurant.name,
                'address_text': order.restaurant.address_text or '',
                'latitude': float(order.restaurant.latitude or 0),
                'longitude': float(order.restaurant.longitude or 0),
            },
            'restaurant_name': order.restaurant.name,
            'restaurant_address': order.restaurant.address_text or '',
            'estimated_distance_km': dist,
            'distance_km': dist,
            'driver_earnings': str(driver_earnings),
            'timeout_seconds': timeout_seconds,
            'expires_at': expires_at.isoformat(),
            'is_manual': is_manual,
            'is_addon_offer': is_addon,
            'detour_km': detour_km,
            'detour_minutes': detour_min,
            'extra_drop_bonus': str(extra_bonus if (is_addon or extra_count > 0) else Decimal('0.00')),
            'batch_order_ids': multi_ids if len(multi_ids) > 1 else [],
            'batch_orders_count': len(multi_ids) if len(multi_ids) > 1 else 1,
            'status': 'OFFERED',
        }
        publish_centrifugo_event(f"orders:driver_{driver.id}", "NEW_DELIVERY_OFFER", {'trip': trip_data, **trip_data})
        publish_centrifugo_event(f"driver_{driver.id}", "dispatch_offer", trip_data)
        from apps.notifications.services import send_fcm_push_notification_async
        if is_addon:
            push_title = f"إضافة طلب على مسارك #{order.order_number} (+{driver_earnings} ج.م)"
            push_body = f"{order.restaurant.name if order.restaurant else 'المتجر'} • زيادة {detour_km} كم (~{int(round(detour_min))} د)"
        elif len(multi_ids) > 1:
            push_title = f"دفعة {len(multi_ids)} طلبات جديدة 📦"
            push_body = f"{order.restaurant.name if order.restaurant else 'المتجر'} • إجمالي أرباحك {driver_earnings} ج.م"
        else:
            push_title = f"طلب توصيل جديد #{order.order_number} 🚀"
            push_body = f"{order.restaurant.name if order.restaurant else 'المتجر'} • أرباحك {driver_earnings} ج.م ({dist} كم)"
        send_fcm_push_notification_async(
            user_id=driver.id,
            title=push_title,
            body=push_body,
            data={
                'event': 'NEW_DELIVERY_OFFER',
                'offer_kind': 'addon' if is_addon else ('batch' if len(multi_ids) > 1 else 'delivery'),
                'offer_id': str(offer.id),
                'trip_id': str(offer.id),
                'order_number': order.order_number,
                'is_addon_offer': '1' if is_addon else '0',
                'detour_km': str(detour_km),
                'detour_minutes': str(detour_min),
            },
            category_id='OFFER_ACTIONS',
            channel_id='offers_urgent_v2',
            priority='high',
            data_only=True,
            ttl_seconds=timeout_seconds,
        )
        logger.info(f"Broadcasted offer {offer.id} to driver {driver.username} (Batch {batch_number}, Dist: {dist}km, Manual: {is_manual}, Addon: {is_addon})")

    return created_offers


def serialize_trip_team(trip):
    """Returns serialized leader + assistants summary for Centrifugo/API payloads."""
    leader = trip.driver
    leader_prof = getattr(leader, 'driver_profile', None) if leader else None
    assistants_data = []
    for asst in trip.assistants.exclude(status=DeliveryTripAssistant.Status.CANCELLED).select_related('driver', 'driver__driver_profile'):
        prof = getattr(asst.driver, 'driver_profile', None)
        assistants_data.append({
            'id': str(asst.id),
            'driver_id': str(asst.driver_id),
            'name': asst.driver.get_full_name() or asst.driver.username,
            'phone_number': getattr(asst.driver, 'phone_number', '') or '',
            'vehicle_type': prof.vehicle_type if prof else 'MOTORCYCLE',
            'status': asst.status,
            'status_display': asst.get_status_display(),
            'assistant_fee': str(asst.assistant_fee),
            'latitude': float(prof.current_latitude) if prof and prof.current_latitude is not None else None,
            'longitude': float(prof.current_longitude) if prof and prof.current_longitude is not None else None,
        })
    return {
        'trip_id': str(trip.id),
        'order_id': str(trip.order_id),
        'order_number': trip.order.order_number,
        'is_large_order': bool(trip.order.is_large_order),
        'required_assistants': int(trip.order.required_assistants or 0),
        'needs_manual_assistant_dispatch': bool(trip.needs_manual_assistant_dispatch),
        'leader': {
            'id': str(leader.id),
            'name': leader.get_full_name() or leader.username,
            'phone_number': getattr(leader, 'phone_number', '') or '',
            'latitude': float(leader_prof.current_latitude) if leader_prof and leader_prof.current_latitude is not None else None,
            'longitude': float(leader_prof.current_longitude) if leader_prof and leader_prof.current_longitude is not None else None,
        } if leader else None,
        'assistants': assistants_data,
    }


def broadcast_team_updated(trip):
    """Publishes TEAM_UPDATED to leader, active assistants, customer order channel, and supervisor."""
    payload = serialize_trip_team(trip)
    if trip.driver_id:
        publish_centrifugo_event(f"orders:driver_{trip.driver_id}", "TEAM_UPDATED", payload)
    for asst in payload['assistants']:
        publish_centrifugo_event(f"orders:driver_{asst['driver_id']}", "TEAM_UPDATED", payload)
    publish_centrifugo_event(f"orders:order_{trip.order_id}", "TEAM_UPDATED", payload)
    publish_centrifugo_event("supervisor:operations", "TEAM_UPDATED", payload)


def broadcast_assistant_offers(trip, candidate_drivers_with_dist, batch_number=1, timeout_seconds=DISPATCH_TIMEOUT_SECONDS, is_manual=False):
    """Broadcasts assistant DeliveryOffer records to candidate drivers for a large order / help request."""
    order = trip.order
    now = timezone.now()
    expires_at = now + datetime.timedelta(seconds=timeout_seconds)
    from .models import resolve_zone_assistant_fee
    assistant_fee = resolve_zone_assistant_fee(order)
    leader_name = (trip.driver.get_full_name() or trip.driver.username) if trip.driver else 'القائد'
    created_offers = []

    for driver, dist in candidate_drivers_with_dist:
        offer = DeliveryOffer.objects.create(
            order=order,
            trip=trip,
            driver=driver,
            offer_role=DeliveryOffer.OfferRole.ASSISTANT,
            batch_number=batch_number,
            status=DeliveryOffer.Status.PENDING,
            driver_earnings=assistant_fee,
            estimated_distance_km=dist,
            is_manual=is_manual,
            expires_at=expires_at,
        )
        created_offers.append(offer)
        trip_data = {
            'id': str(offer.id),
            'trip_id': str(trip.id),
            'order_id': str(order.id),
            'order_number': order.order_number,
            'offer_role': DeliveryOffer.OfferRole.ASSISTANT,
            'is_large_order': True,
            'leader_name': leader_name,
            'restaurant': {
                'id': str(order.restaurant.id),
                'name': order.restaurant.name,
                'address_text': order.restaurant.address_text or '',
                'latitude': float(order.restaurant.latitude or 0),
                'longitude': float(order.restaurant.longitude or 0),
            },
            'restaurant_name': order.restaurant.name,
            'restaurant_address': order.restaurant.address_text or '',
            'estimated_distance_km': dist,
            'distance_km': dist,
            'driver_earnings': str(assistant_fee),
            'timeout_seconds': timeout_seconds,
            'expires_at': expires_at.isoformat(),
            'is_manual': is_manual,
            'status': 'OFFERED',
        }
        publish_centrifugo_event(f"orders:driver_{driver.id}", "NEW_DELIVERY_OFFER", {'trip': trip_data, **trip_data})
        publish_centrifugo_event(f"driver_{driver.id}", "dispatch_offer", trip_data)
        from apps.notifications.services import send_fcm_push_notification_async
        send_fcm_push_notification_async(
            user_id=driver.id,
            title=f"طلب مساعدة كابتن #{order.order_number} 🤝",
            body=f"مساعدة القائد {leader_name} في {order.restaurant.name} • أرباحك {assistant_fee} ج.م",
            data={
                'event': 'NEW_DELIVERY_OFFER',
                'offer_kind': 'assistant',
                'offer_role': 'ASSISTANT',
                'offer_id': str(offer.id),
                'trip_id': str(trip.id),
                'order_number': order.order_number,
            },
            category_id='OFFER_ACTIONS',
            channel_id='offers_urgent_v2',
            priority='high',
            data_only=True,
            ttl_seconds=timeout_seconds,
        )
    return created_offers


def request_trip_assistance(trip, count=1):
    """Finds nearby drivers and dispatches assistant offers; alerts supervisor if none found."""
    exclude_ids = [trip.driver_id] if trip.driver_id else []
    exclude_ids.extend(list(trip.assistants.values_list('driver_id', flat=True)))
    candidates = find_candidate_drivers(trip.order, radius_km=8.0, limit=max(3, count * 2), exclude_user_ids=exclude_ids)
    if not candidates:
        trip.needs_manual_assistant_dispatch = True
        trip.save(update_fields=['needs_manual_assistant_dispatch'])
        publish_centrifugo_event("supervisor:operations", "ASSISTANT_DISPATCH_REQUIRED", {
            'trip_id': str(trip.id),
            'order_id': str(trip.order_id),
            'order_number': trip.order.order_number,
            'restaurant_name': trip.order.restaurant.name if trip.order.restaurant else '',
            'message': f"الطلب #{trip.order.order_number} يحتاج إلى كابتن مساعد ولا يوجد كباتن متاحون حالياً.",
        })
        from apps.notifications.services import send_fcm_to_supervisors
        send_fcm_to_supervisors(
            title=f"مطلوب كابتن مساعد للطلب #{trip.order.order_number} ⚠️",
            body=f"{trip.order.restaurant.name if trip.order.restaurant else 'المتجر'} • لا يوجد كباتن متاحون للتعيين الآلي.",
            data={
                'event': 'ASSISTANT_DISPATCH_REQUIRED',
                'trip_id': str(trip.id),
                'order_id': str(trip.order_id),
                'order_number': trip.order.order_number,
                'url': '/',
            },
            priority='high',
        )
        broadcast_team_updated(trip)
        return []

    next_batch = (trip.order.delivery_offers.count() or 0) + 1
    offers = broadcast_assistant_offers(trip, candidates, batch_number=next_batch)
    broadcast_team_updated(trip)
    return offers


def send_manual_offer_to_drivers(order, drivers, timeout_seconds=60):
    """Admin Manual Dispatch: Sends immediate DeliveryOffer to specifically chosen driver(s)."""
    restaurant = order.restaurant
    rest_lat = float(restaurant.latitude)
    rest_lng = float(restaurant.longitude)

    candidates_with_dist = []
    for driver in drivers:
        dist = 0.0
        if hasattr(driver, 'driver_profile') and driver.driver_profile.current_latitude:
            dist = round(haversine_distance_km(
                rest_lat, rest_lng,
                float(driver.driver_profile.current_latitude), float(driver.driver_profile.current_longitude)
            ), 2)
        candidates_with_dist.append((driver, dist))

    next_batch = (order.delivery_offers.count() or 0) + 1
    offers = broadcast_delivery_offers(
        order=order,
        candidate_drivers_with_dist=candidates_with_dist,
        batch_number=next_batch,
        timeout_seconds=timeout_seconds,
        is_manual=True
    )
    return offers


def accept_delivery_offer(offer_id, driver_user):
    """
    Thread-safe atomic acceptance of an offer:
    Ensures that only ONE driver wins the trip.
    Creates DeliveryTrip only at this moment.
    Marks competing offers as EXPIRED.
    """
    with transaction.atomic():
        try:
            offer_pre = DeliveryOffer.objects.only('id', 'order_id', 'driver_id').get(id=offer_id, driver=driver_user)
        except DeliveryOffer.DoesNotExist:
            return False, "عرض التوصيل غير موجود أو لا ينتمي لهذا الحساب"

        # Lock parent Order FIRST to eliminate deadlocks across concurrent driver acceptances
        order = Order.objects.select_for_update().get(id=offer_pre.order_id)
        offer = DeliveryOffer.objects.select_for_update().get(id=offer_id, driver=driver_user)

        now = timezone.now()
        if offer.status != DeliveryOffer.Status.PENDING:
            return False, f"العرض غير متاح حالياً (حالته: {offer.get_status_display()})"

        if offer.expires_at < now:
            offer.status = DeliveryOffer.Status.TIMED_OUT
            offer.save(update_fields=['status'])
            return False, "عذراً، انتهت مهلة قبول هذا العرض"

        # Verify order hasn't already been cancelled or delivered
        if order.status in (Order.Status.CANCELLED, Order.Status.DELIVERED):
            offer.status = DeliveryOffer.Status.EXPIRED
            offer.save(update_fields=['status'])
            return False, f"عذراً! الطلب بحالة {order.get_status_display()} ولا يمكن قبوله"

        # Branch A: ASSISTANT offer acceptance
        if offer.offer_role == DeliveryOffer.OfferRole.ASSISTANT:
            trip = offer.trip or getattr(order, 'delivery_trip', None)
            if not trip or trip.status in (DeliveryTrip.Status.COMPLETED, DeliveryTrip.Status.CANCELLED):
                offer.status = DeliveryOffer.Status.EXPIRED
                offer.save(update_fields=['status'])
                return False, "عذراً، الرحلة لم تعد نشطة"
            if trip.driver_id == driver_user.id or DeliveryTripAssistant.objects.filter(trip=trip, driver=driver_user).exclude(status=DeliveryTripAssistant.Status.CANCELLED).exists():
                offer.status = DeliveryOffer.Status.EXPIRED
                offer.save(update_fields=['status'])
                return False, "أنت مسجل بالفعل في فريق هذه الرحلة"

            offer.status = DeliveryOffer.Status.ACCEPTED
            offer.responded_at = now
            offer.response_time_seconds = round((now - offer.offered_at).total_seconds(), 1)
            offer.save(update_fields=['status', 'responded_at', 'response_time_seconds'])

            from .models import resolve_zone_assistant_fee
            assistant = DeliveryTripAssistant.objects.create(
                trip=trip,
                driver=driver_user,
                status=DeliveryTripAssistant.Status.ACCEPTED,
                assistant_fee=offer.driver_earnings or resolve_zone_assistant_fee(order),
            )
            if hasattr(driver_user, 'driver_profile'):
                profile = driver_user.driver_profile
                profile.is_busy = True
                profile.save(update_fields=['is_busy'])

            needed = max(1, int(order.required_assistants or 1))
            active_count = trip.assistants.exclude(status=DeliveryTripAssistant.Status.CANCELLED).count()
            if active_count >= needed:
                DeliveryOffer.objects.filter(
                    order=order,
                    offer_role=DeliveryOffer.OfferRole.ASSISTANT,
                    status=DeliveryOffer.Status.PENDING,
                ).exclude(id=offer.id).update(status=DeliveryOffer.Status.EXPIRED)
                if trip.needs_manual_assistant_dispatch:
                    trip.needs_manual_assistant_dispatch = False
                    trip.save(update_fields=['needs_manual_assistant_dispatch'])

            broadcast_team_updated(trip)
            return True, assistant

        # Branch B: PRIMARY (Leader) offer acceptance — supports normal, Add-on, and multi-order batch offers
        from apps.deliveries.models import DeliveryBatch, resolve_order_driver_earnings
        from apps.deliveries.batching import (
            build_optimized_stop_sequence,
            get_driver_active_trips,
            sync_driver_busy_flag,
        )

        if (hasattr(order, 'delivery_trip') and order.delivery_trip is not None) or DeliveryTrip.objects.filter(order=order).exists():
            offer.status = DeliveryOffer.Status.EXPIRED
            offer.save(update_fields=['status'])
            return False, "عذراً! تم حجز الطلب بواسطة كابتن آخر بأسبقية القبول 💨"

        # Winner driver accepted!
        offer.status = DeliveryOffer.Status.ACCEPTED
        offer.responded_at = now
        offer.response_time_seconds = round((now - offer.offered_at).total_seconds(), 1)
        offer.save(update_fields=['status', 'responded_at', 'response_time_seconds'])

        existing_active = list(get_driver_active_trips(driver_user))
        batch_order_ids = [str(oid) for oid in (offer.batch_order_ids or []) if str(oid) != str(order.id)]

        # Create/reuse DeliveryBatch when joining existing active trip(s) or multi-order offer
        batch_obj = None
        if offer.is_addon_offer and existing_active:
            batch_obj = existing_active[0].batch
            if not batch_obj:
                batch_obj = DeliveryBatch.objects.create(
                    driver=driver_user,
                    is_manual=offer.is_manual,
                    total_detour_km=float(offer.detour_km or 0.0),
                )
                for et in existing_active:
                    et.batch = batch_obj
                    et.save(update_fields=['batch'])
            else:
                batch_obj.total_detour_km = round(float(batch_obj.total_detour_km or 0.0) + float(offer.detour_km or 0.0), 2)
                batch_obj.save(update_fields=['total_detour_km'])
        elif batch_order_ids:
            batch_obj = DeliveryBatch.objects.create(
                driver=driver_user,
                is_manual=offer.is_manual,
                total_detour_km=float(offer.detour_km or 0.0),
            )

        # Create primary DeliveryTrip
        primary_earnings = (
            resolve_order_driver_earnings(order)
            if (batch_order_ids and not offer.is_addon_offer)
            else offer.driver_earnings
        )
        trip = DeliveryTrip.objects.create(
            order=order,
            driver=driver_user,
            status=DeliveryTrip.Status.ACCEPTED,
            distance_km=offer.estimated_distance_km,
            driver_earnings=primary_earnings,
            accepted_at=now,
            batch=batch_obj,
            is_addon_offer=offer.is_addon_offer,
            extra_drop_bonus=offer.extra_drop_bonus if offer.is_addon_offer else Decimal('0.00'),
        )

        created_trips = [trip]
        extra_orders = []
        if batch_order_ids:
            for extra_o in Order.objects.select_for_update(of=('self',)).select_related('restaurant', 'delivery_address').filter(id__in=batch_order_ids):
                if DeliveryTrip.objects.filter(order=extra_o).exists():
                    continue
                extra_bonus = Decimal(str(offer.extra_drop_bonus or '0.00'))
                etrip = DeliveryTrip.objects.create(
                    order=extra_o,
                    driver=driver_user,
                    status=DeliveryTrip.Status.ACCEPTED,
                    distance_km=float(extra_o.delivery_distance_km or 0.0),
                    driver_earnings=extra_bonus,
                    accepted_at=now,
                    batch=batch_obj,
                    is_addon_offer=True,
                    extra_drop_bonus=extra_bonus,
                )
                created_trips.append(etrip)
                extra_orders.append(extra_o)

        # Recompute optimized pickup & delivery stop sequence across the batch
        if batch_obj is not None:
            all_batch_trips = list(
                DeliveryTrip.objects.filter(batch=batch_obj)
                .exclude(status__in=[DeliveryTrip.Status.COMPLETED, DeliveryTrip.Status.CANCELLED])
                .select_related('order', 'order__restaurant', 'order__delivery_address')
            )
            seq = build_optimized_stop_sequence([t.order for t in all_batch_trips])
            seq_map = {str(item['order'].id): item for item in seq}
            for bt in all_batch_trips:
                info = seq_map.get(str(bt.order_id))
                if info:
                    bt.pickup_sequence = info['pickup_sequence']
                    bt.delivery_sequence = info['delivery_sequence']
                    bt.save(update_fields=['pickup_sequence', 'delivery_sequence'])

        # Mark other competing pending offers for all claimed orders as EXPIRED
        all_claimed_orders = [order] + extra_orders
        competing_offers = DeliveryOffer.objects.filter(
            order__in=all_claimed_orders,
            status=DeliveryOffer.Status.PENDING
        ).exclude(id=offer.id)

        competing_driver_ids = list(competing_offers.values_list('driver_id', flat=True))
        competing_offers.update(status=DeliveryOffer.Status.EXPIRED)

        # Notify other drivers that the offer expired / was claimed
        for other_driver_id in set(competing_driver_ids):
            publish_centrifugo_event(
                f"driver_{other_driver_id}",
                "offer_expired",
                {'order_number': order.order_number, 'message': 'تم حجز الطلب بواسطة كابتن آخر'}
            )

        # Sync driver profile busy flag respecting max_orders_per_driver
        sync_driver_busy_flag(driver_user)

        # Notify customer(s) and restaurant(s)
        for ct in created_trips:
            publish_centrifugo_event(
                channel=f"orders:order_{ct.order_id}",
                event_type="DRIVER_ASSIGNED",
                data={
                    'driver_name': driver_user.get_full_name() or driver_user.username,
                    'driver_phone': driver_user.phone_number,
                    'trip_id': str(ct.id),
                    'stops_ahead': max(0, int(ct.delivery_sequence or 1) - 1),
                }
            )

        logger.info(f"Offer {offer.id} accepted by {driver_user.username}. Created {len(created_trips)} trip(s)!")
        if order.is_large_order and (order.required_assistants or 0) > 0:
            transaction.on_commit(lambda: request_trip_assistance(trip, count=order.required_assistants))
        return True, trip


def reject_delivery_offer(offer_id, driver_user):
    """Driver explicitly rejects the offer."""
    try:
        offer = DeliveryOffer.objects.get(id=offer_id, driver=driver_user)
    except DeliveryOffer.DoesNotExist:
        return False, "العرض غير موجود"

    if offer.status == DeliveryOffer.Status.PENDING:
        offer.status = DeliveryOffer.Status.REJECTED
        offer.responded_at = timezone.now()
        offer.response_time_seconds = round((offer.responded_at - offer.offered_at).total_seconds(), 1)
        offer.save(update_fields=['status', 'responded_at', 'response_time_seconds'])

        # Add to rejected cache
        rejected_key = get_rejected_drivers_cache_key(offer.order_id)
        rejected_ids = cache.get(rejected_key) or []
        if str(driver_user.id) not in rejected_ids:
            rejected_ids.append(str(driver_user.id))
            cache.set(rejected_key, rejected_ids, timeout=3600)

        return True, "تم رفض العرض"
    return False, "العرض لم يعد نشطاً"


# Backward compatibility aliases
def find_candidate_driver(trip, radius_km=5.0):
    candidates = find_candidate_drivers(trip.order, radius_km=radius_km, limit=1)
    if candidates:
        return candidates[0][0], candidates[0][1]
    return None, float('inf')

def offer_trip_to_driver(trip, driver, attempt_number):
    trip.status = DeliveryTrip.Status.OFFERED
    trip.last_offered_to = driver
    trip.dispatch_attempts = attempt_number
    trip.save(update_fields=['status', 'last_offered_to', 'dispatch_attempts'])
    created = broadcast_delivery_offers(trip.order, [(driver, trip.distance_km)], batch_number=attempt_number)
    return len(created) > 0

def handle_driver_timeout_or_rejection(trip_id, driver_id):
    try:
        trip = DeliveryTrip.objects.get(id=trip_id)
    except DeliveryTrip.DoesNotExist:
        return

    # If trip was already accepted, do nothing
    if trip.status == DeliveryTrip.Status.ACCEPTED or trip.driver is not None:
        return

    # Add this driver to the rejected list for this trip
    if driver_id and str(driver_id) != 'None':
        rejected_key = f"trip:{trip_id}:rejected_drivers"
        rejected_ids = cache.get(rejected_key) or []
        if str(driver_id) not in rejected_ids:
            rejected_ids.append(str(driver_id))
            cache.set(rejected_key, rejected_ids, timeout=3600)

    # Check attempt limit
    next_attempt = trip.dispatch_attempts + 1
    if next_attempt <= MAX_DISPATCH_ATTEMPTS:
        candidate, dist = find_candidate_driver(trip)
        if candidate:
            offer_trip_to_driver(trip, candidate, next_attempt)
            try:
                from apps.deliveries.tasks import task_check_driver_timeout
                task_check_driver_timeout.apply_async((str(trip.id), str(candidate.id)), countdown=DISPATCH_TIMEOUT_SECONDS)
            except Exception:
                pass
            return
        else:
            logger.warning(f"No candidate driver found for trip {trip.id} on attempt {next_attempt}")

    # Fallback: Alert Operations Admin
    trip.status = DeliveryTrip.Status.MANUAL_DISPATCH_REQUIRED
    trip.save(update_fields=['status'])
    
    alert_payload = {
        'type': 'DISPATCH_FAILED_ALERT',
        'trip_id': str(trip.id),
        'order_number': trip.order.order_number,
        'restaurant_name': trip.order.restaurant.name,
        'message': f"فشل التعيين الآلي بعد {trip.dispatch_attempts} محاولات. يرجى التعيين اليدوي فوراً.",
        'timestamp': timezone.now().isoformat()
    }
    publish_centrifugo_event("supervisor:operations", "DISPATCH_FAILED_ALERT", alert_payload)
    publish_centrifugo_event("admin:alerts", "dispatch_alert", alert_payload)
    from apps.notifications.services import send_fcm_to_supervisors
    send_fcm_to_supervisors(
        title=f"فشل التعيين الآلي للطلب #{trip.order.order_number} 🚨",
        body=alert_payload['message'],
        data={
            'event': 'DISPATCH_FAILED_ALERT',
            'trip_id': str(trip.id),
            'order_id': str(trip.order_id),
            'order_number': trip.order.order_number,
            'url': '/',
        },
        priority='high',
    )
    logger.critical(f"Trip {trip.id} requires MANUAL dispatch after {trip.dispatch_attempts} failed attempts.")



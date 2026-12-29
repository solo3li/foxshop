import logging
import math
from decimal import Decimal
from django.utils import timezone
from apps.accounts.models import PlatformSetting
from apps.orders.models import Order
from apps.restaurants.models import haversine_distance_km

logger = logging.getLogger(__name__)

ACTIVE_TRIP_STATUSES = [
    'OFFERED',
    'ACCEPTED',
    'ARRIVED_AT_STORE',
    'PICKED_UP',
    'ARRIVED_AT_CUSTOMER',
]

# Statuses where a driver can still accept an add-on order on the same route
ADDON_ELIGIBLE_TRIP_STATUSES = [
    'ACCEPTED',
    'ARRIVED_AT_STORE',
]


def _safe_float(val, default=0.0):
    try:
        v = float(val)
        return v if math.isfinite(v) else default
    except (TypeError, ValueError):
        return default


def _get_order_coords(order):
    rest = getattr(order, 'restaurant', None)
    addr = getattr(order, 'delivery_address', None)
    rest_lat = _safe_float(getattr(rest, 'latitude', None))
    rest_lng = _safe_float(getattr(rest, 'longitude', None))
    cust_lat = _safe_float(getattr(addr, 'latitude', None))
    cust_lng = _safe_float(getattr(addr, 'longitude', None))
    return rest_lat, rest_lng, cust_lat, cust_lng


def _bearing_degrees(lat1, lng1, lat2, lng2):
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dlng = math.radians(lng2 - lng1)
    y = math.sin(dlng) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(dlng)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def _angle_diff(a, b):
    diff = abs(a - b) % 360.0
    return min(diff, 360.0 - diff)


def serialize_dispatch_settings(setting=None):
    if setting is None:
        setting = PlatformSetting.get_settings()
    return {
        'dispatch_mode': setting.dispatch_mode,
        'batch_scope': setting.batch_scope,
        'max_orders_per_driver': max(1, min(5, int(setting.max_orders_per_driver or 2))),
        'max_pickup_distance_km': round(float(setting.max_pickup_distance_km or 0.8), 2),
        'max_detour_km': round(float(setting.max_detour_km or 2.5), 2),
        'max_detour_minutes': int(setting.max_detour_minutes or 7),
        'max_prep_gap_minutes': int(setting.max_prep_gap_minutes or 10),
        'extra_drop_bonus': str(setting.extra_drop_bonus if setting.extra_drop_bonus is not None else Decimal('10.00')),
        'allow_supervisor_multi_assign': bool(setting.allow_supervisor_multi_assign),
        'auto_batch_on_surge': bool(setting.auto_batch_on_surge),
        'cod_max_ceiling': str(setting.cod_max_ceiling if setting.cod_max_ceiling is not None else Decimal('500.00')),
        'dispatch_config_version': int(setting.dispatch_config_version or 1),
    }


def is_fleet_in_surge():
    """Lightweight surge check based on active uncompleted orders vs online drivers."""
    try:
        from apps.deliveries.models import DriverProfile, DeliveryTrip
        online_count = DriverProfile.objects.filter(is_online=True).count()
        if online_count <= 0:
            return False
        active_orders = DeliveryTrip.objects.filter(status__in=ACTIVE_TRIP_STATUSES).count()
        return (active_orders / max(1, online_count)) >= 1.5
    except Exception:
        return False


def get_effective_dispatch_settings(setting=None):
    data = serialize_dispatch_settings(setting)
    mode = data['dispatch_mode']
    if mode == PlatformSetting.DispatchMode.SINGLE and data['auto_batch_on_surge']:
        if is_fleet_in_surge():
            mode = PlatformSetting.DispatchMode.SMART_BATCH
            data['surge_batch_active'] = True
        else:
            data['surge_batch_active'] = False
    else:
        data['surge_batch_active'] = False

    data['effective_mode'] = mode
    if mode == PlatformSetting.DispatchMode.SMART_BATCH:
        data['effective_max_orders'] = max(1, min(5, int(data['max_orders_per_driver'])))
    else:
        data['effective_max_orders'] = 1
    return data


def get_driver_active_trips(driver_user, exclude_trip_id=None, statuses=None):
    from apps.deliveries.models import DeliveryTrip
    if not driver_user:
        return DeliveryTrip.objects.none()
    qs = (
        DeliveryTrip.objects.filter(
            driver=driver_user,
            status__in=statuses or ACTIVE_TRIP_STATUSES,
        )
        .select_related('order', 'order__restaurant', 'order__delivery_address', 'batch')
        .order_by('delivery_sequence', 'pickup_sequence', 'accepted_at', 'offered_at')
    )
    if exclude_trip_id:
        qs = qs.exclude(id=exclude_trip_id)
    return qs


def count_driver_active_trips(driver_user, exclude_trip_id=None):
    return get_driver_active_trips(driver_user, exclude_trip_id=exclude_trip_id).count()


def sync_driver_busy_flag(driver_user, exclude_trip_id=None):
    """
    Sets driver_profile.is_busy based on active trips vs effective_max_orders.
    In SINGLE mode: busy when active_trips >= 1.
    In SMART_BATCH mode: busy only when active_trips >= max_orders_per_driver.
    """
    if not driver_user or not hasattr(driver_user, 'driver_profile'):
        return 0, False
    profile = driver_user.driver_profile
    active_count = count_driver_active_trips(driver_user, exclude_trip_id=exclude_trip_id)
    eff = get_effective_dispatch_settings()
    max_orders = max(1, int(eff['effective_max_orders']))
    should_be_busy = active_count >= max_orders if active_count > 0 else False
    if profile.is_busy != should_be_busy:
        profile.is_busy = should_be_busy
        profile.save(update_fields=['is_busy'])
    if active_count == 0 and getattr(profile, 'pending_suspension', False):
        try:
            from apps.deliveries.suspension_service import apply_pending_suspension_if_idle
            apply_pending_suspension_if_idle(driver_user)
        except Exception:
            pass
    return active_count, should_be_busy


def update_batch_status_if_complete(batch_id):
    if not batch_id:
        return
    from apps.deliveries.models import DeliveryBatch, DeliveryTrip
    batch = DeliveryBatch.objects.filter(id=batch_id).first()
    if not batch:
        return
    remaining = batch.trips.exclude(status__in=[DeliveryTrip.Status.COMPLETED, DeliveryTrip.Status.CANCELLED]).count()
    if remaining == 0 and batch.status == DeliveryBatch.Status.ACTIVE:
        has_completed = batch.trips.filter(status=DeliveryTrip.Status.COMPLETED).exists()
        batch.status = DeliveryBatch.Status.COMPLETED if has_completed else DeliveryBatch.Status.CANCELLED
        batch.completed_at = timezone.now()
        batch.save(update_fields=['status', 'completed_at'])


def compute_order_cod_amount(order):
    if getattr(order, 'payment_method', None) == Order.PaymentMethod.COD:
        return Decimal(str(order.total_amount or '0.00'))
    return Decimal('0.00')


def check_cod_ceiling(driver_profile, extra_orders, max_cod=None):
    """Returns (ok, projected_cod, ceiling)."""
    if max_cod is None:
        max_cod = Decimal(str(PlatformSetting.get_settings().cod_max_ceiling or '500.00'))
    else:
        max_cod = Decimal(str(max_cod))
    current_cash = Decimal(str(driver_profile.cash_in_hand or '0.00'))
    # Include COD from currently active trips the driver hasn't handed in yet
    active_cod = Decimal('0.00')
    for trip in get_driver_active_trips(driver_profile.user):
        active_cod += compute_order_cod_amount(trip.order)
    added_cod = sum((compute_order_cod_amount(o) for o in extra_orders), Decimal('0.00'))
    projected = current_cash + active_cod + added_cod
    return projected <= max_cod, projected, max_cod


def calculate_detour_metrics(existing_orders, new_order):
    """
    Estimates added road distance (km) and minutes for adding `new_order` to `existing_orders`.
    Uses OSRM if reachable; falls back gracefully to calibrated Haversine (1.35x road factor, 25 km/h).
    """
    all_orders = list(existing_orders) + [new_order]
    if len(all_orders) < 2:
        return 0.0, 0.0, 0.0

    ref = existing_orders[0]
    r1_lat, r1_lng, c1_lat, c1_lng = _get_order_coords(ref)
    r2_lat, r2_lng, c2_lat, c2_lng = _get_order_coords(new_order)

    pickup_dist = 0.0
    if r1_lat and r1_lng and r2_lat and r2_lng:
        pickup_dist = haversine_distance_km(r1_lat, r1_lng, r2_lat, r2_lng)

    # Try OSRM multi-stop route delta vs direct first-order route
    base_km = haversine_distance_km(r1_lat, r1_lng, c1_lat, c1_lng) * 1.35 if (r1_lat and c1_lat) else 0.0
    base_min = (base_km / 25.0) * 60.0

    # Optimized route distance: R1 -> R2 -> closest dropoff -> farthest dropoff
    if r2_lat and c2_lat and r1_lat and c1_lat:
        seq_km_a = (
            pickup_dist
            + haversine_distance_km(r2_lat, r2_lng, c1_lat, c1_lng)
            + haversine_distance_km(c1_lat, c1_lng, c2_lat, c2_lng)
        ) * 1.35
        seq_km_b = (
            pickup_dist
            + haversine_distance_km(r2_lat, r2_lng, c2_lat, c2_lng)
            + haversine_distance_km(c2_lat, c2_lng, c1_lat, c1_lng)
        ) * 1.35
        combined_km = min(seq_km_a, seq_km_b)
        detour_km = max(0.0, combined_km - base_km)
        # Try OSRM quickly only if both coords exist and detour seems plausible (< 10 km)
        if detour_km < 10.0:
            try:
                import requests
                from apps.deliveries.osrm_service import get_osrm_base_url
                osrm_base = get_osrm_base_url()
                if osrm_base:
                    url_base = f"{osrm_base}/route/v1/driving/{r1_lng},{r1_lat};{c1_lng},{c1_lat}?overview=false"
                    url_combo = (
                        f"{osrm_base}/route/v1/driving/"
                        f"{r1_lng},{r1_lat};{r2_lng},{r2_lat};{c1_lng},{c1_lat};{c2_lng},{c2_lat}?overview=false"
                    )
                    if seq_km_b < seq_km_a:
                        url_combo = (
                            f"{osrm_base}/route/v1/driving/"
                            f"{r1_lng},{r1_lat};{r2_lng},{r2_lat};{c2_lng},{c2_lat};{c1_lng},{c1_lat}?overview=false"
                        )
                    rb = requests.get(url_base, timeout=1.2)
                    rc = requests.get(url_combo, timeout=1.2)
                    if rb.status_code == 200 and rc.status_code == 200:
                        db = rb.json().get('routes', [{}])[0]
                        dc = rc.json().get('routes', [{}])[0]
                        if db and dc:
                            dk = max(0.0, (float(dc.get('distance', 0)) - float(db.get('distance', 0))) / 1000.0)
                            dm = max(0.0, (float(dc.get('duration', 0)) - float(db.get('duration', 0))) / 60.0)
                            return round(pickup_dist, 2), round(dk, 2), round(dm, 1)
            except Exception:
                pass
        detour_min = (detour_km / 25.0) * 60.0 + (2.0 if pickup_dist > 0.05 else 0.0)
        return round(pickup_dist, 2), round(detour_km, 2), round(detour_min, 1)

    return round(pickup_dist, 2), 0.0, 0.0


def evaluate_batch_compatibility(existing_orders, new_order, settings_dict=None):
    """
    Validates whether `new_order` can be auto-batched with `existing_orders`.
    Returns (compatible: bool, reason: str, metrics: dict).
    """
    if settings_dict is None:
        settings_dict = get_effective_dispatch_settings()

    if not existing_orders:
        return True, 'ok', {'pickup_dist_km': 0.0, 'detour_km': 0.0, 'detour_minutes': 0.0}

    # Never auto-batch large orders
    if getattr(new_order, 'is_large_order', False) or any(getattr(o, 'is_large_order', False) for o in existing_orders):
        return False, 'الطلبات الكبيرة لا تُدمج تلقائياً', {}

    max_orders = max(1, int(settings_dict.get('effective_max_orders', 2)))
    if len(existing_orders) + 1 > max_orders:
        return False, f'تجاوز الحد الأقصى ({max_orders} طلبات)', {}

    same_store = all(str(o.restaurant_id) == str(new_order.restaurant_id) for o in existing_orders)
    if settings_dict.get('batch_scope') == PlatformSetting.BatchScope.SAME_STORE and not same_store:
        return False, 'نطاق الدمج مضبوط على نفس المتجر فقط', {}

    # Prep-time compatibility window (don't cool hot food waiting for a long-prep order)
    max_prep_gap = int(settings_dict.get('max_prep_gap_minutes', 10))
    ref_prep = int(getattr(existing_orders[0].restaurant, 'estimated_prep_time_minutes', 25) or 25)
    new_prep = int(getattr(new_order.restaurant, 'estimated_prep_time_minutes', 25) or 25)
    if not same_store and abs(ref_prep - new_prep) > max_prep_gap:
        return False, f'فارق وقت التحضير كبير ({abs(ref_prep - new_prep)} د)', {}

    pickup_dist, detour_km, detour_min = calculate_detour_metrics(existing_orders, new_order)

    max_pickup = float(settings_dict.get('max_pickup_distance_km', 0.8))
    if not same_store and pickup_dist > max_pickup:
        return False, f'المسافة بين المتجرين ({pickup_dist} كم) تتجاوز الحد ({max_pickup} كم)', {
            'pickup_dist_km': pickup_dist, 'detour_km': detour_km, 'detour_minutes': detour_min,
        }

    # Bearing check when stores differ and customer coordinates are present
    if not same_store:
        r1_lat, r1_lng, c1_lat, c1_lng = _get_order_coords(existing_orders[0])
        r2_lat, r2_lng, c2_lat, c2_lng = _get_order_coords(new_order)
        if all([r1_lat, r1_lng, c1_lat, c1_lng, r2_lat, r2_lng, c2_lat, c2_lng]):
            b1 = _bearing_degrees(r1_lat, r1_lng, c1_lat, c1_lng)
            b2 = _bearing_degrees(r2_lat, r2_lng, c2_lat, c2_lng)
            if _angle_diff(b1, b2) > 75.0 and detour_km > 1.5:
                return False, 'اتجاه التوصيل معاكس للمسار الحالي', {
                    'pickup_dist_km': pickup_dist, 'detour_km': detour_km, 'detour_minutes': detour_min,
                }

    max_detour_km = float(settings_dict.get('max_detour_km', 2.5))
    max_detour_min = int(settings_dict.get('max_detour_minutes', 7))
    if detour_km > max_detour_km or detour_min > max_detour_min:
        return False, f'الانحراف (+{detour_km} كم / +{detour_min} د) يتجاوز الحد المسموح', {
            'pickup_dist_km': pickup_dist, 'detour_km': detour_km, 'detour_minutes': detour_min,
        }

    return True, 'ok', {
        'pickup_dist_km': pickup_dist,
        'detour_km': detour_km,
        'detour_minutes': detour_min,
        'same_store': same_store,
    }


def build_optimized_stop_sequence(orders):
    """
    Orders a list of orders for optimal pickup & dropoff (nearest-neighbor starting from first store).
    Returns list of dicts: [{'order': order, 'pickup_sequence': int, 'delivery_sequence': int}, ...]
    """
    order_list = list(orders)
    if not order_list:
        return []
    if len(order_list) == 1:
        return [{'order': order_list[0], 'pickup_sequence': 1, 'delivery_sequence': 1}]

    # Pickup sequence: group by store starting from first order's store
    start_lat, start_lng, _, _ = _get_order_coords(order_list[0])
    pickup_remaining = list(order_list)
    pickup_order = []
    cur_lat, cur_lng = start_lat, start_lng
    while pickup_remaining:
        pickup_remaining.sort(key=lambda o: haversine_distance_km(cur_lat, cur_lng, *_get_order_coords(o)[:2]))
        nxt = pickup_remaining.pop(0)
        pickup_order.append(nxt)
        cur_lat, cur_lng = _get_order_coords(nxt)[:2]

    # Delivery sequence: nearest-neighbor starting from last pickup stop
    dropoff_remaining = list(order_list)
    dropoff_order = []
    while dropoff_remaining:
        dropoff_remaining.sort(key=lambda o: haversine_distance_km(cur_lat, cur_lng, *_get_order_coords(o)[2:]))
        nxt = dropoff_remaining.pop(0)
        dropoff_order.append(nxt)
        cur_lat, cur_lng = _get_order_coords(nxt)[2:]

    pickup_idx = {str(o.id): i + 1 for i, o in enumerate(pickup_order)}
    dropoff_idx = {str(o.id): i + 1 for i, o in enumerate(dropoff_order)}
    return [
        {
            'order': o,
            'pickup_sequence': pickup_idx[str(o.id)],
            'delivery_sequence': dropoff_idx[str(o.id)],
        }
        for o in order_list
    ]


def calculate_batch_driver_earnings(order, is_extra_drop=False, settings_dict=None):
    """Base earnings for primary drop; fixed extra_drop_bonus for additional batched drops."""
    if is_extra_drop:
        if settings_dict is None:
            settings_dict = serialize_dispatch_settings()
        return Decimal(str(settings_dict.get('extra_drop_bonus', '10.00')))
    from apps.deliveries.models import resolve_order_driver_earnings
    return resolve_order_driver_earnings(order)

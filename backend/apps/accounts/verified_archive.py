import logging
import math
from django.core.cache import cache

logger = logging.getLogger(__name__)


def _haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def lookup_verified_address(lat: float, lng: float, radius_m: float = 18.0) -> dict | None:
    """
    Looks up the nearest verified delivery address within `radius_m` meters.
    Returns formatted reverse-geocode dict or None.
    """
    from apps.accounts.models import VerifiedDeliveryAddress

    deg_pad = radius_m / 90000.0
    candidates = list(
        VerifiedDeliveryAddress.objects.filter(
            latitude__gte=lat - deg_pad,
            latitude__lte=lat + deg_pad,
            longitude__gte=lng - deg_pad,
            longitude__lte=lng + deg_pad,
        )
    )
    if not candidates:
        return None

    best = None
    best_score = None
    for cand in candidates:
        dist = _haversine_m(lat, lng, cand.latitude, cand.longitude)
        if dist > radius_m:
            continue
        # Strongly prefer higher-delivery-count points when distances are comparable
        score = dist - min(cand.delivery_count, 20) * 0.4
        if best is None or score < best_score:
            best = cand
            best_score = score

    if not best:
        return None

    return {
        'kind': 'verified',
        'house_number': (best.building_number or '').strip(),
        'building_name': (best.landmark or '').strip(),
        'street': (best.street or '').strip(),
        'district': (best.district or '').strip(),
        'city': (best.city or '').strip(),
        'state': '',
    }


def upsert_verified_point(
    *,
    lat: float,
    lng: float,
    street: str,
    building_number: str = '',
    district: str = '',
    city: str = '',
    landmark: str = '',
) -> 'VerifiedDeliveryAddress | None':
    from apps.accounts.models import VerifiedDeliveryAddress
    from apps.accounts.meili_places import index_places_meilisearch, make_place_doc
    from apps.accounts.place_search import index_place

    clean_street = (street or '').strip()[:255]
    if not clean_street or clean_street in ('موقعي الحالي', 'عنوان غير محدد'):
        return None

    clean_bldg = (building_number or '').strip()[:50]
    clean_district = (district or '').strip()[:128]
    clean_city = (city or '').strip()[:128]
    clean_landmark = (landmark or '').strip()[:255]

    deg_pad = 15.0 / 90000.0
    nearby = VerifiedDeliveryAddress.objects.filter(
        latitude__gte=lat - deg_pad,
        latitude__lte=lat + deg_pad,
        longitude__gte=lng - deg_pad,
        longitude__lte=lng + deg_pad,
    )
    matched = None
    for row in nearby:
        if _haversine_m(lat, lng, row.latitude, row.longitude) <= 14.0:
            if row.street.strip().lower() == clean_street.lower() and row.building_number.strip() == clean_bldg:
                matched = row
                break

    if matched:
        matched.delivery_count += 1
        if clean_district and not matched.district:
            matched.district = clean_district
        if clean_city and not matched.city:
            matched.city = clean_city
        if clean_landmark and not matched.landmark:
            matched.landmark = clean_landmark
        matched.save()
        record = matched
    else:
        record = VerifiedDeliveryAddress.objects.create(
            street=clean_street,
            building_number=clean_bldg,
            district=clean_district,
            city=clean_city,
            landmark=clean_landmark,
            latitude=float(lat),
            longitude=float(lng),
            delivery_count=1,
        )

    cache.delete(f"revgeo:v4:{round(lat, 5)}:{round(lng, 5)}")

    # Sync high-priority verified point into Meilisearch + Redis place autocomplete
    parts = [p for p in [clean_landmark, clean_street, clean_district, clean_city] if p]
    label = '، '.join(dict.fromkeys(parts)) or clean_street
    if clean_bldg and f"عمارة {clean_bldg}" not in label:
        label = f"عمارة {clean_bldg}، {label}"
    try:
        index_place(label, lat, lng, source='verified_delivery', score=120.0)
        index_places_meilisearch([
            make_place_doc(
                display_name=label,
                lat=lat,
                lng=lng,
                source='verified_delivery',
                priority=200,
                name_ar=label,
                name=label,
                city=clean_city,
                district=clean_district,
            )
        ])
    except Exception as e:
        logger.debug(f"Verified address search indexing skipped: {e}")

    return record


def record_verified_delivery(order) -> 'VerifiedDeliveryAddress | None':
    """Saves a customer's confirmed delivery coordinate & address upon order completion."""
    snap = getattr(order, 'delivery_address_snapshot', None) or {}
    addr = getattr(order, 'delivery_address', None)

    raw_lat = snap.get('latitude') if snap.get('latitude') is not None else getattr(addr, 'latitude', None)
    raw_lng = snap.get('longitude') if snap.get('longitude') is not None else getattr(addr, 'longitude', None)
    if raw_lat is None or raw_lng is None:
        return None
    try:
        lat = float(raw_lat)
        lng = float(raw_lng)
    except (TypeError, ValueError):
        return None

    street = (snap.get('street') or getattr(addr, 'street', '') or '').strip()
    building_number = (snap.get('building_number') or getattr(addr, 'building_number', '') or '').strip()
    zone = getattr(order, 'delivery_zone', None)
    city = (getattr(zone, 'city', '') or '').strip()
    district = (getattr(zone, 'name', '') or '').strip()

    return upsert_verified_point(
        lat=lat,
        lng=lng,
        street=street,
        building_number=building_number,
        district=district,
        city=city,
    )

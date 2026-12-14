import hashlib
import json
import re
import uuid
import logging
from django.conf import settings

logger = logging.getLogger(__name__)

_ARABIC_DIACRITICS_RE = re.compile(r'[\u064B-\u065F\u0670\u0640]')
_NON_WORD_RE = re.compile(r'[^\w\s\u0600-\u06FF]', re.UNICODE)

PLACES_ITEMS_KEY = 'places:items:v1'
PLACES_PFX_PREFIX = 'places:pfx:v1:'
PLACES_SEEDED_KEY = 'places:seeded:v1'


_search_redis_client = None


def get_search_redis():
    """Returns a module-level pooled decoded Redis client for the place prefix index."""
    global _search_redis_client
    if _search_redis_client is not None:
        return _search_redis_client
    try:
        import redis
        pool = redis.ConnectionPool.from_url(
            settings.REDIS_URL,
            decode_responses=True,
            max_connections=20,
            socket_connect_timeout=2,
            socket_timeout=2,
        )
        _search_redis_client = redis.Redis(connection_pool=pool)
        return _search_redis_client
    except Exception as e:
        logger.warning(f"Redis place search unavailable: {e}")
        return None


def normalize_arabic_text(text: str) -> str:
    """Normalizes Arabic & Latin text for forgiving prefix matching."""
    if not text:
        return ''
    s = _ARABIC_DIACRITICS_RE.sub('', str(text).strip().lower())
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا')
    s = s.replace('ة', 'ه').replace('ى', 'ي')
    s = _NON_WORD_RE.sub(' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def _extract_prefixes(text: str, min_len: int = 2, max_len: int = 12):
    norm = normalize_arabic_text(text)
    prefixes = set()
    for word in norm.split():
        if len(word) < min_len:
            continue
        limit = min(len(word), max_len)
        for i in range(min_len, limit + 1):
            prefixes.add(word[:i])
    return prefixes


def index_place(display_name: str, lat: float, lng: float, source: str = 'redis', score: float = 10.0, r=None):
    """Stores a place in Redis Hash and indexes all word prefixes into Sorted Sets."""
    if not display_name or lat is None or lng is None:
        return False
    r = r or get_search_redis()
    if not r:
        return False

    norm_name = normalize_arabic_text(display_name)
    if not norm_name:
        return False

    place_id = hashlib.md5(f"{norm_name}:{round(float(lat), 4)}:{round(float(lng), 4)}".encode('utf-8')).hexdigest()[:16]
    payload = json.dumps({
        'display_name': display_name,
        'lat': float(lat),
        'lng': float(lng),
        'source': source,
    }, ensure_ascii=False)

    prefixes = _extract_prefixes(display_name)
    if not prefixes:
        return False

    try:
        pipe = r.pipeline(transaction=False)
        pipe.hset(PLACES_ITEMS_KEY, place_id, payload)
        for pfx in prefixes:
            pipe.zadd(f"{PLACES_PFX_PREFIX}{pfx}", {place_id: float(score)})
        pipe.execute()
        return True
    except Exception as e:
        logger.warning(f"Failed to index place in Redis: {e}")
        return False


def index_places_batch(items: list, default_score: float = 10.0):
    """Batch-indexes a list of place dicts into Redis in a single pipeline."""
    if not items:
        return 0
    r = get_search_redis()
    if not r:
        return 0

    count = 0
    try:
        pipe = r.pipeline(transaction=False)
        for item in items:
            name = item.get('display_name') or ''
            lat = item.get('lat')
            lng = item.get('lng')
            if not name or lat is None or lng is None:
                continue
            norm_name = normalize_arabic_text(name)
            if not norm_name:
                continue
            place_id = hashlib.md5(f"{norm_name}:{round(float(lat), 4)}:{round(float(lng), 4)}".encode('utf-8')).hexdigest()[:16]
            payload = json.dumps({
                'display_name': name,
                'lat': float(lat),
                'lng': float(lng),
                'source': item.get('source', 'redis'),
            }, ensure_ascii=False)
            prefixes = _extract_prefixes(name)
            if not prefixes:
                continue
            pipe.hset(PLACES_ITEMS_KEY, place_id, payload)
            sc = float(item.get('score', default_score))
            for pfx in prefixes:
                pipe.zadd(f"{PLACES_PFX_PREFIX}{pfx}", {place_id: sc})
            count += 1
        if count > 0:
            pipe.execute()
    except Exception as e:
        logger.warning(f"Redis batch index warning: {e}")
    return count


def search_places_redis(query: str, limit: int = 8) -> list:
    """Sub-millisecond prefix search across indexed places in Redis."""
    norm = normalize_arabic_text(query)
    tokens = [t[:12] for t in norm.split() if len(t) >= 2]
    if not tokens:
        return []

    r = get_search_redis()
    if not r:
        return []

    try:
        if len(tokens) == 1:
            place_ids = r.zrevrange(f"{PLACES_PFX_PREFIX}{tokens[0]}", 0, limit * 2 - 1)
        else:
            keys = [f"{PLACES_PFX_PREFIX}{tok}" for tok in tokens[:4]]
            tmp_key = f"places:tmp:{uuid.uuid4().hex[:12]}"
            r.zinterstore(tmp_key, keys, aggregate='SUM')
            r.expire(tmp_key, 5)
            place_ids = r.zrevrange(tmp_key, 0, limit * 2 - 1)
            r.delete(tmp_key)

        if not place_ids:
            return []

        raw_items = r.hmget(PLACES_ITEMS_KEY, place_ids)
        results = []
        seen = set()
        for raw in raw_items:
            if not raw:
                continue
            try:
                obj = json.loads(raw)
                key = f"{obj['display_name']}:{round(obj['lat'], 4)}:{round(obj['lng'], 4)}"
                if key in seen:
                    continue
                seen.add(key)
                results.append(obj)
                if len(results) >= limit:
                    break
            except Exception:
                continue
        return results
    except Exception as e:
        logger.warning(f"Redis prefix search warning: {e}")
        return []


def ensure_places_seeded(force: bool = False):
    """Seeds DeliveryZones, Restaurants, and saved Addresses into Redis once."""
    r = get_search_redis()
    if not r:
        return 0
    if not force and r.get(PLACES_SEEDED_KEY):
        return 0

    items = []
    try:
        from apps.restaurants.models import DeliveryZone, Restaurant
        from apps.accounts.models import Address

        for z in DeliveryZone.objects.filter(is_active=True):
            poly = z.polygon_coordinates or []
            if poly:
                lat = sum(float(p[0]) for p in poly) / len(poly)
                lng = sum(float(p[1]) for p in poly) / len(poly)
                label = f"{z.name}، {z.city}" if z.city and z.city not in z.name else z.name
                items.append({'display_name': label, 'lat': lat, 'lng': lng, 'source': 'zone', 'score': 100.0})

        for rest in Restaurant.objects.filter(is_active=True).exclude(latitude__isnull=True).exclude(longitude__isnull=True):
            label = f"{rest.name}، {rest.address_text}" if rest.address_text else rest.name
            items.append({'display_name': label, 'lat': float(rest.latitude), 'lng': float(rest.longitude), 'source': 'store', 'score': 50.0})

        for addr in Address.objects.exclude(latitude__isnull=True).exclude(longitude__isnull=True).order_by('-id')[:300]:
            if addr.street:
                items.append({'display_name': addr.street, 'lat': float(addr.latitude), 'lng': float(addr.longitude), 'source': 'address', 'score': 25.0})

        seeded_count = index_places_batch(items)
        r.set(PLACES_SEEDED_KEY, '1', ex=3600 * 6)
        return seeded_count
    except Exception as e:
        logger.warning(f"Redis places seed warning: {e}")
        return 0

import gzip
import logging
import orjson
from django.core.cache import cache
from django.http import HttpResponse
from core.renderers import default_json_serializer

logger = logging.getLogger(__name__)

# Sentinel placed in cached imgproxy URLs so SSR, browser, and mobile share 1 Redis entry.
ORIGIN_PLACEHOLDER = '__FOXSHOP_ORIGIN__'
ORIGIN_PLACEHOLDER_BYTES = b'http://__FOXSHOP_ORIGIN__'
ORIGIN_PLACEHOLDER_HTTPS_BYTES = b'https://__FOXSHOP_ORIGIN__'


def get_request_origin(request) -> str:
    """Return canonical scheme://host for imgproxy URLs (matches core.image_utils)."""
    from core.image_utils import _is_https_request
    scheme = 'https' if _is_https_request(request) else 'http'
    try:
        host = request.get_host()
    except Exception:
        host = 'localhost'
    if host.endswith(':8100'):
        host = host[:-5] + ':8180'
    return f'{scheme}://{host}'


def dumps_json_bytes(data) -> bytes:
    """Serialize data directly to UTF-8 JSON bytes using orjson."""
    return orjson.dumps(data, default=default_json_serializer)


def _redis_client():
    """Return the underlying redis-py client if Django's RedisCache is active."""
    try:
        inner = getattr(cache, '_cache', None)
        if inner is not None and hasattr(inner, 'get_client'):
            return inner.get_client()
    except Exception:
        pass
    return None


def get_cached_bytes(key: str) -> bytes | None:
    """Fetch pre-serialized raw bytes from Redis (bypassing pickle) with LocMem fallback."""
    client = _redis_client()
    if client is not None:
        try:
            full_key = cache.make_key(key)
            val = client.get(full_key)
            if val is not None:
                return val if isinstance(val, (bytes, bytearray)) else bytes(val)
            return None
        except Exception as exc:
            logger.debug('Redis raw get fallback for %s: %s', key, exc)
    val = cache.get(key)
    if isinstance(val, (bytes, bytearray)):
        return bytes(val)
    return None


def set_cached_bytes(key: str, raw_bytes: bytes, timeout: int | None = 120) -> None:
    """Store pre-serialized raw bytes in Redis (bypassing pickle) with LocMem fallback."""
    client = _redis_client()
    if client is not None:
        try:
            full_key = cache.make_key(key)
            if timeout is None:
                client.set(full_key, raw_bytes)
            else:
                client.setex(full_key, int(timeout), raw_bytes)
            return
        except Exception as exc:
            logger.debug('Redis raw set fallback for %s: %s', key, exc)
    cache.set(key, raw_bytes, timeout)


def normalize_bytes_origin(raw_bytes: bytes, origin: str) -> bytes:
    """Replace this request's origin prefix with the shared placeholder before caching."""
    if not origin:
        return raw_bytes
    origin_b = origin.encode('utf-8')
    return raw_bytes.replace(origin_b + b'/imgproxy/', ORIGIN_PLACEHOLDER_BYTES + b'/imgproxy/')


def hydrate_bytes_origin(raw_bytes: bytes, origin: str) -> bytes:
    """Substitute the caller's origin into cached imgproxy URLs in C-speed bytes.replace."""
    if ORIGIN_PLACEHOLDER_BYTES not in raw_bytes and ORIGIN_PLACEHOLDER_HTTPS_BYTES not in raw_bytes:
        return raw_bytes
    origin_b = origin.encode('utf-8')
    return (
        raw_bytes
        .replace(ORIGIN_PLACEHOLDER_BYTES + b'/imgproxy/', origin_b + b'/imgproxy/')
        .replace(ORIGIN_PLACEHOLDER_HTTPS_BYTES + b'/imgproxy/', origin_b + b'/imgproxy/')
    )


def strip_vary_cookie(response: HttpResponse) -> HttpResponse:
    """Drop Cookie from Vary header on public AllowAny catalog endpoints for better proxy/browser caching."""
    vary = response.headers.get('Vary')
    if not vary:
        return response
    parts = [p.strip() for p in vary.split(',') if p.strip() and p.strip().lower() != 'cookie']
    if parts:
        response['Vary'] = ', '.join(parts)
    else:
        del response['Vary']
    return response


class PreSerializedJSONResponse(HttpResponse):
    """
    Sends pre-serialized JSON bytes directly with zero DRF/orjson re-encoding on cache HIT.
    Provides a lazy `.data` property so DRF APIClient tests continue working unchanged.
    """

    def __init__(self, raw_bytes: bytes, status: int = 200, headers: dict | None = None):
        super().__init__(raw_bytes, status=status, content_type='application/json; charset=utf-8')
        if headers:
            for k, v in headers.items():
                self[k] = v

    @property
    def data(self):
        return orjson.loads(self.content)


# ---------------------------------------------------------------------------
# Scoped Cache Version Management
# ---------------------------------------------------------------------------

def _get_version(key: str) -> int:
    val = cache.get(key)
    if val is None:
        cache.set(key, 1, None)
        return 1
    try:
        return int(val)
    except (TypeError, ValueError):
        cache.set(key, 1, None)
        return 1


def _bump_version(key: str) -> int:
    try:
        return int(cache.incr(key))
    except Exception:
        curr = cache.get(key)
        new_ver = (int(curr) + 1) if curr is not None else 2
        cache.set(key, new_ver, None)
        return new_ver


def get_search_version() -> int:
    return _get_version('foxshop:search:version')


def get_home_version() -> int:
    return _get_version('foxshop:ver:home')


def get_restaurants_version() -> int:
    return _get_version('foxshop:ver:restaurants')


def get_sectors_version() -> int:
    return _get_version('foxshop:ver:sectors')


def get_zones_version() -> int:
    return _get_version('foxshop:ver:zones')


def get_menu_version(restaurant_id) -> int:
    return _get_version(f'foxshop:ver:menu:{restaurant_id}')


def invalidate_menu_cache(restaurant_id=None) -> None:
    if restaurant_id:
        _bump_version(f'foxshop:ver:menu:{restaurant_id}')


def invalidate_sectors_cache() -> None:
    _bump_version('foxshop:ver:sectors')
    _bump_version('foxshop:ver:home')


def invalidate_zones_cache() -> None:
    _bump_version('foxshop:ver:zones')
    _bump_version('foxshop:ver:restaurants')
    _bump_version('foxshop:ver:home')


def invalidate_catalog_versions(
    *,
    search: bool = True,
    home: bool = True,
    restaurants: bool = True,
    sectors: bool = False,
    zones: bool = False,
    coupons: bool = False,
    restaurant_id=None,
) -> None:
    if search:
        _bump_version('foxshop:search:version')
    if home:
        _bump_version('foxshop:ver:home')
    if restaurants:
        _bump_version('foxshop:ver:restaurants')
    if sectors:
        _bump_version('foxshop:ver:sectors')
    if zones:
        _bump_version('foxshop:ver:zones')
    if coupons:
        _bump_version('foxshop:ver:coupons')
    if restaurant_id:
        invalidate_menu_cache(restaurant_id)


def get_coupons_version() -> int:
    return _get_version('foxshop:ver:coupons')


def invalidate_coupons_cache() -> None:
    _bump_version('foxshop:ver:coupons')


def get_auth_user_cache_key(user_id) -> str:
    return f'auth_user_v1:{user_id}'


def invalidate_auth_user_cache(user_id) -> None:
    if user_id:
        cache.delete(get_auth_user_cache_key(user_id))


def get_unread_notif_cache_key(user_id) -> str:
    return f'notif_unread_v1:{user_id}'


def invalidate_unread_notif_cache(user_id) -> None:
    if user_id:
        cache.delete(get_unread_notif_cache_key(user_id))


def apply_safe_limit(queryset, request, default_limit: int = 50, max_limit: int = 200):
    """
    Backward-compatible safe cap for unpaginated list endpoints.
    Keeps plain JSON array shape unchanged while preventing unbounded table scans.
    """
    raw = request.query_params.get('limit') if request else None
    if raw is not None and str(raw).strip() != '':
        try:
            lim = int(raw)
            if lim <= 0:
                lim = default_limit
            lim = min(lim, max_limit)
        except (TypeError, ValueError):
            lim = default_limit
    else:
        lim = default_limit
    return queryset[:lim]

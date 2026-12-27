"""
Unified Routing Service for Nawlny Deliveries.
Respects PlatformSetting.routing_provider ('OSRM' vs 'GOOGLE'):
- When 'GOOGLE' and server key is configured, queries Google Directions API (cached / fallback-safe).
- Automatically falls back to local OSRM (and public OSRM) when key is missing or Google fails.
Provides driving distance, duration, and encoded polyline route calculation.
"""
import logging
import re
import requests
from django.conf import settings

logger = logging.getLogger(__name__)

PUBLIC_OSRM_URL = 'https://router.project-osrm.org'
_HTML_TAG_RE = re.compile(r'<[^>]+>')
_HTTP_SESSION = requests.Session()


def get_active_routing_config():
    """Returns (provider, google_server_key, allow_fallback)."""
    try:
        from apps.accounts.models import PlatformSetting
        ps = PlatformSetting.get_settings()
        provider = (getattr(ps, 'routing_provider', 'OSRM') or 'OSRM').upper()
        key = (getattr(ps, 'google_maps_server_key', '') or '').strip()
        fallback = bool(getattr(ps, 'map_auto_fallback_to_osm', True))
        return provider, key, fallback
    except Exception:
        return 'OSRM', '', True


def _get_google_driving_route(origin_lat, origin_lng, dest_lat, dest_lng, api_key, overview=False):
    """Query Google Directions API and return the same normalized dict as OSRM."""
    try:
        params = {
            'origin': f"{float(origin_lat)},{float(origin_lng)}",
            'destination': f"{float(dest_lat)},{float(dest_lng)}",
            'mode': 'driving',
            'language': 'ar',
            'key': api_key,
        }
        resp = _HTTP_SESSION.get(
            'https://maps.googleapis.com/maps/api/directions/json',
            params=params,
            timeout=5.0,
        )
        if resp.status_code != 200:
            return None
        data = resp.json() or {}
        if data.get('status') != 'OK':
            logger.warning(f"Google Directions status={data.get('status')} error={data.get('error_message', '')}")
            return None
        routes = data.get('routes') or []
        if not routes:
            return None
        route = routes[0]
        legs = route.get('legs') or []
        total_m = sum(leg.get('distance', {}).get('value', 0) for leg in legs)
        total_s = sum(leg.get('duration', {}).get('value', 0) for leg in legs)
        distance_km = round(total_m / 1000.0, 2)
        duration_mins = max(1, round(total_s / 60.0))
        result = {
            'distance_km': distance_km,
            'duration_mins': duration_mins,
            'duration_minutes': duration_mins,
            'polyline': (route.get('overview_polyline') or {}).get('points', '') if overview else '',
            'steps': [],
            'provider': 'GOOGLE',
            'success': True,
        }
        if overview and legs:
            for step in legs[0].get('steps', []):
                raw_inst = step.get('html_instructions', '') or ''
                clean_inst = _HTML_TAG_RE.sub(' ', raw_inst).strip()
                result['steps'].append({
                    'instruction': clean_inst,
                    'distance_meters': round((step.get('distance') or {}).get('value', 0)),
                    'distance_text': (step.get('distance') or {}).get('text', ''),
                    'duration_text': (step.get('duration') or {}).get('text', ''),
                    'maneuver': step.get('maneuver') or 'straight',
                    'start_location': step.get('start_location') or {},
                    'end_location': step.get('end_location') or {},
                })
        return result
    except Exception as e:
        logger.warning(f"Google Directions request failed: {e}")
        return None


def _get_google_multi_stop_route(waypoints, api_key):
    """Query Google Directions API for a multi-stop route across (lat, lng) waypoints."""
    if not waypoints or len(waypoints) < 2:
        return None
    try:
        origin = waypoints[0]
        dest = waypoints[-1]
        mids = waypoints[1:-1]
        params = {
            'origin': f"{float(origin[0])},{float(origin[1])}",
            'destination': f"{float(dest[0])},{float(dest[1])}",
            'mode': 'driving',
            'language': 'ar',
            'key': api_key,
        }
        if mids:
            params['waypoints'] = '|'.join(f"{float(lat)},{float(lng)}" for lat, lng in mids)
        resp = _HTTP_SESSION.get(
            'https://maps.googleapis.com/maps/api/directions/json',
            params=params,
            timeout=6.0,
        )
        if resp.status_code != 200:
            return None
        data = resp.json() or {}
        if data.get('status') != 'OK':
            return None
        routes = data.get('routes') or []
        if not routes:
            return None
        route = routes[0]
        legs = route.get('legs') or []
        total_m = sum(leg.get('distance', {}).get('value', 0) for leg in legs)
        total_s = sum(leg.get('duration', {}).get('value', 0) for leg in legs)
        return {
            'distance_km': round(total_m / 1000.0, 2),
            'duration_mins': max(1, round(total_s / 60.0)),
            'polyline': (route.get('overview_polyline') or {}).get('points', ''),
            'provider': 'GOOGLE',
            'success': True,
        }
    except Exception as e:
        logger.warning(f"Google multi-stop route failed: {e}")
        return None


def get_cairo_traffic_multiplier(now_dt=None) -> float:
    """
    Zero-cost heuristic rush-hour multiplier for Greater Cairo / Egypt when using static OSRM.
    Never applied to Google Directions responses (which already include live traffic).
    """
    from datetime import datetime
    from zoneinfo import ZoneInfo

    try:
        dt = now_dt or datetime.now(ZoneInfo('Africa/Cairo'))
        weekday = dt.weekday()  # Mon=0 .. Sun=6
        hm = dt.hour + dt.minute / 60.0
        # Sun-Thu morning rush (08:00 - 10:30)
        if weekday in (6, 0, 1, 2, 3) and 8.0 <= hm <= 10.5:
            return 1.35
        # Sun-Thu afternoon/return rush (14:00 - 17:30)
        if weekday in (6, 0, 1, 2, 3) and 14.0 <= hm <= 17.5:
            return 1.45
        # Thu-Fri evening peak (19:00 - 23:30)
        if weekday in (3, 4) and 19.0 <= hm <= 23.5:
            return 1.30
        return 1.10
    except Exception:
        return 1.10


def get_driving_route(origin_lat, origin_lng, dest_lat, dest_lng, overview=False):
    """
    Calculate driving route distance, duration, and optional encoded polyline.
    Uses Google Directions API when PlatformSetting.routing_provider == 'GOOGLE' (with server key),
    and falls back to local/public OSRM automatically when fallback is enabled.
    """
    provider, g_key, allow_fallback = get_active_routing_config()
    if provider == 'GOOGLE' and g_key:
        g_res = _get_google_driving_route(origin_lat, origin_lng, dest_lat, dest_lng, g_key, overview=overview)
        if g_res:
            return g_res
        if not allow_fallback:
            return None

    configured_url = getattr(settings, 'OSRM_BACKEND_URL', '').rstrip('/')
    base_urls = [u for u in [configured_url, PUBLIC_OSRM_URL] if u]
    seen = set()
    candidates = [u for u in base_urls if not (u in seen or seen.add(u))]

    params = "overview=full&geometries=polyline&steps=true" if overview else "overview=false"

    for base_url in candidates:
        endpoint = f"{base_url}/route/v1/driving/{origin_lng},{origin_lat};{dest_lng},{dest_lat}?{params}"
        timeout = 2.0 if 'osrm:' in base_url or 'localhost' in base_url else 5.0
        try:
            resp = _HTTP_SESSION.get(endpoint, timeout=timeout)
            if resp.status_code == 200:
                data = resp.json()
                routes = data.get('routes', [])
                if routes:
                    route = routes[0]
                    distance_km = round(route['distance'] / 1000.0, 2)
                    raw_duration_mins = max(1, round(route['duration'] / 60.0))
                    traffic_mult = get_cairo_traffic_multiplier()
                    duration_mins = max(1, round(raw_duration_mins * traffic_mult))
                    result = {
                        'distance_km': distance_km,
                        'raw_duration_mins': raw_duration_mins,
                        'traffic_multiplier': traffic_mult,
                        'duration_mins': duration_mins,
                        'duration_minutes': duration_mins,
                        'polyline': route.get('geometry', '') if overview else '',
                        'steps': [],
                        'provider': 'OSRM',
                        'success': True,
                    }
                    if overview and route.get('legs'):
                        for step in route['legs'][0].get('steps', []):
                            maneuver = step.get('maneuver', {})
                            loc = maneuver.get('location', [0, 0])
                            result['steps'].append({
                                'instruction': step.get('name') or maneuver.get('type', ''),
                                'distance_meters': round(step.get('distance', 0)),
                                'distance_text': f"{round(step.get('distance', 0))} م",
                                'duration_text': f"{max(1, round(step.get('duration', 0) / 60))} د",
                                'maneuver': maneuver.get('modifier') or maneuver.get('type', 'straight'),
                                'start_location': {'lat': loc[1], 'lng': loc[0]} if len(loc) >= 2 else {},
                                'end_location': {},
                            })
                    return result
        except Exception as e:
            logger.warning(f"OSRM route request failed ({base_url}): {e}")
    return None


def get_multi_stop_route(waypoints):
    """
    Query active routing provider (Google Directions or OSRM) for a continuous route across multiple (lat, lng) waypoints.
    Returns {'distance_km', 'duration_mins', 'polyline', 'provider', 'success': True} or None.
    """
    if not waypoints or len(waypoints) < 2:
        return None
    provider, g_key, allow_fallback = get_active_routing_config()
    if provider == 'GOOGLE' and g_key:
        g_res = _get_google_multi_stop_route(waypoints, g_key)
        if g_res:
            return g_res
        if not allow_fallback:
            return None

    configured_url = getattr(settings, 'OSRM_BACKEND_URL', '').rstrip('/')
    base_urls = [u for u in [configured_url, PUBLIC_OSRM_URL] if u]
    seen = set()
    candidates = [u for u in base_urls if not (u in seen or seen.add(u))]
    coords_str = ';'.join(f"{float(lng)},{float(lat)}" for lat, lng in waypoints)

    for base_url in candidates:
        endpoint = f"{base_url}/route/v1/driving/{coords_str}?overview=full&geometries=polyline"
        timeout = 3.0 if 'osrm:' in base_url or 'localhost' in base_url else 6.0
        try:
            resp = _HTTP_SESSION.get(endpoint, timeout=timeout)
            if resp.status_code == 200:
                data = resp.json()
                routes = data.get('routes', [])
                if routes:
                    route = routes[0]
                    raw_duration_mins = max(1, round(route['duration'] / 60.0))
                    traffic_mult = get_cairo_traffic_multiplier()
                    return {
                        'distance_km': round(route['distance'] / 1000.0, 2),
                        'raw_duration_mins': raw_duration_mins,
                        'traffic_multiplier': traffic_mult,
                        'duration_mins': max(1, round(raw_duration_mins * traffic_mult)),
                        'polyline': route.get('geometry', ''),
                        'provider': 'OSRM',
                        'success': True,
                    }
        except Exception as e:
            logger.warning(f"OSRM multi-stop route failed ({base_url}): {e}")
    return None

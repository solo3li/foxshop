import copy
import json
import logging
import os
import re
from pathlib import Path
import requests
from django.core.cache import cache

logger = logging.getLogger(__name__)

_local_http = requests.Session()
_STYLE_TEMPLATE_CACHE: dict[str, dict] = {}

GENERIC_WAYPOINT_RE = re.compile(r'^(unnamed|service|track|path|\d+)$', re.IGNORECASE)
_STYLES_DIR = Path(__file__).resolve().parents[2] / 'static' / 'map-vendor' / 'styles'

ARABIC_NAME_EXPR = [
    'coalesce',
    ['get', 'name:ar'],
    ['get', 'name'],
    ['get', 'name:nonlatin'],
    ['get', 'name:en'],
    ['get', 'name_en'],
]


def _load_style_template(filename: str) -> dict:
    if filename not in _STYLE_TEMPLATE_CACHE:
        path = _STYLES_DIR / filename
        with path.open('r', encoding='utf-8') as f:
            _STYLE_TEMPLATE_CACHE[filename] = json.load(f)
    return copy.deepcopy(_STYLE_TEMPLATE_CACHE[filename])


def _map_font_name(font_list) -> list[str]:
    if not isinstance(font_list, list) or not font_list:
        return ['Noto Sans Arabic Regular', 'Noto Sans Regular']
    first = str(font_list[0]).lower()
    if 'bold' in first:
        return ['Noto Sans Arabic Bold', 'Noto Sans Bold']
    return ['Noto Sans Arabic Regular', 'Noto Sans Regular']


def _apply_osm_carto_light_overrides(layer: dict) -> dict | None:
    lid = layer.get('id', '')
    paint = layer.setdefault('paint', {})
    layout = layer.setdefault('layout', {})

    # Drop fuzzy 3D offset roof so crisp 2D OSM Carto building footprints stay sharp
    if lid == 'building-top':
        return None

    if lid == 'background':
        paint['background-color'] = '#f2efe9'
    elif lid == 'landuse-residential':
        layer.pop('maxzoom', None)
        paint['fill-color'] = '#e0dfdf'
        paint['fill-opacity'] = 0.9
    elif lid == 'landuse-commercial':
        paint['fill-color'] = '#f2dad9'
        paint['fill-opacity'] = 0.9
    elif lid == 'landuse-industrial':
        paint['fill-color'] = '#ebdbe8'
        paint['fill-opacity'] = 0.85
    elif lid == 'landuse-hospital':
        paint['fill-color'] = '#ffffdd'
        paint['fill-opacity'] = 0.95
    elif lid == 'landuse-school':
        paint['fill-color'] = '#ffffe5'
        paint['fill-opacity'] = 0.95
    elif lid == 'landuse-cemetery':
        paint['fill-color'] = '#aacbaf'
        paint['fill-opacity'] = 0.9
    elif lid in ('park', 'landcover-grass', 'landcover-grass-park'):
        paint['fill-color'] = '#cdebb0'
        paint['fill-opacity'] = 0.85
    elif lid == 'landcover-wood':
        paint['fill-color'] = '#add19e'
        paint['fill-opacity'] = 0.85
    elif lid in ('water', 'water-intermittent'):
        paint['fill-color'] = '#aad3df'
    elif lid.startswith('waterway-') and lid != 'waterway_line_label':
        paint['line-color'] = '#aad3df'
    elif lid == 'building':
        layer['minzoom'] = 12
        layer.pop('maxzoom', None)
        paint['fill-color'] = '#d9d0c9'
        paint['fill-outline-color'] = '#bfa99b'
        paint['fill-opacity'] = 0.95

    # OSM Carto Road Colors + Visible Casing & Widths (accounting for maplibre-gl-leaflet zoom - 1)
    elif lid in ('highway-minor-casing', 'bridge-minor-casing', 'tunnel-minor-casing'):
        layer['minzoom'] = 11
        paint['line-color'] = '#a8a8a8'
        paint['line-opacity'] = 1
        paint['line-width'] = ['interpolate', ['exponential', 1.2], ['zoom'], 11, 1.4, 12.5, 2.8, 14, 6.0, 18, 16]
    elif lid in ('highway-minor', 'bridge-minor', 'tunnel-minor', 'highway-area'):
        if lid != 'highway-area':
            layer['minzoom'] = 11
            paint['line-color'] = '#f2f2f2' if lid.startswith('tunnel-') else '#ffffff'
            paint['line-opacity'] = 1
            paint['line-width'] = ['interpolate', ['exponential', 1.2], ['zoom'], 11, 0.8, 12.5, 1.8, 14, 4.4, 18, 13]
        else:
            paint['fill-color'] = '#ffffff'
    elif lid in ('highway-link-casing', 'highway-motorway-link-casing', 'bridge-link-casing', 'bridge-motorway-link-casing'):
        layer['minzoom'] = 11.5
        paint['line-color'] = '#b08b55'
        paint['line-opacity'] = 1
    elif lid in ('highway-link', 'bridge-link'):
        layer['minzoom'] = 11.5
        paint['line-color'] = '#fcd6a4'
    elif lid in ('highway-motorway-link', 'bridge-motorway-link'):
        layer['minzoom'] = 11.5
        paint['line-color'] = '#e892a2'
    elif lid in ('highway-secondary-tertiary-casing', 'bridge-secondary-tertiary-casing', 'tunnel-secondary-tertiary-casing'):
        layer['minzoom'] = 8
        paint['line-color'] = '#9c9258'
        paint['line-opacity'] = 1
        paint['line-width'] = ['interpolate', ['exponential', 1.2], ['zoom'], 8, 2.0, 12, 4.5, 14, 8.0, 18, 20]
    elif lid in ('highway-secondary-tertiary', 'bridge-secondary-tertiary', 'tunnel-secondary-tertiary'):
        layer['minzoom'] = 8
        paint['line-color'] = '#f7fabf'
        paint['line-width'] = ['interpolate', ['exponential', 1.2], ['zoom'], 8, 1.2, 12, 3.2, 14, 6.2, 18, 16.5]
    elif lid == 'highway-primary-casing':
        layer['minzoom'] = 6
        paint['line-color'] = '#b57c3a'
        paint['line-opacity'] = 1
        paint['line-width'] = ['interpolate', ['exponential', 1.2], ['zoom'], 6, 1.8, 12, 5.2, 14, 9.0, 18, 22]
    elif lid == 'highway-primary':
        layer['minzoom'] = 6
        paint['line-color'] = '#fcd6a4'
        paint['line-width'] = ['interpolate', ['exponential', 1.2], ['zoom'], 6, 1.1, 12, 3.8, 14, 7.0, 18, 18.5]
    elif lid in ('highway-trunk-casing', 'bridge-trunk-primary-casing', 'tunnel-trunk-primary-casing'):
        layer['minzoom'] = 5
        paint['line-color'] = '#b04c38'
        paint['line-opacity'] = 1
    elif lid in ('highway-trunk', 'bridge-trunk-primary', 'tunnel-trunk-primary'):
        layer['minzoom'] = 5
        paint['line-color'] = '#f9b29c'
    elif lid in ('highway-motorway-casing', 'bridge-motorway-casing', 'tunnel-motorway-casing'):
        layer['minzoom'] = 4
        paint['line-color'] = '#943146'
        paint['line-opacity'] = 1
    elif lid in ('highway-motorway', 'bridge-motorway', 'tunnel-motorway'):
        layer['minzoom'] = 4
        paint['line-color'] = '#e892a2'
    elif lid in ('highway-path', 'bridge-path', 'tunnel-path'):
        layer['minzoom'] = 12.5
        paint['line-color'] = '#fa8072'
    elif lid in ('road_oneway', 'road_oneway_opposite'):
        layer['minzoom'] = 13.5
    elif lid == 'highway-name-minor':
        layer['minzoom'] = 12
        paint['text-color'] = '#222222'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.5
        layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 12, 10.5, 15, 13]
    elif lid == 'highway-name-major':
        layer['minzoom'] = 10.5
        paint['text-color'] = '#111111'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.6
    elif lid == 'highway-name-path':
        layer['minzoom'] = 13.5
        paint['text-color'] = '#444444'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.4
    elif lid == 'poi_transit':
        layer['minzoom'] = 10.5
        layout['icon-size'] = 0.85
        layout['text-padding'] = 2
        layout['icon-padding'] = 2
    elif lid == 'poi_r1':
        layer['minzoom'] = 12
        layout['icon-size'] = 0.9
        layout['text-size'] = 11.5
        layout['text-padding'] = 2
        layout['icon-padding'] = 2
        paint['text-color'] = '#333333'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.4
    elif lid == 'poi_r7':
        layer['minzoom'] = 13
        layout['icon-size'] = 0.85
        layout['text-size'] = 11
        layout['text-padding'] = 2
        layout['icon-padding'] = 2
        paint['text-color'] = '#444444'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.3
    elif lid == 'poi_r20':
        layer['minzoom'] = 14
        layout['icon-size'] = 0.78
        layout['text-size'] = 10.5
        layout['text-padding'] = 2
        layout['icon-padding'] = 2
        paint['text-color'] = '#555555'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.2

    return layer


def _rewrite_layer_for_arabic_and_martin(layer: dict, is_dark: bool) -> dict | None:
    lid = layer.get('id', '')
    # Drop external raster natural_earth background layer so zero external HTTP calls exist
    if lid == 'natural_earth' or layer.get('source') == 'ne2_shaded':
        return None

    layout = layer.get('layout')
    if isinstance(layout, dict):
        if 'text-font' in layout:
            layout['text-font'] = _map_font_name(layout['text-font'])

        tf = layout.get('text-field')
        # Preserve highway shield ref numbers; upgrade place/road/poi/water labels to Arabic-first
        if tf is not None and 'ref' not in json.dumps(tf):
            layout['text-field'] = copy.deepcopy(ARABIC_NAME_EXPR)

    if not is_dark:
        return _apply_osm_carto_light_overrides(layer)

    # Dark mode POI & minor road visibility tuning
    dark_zoom_overrides = {
        'building': 12,
        'highway_name_other': 12,
        'poi_transit': 10.5,
        'poi_r1': 12,
        'poi_r7': 13,
        'poi_r20': 14,
    }
    if lid in dark_zoom_overrides:
        layer['minzoom'] = dark_zoom_overrides[lid]

    if lid.startswith('poi_'):
        paint = layer.setdefault('paint', {})
        paint['text-color'] = '#E2E8F0'
        paint['text-halo-color'] = '#0F172A'
        paint['text-halo-width'] = 1.4
        l_layout = layer.setdefault('layout', {})
        l_layout['text-padding'] = 2
        l_layout['icon-padding'] = 2

    return layer


def _build_housenumber_layer(is_dark: bool) -> dict:
    return {
        'id': 'housenumber-label',
        'type': 'symbol',
        'source': 'openmaptiles',
        'source-layer': 'housenumber',
        'minzoom': 15,
        'layout': {
            'text-field': ['to-string', ['get', 'housenumber']],
            'text-font': ['Noto Sans Regular'],
            'text-size': 9.5,
            'text-padding': 1,
        },
        'paint': {
            'text-color': '#94A3B8' if is_dark else '#6B5B4F',
            'text-halo-color': '#0F172A' if is_dark else '#FFFFFF',
            'text-halo-width': 1.0,
        },
    }


def _get_martin_catalog_flags() -> dict:
    cached = cache.get('martin_catalog_flags:v2')
    if isinstance(cached, dict):
        return cached
    martin_url = (os.getenv('MARTIN_INTERNAL_URL') or 'http://martin:3000').rstrip('/')
    flags = {'overture_buildings': False, 'overture_places': False}
    for cat_path in ('/catalog', '/tiles/catalog'):
        try:
            resp = _local_http.get(f"{martin_url}{cat_path}", timeout=1.0)
            if resp.status_code == 200:
                tiles = (resp.json() or {}).get('tiles') or {}
                flags['overture_buildings'] = 'overture_buildings' in tiles
                flags['overture_places'] = 'overture_places' in tiles
                break
        except Exception:
            continue
    cache.set('martin_catalog_flags:v2', flags, timeout=120)
    return flags


def _martin_has_overture() -> bool:
    return bool(_get_martin_catalog_flags().get('overture_buildings'))


def _build_overture_building_layer(is_dark: bool) -> dict:
    return {
        'id': 'overture-building',
        'type': 'fill',
        'source': 'overture',
        'source-layer': 'building',
        'minzoom': 12,
        'paint': {
            'fill-color': '#1e293b' if is_dark else '#e2dad3',
            'fill-outline-color': '#334155' if is_dark else '#c2ae9f',
            'fill-opacity': 0.80 if is_dark else 0.88,
        },
    }


def _build_overture_places_layer(is_dark: bool) -> dict:
    return {
        'id': 'overture-places-label',
        'type': 'symbol',
        'source': 'overture_places',
        'source-layer': 'place',
        'minzoom': 13.5,
        'filter': ['>=', ['coalesce', ['get', 'confidence'], 0], 0.55],
        'layout': {
            'text-field': ['coalesce', ['get', 'name_ar'], ['get', 'name']],
            'text-font': ['Noto Sans Arabic Regular', 'Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 10, 16, 12, 18, 13.5],
            'text-max-width': 8,
            'text-padding': 4,
            'text-optional': True,
        },
        'paint': {
            'text-color': '#CBD5E1' if is_dark else '#5B4636',
            'text-halo-color': '#0F172A' if is_dark else '#FFFFFF',
            'text-halo-width': 1.4,
        },
    }


def build_maplibre_style(theme: str, base_origin: str) -> dict:
    """
    Build an OSM-Carto Clone Light / Rich Dark MapLibre Style v8 JSON
    backed 100% by self-hosted Martin Egypt PMTiles + Overture buildings & places.
    """
    is_dark = str(theme).lower() == 'dark'
    origin = (base_origin or '').rstrip('/')
    tiles_url = f"{origin}/tiles/egypt/{{z}}/{{x}}/{{y}}"
    glyphs_url = f"{origin}/tiles/font/{{fontstack}}/{{range}}"
    sprite_url = f"{origin}/api/v1/auth/map-vendor/ofm"
    flags = _get_martin_catalog_flags()
    has_overture = bool(flags.get('overture_buildings'))
    has_overture_places = bool(flags.get('overture_places'))

    style = _load_style_template('dark.json' if is_dark else 'bright.json')
    style['name'] = f"Nawlny Egypt {'Dark' if is_dark else 'OSM Carto'}"
    style['sprite'] = sprite_url
    style['glyphs'] = glyphs_url
    sources = {
        'openmaptiles': {
            'type': 'vector',
            'tiles': [tiles_url],
            'minzoom': 0,
            'maxzoom': 16,
            'bounds': [24.6, 21.7, 36.9, 31.8],
            'attribution': '© OpenStreetMap contributors',
        }
    }
    if has_overture:
        sources['overture'] = {
            'type': 'vector',
            'tiles': [f"{origin}/tiles/overture_buildings/{{z}}/{{x}}/{{y}}"],
            'minzoom': 12,
            'maxzoom': 16,
            'bounds': [24.6, 21.7, 36.9, 31.8],
        }
    if has_overture_places:
        sources['overture_places'] = {
            'type': 'vector',
            'tiles': [f"{origin}/tiles/overture_places/{{z}}/{{x}}/{{y}}"],
            'minzoom': 12,
            'maxzoom': 16,
            'bounds': [24.6, 21.7, 36.9, 31.8],
        }
    style['sources'] = sources

    raw_layers = style.get('layers') or []
    if is_dark:
        bright = _load_style_template('bright.json')
        extra_ids = {'poi_r20', 'poi_r7', 'poi_r1', 'poi_transit', 'airport'}
        existing_ids = {l.get('id') for l in raw_layers}
        for b_layer in bright.get('layers') or []:
            if b_layer.get('id') in extra_ids and b_layer.get('id') not in existing_ids:
                raw_layers.append(copy.deepcopy(b_layer))

    cleaned_layers = []
    inserted_hn = False
    inserted_overture = False
    for layer in raw_layers:
        updated = _rewrite_layer_for_arabic_and_martin(layer, is_dark)
        if updated is not None:
            if has_overture and updated.get('id') == 'building' and not inserted_overture:
                cleaned_layers.append(_build_overture_building_layer(is_dark))
                inserted_overture = True
            cleaned_layers.append(updated)
            if updated.get('id') == 'building' and not inserted_hn:
                cleaned_layers.append(_build_housenumber_layer(is_dark))
                inserted_hn = True

    if has_overture and not inserted_overture:
        cleaned_layers.append(_build_overture_building_layer(is_dark))
    if not inserted_hn:
        cleaned_layers.append(_build_housenumber_layer(is_dark))
    if has_overture_places:
        cleaned_layers.append(_build_overture_places_layer(is_dark))

    style['layers'] = cleaned_layers
    return style


def _nearest_osrm_street(lat: float, lng: float) -> str:
    osrm_url = (os.getenv('OSRM_BACKEND_URL') or 'http://osrm:5000').rstrip('/')
    try:
        resp = _local_http.get(
            f"{osrm_url}/nearest/v1/driving/{lng},{lat}",
            params={'number': 5},
            timeout=1.2,
        )
        if resp.status_code != 200:
            return ''
        waypoints = resp.json().get('waypoints') or []
        for wp in waypoints:
            dist = float(wp.get('distance') or 9999)
            name = (wp.get('name') or '').strip()
            if name and dist <= 400 and not GENERIC_WAYPOINT_RE.match(name):
                return name
    except Exception:
        pass
    return ''


def _nearest_meili_context(lat: float, lng: float) -> tuple[str, str, str]:
    """Returns (nearest_landmark, district, city) from local 270k-doc Meilisearch places index."""
    from apps.accounts.meili_places import PLACES_INDEX_UID, get_meili_config

    url, headers = get_meili_config()
    try:
        resp = _local_http.post(
            f"{url}/indexes/{PLACES_INDEX_UID}/search",
            headers=headers,
            json={
                'q': '',
                'limit': 12,
                'sort': [f'_geoPoint({lat}, {lng}):asc'],
            },
            timeout=1.0,
        )
        if resp.status_code != 200:
            return '', '', ''
        hits = resp.json().get('hits') or []
        landmark = ''
        district = ''
        city = ''
        for h in hits:
            d_m = float(h.get('_geoDistance') if h.get('_geoDistance') is not None else 999999)
            h_city = (h.get('city') or '').strip()
            h_dist = (h.get('district') or '').strip()
            h_name = (h.get('name_ar') or h.get('name') or '').strip()
            src = h.get('source') or ''

            if not landmark and h_name and d_m <= 400:
                landmark = h_name
            if not district and h_dist and d_m <= 2500:
                district = h_dist
            if not city and h_city and d_m <= 5000:
                city = h_city
            if not district and src == 'zone' and h_name and d_m <= 3000:
                district = h_name
        return landmark, district, city
    except Exception:
        return '', '', ''


def _postgis_reverse_geocode(lat: float, lng: float) -> dict | None:
    """Sub-5ms spatial reverse geocoding against local Egypt PostGIS tables (buildings, streets, areas)."""
    from django.db import connection

    if connection.vendor != 'postgresql':
        return None

    try:
        with connection.cursor() as cur:
            # 1. Nearest building polygon (ST_Contains first) or building/POI point (~30m GIST KNN)
            cur.execute(
                """
                SELECT kind, housenumber, name, street, district, city,
                       CASE
                         WHEN poly_geom IS NOT NULL AND ST_Contains(poly_geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326)) THEN 0.0
                         ELSE ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography)
                       END AS dist_m
                FROM accounts_osm_address
                WHERE (poly_geom IS NOT NULL AND ST_Contains(poly_geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326)))
                   OR ST_DWithin(geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326), 0.0003)
                ORDER BY dist_m ASC,
                         (CASE WHEN kind IN ('poi', 'building') THEN 0 ELSE 1 END) ASC,
                         geom <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                LIMIT 8;
                """,
                [lng, lat, lng, lat, lng, lat, lng, lat, lng, lat],
            )
            addr_rows = cur.fetchall()

            primary_kind = ''
            house_number = ''
            building_name = ''
            addr_street = ''
            addr_district = ''
            addr_city = ''
            # Use only the closest single matching building/POI within tight reach
            # so a POI/mall never borrows an adjacent block's housenumber or compound name.
            for kind, hn, bname, bst, bdist, bcity, dist_m in addr_rows:
                d_val = float(dist_m) if dist_m is not None else 999.0
                c_hn = (hn or '').strip() if d_val <= 18.0 else ''
                c_bname = (bname or '').strip() if d_val <= 20.0 else ''
                if c_hn or c_bname:
                    primary_kind = (kind or '').strip()
                    house_number = c_hn
                    building_name = c_bname
                    addr_street = (bst or '').strip()
                    addr_district = (bdist or '').strip()
                    addr_city = (bcity or '').strip()
                    break

            # 2. Nearest named street LineString (~180m radius)
            cur.execute(
                """
                SELECT name, highway_class,
                       ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography) AS dist_m
                FROM accounts_osm_street
                WHERE ST_DWithin(geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326), 0.0018)
                ORDER BY geom <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                LIMIT 6;
                """,
                [lng, lat, lng, lat, lng, lat],
            )
            st_rows = cur.fetchall()
            nearest_street = ''
            if st_rows:
                # Prefer non-footway street if reasonably close, otherwise closest named way
                for sname, hw_cls, dist_m in st_rows:
                    d_st = float(dist_m) if dist_m is not None else 999.0
                    if hw_cls not in ('footway', 'path', 'steps') and d_st <= 120:
                        nearest_street = sname.strip()
                        break
                if not nearest_street and (float(st_rows[0][2]) if st_rows[0][2] is not None else 999.0) <= 160:
                    nearest_street = (st_rows[0][0] or '').strip()

            # 3. Containing polygons & nearest named areas (neighbourhood, commercial, city, governorate)
            cur.execute(
                """
                SELECT name, place_type, admin_level
                FROM accounts_osm_place
                WHERE geom IS NOT NULL
                  AND ST_Contains(geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326))
                ORDER BY COALESCE(admin_level, 99) DESC;
                """,
                [lng, lat],
            )
            poly_rows = cur.fetchall()

            poly_micro = ''      # neighbourhood / quarter / commercial / retail
            poly_suburb = ''     # suburb / residential / district
            poly_city = ''       # town / city / village / admin 7-8
            poly_state = ''      # state / admin 4

            for pname, ptype, alvl in poly_rows:
                pname = (pname or '').strip()
                if not pname:
                    continue
                if ptype in ('neighbourhood', 'quarter', 'commercial', 'retail', 'hamlet') and not poly_micro:
                    poly_micro = pname
                elif ptype in ('suburb', 'district', 'residential') and not poly_suburb:
                    poly_suburb = pname
                elif ((ptype in ('city', 'town', 'village') and (alvl is None or alvl >= 6)) or (ptype == 'admin' and alvl in (7, 8))) and not poly_city:
                    poly_city = pname
                elif (ptype == 'state' or (ptype == 'admin' and alvl == 4) or alvl == 4) and not poly_state:
                    poly_state = pname

            # Fallback nearest place points if polygon boundaries were missing in OSM
            if not (poly_micro or poly_suburb):
                cur.execute(
                    """
                    SELECT name, place_type,
                           ST_Distance(center::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography) AS dist_m
                    FROM accounts_osm_place
                    WHERE ST_DWithin(center, ST_SetSRID(ST_MakePoint(%s, %s), 4326), 0.04)
                      AND place_type IN ('neighbourhood', 'quarter', 'commercial', 'suburb', 'district', 'village')
                    ORDER BY center <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                    LIMIT 8;
                    """,
                    [lng, lat, lng, lat, lng, lat],
                )
                for pname, ptype, dist_m in cur.fetchall():
                    pname = (pname or '').strip()
                    d = float(dist_m) if dist_m is not None else 999999.0
                    if not pname:
                        continue
                    if not poly_micro and ptype in ('neighbourhood', 'quarter', 'commercial') and d <= 1800:
                        poly_micro = pname
                    elif not poly_suburb and ptype in ('suburb', 'district', 'village') and d <= 3500:
                        poly_suburb = pname

            if not poly_city:
                cur.execute(
                    """
                    SELECT name,
                           ST_Distance(center::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography) AS dist_m
                    FROM accounts_osm_place
                    WHERE ST_DWithin(center, ST_SetSRID(ST_MakePoint(%s, %s), 4326), 0.2)
                      AND place_type IN ('city', 'town', 'village')
                    ORDER BY center <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                    LIMIT 3;
                    """,
                    [lng, lat, lng, lat, lng, lat],
                )
                for pname, dist_m in cur.fetchall():
                    pname = (pname or '').strip()
                    d = float(dist_m) if dist_m is not None else 999999.0
                    if pname and d <= 20000:
                        poly_city = pname
                        break

            street = addr_street or nearest_street
            district = addr_district or poly_micro or poly_suburb
            city = addr_city or poly_city
            state = poly_state

            if not any((house_number, building_name, street, district, city)):
                return None

            return {
                'kind': primary_kind,
                'house_number': house_number,
                'building_name': building_name,
                'street': street,
                'district': district,
                'city': city,
                'state': state,
            }
    except Exception as e:
        logger.debug(f"PostGIS reverse geocode skipped/fallback: {e}")
        return None


def local_reverse_geocode(lat: float, lng: float) -> dict:
    """
    Fast, local-first reverse geocoding:
      1) Verified Delivery Archive (customer/driver confirmed deliveries within 18m)
      2) Local PostGIS Egypt spatial index (polygon buildings, POIs, Overture places, streets, areas) <5ms
      3) Local OSRM /nearest street fallback
      4) Local active DeliveryZone & Meilisearch Egypt places context
      5) Strict rate-limited Nominatim fallback only if local context is empty
    Returns dict with display_name, house_number, building_name, street, district, city, state, source.
    """
    verified = None
    try:
        from apps.accounts.verified_archive import lookup_verified_address
        verified = lookup_verified_address(lat, lng, radius_m=18.0)
    except Exception:
        verified = None

    pg = _postgis_reverse_geocode(lat, lng)
    if verified:
        house_number = verified['house_number']
        building_name = verified['building_name']
        street = verified['street'] or (pg['street'] if pg else '') or _nearest_osrm_street(lat, lng)
        district = verified['district'] or (pg['district'] if pg else '')
        city = verified['city'] or (pg['city'] if pg else '')
        state = (pg['state'] if pg else '') or ''
        kind = 'verified'
        source = 'verified_archive'
    elif pg:
        kind = pg.get('kind', '')
        house_number = pg['house_number']
        building_name = pg['building_name']
        street = pg['street'] or _nearest_osrm_street(lat, lng)
        district = pg['district']
        city = pg['city']
        state = pg['state']
        source = 'local_postgis'
    else:
        kind = ''
        house_number = ''
        building_name = ''
        street = _nearest_osrm_street(lat, lng)
        landmark, meili_district, meili_city = _nearest_meili_context(lat, lng)
        building_name = f"بالقرب من {landmark}" if (not street and landmark) else ''
        district = meili_district
        city = meili_city
        state = ''
        source = 'local_osrm' if street else ('local_meili' if (building_name or district or city) else 'none')

    # Only fall back to DeliveryZone name if local district/city are both missing
    if not district and not city:
        try:
            from apps.restaurants.models import DeliveryZone

            for z in DeliveryZone.objects.filter(is_active=True):
                if len(z.coordinates_list) >= 3 and z.contains_point(lat, lng):
                    district = (z.name or '').strip()
                    city = (z.city or '').strip()
                    break
        except Exception:
            pass

    parts: list[str] = []
    # Only prepend "عمارة {house_number}" for residential buildings or verified deliveries,
    # never for commercial POIs/cafes/malls like "سهر الليالي" or "Value Mall".
    if house_number and (source == 'verified_archive' or not building_name):
        parts.append(f"عمارة {house_number}")
    if building_name and building_name not in ' '.join(parts):
        parts.append(building_name)
    if street and street not in ' '.join(parts):
        parts.append(street)
    if district and district not in ' '.join(parts):
        parts.append(district)
    if city and city not in ' '.join(parts):
        parts.append(city)
    if state and state not in ' '.join(parts) and state != city:
        parts.append(state)

    if parts:
        return {
            'display_name': '، '.join(parts),
            'house_number': house_number,
            'building_name': building_name,
            'street': street,
            'district': district,
            'city': city,
            'state': state,
            'source': source,
        }

    # Rare desert/remote fallback to external Nominatim — guarded against 1 req/s abuse
    if cache.add('nominatim_reverse_rl', 1, timeout=1):
        try:
            resp = _local_http.get(
                'https://nominatim.openstreetmap.org/reverse',
                params={'format': 'json', 'lat': lat, 'lon': lng, 'accept-language': 'ar'},
                headers={'User-Agent': 'NawlnyApp/1.1 (+https://github.com/solo3li/foxshop)'},
                timeout=4,
            )
            if resp.status_code == 200:
                nom_name = (resp.json().get('display_name') or '').strip()
                if nom_name:
                    return {
                        'display_name': nom_name,
                        'house_number': '',
                        'building_name': '',
                        'street': '',
                        'district': '',
                        'city': '',
                        'state': '',
                        'source': 'nominatim',
                    }
        except Exception:
            pass

    return {
        'display_name': '',
        'house_number': '',
        'building_name': '',
        'street': '',
        'district': '',
        'city': '',
        'state': '',
        'source': 'none',
    }

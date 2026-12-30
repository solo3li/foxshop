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

    # Drop fuzzy 3D offset roof so sleek modern 2D/3D Overture buildings stay sharp
    if lid == 'building-top':
        return None

    # Modern Delivery Palette (Google / Uber / Talabat calm low-saturation theme
    # so Nawlny brand pink #D70F64 routes and pins pop immediately)
    if lid == 'background':
        paint['background-color'] = '#f5f4f0'
    elif lid == 'landuse-residential':
        layer.pop('maxzoom', None)
        paint['fill-color'] = '#efece6'
        paint['fill-opacity'] = 0.85
    elif lid == 'landuse-commercial':
        paint['fill-color'] = '#f2eae7'
        paint['fill-opacity'] = 0.8
    elif lid == 'landuse-industrial':
        paint['fill-color'] = '#ece9ee'
        paint['fill-opacity'] = 0.8
    elif lid == 'landuse-hospital':
        paint['fill-color'] = '#f9e6e8'
        paint['fill-opacity'] = 0.9
    elif lid == 'landuse-school':
        paint['fill-color'] = '#f0ede4'
        paint['fill-opacity'] = 0.9
    elif lid == 'landuse-cemetery':
        paint['fill-color'] = '#dce7da'
        paint['fill-opacity'] = 0.85
    elif lid in ('park', 'landcover-grass', 'landcover-grass-park'):
        paint['fill-color'] = '#d7eed0'
        paint['fill-opacity'] = 0.85
    elif lid == 'landcover-wood':
        paint['fill-color'] = '#c5e5ba'
        paint['fill-opacity'] = 0.8
    elif lid in ('water', 'water-intermittent'):
        paint['fill-color'] = '#aadaff'
    elif lid.startswith('waterway-') and lid != 'waterway_line_label':
        paint['line-color'] = '#aadaff'
    elif lid == 'building':
        layer['minzoom'] = 12.5
        layer.pop('maxzoom', None)
        paint['fill-color'] = '#e6e3dc'
        paint['fill-outline-color'] = '#d6d2c9'
        paint['fill-opacity'] = 0.9

    # Clean Modern Road Hierarchy (crisp white streets + subtle soft casings)
    elif lid in ('highway-minor-casing', 'bridge-minor-casing', 'tunnel-minor-casing'):
        layer['minzoom'] = 12
        paint['line-color'] = '#dfddd7'
        paint['line-opacity'] = 0.95
        paint['line-width'] = ['interpolate', ['exponential', 1.35], ['zoom'], 12, 1.4, 14, 4.0, 16, 10.0, 18, 18]
    elif lid in ('highway-minor', 'bridge-minor', 'tunnel-minor', 'highway-area'):
        if lid != 'highway-area':
            layer['minzoom'] = 12
            paint['line-color'] = '#ecebe6' if lid.startswith('tunnel-') else '#ffffff'
            paint['line-opacity'] = 1
            paint['line-width'] = ['interpolate', ['exponential', 1.35], ['zoom'], 12, 0.9, 14, 3.0, 16, 8.2, 18, 15.5]
        else:
            paint['fill-color'] = '#ffffff'
    elif lid in ('highway-link-casing', 'highway-motorway-link-casing', 'bridge-link-casing', 'bridge-motorway-link-casing'):
        layer['minzoom'] = 12
        paint['line-color'] = '#e0c694'
        paint['line-opacity'] = 0.95
    elif lid in ('highway-link', 'bridge-link'):
        layer['minzoom'] = 12
        paint['line-color'] = '#fef3cd'
    elif lid in ('highway-motorway-link', 'bridge-motorway-link'):
        layer['minzoom'] = 12
        paint['line-color'] = '#f7cfd6'
    elif lid in ('highway-secondary-tertiary-casing', 'bridge-secondary-tertiary-casing', 'tunnel-secondary-tertiary-casing'):
        layer['minzoom'] = 9
        paint['line-color'] = '#d5d2ca'
        paint['line-opacity'] = 1
        paint['line-width'] = ['interpolate', ['exponential', 1.35], ['zoom'], 9, 1.6, 12, 3.4, 14, 6.8, 16, 12.5, 18, 22]
    elif lid in ('highway-secondary-tertiary', 'bridge-secondary-tertiary', 'tunnel-secondary-tertiary'):
        layer['minzoom'] = 9
        paint['line-color'] = '#ffffff'
        paint['line-width'] = ['interpolate', ['exponential', 1.35], ['zoom'], 9, 1.0, 12, 2.4, 14, 5.4, 16, 10.5, 18, 19.0]
    elif lid == 'highway-primary-casing':
        layer['minzoom'] = 7
        paint['line-color'] = '#e2cb88'
        paint['line-opacity'] = 1
        paint['line-width'] = ['interpolate', ['exponential', 1.35], ['zoom'], 7, 1.8, 12, 4.4, 14, 8.2, 16, 14.5, 18, 24]
    elif lid == 'highway-primary':
        layer['minzoom'] = 7
        paint['line-color'] = '#fef6d8'
        paint['line-width'] = ['interpolate', ['exponential', 1.35], ['zoom'], 7, 1.1, 12, 3.2, 14, 6.6, 16, 12.2, 18, 21.0]
    elif lid in ('highway-trunk-casing', 'bridge-trunk-primary-casing', 'tunnel-trunk-primary-casing'):
        layer['minzoom'] = 5
        paint['line-color'] = '#dfb17a'
        paint['line-opacity'] = 1
    elif lid in ('highway-trunk', 'bridge-trunk-primary', 'tunnel-trunk-primary'):
        layer['minzoom'] = 5
        paint['line-color'] = '#fce6c7'
    elif lid in ('highway-motorway-casing', 'bridge-motorway-casing', 'tunnel-motorway-casing'):
        layer['minzoom'] = 4
        paint['line-color'] = '#d99aa8'
        paint['line-opacity'] = 1
    elif lid in ('highway-motorway', 'bridge-motorway', 'tunnel-motorway'):
        layer['minzoom'] = 4
        paint['line-color'] = '#f8d2da'
    elif lid in ('highway-path', 'bridge-path', 'tunnel-path'):
        layer['minzoom'] = 13.5
        paint['line-color'] = '#cbd5e1'
    elif lid in ('road_oneway', 'road_oneway_opposite'):
        layer['minzoom'] = 14.5
    elif lid == 'highway-name-minor':
        layer['minzoom'] = 13.5
        paint['text-color'] = '#475569'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.6
        layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 13.5, 10, 16, 12.5]
        layout['text-letter-spacing'] = 0
    elif lid == 'highway-name-major':
        layer['minzoom'] = 11.5
        paint['text-color'] = '#1e293b'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.8
        layout['text-letter-spacing'] = 0
    elif lid == 'highway-name-path':
        layer['minzoom'] = 14.5
        paint['text-color'] = '#64748b'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.4
        layout['text-letter-spacing'] = 0
    elif lid == 'poi_transit':
        layer['minzoom'] = 11
        layout['icon-size'] = 0.85
        layout['text-padding'] = 2
        layout['icon-padding'] = 1.5
        layout['text-letter-spacing'] = 0
    elif lid == 'poi_r1':
        layer['minzoom'] = 12
        layout['icon-size'] = 0.9
        layout['text-size'] = 11.5
        layout['text-padding'] = 2
        layout['icon-padding'] = 1.5
        layout['text-letter-spacing'] = 0
        paint['text-color'] = '#334155'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.6
    elif lid == 'poi_r7':
        layer['minzoom'] = 13
        layout['icon-size'] = 0.82
        layout['text-size'] = 10.8
        layout['text-padding'] = 3
        layout['icon-padding'] = 1.5
        layout['text-letter-spacing'] = 0
        paint['text-color'] = '#475569'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.5
    elif lid == 'poi_r20':
        layer['minzoom'] = 14
        layout['icon-size'] = 0.78
        layout['text-size'] = 10.5
        layout['text-padding'] = 3
        layout['icon-padding'] = 1.5
        layout['text-letter-spacing'] = 0
        paint['text-color'] = '#64748b'
        paint['text-halo-color'] = '#ffffff'
        paint['text-halo-width'] = 1.4

    return layer


def _sanitize_numeric_filter_expr(expr):
    """Guard numeric comparisons on nullable properties (e.g. ref_length) so MapLibre GL v6 never warns."""
    if not isinstance(expr, list) or not expr:
        return expr
    op = expr[0]
    if (
        op in ('<=', '<', '>=', '>')
        and len(expr) == 3
        and isinstance(expr[1], list)
        and len(expr[1]) == 2
        and expr[1][0] == 'get'
        and expr[1][1] == 'ref_length'
    ):
        fallback = 9999 if op in ('<=', '<') else -1
        return [op, ['coalesce', ['to-number', expr[1], fallback], fallback], expr[2]]
    return [_sanitize_numeric_filter_expr(item) for item in expr]


def _rewrite_layer_for_arabic_and_martin(layer: dict, is_dark: bool) -> dict | None:
    lid = layer.get('id', '')
    # Drop external raster natural_earth background layer so zero external HTTP calls exist
    if lid == 'natural_earth' or layer.get('source') == 'ne2_shaded':
        return None

    if 'filter' in layer and isinstance(layer['filter'], list):
        layer['filter'] = _sanitize_numeric_filter_expr(layer['filter'])

    layout = layer.get('layout')
    if isinstance(layout, dict):
        if 'text-font' in layout:
            layout['text-font'] = _map_font_name(layout['text-font'])
        if 'text-field' in layout:
            # Critical for connected Arabic cursive glyphs
            layout['text-letter-spacing'] = 0

        tf = layout.get('text-field')
        # Preserve highway shield ref numbers; upgrade place/road/poi/water labels to Arabic-first
        if tf is not None and 'ref' not in json.dumps(tf):
            layout['text-field'] = copy.deepcopy(ARABIC_NAME_EXPR)

    if not is_dark:
        return _apply_osm_carto_light_overrides(layer)

    # Modern Slate-Navy Dark Mode (high contrast for pink #D70F64 delivery route)
    dark_paint = layer.setdefault('paint', {})
    if lid == 'background':
        dark_paint['background-color'] = '#0f172a'
    elif lid == 'building':
        layer['minzoom'] = 12.5
        dark_paint['fill-color'] = '#1e293b'
        dark_paint['fill-outline-color'] = '#283548'
    elif lid in ('water', 'water-intermittent'):
        dark_paint['fill-color'] = '#16324f'
    elif lid in ('park', 'landcover-grass', 'landcover-grass-park', 'landcover-wood'):
        dark_paint['fill-color'] = '#152e27'
    elif lid in ('highway-minor', 'bridge-minor', 'tunnel-minor'):
        layer['minzoom'] = 12
        dark_paint['line-color'] = '#243247'
    elif lid in ('highway-secondary-tertiary', 'bridge-secondary-tertiary'):
        dark_paint['line-color'] = '#2e405a'
    elif lid in ('highway-primary', 'highway-trunk', 'bridge-trunk-primary'):
        dark_paint['line-color'] = '#3c4f6e'
    elif lid in ('highway-motorway', 'bridge-motorway'):
        dark_paint['line-color'] = '#4c3e68'

    dark_zoom_overrides = {
        'building': 12.5,
        'highway-name-minor': 13.5,
        'highway-name-major': 11.5,
        'poi_transit': 11.5,
        'poi_r1': 12.5,
        'poi_r7': 13.5,
        'poi_r20': 15,
    }
    if lid in dark_zoom_overrides:
        layer['minzoom'] = dark_zoom_overrides[lid]

    if lid.startswith('poi_'):
        dark_paint['text-color'] = '#e2e8f0'
        dark_paint['text-halo-color'] = '#0f172a'
        dark_paint['text-halo-width'] = 1.5
        l_layout = layer.setdefault('layout', {})
        l_layout['text-padding'] = 5
        l_layout['icon-padding'] = 3

    return layer


def _build_housenumber_layer(is_dark: bool) -> dict:
    return {
        'id': 'housenumber-label',
        'type': 'symbol',
        'source': 'openmaptiles',
        'source-layer': 'housenumber',
        'minzoom': 16,
        'layout': {
            'text-field': ['to-string', ['get', 'housenumber']],
            'text-font': ['Noto Sans Regular'],
            'text-size': 9.5,
            'text-padding': 4,
            'text-optional': True,
        },
        'paint': {
            'text-color': '#94a3b8' if is_dark else '#78716c',
            'text-halo-color': '#0f172a' if is_dark else '#ffffff',
            'text-halo-width': 1.2,
        },
    }


def _get_martin_catalog_flags() -> dict:
    cached = cache.get('martin_catalog_flags:v3')
    if isinstance(cached, dict):
        return cached
    martin_url = (os.getenv('MARTIN_INTERNAL_URL') or 'http://martin:3000').rstrip('/')
    flags = {
        'overture_buildings': False,
        'overture_places': False,
        'nawlny_pois': False,
        'nawlny_stores': False,
    }
    for cat_path in ('/catalog', '/tiles/catalog'):
        try:
            resp = _local_http.get(f"{martin_url}{cat_path}", timeout=1.0)
            if resp.status_code == 200:
                tiles = (resp.json() or {}).get('tiles') or {}
                flags['overture_buildings'] = 'overture_buildings' in tiles
                flags['overture_places'] = 'overture_places' in tiles
                flags['nawlny_pois'] = 'nawlny_pois' in tiles
                flags['nawlny_stores'] = 'nawlny_stores' in tiles
                break
        except Exception:
            continue
    cache.set('martin_catalog_flags:v3', flags, timeout=120)
    return flags


def _martin_has_overture() -> bool:
    return bool(_get_martin_catalog_flags().get('overture_buildings'))


def _build_overture_building_layer(is_dark: bool) -> dict:
    return {
        'id': 'overture-building',
        'type': 'fill',
        'source': 'overture',
        'source-layer': 'building',
        'minzoom': 12.5,
        'maxzoom': 15.2,
        'paint': {
            'fill-color': '#1e293b' if is_dark else '#e9e6e0',
            'fill-outline-color': '#273449' if is_dark else '#dbd7ce',
            'fill-opacity': 0.85 if is_dark else 0.9,
        },
    }


def _build_overture_building_3d_layer(is_dark: bool) -> dict:
    """Sleek low-poly 3D extruded buildings at zoom 15+ driven by Overture height / num_floors."""
    return {
        'id': 'overture-building-3d',
        'type': 'fill-extrusion',
        'source': 'overture',
        'source-layer': 'building',
        'minzoom': 14.8,
        'paint': {
            'fill-extrusion-color': '#243247' if is_dark else '#e5e2dc',
            'fill-extrusion-height': [
                'interpolate',
                ['linear'],
                ['zoom'],
                14.8,
                0,
                15.4,
                [
                    'min',
                    80,
                    [
                        'case',
                        ['>', ['coalesce', ['get', 'height'], 0], 0],
                        ['get', 'height'],
                        ['>', ['coalesce', ['get', 'num_floors'], 0], 0],
                        ['*', ['get', 'num_floors'], 3.2],
                        7.5,
                    ],
                ],
            ],
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': 0.82 if is_dark else 0.72,
        },
    }


def _build_overture_places_layer(is_dark: bool) -> dict:
    """Color-coded Overture v2 places with verified ofm sprite icons."""
    cat = ['downcase', ['coalesce', ['get', 'category'], '']]
    icon_expr = [
        'match',
        cat,
        ['restaurant', 'casual_dining', 'fine_dining', 'diner', 'bistro', 'steakhouse', 'seafood_restaurant', 'pizza_restaurant', 'italian_restaurant', 'middle_eastern_restaurant'], 'restaurant',
        ['fast_food_restaurant', 'fast_food', 'burger_restaurant', 'sandwich_shop', 'food_truck'], 'fast_food',
        ['cafe', 'coffee_shop', 'tea_house', 'juice_bar'], 'cafe',
        ['bakery', 'pastry_shop', 'dessert_shop', 'donut_shop'], 'bakery',
        ['ice_cream_shop', 'gelato_shop'], 'ice_cream',
        ['butcher_shop', 'meat_shop'], 'butcher',
        ['pharmacy', 'drugstore'], 'pharmacy',
        ['hospital', 'emergency_room', 'urgent_care'], 'hospital',
        ['clinic', 'medical_clinic', 'doctor', 'medical_center', 'health_clinic'], 'doctors',
        ['dentist', 'dental_clinic'], 'dentist',
        ['veterinarian', 'animal_hospital'], 'veterinary',
        ['supermarket', 'grocery_store', 'convenience_store', 'hypermarket', 'mini_market', 'market'], 'grocery',
        ['shopping_mall', 'department_store', 'shopping_center', 'retail'], 'shop',
        ['clothing_store', 'shoe_store', 'fashion_store', 'boutique'], 'clothing_store',
        ['furniture_store', 'home_goods_store'], 'furniture',
        ['florist', 'flower_shop'], 'florist',
        ['gift_shop', 'toy_store'], 'gift',
        ['hair_salon', 'barber_shop', 'beauty_salon'], 'hairdresser',
        ['laundry', 'dry_cleaner'], 'laundry',
        ['bank', 'atm', 'credit_union'], 'bank',
        ['gas_station', 'fuel', 'charging_station'], 'fuel',
        ['parking', 'parking_lot'], 'parking',
        ['parking_garage'], 'parking_garage',
        ['car_dealer', 'auto_repair', 'car_wash', 'automotive'], 'car',
        ['hotel', 'motel', 'resort', 'guest_house'], 'lodging',
        ['mosque'], 'religious_muslim',
        ['church'], 'religious_christian',
        ['school', 'elementary_school', 'high_school', 'preschool'], 'school',
        ['university', 'college', 'academy'], 'college',
        ['library'], 'library',
        ['post_office'], 'post',
        ['police', 'police_station'], 'police',
        ['fire_station'], 'fire_station',
        ['park', 'city_park', 'national_park'], 'park',
        ['garden', 'botanical_garden'], 'garden',
        ['playground'], 'playground',
        ['cinema', 'movie_theater'], 'cinema',
        ['theater', 'performing_arts'], 'theatre',
        ['museum', 'art_museum'], 'museum',
        ['stadium', 'sports_arena'], 'stadium',
        ['gym', 'fitness_center', 'sports_club', 'soccer_field'], 'soccer',
        ['swimming_pool'], 'swimming',
        ['bus_station', 'bus_stop'], 'bus',
        ['train_station'], 'railway',
        ['subway_station', 'metro_station'], 'railway_metro',
        ['airport'], 'airport',
        'dot_9',
    ]

    food_cats = [
        'restaurant', 'casual_dining', 'fine_dining', 'diner', 'bistro', 'steakhouse',
        'seafood_restaurant', 'pizza_restaurant', 'italian_restaurant', 'middle_eastern_restaurant',
        'fast_food_restaurant', 'fast_food', 'burger_restaurant', 'sandwich_shop', 'food_truck',
        'cafe', 'coffee_shop', 'tea_house', 'juice_bar', 'bakery', 'pastry_shop',
        'dessert_shop', 'donut_shop', 'ice_cream_shop', 'gelato_shop', 'butcher_shop', 'meat_shop',
    ]
    medical_cats = [
        'pharmacy', 'drugstore', 'hospital', 'emergency_room', 'urgent_care',
        'clinic', 'medical_clinic', 'doctor', 'medical_center', 'health_clinic',
        'dentist', 'dental_clinic', 'veterinarian', 'animal_hospital',
    ]
    shop_cats = [
        'supermarket', 'grocery_store', 'convenience_store', 'hypermarket', 'mini_market', 'market',
        'shopping_mall', 'department_store', 'shopping_center', 'retail', 'clothing_store',
        'shoe_store', 'fashion_store', 'boutique', 'furniture_store', 'home_goods_store',
        'florist', 'flower_shop', 'gift_shop', 'toy_store', 'hair_salon', 'barber_shop',
        'beauty_salon', 'laundry', 'dry_cleaner',
    ]
    green_cats = [
        'park', 'city_park', 'national_park', 'garden', 'botanical_garden',
        'playground', 'stadium', 'sports_arena', 'gym', 'fitness_center', 'sports_club',
        'soccer_field', 'swimming_pool',
    ]

    color_expr = [
        'case',
        ['in', cat, ['literal', food_cats]], '#fdba74' if is_dark else '#c2651a',
        ['in', cat, ['literal', medical_cats]], '#fca5a5' if is_dark else '#dc2626',
        ['in', cat, ['literal', shop_cats]], '#93c5fd' if is_dark else '#1d4ed8',
        ['in', cat, ['literal', green_cats]], '#86efac' if is_dark else '#15803d',
        '#cbd5e1' if is_dark else '#334155',
    ]

    return {
        'id': 'overture-places-label',
        'type': 'symbol',
        'source': 'overture_places',
        'source-layer': 'place',
        'minzoom': 13,
        'filter': ['>=', ['coalesce', ['get', 'confidence'], 0], 0.20],
        'layout': {
            'symbol-sort-key': ['-', 1, ['coalesce', ['get', 'confidence'], 0.5]],
            'icon-image': icon_expr,
            'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.68, 15.5, 0.85, 18, 1.0],
            'icon-padding': 1.5,
            'icon-allow-overlap': False,
            'text-field': ['coalesce', ['get', 'name_ar'], ['get', 'name']],
            'text-font': ['Noto Sans Arabic Regular', 'Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 13, 9.5, 15.5, 11.2, 18, 12.8],
            'text-letter-spacing': 0,
            'text-anchor': 'top',
            'text-offset': [0, 0.82],
            'text-max-width': 7.5,
            'text-padding': 2,
            'text-optional': True,
        },
        'paint': {
            'text-color': color_expr,
            'text-halo-color': '#0f172a' if is_dark else '#ffffff',
            'text-halo-width': 1.6,
        },
    }


def _build_nawlny_pois_layer(is_dark: bool) -> dict:
    """Live 237k local PostGIS POIs (overture_poi + osm poi) so map matches search index."""
    return {
        'id': 'nawlny-pois-label',
        'type': 'symbol',
        'source': 'nawlny_pois',
        'source-layer': 'nawlny_pois',
        'minzoom': 13.5,
        'layout': {
            'symbol-sort-key': ['case', ['==', ['get', 'kind'], 'poi'], 0, 1],
            'icon-image': 'dot_9',
            'icon-size': 0.8,
            'icon-padding': 1.5,
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Arabic Regular', 'Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 9.5, 16, 11.2],
            'text-letter-spacing': 0,
            'text-anchor': 'top',
            'text-offset': [0, 0.6],
            'text-max-width': 7.5,
            'text-padding': 2,
            'text-optional': True,
        },
        'paint': {
            'text-color': '#cbd5e1' if is_dark else '#475569',
            'text-halo-color': '#0f172a' if is_dark else '#ffffff',
            'text-halo-width': 1.5,
        },
    }


def _normalize_store_hex(color: str) -> str:
    c = (color or '').strip()
    if re.fullmatch(r'#[0-9A-Fa-f]{6}', c):
        return c.upper()
    return '#D70F64'


def _build_nawlny_stores_layer(is_dark: bool, store_color: str = '#D70F64') -> dict:
    """Live active Nawlny partner stores directly from PostGIS."""
    return {
        'id': 'nawlny-stores-circle',
        'type': 'circle',
        'source': 'nawlny_stores',
        'source-layer': 'nawlny_stores',
        'minzoom': 10,
        'paint': {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4.5, 14, 7, 17, 9],
            'circle-color': store_color,
            'circle-stroke-color': '#0f172a' if is_dark else '#ffffff',
            'circle-stroke-width': 2,
        },
    }


def _build_nawlny_stores_label_layer(is_dark: bool, store_color: str = '#D70F64', show_pin: bool = True) -> dict:
    return {
        'id': 'nawlny-stores-label',
        'type': 'symbol',
        'source': 'nawlny_stores',
        'source-layer': 'nawlny_stores',
        'minzoom': 11.5,
        'layout': {
            'symbol-sort-key': 0,
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Arabic Bold', 'Noto Sans Bold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 11.5, 10.5, 15, 12.5],
            'text-letter-spacing': 0,
            'text-anchor': 'top' if show_pin else 'center',
            'text-offset': [0, 0.9] if show_pin else [0, 0],
            'text-max-width': 8,
            'text-padding': 2,
        },
        'paint': {
            'text-color': store_color,
            'text-halo-color': '#0f172a' if is_dark else '#ffffff',
            'text-halo-width': 1.8,
        },
    }


def build_maplibre_style(theme: str, base_origin: str, app_ctx: str = 'customer', on_trip: bool = False) -> dict:
    """
    Build a Modern Delivery Light / Dark MapLibre Style v8 JSON
    backed 100% by self-hosted Martin Egypt PMTiles + Overture + live PostGIS POIs/stores.
    """
    is_dark = str(theme).lower() == 'dark'
    origin = (base_origin or '').rstrip('/')
    tiles_url = f"{origin}/tiles/egypt/{{z}}/{{x}}/{{y}}"
    glyphs_url = f"{origin}/tiles/font/{{fontstack}}/{{range}}"
    sprite_url = f"{origin}/api/v1/auth/map-vendor/ofm"
    flags = _get_martin_catalog_flags()
    has_overture = bool(flags.get('overture_buildings'))
    has_overture_places = False  # Excluded: Overture Egypt POIs contain centroid dumps & misplaced Facebook pins
    has_nawlny_pois = bool(flags.get('nawlny_pois'))

    # Read per-app Nawlny partner stores highlight settings dynamically from PlatformSetting
    store_color = '#D70F64'
    store_style = 'PIN_AND_LABEL'
    show_stores_for_ctx = True
    try:
        from apps.accounts.models import PlatformSetting
        ps = PlatformSetting.get_settings()
        store_color = _normalize_store_hex(getattr(ps, 'map_stores_color', '#D70F64'))
        store_style = getattr(ps, 'map_stores_style', 'PIN_AND_LABEL') or 'PIN_AND_LABEL'
        ctx = (app_ctx or 'customer').lower()
        if ctx == 'driver':
            show_stores_for_ctx = bool(getattr(ps, 'map_show_stores_driver', True))
            if on_trip and bool(getattr(ps, 'map_hide_stores_driver_on_trip', True)):
                show_stores_for_ctx = False
        elif ctx == 'supervisor':
            show_stores_for_ctx = bool(getattr(ps, 'map_show_stores_supervisor', True))
        else:
            show_stores_for_ctx = bool(getattr(ps, 'map_show_stores_customer', True))
    except Exception:
        show_stores_for_ctx = True

    has_nawlny_stores = bool(flags.get('nawlny_stores')) and show_stores_for_ctx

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
    if has_nawlny_pois:
        sources['nawlny_pois'] = {
            'type': 'vector',
            'tiles': [f"{origin}/tiles/nawlny_pois/{{z}}/{{x}}/{{y}}"],
            'minzoom': 12,
            'maxzoom': 19,
            'bounds': [24.6, 21.7, 36.9, 31.8],
        }
    if has_nawlny_stores:
        sources['nawlny_stores'] = {
            'type': 'vector',
            'tiles': [f"{origin}/tiles/nawlny_stores/{{z}}/{{x}}/{{y}}"],
            'minzoom': 10,
            'maxzoom': 19,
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
    if has_overture:
        cleaned_layers.append(_build_overture_building_3d_layer(is_dark))
    if not inserted_hn:
        cleaned_layers.append(_build_housenumber_layer(is_dark))
    if has_overture_places:
        cleaned_layers.append(_build_overture_places_layer(is_dark))
    if has_nawlny_pois:
        cleaned_layers.append(_build_nawlny_pois_layer(is_dark))
    if has_nawlny_stores:
        show_pin = store_style != 'LABEL_ONLY'
        if show_pin:
            cleaned_layers.append(_build_nawlny_stores_layer(is_dark, store_color=store_color))
        cleaned_layers.append(_build_nawlny_stores_label_layer(is_dark, store_color=store_color, show_pin=show_pin))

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
                WHERE kind IN ('poi', 'building')
                  AND (
                    (poly_geom IS NOT NULL AND ST_Contains(poly_geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326)))
                    OR ST_DWithin(geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326), 0.0003)
                  )
                ORDER BY dist_m ASC,
                         (CASE WHEN kind = 'poi' THEN 0 ELSE 1 END) ASC,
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

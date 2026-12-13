import hashlib
import os
import logging
import requests

logger = logging.getLogger(__name__)

PLACES_INDEX_UID = 'places'


def get_meili_config():
    url = (os.environ.get('MEILISEARCH_URL') or 'http://meilisearch:7700').rstrip('/')
    key = os.environ.get('MEILISEARCH_KEY') or 'foxshop_meili_master_key_2026'
    return url, {'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'}


def ensure_places_index():
    """Creates and configures the Meilisearch `places` index if needed."""
    url, headers = get_meili_config()
    try:
        r = requests.get(f'{url}/indexes/{PLACES_INDEX_UID}', headers=headers, timeout=5)
        if r.status_code == 404:
            requests.post(
                f'{url}/indexes',
                headers=headers,
                json={'uid': PLACES_INDEX_UID, 'primaryKey': 'id'},
                timeout=5,
            )
        requests.patch(
            f'{url}/indexes/{PLACES_INDEX_UID}/settings',
            headers=headers,
            json={
                'searchableAttributes': ['name_ar', 'name', 'display_name', 'city', 'district'],
                'filterableAttributes': ['source', 'city'],
                'sortableAttributes': ['priority', '_geo'],
                'rankingRules': ['words', 'typo', 'proximity', 'attribute', 'sort', 'exactness'],
                'typoTolerance': {'enabled': True, 'minWordSizeForTypos': {'oneTypo': 4, 'twoTypos': 8}},
            },
            timeout=10,
        )
        return True
    except Exception as e:
        logger.warning(f"Failed to configure Meilisearch places index: {e}")
        return False


def make_place_doc(display_name: str, lat: float, lng: float, source: str = 'osm', priority: int = 10, name_ar: str = '', name: str = '', city: str = '', district: str = ''):
    norm_key = f"{display_name.strip().lower()}:{round(float(lat), 3)}:{round(float(lng), 3)}"
    doc_id = hashlib.md5(norm_key.encode('utf-8')).hexdigest()[:16]
    return {
        'id': doc_id,
        'display_name': display_name,
        'name_ar': name_ar or display_name,
        'name': name or display_name,
        'city': city or '',
        'district': district or '',
        'lat': float(lat),
        'lng': float(lng),
        '_geo': {'lat': float(lat), 'lng': float(lng)},
        'source': source,
        'priority': int(priority),
    }


def index_places_meilisearch(docs: list) -> bool:
    if not docs:
        return True
    url, headers = get_meili_config()
    try:
        r = requests.post(
            f'{url}/indexes/{PLACES_INDEX_UID}/documents',
            headers=headers,
            json=docs,
            timeout=30,
        )
        return r.status_code in (200, 201, 202)
    except Exception as e:
        logger.warning(f"Meilisearch batch upload warning: {e}")
        return False


def search_places_meilisearch(query: str, lat: float = None, lng: float = None, limit: int = 8) -> list:
    q = (query or '').strip()
    if len(q) < 2:
        return []
    url, headers = get_meili_config()
    payload = {
        'q': q,
        'limit': limit,
        'attributesToRetrieve': ['display_name', 'lat', 'lng', 'source'],
    }
    if lat is not None and lng is not None:
        payload['sort'] = ['priority:desc', f'_geoPoint({float(lat)}, {float(lng)}):asc']
    else:
        payload['sort'] = ['priority:desc']

    try:
        r = requests.post(
            f'{url}/indexes/{PLACES_INDEX_UID}/search',
            headers=headers,
            json=payload,
            timeout=2,
        )
        if r.status_code != 200:
            return []
        hits = r.json().get('hits') or []
        return [
            {
                'display_name': h['display_name'],
                'lat': float(h['lat']),
                'lng': float(h['lng']),
                'source': h.get('source', 'meilisearch'),
            }
            for h in hits
            if h.get('display_name') and h.get('lat') is not None and h.get('lng') is not None
        ]
    except Exception as e:
        logger.warning(f"Meilisearch search warning: {e}")
        return []

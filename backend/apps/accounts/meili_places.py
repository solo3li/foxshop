import hashlib
import os
import logging
import requests

logger = logging.getLogger(__name__)

PLACES_INDEX_UID = 'places'

# Bidirectional Arabic <-> English OSM place synonyms so queries like "مول فاليو" find "Value Mall"
_PLACE_SYNONYM_GROUPS = [
    ('مول', 'mall'),
    ('سنتر', 'center', 'centre'),
    ('بلازا', 'plaza'),
    ('بارك', 'park'),
    ('جاردن', 'garden'),
    ('جاردنز', 'gardens'),
    ('تاور', 'برج', 'tower'),
    ('تاورز', 'towers'),
    ('بوابة', 'gate'),
    ('ماركت', 'سوق', 'market'),
    ('سوبرماركت', 'supermarket'),
    ('هايبر', 'hyper'),
    ('كافيه', 'cafe'),
    ('مطعم', 'restaurant'),
    ('صيدلية', 'pharmacy'),
    ('مستشفى', 'hospital'),
    ('عيادة', 'clinic'),
    ('مدرسة', 'school'),
    ('جامعة', 'university'),
    ('اكاديمية', 'academy'),
    ('كلية', 'college'),
    ('مسجد', 'جامع', 'mosque'),
    ('كنيسة', 'church'),
    ('نادي', 'كلوب', 'club'),
    ('بنك', 'bank'),
    ('فندق', 'hotel'),
    ('محطة', 'station'),
    ('مطار', 'airport'),
    ('ميدان', 'سكوير', 'square'),
    ('شارع', 'street'),
    ('طريق', 'road'),
    ('محور', 'axis'),
    ('كمبوند', 'compound'),
    ('فاليو', 'value', 'valeo'),
    ('مون', 'moon'),
    ('يارد', 'yard'),
    ('داون', 'down'),
    ('تاون', 'town'),
    ('سيتي', 'city'),
    ('ستار', 'star'),
    ('ستارز', 'stars'),
    ('جراند', 'grand'),
    ('رويال', 'royal'),
    ('فاميلي', 'family'),
    ('اوبن', 'open'),
    ('اير', 'air'),
    ('واتر', 'water'),
    ('واي', 'way'),
    ('جولف', 'golf'),
    ('هيلز', 'hills'),
    ('فيو', 'view'),
    ('بوينت', 'point'),
    ('وان', 'one'),
    ('كورنر', 'corner'),
    ('ديستريكت', 'district'),
    ('زيرو', 'zero'),
    ('كايرو', 'cairo'),
    ('فيستيفال', 'festival'),
    ('تيفولي', 'tivoli'),
    ('دوم', 'dome'),
    ('كونكورد', 'concord'),
    ('بورتو', 'porto'),
    ('اركان', 'arkan'),
    ('جاليريا', 'galleria'),
    ('كابيتال', 'capital'),
    ('سوديك', 'sodic'),
    ('اعمار', 'emaar'),
    ('ماونتن', 'mountain'),
    ('بالم', 'palm'),
    ('دار', 'dar'),
    ('مصر', 'misr'),
    ('الشروق', 'شروق', 'shorouk'),
    ('مدينتي', 'madinaty'),
    ('الرحاب', 'رحاب', 'rehab'),
    ('التجمع', 'تجمع', 'tagamoa'),
    ('المعادي', 'معادي', 'maadi'),
    ('الزمالك', 'زمالك', 'zamalek'),
    ('اكتوبر', 'october'),
    ('زايد', 'zayed'),
    ('العبور', 'عبور', 'obour'),
    ('بدر', 'badr'),
]


def _build_synonyms_map() -> dict[str, list[str]]:
    synonyms: dict[str, list[str]] = {}
    for group in _PLACE_SYNONYM_GROUPS:
        for term in group:
            others = [other for other in group if other != term]
            existing = synonyms.get(term, [])
            for o in others:
                if o not in existing:
                    existing.append(o)
            synonyms[term] = existing
    return synonyms


_MEILI_SESSION = requests.Session()


def get_meili_config():
    url = (os.environ.get('MEILISEARCH_URL') or 'http://meilisearch:7700').rstrip('/')
    key = os.environ.get('MEILISEARCH_KEY') or 'foxshop_meili_master_key_2026'
    return url, {'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'}


def ensure_places_index():
    """Creates and configures the Meilisearch `places` index if needed."""
    url, headers = get_meili_config()
    try:
        r = _MEILI_SESSION.get(f'{url}/indexes/{PLACES_INDEX_UID}', headers=headers, timeout=5)
        if r.status_code == 404:
            _MEILI_SESSION.post(
                f'{url}/indexes',
                headers=headers,
                json={'uid': PLACES_INDEX_UID, 'primaryKey': 'id'},
                timeout=5,
            )
        _MEILI_SESSION.patch(
            f'{url}/indexes/{PLACES_INDEX_UID}/settings',
            headers=headers,
            json={
                'searchableAttributes': ['name_ar', 'name', 'display_name', 'city', 'district'],
                'filterableAttributes': ['source', 'city'],
                'sortableAttributes': ['priority', '_geo'],
                'rankingRules': ['words', 'typo', 'proximity', 'attribute', 'sort', 'exactness'],
                'typoTolerance': {'enabled': True, 'minWordSizeForTypos': {'oneTypo': 4, 'twoTypos': 8}},
                'synonyms': _build_synonyms_map(),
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
        r = _MEILI_SESSION.post(
            f'{url}/indexes/{PLACES_INDEX_UID}/documents',
            headers=headers,
            json=docs,
            timeout=30,
        )
        return r.status_code in (200, 201, 202)
    except Exception as e:
        logger.warning(f"Meilisearch batch upload warning: {e}")
        return False


def search_places_meilisearch(
    query: str,
    lat: float = None,
    lng: float = None,
    limit: int = 8,
    matching_strategy: str = 'all',
) -> list:
    q = (query or '').strip()
    if len(q) < 2:
        return []
    url, headers = get_meili_config()
    payload = {
        'q': q,
        'limit': limit,
        'matchingStrategy': matching_strategy,
        'filter': 'source != "overture_poi"',
        'attributesToRetrieve': ['display_name', 'lat', 'lng', 'source'],
    }
    if lat is not None and lng is not None:
        # Geo proximity comes before priority so a nearby mall beats a distant city centroid
        payload['sort'] = [f'_geoPoint({float(lat)}, {float(lng)}):asc', 'priority:desc']
    else:
        payload['sort'] = ['priority:desc']

    try:
        r = _MEILI_SESSION.post(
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

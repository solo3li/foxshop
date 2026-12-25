import os
import logging
import httpx

logger = logging.getLogger(__name__)

MEILISEARCH_URL = os.getenv("MEILISEARCH_URL", "http://meilisearch:7700").rstrip('/')
MEILISEARCH_KEY = os.getenv("MEILISEARCH_KEY", "foxshop_meili_master_key_2026")

_client = None
_http_client = None


def _get_http_client():
    global _http_client
    if _http_client is None:
        headers = {'Content-Type': 'application/json'}
        if MEILISEARCH_KEY:
            headers['Authorization'] = f'Bearer {MEILISEARCH_KEY}'
        _http_client = httpx.Client(
            base_url=MEILISEARCH_URL,
            headers=headers,
            timeout=httpx.Timeout(1.5, connect=0.5),
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
    return _http_client


def get_meili_client():
    global _client
    if _client is not None:
        return _client
    try:
        import meilisearch
        _client = meilisearch.Client(MEILISEARCH_URL, MEILISEARCH_KEY)
        return _client
    except Exception as e:
        logger.warning(f"Meilisearch client initialization warning: {e}")
        return None


def init_meilisearch_indexes():
    client = get_meili_client()
    if not client:
        return
    try:
        # 1. Restaurants Index
        rest_idx = client.index('restaurants')
        rest_idx.update_searchable_attributes(['name', 'description', 'address_text'])
        rest_idx.update_filterable_attributes(['is_active', 'is_busy', 'rating', 'store_type', 'approval_status', '_geo'])
        rest_idx.update_sortable_attributes(['rating', 'delivery_fee'])

        # 2. Menu Items Index
        items_idx = client.index('menu_items')
        items_idx.update_searchable_attributes(['name', 'description', 'category_name', 'restaurant_name'])
        items_idx.update_filterable_attributes(['is_available', 'restaurant_id', 'base_price', 'store_type', 'restaurant_is_active', '_geo'])
        items_idx.update_sortable_attributes(['base_price'])
    except Exception as e:
        logger.warning(f"Could not initialize Meilisearch indexes: {e}")


def sync_restaurant_to_meili(restaurant):
    try:
        client = get_meili_client()
        if not client:
            return
        doc = {
            'id': str(restaurant.id),
            'name': restaurant.name,
            'slug': restaurant.slug or '',
            'description': restaurant.description or '',
            'address_text': restaurant.address_text or '',
            'store_type': restaurant.store_type or 'RESTAURANT',
            'delivery_mode': restaurant.delivery_mode or 'PLATFORM_MANAGED',
            'business_kind': restaurant.business_kind or 'COMMERCIAL_STORE',
            'business_kind_display': restaurant.get_business_kind_display(),
            'rating': float(restaurant.rating or 5.0),
            'rating_count': int(restaurant.rating_count or 0),
            'delivery_fee': float(restaurant.delivery_fee or 0.0),
            'estimated_prep_time_minutes': int(restaurant.estimated_prep_time_minutes or 25),
            'currency': getattr(restaurant, 'currency_id', 'EGP') or 'EGP',
            'logo_url': restaurant.logo.url if restaurant.logo else None,
            'logo_blurhash': getattr(restaurant, 'logo_blurhash', '') or '',
            'cover_url': restaurant.cover_image.url if restaurant.cover_image else None,
            'cover_blurhash': getattr(restaurant, 'cover_blurhash', '') or '',
            'is_active': bool(restaurant.is_active),
            'approval_status': getattr(restaurant, 'approval_status', 'APPROVED'),
            'is_busy': bool(restaurant.is_busy),
            'display_ready': True,
            '_geo': {
                'lat': float(restaurant.latitude),
                'lng': float(restaurant.longitude),
            } if restaurant.latitude and restaurant.longitude else None,
        }
        client.index('restaurants').add_documents([doc], primary_key='id')
    except Exception as e:
        logger.warning(f"Failed to sync restaurant {restaurant.id} to Meilisearch: {e}")


def delete_restaurant_from_meili(restaurant_id):
    try:
        client = get_meili_client()
        if not client:
            return
        client.index('restaurants').delete_document(str(restaurant_id))
    except Exception as e:
        logger.warning(f"Failed to delete restaurant {restaurant_id} from Meilisearch: {e}")


def sync_menu_item_to_meili(item):
    try:
        client = get_meili_client()
        if not client:
            return
        rest = item.category.restaurant
        pricing = item.get_pricing_info()
        doc = {
            'id': str(item.id),
            'name': item.name,
            'description': item.description or '',
            'base_price': str(pricing['original_price']),
            'price': float(pricing['effective_price']),
            'original_price': float(pricing['original_price']),
            'effective_price': float(pricing['effective_price']),
            'has_discount': bool(pricing['has_discount']),
            'discount_percent': int(pricing['discount_percent']),
            'discount_source': pricing['discount_source'],
            'image_url': item.image.url if item.image else None,
            'image_blurhash': getattr(item, 'image_blurhash', '') or '',
            'pricing_unit': item.pricing_unit,
            'weight_step': float(item.weight_step or 1.0),
            'min_order_quantity': float(item.min_order_quantity or 1.0),
            'barcode': item.barcode,
            'sku': item.sku,
            'stock_quantity': float(item.stock_quantity or 0.0),
            'is_stock_tracked': bool(item.is_stock_tracked),
            'is_available': bool(item.is_available),
            'is_popular': bool(item.is_popular),
            'category_id': str(item.category.id),
            'category_name': item.category.name,
            'restaurant_id': str(rest.id),
            'restaurant_name': rest.name,
            'restaurant_logo_url': (rest.logo.url if rest.logo else (rest.cover_image.url if rest.cover_image else None)),
            'store_type': rest.store_type or 'RESTAURANT',
            'restaurant_is_active': bool(rest.is_active),
            'has_required_modifiers': any(g.is_required or g.min_selections > 0 for g in item.get_all_modifier_groups()),
            'display_ready': True,
            '_geo': {
                'lat': float(rest.latitude),
                'lng': float(rest.longitude),
            } if rest.latitude and rest.longitude else None,
        }
        client.index('menu_items').add_documents([doc], primary_key='id')
    except Exception as e:
        logger.warning(f"Failed to sync menu item {item.id} to Meilisearch: {e}")


def delete_menu_item_from_meili(item_id):
    try:
        client = get_meili_client()
        if not client:
            return
        client.index('menu_items').delete_document(str(item_id))
    except Exception as e:
        logger.warning(f"Failed to delete menu item {item_id} from Meilisearch: {e}")


def search_meilisearch(query, lat=None, lng=None, radius_meters=10000, limit=20, store_type=None):
    """
    Single HTTP round-trip Meilisearch multi-search using a persistent keep-alive client.
    Filters active restaurants, available items, and store_type server-side BEFORE limit.
    """
    try:
        geo_filter = f"_geoRadius({lat}, {lng}, {radius_meters})" if (lat is not None and lng is not None) else None
        rest_filters = ["is_active = true"]
        item_filters = ["is_available = true"]
        if store_type and str(store_type).upper() != 'ALL':
            st = str(store_type).upper().replace('"', '')
            rest_filters.append(f'store_type = "{st}"')
            item_filters.append(f'store_type = "{st}"')
        if geo_filter:
            rest_filters.append(geo_filter)
            item_filters.append(geo_filter)

        payload = {
            "queries": [
                {
                    "indexUid": "restaurants",
                    "q": query,
                    "limit": limit,
                    "filter": rest_filters,
                    "attributesToRetrieve": ["*"],
                },
                {
                    "indexUid": "menu_items",
                    "q": query,
                    "limit": limit,
                    "filter": item_filters,
                    "attributesToRetrieve": ["*"],
                },
            ]
        }
        resp = _get_http_client().post("/multi-search", json=payload)
        resp.raise_for_status()
        results = resp.json().get("results") or []
        rest_hits = results[0].get("hits", []) if len(results) > 0 else []
        item_hits = results[1].get("hits", []) if len(results) > 1 else []
        return {
            "restaurants": rest_hits,
            "menu_items": item_hits,
        }
    except Exception as e:
        logger.warning(f"Meilisearch multi-search error: {e}")
        return {"restaurants": [], "menu_items": []}

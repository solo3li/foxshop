from rest_framework import generics, viewsets, permissions, status, parsers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView
from django.db.models import Q, prefetch_related_objects
from django.core.cache import cache
from django.utils import timezone
import hashlib
import logging
import re
from core.cache_utils import (
    PreSerializedJSONResponse,
    dumps_json_bytes,
    get_cached_bytes,
    get_home_version,
    get_request_origin,
    get_restaurants_version,
    get_search_version,
    get_sectors_version,
    get_zones_version,
    hydrate_bytes_origin,
    invalidate_catalog_versions,
    normalize_bytes_origin,
    set_cached_bytes,
    strip_vary_cookie,
)
from .models import (
    Restaurant,
    DeliveryZone,
    OperatingHours,
    StoreSector,
    get_surge_context,
    haversine_distance_km,
)
from .serializers import (
    RestaurantListSerializer, RestaurantDetailSerializer, MerchantRestaurantSerializer,
    OperatingHoursSerializer, SearchProductSerializer,
    HomeProductCardSerializer,
    StoreSectorSerializer, DeliveryZoneSerializer,
    attach_store_offer_stats,
    _is_privileged_store_viewer,
)
from apps.menus.models import MenuItem, MenuCategory
from apps.promotions.models import PromoBanner
from apps.promotions.serializers import PromoBannerSerializer

logger = logging.getLogger(__name__)

_ARABIC_DIACRITICS_RE = re.compile(r'[\u064B-\u065F\u0670]')


def normalize_arabic(text: str) -> str:
    if not text:
        return ''
    text = str(text).strip().lower()
    text = _ARABIC_DIACRITICS_RE.sub('', text)
    text = re.sub(r'[أإآٱ]', 'ا', text)
    text = text.replace('ة', 'ه').replace('ى', 'ي')
    return text


def _build_arabic_iregex(query: str) -> str:
    norm = normalize_arabic(query)
    if not norm:
        return ''
    parts = []
    for ch in norm:
        if ch == 'ا':
            parts.append('[اأإآٱ]')
        elif ch == 'ه':
            parts.append('[ةه]')
        elif ch == 'ي':
            parts.append('[ىي]')
        else:
            parts.append(re.escape(ch))
    return ''.join(parts)


def invalidate_search_cache(restaurant_id=None, *, sectors=False, zones=False):
    """Atomic O(1) scoped version invalidation on merchant/admin updates."""
    invalidate_catalog_versions(
        search=True,
        home=True,
        restaurants=True,
        sectors=sectors,
        zones=zones,
        restaurant_id=restaurant_id,
    )


def _resolve_store_zone_once(rest, lat: float, lng: float):
    """Match active delivery zone once and cache it on the instance for serializer reuse."""
    if hasattr(rest, '_prefetched_objects_cache') and 'delivery_zones' in rest._prefetched_objects_cache:
        active_zones = [z for z in rest.delivery_zones.all() if z.is_active]
    else:
        active_zones = list(rest.delivery_zones.filter(is_active=True))
    matched_zone = None
    for z in active_zones:
        if z.contains_point(lat, lng):
            matched_zone = z
            break
    if not matched_zone and active_zones:
        matched_zone = active_zones[0]
    rest._precomputed_zone = matched_zone
    return matched_zone


def _cached_json_response(raw_bytes: bytes, origin: str, cache_status: str, cache_control: str | None = None, extra_headers: dict | None = None):
    body = hydrate_bytes_origin(raw_bytes, origin) if cache_status == 'HIT' else raw_bytes
    headers = {'X-Cache': cache_status}
    if cache_control:
        headers['Cache-Control'] = cache_control
    if extra_headers:
        headers.update(extra_headers)
    resp = PreSerializedJSONResponse(body, status=status.HTTP_200_OK, headers=headers)
    return strip_vary_cookie(resp)


class CustomerSearchView(APIView):
    """
    Universal instant search across stores, products, and barcodes with Redis caching
    and geofencing delivery zone enforcement.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        q = request.query_params.get('q', '').strip()
        store_type = request.query_params.get('store_type', 'ALL').strip().upper()
        barcode = request.query_params.get('barcode', '').strip()
        lat_param = request.query_params.get('lat')
        lng_param = request.query_params.get('lng')

        customer_coords = None
        if lat_param is not None and lng_param is not None:
            try:
                customer_coords = (float(lat_param), float(lng_param))
            except (ValueError, TypeError):
                customer_coords = None

        # Build origin-independent Redis cache key (shared across SSR, web, and mobile)
        version = get_search_version()
        origin = get_request_origin(request)

        if customer_coords:
            grid = f"{customer_coords[0]:.2f}:{customer_coords[1]:.2f}"
        else:
            grid = "nogeo"

        norm_q = normalize_arabic(q)
        norm_barcode = barcode.lower()
        query_sig = f"q={norm_q}&b={norm_barcode}"
        q_hash = hashlib.md5(query_sig.encode('utf-8')).hexdigest()[:12]
        cache_key = f"foxshop:search:v{version}:{store_type}:{grid}:{q_hash}"

        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return _cached_json_response(
                cached_bytes,
                origin,
                'HIT',
                extra_headers={'X-Cache-TTL': '120'},
            )

        # 0. Meilisearch Integration with Graceful Independent DB Fallbacks
        meili_stores_used = False
        meili_products_used = False
        deliverable_stores = []
        deliverable_products = []

        if q:
            try:
                from apps.menus.meilisearch_service import search_meilisearch
                from core.image_utils import build_imgproxy_url
                lat_val = customer_coords[0] if customer_coords else None
                lng_val = customer_coords[1] if customer_coords else None
                meili_res = search_meilisearch(
                    q,
                    lat=lat_val,
                    lng=lng_val,
                    store_type=store_type if store_type and store_type != 'ALL' else None,
                )
                raw_m_rests = (meili_res or {}).get('restaurants') or []
                raw_m_items = (meili_res or {}).get('menu_items') or []

                # Zero-DB fast path: when Meilisearch returns display_ready docs and no polygon geofencing is needed
                if (
                    not customer_coords
                    and not barcode
                    and raw_m_rests
                    and raw_m_items
                    and all(isinstance(r, dict) and r.get('display_ready') for r in raw_m_rests)
                    and all(isinstance(m, dict) and m.get('display_ready') for m in raw_m_items)
                ):
                    stores_data = []
                    for r in raw_m_rests:
                        if not r.get('is_active') or r.get('approval_status', 'APPROVED') != 'APPROVED':
                            continue
                        if store_type and store_type != 'ALL' and (r.get('store_type') or '').upper() != store_type:
                            continue
                        stores_data.append({
                            'id': r['id'],
                            'name': r['name'],
                            'slug': r.get('slug', ''),
                            'description': r.get('description', ''),
                            'logo': build_imgproxy_url(r.get('logo_url'), request=request, width=300, height=300, quality=75),
                            'logo_blurhash': r.get('logo_blurhash', ''),
                            'cover_image': build_imgproxy_url(r.get('cover_url'), request=request, width=900, height=450, quality=75),
                            'cover_blurhash': r.get('cover_blurhash', ''),
                            'store_type': r.get('store_type', 'RESTAURANT'),
                            'delivery_mode': r.get('delivery_mode', 'PLATFORM_MANAGED'),
                            'business_kind': r.get('business_kind', 'COMMERCIAL_STORE'),
                            'business_kind_display': r.get('business_kind_display', ''),
                            'rating': float(r.get('rating') or 0.0),
                            'rating_count': int(r.get('rating_count') or 0),
                            'delivery_fee': float(r.get('delivery_fee') or 0.0),
                            'estimated_prep_time_minutes': int(r.get('estimated_prep_time_minutes') or 25),
                            'currency': r.get('currency', 'EGP'),
                            'is_busy': bool(r.get('is_busy')),
                            'distance_km': None,
                            'has_active_offers': False,
                            'max_discount_percent': 0,
                        })
                        if len(stores_data) >= 20:
                            break

                    products_data = []
                    for m in raw_m_items:
                        if not m.get('is_available') or not m.get('restaurant_is_active', True):
                            continue
                        if store_type and store_type != 'ALL' and (m.get('store_type') or '').upper() != store_type:
                            continue
                        raw_img = m.get('image_url')
                        if raw_img and request:
                            raw_img = request.build_absolute_uri(raw_img)
                        raw_logo = m.get('restaurant_logo_url')
                        if raw_logo and request:
                            raw_logo = request.build_absolute_uri(raw_logo)
                        products_data.append({
                            'id': m['id'],
                            'name': m['name'],
                            'description': m.get('description', ''),
                            'base_price': str(m.get('base_price', '0.00')),
                            'price': float(m.get('price', m.get('base_price', 0.0))),
                            'original_price': float(m.get('original_price', m.get('base_price', 0.0))),
                            'effective_price': float(m.get('effective_price', m.get('price', m.get('base_price', 0.0)))),
                            'has_discount': bool(m.get('has_discount')),
                            'discount_percent': int(m.get('discount_percent') or 0),
                            'discount_source': m.get('discount_source'),
                            'image': build_imgproxy_url(raw_img, request=request, width=400, height=400, quality=75),
                            'image_blurhash': m.get('image_blurhash', ''),
                            'pricing_unit': m.get('pricing_unit', 'PIECE'),
                            'weight_step': float(m.get('weight_step') or 1.0),
                            'min_order_quantity': float(m.get('min_order_quantity') or 1.0),
                            'barcode': m.get('barcode'),
                            'sku': m.get('sku'),
                            'stock_quantity': float(m.get('stock_quantity') or 0.0),
                            'is_stock_tracked': bool(m.get('is_stock_tracked')),
                            'is_available': bool(m.get('is_available', True)),
                            'is_popular': bool(m.get('is_popular')),
                            'restaurant_id': m.get('restaurant_id'),
                            'restaurant_name': m.get('restaurant_name', ''),
                            'restaurant_logo': build_imgproxy_url(raw_logo, request=request, width=160, height=160, quality=75),
                            'store_type': m.get('store_type', 'RESTAURANT'),
                            'category_id': m.get('category_id'),
                            'category_name': m.get('category_name', ''),
                            'has_required_modifiers': bool(m.get('has_required_modifiers')),
                        })
                        if len(products_data) >= 50:
                            break

                    if stores_data or products_data:
                        response_data = {
                            'query': q,
                            'store_type': store_type,
                            'total_stores': len(stores_data),
                            'total_products': len(products_data),
                            'cached': False,
                            'stores': stores_data,
                            'products': products_data,
                        }
                        cached_bytes = normalize_bytes_origin(
                            dumps_json_bytes(dict(response_data, cached=True)), origin
                        )
                        set_cached_bytes(cache_key, cached_bytes, 120)
                        return _cached_json_response(
                            dumps_json_bytes(response_data),
                            origin,
                            'MISS',
                            extra_headers={'X-Cache-TTL': '120'},
                        )

                if meili_res and (meili_res.get('restaurants') or meili_res.get('menu_items')):
                    rest_ids = [r['id'] for r in meili_res.get('restaurants', []) if isinstance(r, dict) and 'id' in r]
                    item_ids = [m['id'] for m in meili_res.get('menu_items', []) if isinstance(m, dict) and 'id' in m]
                    m_stores = []
                    m_products = []
                    if rest_ids:
                        qs = Restaurant.objects.filter(
                            id__in=rest_ids,
                            is_active=True,
                            approval_status=Restaurant.ApprovalStatus.APPROVED,
                        )
                        if store_type and store_type != 'ALL':
                            qs = qs.filter(store_type=store_type)
                        m_stores = list(qs)
                    if item_ids:
                        qs = MenuItem.objects.filter(
                            id__in=item_ids,
                            is_available=True,
                            category__restaurant__is_active=True,
                            category__restaurant__approval_status=Restaurant.ApprovalStatus.APPROVED,
                        ).select_related('category', 'category__restaurant')
                        if store_type and store_type != 'ALL':
                            qs = qs.filter(category__restaurant__store_type=store_type)
                        m_products = list(qs)

                    if m_stores:
                        meili_stores_used = True
                        if customer_coords:
                            lat, lng = customer_coords
                            for rest in m_stores:
                                in_range, dist = rest.is_within_delivery_range(lat, lng)
                                if in_range:
                                    rest.computed_distance = round(dist, 2)
                                    deliverable_stores.append(rest)
                            deliverable_stores.sort(key=lambda x: getattr(x, 'computed_distance', 999))
                        else:
                            deliverable_stores = m_stores[:20]

                    if m_products:
                        meili_products_used = True
                        if customer_coords:
                            lat, lng = customer_coords
                            rest_cache = {}
                            for item in m_products:
                                rest = item.category.restaurant
                                if rest.id not in rest_cache:
                                    in_range, _ = rest.is_within_delivery_range(lat, lng)
                                    rest_cache[rest.id] = in_range
                                if rest_cache[rest.id]:
                                    deliverable_products.append(item)
                        else:
                            deliverable_products = m_products[:50]
            except Exception as e:
                logger.warning(f"Meilisearch query failed, falling back to DB: {e}")
                meili_stores_used = False
                meili_products_used = False

        arabic_regex = _build_arabic_iregex(q) if q else ''
        has_arabic = bool(q and any('\u0600' <= ch <= '\u06FF' for ch in q))

        if not meili_stores_used:
            # 1. Search Stores (DB fallback)
            base_stores_qs = Restaurant.objects.filter(
                is_active=True,
                approval_status=Restaurant.ApprovalStatus.APPROVED,
            )
            if store_type and store_type != 'ALL':
                base_stores_qs = base_stores_qs.filter(store_type=store_type)

            if q:
                store_filter = Q(name__icontains=q) | Q(description__icontains=q)
                if arabic_regex:
                    store_filter |= Q(name__iregex=arabic_regex) | Q(description__iregex=arabic_regex)
                stores_qs = base_stores_qs.filter(store_filter)
                matched_stores = list(stores_qs)
                if not matched_stores and has_arabic and norm_q:
                    matched_stores = [
                        r for r in base_stores_qs
                        if norm_q in normalize_arabic(r.name) or norm_q in normalize_arabic(r.description)
                    ]
            elif barcode:
                matched_stores = list(
                    base_stores_qs.filter(menu_categories__items__barcode__iexact=barcode).distinct()
                )
            else:
                matched_stores = list(base_stores_qs[:20])

            deliverable_stores = []
            if customer_coords:
                lat, lng = customer_coords
                for rest in matched_stores:
                    in_range, dist = rest.is_within_delivery_range(lat, lng)
                    if in_range:
                        rest.computed_distance = round(dist, 2)
                        deliverable_stores.append(rest)
                deliverable_stores.sort(key=lambda x: getattr(x, 'computed_distance', 999))
            else:
                deliverable_stores = matched_stores[:20]

        if not meili_products_used:
            # 2. Search Products (DB fallback)
            base_products_qs = MenuItem.objects.filter(
                is_available=True,
                category__restaurant__is_active=True
            ).select_related('category', 'category__restaurant')

            if store_type and store_type != 'ALL':
                base_products_qs = base_products_qs.filter(category__restaurant__store_type=store_type)

            if barcode:
                products_qs = base_products_qs.filter(barcode__iexact=barcode)
                matched_products = list(products_qs)
            elif q:
                prod_filter = (
                    Q(name__icontains=q) |
                    Q(description__icontains=q) |
                    Q(category__name__icontains=q) |
                    Q(barcode__iexact=q) |
                    Q(sku__icontains=q)
                )
                if arabic_regex:
                    prod_filter |= (
                        Q(name__iregex=arabic_regex) |
                        Q(description__iregex=arabic_regex) |
                        Q(category__name__iregex=arabic_regex)
                    )
                matched_products = list(base_products_qs.filter(prod_filter))
                if not matched_products and has_arabic and norm_q:
                    matched_products = [
                        item for item in base_products_qs[:1000]
                        if (
                            norm_q in normalize_arabic(item.name) or
                            norm_q in normalize_arabic(item.description) or
                            norm_q in normalize_arabic(item.category.name)
                        )
                    ]
            else:
                matched_products = list(base_products_qs[:50])

            deliverable_products = []
            if customer_coords:
                lat, lng = customer_coords
                rest_cache = {}
                for item in matched_products:
                    rest = item.category.restaurant
                    if rest.id not in rest_cache:
                        in_range, _ = rest.is_within_delivery_range(lat, lng)
                        rest_cache[rest.id] = in_range
                    if rest_cache[rest.id]:
                        deliverable_products.append(item)
                    if len(deliverable_products) >= 50:
                        break
            else:
                deliverable_products = matched_products[:50]

        prefetch_related_objects(
            deliverable_products,
            'modifier_groups',
            'shared_modifier_groups',
            'category__modifier_groups',
        )
        top_stores = list(deliverable_stores[:20])
        surge_context = None
        if customer_coords and top_stores:
            lat, lng = customer_coords
            matched_zones = [_resolve_store_zone_once(r, lat, lng) for r in top_stores]
            surge_context = get_surge_context(matched_zones)
        attach_store_offer_stats(top_stores)
        stores_data = RestaurantListSerializer(
            top_stores, many=True, context={'request': request, 'surge_context': surge_context}
        ).data
        products_data = SearchProductSerializer(deliverable_products, many=True, context={'request': request}).data

        response_data = {
            'query': q,
            'store_type': store_type,
            'total_stores': len(stores_data),
            'total_products': len(products_data),
            'cached': False,
            'stores': stores_data,
            'products': products_data
        }

        # Cache pre-serialized JSON bytes (with cached=True and normalized origin) for 120s
        cached_bytes = normalize_bytes_origin(dumps_json_bytes(dict(response_data, cached=True)), origin)
        set_cached_bytes(cache_key, cached_bytes, 120)

        miss_bytes = dumps_json_bytes(response_data)
        return _cached_json_response(
            miss_bytes,
            origin,
            'MISS',
            extra_headers={'X-Cache-TTL': '120'},
        )

def _get_catalog_cache_version() -> int:
    return get_search_version()


def _request_origin_sig(request) -> str:
    return get_request_origin(request)


class CustomerRestaurantListView(generics.ListAPIView):
    serializer_class = RestaurantListSerializer
    permission_classes = [permissions.AllowAny]

    def list(self, request, *args, **kwargs):
        version = get_restaurants_version()
        origin = get_request_origin(request)
        store_type = (request.query_params.get('store_type') or 'ALL').strip().upper()
        q = normalize_arabic(request.query_params.get('q') or '')
        q_hash = hashlib.md5(q.encode('utf-8')).hexdigest()[:10] if q else 'all'

        lat_p = request.query_params.get('lat') or request.query_params.get('latitude')
        lng_p = request.query_params.get('lng') or request.query_params.get('longitude')
        coords = None
        grid = 'nogeo'
        if lat_p is not None and lng_p is not None:
            try:
                coords = (float(lat_p), float(lng_p))
                grid = f'{coords[0]:.2f}:{coords[1]:.2f}'
            except (ValueError, TypeError):
                grid = 'nogeo'

        cache_key = f'foxshop:restaurants:v{version}:{store_type}:{grid}:{q_hash}'
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return _cached_json_response(
                cached_bytes,
                origin,
                'HIT',
                cache_control='public, max-age=60, stale-while-revalidate=120',
            )

        queryset = list(self.filter_queryset(self.get_queryset()))
        surge_context = None
        if coords and queryset:
            lat, lng = coords
            matched_zones = [_resolve_store_zone_once(r, lat, lng) for r in queryset]
            surge_context = get_surge_context(matched_zones)
        attach_store_offer_stats(queryset)
        serializer = RestaurantListSerializer(
            queryset,
            many=True,
            context={'request': request, 'surge_context': surge_context},
        )
        raw_bytes = dumps_json_bytes(serializer.data)
        set_cached_bytes(cache_key, normalize_bytes_origin(raw_bytes, origin), 120)

        return _cached_json_response(
            raw_bytes,
            origin,
            'MISS',
            cache_control='public, max-age=60, stale-while-revalidate=120',
        )

    def get_queryset(self):
        qs = Restaurant.objects.filter(
            is_active=True,
            approval_status=Restaurant.ApprovalStatus.APPROVED,
        ).prefetch_related('delivery_zones')
        search_query = self.request.query_params.get('q')
        if search_query:
            qs = qs.filter(Q(name__icontains=search_query) | Q(description__icontains=search_query))

        store_type = self.request.query_params.get('store_type')
        if store_type and store_type.upper() != 'ALL':
            qs = qs.filter(store_type=store_type.upper())

        customer_lat = self.request.query_params.get('lat') or self.request.query_params.get('latitude')
        customer_lng = self.request.query_params.get('lng') or self.request.query_params.get('longitude')

        if customer_lat and customer_lng:
            try:
                lat = float(customer_lat)
                lng = float(customer_lng)
                filtered_restaurants = []
                for rest in qs:
                    in_range, dist = rest.is_within_delivery_range(lat, lng)
                    if in_range:
                        rest.computed_distance = round(dist, 2)
                        filtered_restaurants.append(rest)
                filtered_restaurants.sort(key=lambda x: getattr(x, 'computed_distance', 999))
                return filtered_restaurants
            except (ValueError, TypeError):
                pass
        return qs


class CustomerRestaurantDetailView(generics.RetrieveAPIView):
    serializer_class = RestaurantDetailSerializer
    permission_classes = [permissions.AllowAny]
    lookup_field = 'id'

    def get_queryset(self):
        return Restaurant.objects.filter(
            is_active=True,
            approval_status=Restaurant.ApprovalStatus.APPROVED,
        ).prefetch_related('operating_hours', 'delivery_zones')

    def retrieve(self, request, *args, **kwargs):
        rest_id = str(kwargs.get(self.lookup_field))
        lat_p = request.query_params.get('lat') or request.query_params.get('latitude')
        lng_p = request.query_params.get('lng') or request.query_params.get('longitude')
        grid = 'nogeo'
        if lat_p is not None and lng_p is not None:
            try:
                grid = f'{float(lat_p):.2f}:{float(lng_p):.2f}'
            except (ValueError, TypeError):
                grid = 'nogeo'

        # Only cache public (non-privileged) views so HOME_BASED privacy masking is never bypassed.
        user = getattr(request, 'user', None)
        is_anon_or_customer = (
            not user
            or not getattr(user, 'is_authenticated', False)
            or (
                not getattr(user, 'is_staff', False)
                and not getattr(user, 'is_superuser', False)
                and getattr(user, 'role', '') == 'CUSTOMER'
            )
        )
        origin = get_request_origin(request)
        cache_key = None
        if is_anon_or_customer:
            ver = get_restaurants_version()
            cache_key = f'foxshop:restaurant_detail:v{ver}:{rest_id}:{grid}'
            cached_bytes = get_cached_bytes(cache_key)
            if cached_bytes is not None:
                return _cached_json_response(
                    cached_bytes,
                    origin,
                    'HIT',
                    cache_control='public, max-age=60, stale-while-revalidate=120',
                )

        instance = self.get_object()
        serializer = self.get_serializer(instance)
        data = serializer.data
        raw_bytes = dumps_json_bytes(data)
        if cache_key and not _is_privileged_store_viewer(request, instance):
            set_cached_bytes(cache_key, normalize_bytes_origin(raw_bytes, origin), 120)
            return _cached_json_response(
                raw_bytes,
                origin,
                'MISS',
                cache_control='public, max-age=60, stale-while-revalidate=120',
            )
        return PreSerializedJSONResponse(raw_bytes, status=status.HTTP_200_OK)


class MerchantRestaurantViewSet(viewsets.ModelViewSet):
    serializer_class = MerchantRestaurantSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def get_queryset(self):
        # Allow merchant to manage their own restaurants (or admin to manage all)
        if self.request.user.is_staff or self.request.user.role == 'ADMIN':
            qs = Restaurant.objects.all()
        else:
            qs = Restaurant.objects.filter(owner=self.request.user)
        return qs.prefetch_related('operating_hours', 'delivery_zones')

    def perform_create(self, serializer):
        inst = serializer.save(owner=self.request.user)
        invalidate_search_cache(restaurant_id=inst.id)

    def update(self, request, *args, **kwargs):
        from decimal import Decimal, InvalidOperation
        from apps.deliveries.views_ops import log_supervisor_action
        from apps.notifications.services import publish_centrifugo_event

        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        is_admin = bool(request.user.is_staff or request.user.role == 'ADMIN')

        orig = {
            'name': instance.name,
            'description': instance.description,
            'whatsapp_number': instance.whatsapp_number,
            'address_text': instance.address_text,
            'latitude': float(instance.latitude) if instance.latitude is not None else None,
            'longitude': float(instance.longitude) if instance.longitude is not None else None,
            'store_type': instance.store_type,
            'delivery_mode': instance.delivery_mode,
            'estimated_prep_time_minutes': instance.estimated_prep_time_minutes,
            'delivery_fee': float(instance.delivery_fee or 0),
            'min_order_amount': float(instance.min_order_amount or 0),
            'delivery_radius_km': float(instance.delivery_radius_km or 10.0),
            'payout_bank_details': instance.payout_bank_details or '',
            'commercial_register': instance.commercial_register or '',
            'tax_number': instance.tax_number or '',
            'logo': instance.logo.name if instance.logo else '',
            'cover_image': instance.cover_image.name if instance.cover_image else '',
        }

        raw_data = {}
        for k in request.data.keys():
            if k in ('clear_logo', 'clear_cover_image'):
                continue
            raw_data[k] = request.data.get(k)

        clear_logo = str(request.data.get('clear_logo') or '').lower() in ('true', '1', 'yes')
        clear_cover = str(request.data.get('clear_cover_image') or '').lower() in ('true', '1', 'yes')

        if 'estimated_prep_time_minutes' in raw_data and raw_data['estimated_prep_time_minutes'] not in ('', None):
            try:
                prep_val = int(raw_data['estimated_prep_time_minutes'])
                if prep_val < 5 or prep_val > 180:
                    return Response(
                        {'error': 'وقت التحضير يجب أن يكون بين 5 و 180 دقيقة.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                raw_data['estimated_prep_time_minutes'] = prep_val
            except (TypeError, ValueError):
                return Response({'error': 'قيمة وقت التحضير غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)

        # Enforce Approval Workflow: Non-admin merchant CANNOT directly switch delivery_mode
        if not is_admin and 'delivery_mode' in raw_data:
            requested_mode = str(raw_data.get('delivery_mode') or '').strip()
            if requested_mode and requested_mode != instance.delivery_mode:
                return Response(
                    {
                        'error': 'تبديل نظام التوصيل بين أسطول المنصة والأسطول الخاص يتطلب موافقة الأدمن أو السوبرفايزر أولاً — استخدم زر «طلب تبديل نظام التوصيل».',
                        'code': 'DELIVERY_MODE_APPROVAL_REQUIRED',
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
            raw_data.pop('delivery_mode', None)

        # Enforce A3 & Own-Fleet Pricing Rules
        effective_mode = str(raw_data.get('delivery_mode') or instance.delivery_mode)
        if not is_admin and effective_mode != Restaurant.DeliveryMode.STORE_OWN_FLEET:
            raw_data.pop('delivery_fee', None)
            raw_data.pop('min_order_amount', None)
            raw_data.pop('delivery_radius_km', None)
            raw_data.pop('own_fleet_customer_pricing_mode', None)
            raw_data.pop('own_fleet_driver_payout_mode', None)
            raw_data.pop('own_fleet_driver_fixed_payout', None)
        else:
            first_zone = instance.delivery_zones.filter(is_active=True).first()
            zone_fee_floor = Decimal(str(first_zone.customer_min_delivery_fee)) if first_zone else Decimal('0.00')
            next_cust_pricing_mode = str(
                raw_data.get('own_fleet_customer_pricing_mode') or instance.own_fleet_customer_pricing_mode or 'PLATFORM_FORMULA'
            ).upper()
            if 'own_fleet_customer_pricing_mode' in raw_data:
                if next_cust_pricing_mode not in dict(Restaurant.OwnFleetCustomerPricingMode.choices):
                    return Response({'error': 'خيار تسعير توصيل العميل غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
                raw_data['own_fleet_customer_pricing_mode'] = next_cust_pricing_mode
            if 'own_fleet_driver_payout_mode' in raw_data:
                drv_mode = str(raw_data.get('own_fleet_driver_payout_mode') or '').upper()
                if drv_mode not in dict(Restaurant.OwnFleetDriverPayoutMode.choices):
                    return Response({'error': 'خيار تسعير أجر كابتن المتجر غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
                raw_data['own_fleet_driver_payout_mode'] = drv_mode
            if 'own_fleet_driver_fixed_payout' in raw_data and raw_data['own_fleet_driver_fixed_payout'] not in ('', None):
                try:
                    fp = Decimal(str(raw_data['own_fleet_driver_fixed_payout']))
                    if fp < 0 or fp > Decimal('500'):
                        return Response({'error': 'أجر الكابتن الثابت يجب أن يكون بين 0 و 500 ج.م.'}, status=status.HTTP_400_BAD_REQUEST)
                except (InvalidOperation, TypeError, ValueError):
                    return Response({'error': 'قيمة أجر الكابتن الثابت غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
            if 'delivery_fee' in raw_data and raw_data['delivery_fee'] not in ('', None):
                try:
                    df = Decimal(str(raw_data['delivery_fee']))
                    if df < 0 or df > Decimal('500'):
                        return Response({'error': 'رسوم التوصيل يجب أن تكون بين 0 و 500 ج.م.'}, status=status.HTTP_400_BAD_REQUEST)
                    if not is_admin and next_cust_pricing_mode == Restaurant.OwnFleetCustomerPricingMode.FIXED and df < zone_fee_floor:
                        return Response(
                            {'error': f'رسوم التوصيل الثابتة يجب أن لا تقل عن الحد الأدنى لرسوم المنصة في منطقتك ({zone_fee_floor:.0f} ج.م).'},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                except (InvalidOperation, TypeError, ValueError):
                    return Response({'error': 'قيمة رسوم التوصيل غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
            if 'min_order_amount' in raw_data and raw_data['min_order_amount'] not in ('', None):
                try:
                    mo = Decimal(str(raw_data['min_order_amount']))
                    if mo < 0 or mo > Decimal('10000'):
                        return Response({'error': 'الحد الأدنى للطلب غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
                except (InvalidOperation, TypeError, ValueError):
                    return Response({'error': 'قيمة الحد الأدنى للطلب غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
            if 'delivery_radius_km' in raw_data and raw_data['delivery_radius_km'] not in ('', None):
                try:
                    rad = float(raw_data['delivery_radius_km'])
                    if rad < 1.0 or rad > 50.0:
                        return Response({'error': 'نطاق التوصيل يجب أن يكون بين 1 و 50 كم.'}, status=status.HTTP_400_BAD_REQUEST)
                except (TypeError, ValueError):
                    return Response({'error': 'قيمة نطاق التوصيل غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)

        # Enforce A1: GPS coordinate change must stay inside an active DeliveryZone
        lat_sent = 'latitude' in raw_data and raw_data['latitude'] not in ('', None)
        lng_sent = 'longitude' in raw_data and raw_data['longitude'] not in ('', None)
        matched_zones = None
        location_changed = False
        if lat_sent or lng_sent:
            try:
                new_lat = float(raw_data.get('latitude', instance.latitude))
                new_lng = float(raw_data.get('longitude', instance.longitude))
            except (TypeError, ValueError):
                return Response({'error': 'إحداثيات الموقع غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
            raw_data['latitude'] = f"{new_lat:.6f}"
            raw_data['longitude'] = f"{new_lng:.6f}"
            if (
                orig['latitude'] is None
                or orig['longitude'] is None
                or abs(new_lat - orig['latitude']) > 0.00005
                or abs(new_lng - orig['longitude']) > 0.00005
            ):
                location_changed = True
                active_zones = list(DeliveryZone.objects.filter(is_active=True))
                if active_zones and not is_admin:
                    matched_zones = [z for z in active_zones if z.contains_point(new_lat, new_lng)]
                    if not matched_zones:
                        return Response(
                            {
                                'error': 'الموقع المحدد خارج مناطق التغطية المفعّلة حالياً — يرجى وضع الدبوس داخل إحدى مناطق التغطية.',
                                'code': 'OUTSIDE_COVERAGE_ZONE',
                            },
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                elif active_zones:
                    matched_zones = [z for z in active_zones if z.contains_point(new_lat, new_lng)]

        serializer = self.get_serializer(instance, data=raw_data, partial=partial)
        serializer.is_valid(raise_exception=True)
        inst = serializer.save()

        extra_update_fields = []
        if clear_logo and 'logo' not in raw_data:
            inst.logo = None
            inst.logo_blurhash = ''
            extra_update_fields.extend(['logo', 'logo_blurhash'])
        if clear_cover and 'cover_image' not in raw_data:
            inst.cover_image = None
            inst.cover_blurhash = ''
            extra_update_fields.extend(['cover_image', 'cover_blurhash'])
        if extra_update_fields:
            inst.save(update_fields=extra_update_fields)

        if matched_zones is not None and len(matched_zones) > 0:
            inst.delivery_zones.set(matched_zones)

        invalidate_search_cache(restaurant_id=inst.id)

        changes = {}
        if inst.name != orig['name']:
            changes['name'] = {'from': orig['name'], 'to': inst.name}
        if location_changed:
            changes['location'] = {
                'from': [orig['latitude'], orig['longitude']],
                'to': [float(inst.latitude), float(inst.longitude)],
            }
        if (inst.payout_bank_details or '') != orig['payout_bank_details']:
            changes['payout_bank_details'] = {
                'from': orig['payout_bank_details'],
                'to': inst.payout_bank_details or '',
            }
        if (inst.commercial_register or '') != orig['commercial_register']:
            changes['commercial_register'] = {'from': orig['commercial_register'], 'to': inst.commercial_register or ''}
        if (inst.tax_number or '') != orig['tax_number']:
            changes['tax_number'] = {'from': orig['tax_number'], 'to': inst.tax_number or ''}
        if inst.store_type != orig['store_type']:
            changes['store_type'] = {'from': orig['store_type'], 'to': inst.store_type}
        if inst.delivery_mode != orig['delivery_mode']:
            changes['delivery_mode'] = {'from': orig['delivery_mode'], 'to': inst.delivery_mode}
        if inst.estimated_prep_time_minutes != orig['estimated_prep_time_minutes']:
            changes['estimated_prep_time_minutes'] = {
                'from': orig['estimated_prep_time_minutes'],
                'to': inst.estimated_prep_time_minutes,
            }
        if (inst.logo.name if inst.logo else '') != orig['logo']:
            changes['logo'] = 'updated' if inst.logo else 'removed'
        if (inst.cover_image.name if inst.cover_image else '') != orig['cover_image']:
            changes['cover_image'] = 'updated' if inst.cover_image else 'removed'

        if changes:
            log_supervisor_action(
                request,
                action_type='MERCHANT_STORE_SETTINGS_UPDATED',
                target_type='Restaurant',
                target_id=str(inst.id),
                target_name=inst.name,
                details={'changes': changes},
            )
            sensitive_keys = [k for k in ('name', 'location', 'payout_bank_details', 'delivery_mode') if k in changes]
            if sensitive_keys:
                labels = {
                    'name': 'اسم المتجر',
                    'location': 'موقع المتجر على الخريطة',
                    'payout_bank_details': 'بيانات التحويل البنكي / InstaPay',
                    'delivery_mode': 'نظام التوصيل',
                }
                changed_ar = '، '.join(labels[k] for k in sensitive_keys)
                publish_centrifugo_event(
                    'supervisor:operations',
                    'MERCHANT_SETTINGS_CHANGED',
                    {
                        'restaurant_id': str(inst.id),
                        'restaurant_name': inst.name,
                        'sensitive_fields': sensitive_keys,
                        'changes': changes,
                        'message': f'قام التاجر بتحديث ({changed_ar}) لمتجر «{inst.name}».',
                    },
                )

        out = self.get_serializer(inst).data
        return Response(out, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='request-delivery-mode-change')
    def request_delivery_mode_change(self, request, pk=None):
        """Merchant requests switching between PLATFORM_MANAGED and STORE_OWN_FLEET (requires Supervisor/Admin approval)."""
        from apps.deliveries.views_ops import log_supervisor_action
        from apps.notifications.services import publish_centrifugo_event

        instance = self.get_object()
        if bool(request.data.get('cancel')):
            instance.pending_delivery_mode = ''
            instance.delivery_mode_request_note = ''
            instance.delivery_mode_requested_at = None
            instance.save(update_fields=['pending_delivery_mode', 'delivery_mode_request_note', 'delivery_mode_requested_at'])
            return Response({'message': 'تم إلغاء طلب تبديل نظام التوصيل.', 'restaurant': self.get_serializer(instance).data})

        target_mode = str(request.data.get('target_mode') or '').strip().upper()
        note = str(request.data.get('note') or '').strip()[:255]
        if target_mode not in dict(Restaurant.DeliveryMode.choices):
            return Response({'error': 'نظام التوصيل المطلوب غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
        if target_mode == instance.delivery_mode:
            return Response({'error': 'متجرك يعمل بالفعل على هذا النظام.'}, status=status.HTTP_400_BAD_REQUEST)

        instance.pending_delivery_mode = target_mode
        instance.delivery_mode_request_note = note
        instance.delivery_mode_requested_at = timezone.now()
        instance.delivery_mode_rejection_reason = ''
        instance.save(update_fields=[
            'pending_delivery_mode',
            'delivery_mode_request_note',
            'delivery_mode_requested_at',
            'delivery_mode_rejection_reason',
        ])

        mode_label = 'أسطول المتجر الخاص' if target_mode == Restaurant.DeliveryMode.STORE_OWN_FLEET else 'أسطول منصة ناولني'
        log_supervisor_action(
            request,
            action_type='MERCHANT_DELIVERY_MODE_REQUESTED',
            target_type='Restaurant',
            target_id=str(instance.id),
            target_name=instance.name,
            details={'current_mode': instance.delivery_mode, 'requested_mode': target_mode, 'note': note},
        )
        publish_centrifugo_event(
            'supervisor:operations',
            'DELIVERY_MODE_CHANGE_REQUESTED',
            {
                'restaurant_id': str(instance.id),
                'restaurant_name': instance.name,
                'current_mode': instance.delivery_mode,
                'requested_mode': target_mode,
                'note': note,
                'message': f'طلب متجر «{instance.name}» التحويل إلى {mode_label} وبانتظار موافقة الإدارة.',
            },
        )
        return Response({
            'message': f'تم إرسال طلب التحويل إلى «{mode_label}» بنجاح — سيتم التفعيل فور موافقة الأدمن أو السوبرفايزر.',
            'restaurant': self.get_serializer(instance).data,
        })

    def perform_destroy(self, instance):
        rid = instance.id
        instance.delete()
        invalidate_search_cache(restaurant_id=rid)


class MerchantToggleBusyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            restaurant = Restaurant.objects.get(pk=pk, owner=request.user)
        except Restaurant.DoesNotExist:
            return Response({'error': 'المطعم غير موجود أو ليس لديك صلاحية'}, status=status.HTTP_404_NOT_FOUND)

        restaurant.is_busy = not restaurant.is_busy
        restaurant.save(update_fields=['is_busy'])
        invalidate_search_cache(restaurant_id=restaurant.id)
        return Response({'is_busy': restaurant.is_busy, 'message': 'تم تغيير حالة الانشغال بنجاح'})


class MerchantUpdateStoreStatusView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            restaurant = Restaurant.objects.get(pk=pk, owner=request.user)
        except Restaurant.DoesNotExist:
            return Response({'error': 'المطعم غير موجود أو ليس لديك صلاحية'}, status=status.HTTP_404_NOT_FOUND)

        new_status = request.data.get('status')
        if new_status == 'OPEN':
            restaurant.is_active = True
            restaurant.is_busy = False
        elif new_status == 'BUSY':
            restaurant.is_active = True
            restaurant.is_busy = True
        elif new_status == 'CLOSED':
            restaurant.is_active = False
            restaurant.is_busy = False
        else:
            return Response({'error': 'الحالة غير صالحة. الحالات المسموحة: OPEN, BUSY, CLOSED'}, status=status.HTTP_400_BAD_REQUEST)

        restaurant.save(update_fields=['is_active', 'is_busy'])
        invalidate_search_cache(restaurant_id=restaurant.id)
        return Response({
            'message': 'تم تحديث حالة المطعم بنجاح',
            'is_active': restaurant.is_active,
            'is_busy': restaurant.is_busy,
            'status': new_status
        })


class MerchantOperatingHoursView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        try:
            restaurant = Restaurant.objects.get(pk=pk, owner=request.user)
        except Restaurant.DoesNotExist:
            return Response({'error': 'المطعم غير موجود أو ليس لديك صلاحية'}, status=status.HTTP_404_NOT_FOUND)

        # Ensure all 7 days exist for this restaurant (race-safe under concurrent mounts)
        existing_days = {h.day: h for h in OperatingHours.objects.filter(restaurant=restaurant)}
        for day_val in range(7):
            if day_val not in existing_days:
                OperatingHours.objects.get_or_create(
                    restaurant=restaurant,
                    day=day_val,
                    defaults={
                        'opening_time': '09:00:00',
                        'closing_time': '23:00:00',
                        'is_closed': False,
                    },
                )

        hours = OperatingHours.objects.filter(restaurant=restaurant).order_by('day')
        serializer = OperatingHoursSerializer(hours, many=True)
        return Response(serializer.data)

    def post(self, request, pk):
        try:
            restaurant = Restaurant.objects.get(pk=pk, owner=request.user)
        except Restaurant.DoesNotExist:
            return Response({'error': 'المطعم غير موجود أو ليس لديك صلاحية'}, status=status.HTTP_404_NOT_FOUND)

        hours_data = request.data.get('operating_hours', [])
        for item in hours_data:
            day = item.get('day')
            if day is not None:
                opening = item.get('opening_time') or '09:00:00'
                closing = item.get('closing_time') or '23:00:00'
                is_closed = bool(item.get('is_closed', False))

                OperatingHours.objects.update_or_create(
                    restaurant=restaurant,
                    day=int(day),
                    defaults={
                        'opening_time': opening,
                        'closing_time': closing,
                        'is_closed': is_closed
                    }
                )

        updated = OperatingHours.objects.filter(restaurant=restaurant).order_by('day')
        return Response({
            'message': 'تم حفظ ساعات العمل بنجاح',
            'operating_hours': OperatingHoursSerializer(updated, many=True).data
        })


class CustomerSectorListView(APIView):
    """Public endpoint returning dynamic StoreSectors managed in Django Admin (raw-byte Redis cached)."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        version = get_sectors_version()
        origin = get_request_origin(request)
        cache_key = f'foxshop:sectors:v{version}'
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return _cached_json_response(
                cached_bytes,
                origin,
                'HIT',
                cache_control='public, max-age=180, stale-while-revalidate=300',
            )

        sectors = StoreSector.objects.filter(is_active=True).order_by('sort_order', 'name')
        serializer = StoreSectorSerializer(sectors, many=True, context={'request': request})
        raw_bytes = dumps_json_bytes({'sectors': serializer.data})
        set_cached_bytes(cache_key, normalize_bytes_origin(raw_bytes, origin), 300)

        return _cached_json_response(
            raw_bytes,
            origin,
            'MISS',
            cache_control='public, max-age=180, stale-while-revalidate=300',
        )


class CustomerHomeFeedView(APIView):
    """
    Unified, raw-byte Redis-cached Home screen bootstrap endpoint.
    Returns sectors, deliverable stores, and curated quick_products in ONE compact request.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        version = get_home_version()
        origin = get_request_origin(request)

        lat_p = request.query_params.get('lat') or request.query_params.get('latitude')
        lng_p = request.query_params.get('lng') or request.query_params.get('longitude')
        coords = None
        grid = 'nogeo'
        if lat_p is not None and lng_p is not None:
            try:
                coords = (float(lat_p), float(lng_p))
                grid = f'{coords[0]:.2f}:{coords[1]:.2f}'
            except (ValueError, TypeError):
                coords = None

        cache_key = f'foxshop:home:v{version}:{grid}'
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return _cached_json_response(
                cached_bytes,
                origin,
                'HIT',
                cache_control='public, max-age=60, stale-while-revalidate=120',
            )

        sectors_qs = StoreSector.objects.filter(is_active=True).order_by('sort_order', 'name')
        sectors_data = StoreSectorSerializer(sectors_qs, many=True, context={'request': request}).data

        stores_qs = Restaurant.objects.filter(
            is_active=True,
            approval_status=Restaurant.ApprovalStatus.APPROVED,
        ).prefetch_related('delivery_zones')
        surge_context = None
        if coords:
            lat, lng = coords
            deliverable_stores = []
            matched_zones = []
            for rest in stores_qs:
                in_range, dist = rest.is_within_delivery_range(lat, lng)
                if in_range:
                    rest.computed_distance = round(dist, 2)
                    matched_zones.append(_resolve_store_zone_once(rest, lat, lng))
                    deliverable_stores.append(rest)
            deliverable_stores.sort(key=lambda x: getattr(x, 'computed_distance', 999))
            if matched_zones:
                surge_context = get_surge_context(matched_zones)
        else:
            deliverable_stores = list(stores_qs[:30])

        now = timezone.now()
        attach_store_offer_stats(deliverable_stores, now=now)
        stores_data = RestaurantListSerializer(
            deliverable_stores,
            many=True,
            context={'request': request, 'surge_context': surge_context},
        ).data

        # Active home promo banners
        banners_qs = (
            PromoBanner.objects.select_related('target_restaurant')
            .filter(is_active=True)
            .filter(Q(starts_at__isnull=True) | Q(starts_at__lte=now))
            .filter(Q(ends_at__isnull=True) | Q(ends_at__gte=now))
            .order_by('sort_order', '-created_at')[:10]
        )
        banners_data = PromoBannerSerializer(
            banners_qs, many=True, context={'request': request}
        ).data

        # Pick up to 3 popular/available products per sector (max 24 total) for 0ms client-side filtering
        deliverable_ids = [s.id for s in deliverable_stores]
        quick_items = []
        deal_items = []
        if deliverable_ids:
            items_qs = (
                MenuItem.objects.filter(
                    is_available=True,
                    category__restaurant_id__in=deliverable_ids,
                )
                .select_related('category', 'category__restaurant')
                .prefetch_related('modifier_groups', 'shared_modifier_groups', 'category__modifier_groups')
                .order_by('-is_popular', '-created_at')[:80]
            )
            per_sector_counts: dict[str, int] = {}
            for item in items_qs:
                st = (item.category.restaurant.store_type or 'RESTAURANT').upper()
                cnt = per_sector_counts.get(st, 0)
                if cnt < 3:
                    quick_items.append(item)
                    per_sector_counts[st] = cnt + 1
                if len(quick_items) >= 24:
                    break

            deal_candidates = (
                MenuItem.objects.filter(
                    is_available=True,
                    category__restaurant_id__in=deliverable_ids,
                )
                .filter(
                    Q(
                        discount_disabled_by_supervisor=False,
                        discount_type__in=[MenuItem.DiscountType.PERCENT, MenuItem.DiscountType.FIXED_PRICE],
                    )
                    | Q(
                        category__discount_disabled_by_supervisor=False,
                        category__discount_type=MenuCategory.DiscountType.PERCENT,
                    )
                )
                .select_related('category', 'category__restaurant')
                .prefetch_related('modifier_groups', 'shared_modifier_groups', 'category__modifier_groups')[:80]
            )
            active_deals = []
            for item in deal_candidates:
                pricing = item.get_pricing_info(now=now)
                if pricing['has_discount']:
                    item._cached_pricing = pricing
                    active_deals.append((pricing['discount_percent'], bool(item.is_popular), item))
            active_deals.sort(key=lambda t: (-t[0], -int(t[1])))
            deal_items = [t[2] for t in active_deals[:16]]

        quick_products_data = HomeProductCardSerializer(
            quick_items, many=True, context={'request': request}
        ).data
        deals_data = HomeProductCardSerializer(
            deal_items, many=True, context={'request': request}
        ).data

        payload = {
            'sectors': sectors_data,
            'stores': stores_data,
            'quick_products': quick_products_data,
            'banners': banners_data,
            'deals': deals_data,
            'cached': False,
        }
        cached_payload_bytes = normalize_bytes_origin(
            dumps_json_bytes(dict(payload, cached=True)), origin
        )
        set_cached_bytes(cache_key, cached_payload_bytes, 120)

        miss_bytes = dumps_json_bytes(payload)
        return _cached_json_response(
            miss_bytes,
            origin,
            'MISS',
            cache_control='public, max-age=60, stale-while-revalidate=120',
        )


class CustomerZoneDetectView(APIView):
    """
    Lists active DeliveryZones with polygons & center points,
    and automatically detects which zone contains a given (lat, lng).
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        lat_param = request.query_params.get('lat')
        lng_param = request.query_params.get('lng')
        coords = None
        grid = 'nogeo'
        if lat_param is not None and lng_param is not None:
            try:
                coords = (float(lat_param), float(lng_param))
                grid = f'{coords[0]:.3f}:{coords[1]:.3f}'
            except (ValueError, TypeError):
                coords = None

        version = get_zones_version()
        origin = get_request_origin(request)
        cache_key = f'foxshop:zones:v{version}:{grid}'
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return _cached_json_response(
                cached_bytes,
                origin,
                'HIT',
                cache_control='public, max-age=180, stale-while-revalidate=300',
            )

        zones = list(DeliveryZone.objects.filter(is_active=True).order_by('city', 'name'))
        matched_zone = None
        if coords is not None:
            lat, lng = coords
            for z in zones:
                if z.contains_point(lat, lng):
                    matched_zone = z
                    break

        payload = {
            'matched_zone': DeliveryZoneSerializer(matched_zone, context={'request': request}).data if matched_zone else None,
            'zones': DeliveryZoneSerializer(zones, many=True, context={'request': request}).data,
        }
        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, 300)

        return _cached_json_response(
            raw_bytes,
            origin,
            'MISS',
            cache_control='public, max-age=180, stale-while-revalidate=300',
        )

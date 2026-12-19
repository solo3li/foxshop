from rest_framework import generics, viewsets, permissions, status, parsers
from rest_framework.response import Response
from rest_framework.views import APIView
from django.db.models import Q, prefetch_related_objects
from django.core.cache import cache
from django.utils import timezone
import hashlib
import logging
import re
from core.image_utils import _is_https_request
from .models import Restaurant, DeliveryZone, OperatingHours, StoreSector, haversine_distance_km
from .serializers import (
    RestaurantListSerializer, RestaurantDetailSerializer,
    OperatingHoursSerializer, SearchProductSerializer,
    StoreSectorSerializer, DeliveryZoneSerializer,
    attach_store_offer_stats,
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


def invalidate_search_cache():
    """Atomic O(1) version invalidation on merchant inventory/status updates."""
    try:
        cache.incr('foxshop:search:version')
    except Exception:
        curr = cache.get('foxshop:search:version')
        new_ver = (int(curr) + 1) if curr is not None else 2
        cache.set('foxshop:search:version', new_ver, None)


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

        # Build Redis cache key
        version = cache.get('foxshop:search:version')
        if version is None:
            version = 1
            cache.set('foxshop:search:version', 1, None)

        if customer_coords:
            grid = f"{customer_coords[0]:.2f}:{customer_coords[1]:.2f}"
        else:
            grid = "nogeo"

        norm_q = normalize_arabic(q)
        norm_barcode = barcode.lower()
        req_proto = 'https' if _is_https_request(request) else 'http'
        try:
            req_host = request.get_host()
        except Exception:
            req_host = 'default'
        query_sig = f"q={norm_q}&b={norm_barcode}"
        q_hash = hashlib.md5(query_sig.encode('utf-8')).hexdigest()[:12]
        cache_key = f"foxshop:search:v{version}:{req_proto}:{req_host}:{store_type}:{grid}:{q_hash}"

        cached_response = cache.get(cache_key)
        if cached_response is not None:
            data = dict(cached_response)
            data['cached'] = True
            resp = Response(data, status=status.HTTP_200_OK)
            resp['X-Cache'] = 'HIT'
            resp['X-Cache-TTL'] = '120'
            return resp

        # 0. Meilisearch Integration with Graceful Independent DB Fallbacks
        meili_stores_used = False
        meili_products_used = False
        deliverable_stores = []
        deliverable_products = []

        if q:
            try:
                from apps.menus.meilisearch_service import search_meilisearch
                lat_val = customer_coords[0] if customer_coords else None
                lng_val = customer_coords[1] if customer_coords else None
                meili_res = search_meilisearch(q, lat=lat_val, lng=lng_val)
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
        attach_store_offer_stats(top_stores)
        stores_data = RestaurantListSerializer(top_stores, many=True, context={'request': request}).data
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

        # Cache with 120s TTL
        cache.set(cache_key, dict(response_data, cached=True), 120)

        response = Response(response_data, status=status.HTTP_200_OK)
        response['X-Cache'] = 'MISS'
        response['X-Cache-TTL'] = '120'
        return response

def _get_catalog_cache_version() -> int:
    version = cache.get('foxshop:search:version')
    if version is None:
        version = 1
        cache.set('foxshop:search:version', 1, None)
    return int(version)


def _request_origin_sig(request) -> str:
    req_proto = 'https' if _is_https_request(request) else 'http'
    try:
        req_host = request.get_host()
    except Exception:
        req_host = 'default'
    return f'{req_proto}:{req_host}'


class CustomerRestaurantListView(generics.ListAPIView):
    serializer_class = RestaurantListSerializer
    permission_classes = [permissions.AllowAny]

    def list(self, request, *args, **kwargs):
        version = _get_catalog_cache_version()
        origin = _request_origin_sig(request)
        store_type = (request.query_params.get('store_type') or 'ALL').strip().upper()
        q = normalize_arabic(request.query_params.get('q') or '')
        q_hash = hashlib.md5(q.encode('utf-8')).hexdigest()[:10] if q else 'all'

        lat_p = request.query_params.get('lat') or request.query_params.get('latitude')
        lng_p = request.query_params.get('lng') or request.query_params.get('longitude')
        grid = 'nogeo'
        if lat_p is not None and lng_p is not None:
            try:
                grid = f'{float(lat_p):.2f}:{float(lng_p):.2f}'
            except (ValueError, TypeError):
                grid = 'nogeo'

        cache_key = f'foxshop:restaurants:v{version}:{origin}:{store_type}:{grid}:{q_hash}'
        cached_data = cache.get(cache_key)
        if cached_data is not None:
            resp = Response(cached_data, status=status.HTTP_200_OK)
            resp['X-Cache'] = 'HIT'
            resp['Cache-Control'] = 'public, max-age=60, stale-while-revalidate=120'
            return resp

        queryset = list(self.filter_queryset(self.get_queryset()))
        attach_store_offer_stats(queryset)
        serializer = self.get_serializer(queryset, many=True)
        data = serializer.data
        cache.set(cache_key, data, 120)

        resp = Response(data, status=status.HTTP_200_OK)
        resp['X-Cache'] = 'MISS'
        resp['Cache-Control'] = 'public, max-age=60, stale-while-revalidate=120'
        return resp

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
        )


class MerchantRestaurantViewSet(viewsets.ModelViewSet):
    serializer_class = RestaurantDetailSerializer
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
        serializer.save(owner=self.request.user)
        invalidate_search_cache()

    def perform_update(self, serializer):
        serializer.save()
        invalidate_search_cache()

    def perform_destroy(self, instance):
        instance.delete()
        invalidate_search_cache()


class MerchantToggleBusyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            restaurant = Restaurant.objects.get(pk=pk, owner=request.user)
        except Restaurant.DoesNotExist:
            return Response({'error': 'المطعم غير موجود أو ليس لديك صلاحية'}, status=status.HTTP_404_NOT_FOUND)

        restaurant.is_busy = not restaurant.is_busy
        restaurant.save(update_fields=['is_busy'])
        invalidate_search_cache()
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
        invalidate_search_cache()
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
    """Public endpoint returning dynamic StoreSectors managed in Django Admin (Redis cached)."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        version = _get_catalog_cache_version()
        origin = _request_origin_sig(request)
        cache_key = f'foxshop:sectors:v{version}:{origin}'
        cached_payload = cache.get(cache_key)
        if cached_payload is not None:
            resp = Response(cached_payload, status=status.HTTP_200_OK)
            resp['X-Cache'] = 'HIT'
            resp['Cache-Control'] = 'public, max-age=180, stale-while-revalidate=300'
            return resp

        sectors = StoreSector.objects.filter(is_active=True).order_by('sort_order', 'name')
        serializer = StoreSectorSerializer(sectors, many=True, context={'request': request})
        payload = {'sectors': serializer.data}
        cache.set(cache_key, payload, 300)

        resp = Response(payload, status=status.HTTP_200_OK)
        resp['X-Cache'] = 'MISS'
        resp['Cache-Control'] = 'public, max-age=180, stale-while-revalidate=300'
        return resp


class CustomerHomeFeedView(APIView):
    """
    Unified, Redis-cached Home screen bootstrap endpoint.
    Returns sectors, deliverable stores, and curated quick_products in ONE compact request.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        version = _get_catalog_cache_version()
        origin = _request_origin_sig(request)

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

        cache_key = f'foxshop:home:v{version}:{origin}:{grid}'
        cached_payload = cache.get(cache_key)
        if cached_payload is not None:
            data = dict(cached_payload, cached=True)
            resp = Response(data, status=status.HTTP_200_OK)
            resp['X-Cache'] = 'HIT'
            resp['Cache-Control'] = 'public, max-age=60, stale-while-revalidate=120'
            return resp

        sectors_qs = StoreSector.objects.filter(is_active=True).order_by('sort_order', 'name')
        sectors_data = StoreSectorSerializer(sectors_qs, many=True, context={'request': request}).data

        stores_qs = Restaurant.objects.filter(
            is_active=True,
            approval_status=Restaurant.ApprovalStatus.APPROVED,
        ).prefetch_related('delivery_zones')
        if coords:
            lat, lng = coords
            deliverable_stores = []
            for rest in stores_qs:
                in_range, dist = rest.is_within_delivery_range(lat, lng)
                if in_range:
                    rest.computed_distance = round(dist, 2)
                    deliverable_stores.append(rest)
            deliverable_stores.sort(key=lambda x: getattr(x, 'computed_distance', 999))
        else:
            deliverable_stores = list(stores_qs[:30])

        now = timezone.now()
        attach_store_offer_stats(deliverable_stores, now=now)
        stores_data = RestaurantListSerializer(
            deliverable_stores, many=True, context={'request': request}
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

        quick_products_data = SearchProductSerializer(
            quick_items, many=True, context={'request': request}
        ).data
        deals_data = SearchProductSerializer(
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
        cache.set(cache_key, dict(payload, cached=True), 120)

        resp = Response(payload, status=status.HTTP_200_OK)
        resp['X-Cache'] = 'MISS'
        resp['Cache-Control'] = 'public, max-age=60, stale-while-revalidate=120'
        return resp


class CustomerZoneDetectView(APIView):
    """
    Lists active DeliveryZones with polygons & center points,
    and automatically detects which zone contains a given (lat, lng).
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        zones = list(DeliveryZone.objects.filter(is_active=True).order_by('city', 'name'))
        lat_param = request.query_params.get('lat')
        lng_param = request.query_params.get('lng')

        matched_zone = None
        if lat_param is not None and lng_param is not None:
            try:
                lat = float(lat_param)
                lng = float(lng_param)
                for z in zones:
                    if z.contains_point(lat, lng):
                        matched_zone = z
                        break
            except (ValueError, TypeError):
                pass

        return Response({
            'matched_zone': DeliveryZoneSerializer(matched_zone, context={'request': request}).data if matched_zone else None,
            'zones': DeliveryZoneSerializer(zones, many=True, context={'request': request}).data,
        }, status=status.HTTP_200_OK)

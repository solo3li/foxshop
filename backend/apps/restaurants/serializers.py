from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from core.image_utils import build_imgproxy_url
from .models import Restaurant, DeliveryZone, OperatingHours, StoreSector, calculate_dynamic_delivery_fee
from apps.menus.models import MenuItem, MenuCategory


def attach_store_offer_stats(restaurants, now=None):
    """Attach computed_max_discount_percent & computed_has_active_offers using cached per-store map + lean query."""
    from django.core.cache import cache
    from core.cache_utils import get_restaurants_version

    rest_list = list(restaurants)
    if not rest_list:
        return rest_list

    ver = get_restaurants_version()
    cache_key = f'foxshop:offer_stats:v{ver}'
    cached_map = cache.get(cache_key)

    if cached_map is None:
        current = now or timezone.now()
        cached_map = {}
        items = (
            MenuItem.objects.filter(
                is_available=True,
                category__restaurant__is_active=True,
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
            .select_related('category')
            .only(
                'id', 'base_price', 'discount_type', 'discount_value',
                'discount_starts_at', 'discount_ends_at', 'discount_disabled_by_supervisor',
                'category_id', 'category__restaurant_id', 'category__discount_type',
                'category__discount_value', 'category__discount_starts_at',
                'category__discount_ends_at', 'category__discount_disabled_by_supervisor',
            )
        )
        for item in items:
            info = item.get_pricing_info(now=current)
            if info['has_discount']:
                rid = str(item.category.restaurant_id)
                pct = info['discount_percent']
                if pct > cached_map.get(rid, 0):
                    cached_map[rid] = pct
        cache.set(cache_key, cached_map, 120)

    for r in rest_list:
        pct = int(cached_map.get(str(r.id), 0))
        r.computed_max_discount_percent = pct
        r.computed_has_active_offers = pct > 0
    return rest_list


class StoreSectorSerializer(serializers.ModelSerializer):
    image = serializers.SerializerMethodField()

    class Meta:
        model = StoreSector
        fields = [
            'id', 'code', 'name', 'short_title', 'search_placeholder',
            'icon_name', 'icon_svg', 'image', 'image_blurhash', 'sort_order', 'is_active'
        ]

    def get_image(self, obj):
        request = self.context.get('request')
        if obj.image:
            return build_imgproxy_url(obj.image.url, request=request, width=300, height=300, quality=80)
        if obj.image_url:
            return build_imgproxy_url(obj.image_url, request=request, width=300, height=300, quality=80)
        return None

class OperatingHoursSerializer(serializers.ModelSerializer):
    day_name = serializers.CharField(source='get_day_display', read_only=True)

    class Meta:
        model = OperatingHours
        fields = ['day', 'day_name', 'opening_time', 'closing_time', 'is_closed']


class DeliveryZoneSerializer(serializers.ModelSerializer):
    polygon_coordinates = serializers.ReadOnlyField(source='coordinates_list')
    currency = serializers.CharField(source='currency_id', read_only=True)
    center = serializers.SerializerMethodField()

    class Meta:
        model = DeliveryZone
        fields = [
            'id', 'name', 'city', 'currency', 'base_delivery_fee',
            'base_distance_km', 'per_km_fee', 'max_delivery_fee',
            'is_manual_surge_active', 'manual_surge_percent',
            'is_auto_surge_enabled', 'polygon_coordinates', 'center', 'is_active'
        ]

    def get_center(self, obj):
        coords = obj.coordinates_list
        if coords and len(coords) > 0:
            avg_lat = sum(float(c[0]) for c in coords) / len(coords)
            avg_lng = sum(float(c[1]) for c in coords) / len(coords)
            return {'latitude': round(avg_lat, 6), 'longitude': round(avg_lng, 6)}
        return None


def _is_privileged_store_viewer(request, instance) -> bool:
    if not request:
        return False
    user = getattr(request, 'user', None)
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if getattr(user, 'is_superuser', False) or getattr(user, 'is_staff', False):
        return True
    if str(getattr(user, 'id', '')) == str(getattr(instance, 'owner_id', '')):
        return True
    return getattr(user, 'role', '') in ('ADMIN', 'SUPERVISOR', 'OPS_MANAGER')


def _get_masked_home_address(instance) -> str:
    zones_cache = getattr(instance, '_prefetched_objects_cache', {})
    if 'delivery_zones' in zones_cache:
        active_zones = [z for z in instance.delivery_zones.all() if z.is_active]
    else:
        active_zones = list(instance.delivery_zones.filter(is_active=True)[:1])
    if active_zones:
        return f"{active_zones[0].name} — مشروع منزلي"
    return "مشروع منزلي معتمد"


def _apply_home_based_privacy(ret: dict, instance, request):
    if getattr(instance, 'business_kind', None) != Restaurant.BusinessKind.HOME_BASED:
        return ret
    if _is_privileged_store_viewer(request, instance):
        return ret
    if 'address_text' in ret:
        ret['address_text'] = _get_masked_home_address(instance)
    if ret.get('latitude') is not None:
        try:
            ret['latitude'] = round(float(ret['latitude']), 2)
        except (TypeError, ValueError):
            pass
    if ret.get('longitude') is not None:
        try:
            ret['longitude'] = round(float(ret['longitude']), 2)
        except (TypeError, ValueError):
            pass
    return ret


class RestaurantListSerializer(serializers.ModelSerializer):
    distance_km = serializers.SerializerMethodField(required=False)
    delivery_fee = serializers.SerializerMethodField()
    currency = serializers.CharField(source='currency_id', read_only=True)
    has_active_offers = serializers.SerializerMethodField()
    max_discount_percent = serializers.SerializerMethodField()
    business_kind_display = serializers.CharField(source='get_business_kind_display', read_only=True)

    class Meta:
        model = Restaurant
        fields = [
            'id', 'name', 'slug', 'description', 'logo', 'logo_blurhash', 'cover_image', 'cover_blurhash',
            'store_type', 'delivery_mode', 'business_kind', 'business_kind_display',
            'rating', 'rating_count', 'delivery_fee', 'estimated_prep_time_minutes',
            'currency', 'is_busy', 'distance_km',
            'has_active_offers', 'max_discount_percent',
        ]

    def get_has_active_offers(self, obj):
        return bool(getattr(obj, 'computed_has_active_offers', False))

    def get_max_discount_percent(self, obj):
        return int(getattr(obj, 'computed_max_discount_percent', 0) or 0)

    def get_distance_km(self, obj):
        return getattr(obj, 'computed_distance', None)

    def get_delivery_fee(self, obj):
        request = self.context.get('request')
        if request:
            lat = request.query_params.get('lat') or request.query_params.get('latitude')
            lng = request.query_params.get('lng') or request.query_params.get('longitude')
            if lat and lng:
                try:
                    zone_resolved = hasattr(obj, '_precomputed_zone')
                    fee_info = calculate_dynamic_delivery_fee(
                        obj,
                        lat,
                        lng,
                        matched_zone=getattr(obj, '_precomputed_zone', None),
                        zone_resolved=zone_resolved,
                        straight_dist=getattr(obj, 'computed_distance', None),
                        surge_context=self.context.get('surge_context'),
                    )
                    return float(fee_info['delivery_fee'])
                except Exception:
                    pass
        return float(obj.delivery_fee)

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        request = self.context.get('request')
        ret['logo'] = build_imgproxy_url(ret.get('logo'), request=request, width=300, height=300, quality=75)
        ret['cover_image'] = build_imgproxy_url(ret.get('cover_image'), request=request, width=900, height=450, quality=75)
        return _apply_home_based_privacy(ret, instance, request)


class RestaurantDetailSerializer(serializers.ModelSerializer):
    currency = serializers.CharField(source='currency_id', read_only=True)
    operating_hours = OperatingHoursSerializer(many=True, read_only=True)
    delivery_zones = DeliveryZoneSerializer(many=True, read_only=True)
    delivery_fee = serializers.SerializerMethodField()
    is_deliverable = serializers.SerializerMethodField()
    delivery_restriction_message = serializers.SerializerMethodField()
    has_active_offers = serializers.SerializerMethodField()
    max_discount_percent = serializers.SerializerMethodField()
    business_kind_display = serializers.CharField(source='get_business_kind_display', read_only=True)

    class Meta:
        model = Restaurant
        fields = [
            'id', 'name', 'slug', 'description', 'logo', 'logo_blurhash', 'cover_image', 'cover_blurhash',
            'store_type', 'delivery_mode', 'business_kind', 'business_kind_display',
            'approval_status', 'rejection_reason',
            'address_text', 'latitude', 'longitude', 'delivery_radius_km',
            'currency', 'min_order_amount', 'delivery_fee', 'estimated_prep_time_minutes',
            'rating', 'rating_count', 'is_active', 'is_busy', 'operating_hours', 'delivery_zones',
            'is_deliverable', 'delivery_restriction_message',
            'has_active_offers', 'max_discount_percent',
        ]
        read_only_fields = ['id', 'slug', 'rating', 'rating_count', 'approval_status', 'rejection_reason']

    def _ensure_offer_stats(self, obj):
        if not hasattr(obj, 'computed_max_discount_percent'):
            attach_store_offer_stats([obj])

    def get_has_active_offers(self, obj):
        self._ensure_offer_stats(obj)
        return bool(getattr(obj, 'computed_has_active_offers', False))

    def get_max_discount_percent(self, obj):
        self._ensure_offer_stats(obj)
        return int(getattr(obj, 'computed_max_discount_percent', 0) or 0)

    def _get_coords(self):
        request = self.context.get('request')
        if request:
            lat = request.query_params.get('lat')
            lng = request.query_params.get('lng')
            if lat is not None and lng is not None:
                try:
                    return float(lat), float(lng)
                except (ValueError, TypeError):
                    return None
        return None

    def get_is_deliverable(self, obj):
        coords = self._get_coords()
        if coords is not None:
            lat, lng = coords
            in_range, _ = obj.is_within_delivery_range(lat, lng)
            return in_range
        return True

    def get_delivery_restriction_message(self, obj):
        coords = self._get_coords()
        if coords is not None:
            lat, lng = coords
            in_range, dist = obj.is_within_delivery_range(lat, lng)
            if not in_range:
                if obj.delivery_zones.filter(is_active=True).exists():
                    return "عذراً، هذا المتجر لا يغطي موقعك الحالي حيث يقع خارج مناطق التوصيل المعتمدة لديه"
                return f"عذراً، هذا المتجر لا يغطي موقعك الحالي حيث يقع خارج مناطق التوصيل المعتمدة لديه (المسافة: {round(dist, 1)} كم)"
        return None

    def get_delivery_fee(self, obj):
        request = self.context.get('request')
        if request:
            lat = request.query_params.get('lat') or request.query_params.get('latitude')
            lng = request.query_params.get('lng') or request.query_params.get('longitude')
            if lat and lng:
                try:
                    zone_resolved = hasattr(obj, '_precomputed_zone')
                    fee_info = calculate_dynamic_delivery_fee(
                        obj,
                        lat,
                        lng,
                        matched_zone=getattr(obj, '_precomputed_zone', None),
                        zone_resolved=zone_resolved,
                        straight_dist=getattr(obj, 'computed_distance', None),
                        surge_context=self.context.get('surge_context'),
                    )
                    return float(fee_info['delivery_fee'])
                except Exception:
                    pass
        return float(obj.delivery_fee)

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        request = self.context.get('request')
        ret['logo'] = build_imgproxy_url(ret.get('logo'), request=request, width=300, height=300, quality=75)
        ret['cover_image'] = build_imgproxy_url(ret.get('cover_image'), request=request, width=900, height=450, quality=75)
        return _apply_home_based_privacy(ret, instance, request)


class MerchantRestaurantSerializer(serializers.ModelSerializer):
    """Dedicated merchant settings serializer exposing private legal/payout fields & writable delivery_fee."""
    currency = serializers.CharField(source='currency_id', read_only=True)
    operating_hours = OperatingHoursSerializer(many=True, read_only=True)
    delivery_zones = DeliveryZoneSerializer(many=True, read_only=True)
    business_kind_display = serializers.CharField(source='get_business_kind_display', read_only=True)
    zone_customer_min_delivery_fee = serializers.SerializerMethodField()
    zone_min_order_amount = serializers.SerializerMethodField()

    class Meta:
        model = Restaurant
        fields = [
            'id', 'name', 'slug', 'description', 'logo', 'logo_blurhash', 'cover_image', 'cover_blurhash',
            'whatsapp_number', 'store_type', 'delivery_mode',
            'pending_delivery_mode', 'delivery_mode_request_note', 'delivery_mode_requested_at', 'delivery_mode_rejection_reason',
            'own_fleet_customer_pricing_mode', 'own_fleet_driver_payout_mode', 'own_fleet_driver_fixed_payout',
            'business_kind', 'business_kind_display',
            'approval_status', 'rejection_reason',
            'address_text', 'latitude', 'longitude', 'delivery_radius_km',
            'currency', 'min_order_amount', 'delivery_fee', 'estimated_prep_time_minutes',
            'zone_customer_min_delivery_fee', 'zone_min_order_amount',
            'commission_rate', 'tax_number', 'commercial_register', 'payout_bank_details',
            'rating', 'rating_count', 'is_active', 'is_busy', 'operating_hours', 'delivery_zones',
        ]
        read_only_fields = [
            'id', 'slug', 'logo_blurhash', 'cover_blurhash', 'currency',
            'pending_delivery_mode', 'delivery_mode_request_note', 'delivery_mode_requested_at', 'delivery_mode_rejection_reason',
            'business_kind', 'business_kind_display', 'commission_rate',
            'rating', 'rating_count', 'approval_status', 'rejection_reason',
            'operating_hours', 'delivery_zones',
        ]

    def _first_active_zone(self, obj):
        if hasattr(obj, '_prefetched_objects_cache') and 'delivery_zones' in obj._prefetched_objects_cache:
            zones = [z for z in obj.delivery_zones.all() if z.is_active]
            return zones[0] if zones else None
        return obj.delivery_zones.filter(is_active=True).first()

    def get_zone_customer_min_delivery_fee(self, obj):
        z = self._first_active_zone(obj)
        return float(z.customer_min_delivery_fee) if (z and z.customer_min_delivery_fee is not None) else 0.0

    def get_zone_min_order_amount(self, obj):
        z = self._first_active_zone(obj)
        return float(z.min_order_amount) if (z and z.min_order_amount is not None) else 0.0

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        request = self.context.get('request')
        ret['logo'] = build_imgproxy_url(ret.get('logo'), request=request, width=300, height=300, quality=75)
        ret['cover_image'] = build_imgproxy_url(ret.get('cover_image'), request=request, width=900, height=450, quality=75)
        return _apply_home_based_privacy(ret, instance, request)


class SearchProductSerializer(serializers.ModelSerializer):
    price = serializers.SerializerMethodField()
    base_price = serializers.SerializerMethodField()
    original_price = serializers.SerializerMethodField()
    effective_price = serializers.SerializerMethodField()
    has_discount = serializers.SerializerMethodField()
    discount_percent = serializers.SerializerMethodField()
    discount_source = serializers.SerializerMethodField()
    image = serializers.SerializerMethodField()
    stock_quantity = serializers.SerializerMethodField()
    weight_step = serializers.SerializerMethodField()
    min_order_quantity = serializers.SerializerMethodField()
    restaurant_id = serializers.UUIDField(source='category.restaurant.id', read_only=True)
    restaurant_name = serializers.CharField(source='category.restaurant.name', read_only=True)
    store_type = serializers.CharField(source='category.restaurant.store_type', read_only=True)
    category_id = serializers.UUIDField(source='category.id', read_only=True)
    category_name = serializers.CharField(source='category.name', read_only=True)
    restaurant_logo = serializers.SerializerMethodField()
    has_required_modifiers = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = [
            'id', 'name', 'description', 'base_price', 'price',
            'original_price', 'effective_price', 'has_discount', 'discount_percent', 'discount_source',
            'image', 'image_blurhash', 'pricing_unit', 'weight_step', 'min_order_quantity',
            'barcode', 'sku',
            'stock_quantity', 'is_stock_tracked', 'is_available', 'is_popular',
            'rating', 'rating_count',
            'restaurant_id', 'restaurant_name', 'restaurant_logo', 'store_type',
            'category_id', 'category_name', 'has_required_modifiers'
        ]

    def _get_pricing(self, obj):
        if not hasattr(obj, '_cached_pricing'):
            obj._cached_pricing = obj.get_pricing_info()
        return obj._cached_pricing

    def get_restaurant_logo(self, obj):
        rest = getattr(getattr(obj, 'category', None), 'restaurant', None)
        if not rest:
            return None
        img = rest.logo or rest.cover_image
        if not img:
            return None
        request = self.context.get('request')
        url = img.url
        if request:
            url = request.build_absolute_uri(url)
        return build_imgproxy_url(url, request=request, width=160, height=160, quality=75)

    def get_has_required_modifiers(self, obj):
        return any(g.is_required or g.min_selections > 0 for g in obj.get_all_modifier_groups())

    def get_weight_step(self, obj):
        return float(obj.weight_step or 1.0)

    def get_min_order_quantity(self, obj):
        return float(obj.min_order_quantity or 1.0)

    def get_price(self, obj):
        return float(self._get_pricing(obj)['effective_price'])

    def get_base_price(self, obj):
        return str(self._get_pricing(obj)['original_price'])

    def get_original_price(self, obj):
        return float(self._get_pricing(obj)['original_price'])

    def get_effective_price(self, obj):
        return float(self._get_pricing(obj)['effective_price'])

    def get_has_discount(self, obj):
        return bool(self._get_pricing(obj)['has_discount'])

    def get_discount_percent(self, obj):
        return int(self._get_pricing(obj)['discount_percent'])

    def get_discount_source(self, obj):
        return self._get_pricing(obj)['discount_source']

    def get_stock_quantity(self, obj):
        return float(obj.stock_quantity)

    def get_image(self, obj):
        if not obj.image:
            return None
        request = self.context.get('request')
        url = obj.image.url
        if request:
            url = request.build_absolute_uri(url)
        return build_imgproxy_url(url, request=request, width=400, height=400, quality=75)


class HomeProductCardSerializer(SearchProductSerializer):
    """Lean serializer for home feed product cards (drops unused barcode/sku fields)."""

    class Meta(SearchProductSerializer.Meta):
        fields = [
            f for f in SearchProductSerializer.Meta.fields
            if f not in ('barcode', 'sku')
        ]

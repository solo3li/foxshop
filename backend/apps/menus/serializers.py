from decimal import Decimal
from rest_framework import serializers
from core.image_utils import build_imgproxy_url
from .models import MenuCategory, MenuItem, ModifierGroup, Modifier

class ModifierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Modifier
        fields = ['id', 'name', 'price_delta', 'is_available', 'sort_order']


class ModifierGroupSerializer(serializers.ModelSerializer):
    modifiers = ModifierSerializer(many=True, read_only=True)

    class Meta:
        model = ModifierGroup
        fields = ['id', 'name', 'is_required', 'min_selections', 'max_selections', 'sort_order', 'modifiers']


class MerchantModifierGroupSerializer(serializers.ModelSerializer):
    modifiers = ModifierSerializer(many=True, read_only=True)
    category_ids = serializers.SerializerMethodField()
    category_names = serializers.SerializerMethodField()
    item_ids = serializers.SerializerMethodField()
    item_names = serializers.SerializerMethodField()

    class Meta:
        model = ModifierGroup
        fields = [
            'id',
            'restaurant',
            'menu_item',
            'name',
            'is_required',
            'min_selections',
            'max_selections',
            'sort_order',
            'modifiers',
            'category_ids',
            'category_names',
            'item_ids',
            'item_names',
        ]
        read_only_fields = ['id', 'restaurant']

    def get_category_ids(self, obj):
        return [str(c.id) for c in obj.categories.all()]

    def get_category_names(self, obj):
        return [c.name for c in obj.categories.all()]

    def get_item_ids(self, obj):
        ids = [str(i.id) for i in obj.items.all()]
        if obj.menu_item_id and str(obj.menu_item_id) not in ids:
            ids.insert(0, str(obj.menu_item_id))
        return ids

    def get_item_names(self, obj):
        seen = {}
        if obj.menu_item_id and obj.menu_item:
            seen[str(obj.menu_item_id)] = obj.menu_item.name
        for i in obj.items.all():
            seen.setdefault(str(i.id), i.name)
        return list(seen.values())


class HybridImageField(serializers.ImageField):
    """
    Accepts both uploaded image files (Multipart/FormData)
    and valid URL/path strings (e.g. existing image path or external URL),
    or null/empty strings to clear.
    """
    def to_internal_value(self, data):
        if isinstance(data, str):
            data_clean = data.strip()
            if not data_clean or data_clean in ('null', 'undefined', 'None'):
                return None
            return data_clean
        return super().to_internal_value(data)


class MenuItemSerializer(serializers.ModelSerializer):
    image = HybridImageField(required=False, allow_null=True)
    modifier_groups = serializers.SerializerMethodField()
    restaurant_id = serializers.UUIDField(source='category.restaurant.id', read_only=True)
    restaurant_name = serializers.CharField(source='category.restaurant.name', read_only=True)
    restaurant_logo = serializers.SerializerMethodField()
    store_type = serializers.CharField(source='category.restaurant.store_type', read_only=True)
    currency = serializers.CharField(source='category.restaurant.currency_id', read_only=True)
    category_name = serializers.CharField(source='category.name', read_only=True)
    original_price = serializers.SerializerMethodField()
    effective_price = serializers.SerializerMethodField()
    has_discount = serializers.SerializerMethodField()
    discount_percent = serializers.SerializerMethodField()
    discount_source = serializers.SerializerMethodField()
    is_discount_active = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = [
            'id', 'category', 'category_name', 'restaurant_id', 'restaurant_name', 'restaurant_logo',
            'store_type', 'currency', 'name', 'description', 'base_price',
            'original_price', 'effective_price', 'has_discount', 'discount_percent',
            'discount_source', 'is_discount_active',
            'discount_type', 'discount_value', 'discount_starts_at', 'discount_ends_at',
            'discount_disabled_by_supervisor',
            'image', 'image_blurhash', 'pricing_unit', 'weight_step', 'min_order_quantity',
            'barcode', 'sku', 'stock_quantity', 'is_stock_tracked',
            'is_available', 'is_popular', 'modifier_groups'
        ]
        read_only_fields = ['id', 'discount_disabled_by_supervisor']

    def _get_pricing(self, obj):
        if not hasattr(obj, '_cached_pricing'):
            obj._cached_pricing = obj.get_pricing_info()
        return obj._cached_pricing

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

    def get_is_discount_active(self, obj):
        return bool(self._get_pricing(obj)['has_discount'])

    def validate(self, attrs):
        discount_type = attrs.get(
            'discount_type',
            getattr(self.instance, 'discount_type', MenuItem.DiscountType.NONE),
        )
        discount_value = attrs.get(
            'discount_value',
            getattr(self.instance, 'discount_value', Decimal('0.00')),
        )
        base_price = attrs.get(
            'base_price',
            getattr(self.instance, 'base_price', Decimal('0.00')),
        )
        starts_at = attrs.get(
            'discount_starts_at',
            getattr(self.instance, 'discount_starts_at', None),
        )
        ends_at = attrs.get(
            'discount_ends_at',
            getattr(self.instance, 'discount_ends_at', None),
        )

        if discount_type == MenuItem.DiscountType.NONE:
            attrs['discount_value'] = Decimal('0.00')
        elif discount_type == MenuItem.DiscountType.PERCENT:
            val = Decimal(str(discount_value or 0))
            if val <= Decimal('0.00') or val >= Decimal('100.00'):
                raise serializers.ValidationError({
                    'discount_value': 'نسبة الخصم يجب أن تكون أكبر من 0% وأقل من 100%.'
                })
        elif discount_type == MenuItem.DiscountType.FIXED_PRICE:
            val = Decimal(str(discount_value or 0))
            bp = Decimal(str(base_price or 0))
            if val <= Decimal('0.00') or val >= bp:
                raise serializers.ValidationError({
                    'discount_value': 'سعر العرض الخاص يجب أن يكون أكبر من صفر وأقل من السعر الأساسي.'
                })

        if starts_at and ends_at and ends_at <= starts_at:
            raise serializers.ValidationError({
                'discount_ends_at': 'تاريخ نهاية العرض يجب أن يكون بعد تاريخ البداية.'
            })

        return attrs

    def get_modifier_groups(self, obj):
        groups = obj.get_all_modifier_groups()
        return ModifierGroupSerializer(groups, many=True).data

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

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        ret['image'] = build_imgproxy_url(
            ret.get('image'),
            request=self.context.get('request'),
            width=500,
            height=500,
            quality=75,
        )
        return ret


class MenuCategorySerializer(serializers.ModelSerializer):
    items_count = serializers.SerializerMethodField()
    modifier_group_ids = serializers.SerializerMethodField()
    modifier_groups_count = serializers.SerializerMethodField()
    active_discount_percent = serializers.SerializerMethodField()

    class Meta:
        model = MenuCategory
        fields = [
            'id', 'restaurant', 'name', 'order', 'items_count',
            'modifier_group_ids', 'modifier_groups_count',
            'discount_type', 'discount_value', 'discount_starts_at',
            'discount_ends_at', 'discount_disabled_by_supervisor',
            'active_discount_percent',
        ]
        read_only_fields = [
            'id', 'restaurant', 'items_count', 'modifier_group_ids',
            'modifier_groups_count', 'discount_disabled_by_supervisor',
            'active_discount_percent',
        ]

    def get_active_discount_percent(self, obj):
        pct = obj.get_active_discount_percent()
        return float(pct) if pct is not None else 0.0

    def validate(self, attrs):
        discount_type = attrs.get(
            'discount_type',
            getattr(self.instance, 'discount_type', MenuCategory.DiscountType.NONE),
        )
        discount_value = attrs.get(
            'discount_value',
            getattr(self.instance, 'discount_value', Decimal('0.00')),
        )
        starts_at = attrs.get(
            'discount_starts_at',
            getattr(self.instance, 'discount_starts_at', None),
        )
        ends_at = attrs.get(
            'discount_ends_at',
            getattr(self.instance, 'discount_ends_at', None),
        )

        if discount_type == MenuCategory.DiscountType.NONE:
            attrs['discount_value'] = Decimal('0.00')
        elif discount_type == MenuCategory.DiscountType.PERCENT:
            val = Decimal(str(discount_value or 0))
            if val <= Decimal('0.00') or val >= Decimal('100.00'):
                raise serializers.ValidationError({
                    'discount_value': 'نسبة خصم التصنيف يجب أن تكون أكبر من 0% وأقل من 100%.'
                })

        if starts_at and ends_at and ends_at <= starts_at:
            raise serializers.ValidationError({
                'discount_ends_at': 'تاريخ نهاية خصم التصنيف يجب أن يكون بعد تاريخ البداية.'
            })

        return attrs

    def get_items_count(self, obj):
        annotated = getattr(obj, 'items_count', None)
        if annotated is not None:
            return annotated
        return obj.items.count()

    def get_modifier_group_ids(self, obj):
        return [str(g.id) for g in obj.modifier_groups.all()]

    def get_modifier_groups_count(self, obj):
        return len(list(obj.modifier_groups.all()))


class MenuCategoryWithItemsSerializer(serializers.ModelSerializer):
    items = MenuItemSerializer(many=True, read_only=True)
    active_discount_percent = serializers.SerializerMethodField()

    class Meta:
        model = MenuCategory
        fields = ['id', 'name', 'order', 'active_discount_percent', 'items']

    def get_active_discount_percent(self, obj):
        pct = obj.get_active_discount_percent()
        return float(pct) if pct is not None else 0.0

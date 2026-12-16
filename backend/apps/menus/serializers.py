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

    class Meta:
        model = MenuItem
        fields = [
            'id', 'category', 'category_name', 'restaurant_id', 'restaurant_name', 'restaurant_logo',
            'store_type', 'currency', 'name', 'description', 'base_price', 'image',
            'pricing_unit', 'weight_step', 'min_order_quantity',
            'barcode', 'sku', 'stock_quantity', 'is_stock_tracked',
            'is_available', 'is_popular', 'modifier_groups'
        ]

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

    class Meta:
        model = MenuCategory
        fields = ['id', 'restaurant', 'name', 'order', 'items_count', 'modifier_group_ids', 'modifier_groups_count']
        read_only_fields = ['id', 'restaurant', 'items_count', 'modifier_group_ids', 'modifier_groups_count']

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

    class Meta:
        model = MenuCategory
        fields = ['id', 'name', 'order', 'items']

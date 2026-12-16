from django.contrib import admin
from .models import MenuCategory, MenuItem, ModifierGroup, Modifier

class ModifierInline(admin.TabularInline):
    model = Modifier
    extra = 2

@admin.register(ModifierGroup)
class ModifierGroupAdmin(admin.ModelAdmin):
    list_display = ('name', 'restaurant', 'menu_item', 'is_required', 'min_selections', 'max_selections', 'sort_order')
    list_filter = ('restaurant', 'is_required')
    filter_horizontal = ('categories', 'items')
    inlines = [ModifierInline]

class ModifierGroupInline(admin.StackedInline):
    model = ModifierGroup
    extra = 1

@admin.register(MenuItem)
class MenuItemAdmin(admin.ModelAdmin):
    list_display = (
        'name', 'category', 'pricing_unit', 'base_price', 'discount_type', 'discount_value',
        'discount_disabled_by_supervisor', 'stock_quantity', 'is_stock_tracked', 'is_available', 'is_popular'
    )
    list_filter = (
        'category__restaurant__store_type', 'discount_type', 'discount_disabled_by_supervisor',
        'pricing_unit', 'is_stock_tracked', 'is_available', 'is_popular', 'category__restaurant'
    )
    search_fields = ('name', 'description', 'barcode', 'sku')
    inlines = [ModifierGroupInline]

@admin.register(MenuCategory)
class MenuCategoryAdmin(admin.ModelAdmin):
    list_display = ('name', 'restaurant', 'order', 'discount_type', 'discount_value', 'discount_disabled_by_supervisor')
    list_filter = ('restaurant__store_type', 'discount_type', 'discount_disabled_by_supervisor', 'restaurant')

from django.contrib import admin
from .models import Coupon, CouponUsage, PromoBanner


class CouponUsageInline(admin.TabularInline):
    model = CouponUsage
    extra = 0
    can_delete = False
    readonly_fields = ('user', 'order', 'discount_applied', 'used_at')

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Coupon)
class CouponAdmin(admin.ModelAdmin):
    list_display = (
        'code', 'discount_type', 'discount_value', 'funded_by',
        'restaurant', 'min_order_amount', 'first_order_only',
        'exclude_discounted_items', 'is_active', 'valid_from', 'valid_to'
    )
    list_filter = ('discount_type', 'funded_by', 'first_order_only', 'exclude_discounted_items', 'is_active')
    search_fields = ('code', 'restaurant__name')
    inlines = [CouponUsageInline]


@admin.register(PromoBanner)
class PromoBannerAdmin(admin.ModelAdmin):
    list_display = ('title', 'target_type', 'target_restaurant', 'target_sector_code', 'coupon_code', 'sort_order', 'is_active', 'starts_at', 'ends_at')
    list_filter = ('target_type', 'is_active')
    search_fields = ('title', 'subtitle', 'coupon_code', 'target_restaurant__name')
    ordering = ('sort_order', '-created_at')


@admin.register(CouponUsage)
class CouponUsageAdmin(admin.ModelAdmin):
    list_display = ('id', 'coupon', 'user', 'order', 'discount_applied', 'used_at')
    list_filter = ('coupon__discount_type', 'coupon__funded_by', 'used_at')
    search_fields = ('coupon__code', 'user__username', 'order__order_number')
    readonly_fields = ('id', 'coupon', 'user', 'order', 'discount_applied', 'used_at')

    def has_add_permission(self, request):
        return bool(request.user and request.user.is_superuser)

    def has_change_permission(self, request, obj=None):
        return bool(request.user and request.user.is_superuser)

    def has_delete_permission(self, request, obj=None):
        return bool(request.user and request.user.is_superuser)

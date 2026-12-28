from django.contrib import admin
from django.contrib.admin.models import LogEntry, ADDITION, CHANGE, DELETION
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.utils.html import format_html
from .models import User, Address, PlatformSetting


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ('username', 'email', 'phone_number', 'role', 'is_active', 'is_staff')
    list_filter = ('role', 'is_active', 'is_staff')
    search_fields = ('username', 'first_name', 'last_name', 'email', 'phone_number')
    fieldsets = BaseUserAdmin.fieldsets + (
        ('معلومات دور المنصة', {'fields': ('role', 'phone_number', 'avatar')}),
    )
    add_fieldsets = BaseUserAdmin.add_fieldsets + (
        ('معلومات دور المنصة', {'fields': ('role', 'phone_number', 'avatar')}),
    )


@admin.register(Address)
class AddressAdmin(admin.ModelAdmin):
    list_display = ('title', 'user', 'street', 'is_default', 'created_at')
    search_fields = ('title', 'user__username', 'street')
    list_filter = ('is_default',)


@admin.register(PlatformSetting)
class PlatformSettingAdmin(admin.ModelAdmin):
    list_display = (
        '__str__',
        'map_tiles_provider',
        'routing_provider',
        'geocoding_provider',
        'map_auto_fallback_to_osm',
        'platform_commission_percent',
        'updated_at',
    )
    readonly_fields = ('map_config_version', 'updated_at')
    fieldsets = (
        ('نظام الخرائط والتوجيه والبحث (تبديل لحظي أثناء التشغيل)', {
            'description': 'يمكنك التبديل المستقل بين OpenStreetMap/OSRM المجاني و Google Maps فوراً بدون إعادة تشغيل أو إعادة بناء التطبيقات.',
            'fields': (
                'map_tiles_provider',
                'routing_provider',
                'geocoding_provider',
                'map_auto_fallback_to_osm',
                'map_config_version',
            )
        }),
        ('التحكم في الخرائط والملاحة الخارجية (العميل والكابتن)', {
            'description': 'إعدادات لحظية للتحكم في إظهار الخريطة الحية وزر فتح المسار في خرائط Google داخل التطبيقات.',
            'fields': (
                'customer_show_in_app_map',
                'customer_show_external_google_maps_btn',
                'driver_show_in_app_map',
                'driver_show_external_nav_btn',
                'driver_default_nav_app',
            )
        }),
        ('تمييز متاجر ناولني على الخريطة', {
            'description': 'تحكم منفصل لكل تطبيق في إظهار ولون وشكل متاجر ناولني الحية على خريطة Martin (يطبق لحظياً).',
            'fields': (
                'map_show_stores_customer',
                'map_show_stores_driver',
                'map_show_stores_supervisor',
                'map_hide_stores_driver_on_trip',
                'map_stores_color',
                'map_stores_style',
            )
        }),
        ('مفاتيح Google Maps (إدخال يدوي)', {
            'description': 'قم بوضع مفتاح Google Maps السري للباك إند (مفعّل فيه Map Tiles API + Directions/Routes API + Geocoding API) والمفتاح العام لتطبيقات الويب.',
            'fields': ('google_maps_server_key', 'google_maps_client_key')
        }),
        ('إعدادات المنصة والعمولات الافتراضية', {
            'fields': (
                'default_search_radius_km',
                'cod_max_ceiling',
                'supervisor_max_settlement_limit',
                'platform_commission_percent',
                'own_fleet_commission_percent',
                'commission_vat_percent',
            )
        }),
        ('بيانات التحصيل و InstaPay للمنصة (تحويلات المتاجر)', {
            'fields': (
                'platform_instapay_name',
                'platform_instapay_phone',
                'platform_instapay_address',
                'platform_bank_name',
                'platform_bank_account',
                'platform_legal_name',
                'platform_tax_number',
            )
        }),
    )

    def has_add_permission(self, request):
        # Only allow 1 singleton instance
        if PlatformSetting.objects.exists():
            return False
        return True

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(LogEntry)
class LogEntryAdmin(admin.ModelAdmin):
    list_display = ('action_time', 'user', 'content_type', 'object_repr', 'action_flag_badge', 'change_message')
    list_filter = ('action_flag', 'content_type', 'action_time')
    search_fields = ('object_repr', 'change_message', 'user__username', 'user__email')
    date_hierarchy = 'action_time'
    readonly_fields = ('action_time', 'user', 'content_type', 'object_id', 'object_repr', 'action_flag', 'change_message')

    def action_flag_badge(self, obj):
        colors = {
            ADDITION: ('#d1fae5', '#047857', '🟢 إضافة'),
            CHANGE: ('#dbeafe', '#1d4ed8', '🔵 تعديل'),
            DELETION: ('#fee2e2', '#b91c1c', '🔴 حذف'),
        }
        bg, text, label = colors.get(obj.action_flag, ('#f1f5f9', '#475569', 'إجراء'))
        return format_html(
            '<span style="background-color: {}; color: {}; padding: 3px 8px; border-radius: 10px; font-size: 11px; font-weight: bold;">{}</span>',
            bg, text, label
        )
    action_flag_badge.short_description = "نوع الإجراء"

    def has_add_permission(self, request):
        return bool(request.user and request.user.is_superuser)

    def has_change_permission(self, request, obj=None):
        return bool(request.user and request.user.is_superuser)

    def has_delete_permission(self, request, obj=None):
        return bool(request.user and request.user.is_superuser)

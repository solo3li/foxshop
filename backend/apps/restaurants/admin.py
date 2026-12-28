import json
from django import forms
from django.contrib import admin, messages
from django.shortcuts import redirect, get_object_or_404
from django.urls import path
from django.utils import timezone
from django.utils.html import format_html
from .models import Restaurant, PendingPartnerStore, DeliveryZone, OperatingHours, StoreSector


class GooglePolygonWidget(forms.Widget):
    template_name = 'admin/restaurants/google_polygon_widget.html'

    def __init__(self, current_zone_id=None, attrs=None):
        self.current_zone_id = current_zone_id
        super().__init__(attrs)

    def format_value(self, value):
        if value is None or value == '':
            return '[]'
        if isinstance(value, str):
            return value
        return json.dumps(value)

    def value_from_datadict(self, data, files, name):
        raw = data.get(name, '[]')
        try:
            parsed = json.loads(raw or '[]')
            return parsed if isinstance(parsed, list) else []
        except Exception:
            return []

    def get_context(self, name, value, attrs):
        context = super().get_context(name, value, attrs)
        from apps.accounts.models import PlatformSetting
        setting = PlatformSetting.get_settings()
        other_zones = []
        qs = DeliveryZone.objects.filter(is_active=True)
        if self.current_zone_id:
            qs = qs.exclude(pk=self.current_zone_id)
        for z in qs:
            if z.coordinates_list and len(z.coordinates_list) >= 3:
                other_zones.append({'name': z.name, 'coords': z.coordinates_list})

        context['google_maps_key'] = getattr(setting, 'google_maps_client_key', '') or ''
        context['other_zones_json'] = json.dumps(other_zones)
        context['default_lat'] = 24.7136
        context['default_lng'] = 46.6753
        return context


class DeliveryZoneAdminForm(forms.ModelForm):
    class Meta:
        model = DeliveryZone
        fields = '__all__'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields['polygon_coordinates'].widget = GooglePolygonWidget(
            current_zone_id=self.instance.pk if self.instance else None
        )


class IconifySvgPickerWidget(forms.Widget):
    template_name = 'admin/restaurants/iconify_svg_picker_widget.html'


class StoreSectorAdminForm(forms.ModelForm):
    class Meta:
        model = StoreSector
        fields = '__all__'
        widgets = {
            'icon_svg': IconifySvgPickerWidget(),
        }


@admin.register(StoreSector)
class StoreSectorAdmin(admin.ModelAdmin):
    form = StoreSectorAdminForm
    list_display = ('name', 'short_title', 'code', 'icon_name', 'sort_order', 'stores_count', 'is_active')
    list_editable = ('sort_order', 'is_active')
    list_filter = ('is_active',)
    search_fields = ('name', 'short_title', 'code')
    ordering = ('sort_order', 'name')

    fieldsets = (
        ('بيانات القسم الأساسية', {
            'fields': (
                ('name', 'short_title'),
                ('code', 'sort_order', 'is_active'),
                'search_placeholder',
            )
        }),
        ('الأيقونة والصورة', {
            'fields': (
                'icon_svg',
                'icon_name',
                'image_url',
                'image',
            ),
            'description': 'ابحث واختر أيقونة SVG احترافية من مكتبة Iconify أو ارفع صورة القسم ليظهر تلقائياً في تطبيق العميل.'
        }),
    )

    @admin.display(description="عدد المتاجر")
    def stores_count(self, obj):
        return obj.restaurants.count()

class OperatingHoursInline(admin.TabularInline):
    model = OperatingHours
    extra = 7

try:
    from django.contrib.gis.admin import GISModelAdmin
    from django.contrib.gis.forms.widgets import OSMWidget

    class DeliveryZoneOSMWidget(OSMWidget):
        template_name = "gis/admin/delivery_zone_map.html"
        default_lon = 46.6753
        default_lat = 24.7136
        default_zoom = 11

    BaseDeliveryZoneAdmin = GISModelAdmin
    has_gis_admin = True
except Exception:
    BaseDeliveryZoneAdmin = admin.ModelAdmin
    has_gis_admin = False


@admin.register(DeliveryZone)
class DeliveryZoneAdmin(admin.ModelAdmin):
    form = DeliveryZoneAdminForm
    list_display = (
        'name', 'city', 'currency', 'base_delivery_fee', 'driver_base_fee',
        'subsidy_enabled', 'subsidy_max_commission_share_percent', 'service_fee_fixed',
        'max_delivery_fee', 'is_manual_surge_active', 'is_active'
    )
    list_filter = ('city', 'currency', 'subsidy_enabled', 'is_manual_surge_active', 'is_auto_surge_enabled', 'is_active')
    search_fields = ('name', 'city')

    fieldsets = (
        ('المعلومات الأساسية', {
            'fields': ('name', 'city', 'currency', 'is_active')
        }),
        ('تسعير العميل الديناميكي للمسافة (Customer Fee)', {
            'fields': ('min_order_amount', 'base_delivery_fee', 'base_distance_km', 'per_km_fee', 'max_delivery_fee'),
            'description': 'المعادلة: الرسوم الأساسية + (المسافة الفعلية - المسافة الأساسية) × سعر الكم الإضافي، بما لا يتجاوز الحد الأقصى. الحد الأدنى للسلة يمنع إتمام الطلب عند السلات الأصغر.'
        }),
        ('أجر الكابتن المستقل (Driver Payout)', {
            'fields': (
                'driver_base_fee', 'driver_base_distance_km', 'driver_per_km_fee',
                'driver_min_earnings', 'driver_max_earnings',
                'driver_assistant_fee', 'heavy_order_fee_per_assistant',
                'return_trip_payout_percent', 'return_trip_min_earnings',
            ),
            'description': 'معادلة أجر الكابتن والمساعدين والمرتجعات مستقلة تماماً عن رسوم التوصيل المعروضة للعميل ولا تظهر للعميل أبداً.'
        }),
        ('الدعم الممول ذاتياً ورسوم الخدمة (Subsidy & Service Fee)', {
            'fields': (
                'subsidy_enabled', 'subsidy_min_order_subtotal',
                'subsidy_max_commission_share_percent', 'customer_min_delivery_fee',
                'max_subsidy_amount',
                'protect_platform_coupon_margin',
                'service_fee_fixed', 'service_fee_percent', 'service_fee_max',
            ),
            'description': 'دعم التوصيل يُخصم فقط من عمولة المنصة لضمان عدم تحقيق خسارة. رسوم الخدمة 0 تُخفي السطر تلقائياً في تطبيق العميل.'
        }),
        ('إدارة الذروة والطقس (Surge Pricing %)', {
            'fields': (
                'is_manual_surge_active', 'manual_surge_percent',
                'is_auto_surge_enabled', 'auto_surge_percent', 'auto_surge_threshold_ratio'
            ),
            'description': 'تُضاف نسب الذروة كنسب مئوية % من قيمة التوصيل وأجر الكابتن.'
        }),
        ('حدود النطاق الجغرافي على خرائط جوجل', {
            'fields': ('polygon_coordinates',),
        }),
    )

class GoogleStoreLocationWidget(forms.Widget):
    template_name = 'admin/restaurants/google_store_location_widget.html'

    def get_context(self, name, value, attrs):
        context = super().get_context(name, value, attrs)
        from apps.accounts.models import PlatformSetting
        setting = PlatformSetting.get_settings()
        zones = []
        for z in DeliveryZone.objects.filter(is_active=True):
            if z.coordinates_list and len(z.coordinates_list) >= 3:
                zones.append({
                    'id': str(z.id),
                    'name': z.name,
                    'coords': z.coordinates_list,
                })
        default_lat = 30.0444
        default_lng = 31.2357
        if zones:
            pts = zones[0]['coords']
            default_lat = sum(float(p[0]) for p in pts) / len(pts)
            default_lng = sum(float(p[1]) for p in pts) / len(pts)

        context['google_maps_key'] = getattr(setting, 'google_maps_client_key', '') or ''
        context['zones_json'] = json.dumps(zones)
        context['default_lat'] = default_lat
        context['default_lng'] = default_lng
        return context


class RestaurantAdminForm(forms.ModelForm):
    map_picker = forms.CharField(
        required=False,
        label='تحديد موقع المتجر على الخريطة',
        widget=GoogleStoreLocationWidget(),
    )

    class Meta:
        model = Restaurant
        fields = '__all__'


@admin.register(Restaurant)
class RestaurantAdmin(admin.ModelAdmin):
    form = RestaurantAdminForm
    list_display = (
        'name', 'business_kind_badge', 'store_type_badge', 'approval_status_badge',
        'delivery_mode', 'owner', 'currency', 'commission_rate', 'delivery_fee',
        'rating', 'is_active', 'is_busy'
    )
    list_filter = ('business_kind', 'approval_status', 'sector', 'store_type', 'delivery_mode', 'currency', 'is_active', 'is_busy')
    search_fields = ('name', 'owner__username', 'owner__phone_number', 'whatsapp_number', 'owner_national_id')
    prepopulated_fields = {'slug': ('name',)}
    filter_horizontal = ('delivery_zones',)
    readonly_fields = (
        'rating', 'rating_count', 'created_at', 'approved_at',
        'owner_personal_photo_preview', 'owner_id_front_preview', 'owner_id_back_preview',
        'storefront_photo_preview', 'interior_photo_preview',
        'commercial_register_photo_preview', 'tax_card_photo_preview',
        'product_sample_1_preview', 'product_sample_2_preview',
    )
    inlines = [OperatingHoursInline]
    actions = ['approve_selected_stores', 'reject_selected_stores']

    fieldsets = (
        ('بيانات المتجر والقطاع (Store & Sector Info)', {
            'fields': (
                ('name', 'slug'),
                ('business_kind', 'approval_status', 'approved_at'),
                ('sector', 'store_type', 'delivery_mode'),
                'owner',
                ('logo', 'cover_image'),
                'description',
                'rejection_reason',
                ('is_active', 'is_busy'),
            )
        }),
        ('التحقق من الهوية ومستندات الانضمام (KYC Documents)', {
            'fields': (
                ('whatsapp_number', 'owner_id_document_type', 'owner_national_id'),
                ('owner_personal_photo', 'owner_personal_photo_preview'),
                ('owner_id_document_front', 'owner_id_front_preview'),
                ('owner_id_document_back', 'owner_id_back_preview'),
                ('storefront_photo', 'storefront_photo_preview'),
                ('interior_photo', 'interior_photo_preview'),
                ('commercial_register_photo', 'commercial_register_photo_preview'),
                ('tax_card_photo', 'tax_card_photo_preview'),
                ('product_sample_photo_1', 'product_sample_1_preview'),
                ('product_sample_photo_2', 'product_sample_2_preview'),
            ),
            'classes': ('collapse',),
        }),
        ('النطاق والموقع الجغرافي (Location & Zones)', {
            'fields': (
                'map_picker',
                'address_text',
                ('latitude', 'longitude'),
                'delivery_radius_km',
                'delivery_zones',
            )
        }),
        ('الإعدادات التشغيلية والمالية والضريبية (Operations & Finance)', {
            'fields': (
                ('currency', 'min_order_amount'),
                ('delivery_fee', 'estimated_prep_time_minutes'),
                ('commission_rate', 'tax_number'),
                ('commercial_register', 'payout_bank_details'),
            )
        }),
        ('التقييمات والإحصائيات (Ratings & Stats)', {
            'fields': (
                ('rating', 'rating_count'),
                'created_at',
            ),
            'classes': ('collapse',),
        }),
    )

    @admin.display(description="نوع المتجر / القطاع", ordering='store_type')
    def store_type_badge(self, obj):
        badges = {
            Restaurant.StoreType.RESTAURANT: ('#fef3c7', '#b45309', '🍔 مطعم'),
            Restaurant.StoreType.SUPERMARKET: ('#dbeafe', '#1d4ed8', '🛒 سوبرماركت / بقالة'),
            Restaurant.StoreType.PHARMACY: ('#fce7f3', '#be185d', '💊 صيدلية'),
            Restaurant.StoreType.BUTCHERY_VEG: ('#dcfce7', '#15803d', '🥩 ملحمة وخضار'),
            Restaurant.StoreType.FLOWERS_GIFTS: ('#f3e8ff', '#7e22ce', '🎁 زهور وهدايا'),
            Restaurant.StoreType.GENERAL_RETAIL: ('#ffedd5', '#c2410c', '🛍️ متاجر تجزئة عامة'),
        }
        bg, text, label = badges.get(
            obj.store_type,
            ('#f1f5f9', '#475569', obj.sector.name if obj.sector else obj.store_type)
        )
        return format_html(
            '<span style="background-color: {}; color: {}; padding: 4px 10px; border-radius: 12px; font-weight: bold; font-size: 11px; white-space: nowrap;">{}</span>',
            bg, text, label
        )

    @admin.display(description="نوع النشاط", ordering='business_kind')
    def business_kind_badge(self, obj):
        if obj.business_kind == Restaurant.BusinessKind.HOME_BASED:
            return format_html(
                '<span style="background-color:#f3e8ff;color:#6d28d9;padding:4px 10px;border-radius:12px;font-weight:bold;font-size:11px;white-space:nowrap;">🏠 مشروع منزلي</span>'
            )
        return format_html(
            '<span style="background-color:#dbeafe;color:#1d4ed8;padding:4px 10px;border-radius:12px;font-weight:bold;font-size:11px;white-space:nowrap;">🏪 محل تجاري</span>'
        )

    @admin.display(description="حالة الاعتماد", ordering='approval_status')
    def approval_status_badge(self, obj):
        if obj.approval_status == Restaurant.ApprovalStatus.APPROVED:
            return format_html('<span style="background:#dcfce7;color:#15803d;padding:3px 9px;border-radius:12px;font-weight:bold;font-size:11px;">معتمد</span>')
        if obj.approval_status == Restaurant.ApprovalStatus.REJECTED:
            return format_html('<span style="background:#fee2e2;color:#b91c1c;padding:3px 9px;border-radius:12px;font-weight:bold;font-size:11px;">مرفوض</span>')
        return format_html('<span style="background:#fef3c7;color:#b45309;padding:3px 9px;border-radius:12px;font-weight:bold;font-size:11px;">قيد المراجعة</span>')

    def _thumb(self, field):
        if not field:
            return '—'
        try:
            url = field.url
        except Exception:
            return '—'
        return format_html(
            '<a href="{}" target="_blank"><img src="{}" style="height:64px;width:64px;object-fit:cover;border-radius:8px;border:1px solid #cbd5e1;" /></a>',
            url, url
        )

    def owner_personal_photo_preview(self, obj): return self._thumb(obj.owner_personal_photo)
    def owner_id_front_preview(self, obj): return self._thumb(obj.owner_id_document_front)
    def owner_id_back_preview(self, obj): return self._thumb(obj.owner_id_document_back)
    def storefront_photo_preview(self, obj): return self._thumb(obj.storefront_photo)
    def interior_photo_preview(self, obj): return self._thumb(obj.interior_photo)
    def commercial_register_photo_preview(self, obj): return self._thumb(obj.commercial_register_photo)
    def tax_card_photo_preview(self, obj): return self._thumb(obj.tax_card_photo)
    def product_sample_1_preview(self, obj): return self._thumb(obj.product_sample_photo_1)
    def product_sample_2_preview(self, obj): return self._thumb(obj.product_sample_photo_2)

    @admin.action(description='✅ اعتماد وتفعيل المتاجر المحددة وأصحابها')
    def approve_selected_stores(self, request, queryset):
        from apps.notifications.services import notify_merchant_approved
        from apps.deliveries.views_stores import invalidate_supervisor_stores_cache
        from apps.restaurants.views import invalidate_search_cache
        count = 0
        for store in queryset.select_related('owner'):
            store.is_active = True
            store.approval_status = Restaurant.ApprovalStatus.APPROVED
            store.approved_at = timezone.now()
            store.rejection_reason = ''
            store.save(update_fields=['is_active', 'approval_status', 'approved_at', 'rejection_reason'])
            if store.owner and not store.owner.is_active:
                store.owner.is_active = True
                store.owner.save(update_fields=['is_active'])
            notify_merchant_approved(store)
            count += 1
        invalidate_supervisor_stores_cache()
        invalidate_search_cache()
        self.message_user(request, f"تم اعتماد وتفعيل {count} متجر وأصحابها بنجاح 🎉", level=messages.SUCCESS)

    @admin.action(description='❌ رفض طلبات الانضمام المحددة')
    def reject_selected_stores(self, request, queryset):
        from apps.notifications.services import notify_merchant_rejected
        from apps.deliveries.views_stores import invalidate_supervisor_stores_cache
        from apps.restaurants.views import invalidate_search_cache
        count = 0
        for store in queryset.select_related('owner'):
            store.is_active = False
            store.approval_status = Restaurant.ApprovalStatus.REJECTED
            if not store.rejection_reason:
                store.rejection_reason = 'تم رفض الطلب من لوحة الإدارة؛ يرجى مراجعة المستندات المرفوعة.'
            store.save(update_fields=['is_active', 'approval_status', 'rejection_reason'])
            if store.owner and store.owner.is_active:
                store.owner.is_active = False
                store.owner.save(update_fields=['is_active'])
            notify_merchant_rejected(store, reason=store.rejection_reason)
            count += 1
        invalidate_supervisor_stores_cache()
        invalidate_search_cache()
        self.message_user(request, f"تم رفض {count} طلب انضمام وإشعار أصحابها.", level=messages.WARNING)


@admin.register(PendingPartnerStore)
class PendingPartnerStoreAdmin(admin.ModelAdmin):
    list_display = (
        'name', 'business_kind_badge', 'owner_contact', 'zones_summary',
        'commission_rate', 'kyc_thumbnails', 'created_at', 'row_actions'
    )
    list_editable = ('commission_rate',)
    list_filter = ('business_kind', 'delivery_mode', 'sector')
    search_fields = ('name', 'owner__username', 'owner__first_name', 'owner__last_name', 'owner__phone_number', 'whatsapp_number', 'owner_national_id')
    actions = ['approve_selected_pending_stores', 'reject_selected_pending_stores']

    def get_queryset(self, request):
        return (
            super()
            .get_queryset(request)
            .filter(approval_status=Restaurant.ApprovalStatus.PENDING)
            .select_related('owner', 'sector')
            .prefetch_related('delivery_zones')
        )

    @admin.display(description="نوع النشاط", ordering='business_kind')
    def business_kind_badge(self, obj):
        if obj.business_kind == Restaurant.BusinessKind.HOME_BASED:
            return format_html(
                '<span style="background-color:#f3e8ff;color:#6d28d9;padding:4px 10px;border-radius:12px;font-weight:bold;font-size:11px;white-space:nowrap;">🏠 مشروع منزلي</span>'
            )
        return format_html(
            '<span style="background-color:#dbeafe;color:#1d4ed8;padding:4px 10px;border-radius:12px;font-weight:bold;font-size:11px;white-space:nowrap;">🏪 محل تجاري</span>'
        )

    @admin.display(description="المالك والتواصل")
    def owner_contact(self, obj):
        name = obj.owner.get_full_name() or obj.owner.username if obj.owner else '-'
        phone = obj.whatsapp_number or (obj.owner.phone_number if obj.owner else '-')
        return format_html('<strong>{}</strong><br><span style="color:#475569;font-size:11px;">{}</span>', name, phone or '-')

    @admin.display(description="المنطقة")
    def zones_summary(self, obj):
        zones = [z.name for z in obj.delivery_zones.all()]
        return '، '.join(zones) if zones else '-'

    @admin.display(description="المستندات")
    def kyc_thumbnails(self, obj):
        items = []
        for field, title in (
            (obj.owner_personal_photo, 'شخصية'),
            (obj.owner_id_document_front, 'هوية'),
            (obj.storefront_photo, 'واجهة'),
            (obj.product_sample_photo_1, 'عينة'),
        ):
            if field:
                try:
                    u = field.url
                    items.append(format_html(
                        '<a href="{}" target="_blank" title="{}"><img src="{}" style="height:36px;width:36px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;margin-left:3px;" /></a>',
                        u, title, u
                    ))
                except Exception:
                    pass
        return format_html(''.join(str(x) for x in items)) if items else '—'

    @admin.display(description="إجراء فوري")
    def row_actions(self, obj):
        return format_html(
            '<div style="display:flex;gap:6px;white-space:nowrap;">'
            '<a class="button" style="background:#10b981;color:#fff;font-weight:bold;padding:4px 10px;border-radius:6px;text-decoration:none;" href="approve-store/{}/">✅ اعتماد وتفعيل</a>'
            '<a class="button" style="background:#ef4444;color:#fff;font-weight:bold;padding:4px 10px;border-radius:6px;text-decoration:none;" href="reject-store/{}/">❌ رفض</a>'
            '</div>',
            obj.pk, obj.pk
        )

    def get_urls(self):
        urls = super().get_urls()
        custom_urls = [
            path('approve-store/<uuid:store_id>/', self.admin_site.admin_view(self.approve_single_store), name='restaurants_pendingpartnerstore_approve'),
            path('reject-store/<uuid:store_id>/', self.admin_site.admin_view(self.reject_single_store), name='restaurants_pendingpartnerstore_reject'),
        ]
        return custom_urls + urls

    def approve_single_store(self, request, store_id):
        from apps.notifications.services import notify_merchant_approved
        from apps.deliveries.views_stores import invalidate_supervisor_stores_cache
        from apps.restaurants.views import invalidate_search_cache
        store = get_object_or_404(Restaurant.objects.select_related('owner'), pk=store_id)
        store.is_active = True
        store.approval_status = Restaurant.ApprovalStatus.APPROVED
        store.approved_at = timezone.now()
        store.rejection_reason = ''
        store.save(update_fields=['is_active', 'approval_status', 'approved_at', 'rejection_reason'])
        if store.owner and not store.owner.is_active:
            store.owner.is_active = True
            store.owner.save(update_fields=['is_active'])
        invalidate_supervisor_stores_cache()
        invalidate_search_cache()
        notify_merchant_approved(store)
        self.message_user(request, f"تم اعتماد وتفعيل «{store.name}» وحساب المالك بنجاح 🎉", level=messages.SUCCESS)
        return redirect('admin:restaurants_pendingpartnerstore_changelist')

    def reject_single_store(self, request, store_id):
        from apps.notifications.services import notify_merchant_rejected
        from apps.deliveries.views_stores import invalidate_supervisor_stores_cache
        from apps.restaurants.views import invalidate_search_cache
        store = get_object_or_404(Restaurant.objects.select_related('owner'), pk=store_id)
        store.is_active = False
        store.approval_status = Restaurant.ApprovalStatus.REJECTED
        store.rejection_reason = store.rejection_reason or 'تم رفض الطلب من لوحة الإدارة؛ يرجى مراجعة المستندات المرفوعة.'
        store.save(update_fields=['is_active', 'approval_status', 'rejection_reason'])
        if store.owner and store.owner.is_active:
            store.owner.is_active = False
            store.owner.save(update_fields=['is_active'])
        invalidate_supervisor_stores_cache()
        invalidate_search_cache()
        notify_merchant_rejected(store, reason=store.rejection_reason)
        self.message_user(request, f"تم رفض طلب «{store.name}» وإشعار صاحبه.", level=messages.WARNING)
        return redirect('admin:restaurants_pendingpartnerstore_changelist')

    @admin.action(description='✅ اعتماد وتفعيل الطلبات المحددة')
    def approve_selected_pending_stores(self, request, queryset):
        from apps.notifications.services import notify_merchant_approved
        from apps.deliveries.views_stores import invalidate_supervisor_stores_cache
        from apps.restaurants.views import invalidate_search_cache
        count = 0
        for store in queryset.select_related('owner'):
            store.is_active = True
            store.approval_status = Restaurant.ApprovalStatus.APPROVED
            store.approved_at = timezone.now()
            store.rejection_reason = ''
            store.save(update_fields=['is_active', 'approval_status', 'approved_at', 'rejection_reason'])
            if store.owner and not store.owner.is_active:
                store.owner.is_active = True
                store.owner.save(update_fields=['is_active'])
            notify_merchant_approved(store)
            count += 1
        invalidate_supervisor_stores_cache()
        invalidate_search_cache()
        self.message_user(request, f"تم اعتماد وتفعيل {count} طلب بنجاح 🎉", level=messages.SUCCESS)

    @admin.action(description='❌ رفض الطلبات المحددة')
    def reject_selected_pending_stores(self, request, queryset):
        from apps.notifications.services import notify_merchant_rejected
        from apps.deliveries.views_stores import invalidate_supervisor_stores_cache
        from apps.restaurants.views import invalidate_search_cache
        count = 0
        for store in queryset.select_related('owner'):
            store.is_active = False
            store.approval_status = Restaurant.ApprovalStatus.REJECTED
            store.rejection_reason = store.rejection_reason or 'تم رفض الطلب من لوحة الإدارة؛ يرجى مراجعة المستندات المرفوعة.'
            store.save(update_fields=['is_active', 'approval_status', 'rejection_reason'])
            if store.owner and store.owner.is_active:
                store.owner.is_active = False
                store.owner.save(update_fields=['is_active'])
            notify_merchant_rejected(store, reason=store.rejection_reason)
            count += 1
        invalidate_supervisor_stores_cache()
        invalidate_search_cache()
        self.message_user(request, f"تم رفض {count} طلب.", level=messages.WARNING)

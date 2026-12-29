from decimal import Decimal
from django.db import models
from django.contrib.auth.models import AbstractUser
from django.core.cache import cache
import uuid

try:
    from django.contrib.gis.db import models as gis_models
    HAS_GIS_MODELS = True
except Exception:
    HAS_GIS_MODELS = False

class User(AbstractUser):
    class Roles(models.TextChoices):
        CUSTOMER = 'CUSTOMER', 'عميل'
        MERCHANT = 'MERCHANT', 'صاحب مطعم'
        AGENCY_MANAGER = 'AGENCY_MANAGER', 'مدير مكتب توصيل'
        DRIVER = 'DRIVER', 'كابتن توصيل'
        SUPERVISOR = 'SUPERVISOR', 'مشرف تشغيل'
        OPS_MANAGER = 'OPS_MANAGER', 'مدير عمليات'
        ADMIN = 'ADMIN', 'مدير نظام'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    role = models.CharField(max_length=20, choices=Roles.choices, default=Roles.CUSTOMER, db_index=True)
    phone_number = models.CharField(max_length=20, unique=True, null=True, blank=True)
    avatar = models.ImageField(upload_to='avatars/', null=True, blank=True)
    deletion_requested_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ طلب حذف الحساب")
    scheduled_deletion_at = models.DateTimeField(null=True, blank=True, db_index=True, verbose_name="موعد الحذف النهائي المجدول")
    deletion_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب طلب حذف الحساب")

    @property
    def is_customer(self):
        return self.role == self.Roles.CUSTOMER

    @property
    def is_merchant(self):
        return self.role == self.Roles.MERCHANT

    @property
    def is_agency_manager(self):
        return self.role == self.Roles.AGENCY_MANAGER

    @property
    def is_driver(self):
        return self.role == self.Roles.DRIVER

    @property
    def is_supervisor(self):
        return self.role == self.Roles.SUPERVISOR

    @property
    def is_ops_manager(self):
        return self.role == self.Roles.OPS_MANAGER or self.role == self.Roles.ADMIN

    def clean_phone_number(self):
        if self.phone_number:
            try:
                import phonenumbers
                parsed = phonenumbers.parse(self.phone_number, "EG")
                if phonenumbers.is_valid_number(parsed):
                    self.phone_number = phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
            except Exception:
                pass

    def save(self, *args, **kwargs):
        from core.image_utils import compress_model_images
        self.clean_phone_number()
        compress_model_images(self, [('avatar', (400, 400), 78)])
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.username} ({self.get_role_display()})"


class Address(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='addresses')
    title = models.CharField(max_length=100, help_text="المنزل، العمل، إلخ")
    street = models.CharField(max_length=255)
    building_number = models.CharField(max_length=50, blank=True)
    floor = models.CharField(max_length=50, blank=True)
    apartment_number = models.CharField(max_length=50, blank=True)
    delivery_instructions = models.TextField(blank=True, help_text="اترك الطلب عند الباب")
    
    latitude = models.DecimalField(max_digits=9, decimal_places=6)
    longitude = models.DecimalField(max_digits=9, decimal_places=6)
    is_default = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):
        if self.is_default:
            Address.objects.filter(user=self.user, is_default=True).update(is_default=False)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.title} - {self.user.username}"


class PlatformSetting(models.Model):
    """Singleton model for platform-wide settings (Maps/Routing/Geocoding providers, Google Maps keys, etc.)"""
    class MapTilesProvider(models.TextChoices):
        OSM = 'OSM', 'OpenStreetMap (مجاني / محلي)'
        GOOGLE = 'GOOGLE', 'Google Maps (2D Map Tiles API)'

    class RoutingProvider(models.TextChoices):
        OSRM = 'OSRM', 'OSRM المحلي (مجاني)'
        GOOGLE = 'GOOGLE', 'Google Routes / Directions API'

    class GeocodingProvider(models.TextChoices):
        NOMINATIM = 'NOMINATIM', 'PostGIS + Photon / Nominatim (مجاني / محلي)'
        GOOGLE = 'GOOGLE', 'Google Geocoding API'

    class NavApp(models.TextChoices):
        GOOGLE = 'google', 'Google Maps'
        WAZE = 'waze', 'Waze'
        APPLE = 'apple', 'Apple Maps (iOS)'

    class DispatchMode(models.TextChoices):
        SINGLE = 'SINGLE', 'أوردر واحد فقط لكل كابتن'
        SMART_BATCH = 'SMART_BATCH', 'تجميع ذكي على نفس المسار'
        MANUAL_ONLY = 'MANUAL_ONLY', 'تعيين يدوي فقط من لوحة المشرف'

    class BatchScope(models.TextChoices):
        SAME_STORE = 'SAME_STORE', 'نفس المتجر فقط'
        NEARBY_STORES = 'NEARBY_STORES', 'نفس المتجر + متاجر قريبة على نفس المسار'

    google_maps_server_key = models.CharField(max_length=255, blank=True, help_text="مفتاح Google Maps السري للباك إند (Map Tiles / Routes / Geocoding)")
    google_maps_client_key = models.CharField(max_length=255, blank=True, help_text="مفتاح Google Maps العام لتطبيقات الهاتف والويب")
    map_tiles_provider = models.CharField(
        max_length=20,
        choices=MapTilesProvider.choices,
        default=MapTilesProvider.OSM,
        verbose_name="مزود خرائط العرض (Tiles)",
    )
    routing_provider = models.CharField(
        max_length=20,
        choices=RoutingProvider.choices,
        default=RoutingProvider.OSRM,
        verbose_name="مزود حساب المسارات والطرق (Routing)",
    )
    geocoding_provider = models.CharField(
        max_length=20,
        choices=GeocodingProvider.choices,
        default=GeocodingProvider.NOMINATIM,
        verbose_name="مزود البحث والعناوين (Geocoding)",
    )
    map_auto_fallback_to_osm = models.BooleanField(
        default=True,
        verbose_name="رجوع تلقائي إلى OSM/OSRM عند تعذر Google",
        help_text="عند تفعيله يعود النظام تلقائياً للخدمات المحلية إذا لم يوجد مفتاح Google أو نفدت الكوتة أو حدث خطأ.",
    )
    map_config_version = models.PositiveIntegerField(
        default=1,
        verbose_name="إصدار إعدادات الخرائط (لكسر الكاش لحظياً)",
    )
    # Remote Feature Flags for Customer & Driver apps (InstaShop-style external Google Maps + live map control)
    customer_show_in_app_map = models.BooleanField(
        default=True,
        verbose_name="إظهار الخريطة الحية في تطبيق العميل",
    )
    customer_show_external_google_maps_btn = models.BooleanField(
        default=True,
        verbose_name="إظهار زر «فتح المسار في خرائط Google» في تطبيق العميل",
    )
    driver_show_in_app_map = models.BooleanField(
        default=True,
        verbose_name="إظهار الخريطة الحية في تطبيق الكابتن",
    )
    driver_show_external_nav_btn = models.BooleanField(
        default=True,
        verbose_name="إظهار زر الملاحة الخارجية في تطبيق الكابتن",
    )
    driver_default_nav_app = models.CharField(
        max_length=16,
        choices=NavApp.choices,
        default=NavApp.GOOGLE,
        verbose_name="تطبيق الملاحة الخارجي الافتراضي للكابتن",
    )
    # Nawlny Partner Stores Overlay on Martin Vector Maps
    map_show_stores_customer = models.BooleanField(
        default=True,
        verbose_name="إظهار متاجر ناولني على خريطة العميل",
    )
    map_show_stores_driver = models.BooleanField(
        default=True,
        verbose_name="إظهار متاجر ناولني على خريطة الكابتن",
    )
    map_show_stores_supervisor = models.BooleanField(
        default=True,
        verbose_name="إظهار متاجر ناولني على خريطة المشرف والرادار",
    )
    map_hide_stores_driver_on_trip = models.BooleanField(
        default=True,
        verbose_name="إخفاء متاجر ناولني تلقائياً أثناء رحلة الكابتن النشطة",
    )
    map_stores_color = models.CharField(
        max_length=16,
        default='#D70F64',
        verbose_name="لون تمييز متاجر ناولني على الخريطة",
        help_text="لون بصيغة Hex مثل #D70F64",
    )
    map_stores_style = models.CharField(
        max_length=20,
        choices=[
            ('PIN_AND_LABEL', 'نقطة ملونة + اسم المتجر'),
            ('LABEL_ONLY', 'اسم المتجر فقط بدون نقطة'),
        ],
        default='PIN_AND_LABEL',
        verbose_name="شكل عرض متاجر ناولني على الخريطة",
    )
    default_search_radius_km = models.FloatField(default=10.0, help_text="نطاق البحث الافتراضي بالكيلومتر")
    cod_max_ceiling = models.DecimalField(max_digits=10, decimal_places=2, default=500.00, help_text="الحد الأقصى لمديونية الكاش المسموحة للكابتن")
    supervisor_max_settlement_limit = models.DecimalField(max_digits=10, decimal_places=2, default=500.00, help_text="الحد الأقصى المسموح للسوبر فايزر بتسويته مباشرة دون اعتماد المدير")
    platform_commission_percent = models.DecimalField(max_digits=5, decimal_places=2, default=15.00, help_text="نسبة عمولة المنصة الافتراضية %")
    own_fleet_commission_percent = models.DecimalField(max_digits=5, decimal_places=2, default=10.00, verbose_name="نسبة عمولة متاجر الأسطول الخاص %", help_text="نسبة أقل افتراضياً لأن المتجر يتحمل تكلفة طياريه")
    commission_vat_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0.00, verbose_name="نسبة ضريبة القيمة المضافة على العمولة %", help_text="مثال: 0 أو 14 — يُخصم/يُضاف على صافي عمولة المنصة في الفاتورة")
    platform_legal_name = models.CharField(max_length=150, blank=True, default='ناولني لخدمات التوصيل', verbose_name="الاسم التجاري/القانوني للمنصة في الفواتير")
    platform_tax_number = models.CharField(max_length=80, blank=True, default='', verbose_name="الرقم الضريبي للمنصة")
    platform_bank_name = models.CharField(max_length=120, blank=True, default='', verbose_name="اسم البنك لتحصيل فواتير العمولات")
    platform_bank_account = models.CharField(max_length=120, blank=True, default='', verbose_name="رقم الحساب البنكي / IBAN للمنصة")
    platform_instapay_name = models.CharField(max_length=120, blank=True, default='', verbose_name="اسم صاحب حساب InstaPay")
    platform_instapay_phone = models.CharField(max_length=40, blank=True, default='', verbose_name="رقم هاتف التحويل / InstaPay")
    platform_instapay_address = models.CharField(max_length=120, blank=True, default='', verbose_name="عنوان InstaPay (IPA)", help_text="مثال: nawlny.settlement@instapay")

    # Delivery Dispatch & Smart Route Batching Settings (Editable by Admin & Supervisor)
    dispatch_mode = models.CharField(
        max_length=20,
        choices=DispatchMode.choices,
        default=DispatchMode.SINGLE,
        verbose_name="نظام توزيع الطلبات",
    )
    batch_scope = models.CharField(
        max_length=20,
        choices=BatchScope.choices,
        default=BatchScope.NEARBY_STORES,
        verbose_name="نطاق تجميع الطلبات",
    )
    max_orders_per_driver = models.PositiveSmallIntegerField(
        default=2,
        verbose_name="الحد الأقصى للطلبات النشطة لكل كابتن (1 إلى 5)",
    )
    max_pickup_distance_km = models.FloatField(
        default=0.8,
        verbose_name="أقصى مسافة بين متجرين للدمج (كم)",
    )
    max_detour_km = models.FloatField(
        default=2.5,
        verbose_name="أقصى زيادة في المسافة عند الدمج (كم)",
    )
    max_detour_minutes = models.PositiveSmallIntegerField(
        default=7,
        verbose_name="أقصى زيادة في وقت التوصيل عند الدمج (دقائق)",
    )
    max_prep_gap_minutes = models.PositiveSmallIntegerField(
        default=10,
        verbose_name="أقصى فارق وقت تحضير بين طلبين مدمجين (دقائق)",
    )
    extra_drop_bonus = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        default=Decimal('10.00'),
        verbose_name="حافز الكابتن لكل طلب إضافي في الدفعة (ج.م)",
    )
    allow_supervisor_multi_assign = models.BooleanField(
        default=True,
        verbose_name="السماح للمشرف بالإسناد المتعدد يدوياً حتى في وضع الأوردر الواحد",
    )
    auto_batch_on_surge = models.BooleanField(
        default=False,
        verbose_name="تفعيل التجميع الذكي تلقائياً وقت الذروة فقط",
    )
    dispatch_config_version = models.PositiveIntegerField(
        default=1,
        verbose_name="إصدار إعدادات التوزيع",
    )
    updated_at = models.DateTimeField(auto_now=True)

    CACHE_KEY = "foxshop_platform_settings"

    class Meta:
        verbose_name = "إعدادات المنصة و Google Maps"
        verbose_name_plural = "إعدادات المنصة و Google Maps"

    def save(self, *args, **kwargs):
        self.pk = 1  # Singleton guarantee
        map_changed = False
        if self.pk:
            prev = PlatformSetting.objects.filter(pk=1).values(
                'map_tiles_provider',
                'routing_provider',
                'geocoding_provider',
                'map_auto_fallback_to_osm',
                'google_maps_server_key',
                'google_maps_client_key',
                'customer_show_in_app_map',
                'customer_show_external_google_maps_btn',
                'driver_show_in_app_map',
                'driver_show_external_nav_btn',
                'driver_default_nav_app',
                'map_show_stores_customer',
                'map_show_stores_driver',
                'map_show_stores_supervisor',
                'map_hide_stores_driver_on_trip',
                'map_stores_color',
                'map_stores_style',
            ).first()
            if prev:
                map_changed = any([
                    prev['map_tiles_provider'] != self.map_tiles_provider,
                    prev['routing_provider'] != self.routing_provider,
                    prev['geocoding_provider'] != self.geocoding_provider,
                    prev['map_auto_fallback_to_osm'] != self.map_auto_fallback_to_osm,
                    prev['google_maps_server_key'] != self.google_maps_server_key,
                    prev['google_maps_client_key'] != self.google_maps_client_key,
                    prev['customer_show_in_app_map'] != self.customer_show_in_app_map,
                    prev['customer_show_external_google_maps_btn'] != self.customer_show_external_google_maps_btn,
                    prev['driver_show_in_app_map'] != self.driver_show_in_app_map,
                    prev['driver_show_external_nav_btn'] != self.driver_show_external_nav_btn,
                    prev['driver_default_nav_app'] != self.driver_default_nav_app,
                    prev['map_show_stores_customer'] != self.map_show_stores_customer,
                    prev['map_show_stores_driver'] != self.map_show_stores_driver,
                    prev['map_show_stores_supervisor'] != self.map_show_stores_supervisor,
                    prev['map_hide_stores_driver_on_trip'] != self.map_hide_stores_driver_on_trip,
                    prev['map_stores_color'] != self.map_stores_color,
                    prev['map_stores_style'] != self.map_stores_style,
                ])
                if map_changed and not kwargs.get('_skip_version_bump'):
                    self.map_config_version = int(self.map_config_version or 1) + 1
        kwargs.pop('_skip_version_bump', None)
        super().save(*args, **kwargs)
        cache.set(self.CACHE_KEY, self, timeout=86400)
        if map_changed:
            # Invalidate cached Google Map Tiles session & route caches when provider/keys change
            try:
                cache.delete('gmaps:tiles:session:v1')
            except Exception:
                pass
            try:
                from apps.notifications.services import publish_centrifugo_event
                publish_centrifugo_event('platform:config', 'map_config_updated', self.public_map_config())
            except Exception:
                pass

    def public_map_config(self) -> dict:
        has_server_key = bool((self.google_maps_server_key or '').strip())
        tiles_eff = (
            'GOOGLE'
            if self.map_tiles_provider == 'GOOGLE' and has_server_key
            else ('OSM' if self.map_auto_fallback_to_osm or not has_server_key else self.map_tiles_provider)
        )
        return {
            'event': 'map_config_updated',
            'google_maps_client_key': self.google_maps_client_key or '',
            'has_google_server_key': has_server_key,
            'map_tiles_provider': self.map_tiles_provider or 'OSM',
            'effective_map_tiles_provider': tiles_eff,
            'routing_provider': self.routing_provider or 'OSRM',
            'geocoding_provider': self.geocoding_provider or 'NOMINATIM',
            'map_auto_fallback_to_osm': bool(self.map_auto_fallback_to_osm),
            'map_config_version': int(self.map_config_version or 1),
            'customer_show_in_app_map': bool(self.customer_show_in_app_map),
            'customer_show_external_google_maps_btn': bool(self.customer_show_external_google_maps_btn),
            'driver_show_in_app_map': bool(self.driver_show_in_app_map),
            'driver_show_external_nav_btn': bool(self.driver_show_external_nav_btn),
            'driver_default_nav_app': self.driver_default_nav_app or 'google',
            'map_show_stores_customer': bool(self.map_show_stores_customer),
            'map_show_stores_driver': bool(self.map_show_stores_driver),
            'map_show_stores_supervisor': bool(self.map_show_stores_supervisor),
            'map_hide_stores_driver_on_trip': bool(self.map_hide_stores_driver_on_trip),
            'map_stores_color': self.map_stores_color or '#D70F64',
            'map_stores_style': self.map_stores_style or 'PIN_AND_LABEL',
        }

    @classmethod
    def get_settings(cls):
        cached = cache.get(cls.CACHE_KEY)
        if cached:
            return cached
        settings, _ = cls.objects.get_or_create(pk=1)
        cache.set(cls.CACHE_KEY, settings, timeout=86400)
        return settings

    def __str__(self):
        return "إعدادات المنصة و Google Maps"


if HAS_GIS_MODELS:
    class OsmAddressPoint(models.Model):
        """Egypt OSM & Overture buildings (points + footprints) and POIs for sub-5ms PostGIS reverse geocoding."""
        kind = models.CharField(max_length=24)  # 'building', 'poi', 'overture_building', 'overture_poi'
        housenumber = models.CharField(max_length=40, blank=True, default='')
        name = models.CharField(max_length=255, blank=True, default='')
        street = models.CharField(max_length=255, blank=True, default='')
        district = models.CharField(max_length=128, blank=True, default='')
        city = models.CharField(max_length=128, blank=True, default='')
        geom = gis_models.PointField(srid=4326, spatial_index=True)
        poly_geom = gis_models.GeometryField(srid=4326, null=True, blank=True, spatial_index=True)

        class Meta:
            db_table = 'accounts_osm_address'
            indexes = [
                models.Index(fields=['kind']),
            ]


class VerifiedDeliveryAddress(models.Model):
    """Self-healing archive of coordinates & addresses verified by completed order deliveries."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    street = models.CharField(max_length=255)
    building_number = models.CharField(max_length=50, blank=True, default='')
    district = models.CharField(max_length=128, blank=True, default='')
    city = models.CharField(max_length=128, blank=True, default='')
    landmark = models.CharField(max_length=255, blank=True, default='')
    latitude = models.FloatField(db_index=True)
    longitude = models.FloatField(db_index=True)
    delivery_count = models.PositiveIntegerField(default=1)
    last_delivered_at = models.DateTimeField(auto_now=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'accounts_verified_address'
        indexes = [
            models.Index(fields=['latitude', 'longitude']),
            models.Index(fields=['-delivery_count', '-last_delivered_at']),
        ]

    def __str__(self):
        bldg = f"عمارة {self.building_number}، " if self.building_number else ""
        return f"{bldg}{self.street} ({self.delivery_count}x)"


if HAS_GIS_MODELS:

    class OsmStreetSegment(models.Model):
        """Egypt OSM named streets (including residential lanes & walkways) as LineStrings."""
        name = models.CharField(max_length=255)
        highway_class = models.CharField(max_length=40, blank=True, default='')
        geom = gis_models.LineStringField(srid=4326, spatial_index=True)

        class Meta:
            db_table = 'accounts_osm_street'

    class OsmPlaceArea(models.Model):
        """Egypt OSM neighborhoods, quarters, commercial areas, cities, and governorates."""
        name = models.CharField(max_length=255)
        place_type = models.CharField(max_length=32, db_index=True)
        admin_level = models.SmallIntegerField(null=True, blank=True)
        center = gis_models.PointField(srid=4326, spatial_index=True)
        geom = gis_models.GeometryField(srid=4326, null=True, blank=True, spatial_index=True)

        class Meta:
            db_table = 'accounts_osm_place'
            indexes = [
                models.Index(fields=['place_type']),
            ]

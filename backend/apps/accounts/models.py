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
    """Singleton model for platform-wide settings (Google Maps Key, default radiuses, etc.)"""
    google_maps_server_key = models.CharField(max_length=255, blank=True, help_text="مفتاح Google Maps السري للباك إند (Geocoding / Distance Matrix)")
    google_maps_client_key = models.CharField(max_length=255, blank=True, help_text="مفتاح Google Maps العام لتطبيقات الهاتف والويب")
    default_search_radius_km = models.FloatField(default=10.0, help_text="نطاق البحث الافتراضي بالكيلومتر")
    cod_max_ceiling = models.DecimalField(max_digits=10, decimal_places=2, default=500.00, help_text="الحد الأقصى لمديونية الكاش المسموحة للكابتن")
    supervisor_max_settlement_limit = models.DecimalField(max_digits=10, decimal_places=2, default=500.00, help_text="الحد الأقصى المسموح للسوبر فايزر بتسويته مباشرة دون اعتماد المدير")
    platform_commission_percent = models.DecimalField(max_digits=5, decimal_places=2, default=15.00, help_text="نسبة عمولة المنصة الافتراضية %")
    commission_vat_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0.00, verbose_name="نسبة ضريبة القيمة المضافة على العمولة %", help_text="مثال: 0 أو 14 — يُخصم/يُضاف على صافي عمولة المنصة في الفاتورة")
    platform_legal_name = models.CharField(max_length=150, blank=True, default='هاتلي لخدمات التوصيل', verbose_name="الاسم التجاري/القانوني للمنصة في الفواتير")
    platform_tax_number = models.CharField(max_length=80, blank=True, default='', verbose_name="الرقم الضريبي للمنصة")
    platform_bank_name = models.CharField(max_length=120, blank=True, default='', verbose_name="اسم البنك لتحصيل فواتير العمولات")
    platform_bank_account = models.CharField(max_length=120, blank=True, default='', verbose_name="رقم الحساب البنكي / IBAN للمنصة")
    platform_instapay_name = models.CharField(max_length=120, blank=True, default='', verbose_name="اسم صاحب حساب InstaPay")
    platform_instapay_phone = models.CharField(max_length=40, blank=True, default='', verbose_name="رقم هاتف التحويل / InstaPay")
    platform_instapay_address = models.CharField(max_length=120, blank=True, default='', verbose_name="عنوان InstaPay (IPA)", help_text="مثال: hatly.settlement@instapay")
    updated_at = models.DateTimeField(auto_now=True)

    CACHE_KEY = "foxshop_platform_settings"

    class Meta:
        verbose_name = "إعدادات المنصة و Google Maps"
        verbose_name_plural = "إعدادات المنصة و Google Maps"

    def save(self, *args, **kwargs):
        self.pk = 1  # Singleton guarantee
        super().save(*args, **kwargs)
        cache.set(self.CACHE_KEY, self, timeout=86400)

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

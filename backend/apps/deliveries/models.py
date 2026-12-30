from django.db import models
from django.conf import settings
from apps.orders.models import Order
from decimal import Decimal
import random
import secrets
import datetime
import uuid
import math
from django.utils import timezone


def haversine_distance_km(lat1, lon1, lat2, lon2):
    """Calculates geographical distance between two GPS points in kilometers"""
    R = 6371.0  # Earth radius in km
    dlat = math.radians(float(lat2) - float(lat1))
    dlon = math.radians(float(lon2) - float(lon1))
    a = math.sin(dlat / 2)**2 + math.cos(math.radians(float(lat1))) * math.cos(math.radians(float(lat2))) * math.sin(dlon / 2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return R * c


def resolve_order_driver_earnings(order):
    """
    Returns the independent driver payout stored on the order when present,
    falling back to legacy delivery_fee * 0.80 only for historical orders.
    """
    payout = getattr(order, 'driver_payout_amount', None)
    if payout is not None and Decimal(str(payout)) > Decimal('0.00'):
        return Decimal(str(payout)).quantize(Decimal('0.01'))
    return (Decimal(str(order.delivery_fee or '0.00')) * Decimal('0.80')).quantize(Decimal('0.01'))


def _resolve_order_pricing_zone(order):
    if not order:
        return None
    zone = getattr(order, 'delivery_zone', None)
    if zone is not None:
        return zone
    rest = getattr(order, 'restaurant', None)
    if rest is not None:
        return rest.delivery_zones.filter(is_active=True).first()
    return None


def resolve_zone_assistant_fee(order):
    """Returns zone-configured assistant driver payout, defaulting to 15.00 EGP."""
    zone = _resolve_order_pricing_zone(order)
    if zone is not None and getattr(zone, 'driver_assistant_fee', None) is not None:
        val = Decimal(str(zone.driver_assistant_fee))
        if val > Decimal('0.00'):
            return val.quantize(Decimal('0.01'))
    return Decimal('15.00')


def resolve_return_driver_earnings(order):
    """
    Computes physical return trip payout using zone's return_trip_payout_percent
    and return_trip_min_earnings on top of the order's independent driver payout.
    """
    from decimal import ROUND_HALF_UP
    zone = _resolve_order_pricing_zone(order)
    pct = Decimal(str(zone.return_trip_payout_percent)) if (zone and zone.return_trip_payout_percent is not None) else Decimal('100.00')
    min_earn = Decimal(str(zone.return_trip_min_earnings)) if (zone and zone.return_trip_min_earnings is not None) else Decimal('15.00')

    trip = getattr(order, 'delivery_trip', None)
    base_earn = None
    if trip and getattr(trip, 'driver_earnings', None) and Decimal(str(trip.driver_earnings)) > Decimal('0.00'):
        base_earn = Decimal(str(trip.driver_earnings))
    elif order is not None:
        base_earn = resolve_order_driver_earnings(order)
    else:
        base_earn = min_earn

    computed = (base_earn * (pct / Decimal('100.00'))).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
    return max(min_earn, computed).quantize(Decimal('0.01'))


class FleetAgency(models.Model):
    """3PL Delivery Agency / Fleet Office (مكتب توصيل خارجي) managed via Partner Portal (tager)."""
    class PayoutModel(models.TextChoices):
        FLAT = 'FLAT', 'مبلغ ثابت للأوردر'
        TIERED = 'TIERED', 'شرائح مسافة ثابتة'
        ZONE = 'ZONE', 'معادلة المنطقة'

    class ApprovalStatus(models.TextChoices):
        PENDING = 'PENDING', 'بانتظار الاعتماد'
        APPROVED = 'APPROVED', 'معتمد ومفعّل'
        REJECTED = 'REJECTED', 'مرفوض'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120, verbose_name="اسم مكتب التوصيل")
    contact_person = models.CharField(max_length=120, blank=True, default='', verbose_name="الشخص المسؤول")
    phone = models.CharField(max_length=30, blank=True, default='', verbose_name="رقم التواصل")
    city_area = models.CharField(max_length=120, blank=True, default='', verbose_name="منطقة التغطية / المدينة")
    payout_bank_details = models.CharField(
        max_length=255,
        blank=True,
        default='',
        verbose_name="بيانات التحويل البنكي / InstaPay للمكتب",
    )
    notes = models.TextField(blank=True, default='', verbose_name="ملاحظات إضافية")
    manager_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='managed_agencies',
        verbose_name="حساب مدير المكتب",
    )
    approval_status = models.CharField(
        max_length=20,
        choices=ApprovalStatus.choices,
        default=ApprovalStatus.APPROVED,
        db_index=True,
        verbose_name="حالة اعتماد المكتب",
    )
    rejection_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب الرفض")
    approved_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الاعتماد")
    assigned_restaurants = models.ManyToManyField(
        'restaurants.Restaurant',
        blank=True,
        related_name='assigned_agencies',
        verbose_name="المتاجر المخصصة للمكتب (فارغ = المنصة ككل)",
    )
    payout_model = models.CharField(
        max_length=16,
        choices=PayoutModel.choices,
        default=PayoutModel.FLAT,
        verbose_name="نظام محاسبة المكتب",
    )
    fixed_payout_per_order = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('22.00'),
        verbose_name="المبلغ الثابت للأوردر (FLAT)",
    )
    tiered_rates = models.JSONField(
        default=list,
        blank=True,
        verbose_name="شرائح المسافة الثابتة (TIERED)",
        help_text='مثال: [{"max_km": 4, "payout": 20}, {"max_km": 8, "payout": 28}, {"max_km": 999, "payout": 35}]',
    )
    cod_ceiling = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('15000.00'),
        verbose_name="سقف العهدة النقدية المجمّعة للمكتب",
    )
    hide_payout_from_driver = models.BooleanField(
        default=True,
        verbose_name="إخفاء سعر فاتورة المكتب عن الطيار داخل التطبيق",
    )
    is_active = models.BooleanField(default=True, verbose_name="نشط")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "مكتب توصيل (3PL)"
        verbose_name_plural = "مكاتب التوصيل الخارجية (3PL)"
        ordering = ['name']

    def compute_payout(self, distance_km=0.0, fallback_zone_payout=Decimal('20.00')):
        if self.payout_model == self.PayoutModel.FLAT:
            return Decimal(str(self.fixed_payout_per_order or '0.00')).quantize(Decimal('0.01'))
        if self.payout_model == self.PayoutModel.TIERED:
            tiers = self.tiered_rates or []
            try:
                dist = float(distance_km or 0.0)
                for t in sorted(tiers, key=lambda x: float(x.get('max_km', 9999))):
                    if dist <= float(t.get('max_km', 9999)):
                        return Decimal(str(t.get('payout', self.fixed_payout_per_order))).quantize(Decimal('0.01'))
            except Exception:
                pass
            return Decimal(str(self.fixed_payout_per_order or '0.00')).quantize(Decimal('0.01'))
        return Decimal(str(fallback_zone_payout or '0.00')).quantize(Decimal('0.01'))

    def __str__(self):
        return f"مكتب: {self.name} ({self.get_payout_model_display()})"


class AgencySettlement(models.Model):
    """Single-batch settlement invoice & withdrawal request for a 3PL FleetAgency."""
    class Status(models.TextChoices):
        ISSUED = 'ISSUED', 'صادرة بانتظار السداد'
        PENDING = 'PENDING', 'معلّقة'
        UNDER_REVIEW = 'UNDER_REVIEW', 'قيد المراجعة المالية'
        PAID = 'PAID', 'تمت التسوية والتحويل'
        REJECTED = 'REJECTED', 'مرفوضة'
        CANCELLED = 'CANCELLED', 'ملغاة'

    class Direction(models.TextChoices):
        DUE_FROM_AGENCY = 'DUE_FROM_AGENCY', 'توريد عهدة من المكتب للمنصة'
        PAYABLE_TO_AGENCY = 'PAYABLE_TO_AGENCY', 'سحب مستحقات لصالح المكتب'
        BALANCED = 'BALANCED', 'متعادل (صفر)'

    class PaymentMethod(models.TextChoices):
        INSTAPAY = 'INSTAPAY', 'إنستاباي (InstaPay)'
        BANK_TRANSFER = 'BANK_TRANSFER', 'تحويل بنكي'
        CASH = 'CASH', 'تحصيل / تسليم نقدي (كاش)'
        WALLET = 'WALLET', 'محفظة إلكترونية'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    invoice_number = models.CharField(max_length=40, blank=True, default='', db_index=True, verbose_name="رقم فاتورة التسوية")
    agency = models.ForeignKey(
        FleetAgency,
        on_delete=models.PROTECT,
        related_name='settlements',
        verbose_name="مكتب التوصيل",
    )
    period_label = models.CharField(max_length=120, blank=True, default='', verbose_name="وصف الفترة")
    trips_count = models.PositiveIntegerField(default=0, verbose_name="عدد الطلبات")
    cod_collected = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="إجمالي الكاش المحصّل")
    payout_due = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="إجمالي مستحق المكتب")
    adjustments = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="تسويات / غرامات (+/-)")
    net_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        verbose_name="الصافي (موجب = على المكتب للمنصة، سالب = للمكتب)",
    )
    direction = models.CharField(
        max_length=24,
        choices=Direction.choices,
        default=Direction.BALANCED,
        db_index=True,
        verbose_name="اتجاه التسوية",
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PAID, db_index=True, verbose_name="الحالة")
    payment_method_used = models.CharField(
        max_length=24,
        choices=PaymentMethod.choices,
        blank=True,
        default='',
        verbose_name="طريقة التحويل / السداد",
    )
    payment_reference = models.CharField(max_length=120, blank=True, default='', verbose_name="الرقم المرجعي للتحويل")
    payment_receipt = models.ImageField(
        upload_to='agency_settlements/receipts/',
        null=True,
        blank=True,
        verbose_name="صورة إيصال التحويل",
    )
    agency_payout_account = models.CharField(
        max_length=255,
        blank=True,
        default='',
        verbose_name="حساب استلام المكتب عند الطلب",
    )
    initiated_by_agency = models.BooleanField(default=False, verbose_name="طلب مرفوع من المكتب")
    submitted_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ رفع الإيصال / الطلب")
    rejection_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب الرفض")
    notes = models.TextField(blank=True, default='', verbose_name="ملاحظات")
    settled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='settled_agency_batches',
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='reviewed_agency_settlements',
    )
    settled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "تسوية مكتب توصيل"
        verbose_name_plural = "تسويات مكاتب التوصيل (3PL)"
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        if not self.invoice_number:
            dt_str = timezone.now().strftime('%Y%m%d')
            self.invoice_number = f"AG-INV-{dt_str}-{uuid.uuid4().hex[:5].upper()}"
        net = Decimal(str(self.net_amount or '0.00'))
        if net > Decimal('0.00'):
            self.direction = self.Direction.DUE_FROM_AGENCY
        elif net < Decimal('0.00'):
            self.direction = self.Direction.PAYABLE_TO_AGENCY
        else:
            self.direction = self.Direction.BALANCED
        super().save(*args, **kwargs)

    def __str__(self):
        return f"تسوية {self.agency.name} ({self.trips_count} طلب — صافي {self.net_amount})"


class DriverProfile(models.Model):
    class VehicleTypes(models.TextChoices):
        MOTORCYCLE = 'MOTORCYCLE', 'دراجة نارية / سكوتر'
        CAR = 'CAR', 'سيارة'
        BICYCLE = 'BICYCLE', 'دراجة هوائية'

    class ApprovalStatus(models.TextChoices):
        PENDING = 'PENDING', 'بانتظار الاعتماد'
        APPROVED = 'APPROVED', 'معتمد ومفعل'
        REJECTED = 'REJECTED', 'مرفوض'

    class SuspensionType(models.TextChoices):
        NONE = 'NONE', 'نشط (غير موقوف)'
        TEMPORARY = 'TEMPORARY', 'إيقاف مؤقت لمدة محددة'
        INDEFINITE = 'INDEFINITE', 'إيقاف مفتوح عن العمل'
        PERMANENT = 'PERMANENT', 'تعطيل نهائي (حظر دائم)'

    class IdDocumentType(models.TextChoices):
        NATIONAL_ID = 'NATIONAL_ID', 'بطاقة الرقم القومي'
        PASSPORT = 'PASSPORT', 'جواز سفر'
        BIRTH_CERTIFICATE = 'BIRTH_CERTIFICATE', 'شهادة ميلاد'

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='driver_profile')
    vehicle_type = models.CharField(max_length=20, choices=VehicleTypes.choices, default=VehicleTypes.MOTORCYCLE)
    license_plate = models.CharField(max_length=50, blank=True)
    whatsapp_number = models.CharField(max_length=20, blank=True, default='', verbose_name="رقم الواتساب")
    national_id = models.CharField(max_length=32, blank=True, default='', db_index=True, verbose_name="الرقم القومي / رقم المستند")
    id_document_type = models.CharField(
        max_length=30,
        choices=IdDocumentType.choices,
        default=IdDocumentType.NATIONAL_ID,
        verbose_name="نوع مستند الهوية",
    )
    personal_photo = models.ImageField(upload_to='drivers/kyc/personal/', null=True, blank=True, verbose_name="الصورة الشخصية")
    id_document_front = models.ImageField(upload_to='drivers/kyc/id_docs/', null=True, blank=True, verbose_name="صورة وجه البطاقة / المستند")
    id_document_back = models.ImageField(upload_to='drivers/kyc/id_docs/', null=True, blank=True, verbose_name="صورة ظهر البطاقة")
    vehicle_photo = models.ImageField(upload_to='drivers/kyc/vehicles/', null=True, blank=True, verbose_name="صورة المركبة")
    plate_photo = models.ImageField(upload_to='drivers/kyc/plates/', null=True, blank=True, verbose_name="صورة اللوحة")
    selfie_with_vehicle_photo = models.ImageField(upload_to='drivers/kyc/selfies/', null=True, blank=True, verbose_name="صورة الكابتن مع المركبة واللوحة")
    approval_status = models.CharField(
        max_length=20,
        choices=ApprovalStatus.choices,
        default=ApprovalStatus.PENDING,
        db_index=True,
        verbose_name="حالة اعتماد الطلب",
    )
    rejection_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب الرفض")
    approved_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الاعتماد")
    
    is_online = models.BooleanField(default=False, verbose_name="متصل ومستعد للعمل")
    is_busy = models.BooleanField(default=False, verbose_name="في مهمة توصيل حالية")
    is_settling_custody = models.BooleanField(default=False, verbose_name="في رحلة تصفية عهد")
    shift_locked_until = models.DateTimeField(null=True, blank=True, db_index=True, verbose_name="قفل الوردية حتى")
    shift_lock_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب قفل الوردية")
    shift_locked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='locked_driver_shifts',
        verbose_name="المشرف الذي قفل الوردية",
    )

    # Account suspension / ban fields (Temporary, Indefinite, Permanent)
    suspension_type = models.CharField(
        max_length=20,
        choices=SuspensionType.choices,
        default=SuspensionType.NONE,
        db_index=True,
        verbose_name="نوع الإيقاف / التعطيل",
    )
    suspended_until = models.DateTimeField(null=True, blank=True, db_index=True, verbose_name="موقوف حتى")
    suspension_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب الإيقاف / التعطيل")
    suspended_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الإيقاف")
    suspended_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='suspended_driver_profiles',
        verbose_name="المسؤول الذي أوقف الحساب",
    )

    # Deferred suspension (applied automatically right after the driver finishes active trip/return)
    pending_suspension = models.BooleanField(default=False, db_index=True, verbose_name="إيقاف مؤجل بعد إنهاء الرحلة")
    pending_suspension_type = models.CharField(
        max_length=20,
        choices=SuspensionType.choices,
        default=SuspensionType.NONE,
        verbose_name="نوع الإيقاف المؤجل",
    )
    pending_suspension_until = models.DateTimeField(null=True, blank=True, verbose_name="نهاية الإيقاف المؤجل")
    pending_suspension_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب الإيقاف المؤجل")
    pending_suspension_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='pending_suspended_driver_profiles',
        verbose_name="المسؤول الذي جدوَل الإيقاف",
    )

    @property
    def is_shift_locked(self):
        return bool(self.shift_locked_until and self.shift_locked_until > timezone.now())

    @property
    def is_suspended(self):
        if self.suspension_type == self.SuspensionType.NONE:
            return False
        if self.suspension_type == self.SuspensionType.TEMPORARY:
            return bool(self.suspended_until and self.suspended_until > timezone.now())
        return True
    
    current_latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    current_longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    
    total_delivered_orders = models.PositiveIntegerField(default=0)
    rating = models.FloatField(default=5.0)
    cash_in_hand = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'), help_text="المديونية الكاش المتراكمة")
    zone = models.ForeignKey('DeliveryZone', on_delete=models.SET_NULL, null=True, blank=True, related_name='drivers', verbose_name="المنطقة التشغيلية")
    agency = models.ForeignKey(
        FleetAgency,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='drivers',
        verbose_name="مكتب التوصيل الخارجي (3PL)",
    )
    own_fleet_restaurant = models.ForeignKey(
        'restaurants.Restaurant',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='store_captains',
        verbose_name="كابتن خاص بمتجر (Store Captain)",
    )
    deletion_requested_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ طلب حذف الحساب")
    deletion_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب طلب حذف الحساب")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=['is_online', 'is_busy'], name='drv_prof_online_busy_idx'),
            models.Index(fields=['zone', 'is_online', 'is_busy'], name='drv_prof_zone_avail_idx'),
            models.Index(fields=['cash_in_hand'], name='drv_prof_cash_idx'),
            models.Index(fields=['is_settling_custody'], name='drv_prof_settling_idx'),
        ]

    def save(self, *args, **kwargs):
        from core.image_utils import compress_model_images
        compress_model_images(
            self,
            [
                ('personal_photo', (1000, 1000), 80),
                ('id_document_front', (1400, 1400), 82),
                ('id_document_back', (1400, 1400), 82),
                ('vehicle_photo', (1400, 1400), 80),
                ('plate_photo', (1200, 1200), 82),
                ('selfie_with_vehicle_photo', (1400, 1400), 80),
            ],
        )
        super().save(*args, **kwargs)

    def __str__(self):
        return f"كابتن: {self.user.username} ({self.get_vehicle_type_display()})"


class PendingDriver(DriverProfile):
    class Meta:
        proxy = True
        verbose_name = "طلب انضمام كابتن جديد"
        verbose_name_plural = "طلبات انضمام الكباتن الجدد"


class DeliveryBatch(models.Model):
    class Status(models.TextChoices):
        ACTIVE = 'ACTIVE', 'دفعة نشطة'
        COMPLETED = 'COMPLETED', 'مكتملة'
        CANCELLED = 'CANCELLED', 'ملغاة'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    driver = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='delivery_batches',
        verbose_name="الكابتن",
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE, verbose_name="حالة الدفعة")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_delivery_batches',
        verbose_name="أُنشئت بواسطة",
    )
    is_manual = models.BooleanField(default=False, verbose_name="تجميع يدوي من المشرف")
    total_detour_km = models.FloatField(default=0.0, verbose_name="المسافة الإضافية الكلية (كم)")
    created_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "دفعة توصيل مجمعة"
        verbose_name_plural = "دفعات التوصيل المجمعة"
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['driver', 'status'], name='batch_driver_status_idx'),
        ]

    def __str__(self):
        return f"دفعة #{str(self.id)[:8]} ({self.get_status_display()})"


class DeliveryTrip(models.Model):
    class Status(models.TextChoices):
        DISPATCHING = 'DISPATCHING', 'جاري البحث عن كابتن آلياً'
        OFFERED = 'OFFERED', 'تم إرسال العرض للكابتن'
        ACCEPTED = 'ACCEPTED', 'الكابتن قبل الطلب ومتجه للمتجر'
        ARRIVED_AT_STORE = 'ARRIVED_AT_STORE', 'وصل إلى المتجر'
        PICKED_UP = 'PICKED_UP', 'استلم الطلب وفي الطريق للعميل'
        ARRIVED_AT_CUSTOMER = 'ARRIVED_AT_CUSTOMER', 'وصل إلى موقع العميل'
        COMPLETED = 'COMPLETED', 'تم التسليم بنجاح'
        MANUAL_DISPATCH_REQUIRED = 'MANUAL_DISPATCH_REQUIRED', 'مطلوب تعيين يدوي (فشل آلي)'
        CANCELLED = 'CANCELLED', 'تم إلغاء مهمة التوصيل'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name='delivery_trip')
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='delivery_trips')
    
    status = models.CharField(max_length=30, choices=Status.choices, default=Status.DISPATCHING)
    delivery_otp = models.CharField(max_length=6, editable=False, help_text="كود التحقق لإثبات التسليم")
    
    distance_km = models.FloatField(default=0.0)
    driver_earnings = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    agency = models.ForeignKey(
        FleetAgency,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='trips',
        verbose_name="مكتب التوصيل (لقطة عند التسليم)",
    )
    is_agency_settled = models.BooleanField(default=False, db_index=True, verbose_name="تمت تسويتها مع المكتب")
    agency_settlement = models.ForeignKey(
        AgencySettlement,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='trips',
        verbose_name="دفعة تسوية المكتب",
    )

    # Smart Route Batching fields
    batch = models.ForeignKey(
        DeliveryBatch,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='trips',
        verbose_name="دفعة التوصيل",
    )
    pickup_sequence = models.PositiveSmallIntegerField(default=1, verbose_name="ترتيب الاستلام")
    delivery_sequence = models.PositiveSmallIntegerField(default=1, verbose_name="ترتيب التسليم")
    is_addon_offer = models.BooleanField(default=False, verbose_name="طلب مضاف على نفس المسار")
    extra_drop_bonus = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'), verbose_name="حافز الطلب الإضافي")
    
    dispatch_attempts = models.PositiveIntegerField(default=0, verbose_name="عدد محاولات التعيين")
    last_offered_to = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='offered_trips', verbose_name="آخر كابتن عُرض عليه الطلب")
    needs_manual_assistant_dispatch = models.BooleanField(default=False, verbose_name="مطلوب تعيين مساعد يدوياً")

    offered_at = models.DateTimeField(auto_now_add=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    picked_up_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    # F17: Proof of Pickup & Proof of Delivery photos
    pickup_photo = models.ImageField(upload_to='deliveries/pickup_photos/', null=True, blank=True, verbose_name="صورة استلام الطلب من المطعم")
    pod_photo = models.ImageField(upload_to='deliveries/pod_photos/', null=True, blank=True, verbose_name="صورة إثبات التسليم")

    class Meta:
        indexes = [
            models.Index(fields=['driver', 'status'], name='trip_driver_status_idx'),
            models.Index(fields=['driver', 'status', '-completed_at'], name='trip_drv_stat_comp_idx'),
            models.Index(fields=['driver', '-offered_at'], name='trip_driver_offered_idx'),
            models.Index(fields=['status'], name='trip_status_idx'),
        ]

    def save(self, *args, **kwargs):
        from core.image_utils import compress_model_images
        if not self.delivery_otp:
            self.delivery_otp = str(random.randint(1000, 9999))
        compress_model_images(self, [('pickup_photo', (1000, 1000), 75), ('pod_photo', (1000, 1000), 75)])
        super().save(*args, **kwargs)

    def verify_otp_and_complete(self, entered_otp):
        if str(entered_otp).strip() == str(self.delivery_otp).strip():
            from django.db import transaction
            from django.utils import timezone
            with transaction.atomic():
                self.status = self.Status.COMPLETED
                self.completed_at = timezone.now()
                self.save(update_fields=['status', 'completed_at'])
                
                # Update order status
                self.order.transition_to(Order.Status.DELIVERED, note=f"تم التسليم بنجاح بواسطة الكابتن {self.driver.username}")
                
                # Determine fleet ownership: Store Captain vs 3PL Agency Driver vs Platform Independent Driver
                driver_profile = getattr(self.driver, 'driver_profile', None)
                is_store_captain = bool(driver_profile and driver_profile.own_fleet_restaurant_id)
                assigned_agency = driver_profile.agency if (driver_profile and driver_profile.agency_id and not is_store_captain) else None

                if assigned_agency:
                    self.agency = assigned_agency
                    self.driver_earnings = assigned_agency.compute_payout(self.distance_km, self.driver_earnings)
                    self.save(update_fields=['agency', 'driver_earnings'])
                elif is_store_captain:
                    self.driver_earnings = Decimal('0.00')
                    self.save(update_fields=['driver_earnings'])

                # Update driver profile (batch-aware busy flag sync)
                if driver_profile:
                    from apps.deliveries.batching import count_driver_active_trips, get_effective_dispatch_settings, update_batch_status_if_complete
                    eff = get_effective_dispatch_settings()
                    remaining = count_driver_active_trips(self.driver, exclude_trip_id=self.id)
                    max_allowed = int(eff.get('effective_max_orders', 1))
                    driver_profile.is_busy = remaining >= max_allowed if remaining > 0 else False
                    driver_profile.total_delivered_orders += 1
                    # Store Captains collect for their store; 3PL Agencies settle COD in bulk on FleetAgency
                    if self.order.payment_method == Order.PaymentMethod.COD and not is_store_captain and not assigned_agency:
                        driver_profile.cash_in_hand += self.order.total_amount
                    driver_profile.save()
                    if self.batch_id:
                        update_batch_status_if_complete(self.batch_id)

                # Credit individual wallet ONLY for independent platform drivers
                # (3PL agencies settle in bulk via AgencySettlement; Store Captains settle inside their store)
                if (
                    self.driver
                    and not is_store_captain
                    and not assigned_agency
                    and Decimal(str(self.driver_earnings or '0.00')) > Decimal('0.00')
                ):
                    from apps.payments.models import Wallet, Transaction
                    ref_id = f"EARN-{str(self.id)[:8].upper()}"
                    if not Transaction.objects.filter(reference_id=ref_id).exists():
                        wallet, _ = Wallet.objects.select_for_update().get_or_create(
                            user=self.driver,
                            defaults={'currency': getattr(self.order, 'currency', 'EGP') or 'EGP', 'balance': Decimal('0.00')},
                        )
                        earn_amt = Decimal(str(self.driver_earnings))
                        wallet.balance = Decimal(str(wallet.balance)) + earn_amt
                        wallet.save(update_fields=['balance', 'updated_at'])
                        Transaction.objects.create(
                            wallet=wallet,
                            amount=earn_amt,
                            transaction_type=Transaction.Types.TOPUP,
                            reference_id=ref_id,
                            description=f"أرباح توصيل الطلب #{self.order.order_number}",
                        )
                # Complete any remaining active assistants so none stay stuck busy
                for assistant in self.assistants.exclude(
                    status__in=[DeliveryTripAssistant.Status.DELIVERED, DeliveryTripAssistant.Status.CANCELLED]
                ).select_related('driver__driver_profile'):
                    assistant.mark_delivered()
            # Invalidate driver's active trips GPS cache so the next batch stop receives live coordinates immediately
            try:
                from apps.deliveries.services import get_redis_client
                rc = get_redis_client()
                if rc and self.driver_id:
                    rc.delete(f"driver:{self.driver_id}:active_trips_meta")
            except Exception:
                pass
            return True
        return False

    def __str__(self):
        return f"رحلة طلب {self.order.order_number} ({self.get_status_display()})"


class DeliveryOffer(models.Model):
    class OfferRole(models.TextChoices):
        PRIMARY = 'PRIMARY', 'قائد الرحلة'
        ASSISTANT = 'ASSISTANT', 'مساعد رحلة'

    class Status(models.TextChoices):
        PENDING = 'PENDING', 'بانتظار استجابة الكابتن'
        ACCEPTED = 'ACCEPTED', 'تم القبول من الكابتن'
        REJECTED = 'REJECTED', 'تم الرفض يدوياً'
        TIMED_OUT = 'TIMED_OUT', 'انتهت مهلة الرد'
        EXPIRED = 'EXPIRED', 'سبقه كابتن آخر'
        REVOKED = 'REVOKED', 'ملغي / مسحوب'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='delivery_offers', verbose_name="الطلب")
    trip = models.ForeignKey(DeliveryTrip, on_delete=models.CASCADE, null=True, blank=True, related_name='assistant_offers', verbose_name="الرحلة (لعروض المساعدة)")
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='received_offers', verbose_name="الكابتن")
    offer_role = models.CharField(max_length=20, choices=OfferRole.choices, default=OfferRole.PRIMARY, verbose_name="دور العرض")
    
    batch_number = models.PositiveIntegerField(default=1, verbose_name="رقم الدفعة")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, verbose_name="حالة العرض")
    
    driver_earnings = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'), verbose_name="أرباح الكابتن المقدرة")
    estimated_distance_km = models.FloatField(default=0.0, verbose_name="المسافة للمتجر (كم)")
    is_manual = models.BooleanField(default=False, verbose_name="مرسل يدوياً من الإدارة")

    # Smart Route Batching / Add-on Offer metadata
    is_addon_offer = models.BooleanField(default=False, verbose_name="عرض إضافة طلب على نفس المسار")
    batch = models.ForeignKey(DeliveryBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name='offers', verbose_name="الدفعة المرتبطة")
    detour_km = models.FloatField(default=0.0, verbose_name="المسافة الإضافية عن المسار (كم)")
    detour_minutes = models.FloatField(default=0.0, verbose_name="الوقت الإضافي عن المسار (دقائق)")
    extra_drop_bonus = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'), verbose_name="حافز الطلب الإضافي")
    batch_order_ids = models.JSONField(default=list, blank=True, verbose_name="معرّفات الطلبات ضمن العرض المجمع")
    
    offered_at = models.DateTimeField(auto_now_add=True, verbose_name="وقت إرسال العرض")
    expires_at = models.DateTimeField(verbose_name="وقت انتهاء الصلاحية")
    responded_at = models.DateTimeField(null=True, blank=True, verbose_name="وقت الاستجابة")
    response_time_seconds = models.FloatField(null=True, blank=True, verbose_name="سرعة الاستجابة (ثواني)")

    class Meta:
        verbose_name = "عرض توصيل لكابتن"
        verbose_name_plural = "عروض التوصيل للكباتن"
        ordering = ['-offered_at']
        indexes = [
            models.Index(fields=['driver', 'status', 'expires_at'], name='offer_drv_stat_exp_idx'),
            models.Index(fields=['order', 'status'], name='offer_order_status_idx'),
        ]

    def __str__(self):
        return f"عرض طلب #{self.order.order_number} -> {self.driver.username} ({self.get_status_display()})"


class DriverCashSettlement(models.Model):
    class Status(models.TextChoices):
        APPROVED = 'APPROVED', 'معتمد ومورد'
        PENDING_APPROVAL = 'PENDING_APPROVAL', 'بانتظار موافقة مدير العمليات'
        REJECTED = 'REJECTED', 'مرفوض'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='cash_settlements', verbose_name="الكابتن")
    supervisor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='supervised_settlements', verbose_name="المشرف المستلم")
    amount = models.DecimalField(max_digits=10, decimal_places=2, verbose_name="المبلغ المورد")
    balance_before = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'), verbose_name="الرصيد قبل التوريد")
    balance_after = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'), verbose_name="الرصيد بعد التوريد")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.APPROVED, verbose_name="حالة السند")
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='approved_cash_settlements', verbose_name="المدير المعتمد")
    approved_at = models.DateTimeField(null=True, blank=True, verbose_name="وقت الاعتماد")
    rejection_reason = models.CharField(max_length=255, blank=True, verbose_name="سبب الرفض")
    reference_number = models.CharField(max_length=120, blank=True, default='', verbose_name="رقم المرجع")
    receipt_screenshot = models.ImageField(upload_to='settlement_receipts/', null=True, blank=True, verbose_name="صورة إيصال التوريد")
    notes = models.CharField(max_length=255, blank=True, verbose_name="ملاحظات / رقم السند")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاريخ التوريد")

    class Meta:
        verbose_name = "سند توريد كاش"
        verbose_name_plural = "سندات توريد الكاش للكباتن"
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['status', '-created_at'], name='cash_settle_stat_crt_idx'),
            models.Index(fields=['driver', 'status', '-created_at'], name='cash_settle_drv_stat_idx'),
            models.Index(fields=['supervisor', 'status', 'created_at'], name='cash_settle_sup_stat_idx'),
        ]

    def __str__(self):
        return f"توريد {self.amount} ج.م من {self.driver.username} [{self.get_status_display()}] ({self.created_at.strftime('%Y-%m-%d %H:%M')})"


class DriverPayoutRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = 'PENDING', 'بانتظار المراجعة والتحويل'
        APPROVED = 'APPROVED', 'تمت الموافقة والتحويل'
        REJECTED = 'REJECTED', 'مرفوض (تم رد المبلغ)'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='payout_requests', verbose_name="الكابتن")
    amount = models.DecimalField(max_digits=10, decimal_places=2, verbose_name="مبلغ السحب")
    balance_before = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'), verbose_name="رصيد المحفظة قبل السحب")
    balance_after = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'), verbose_name="رصيد المحفظة بعد السحب")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, verbose_name="حالة الطلب")
    reference_number = models.CharField(max_length=120, blank=True, default='', verbose_name="رقم المرجع")
    notes = models.CharField(max_length=255, blank=True, default='', verbose_name="تفاصيل الحساب / الملاحظات")
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='reviewed_payout_requests', verbose_name="المشرف المراجع")
    reviewed_at = models.DateTimeField(null=True, blank=True, verbose_name="وقت المراجعة")
    rejection_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب الرفض")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاريخ الطلب")

    class Meta:
        verbose_name = "طلب سحب أرباح"
        verbose_name_plural = "طلبات سحب أرباح الكباتن"
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['status', '-created_at'], name='payout_req_stat_crt_idx'),
            models.Index(fields=['driver', 'status'], name='payout_req_drv_stat_idx'),
        ]

    def __str__(self):
        return f"سحب {self.amount} ج.م - {self.driver.username} [{self.get_status_display()}]"


class DeliveryZone(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100, verbose_name="اسم المنطقة / الزون")
    code = models.CharField(max_length=20, unique=True, verbose_name="كود المنطقة")
    city = models.CharField(max_length=100, default="القاهرة", verbose_name="المدينة")
    description = models.TextField(blank=True, verbose_name="وصف المنطقة")
    center_latitude = models.DecimalField(max_digits=9, decimal_places=6, verbose_name="خط العرض لمركز المنطقة")
    center_longitude = models.DecimalField(max_digits=9, decimal_places=6, verbose_name="خط الطول لمركز المنطقة")
    radius_km = models.FloatField(default=5.0, verbose_name="نطاق التغطية (كم)")
    polygon_coordinates = models.JSONField(default=list, blank=True, verbose_name="إحداثيات المضلع (اختياري)")
    is_active = models.BooleanField(default=True, verbose_name="نشط")
    supervisors = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name='assigned_zones', blank=True, verbose_name="المشرفون المسؤولون")
    # F18: Relational reconciliation with restaurants.DeliveryZone
    restaurant_zone = models.ForeignKey(
        'restaurants.DeliveryZone',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='operational_zones',
        verbose_name="نطاق التوصيل التجاري المرتبط"
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاريخ الإنشاء")

    class Meta:
        verbose_name = "منطقة تشغيل / زون"
        verbose_name_plural = "مناطق التشغيل والزونات"
        ordering = ['city', 'name']

    def __str__(self):
        return f"{self.name} ({self.code}) - {self.city}"

    def contains_point(self, lat, lng) -> bool:
        """
        Check if a GPS coordinate (lat, lng) is within this delivery zone's radius.
        Uses Haversine distance formula against zone center.
        """
        if lat is None or lng is None:
            return False
        try:
            dist = haversine_distance_km(self.center_latitude, self.center_longitude, lat, lng)
            return dist <= float(self.radius_km)
        except (ValueError, TypeError):
            return False

    def distance_to_center(self, lat, lng) -> float:
        """
        Calculates Haversine distance in km from a given GPS point to zone center.
        """
        return haversine_distance_km(self.center_latitude, self.center_longitude, lat, lng)


class SupervisorActionLog(models.Model):
    class ActionType(models.TextChoices):
        MANUAL_DISPATCH = 'MANUAL_DISPATCH', 'إسناد طلب يدوي'
        DRIVER_APPROVED = 'DRIVER_APPROVED', 'قبول وتفعيل كابتن'
        DRIVER_REJECTED = 'DRIVER_REJECTED', 'رفض طلب انضمام كابتن'
        DRIVER_SUSPENDED = 'DRIVER_SUSPENDED', 'إيقاف كابتن عن العمل'
        DRIVER_UNSUSPENDED = 'DRIVER_UNSUSPENDED', 'رفع الإيقاف وإعادة تفعيل كابتن'
        DRIVER_BANNED = 'DRIVER_BANNED', 'تعطيل نهائي (حظر دائم) لكابتن'
        DRIVER_DEACTIVATED = 'DRIVER_DEACTIVATED', 'إلغاء تفعيل كابتن'
        DRIVER_DELETION_SCHEDULED = 'DRIVER_DELETION_SCHEDULED', 'اعتماد وجدولة حذف كابتن بعد 30 يوماً'
        DRIVER_DELETION_CANCELLED = 'DRIVER_DELETION_CANCELLED', 'إلغاء جدولة حذف كابتن'
        DRIVER_DELETED = 'DRIVER_DELETED', 'حذف وإخفاء بيانات كابتن نهائياً'
        DRIVER_STATUS_CHANGE = 'DRIVER_STATUS_CHANGE', 'تغيير حالة كابتن (أونلاين/مشغول)'
        DRIVER_PROFILE_UPDATED = 'DRIVER_PROFILE_UPDATED', 'تعديل المنطقة/المركبة للكابتن'
        CASH_SETTLED = 'CASH_SETTLED', 'تسوية وتوريد كاش مباشر'
        CASH_APPROVAL_REQUESTED = 'CASH_APPROVAL_REQUESTED', 'طلب اعتماد تسوية كاش كبيرة'
        CASH_APPROVED = 'CASH_APPROVED', 'اعتماد تسوية كاش من المدير'
        CASH_REJECTED = 'CASH_REJECTED', 'رفض تسوية كاش من المدير'
        SUPERVISOR_CREATED = 'SUPERVISOR_CREATED', 'إنشاء حساب مشرف جديد'
        SUPERVISOR_STATUS_TOGGLE = 'SUPERVISOR_STATUS_TOGGLE', 'تعديل حالة حساب مشرف'
        ZONE_CREATED = 'ZONE_CREATED', 'إنشاء منطقة تشغيل جديدة'
        ZONE_ASSIGNED = 'ZONE_ASSIGNED', 'تعيين مشرفين لمنطقة تشغيل'
        ZONE_PRICING_UPDATED = 'ZONE_PRICING_UPDATED', 'تعديل تسعير التوصيل وأجور الكباتن للمنطقة'
        ZONE_DELETED = 'ZONE_DELETED', 'حذف منطقة توصيل'
        COD_CEILING_UPDATED = 'COD_CEILING_UPDATED', 'تعديل سقف مديونية الكاش'
        STORE_BUSY_TOGGLED = 'STORE_BUSY_TOGGLED', 'تعديل وضع انشغال متجر'
        STORE_STATUS_TOGGLED = 'STORE_STATUS_TOGGLED', 'تفعيل/تعطيل حساب متجر'
        STORE_APPROVED = 'STORE_APPROVED', 'اعتماد وتفعيل متجر'
        STORE_REJECTED = 'STORE_REJECTED', 'رفض طلب انضمام متجر'
        STORE_SETTINGS_UPDATED = 'STORE_SETTINGS_UPDATED', 'تعديل الإعدادات التجارية لمتجر'
        FINANCE_SETTINGS_UPDATED = 'FINANCE_SETTINGS_UPDATED', 'تعديل بيانات التحصيل و InstaPay'
        MAP_SETTINGS_UPDATED = 'MAP_SETTINGS_UPDATED', 'تعديل إعدادات ومزودي الخرائط والتوجيه'
        DISPATCH_SETTINGS_UPDATED = 'DISPATCH_SETTINGS_UPDATED', 'تعديل إعدادات ونظام التوزيع والتجميع'
        COUPON_CREATED = 'COUPON_CREATED', 'إنشاء كوبون خصم'
        COUPON_UPDATED = 'COUPON_UPDATED', 'تعديل كوبون خصم'
        COUPON_TOGGLED = 'COUPON_TOGGLED', 'تفعيل/تعطيل كوبون خصم'
        OFFER_DISABLED = 'OFFER_DISABLED', 'إيقاف عرض متجر أو صنف'
        BANNER_CREATED = 'BANNER_CREATED', 'إنشاء بنر إعلاني'
        BANNER_UPDATED = 'BANNER_UPDATED', 'تعديل بنر إعلاني'
        BANNER_TOGGLED = 'BANNER_TOGGLED', 'تفعيل/تعطيل بنر إعلاني'
        PUSH_NOTIFICATION_SENT = 'PUSH_NOTIFICATION_SENT', 'إرسال إشعار جماعي أو موجه'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='supervisor_action_logs', verbose_name="القائم بالإجراء")
    actor_role = models.CharField(max_length=30, blank=True, verbose_name="رتبة القائم بالإجراء")
    action_type = models.CharField(max_length=50, choices=ActionType.choices, verbose_name="نوع الإجراء")
    target_type = models.CharField(max_length=50, blank=True, verbose_name="نوع العنصر المستهدف")
    target_id = models.CharField(max_length=100, blank=True, verbose_name="معرّف الهدف")
    target_name = models.CharField(max_length=255, blank=True, verbose_name="اسم/وصف الهدف")
    details = models.JSONField(default=dict, blank=True, verbose_name="تفاصيل إضافية")
    ip_address = models.GenericIPAddressField(null=True, blank=True, verbose_name="عنوان IP")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="وقت الإجراء")

    class Meta:
        verbose_name = "سجل رقابة العمليات"
        verbose_name_plural = "سجلات رقابة وتدقيق المشرفين"
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['-created_at'], name='sup_log_created_idx'),
            models.Index(fields=['action_type', '-created_at'], name='sup_log_type_crt_idx'),
            models.Index(fields=['actor', 'action_type', 'created_at'], name='sup_log_actor_type_idx'),
        ]

    def __str__(self):
        actor_name = self.actor.username if self.actor else "مجهول"
        return f"[{self.get_action_type_display()}] بواسطة {actor_name} على {self.target_name or self.target_type} ({self.created_at.strftime('%Y-%m-%d %H:%M')})"


class ShiftSettlement(models.Model):
    class Status(models.TextChoices):
        PENDING = 'PENDING', 'بانتظار تسليم الكاش والتحقق'
        COMPLETED = 'COMPLETED', 'تم تسليم الكاش بنجاح'
        CANCELLED = 'CANCELLED', 'ملغي'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    restaurant = models.ForeignKey('restaurants.Restaurant', on_delete=models.CASCADE, related_name='shift_settlements', verbose_name="المتجر / المطعم")
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='merchant_shift_settlements', verbose_name="الكابتن")
    orders = models.ManyToManyField(Order, related_name='shift_settlements', blank=True, verbose_name="الطلبات المسلمة")
    orders_count = models.PositiveIntegerField(default=0, verbose_name="عدد الطلبات")
    total_goods_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'), verbose_name="إجمالي قيمة البضائع (100%)")
    platform_commission_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'), verbose_name="عمولة المنصة المخصومة من التاجر")
    otp_code = models.CharField(max_length=6, verbose_name="رمز التحقق (OTP) للتسليم")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, verbose_name="حالة التسوية")
    settled_at = models.DateTimeField(null=True, blank=True, verbose_name="وقت إتمام التسوية")
    notes = models.CharField(max_length=255, blank=True, verbose_name="ملاحظات")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاريخ الإنشاء")

    class Meta:
        verbose_name = "تسوية شفت كاش للمتجر"
        verbose_name_plural = "تسويات شفتات الكاش للمتاجر "
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['driver', 'status', '-settled_at'], name='settle_drv_stat_set_idx'),
            models.Index(fields=['restaurant', 'driver', 'status'], name='settle_rest_drv_st_idx'),
        ]

    @property
    def is_expired(self):
        """Returns True if the OTP has exceeded the 2-hour validity window."""
        return timezone.now() > self.created_at + datetime.timedelta(hours=2)

    def save(self, *args, **kwargs):
        if not self.otp_code:
            self.otp_code = f"{secrets.randbelow(900000) + 100000}"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"تسوية #{str(self.id)[:8]} - كابتن {self.driver.username} مع متجر {self.restaurant.name} ({self.total_goods_amount} ج.م)"


class DeliveryTripAssistant(models.Model):
    class Status(models.TextChoices):
        ACCEPTED = 'ACCEPTED', 'قبل المساعدة ومتجه للمتجر'
        ARRIVED_AT_STORE = 'ARRIVED_AT_STORE', 'وصل إلى المتجر'
        PICKED_UP = 'PICKED_UP', 'استلم جزئه وفي الطريق للعميل'
        DELIVERED = 'DELIVERED', 'تم تسليم جزئه للعميل'
        CANCELLED = 'CANCELLED', 'ملغي'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    trip = models.ForeignKey(DeliveryTrip, on_delete=models.CASCADE, related_name='assistants', verbose_name="الرحلة")
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='assistant_assignments', verbose_name="الكابتن المساعد")
    status = models.CharField(max_length=30, choices=Status.choices, default=Status.ACCEPTED, verbose_name="حالة المساعد")
    assistant_fee = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('15.00'), verbose_name="أجر المساعد")
    accepted_at = models.DateTimeField(auto_now_add=True)
    picked_up_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ('trip', 'driver')
        ordering = ['accepted_at']
        verbose_name = "مساعد رحلة"
        verbose_name_plural = "مساعدو الرحلات"
        indexes = [
            models.Index(fields=['driver', 'status'], name='trip_asst_drv_stat_idx'),
        ]

    def mark_delivered(self):
        if self.status == self.Status.DELIVERED:
            return
        self.status = self.Status.DELIVERED
        self.delivered_at = timezone.now()
        self.save(update_fields=['status', 'delivered_at'])

        if self.driver and hasattr(self.driver, 'driver_profile'):
            profile = self.driver.driver_profile
            profile.is_busy = False
            profile.total_delivered_orders += 1
            profile.save(update_fields=['is_busy', 'total_delivered_orders'])

        if self.driver and Decimal(str(self.assistant_fee or '0.00')) > Decimal('0.00'):
            from apps.payments.models import Wallet, Transaction
            ref_id = f"ASST-{str(self.id)[:8].upper()}"
            if not Transaction.objects.filter(reference_id=ref_id).exists():
                wallet, _ = Wallet.objects.select_for_update().get_or_create(
                    user=self.driver,
                    defaults={'currency': getattr(self.trip.order, 'currency', 'EGP') or 'EGP', 'balance': Decimal('0.00')},
                )
                fee_amt = Decimal(str(self.assistant_fee))
                wallet.balance = Decimal(str(wallet.balance)) + fee_amt
                wallet.save(update_fields=['balance', 'updated_at'])
                Transaction.objects.create(
                    wallet=wallet,
                    amount=fee_amt,
                    transaction_type=Transaction.Types.TOPUP,
                    reference_id=ref_id,
                    description=f"أجر مساعدة في توصيل الطلب #{self.trip.order.order_number}",
                )

    def __str__(self):
        return f"مساعد {self.driver.username} على {self.trip.order.order_number} ({self.get_status_display()})"


class AssistanceRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = 'PENDING', 'بانتظار موافقة المشرف'
        APPROVED = 'APPROVED', 'تمت الموافقة وإرسال العروض'
        REJECTED = 'REJECTED', 'مرفوض'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    trip = models.ForeignKey(DeliveryTrip, on_delete=models.CASCADE, null=True, blank=True, related_name='assistance_requests', verbose_name="رحلة التوصيل")
    order_return = models.ForeignKey('orders.OrderReturn', on_delete=models.CASCADE, null=True, blank=True, related_name='assistance_requests', verbose_name="رحلة الإرجاع")
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='assistance_requests', verbose_name="الكابتن الطالب")
    ticket = models.OneToOneField('support.SupportTicket', on_delete=models.SET_NULL, null=True, blank=True, related_name='assistance_request', verbose_name="تذكرة الدعم")
    requested_count = models.PositiveSmallIntegerField(default=1, verbose_name="العدد المطلوب")
    approved_count = models.PositiveSmallIntegerField(null=True, blank=True, verbose_name="العدد المعتمد")
    reason = models.TextField(verbose_name="سبب طلب المساعدة")
    photo = models.ImageField(upload_to='deliveries/assistance_photos/', null=True, blank=True, verbose_name="صورة إثبات حجم الطلب")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, verbose_name="الحالة")
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='reviewed_assistance_requests', verbose_name="تمت المراجعة بواسطة")
    review_note = models.CharField(max_length=255, blank=True, verbose_name="ملاحظة المشرف")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = "طلب مساعدة كابتن"
        verbose_name_plural = "طلبات مساعدة الكباتن"

    def save(self, *args, **kwargs):
        from core.image_utils import compress_model_images
        compress_model_images(self, [('photo', (1000, 1000), 75)])
        super().save(*args, **kwargs)

    def __str__(self):
        return f"طلب مساعدة {self.driver.username} ({self.get_status_display()})"


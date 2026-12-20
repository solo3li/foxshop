from decimal import Decimal
from django.db import models
from django.conf import settings
import uuid

class Currency(models.Model):
    code = models.CharField(max_length=10, primary_key=True, verbose_name="رمز العملة (ISO)", help_text="مثال: SAR, EGP, AED, KWD, USD")
    name = models.CharField(max_length=50, verbose_name="اسم العملة", help_text="مثال: ريال سعودي، جنيه مصري")
    symbol = models.CharField(max_length=10, verbose_name="علامة العملة", help_text="مثال: ر.س، ج.م، د.إ، $")
    is_active = models.BooleanField(default=True, verbose_name="مفعلة للاستخدام في المنصة")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاريخ الإضافة")

    class Meta:
        verbose_name = "عملة"
        verbose_name_plural = "العملات المعتمدة"
        ordering = ['code']

    def __str__(self):
        return f"{self.name} ({self.code}) - {self.symbol}"


class Wallet(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='wallet')
    balance = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, verbose_name="الرصيد المتاح")
    currency = models.CharField(max_length=10, default='EGP')
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"محفظة {self.user.username} ({self.balance} {self.currency})"


class Transaction(models.Model):
    class Types(models.TextChoices):
        TOPUP = 'TOPUP', 'شحن رصيد'
        ORDER_PAYMENT = 'ORDER_PAYMENT', 'دفع قيمة طلب'
        REFUND = 'REFUND', 'استرداد نقدي فوري'
        PAYOUT = 'PAYOUT', 'تسوية وسحب أرباح'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    wallet = models.ForeignKey(Wallet, on_delete=models.CASCADE, related_name='transactions')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    transaction_type = models.CharField(max_length=20, choices=Types.choices)
    reference_id = models.CharField(max_length=100, blank=True, help_text="رقم العملية البنكية أو رقم الطلب")
    description = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['reference_id']),
            models.Index(fields=['wallet', '-created_at']),
        ]

    def __str__(self):
        return f"{self.get_transaction_type_display()} - {self.amount} ({self.wallet.user.username})"


class PayoutCycle(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    cycle_code = models.CharField(max_length=50, unique=True, verbose_name="كود الدورة الأسبوعية")
    start_date = models.DateField(verbose_name="بداية الفترة")
    end_date = models.DateField(verbose_name="نهاية الفترة")
    is_closed = models.BooleanField(default=False, verbose_name="تم إغلاق الدورة")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "دورة تسوية أسبوعية"
        verbose_name_plural = "دورات التسويات الأسبوعية"
        ordering = ['-start_date']

    def __str__(self):
        return f"دورة {self.cycle_code} ({self.start_date} إلى {self.end_date})"


class VendorPayout(models.Model):
    class Status(models.TextChoices):
        DRAFT = 'DRAFT', 'مسودة'
        APPROVED = 'APPROVED', 'معتمد للتحويل'
        PAID = 'PAID', 'تم التحويل بنجاح'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    cycle = models.ForeignKey(PayoutCycle, on_delete=models.CASCADE, related_name='vendor_payouts', verbose_name="دورة التسوية")
    restaurant = models.ForeignKey('restaurants.Restaurant', on_delete=models.CASCADE, related_name='payouts', verbose_name="المطعم")
    
    orders_count = models.PositiveIntegerField(default=0, verbose_name="عدد الطلبات المسلمة")
    gross_sales = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, verbose_name="إجمالي مبيعات المنتجات")
    commission_rate = models.DecimalField(max_digits=5, decimal_places=2, default=15.00, verbose_name="نسبة عمولة المنصة %")
    commission_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, verbose_name="مبلغ عمولة المنصة")
    net_payout = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, verbose_name="صافي المستحق للمطعم")
    
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT, verbose_name="حالة التسوية")
    bank_reference = models.CharField(max_length=100, blank=True, verbose_name="الرقم المرجعي للتحويل البنكي")
    paid_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ وساعة التحويل")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "تسوية مستحقات متجر"
        verbose_name_plural = "تسويات المتاجر والشركاء الأسبوعية"
        unique_together = ('cycle', 'restaurant')
        ordering = ['-created_at']

    def __str__(self):
        return f"تسوية {self.restaurant.name} ({self.net_payout} {self.restaurant.currency_id}) - {self.get_status_display()}"


class DriverPayout(models.Model):
    class Status(models.TextChoices):
        PENDING = 'PENDING', 'معلق'
        SETTLED = 'SETTLED', 'تمت التسوية والتحويل'
        DEBT_OWED = 'DEBT_OWED', 'مطلوب توريد مديونية كاش'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    cycle = models.ForeignKey(PayoutCycle, on_delete=models.CASCADE, related_name='driver_payouts', verbose_name="دورة التسوية")
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='payouts', verbose_name="الكابتن")
    
    trips_count = models.PositiveIntegerField(default=0, verbose_name="عدد مشاوير التوصيل")
    delivery_fees_earned = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, verbose_name="أجور التوصيل المكتسبة")
    cod_cash_collected = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, verbose_name="مبالغ الكاش المحصلة (COD)")
    net_balance = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, verbose_name="الرصيد الصافي")
    
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, verbose_name="حالة التسوية")
    paid_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ التسوية")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "تسوية كابتن"
        verbose_name_plural = "تسويات الكباتن الأسبوعية"
        unique_together = ('cycle', 'driver')
        ordering = ['-created_at']

    def __str__(self):
        return f"تسوية {self.driver.username} (صافي: {self.net_balance}) - {self.get_status_display()}"


class VendorInvoice(models.Model):
    class Direction(models.TextChoices):
        PAYABLE_TO_VENDOR = 'PAYABLE_TO_VENDOR', 'مستحق للمتجر (تصرفها المنصة)'
        DUE_FROM_VENDOR = 'DUE_FROM_VENDOR', 'مستحق للمنصة (يسددها المتجر)'
        BALANCED = 'BALANCED', 'متوازن (صفر)'

    class Status(models.TextChoices):
        DRAFT = 'DRAFT', 'مسودة داخلية (للمراجعة)'
        ISSUED = 'ISSUED', 'صادرة ومعتمدة للتاجر'
        UNDER_REVIEW = 'UNDER_REVIEW', 'تم رفع إيصال التحويل - قيد المراجعة'
        PAID = 'PAID', 'تم السداد والتسوية'
        CANCELLED = 'CANCELLED', 'ملغاة'

    class PaymentMethodUsed(models.TextChoices):
        BANK_TRANSFER = 'BANK_TRANSFER', 'تحويل بنكي'
        INSTAPAY = 'INSTAPAY', 'إنستاباي (InstaPay)'
        CASH = 'CASH', 'نقدي'
        OTHER = 'OTHER', 'أخرى'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    invoice_number = models.CharField(max_length=40, unique=True, blank=True, verbose_name="رقم الفاتورة")
    restaurant = models.ForeignKey(
        'restaurants.Restaurant',
        on_delete=models.CASCADE,
        related_name='invoices',
        verbose_name="المتجر / المطعم",
    )
    start_date = models.DateField(verbose_name="من تاريخ")
    end_date = models.DateField(verbose_name="إلى تاريخ")
    currency = models.CharField(max_length=10, default='EGP', verbose_name="العملة")

    orders_count = models.PositiveIntegerField(default=0, verbose_name="إجمالي الطلبات")
    cod_orders_count = models.PositiveIntegerField(default=0, verbose_name="عدد طلبات الكاش")
    online_orders_count = models.PositiveIntegerField(default=0, verbose_name="عدد الطلبات الإلكترونية")

    cod_gross_sales = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="مبيعات الكاش (COD)")
    online_gross_sales = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="المبيعات الإلكترونية (Card/Wallet)")
    total_gross_sales = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="إجمالي المبيعات")

    commission_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('15.00'), verbose_name="نسبة العمولة %")
    commission_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="إجمالي عمولة المنصة")
    already_deducted_commission = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="عمولات مخصومة مسبقاً من المحفظة")
    net_commission = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="صافي عمولة المنصة المستحقة")

    vat_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('0.00'), verbose_name="نسبة الضريبة على العمولة %")
    vat_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="قيمة الضريبة (VAT)")

    returns_deductions = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="خصومات المرتجعات على المتجر")
    return_logistics_deductions = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="تكلفة مشاوير المرتجعات المحملة على المتجر")
    platform_coupon_credits = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="تعويض كوبونات ممولة من المنصة")
    adjustments_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="تسويات يدوية (+/-)")

    net_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), verbose_name="صافي الفاتورة")
    direction = models.CharField(max_length=25, choices=Direction.choices, default=Direction.BALANCED, verbose_name="اتجاه التسوية")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT, db_index=True, verbose_name="حالة الفاتورة")
    is_visible_to_merchant = models.BooleanField(default=True, verbose_name="إظهار الفاتورة للتاجر عند الإصدار")

    payment_method_used = models.CharField(max_length=20, choices=PaymentMethodUsed.choices, blank=True, default='', verbose_name="وسيلة التحويل")
    payment_reference = models.CharField(max_length=120, blank=True, default='', verbose_name="الرقم المرجعي للتحويل / InstaPay")
    payment_receipt = models.ImageField(upload_to='invoices/receipts/', null=True, blank=True, verbose_name="صورة إيصال التحويل")
    merchant_notes = models.TextField(blank=True, default='', verbose_name="ملاحظات المتجر")
    admin_notes = models.TextField(blank=True, default='', verbose_name="ملاحظات الإدارة")
    rejection_reason = models.CharField(max_length=255, blank=True, default='', verbose_name="سبب رفض الإيصال")

    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='created_vendor_invoices')
    issued_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='issued_vendor_invoices')
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='reviewed_vendor_invoices')

    issued_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الإصدار للتاجر")
    submitted_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ رفع إيصال السداد")
    paid_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ تمام السداد/التحصيل")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "فاتورة متجر دورية"
        verbose_name_plural = "فواتير ومحاسبة المتاجر"
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['restaurant', 'status', '-created_at']),
            models.Index(fields=['status', '-created_at']),
        ]

    def save(self, *args, **kwargs):
        if not self.invoice_number:
            date_tag = self.start_date.strftime('%Y%m') if self.start_date else '000000'
            self.invoice_number = f"INV-{date_tag}-{uuid.uuid4().hex[:6].upper()}"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.invoice_number} - {self.restaurant.name} ({self.net_amount} {self.currency})"


class VendorInvoiceAdjustment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    invoice = models.ForeignKey(VendorInvoice, on_delete=models.CASCADE, related_name='adjustments', verbose_name="الفاتورة")
    title = models.CharField(max_length=150, verbose_name="البيان / السبب")
    amount = models.DecimalField(max_digits=12, decimal_places=2, verbose_name="المبلغ (+ للتاجر / - على التاجر)")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "بند تسوية فاتورة"
        verbose_name_plural = "بنود تسويات الفواتير"
        ordering = ['created_at']

    def __str__(self):
        return f"{self.invoice.invoice_number}: {self.title} ({self.amount})"

from django.db import models
from django.conf import settings
from django.utils import timezone
from decimal import Decimal
import uuid

class Coupon(models.Model):
    class DiscountTypes(models.TextChoices):
        PERCENT = 'PERCENT', 'نسبة مئوية (%)'
        FLAT = 'FLAT', 'مبلغ ثابت'
        FREE_DELIVERY = 'FREE_DELIVERY', 'توصيل مجاني'

    class FundedBy(models.TextChoices):
        PLATFORM = 'PLATFORM', 'المنصة'
        MERCHANT = 'MERCHANT', 'التاجر'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=50, unique=True, verbose_name="كود الكوبون")
    discount_type = models.CharField(max_length=20, choices=DiscountTypes.choices, default=DiscountTypes.PERCENT)
    discount_value = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="قيمة الخصم")
    min_order_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="الحد الأدنى للطلب")
    max_discount_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True, verbose_name="الحد الأقصى للخصم (لنسبة المئوية)")
    
    first_order_only = models.BooleanField(default=False, verbose_name="للطلب الأول فقط")
    exclude_discounted_items = models.BooleanField(
        default=False,
        verbose_name="استثناء الأصناف التي عليها عروض",
    )
    is_active = models.BooleanField(default=True, verbose_name="مفعل")
    
    funded_by = models.CharField(max_length=20, choices=FundedBy.choices, default=FundedBy.PLATFORM, verbose_name="الجهة الممولة للخصم")
    restaurant = models.ForeignKey(
        'restaurants.Restaurant',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='coupons',
        verbose_name="المتجر (في حال كان الكوبون خاص بمتجر محدد)"
    )

    valid_from = models.DateTimeField(default=timezone.now)
    valid_to = models.DateTimeField()
    max_usage_per_user = models.PositiveIntegerField(default=1)
    total_usage_limit = models.PositiveIntegerField(
        null=True,
        blank=True,
        verbose_name="الحد الأقصى الإجمالي للاستخدام (اختياري)",
    )

    class Meta:
        indexes = [
            models.Index(fields=['restaurant', '-valid_from']),
            models.Index(fields=['is_active', 'valid_from', 'valid_to']),
        ]

    def calculate_discount(self, subtotal, delivery_fee=Decimal('0.00')):
        subtotal = Decimal(str(subtotal))
        delivery_fee = Decimal(str(delivery_fee or 0))

        if subtotal < self.min_order_amount:
            return Decimal('0.00')

        if self.discount_type == self.DiscountTypes.FREE_DELIVERY:
            if self.discount_value and self.discount_value > 0:
                return min(Decimal(str(self.discount_value)), delivery_fee)
            return delivery_fee

        if self.discount_type == self.DiscountTypes.PERCENT:
            discount = (subtotal * Decimal(str(self.discount_value))) / Decimal('100')
            if self.max_discount_amount and discount > self.max_discount_amount:
                discount = self.max_discount_amount
            return round(discount, 2)
        else: # FLAT
            return min(Decimal(str(self.discount_value)), subtotal)

    def __str__(self):
        return f"{self.code} ({self.discount_value} {self.get_discount_type_display()})"


class CouponUsage(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    coupon = models.ForeignKey(Coupon, on_delete=models.CASCADE, related_name='usages')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coupon_usages')
    order = models.ForeignKey('orders.Order', on_delete=models.CASCADE, null=True, blank=True, related_name='coupon_usages')
    discount_applied = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="قيمة الخصم المطبق")
    used_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user.username} used {self.coupon.code} (-{self.discount_applied})"


class PromoBanner(models.Model):
    class TargetType(models.TextChoices):
        NONE = 'NONE', 'عرض فقط'
        STORE = 'STORE', 'فتح متجر'
        SECTOR = 'SECTOR', 'تصفح قطاع'
        COUPON = 'COUPON', 'تطبيق كوبون'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=120, verbose_name="العنوان الرئيسي")
    subtitle = models.CharField(max_length=200, blank=True, verbose_name="النص الفرعي")
    image = models.ImageField(upload_to='promo_banners/', null=True, blank=True, verbose_name="صورة البنر")
    image_blurhash = models.CharField(max_length=64, blank=True, default='', verbose_name="BlurHash للصورة")
    target_type = models.CharField(
        max_length=20,
        choices=TargetType.choices,
        default=TargetType.NONE,
        verbose_name="نوع التوجيه",
    )
    target_restaurant = models.ForeignKey(
        'restaurants.Restaurant',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='promo_banners',
        verbose_name="المتجر المستهدف",
    )
    target_sector_code = models.CharField(max_length=30, blank=True, verbose_name="رمز القطاع المستهدف")
    coupon_code = models.CharField(max_length=50, blank=True, verbose_name="كود الكوبون (اختياري)")
    sort_order = models.PositiveIntegerField(default=0, verbose_name="الترتيب")
    is_active = models.BooleanField(default=True, verbose_name="مفعل")
    starts_at = models.DateTimeField(null=True, blank=True, verbose_name="بداية العرض")
    ends_at = models.DateTimeField(null=True, blank=True, verbose_name="نهاية العرض")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['sort_order', '-created_at']
        verbose_name = "بنر ترويجي"
        verbose_name_plural = "البنرات الترويجية للرئيسية"
        indexes = [
            models.Index(fields=['is_active', 'sort_order']),
        ]

    def __str__(self):
        return self.title

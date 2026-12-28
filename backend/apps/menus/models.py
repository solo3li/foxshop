from decimal import Decimal
from django.db import models
from django.utils import timezone
from apps.restaurants.models import Restaurant
import uuid


def _is_within_discount_window(starts_at, ends_at, now=None):
    current = now or timezone.now()
    if starts_at and current < starts_at:
        return False
    if ends_at and current > ends_at:
        return False
    return True


class MenuCategory(models.Model):
    class DiscountType(models.TextChoices):
        NONE = 'NONE', 'لا يوجد خصم'
        PERCENT = 'PERCENT', 'نسبة مئوية (%)'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name='menu_categories')
    name = models.CharField(max_length=100, verbose_name="اسم التصنيف")
    order = models.PositiveIntegerField(default=0, verbose_name="الترتيب")
    discount_type = models.CharField(
        max_length=20,
        choices=DiscountType.choices,
        default=DiscountType.NONE,
        verbose_name="نوع خصم القسم"
    )
    discount_value = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00'),
        verbose_name="نسبة خصم القسم (%)"
    )
    discount_starts_at = models.DateTimeField(null=True, blank=True, verbose_name="بداية خصم القسم")
    discount_ends_at = models.DateTimeField(null=True, blank=True, verbose_name="نهاية خصم القسم")
    discount_disabled_by_supervisor = models.BooleanField(default=False, verbose_name="معطل من الإشراف")

    class Meta:
        ordering = ['order', 'name']
        verbose_name = "تصنيف المنتجات"
        verbose_name_plural = "أقسام وتصنيفات المنتجات"

    def get_active_discount_percent(self, now=None):
        if self.discount_disabled_by_supervisor:
            return None
        if self.discount_type != self.DiscountType.PERCENT:
            return None
        val = Decimal(str(self.discount_value or 0))
        if val <= 0 or val >= 100:
            return None
        if not _is_within_discount_window(self.discount_starts_at, self.discount_ends_at, now=now):
            return None
        return val

    def __str__(self):
        return f"{self.restaurant.name} - {self.name}"


class MenuItem(models.Model):
    class PricingUnit(models.TextChoices):
        PIECE = 'PIECE', 'قطعة / حبة'
        KG = 'KG', 'كيلوجرام'
        GRAM = 'GRAM', 'جرام'
        LITER = 'LITER', 'لتر'

    class DiscountType(models.TextChoices):
        NONE = 'NONE', 'لا يوجد خصم'
        PERCENT = 'PERCENT', 'نسبة مئوية (%)'
        FIXED_PRICE = 'FIXED_PRICE', 'سعر عرض خاص'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(MenuCategory, on_delete=models.CASCADE, related_name='items')
    name = models.CharField(max_length=200, verbose_name="اسم المنتج / الصنف")
    description = models.TextField(blank=True, verbose_name="الوصف والمكونات")
    base_price = models.DecimalField(max_digits=10, decimal_places=2, verbose_name="السعر الأساسي")
    discount_type = models.CharField(
        max_length=20,
        choices=DiscountType.choices,
        default=DiscountType.NONE,
        verbose_name="نوع الخصم"
    )
    discount_value = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00'),
        verbose_name="قيمة الخصم أو سعر العرض"
    )
    discount_starts_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ بداية العرض")
    discount_ends_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ نهاية العرض")
    discount_disabled_by_supervisor = models.BooleanField(default=False, verbose_name="معطل من الإشراف")
    pricing_unit = models.CharField(
        max_length=20,
        choices=PricingUnit.choices,
        default=PricingUnit.PIECE,
        verbose_name="وحدة التسعير"
    )
    weight_step = models.DecimalField(
        max_digits=8,
        decimal_places=3,
        default=Decimal('1.000'),
        verbose_name="خطوة الزيادة (الكمية/الوزن)"
    )
    min_order_quantity = models.DecimalField(
        max_digits=8,
        decimal_places=3,
        default=Decimal('1.000'),
        verbose_name="أقل كمية/وزن للطلب"
    )
    barcode = models.CharField(max_length=100, blank=True, null=True, db_index=True, verbose_name="باركود المنتج")
    sku = models.CharField(max_length=100, blank=True, null=True, db_index=True, verbose_name="رمز SKU")
    stock_quantity = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="كمية المخزون")
    is_stock_tracked = models.BooleanField(default=False, verbose_name="تتبع المخزون")
    image = models.ImageField(upload_to='menu_items/', null=True, blank=True)
    image_blurhash = models.CharField(max_length=64, blank=True, default='', verbose_name="BlurHash للصورة")
    is_available = models.BooleanField(default=True, verbose_name="متوفر للطلب (Item 86'ing)")
    is_popular = models.BooleanField(default=False, verbose_name="مميز / الأكثر طلباً")
    rating = models.FloatField(default=0.0, verbose_name="متوسط التقييم")
    rating_count = models.PositiveIntegerField(default=0, verbose_name="عدد التقييمات الموثقة")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "منتج / صنف"
        verbose_name_plural = "المنتجات والأصناف"
        indexes = [
            models.Index(fields=['category', 'is_available']),
            models.Index(fields=['is_available', 'discount_type']),
        ]

    def get_pricing_info(self, now=None):
        """Single source of truth for item & inherited category discount pricing (base_price only)."""
        current = now or timezone.now()
        original_price = max(Decimal('0.00'), Decimal(str(self.base_price or 0)))
        effective_price = original_price
        has_discount = False
        discount_percent = 0
        discount_source = None

        if (
            not self.discount_disabled_by_supervisor
            and self.discount_type != self.DiscountType.NONE
            and _is_within_discount_window(self.discount_starts_at, self.discount_ends_at, now=current)
        ):
            val = Decimal(str(self.discount_value or 0))
            if self.discount_type == self.DiscountType.PERCENT and Decimal('0') < val < Decimal('100'):
                candidate = round(original_price * (Decimal('100') - val) / Decimal('100'), 2)
                if candidate < original_price:
                    effective_price = max(Decimal('0.00'), candidate)
                    has_discount = True
                    discount_source = 'ITEM'
            elif self.discount_type == self.DiscountType.FIXED_PRICE and Decimal('0') < val < original_price:
                effective_price = round(val, 2)
                has_discount = True
                discount_source = 'ITEM'

        if not has_discount and self.category_id:
            cat_pct = self.category.get_active_discount_percent(now=current)
            if cat_pct is not None:
                candidate = round(original_price * (Decimal('100') - cat_pct) / Decimal('100'), 2)
                if candidate < original_price:
                    effective_price = max(Decimal('0.00'), candidate)
                    has_discount = True
                    discount_source = 'CATEGORY'

        if has_discount and original_price > 0:
            discount_percent = max(
                1,
                int(round(((original_price - effective_price) / original_price) * Decimal('100')))
            )

        return {
            'original_price': original_price,
            'effective_price': effective_price,
            'has_discount': has_discount,
            'discount_percent': discount_percent,
            'discount_source': discount_source,
        }

    def get_all_modifier_groups(self):
        """Return deduplicated ModifierGroups from direct item FK, shared items M2M, and category M2M."""
        seen = {}
        for g in self.modifier_groups.all():
            seen[g.id] = g
        for g in self.shared_modifier_groups.all():
            seen.setdefault(g.id, g)
        if self.category_id and self.category is not None:
            for g in self.category.modifier_groups.all():
                seen.setdefault(g.id, g)
        return sorted(seen.values(), key=lambda g: (getattr(g, 'sort_order', 0), g.name or ''))

    def save(self, *args, **kwargs):
        from core.image_utils import compress_model_images
        compress_model_images(self, [('image', (800, 800), 78)])
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.base_price} {self.category.restaurant.currency_id})"


class ModifierGroup(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    restaurant = models.ForeignKey(
        Restaurant,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='modifier_groups',
        verbose_name="المتجر",
    )
    menu_item = models.ForeignKey(
        MenuItem,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='modifier_groups',
        verbose_name="الصنف المرتبط (مباشر)",
    )
    categories = models.ManyToManyField(
        MenuCategory,
        blank=True,
        related_name='modifier_groups',
        verbose_name="الأقسام المطبّق عليها",
    )
    items = models.ManyToManyField(
        MenuItem,
        blank=True,
        related_name='shared_modifier_groups',
        verbose_name="الأصناف المطبّق عليها",
    )
    name = models.CharField(max_length=100, verbose_name="مجموعة الخيارات (مثل: الحجم، الإضافات)")
    is_required = models.BooleanField(default=False, verbose_name="إلزامي")
    min_selections = models.PositiveIntegerField(default=0)
    max_selections = models.PositiveIntegerField(default=1)
    sort_order = models.PositiveIntegerField(default=0, verbose_name="الترتيب")

    class Meta:
        ordering = ['sort_order', 'name']
        verbose_name = "مجموعة إضافات / خيارات"
        verbose_name_plural = "مكتبة ومجموعات الإضافات"

    def save(self, *args, **kwargs):
        if not self.restaurant_id and self.menu_item_id and self.menu_item:
            self.restaurant_id = self.menu_item.category.restaurant_id
        super().save(*args, **kwargs)

    def __str__(self):
        if self.menu_item_id and self.menu_item:
            return f"{self.menu_item.name} - {self.name}"
        if self.restaurant_id and self.restaurant:
            return f"{self.restaurant.name} - {self.name}"
        return self.name


class Modifier(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    group = models.ForeignKey(ModifierGroup, on_delete=models.CASCADE, related_name='modifiers')
    name = models.CharField(max_length=100, verbose_name="اسم الخيار (مثل: حجم كبير، جبنة زيادة)")
    price_delta = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="فارق السعر")
    is_available = models.BooleanField(default=True, verbose_name="متوفر")
    sort_order = models.PositiveIntegerField(default=0, verbose_name="الترتيب")

    class Meta:
        ordering = ['sort_order', 'name']

    def __str__(self):
        return f"{self.name} (+{self.price_delta})"

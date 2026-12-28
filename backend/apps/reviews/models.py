import uuid
from django.conf import settings
from django.db import models
from django.db.models.signals import post_delete
from django.dispatch import receiver


def recalculate_restaurant_rating(restaurant):
    """Recompute Restaurant rating & count strictly from visible, verified OrderReviews."""
    if not restaurant:
        return
    stats = OrderReview.objects.filter(
        restaurant_id=restaurant.id,
        is_hidden=False,
    ).aggregate(
        avg_rating=models.Avg((models.F('food_rating') + models.F('packaging_rating')) / 2.0),
        total_count=models.Count('id'),
    )
    total = int(stats['total_count'] or 0)
    avg = round(float(stats['avg_rating']), 2) if (total > 0 and stats['avg_rating'] is not None) else 0.0
    restaurant.rating = avg
    restaurant.rating_count = total
    restaurant.save(update_fields=['rating', 'rating_count'])


def recalculate_driver_rating(driver):
    """Recompute DriverProfile rating strictly from visible OrderReviews."""
    if not driver or not hasattr(driver, 'driver_profile'):
        return
    stats = OrderReview.objects.filter(
        driver_id=driver.id,
        is_hidden=False,
        driver_rating__isnull=False,
    ).aggregate(
        avg_rating=models.Avg('driver_rating'),
        total_count=models.Count('id'),
    )
    total = int(stats['total_count'] or 0)
    profile = driver.driver_profile
    profile.rating = round(float(stats['avg_rating']), 2) if (total > 0 and stats['avg_rating'] is not None) else 0.0
    profile.save(update_fields=['rating'])


def recalculate_item_rating(menu_item):
    """Recompute MenuItem rating & count strictly from visible, verified ProductReviews."""
    if not menu_item:
        return
    stats = ProductReview.objects.filter(
        menu_item_id=menu_item.id,
        is_hidden=False,
        is_verified=True,
        rating__isnull=False,
    ).aggregate(
        avg_rating=models.Avg('rating'),
        total_count=models.Count('id'),
    )
    total = int(stats['total_count'] or 0)
    avg = round(float(stats['avg_rating']), 2) if (total > 0 and stats['avg_rating'] is not None) else 0.0
    menu_item.rating = avg
    menu_item.rating_count = total
    menu_item.save(update_fields=['rating', 'rating_count'])


class OrderReview(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.OneToOneField('orders.Order', on_delete=models.CASCADE, related_name='review', verbose_name="الطلب")
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='reviews', verbose_name="العميل")
    restaurant = models.ForeignKey('restaurants.Restaurant', on_delete=models.CASCADE, related_name='reviews', verbose_name="المتجر")
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='driver_reviews', verbose_name="الكابتن")

    # Restaurant Ratings
    food_rating = models.PositiveSmallIntegerField(
        choices=[(i, str(i)) for i in range(1, 6)],
        verbose_name="تقييم جودة الطعام (1-5)",
    )
    packaging_rating = models.PositiveSmallIntegerField(
        default=5,
        choices=[(i, str(i)) for i in range(1, 6)],
        verbose_name="تقييم التغليف والنظافة (1-5)",
    )
    restaurant_comment = models.TextField(blank=True, verbose_name="تعليق على المتجر")

    # Driver Ratings
    delivery_speed_rating = models.PositiveSmallIntegerField(
        null=True, blank=True,
        choices=[(i, str(i)) for i in range(1, 6)],
        verbose_name="سرعة التوصيل (1-5)",
    )
    driver_rating = models.PositiveSmallIntegerField(
        null=True, blank=True,
        choices=[(i, str(i)) for i in range(1, 6)],
        verbose_name="تقييم الكابتن وحسن التعامل (1-5)",
    )
    driver_comment = models.TextField(blank=True, verbose_name="تعليق على الكابتن")

    # Official replies (legacy fast fields kept for compatibility alongside ReviewReply thread)
    merchant_reply = models.TextField(blank=True, verbose_name="رد صاحب المتجر / التاجر")
    merchant_replied_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الرد")
    supervisor_reply = models.TextField(blank=True, verbose_name="رد إدارة ناولني")
    supervisor_replied_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ رد الإدارة")
    supervisor_replied_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name='supervisor_order_replies',
        verbose_name="المشرف الذي رد",
    )

    # Soft moderation (keeps audit trail, excluded from rating average)
    is_hidden = models.BooleanField(default=False, db_index=True, verbose_name="مخفي")
    hidden_reason = models.CharField(max_length=255, blank=True, verbose_name="سبب الإخفاء")
    hidden_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name='hidden_order_reviews',
        verbose_name="أُخفي بواسطة",
    )
    hidden_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الإخفاء")

    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاريخ التقييم")

    class Meta:
        verbose_name = "تقييم الطلب"
        verbose_name_plural = "تقييمات الطلبات والمراجعات"
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        self.update_aggregate_ratings()

    def update_aggregate_ratings(self):
        recalculate_restaurant_rating(self.restaurant)
        recalculate_driver_rating(self.driver)

    def __str__(self):
        return f"تقييم طلب {self.order.order_number} ({self.food_rating}/5)"


class ProductReview(models.Model):
    """Unified product review/comment & public store comment/question.

    - menu_item set + is_verified=True + rating set => verified buyer product rating (updates MenuItem.rating).
    - menu_item set + is_verified=False => public product comment/question (rating MUST be None, never affects average).
    - menu_item None => public store comment/question (never affects Restaurant.rating).
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    restaurant = models.ForeignKey(
        'restaurants.Restaurant', on_delete=models.CASCADE,
        related_name='public_reviews', verbose_name="المتجر",
    )
    menu_item = models.ForeignKey(
        'menus.MenuItem', null=True, blank=True, on_delete=models.CASCADE,
        related_name='reviews', verbose_name="المنتج (اختياري لتعليق المتجر العام)",
    )
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name='product_reviews', verbose_name="العميل",
    )
    order_item = models.ForeignKey(
        'orders.OrderItem', null=True, blank=True, on_delete=models.SET_NULL,
        related_name='product_reviews', verbose_name="عنصر الطلب الموثق",
    )
    is_verified = models.BooleanField(default=False, db_index=True, verbose_name="طلب موثّق")
    rating = models.PositiveSmallIntegerField(
        null=True, blank=True,
        choices=[(i, str(i)) for i in range(1, 6)],
        verbose_name="التقييم (1-5 للمشترين الموثقين فقط)",
    )
    comment = models.TextField(blank=True, verbose_name="التعليق / السؤال")
    helpful_count = models.PositiveIntegerField(default=0, verbose_name="مفيد")

    # Soft moderation
    is_hidden = models.BooleanField(default=False, db_index=True, verbose_name="مخفي")
    hidden_reason = models.CharField(max_length=255, blank=True, verbose_name="سبب الإخفاء")
    hidden_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name='hidden_product_reviews',
        verbose_name="أُخفي بواسطة",
    )
    hidden_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الإخفاء")

    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاريخ النشر")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="آخر تعديل")

    class Meta:
        verbose_name = "تقييم / تعليق منتج أو متجر"
        verbose_name_plural = "تقييمات وتعليقات المنتجات والمتاجر"
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        # Guarantee only verified buyers can persist a star rating
        if not self.is_verified:
            self.rating = None
        super().save(*args, **kwargs)
        if self.menu_item_id:
            recalculate_item_rating(self.menu_item)

    def __str__(self):
        target = self.menu_item.name if self.menu_item_id and self.menu_item else self.restaurant.name
        badge = f"{self.rating}/5" if self.rating else "تعليق"
        return f"{target} - {badge}"


class ReviewReply(models.Model):
    class AuthorRole(models.TextChoices):
        CUSTOMER = 'CUSTOMER', 'العميل'
        MERCHANT = 'MERCHANT', 'المتجر'
        SUPERVISOR = 'SUPERVISOR', 'إدارة ناولني'
        ADMIN = 'ADMIN', 'إدارة ناولني'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_review = models.ForeignKey(
        OrderReview, null=True, blank=True, on_delete=models.CASCADE,
        related_name='replies', verbose_name="تقييم الطلب",
    )
    product_review = models.ForeignKey(
        ProductReview, null=True, blank=True, on_delete=models.CASCADE,
        related_name='replies', verbose_name="تقييم المنتج/التعليق العام",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name='review_replies', verbose_name="الكاتب",
    )
    author_role = models.CharField(
        max_length=20, choices=AuthorRole.choices, default=AuthorRole.CUSTOMER,
        verbose_name="صفة الكاتب",
    )
    body = models.TextField(verbose_name="نص الرد")
    is_hidden = models.BooleanField(default=False, db_index=True, verbose_name="مخفي")
    hidden_reason = models.CharField(max_length=255, blank=True, verbose_name="سبب الإخفاء")
    hidden_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name='hidden_review_replies',
        verbose_name="أُخفي بواسطة",
    )
    hidden_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الإخفاء")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاريخ الرد")

    class Meta:
        verbose_name = "رد على تقييم"
        verbose_name_plural = "ردود التقييمات"
        ordering = ['created_at']


class ReviewReport(models.Model):
    class Reason(models.TextChoices):
        SPAM = 'SPAM', 'محتوى مزعج أو إعلاني'
        ABUSE = 'ABUSE', 'ألفاظ مسيئة أو غير لائقة'
        FAKE = 'FAKE', 'تقييم مضلّل أو غير صحيح'
        OTHER = 'OTHER', 'سبب آخر'

    class Status(models.TextChoices):
        OPEN = 'OPEN', 'قيد المراجعة'
        RESOLVED = 'RESOLVED', 'تم التعامل معه'
        DISMISSED = 'DISMISSED', 'مرفوض'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_review = models.ForeignKey(
        OrderReview, null=True, blank=True, on_delete=models.CASCADE,
        related_name='reports', verbose_name="تقييم الطلب",
    )
    product_review = models.ForeignKey(
        ProductReview, null=True, blank=True, on_delete=models.CASCADE,
        related_name='reports', verbose_name="تقييم المنتج/التعليق",
    )
    reply = models.ForeignKey(
        ReviewReply, null=True, blank=True, on_delete=models.CASCADE,
        related_name='reports', verbose_name="الرد",
    )
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name='review_reports', verbose_name="المُبلِّغ",
    )
    reason = models.CharField(max_length=20, choices=Reason.choices, default=Reason.SPAM)
    details = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN, db_index=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name='resolved_review_reports',
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "بلاغ تقييم"
        verbose_name_plural = "بلاغات التقييمات"
        ordering = ['-created_at']


@receiver(post_delete, sender=OrderReview)
def _on_order_review_deleted(sender, instance, **kwargs):
    try:
        recalculate_restaurant_rating(instance.restaurant)
    except Exception:
        pass
    try:
        recalculate_driver_rating(instance.driver)
    except Exception:
        pass


@receiver(post_delete, sender=ProductReview)
def _on_product_review_deleted(sender, instance, **kwargs):
    try:
        if instance.menu_item_id:
            recalculate_item_rating(instance.menu_item)
    except Exception:
        pass

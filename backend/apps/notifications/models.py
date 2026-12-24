import uuid
from django.db import models
from django.conf import settings

class Notification(models.Model):
    class NotificationType(models.TextChoices):
        ORDER = 'order', 'تحديث طلب'
        PROMO = 'promo', 'عرض ترويجي'
        SUPPORT = 'support', 'الدعم الفني'
        SYSTEM = 'system', 'إشعار نظام'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notifications',
        verbose_name='المستخدم'
    )
    title = models.CharField(max_length=255, verbose_name='عنوان الإشعار')
    message = models.TextField(verbose_name='نص الإشعار')
    notification_type = models.CharField(
        max_length=20,
        choices=NotificationType.choices,
        default=NotificationType.SYSTEM,
        verbose_name='نوع الإشعار'
    )
    order = models.ForeignKey(
        'orders.Order',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='notifications',
        verbose_name='الطلب المرتبط'
    )
    data = models.JSONField(default=dict, blank=True, verbose_name='بيانات إضافية')
    is_read = models.BooleanField(default=False, verbose_name='تمت القراءة')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='تاريخ الإنشاء')

    class Meta:
        verbose_name = 'إشعار'
        verbose_name_plural = 'الإشعارات'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', 'is_read', '-created_at'], name='notif_user_read_crt_idx'),
            models.Index(fields=['user', '-created_at'], name='notif_user_created_idx'),
        ]

    def __str__(self):
        return f"{self.user.username} - {self.title} ({'مقروء' if self.is_read else 'جديد'})"


class DevicePushToken(models.Model):
    class Platform(models.TextChoices):
        ANDROID = 'android', 'Android'
        IOS = 'ios', 'iOS'
        WEB = 'web', 'Web'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='push_tokens',
    )
    token = models.CharField(max_length=512, unique=True)
    platform = models.CharField(max_length=20, choices=Platform.choices, default=Platform.ANDROID)
    device_name = models.CharField(max_length=120, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']
        indexes = [
            models.Index(fields=['user', 'is_active'], name='push_tok_user_active_idx'),
        ]

    def __str__(self):
        return f"{self.user.username} ({self.platform})"


class PushBroadcastCampaign(models.Model):
    class AudienceType(models.TextChoices):
        ALL_CUSTOMERS = 'ALL_CUSTOMERS', 'كل العملاء'
        ALL_DRIVERS = 'ALL_DRIVERS', 'كل الكباتن'
        ALL_MERCHANTS = 'ALL_MERCHANTS', 'كل التجار'
        SINGLE_USER = 'SINGLE_USER', 'مستخدم محدد'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='sent_push_campaigns',
        verbose_name='المرسل (المشرف)',
    )
    audience_type = models.CharField(
        max_length=25,
        choices=AudienceType.choices,
        default=AudienceType.ALL_CUSTOMERS,
        verbose_name='الجمهور المستهدف',
    )
    target_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='targeted_push_campaigns',
        verbose_name='المستخدم المستهدف',
    )
    notification_type = models.CharField(
        max_length=20,
        choices=Notification.NotificationType.choices,
        default=Notification.NotificationType.PROMO,
        verbose_name='نوع الإشعار',
    )
    title = models.CharField(max_length=150, verbose_name='عنوان الإشعار')
    body = models.TextField(verbose_name='نص الإشعار')
    target_url = models.CharField(max_length=160, blank=True, default='/', verbose_name='مسار التوجيه')
    image = models.ImageField(upload_to='push_notifications/', null=True, blank=True, verbose_name='صورة الإشعار')
    recipients_count = models.PositiveIntegerField(default=0, verbose_name='عدد المستلمين')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = 'حملة إشعار Push'
        verbose_name_plural = 'حملات الإشعارات المرسلة'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.title} ({self.get_audience_type_display()})"

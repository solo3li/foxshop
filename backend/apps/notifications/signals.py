from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from apps.orders.models import Order
from .models import Notification
from .services import resolve_store_logo_url, send_fcm_push_notification_async

STATUS_NOTIFICATIONS = {
    Order.Status.PENDING: {
        'title': 'تم استلام طلبك #{order_number}',
        'message': 'طلبك من {restaurant_name} وصل وبانتظار تأكيد المتجر.',
    },
    Order.Status.CONFIRMED: {
        'title': 'تم تأكيد طلبك #{order_number}',
        'message': 'وافق {restaurant_name} على طلبك وسيبدأ التجهيز حالاً.',
    },
    Order.Status.PREPARING: {
        'title': 'جاري تحضير طلبك #{order_number}',
        'message': 'يعمل فريق {restaurant_name} على تجهيز طلبك الآن.',
    },
    Order.Status.READY_FOR_PICKUP: {
        'title': 'طلبك جاهز للاستلام #{order_number}',
        'message': 'طلبك جاهز في {restaurant_name} وبانتظار استلام الكابتن.',
    },
    Order.Status.ON_THE_WAY: {
        'title': 'طلبك في الطريق إليك!',
        'message': 'استلم الكابتن طلبك من {restaurant_name} ومتجه إلى عنوانك.',
    },
    Order.Status.DELIVERED: {
        'title': 'تم توصيل طلبك بنجاح',
        'message': 'نتمنى لك تجربة رائعة مع طلبك من {restaurant_name} عبر ناولني.',
    },
    Order.Status.CANCELLED: {
        'title': 'تم إلغاء الطلب #{order_number}',
        'message': 'نأسف، تم إلغاء طلبك من {restaurant_name}. إذا تم الدفع أونلاين فسيُرد للمحفظة.',
    },
}

# Cache previous status to only notify on actual status transitions
_order_previous_status = {}

@receiver(pre_save, sender=Order)
def cache_order_previous_status(sender, instance, **kwargs):
    if instance.pk:
        try:
            prev = Order.objects.get(pk=instance.pk)
            _order_previous_status[instance.pk] = prev.status
        except Order.DoesNotExist:
            _order_previous_status[instance.pk] = None

@receiver(post_save, sender=Order)
def notify_order_status_change(sender, instance, created, **kwargs):
    prev_status = _order_previous_status.pop(instance.pk, None)
    
    # Notify if newly created or status actually changed
    if created or (prev_status and prev_status != instance.status):
        template = STATUS_NOTIFICATIONS.get(instance.status)
        if template and instance.customer:
            restaurant_name = instance.restaurant.name if instance.restaurant else 'المطعم'
            title = template['title'].format(
                order_number=instance.order_number,
                restaurant_name=restaurant_name
            )
            message = template['message'].format(
                order_number=instance.order_number,
                restaurant_name=restaurant_name
            )

            store_logo_url = resolve_store_logo_url(instance.restaurant)
            notif = Notification.objects.create(
                user=instance.customer,
                title=title,
                message=message,
                notification_type=Notification.NotificationType.ORDER,
                order=instance,
                data={
                    'order_id': str(instance.id),
                    'order_number': instance.order_number,
                    'status': instance.status,
                    'restaurant_id': str(instance.restaurant_id) if instance.restaurant_id else None,
                    'restaurant_name': restaurant_name,
                    'image_url': store_logo_url,
                    'url': '/orders',
                }
            )
            try:
                send_fcm_push_notification_async(
                    user_id=instance.customer_id,
                    title=title,
                    body=message,
                    data={
                        'event': 'ORDER_STATUS_CHANGED',
                        'notification_id': str(notif.id),
                        'order_id': str(instance.id),
                        'order_number': instance.order_number,
                        'status': instance.status,
                        'url': '/orders',
                    },
                    channel_id='orders_updates_v2',
                    priority='high',
                    image_url=store_logo_url,
                )
            except Exception:
                pass

    # Notify Merchant owner on new order or cancellation
    owner_id = getattr(instance.restaurant, 'owner_id', None) if instance.restaurant_id else None
    if owner_id and owner_id != instance.customer_id:
        restaurant_name = instance.restaurant.name if instance.restaurant else 'المتجر'
        store_logo_url = resolve_store_logo_url(instance.restaurant)
        try:
            if created and instance.status in (Order.Status.PENDING, Order.Status.CONFIRMED):
                send_fcm_push_notification_async(
                    user_id=owner_id,
                    title=f"طلب جديد #{instance.order_number}",
                    body=f"{restaurant_name} • الإجمالي {instance.total_amount} {instance.currency} بانتظار التأكيد",
                    data={
                        'event': 'NEW_ORDER',
                        'order_id': str(instance.id),
                        'order_number': instance.order_number,
                        'status': instance.status,
                        'url': '/',
                    },
                    priority='high',
                    image_url=store_logo_url,
                )
            elif prev_status and prev_status != instance.status and instance.status == Order.Status.CANCELLED:
                send_fcm_push_notification_async(
                    user_id=owner_id,
                    title=f"تم إلغاء الطلب #{instance.order_number}",
                    body=f"تم إلغاء الطلب في {restaurant_name}",
                    data={
                        'event': 'ORDER_CANCELLED',
                        'order_id': str(instance.id),
                        'order_number': instance.order_number,
                        'status': instance.status,
                        'url': '/',
                    },
                    priority='high',
                    image_url=store_logo_url,
                )
        except Exception:
            pass

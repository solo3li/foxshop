from rest_framework import serializers
from .models import Notification
from .services import get_brand_logo_url, resolve_store_logo_url


class NotificationSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source='order.order_number', read_only=True, default=None)
    ticket_id = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = [
            'id',
            'title',
            'message',
            'notification_type',
            'order',
            'order_number',
            'ticket_id',
            'image_url',
            'data',
            'is_read',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def get_ticket_id(self, obj):
        if isinstance(obj.data, dict) and obj.data.get('ticket_id'):
            return str(obj.data['ticket_id'])
        return None

    def get_image_url(self, obj):
        if isinstance(obj.data, dict) and obj.data.get('image_url'):
            return obj.data['image_url']
        if obj.notification_type == Notification.NotificationType.ORDER and obj.order_id:
            return resolve_store_logo_url(getattr(obj.order, 'restaurant', None))
        return get_brand_logo_url()

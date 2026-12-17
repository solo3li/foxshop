from django.contrib import admin
from .models import Notification, PushBroadcastCampaign


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ['title', 'user', 'notification_type', 'is_read', 'created_at']
    list_filter = ['notification_type', 'is_read', 'created_at']
    search_fields = ['title', 'message', 'user__username', 'user__phone_number']
    readonly_fields = ['id', 'created_at']


@admin.register(PushBroadcastCampaign)
class PushBroadcastCampaignAdmin(admin.ModelAdmin):
    list_display = ['title', 'audience_type', 'notification_type', 'recipients_count', 'sender', 'created_at']
    list_filter = ['audience_type', 'notification_type', 'created_at']
    search_fields = ['title', 'body', 'sender__username']
    readonly_fields = ['id', 'recipients_count', 'created_at']

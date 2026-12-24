from django.core.cache import cache
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.views import APIView
from rest_framework.response import Response
from core.cache_utils import (
    PreSerializedJSONResponse,
    apply_safe_limit,
    dumps_json_bytes,
    get_cached_bytes,
    get_unread_notif_cache_key,
    invalidate_unread_notif_cache,
    set_cached_bytes,
)
from .services import generate_centrifugo_connection_token
from .models import Notification, DevicePushToken
from .serializers import NotificationSerializer
from apps.accounts.pending_tokens import extract_pending_token_from_request, verify_any_pending_token

class CentrifugoTokenView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        target_user = request.user if getattr(request.user, 'is_authenticated', False) else None
        if not target_user:
            pending_token = extract_pending_token_from_request(request)
            target_user = verify_any_pending_token(pending_token)
        if not target_user:
            return Response({'detail': 'Authentication credentials were not provided.'}, status=status.HTTP_401_UNAUTHORIZED)
        token = generate_centrifugo_connection_token(target_user.id)
        return Response({
            'token': token,
            'user_id': str(target_user.id)
        })

class NotificationViewSet(viewsets.ModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Notification.objects.select_related('order__restaurant').filter(user=self.request.user)

    def list(self, request, *args, **kwargs):
        base_qs = self.filter_queryset(self.get_queryset())
        limited_qs = apply_safe_limit(base_qs, request, default_limit=50, max_limit=200)
        serializer = self.get_serializer(limited_qs, many=True)

        unread_key = get_unread_notif_cache_key(request.user.id)
        unread_count = cache.get(unread_key)
        if unread_count is None:
            unread_count = self.get_queryset().filter(is_read=False).count()
            cache.set(unread_key, unread_count, 60)

        return Response({
            'unread_count': unread_count,
            'notifications': serializer.data
        })

    @action(detail=True, methods=['post'], url_path='mark-read')
    def mark_read(self, request, pk=None):
        notification = self.get_object()
        notification.is_read = True
        notification.save(update_fields=['is_read'])
        invalidate_unread_notif_cache(request.user.id)
        return Response({'status': 'marked_read', 'id': str(notification.id)})

    @action(detail=False, methods=['post'], url_path='mark-all-read')
    def mark_all_read(self, request):
        updated = self.get_queryset().filter(is_read=False).update(is_read=True)
        invalidate_unread_notif_cache(request.user.id)
        return Response({'status': 'all_marked_read', 'updated_count': updated})

    @action(detail=False, methods=['delete', 'post'], url_path='clear-all')
    def clear_all(self, request):
        deleted_count, _ = self.get_queryset().delete()
        invalidate_unread_notif_cache(request.user.id)
        return Response({'status': 'cleared', 'deleted_count': deleted_count})


class RegisterDevicePushTokenView(APIView):
    """POST /api/v1/notifications/register-device/"""
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        target_user = request.user if getattr(request.user, 'is_authenticated', False) else None
        if not target_user:
            pending_token = extract_pending_token_from_request(request)
            target_user = verify_any_pending_token(pending_token)
        if not target_user:
            return Response({'detail': 'Authentication credentials were not provided.'}, status=status.HTTP_401_UNAUTHORIZED)

        token = str(request.data.get('token', '') or '').strip()
        platform = str(request.data.get('platform', 'android') or 'android').lower().strip()
        device_name = str(request.data.get('device_name', '') or '').strip()[:120]
        if not token:
            return Response({'error': 'يرجى إرسال token صالح'}, status=status.HTTP_400_BAD_REQUEST)
        if platform not in ('android', 'ios', 'web'):
            platform = 'android'

        obj, _ = DevicePushToken.objects.update_or_create(
            token=token,
            defaults={
                'user': target_user,
                'platform': platform,
                'device_name': device_name,
                'is_active': True,
            },
        )
        return Response({'status': 'registered', 'id': str(obj.id), 'platform': obj.platform})


class UnregisterDevicePushTokenView(APIView):
    """POST /api/v1/notifications/unregister-device/"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        token = str(request.data.get('token', '') or '').strip()
        if token:
            DevicePushToken.objects.filter(user=request.user, token=token).update(is_active=False)
        else:
            DevicePushToken.objects.filter(user=request.user).update(is_active=False)
        return Response({'status': 'unregistered'})


class FcmWebConfigView(APIView):
    """GET /api/v1/notifications/web-config/ — Public Firebase Web Push configuration + VAPID key."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        cache_key = 'foxshop:fcm_web_config:v1'
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(
                cached_bytes,
                status=status.HTTP_200_OK,
                headers={'X-Cache': 'HIT', 'Cache-Control': 'public, max-age=3600'},
            )
        from django.conf import settings
        vapid_key = (getattr(settings, 'FCM_WEB_VAPID_KEY', '') or '').strip()
        web_config = dict(getattr(settings, 'FIREBASE_WEB_CONFIG', {}) or {})
        raw_bytes = dumps_json_bytes({
            'enabled': bool(vapid_key and web_config.get('apiKey') and web_config.get('appId')),
            'vapid_key': vapid_key,
            'config': web_config,
        })
        set_cached_bytes(cache_key, raw_bytes, 3600)
        return PreSerializedJSONResponse(
            raw_bytes,
            status=status.HTTP_200_OK,
            headers={'X-Cache': 'MISS', 'Cache-Control': 'public, max-age=3600'},
        )

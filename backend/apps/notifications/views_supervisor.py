from django.db.models import Q, Sum
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.deliveries.models import SupervisorActionLog
from apps.deliveries.views_ops import IsSupervisorOrAbove, log_supervisor_action
from core.image_utils import build_imgproxy_url
from .models import DevicePushToken, Notification, PushBroadcastCampaign
from .services import get_brand_logo_url, send_fcm_push_notification_async


def _serialize_campaign(c: PushBroadcastCampaign, request=None) -> dict:
    img_url = None
    if c.image:
        try:
            raw = c.image.url
            if request:
                raw = request.build_absolute_uri(raw)
            img_url = build_imgproxy_url(raw, request=request, width=512, height=256, quality=85)
        except Exception:
            img_url = None
    return {
        'id': str(c.id),
        'audience_type': c.audience_type,
        'audience_display': c.get_audience_type_display(),
        'target_user': str(c.target_user_id) if c.target_user_id else None,
        'target_user_name': (
            (c.target_user.get_full_name().strip() or c.target_user.username)
            if c.target_user
            else None
        ),
        'target_user_username': c.target_user.username if c.target_user else None,
        'notification_type': c.notification_type,
        'type_display': c.get_notification_type_display(),
        'title': c.title,
        'body': c.body,
        'target_url': c.target_url or '/',
        'image_url': img_url or get_brand_logo_url(),
        'recipients_count': int(c.recipients_count or 0),
        'sender_name': (
            (c.sender.get_full_name().strip() or c.sender.username)
            if c.sender
            else 'الإدارة'
        ),
        'created_at': c.created_at.isoformat() if c.created_at else None,
    }


class SupervisorPushUsersSearchView(APIView):
    """GET /api/v1/supervisor/notifications/users/?search=&role="""
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        q = str(request.query_params.get('search') or '').strip()
        role = str(request.query_params.get('role') or '').strip().upper()

        qs = User.objects.filter(is_active=True)
        if role in ('CUSTOMER', 'DRIVER', 'MERCHANT'):
            qs = qs.filter(role=role)
        else:
            qs = qs.filter(role__in=['CUSTOMER', 'DRIVER', 'MERCHANT'])

        if q:
            qs = qs.filter(
                Q(username__icontains=q)
                | Q(first_name__icontains=q)
                | Q(last_name__icontains=q)
                | Q(phone_number__icontains=q)
            )

        users = qs.order_by('-date_joined')[:25]
        return Response({
            'users': [
                {
                    'id': str(u.id),
                    'username': u.username,
                    'full_name': u.get_full_name().strip() or u.username,
                    'phone_number': u.phone_number or '',
                    'role': u.role,
                }
                for u in users
            ]
        })


class SupervisorPushBroadcastView(APIView):
    """GET/POST /api/v1/supervisor/notifications/broadcast/"""
    permission_classes = [IsSupervisorOrAbove]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        campaigns = (
            PushBroadcastCampaign.objects.select_related('sender', 'target_user')
            .order_by('-created_at')[:40]
        )
        rows = [_serialize_campaign(c, request=request) for c in campaigns]
        total_recipients = PushBroadcastCampaign.objects.aggregate(s=Sum('recipients_count'))['s'] or 0
        summary = {
            'total_campaigns': PushBroadcastCampaign.objects.count(),
            'total_recipients': int(total_recipients),
            'active_customer_devices': DevicePushToken.objects.filter(
                is_active=True, user__is_active=True, user__role='CUSTOMER'
            ).values('user_id').distinct().count(),
            'active_driver_devices': DevicePushToken.objects.filter(
                is_active=True, user__is_active=True, user__role='DRIVER'
            ).values('user_id').distinct().count(),
            'active_merchant_devices': DevicePushToken.objects.filter(
                is_active=True, user__is_active=True, user__role='MERCHANT'
            ).values('user_id').distinct().count(),
        }
        return Response({'summary': summary, 'campaigns': rows})

    def post(self, request):
        title = str(request.data.get('title') or '').strip()
        body = str(request.data.get('body') or '').strip()
        audience_type = str(request.data.get('audience_type') or PushBroadcastCampaign.AudienceType.ALL_CUSTOMERS).strip().upper()
        notification_type = str(request.data.get('notification_type') or Notification.NotificationType.PROMO).strip().lower()
        target_url = str(request.data.get('target_url') or '/').strip() or '/'
        target_user_id = request.data.get('target_user_id') or request.data.get('target_user') or None
        image_file = request.FILES.get('image')

        if not title or not body:
            return Response({'error': 'عنوان الإشعار ونصه مطلوبان'}, status=status.HTTP_400_BAD_REQUEST)

        valid_audiences = {c[0] for c in PushBroadcastCampaign.AudienceType.choices}
        if audience_type not in valid_audiences:
            return Response({'error': 'الجمهور المستهدف غير صالح'}, status=status.HTTP_400_BAD_REQUEST)

        valid_types = {c[0] for c in Notification.NotificationType.choices}
        if notification_type not in valid_types:
            notification_type = Notification.NotificationType.PROMO

        target_user = None
        if audience_type == PushBroadcastCampaign.AudienceType.SINGLE_USER:
            if not target_user_id:
                return Response({'error': 'يرجى تحديد المستخدم المستهدف'}, status=status.HTTP_400_BAD_REQUEST)
            target_user = User.objects.filter(pk=target_user_id, is_active=True).first()
            if not target_user:
                return Response({'error': 'المستخدم المحدد غير موجود أو معطل'}, status=status.HTTP_404_NOT_FOUND)
            recipient_ids = [target_user.id]
        elif audience_type == PushBroadcastCampaign.AudienceType.ALL_CUSTOMERS:
            recipient_ids = list(User.objects.filter(is_active=True, role='CUSTOMER').values_list('id', flat=True))
        elif audience_type == PushBroadcastCampaign.AudienceType.ALL_DRIVERS:
            recipient_ids = list(User.objects.filter(is_active=True, role='DRIVER').values_list('id', flat=True))
        else:  # ALL_MERCHANTS
            recipient_ids = list(User.objects.filter(is_active=True, role='MERCHANT').values_list('id', flat=True))

        campaign = PushBroadcastCampaign.objects.create(
            sender=request.user,
            audience_type=audience_type,
            target_user=target_user,
            notification_type=notification_type,
            title=title[:150],
            body=body,
            target_url=target_url[:160],
            image=image_file,
            recipients_count=len(recipient_ids),
        )

        # Build clean public image URL for Push + Notification records
        resolved_image = get_brand_logo_url()
        if campaign.image:
            try:
                raw_img = campaign.image.url
                if request:
                    raw_img = request.build_absolute_uri(raw_img)
                resolved_image = build_imgproxy_url(raw_img, request=request, width=512, height=256, quality=85, output_format='png') or raw_img
            except Exception:
                pass

        notif_data = {
            'campaign_id': str(campaign.id),
            'event': 'SUPERVISOR_BROADCAST',
            'image_url': resolved_image,
            'url': target_url,
        }

        if recipient_ids:
            Notification.objects.bulk_create(
                [
                    Notification(
                        user_id=uid,
                        title=campaign.title,
                        message=campaign.body,
                        notification_type=notification_type,
                        data=notif_data,
                    )
                    for uid in recipient_ids
                ],
                batch_size=500,
            )

            push_user_ids = list(
                DevicePushToken.objects.filter(is_active=True, user_id__in=recipient_ids)
                .values_list('user_id', flat=True)
                .distinct()
            )
            for uid in push_user_ids:
                send_fcm_push_notification_async(
                    user_id=uid,
                    title=campaign.title,
                    body=campaign.body[:220],
                    data=notif_data,
                    channel_id='general_alerts_v2',
                    priority='high',
                    image_url=resolved_image,
                )

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.PUSH_NOTIFICATION_SENT,
            target_type='PushBroadcastCampaign',
            target_id=campaign.id,
            target_name=campaign.title,
            details={
                'audience_type': audience_type,
                'notification_type': notification_type,
                'recipients_count': len(recipient_ids),
            },
        )

        return Response(
            {
                'message': f"تم إرسال الإشعار بنجاح إلى {len(recipient_ids)} مستخدم",
                'campaign': _serialize_campaign(campaign, request=request),
            },
            status=status.HTTP_201_CREATED,
        )

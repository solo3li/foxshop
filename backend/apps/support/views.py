import mimetypes
from django.core.files.storage import default_storage
from django.db.models import Prefetch
from django.http import FileResponse, Http404
from rest_framework import viewsets, permissions, status, parsers
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication
from apps.accounts.pending_tokens import PendingDriverTokenAuthentication
from apps.support.models import SupportTicket, TicketMessage
from apps.support.services import broadcast_ticket_event
from apps.support.serializers import (
    SupportTicketListSerializer,
    SupportTicketDetailSerializer,
    SupportTicketCreateSerializer,
    TicketMessageSerializer
)


SUPPORT_STAFF_ROLES = ('ADMIN', 'SUPERVISOR', 'OPS_MANAGER')


class SupportTicketPagination(PageNumberPagination):
    page_size = 30
    page_size_query_param = 'page_size'
    max_page_size = 100


class SupportTicketViewSet(viewsets.ModelViewSet):
    authentication_classes = [JWTAuthentication, PendingDriverTokenAuthentication]
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    @staticmethod
    def _is_support_staff(user):
        return bool(
            user
            and user.is_authenticated
            and (user.is_superuser or user.is_staff or getattr(user, 'role', '') in SUPPORT_STAFF_ROLES)
        )

    def get_queryset(self):
        user = self.request.user
        base_qs = SupportTicket.objects.select_related(
            'user',
            'assigned_agent',
            'order',
            'order__restaurant',
            'order__delivery_trip',
            'assistance_request',
            'assistance_request__trip__order',
            'assistance_request__order_return__order',
        ).prefetch_related(
            Prefetch(
                'messages',
                queryset=TicketMessage.objects.select_related('sender', 'seen_by').order_by('created_at'),
            )
        )
        if self._is_support_staff(user):
            qs = base_qs
            category = self.request.query_params.get('category')
            ticket_status = self.request.query_params.get('status')
            priority = self.request.query_params.get('priority')
            if category:
                qs = qs.filter(category=category)
            if ticket_status:
                qs = qs.filter(status=ticket_status)
            if priority:
                qs = qs.filter(priority=priority)
            return qs
        return base_qs.filter(user=user)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        if 'page' in request.query_params:
            paginator = SupportTicketPagination()
            page = paginator.paginate_queryset(queryset, request, view=self)
            if page is not None:
                serializer = self.get_serializer(page, many=True)
                return paginator.get_paginated_response(serializer.data)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    def get_serializer_class(self):
        if self.action == 'create':
            return SupportTicketCreateSerializer
        elif self.action == 'retrieve':
            return SupportTicketDetailSerializer
        return SupportTicketListSerializer

    def _mark_ticket_messages_seen(self, ticket, viewer):
        from django.utils import timezone
        unread_qs = ticket.messages.filter(seen_at__isnull=True).exclude(sender=viewer)
        if unread_qs.exists():
            now = timezone.now()
            unread_qs.update(seen_by=viewer, seen_at=now)
            try:
                from apps.notifications.services import publish_centrifugo_event
                publish_centrifugo_event(
                    f"support:ticket_{ticket.id}",
                    "ticket_messages_seen",
                    {'ticket_id': str(ticket.id), 'seen_by': viewer.get_full_name() or viewer.username},
                )
            except Exception:
                pass

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        self._mark_ticket_messages_seen(instance, request.user)
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    @action(detail=True, methods=['post'], url_path='mark-read')
    def mark_read(self, request, pk=None):
        ticket = self.get_object()
        self._mark_ticket_messages_seen(ticket, request.user)
        return Response({'ok': True})

    @action(detail=True, methods=['post'], url_path='messages')
    def add_message(self, request, pk=None):
        ticket = self.get_object()

        # Check if user has permission
        if not (request.user == ticket.user or self._is_support_staff(request.user)):
            return Response({'detail': 'غير مصرح لك بإرسال رسالة في هذه التذكرة.'}, status=status.HTTP_403_FORBIDDEN)

        if ticket.status == SupportTicket.Status.CLOSED:
            return Response({'detail': 'لا يمكن إرسال رسائل في تذكرة مغلقة.'}, status=status.HTTP_400_BAD_REQUEST)

        serializer = TicketMessageSerializer(data=request.data, context={'request': request})
        if serializer.is_valid():
            serializer.save(ticket=ticket)
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['patch'], url_path='status')
    def update_status(self, request, pk=None):
        ticket = self.get_object()
        user = request.user

        new_status = request.data.get('status')
        if not new_status or new_status not in SupportTicket.Status.values:
            return Response({'detail': 'حالة التذكرة غير صحيحة.'}, status=status.HTTP_400_BAD_REQUEST)

        # Non-staff users can only close their own ticket
        if not self._is_support_staff(user):
            if new_status != SupportTicket.Status.CLOSED:
                return Response({'detail': 'يمكنك فقط إغلاق التذكرة الخاصة بك.'}, status=status.HTTP_403_FORBIDDEN)

        ticket.status = new_status
        if 'assigned_agent_id' in request.data and self._is_support_staff(user):
            ticket.assigned_agent_id = request.data.get('assigned_agent_id')
        ticket.save()

        broadcast_ticket_event(ticket, 'ticket_status_changed', request=request)

        return Response(SupportTicketDetailSerializer(ticket, context={'request': request}).data)


class SupportMediaProxyView(APIView):
    """Stream support attachments over HTTPS API domain to avoid Mixed Content in browsers."""
    permission_classes = [permissions.AllowAny]

    AUDIO_EXT_TYPES = {
        '.webm': 'audio/webm',
        '.m4a': 'audio/mp4',
        '.mp3': 'audio/mpeg',
        '.ogg': 'audio/ogg',
        '.wav': 'audio/wav',
    }

    def get(self, request, key):
        clean_key = (key or '').lstrip('/')
        public_prefixes = (
            'restaurants/',
            'menu_items/',
            'sectors/',
            'banners/',
            'categories/',
        )
        private_prefixes = (
            'support/',
            'deliveries/',
            'orders/',
            'settlement_receipts/',
            'avatars/',
        )
        allowed_prefixes = public_prefixes + private_prefixes
        if not clean_key.startswith(allowed_prefixes) or '..' in clean_key:
            raise Http404()
        if clean_key.startswith(private_prefixes):
            from apps.support.services import verify_support_media_signature
            sig = request.query_params.get('sig', '')
            if not verify_support_media_signature(clean_key, sig) and not (request.user and request.user.is_authenticated):
                return Response({'detail': 'Authentication or valid signature required'}, status=status.HTTP_403_FORBIDDEN)
        if not default_storage.exists(clean_key):
            raise Http404()

        file_obj = default_storage.open(clean_key, 'rb')
        lower = clean_key.lower()
        content_type = None
        for ext, ctype in self.AUDIO_EXT_TYPES.items():
            if lower.endswith(ext):
                content_type = ctype
                break
        if not content_type:
            content_type = mimetypes.guess_type(clean_key)[0] or 'application/octet-stream'

        resp = FileResponse(file_obj, content_type=content_type)
        if clean_key.startswith(private_prefixes):
            resp['Cache-Control'] = 'private, max-age=3600'
        else:
            resp['Cache-Control'] = 'public, max-age=86400'
        resp['Access-Control-Allow-Origin'] = '*'
        return resp

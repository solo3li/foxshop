from rest_framework import serializers
from apps.support.models import SupportTicket, TicketMessage
from apps.support.services import broadcast_ticket_message, broadcast_ticket_event, build_support_attachment_url

class TicketMessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.SerializerMethodField()
    sender_role = serializers.SerializerMethodField()
    attachment_type = serializers.CharField(read_only=True)
    seen_by_name = serializers.SerializerMethodField()
    seen_by_role = serializers.SerializerMethodField()
    seen_at = serializers.SerializerMethodField()

    class Meta:
        model = TicketMessage
        fields = [
            'id', 'ticket', 'sender', 'sender_name', 'sender_role',
            'message_text', 'attachment', 'attachment_type', 'is_internal_note',
            'seen_by_name', 'seen_by_role', 'seen_at', 'created_at'
        ]
        read_only_fields = ['id', 'ticket', 'sender', 'attachment_type', 'seen_by_name', 'seen_by_role', 'seen_at', 'created_at']
        extra_kwargs = {
            'message_text': {'required': False, 'allow_blank': True},
            'attachment': {'required': False, 'allow_null': True},
        }

    def validate(self, attrs):
        msg = (attrs.get('message_text') or '').strip()
        att = attrs.get('attachment')
        if not msg and not att:
            raise serializers.ValidationError('يجب كتابة رسالة أو إرفاق ملف أو تسجيل صوتي.')
        return attrs

    def get_sender_name(self, obj):
        return obj.sender.get_full_name() or obj.sender.username

    def get_sender_role(self, obj):
        return getattr(obj.sender, 'role', 'USER')

    def _is_admin_viewer(self):
        req = self.context.get('request')
        user = getattr(req, 'user', None)
        return bool(
            user
            and user.is_authenticated
            and (user.is_staff or user.is_superuser or getattr(user, 'role', '') in ['ADMIN', 'SUPERVISOR', 'OPS_MANAGER'])
        )

    def get_seen_by_name(self, obj):
        if not self._is_admin_viewer() or not obj.seen_by:
            return None
        return obj.seen_by.get_full_name() or obj.seen_by.username

    def get_seen_by_role(self, obj):
        if not self._is_admin_viewer() or not obj.seen_by:
            return None
        return getattr(obj.seen_by, 'role', 'USER')

    def get_seen_at(self, obj):
        if not self._is_admin_viewer() or not obj.seen_at:
            return None
        return obj.seen_at.isoformat()

    def create(self, validated_data):
        user = self.context['request'].user
        validated_data['sender'] = user
        is_staff_user = bool(
            user.is_superuser
            or user.is_staff
            or getattr(user, 'role', '') in ('ADMIN', 'SUPERVISOR', 'OPS_MANAGER')
        )

        # Non-staff users cannot create internal notes
        if not is_staff_user:
            validated_data['is_internal_note'] = False

        message = super().create(validated_data)

        # Broadcast via Centrifugo
        broadcast_ticket_message(message, request=self.context.get('request'))

        # Update ticket status if user responded
        ticket = message.ticket
        if user == ticket.user and ticket.status in [SupportTicket.Status.WAITING_USER, SupportTicket.Status.RESOLVED]:
            ticket.status = SupportTicket.Status.IN_PROGRESS
            ticket.save(update_fields=['status', 'updated_at'])
        elif is_staff_user and ticket.status == SupportTicket.Status.OPEN:
            ticket.status = SupportTicket.Status.IN_PROGRESS
            ticket.save(update_fields=['status', 'updated_at'])

        return message

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.attachment:
            data['attachment'] = build_support_attachment_url(
                instance.attachment,
                request=self.context.get('request'),
            )
        return data


class SupportTicketListSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    priority_display = serializers.CharField(source='get_priority_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    order_number = serializers.CharField(source='order.order_number', read_only=True, default=None)
    assigned_agent_name = serializers.SerializerMethodField()
    last_message = serializers.SerializerMethodField()

    class Meta:
        model = SupportTicket
        fields = [
            'id', 'ticket_number', 'user', 'user_name', 'user_role',
            'order', 'order_number', 'category', 'category_display', 'priority', 'priority_display',
            'status', 'status_display', 'subject', 'assigned_agent',
            'assigned_agent_name', 'last_message', 'created_at', 'updated_at'
        ]

    def get_user_name(self, obj):
        return obj.user.get_full_name() or obj.user.username

    def get_assigned_agent_name(self, obj):
        if obj.assigned_agent:
            return obj.assigned_agent.get_full_name() or obj.assigned_agent.username
        return None

    def get_last_message(self, obj):
        prefetched = getattr(obj, '_prefetched_objects_cache', None)
        if prefetched and 'messages' in prefetched:
            public_msgs = [m for m in obj.messages.all() if not m.is_internal_note]
            last_msg = public_msgs[-1] if public_msgs else None
        else:
            last_msg = obj.messages.filter(is_internal_note=False).select_related('sender').last()
        if last_msg:
            return {
                'sender_name': last_msg.sender.get_full_name() or last_msg.sender.username,
                'message_text': last_msg.message_text[:60],
                'created_at': last_msg.created_at
            }
        return None


class SupportTicketDetailSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    priority_display = serializers.CharField(source='get_priority_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    order_number = serializers.CharField(source='order.order_number', read_only=True, default=None)
    assigned_agent_name = serializers.SerializerMethodField()
    messages = serializers.SerializerMethodField()
    order_evidence = serializers.SerializerMethodField()
    return_requests = serializers.SerializerMethodField()
    assistance_request = serializers.SerializerMethodField()

    class Meta:
        model = SupportTicket
        fields = [
            'id', 'ticket_number', 'user', 'user_name', 'user_role',
            'order', 'order_number', 'category', 'category_display', 'priority', 'priority_display',
            'status', 'status_display', 'subject', 'assigned_agent',
            'assigned_agent_name', 'messages', 'order_evidence', 'return_requests', 'assistance_request',
            'created_at', 'updated_at'
        ]

    def get_user_name(self, obj):
        return obj.user.get_full_name() or obj.user.username

    def get_assigned_agent_name(self, obj):
        if obj.assigned_agent:
            return obj.assigned_agent.get_full_name() or obj.assigned_agent.username
        return None

    def get_messages(self, obj):
        user = self.context['request'].user
        is_staff_user = bool(
            user.is_superuser
            or user.is_staff
            or getattr(user, 'role', '') in ('ADMIN', 'SUPERVISOR', 'OPS_MANAGER')
        )
        prefetched = getattr(obj, '_prefetched_objects_cache', None)
        if prefetched and 'messages' in prefetched:
            msgs = list(obj.messages.all())
            if not is_staff_user:
                msgs = [m for m in msgs if not m.is_internal_note]
        else:
            qs = obj.messages.select_related('sender', 'seen_by').all()
            if not is_staff_user:
                qs = qs.filter(is_internal_note=False)
            msgs = qs
        return TicketMessageSerializer(msgs, many=True, context=self.context).data

    def get_order_evidence(self, obj):
        if not obj.order:
            return None
        order = obj.order
        trip = getattr(order, 'delivery_trip', None)
        from apps.support.services import build_support_attachment_url
        from apps.deliveries.models import resolve_return_driver_earnings
        req = self.context.get('request')
        return {
            'order_id': str(order.id),
            'order_number': order.order_number,
            'status': order.status,
            'status_display': order.get_status_display(),
            'total_amount': str(order.total_amount),
            'payment_method': order.payment_method,
            'estimated_return_driver_earnings': float(resolve_return_driver_earnings(order)),
            'pickup_photo_url': build_support_attachment_url(trip.pickup_photo, request=req) if (trip and trip.pickup_photo) else None,
            'pod_photo_url': build_support_attachment_url(trip.pod_photo, request=req) if (trip and trip.pod_photo) else None,
        }

    def get_assistance_request(self, obj):
        ar = getattr(obj, 'assistance_request', None)
        if not ar:
            return None
        from apps.support.services import build_support_attachment_url
        req = self.context.get('request')
        return {
            'id': str(ar.id),
            'trip_id': str(ar.trip_id) if ar.trip_id else None,
            'order_return_id': str(ar.order_return_id) if ar.order_return_id else None,
            'order_number': (ar.trip.order.order_number if ar.trip else (ar.order_return.order.order_number if ar.order_return else None)),
            'requested_count': ar.requested_count,
            'approved_count': ar.approved_count,
            'reason': ar.reason,
            'photo_url': build_support_attachment_url(ar.photo, request=req) if ar.photo else None,
            'status': ar.status,
            'status_display': ar.get_status_display(),
            'review_note': ar.review_note,
            'reviewed_at': ar.reviewed_at.isoformat() if ar.reviewed_at else None,
            'created_at': ar.created_at.isoformat(),
        }

    def get_return_requests(self, obj):
        if not obj.order:
            return []
        from apps.orders.serializers import OrderReturnSerializer
        return OrderReturnSerializer(obj.order.returns.all(), many=True, context=self.context).data


class SupportTicketCreateSerializer(serializers.ModelSerializer):
    initial_message = serializers.CharField(write_only=True, required=True)
    attachment = serializers.FileField(write_only=True, required=False, allow_null=True)

    class Meta:
        model = SupportTicket
        fields = [
            'id', 'ticket_number', 'order', 'category', 'priority',
            'subject', 'initial_message', 'attachment', 'created_at'
        ]
        read_only_fields = ['id', 'ticket_number', 'created_at']

    def create(self, validated_data):
        initial_message = validated_data.pop('initial_message')
        attachment = validated_data.pop('attachment', None)
        user = self.context['request'].user

        ticket = SupportTicket.objects.create(
            user=user,
            user_role=getattr(user, 'role', 'CUSTOMER'),
            **validated_data
        )

        msg = TicketMessage.objects.create(
            ticket=ticket,
            sender=user,
            message_text=initial_message,
            attachment=attachment
        )
        request = self.context.get('request')
        broadcast_ticket_event(ticket, 'ticket_created', request=request)
        broadcast_ticket_message(msg, request=request)

        return ticket

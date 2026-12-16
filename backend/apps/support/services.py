import logging
from apps.notifications.services import (
    publish_centrifugo_event,
    send_fcm_push_notification_async,
    send_fcm_to_supervisors,
)
from core.image_utils import _is_https_request

logger = logging.getLogger(__name__)


def build_support_attachment_url(attachment, request=None):
    """Return an HTTPS-safe attachment URL routed through the Django support media proxy."""
    if not attachment:
        return None
    name = getattr(attachment, 'name', '') or ''
    if not name:
        return getattr(attachment, 'url', None)

    clean_key = name.lstrip('/')
    if request is not None:
        try:
            host = request.get_host()
            if host.endswith(':8100'):
                host = host[:-5] + ':8180'
            scheme = 'https' if _is_https_request(request) else 'http'
            return f"{scheme}://{host}/api/v1/support/media/{clean_key}"
        except Exception:
            pass
    return f"/api/v1/support/media/{clean_key}"


def broadcast_ticket_message(ticket_message, request=None):
    """
    Broadcasts a new ticket chat message to Centrifugo channel support:ticket_{id}.
    If it's an internal note, it is only broadcast to internal support staff channel.
    """
    ticket = ticket_message.ticket
    sender = ticket_message.sender

    data = {
        'message_id': str(ticket_message.id),
        'ticket_id': str(ticket.id),
        'ticket_number': ticket.ticket_number,
        'sender_id': str(sender.id),
        'sender_name': sender.get_full_name() or sender.username,
        'sender_role': getattr(sender, 'role', 'USER'),
        'message_text': ticket_message.message_text,
        'attachment': build_support_attachment_url(ticket_message.attachment, request=request),
        'attachment_type': getattr(ticket_message, 'attachment_type', None),
        'is_internal_note': ticket_message.is_internal_note,
        'created_at': ticket_message.created_at.isoformat() if ticket_message.created_at else None,
    }

    if ticket_message.is_internal_note:
        # Internal notes only visible to staff
        channel = "support:internal_notes"
        publish_centrifugo_event(channel, "new_internal_note", data)
    else:
        # Public message on ticket channel
        channel = f"support:ticket_{ticket.id}"
        publish_centrifugo_event(channel, "new_message", data)
        # Notify the ticket owner across their apps (list/badge updates)
        publish_centrifugo_event(f"support:user_{ticket.user_id}", "new_message", data)
        # Also notify general support channel for staff/supervisor monitoring
        publish_centrifugo_event("support:inbox", "new_message", data)

        try:
            preview = (ticket_message.message_text or 'تم إرسال مرفق جديد').strip()[:140]
            if str(sender.id) != str(ticket.user_id):
                send_fcm_push_notification_async(
                    user_id=ticket.user_id,
                    title=f"رد جديد من الدعم الفني #{ticket.ticket_number} 💬",
                    body=preview,
                    data={
                        'event': 'SUPPORT_NEW_MESSAGE',
                        'ticket_id': str(ticket.id),
                        'ticket_number': ticket.ticket_number,
                        'url': f'/support/{ticket.id}',
                    },
                    channel_id='orders_updates_v2',
                    priority='high',
                )
            else:
                first_msg_id = (
                    ticket.messages.order_by('created_at')
                    .values_list('id', flat=True)
                    .first()
                )
                if first_msg_id != ticket_message.id:
                    send_fcm_to_supervisors(
                        title=f"رسالة دعم جديدة #{ticket.ticket_number}",
                        body=f"{data['sender_name']}: {preview}",
                        data={
                            'event': 'SUPPORT_NEW_MESSAGE',
                            'ticket_id': str(ticket.id),
                            'ticket_number': ticket.ticket_number,
                            'url': '/',
                        },
                        priority='high',
                    )
        except Exception as exc:
            logger.warning(f"Failed sending support message FCM push: {exc}")

    return True


def broadcast_ticket_event(ticket, event_type, request=None):
    """Broadcast ticket creation or status changes to ticket, user, and inbox channels."""
    data = {
        'ticket_id': str(ticket.id),
        'ticket_number': ticket.ticket_number,
        'subject': ticket.subject,
        'category': ticket.category,
        'category_display': ticket.get_category_display(),
        'status': ticket.status,
        'status_display': ticket.get_status_display(),
        'user_id': str(ticket.user_id),
        'user_name': ticket.user.get_full_name() or ticket.user.username,
        'user_role': ticket.user_role,
        'updated_at': ticket.updated_at.isoformat() if ticket.updated_at else None,
        'created_at': ticket.created_at.isoformat() if ticket.created_at else None,
    }

    publish_centrifugo_event(f"support:ticket_{ticket.id}", event_type, data)
    publish_centrifugo_event(f"support:user_{ticket.user_id}", event_type, data)
    publish_centrifugo_event("support:inbox", event_type, data)

    try:
        if event_type == 'ticket_created':
            send_fcm_to_supervisors(
                title=f"تذكرة دعم جديدة #{ticket.ticket_number}",
                body=f"{data['user_name']} • {ticket.subject}"[:160],
                data={
                    'event': 'SUPPORT_TICKET_CREATED',
                    'ticket_id': str(ticket.id),
                    'ticket_number': ticket.ticket_number,
                    'url': '/',
                },
                priority='high',
            )
        elif event_type == 'ticket_status_changed':
            send_fcm_push_notification_async(
                user_id=ticket.user_id,
                title=f"تحديث حالة التذكرة #{ticket.ticket_number}",
                body=f"الحالة الحالية: {data['status_display']}",
                data={
                    'event': 'SUPPORT_TICKET_STATUS',
                    'ticket_id': str(ticket.id),
                    'ticket_number': ticket.ticket_number,
                    'status': ticket.status,
                    'url': f'/support/{ticket.id}',
                },
                channel_id='orders_updates_v2',
                priority='high',
            )
    except Exception as exc:
        logger.warning(f"Failed sending support event FCM push: {exc}")
    return True

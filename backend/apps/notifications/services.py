import json
import logging
import requests
import jwt
from django.conf import settings
from datetime import datetime, timezone, timedelta

logger = logging.getLogger(__name__)

_centrifugo_session = requests.Session()

def generate_centrifugo_connection_token(user_id):
    """Generates an HMAC-SHA256 connection JWT for Centrifugo v5 client"""
    payload = {
        'sub': str(user_id),
        'exp': int((datetime.now(timezone.utc) + timedelta(days=7)).timestamp()),
    }
    token = jwt.encode(payload, settings.CENTRIFUGO_HMAC_SECRET, algorithm='HS256')
    return token


def publish_centrifugo_event(channel, event_type, data):
    """Publishes a real-time event to a Centrifugo channel via HTTP API"""
    api_url = f"{settings.CENTRIFUGO_API_URL.rstrip('/')}/publish"
    headers = {
        'X-API-Key': settings.CENTRIFUGO_API_KEY,
        'Content-Type': 'application/json'
    }
    event_data = {
        'event': event_type,
        'payload': data,
        'timestamp': datetime.now(timezone.utc).isoformat()
    }
    if isinstance(data, dict):
        event_data.update(data)

    payload = {
        'channel': channel,
        'data': event_data
    }

    timeout = 1.0
    try:
        response = _centrifugo_session.post(api_url, headers=headers, json=payload, timeout=timeout)
        if response.status_code != 200:
            logger.warning(f"Centrifugo publish returned status {response.status_code}: {response.text}")
        return True
    except Exception as e:
        logger.warning(f"Failed to publish event {event_type} to Centrifugo ({channel}): {e}")
        return False


def send_fcm_push_notification(
    user_id,
    title,
    body,
    data=None,
    category_id=None,
    channel_id='default',
    priority='high',
):
    """
    Sends real background push notifications via Expo Push API (handles both Android FCM
    and iOS APNs) and/or legacy FCM if configured, with action category & urgent channel support.
    """
    from .models import DevicePushToken

    tokens = list(
        DevicePushToken.objects.filter(user_id=user_id, is_active=True).values_list('token', flat=True)
    )
    if not tokens:
        logger.info(f"[Push Skip - No registered device token] To User: {user_id} | Title: {title}")
        return False

    expo_messages = []
    raw_fcm_tokens = []
    payload_data = dict(data or {})

    for tok in tokens:
        if tok.startswith('ExponentPushToken[') or tok.startswith('ExpoPushToken['):
            msg = {
                'to': tok,
                'title': title,
                'body': body,
                'sound': 'default',
                'priority': 'high' if priority == 'high' else 'default',
                'channelId': channel_id or 'default',
                'data': payload_data,
                '_displayInForeground': True,
                'interruptionLevel': 'timeSensitive' if priority == 'high' else 'active',
            }
            if category_id:
                msg['categoryId'] = category_id
            expo_messages.append(msg)
        else:
            raw_fcm_tokens.append(tok)

    sent_any = False
    if expo_messages:
        try:
            resp = _centrifugo_session.post(
                'https://exp.host/--/api/v2/push/send',
                json=expo_messages,
                headers={'Accept': 'application/json', 'Content-Type': 'application/json'},
                timeout=3.0,
            )
            if resp.status_code == 200:
                sent_any = True
                res_json = resp.json()
                for idx, item in enumerate(res_json.get('data', [])):
                    if item.get('status') == 'error' and (item.get('details') or {}).get('error') == 'DeviceNotRegistered':
                        bad_tok = expo_messages[idx]['to']
                        DevicePushToken.objects.filter(token=bad_tok).update(is_active=False)
            else:
                logger.warning(f"Expo Push API returned {resp.status_code}: {resp.text}")
        except Exception as e:
            logger.warning(f"Expo Push API failed for user {user_id}: {e}")

    fcm_key = getattr(settings, 'FCM_SERVER_KEY', None)
    if raw_fcm_tokens and fcm_key:
        try:
            resp = _centrifugo_session.post(
                'https://fcm.googleapis.com/fcm/send',
                json={
                    'registration_ids': raw_fcm_tokens,
                    'priority': 'high',
                    'notification': {
                        'title': title,
                        'body': body,
                        'sound': 'default',
                        'android_channel_id': channel_id or 'default',
                        'click_action': category_id or 'FLUTTER_NOTIFICATION_CLICK',
                    },
                    'data': payload_data,
                },
                headers={'Authorization': f'key={fcm_key}', 'Content-Type': 'application/json'},
                timeout=3.0,
            )
            if resp.status_code == 200:
                sent_any = True
        except Exception as e:
            logger.warning(f"FCM push failed for user {user_id}: {e}")

    return sent_any


def notify_driver_approved(driver_user):
    """Notifies driver in real-time that their account has been approved and activated by admin"""
    channel = f"orders:driver_{driver_user.id}"
    data = {
        'driver_id': str(driver_user.id),
        'username': driver_user.username,
        'first_name': driver_user.first_name,
        'message': 'تهانينا! تم تفعيل واعتماد حسابك بنجاح من قبل الإدارة. يمكنك الآن بدء العمل واستقبال الطلبات 🚀',
        'is_active': True,
    }
    publish_centrifugo_event(channel, 'DRIVER_APPROVED', data)
    send_fcm_push_notification(
        user_id=driver_user.id,
        title="تم تفعيل حساب الكابتن 🎉",
        body="تمت مراجعة واعتماد حسابك بنجاح، يمكنك الآن الاتصال وبدء العمل!",
        data={'event': 'DRIVER_APPROVED'}
    )
    return True

import base64
from concurrent.futures import ThreadPoolExecutor
import json
import logging
import os
import sys
import requests
import jwt
from django.conf import settings
from django.core.cache import cache
from django.db import close_old_connections
from datetime import datetime, timezone, timedelta

logger = logging.getLogger(__name__)

_centrifugo_session = requests.Session()
_fcm_executor = ThreadPoolExecutor(max_workers=8, thread_name_prefix='fcm-push')
_FCM_SCOPES = ['https://www.googleapis.com/auth/firebase.messaging']
_FCM_TOKEN_CACHE_KEY = 'fcm:v1:access_token'
_fcm_creds_cache = None


def _get_fcm_v1_auth():
    """Returns (project_id, oauth2_bearer_token) using Firebase Service Account JSON (cached 45m)."""
    global _fcm_creds_cache
    cached = cache.get(_FCM_TOKEN_CACHE_KEY)
    if isinstance(cached, dict) and cached.get('project_id') and cached.get('token'):
        return cached['project_id'], cached['token']

    try:
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request as GoogleAuthRequest
    except ImportError:
        logger.warning("google-auth is not installed; cannot authenticate with FCM HTTP v1")
        return None, None

    if _fcm_creds_cache is None:
        raw_json = (getattr(settings, 'FCM_SERVICE_ACCOUNT_JSON', '') or '').strip()
        file_path = (getattr(settings, 'FCM_SERVICE_ACCOUNT_FILE', '') or '').strip()
        info = None
        if raw_json:
            try:
                if not raw_json.startswith('{'):
                    raw_json = base64.b64decode(raw_json).decode('utf-8')
                info = json.loads(raw_json)
            except Exception as e:
                logger.warning(f"Invalid FCM_SERVICE_ACCOUNT_JSON: {e}")
        if info is not None:
            _fcm_creds_cache = service_account.Credentials.from_service_account_info(info, scopes=_FCM_SCOPES)
        elif file_path and os.path.isfile(file_path):
            _fcm_creds_cache = service_account.Credentials.from_service_account_file(file_path, scopes=_FCM_SCOPES)
        else:
            return None, None

    try:
        _fcm_creds_cache.refresh(GoogleAuthRequest())
        project_id = _fcm_creds_cache.project_id
        token = _fcm_creds_cache.token
        if project_id and token:
            cache.set(_FCM_TOKEN_CACHE_KEY, {'project_id': project_id, 'token': token}, timeout=2700)
            return project_id, token
    except Exception as e:
        logger.warning(f"Failed refreshing FCM HTTP v1 OAuth2 token: {e}")
        _fcm_creds_cache = None
    return None, None


def _stringify_fcm_data(data: dict) -> dict[str, str]:
    clean: dict[str, str] = {}
    for k, v in (data or {}).items():
        if v is None:
            continue
        key = str(k)
        if isinstance(v, (dict, list)):
            clean[key] = json.dumps(v, ensure_ascii=False)
        elif isinstance(v, bool):
            clean[key] = 'true' if v else 'false'
        else:
            clean[key] = str(v)
    return clean


def get_public_api_base() -> str:
    return (
        os.getenv('PUBLIC_API_BASE_URL')
        or os.getenv('API_PUBLIC_URL')
        or 'https://api-nawlny.169.58.32.179.nip.io'
    ).strip().rstrip('/')


def get_brand_logo_url() -> str:
    custom = (os.getenv('NAWLNY_PUBLIC_LOGO_URL') or os.getenv('HATLY_PUBLIC_LOGO_URL') or '').strip()
    if custom:
        return custom
    return f"{get_public_api_base()}/static/nawlny-logo.png"


def normalize_notification_image_url(raw_url: str | None) -> str:
    """Rewrite legacy/internal API hosts or relative paths to the active public API base."""
    url = str(raw_url or '').strip()
    if not url:
        return get_brand_logo_url()

    api_base = get_public_api_base()
    try:
        from urllib.parse import urlparse
        parsed = urlparse(url)
        if parsed.scheme in ('http', 'https') and parsed.netloc:
            host = (parsed.hostname or '').lower()
            is_legacy_host = (
                host.startswith('api-foxshop.')
                or host.startswith('api-hatly.')
                or host in ('localhost', '127.0.0.1', 'web', 'foxshop_web')
            )
            if is_legacy_host:
                path = parsed.path or ''
                if path == '/static/hatly-logo.png':
                    path = '/static/nawlny-logo.png'
                query = f'?{parsed.query}' if parsed.query else ''
                return f'{api_base}{path}{query}'
            if parsed.path == '/static/hatly-logo.png':
                return f'{api_base}/static/nawlny-logo.png'
            return url
    except Exception:
        pass

    if url == '/static/hatly-logo.png':
        return f'{api_base}/static/nawlny-logo.png'
    if url.startswith('/'):
        return f'{api_base}{url}'
    return url


def resolve_store_logo_url(restaurant) -> str:
    """Resolve store logo (or cover) as an absolute 256x256 PNG URL, falling back to Nawlny logo."""
    if not restaurant:
        return get_brand_logo_url()
    img_field = getattr(restaurant, 'logo', None) or getattr(restaurant, 'cover_image', None)
    if not img_field:
        return get_brand_logo_url()
    try:
        raw_url = str(img_field.url or '').strip()
    except Exception:
        return get_brand_logo_url()
    if not raw_url:
        return get_brand_logo_url()

    from core.image_utils import _resolve_imgproxy_source, clean_image_url
    cleaned = clean_image_url(raw_url) or raw_url
    source = _resolve_imgproxy_source(cleaned)
    api_base = get_public_api_base()
    if source and getattr(settings, 'IMGPROXY_ENABLED', True):
        b64 = base64.urlsafe_b64encode(source.encode('utf-8')).decode('ascii').rstrip('=')
        return f"{api_base}/imgproxy/insecure/rs:fit:256:256/q:85/format:png/{b64}"
    if cleaned.startswith(('http://', 'https://')):
        return cleaned
    return f"{api_base}{cleaned if cleaned.startswith('/') else f'/{cleaned}'}"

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


def _resolve_channel_sounds(channel_id):
    raw = str(channel_id or '').strip()
    if not raw or raw == 'default':
        resolved = 'general_alerts_v2'
    else:
        resolved = raw
    if resolved in ('offers_urgent', 'offers_urgent_v2'):
        return resolved, 'nawlny_offer_alert', 'nawlny_offer_alert.wav'
    if resolved in ('orders_updates', 'orders_updates_v2'):
        return resolved, 'nawlny_order_alert', 'nawlny_order_alert.wav'
    return resolved, 'default', 'default'


def send_fcm_push_notification(
    user_id,
    title,
    body,
    data=None,
    category_id=None,
    channel_id='general_alerts_v2',
    priority='high',
    data_only=False,
    ttl_seconds=None,
    image_url=None,
):
    """
    Sends push notifications via Expo Push API or FCM HTTP v1 directly.
    When data_only=True, Android tokens receive a high-priority data-only payload so
    NawlnyFirebaseMessagingService always wakes even when the app is killed and renders
    the native heads-up notification with Accept/Reject buttons cleanly without polling.
    """
    from .models import DevicePushToken

    token_rows = list(
        DevicePushToken.objects.filter(user_id=user_id, is_active=True).values_list('token', 'platform')
    )
    if not token_rows:
        logger.info(f"[Push Skip - No registered device token] To User: {user_id} | Title: {title}")
        return False

    expo_messages = []
    raw_fcm_tokens = []
    payload_data = dict(data or {})
    resolved_image_url = (image_url or payload_data.get('image_url') or get_brand_logo_url()).strip()
    if resolved_image_url:
        payload_data['image_url'] = resolved_image_url
    resolved_channel, android_sound, ios_sound = _resolve_channel_sounds(channel_id)

    for tok, platform in token_rows:
        if tok.startswith('ExponentPushToken[') or tok.startswith('ExpoPushToken['):
            msg = {
                'to': tok,
                'title': title,
                'body': body,
                'sound': ios_sound,
                'priority': 'high' if priority == 'high' else 'default',
                'channelId': resolved_channel,
                'data': payload_data,
                '_displayInForeground': True,
                'interruptionLevel': 'timeSensitive' if priority == 'high' else 'active',
            }
            if resolved_image_url:
                msg['richContent'] = {'image': resolved_image_url}
            if category_id:
                msg['categoryId'] = category_id
            expo_messages.append(msg)
        else:
            raw_fcm_tokens.append((tok, (platform or 'android').lower()))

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

    if raw_fcm_tokens:
        project_id, bearer = _get_fcm_v1_auth()
        if project_id and bearer:
            fcm_url = f"https://fcm.googleapis.com/v1/projects/{project_id}/messages:send"
            fcm_headers = {
                'Authorization': f'Bearer {bearer}',
                'Content-Type': 'application/json',
            }
            string_data = _stringify_fcm_data(payload_data)
            android_prio = 'HIGH' if priority == 'high' else 'NORMAL'
            android_ttl = f"{max(1, int(ttl_seconds))}s" if ttl_seconds else None
            for tok, platform in raw_fcm_tokens:
                try:
                    use_android_data_only = bool(data_only and platform == 'android')
                    if use_android_data_only:
                        data_only_map = dict(string_data)
                        data_only_map['title'] = str(title or '')
                        data_only_map['body'] = str(body or '')
                        data_only_map['channel_id'] = str(channel_id or 'offers_urgent_v2')
                        if category_id:
                            data_only_map['category_id'] = str(category_id)
                        data_only_map['urgent'] = 'true' if priority == 'high' else 'false'
                        android_cfg = {'priority': android_prio}
                        if android_ttl:
                            android_cfg['ttl'] = android_ttl
                        message_body = {
                            'token': tok,
                            'data': data_only_map,
                            'android': android_cfg,
                        }
                    else:
                        android_notif = {
                            'channel_id': resolved_channel,
                            'sound': android_sound,
                            'color': '#D70F64',
                            'click_action': category_id or 'FLUTTER_NOTIFICATION_CLICK',
                        }
                        if resolved_image_url:
                            android_notif['image'] = resolved_image_url
                        android_cfg = {
                            'priority': android_prio,
                            'notification': android_notif,
                        }
                        if android_ttl:
                            android_cfg['ttl'] = android_ttl
                        apns_cfg = {
                            'headers': {
                                'apns-priority': '10' if priority == 'high' else '5',
                            },
                            'payload': {
                                'aps': {
                                    'sound': ios_sound,
                                    'mutable-content': 1,
                                    **({'category': category_id} if category_id else {}),
                                },
                            },
                        }
                        if resolved_image_url:
                            apns_cfg['fcm_options'] = {'image': resolved_image_url}
                        message_body = {
                            'token': tok,
                            'notification': {
                                'title': title,
                                'body': body,
                                **({'image': resolved_image_url} if resolved_image_url else {}),
                            },
                            'data': string_data,
                            'android': android_cfg,
                            'apns': apns_cfg,
                            'webpush': {
                                'headers': {
                                    'Urgency': 'high' if priority == 'high' else 'normal',
                                },
                                'notification': {
                                    'title': title,
                                    'body': body,
                                    'icon': resolved_image_url or '/nawlny-logo.png',
                                    'badge': '/notification-badge.png',
                                    'dir': 'rtl',
                                    'lang': 'ar',
                                    'requireInteraction': priority == 'high',
                                },
                                'fcm_options': {
                                    'link': str(payload_data.get('url') or '/'),
                                },
                            },
                        }
                    v1_payload = {'message': message_body}
                    resp = _centrifugo_session.post(fcm_url, json=v1_payload, headers=fcm_headers, timeout=4.0)
                    if resp.status_code == 200:
                        sent_any = True
                    elif resp.status_code == 404 or 'UNREGISTERED' in resp.text:
                        DevicePushToken.objects.filter(token=tok).update(is_active=False)
                        logger.info(f"Deactivated unregistered FCM token for user {user_id}")
                    else:
                        logger.warning(f"FCM HTTP v1 push failed ({resp.status_code}) for user {user_id}: {resp.text[:300]}")
                except Exception as e:
                    logger.warning(f"FCM HTTP v1 push failed for user {user_id}: {e}")

    return sent_any


def _run_fcm_async_job(kwargs):
    close_old_connections()
    try:
        send_fcm_push_notification(**kwargs)
    except Exception as exc:
        logger.warning(f"Async FCM dispatch failed: {exc}")
    finally:
        close_old_connections()


def send_fcm_push_notification_async(
    user_id,
    title,
    body,
    data=None,
    category_id=None,
    channel_id='general_alerts_v2',
    priority='high',
    data_only=False,
    ttl_seconds=None,
    image_url=None,
):
    """Non-blocking wrapper for send_fcm_push_notification in request handlers."""
    kwargs = {
        'user_id': user_id,
        'title': title,
        'body': body,
        'data': data,
        'category_id': category_id,
        'channel_id': channel_id,
        'priority': priority,
        'data_only': data_only,
        'ttl_seconds': ttl_seconds,
        'image_url': image_url,
    }
    if os.getenv('PYTEST_CURRENT_TEST') or 'pytest' in sys.modules:
        return send_fcm_push_notification(**kwargs)
    _fcm_executor.submit(_run_fcm_async_job, kwargs)
    return True


def send_fcm_to_supervisors(
    title,
    body,
    data=None,
    priority='high',
    channel_id='general_alerts_v2',
):
    """Send FCM push notifications to all active supervisors/ops managers who registered a device."""
    from .models import DevicePushToken

    supervisor_ids = list(
        DevicePushToken.objects.filter(
            is_active=True,
            user__is_active=True,
            user__role__in=['SUPERVISOR', 'OPS_MANAGER', 'ADMIN'],
        )
        .values_list('user_id', flat=True)
        .distinct()
    )
    if not supervisor_ids:
        return False

    for uid in supervisor_ids:
        send_fcm_push_notification_async(
            user_id=uid,
            title=title,
            body=body,
            data=data,
            channel_id=channel_id,
            priority=priority,
        )
    return True


def notify_supervisors_new_driver_application(driver_user, profile=None):
    """Alerts supervisors in real time + via push when a new captain registers."""
    from django.core.cache import cache
    from django.contrib.auth import get_user_model
    from django.db.models import Q
    from apps.notifications.models import Notification

    cache.delete('supervisor_stats:v1')
    User = get_user_model()
    driver_name = driver_user.get_full_name().strip() or driver_user.username
    vehicle_display = profile.get_vehicle_type_display() if profile else 'دراجة نارية / سكوتر'

    payload = {
        'driver_id': str(driver_user.id),
        'driver_name': driver_name,
        'username': driver_user.username,
        'phone_number': driver_user.phone_number or '',
        'vehicle_type': getattr(profile, 'vehicle_type', 'MOTORCYCLE'),
        'vehicle_type_display': vehicle_display,
        'license_plate': getattr(profile, 'license_plate', '') or '',
    }
    publish_centrifugo_event('supervisor:operations', 'DRIVER_REGISTERED', payload)

    title = "طلب التحاق كابتن جديد 🛵"
    body = f"تقدّم {driver_name} ({vehicle_display}) بطلب للانضمام إلى أسطول التوصيل وبانتظار اعتمادك."
    sup_ids = list(
        User.objects.filter(is_active=True)
        .filter(
            Q(role__in=['SUPERVISOR', 'OPS_MANAGER', 'ADMIN'])
            | Q(is_staff=True)
            | Q(is_superuser=True)
        )
        .values_list('id', flat=True)
    )
    if sup_ids:
        Notification.objects.bulk_create([
            Notification(
                user_id=sid,
                title=title,
                message=body,
                notification_type=Notification.NotificationType.SYSTEM,
                data={
                    'event': 'DRIVER_REGISTERED',
                    'driver_id': str(driver_user.id),
                    'url': '/?tab=drivers',
                },
            )
            for sid in sup_ids
        ])
    send_fcm_to_supervisors(
        title=title,
        body=body,
        data={
            'event': 'DRIVER_REGISTERED',
            'driver_id': str(driver_user.id),
            'url': '/?tab=drivers',
        },
        channel_id='general_alerts_v2',
        priority='high',
    )
    return True


def notify_driver_approved(driver_user):
    """Notifies driver in DB + real-time + push that their account has been approved and activated."""
    from apps.notifications.models import Notification
    title = "تم قبول وتفعيل حساب الكابتن 🎉"
    body = "تهانينا! تمت مراجعة واعتماد حسابك بنجاح، يمكنك الآن بدء الوردية واستقبال الطلبات 🚀"
    channel = f"orders:driver_{driver_user.id}"
    data = {
        'driver_id': str(driver_user.id),
        'username': driver_user.username,
        'first_name': driver_user.first_name,
        'approval_status': 'APPROVED',
        'message': body,
        'is_active': True,
    }
    Notification.objects.create(
        user=driver_user,
        title=title,
        message=body,
        notification_type=Notification.NotificationType.SYSTEM,
        data={'event': 'DRIVER_APPROVED', 'url': '/(tabs)'},
    )
    publish_centrifugo_event(channel, 'DRIVER_APPROVED', data)
    send_fcm_push_notification(
        user_id=driver_user.id,
        title=title,
        body=body,
        data={'event': 'DRIVER_APPROVED', 'url': '/(tabs)'},
        channel_id='offers_urgent_v2',
        priority='high',
    )
    return True


def notify_driver_rejected(driver_user, reason=''):
    """Notifies driver in DB + real-time + push that their onboarding request was rejected."""
    from apps.notifications.models import Notification
    clean_reason = str(reason or '').strip()
    title = "تحديث بخصوص طلب الانضمام"
    body = (
        f"تعذر قبول طلب انضمامك حالياً: {clean_reason}"
        if clean_reason
        else "تعذر قبول طلب انضمامك حالياً، يمكنك التواصل مع الدعم الفني لمزيد من التفاصيل."
    )
    channel = f"orders:driver_{driver_user.id}"
    data = {
        'driver_id': str(driver_user.id),
        'username': driver_user.username,
        'approval_status': 'REJECTED',
        'rejection_reason': clean_reason,
        'message': body,
        'is_active': False,
    }
    Notification.objects.create(
        user=driver_user,
        title=title,
        message=body,
        notification_type=Notification.NotificationType.SYSTEM,
        data={'event': 'DRIVER_REJECTED', 'reason': clean_reason},
    )
    publish_centrifugo_event(channel, 'DRIVER_REJECTED', data)
    send_fcm_push_notification(
        user_id=driver_user.id,
        title=title,
        body=body,
        data={'event': 'DRIVER_REJECTED', 'reason': clean_reason},
        channel_id='orders_urgent_v2',
        priority='high',
    )
    return True


def notify_driver_suspended(driver_user, suspension_type='INDEFINITE', reason='', suspended_until=None, pending_token=''):
    """Notifies driver in DB + real-time Centrifugo + push that their account was suspended or banned."""
    from apps.notifications.models import Notification

    clean_reason = str(reason or '').strip()
    until_iso = suspended_until.isoformat() if suspended_until else None

    if suspension_type == 'PERMANENT':
        title = 'تم تعطيل حساب الكابتن نهائياً'
        body = f'تم تعطيل حسابك نهائياً: {clean_reason}' if clean_reason else 'تم تعطيل حسابك نهائياً من قِبل الإدارة.'
    elif suspension_type == 'TEMPORARY':
        title = 'تم إيقاف حسابك مؤقتاً عن العمل'
        body = f'تم إيقاف حسابك مؤقتاً عن العمل: {clean_reason}' if clean_reason else 'تم إيقاف حسابك مؤقتاً عن العمل؛ يمكنك مراجعة المدة المتبقية داخل التطبيق.'
    else:
        title = 'تم إيقاف حسابك عن العمل مؤقتاً'
        body = f'تم إيقاف حسابك عن العمل لحين المراجعة: {clean_reason}' if clean_reason else 'تم إيقاف حسابك عن العمل لحين مراجعة الإدارة.'

    channel = f'orders:driver_{driver_user.id}'
    data = {
        'driver_id': str(driver_user.id),
        'username': driver_user.username,
        'suspension_type': suspension_type,
        'suspended_until': until_iso,
        'suspension_reason': clean_reason,
        'pending_token': pending_token or '',
        'message': body,
        'is_active': False,
    }
    Notification.objects.create(
        user=driver_user,
        title=title,
        message=body,
        notification_type=Notification.NotificationType.SYSTEM,
        data={'event': 'DRIVER_SUSPENDED', 'suspension_type': suspension_type, 'reason': clean_reason, 'suspended_until': until_iso},
    )
    publish_centrifugo_event(channel, 'DRIVER_SUSPENDED', data)
    send_fcm_push_notification_async(
        user_id=driver_user.id,
        title=title,
        body=body,
        data={'event': 'DRIVER_SUSPENDED', 'suspension_type': suspension_type, 'reason': clean_reason},
        channel_id='orders_urgent_v2',
        priority='high',
    )
    return True


def notify_driver_unsuspended(driver_user, auto=False, pending_cancelled=False):
    """Notifies driver that suspension has been lifted (manually or automatically upon expiry)."""
    from apps.notifications.models import Notification

    if pending_cancelled:
        title = 'تم إلغاء الإيقاف المجدول لحسابك'
        body = 'تم إلغاء قرار الإيقاف المجدول؛ يمكنك مواصلة العمل بشكل طبيعي.'
    elif auto:
        title = 'انتهت مدة الإيقاف وعاد حسابك للعمل'
        body = 'انتهت فترة الإيقاف المؤقت وعاد حسابك مفعّلاً لاستقبال الطلبات الآن.'
    else:
        title = 'تم رفع الإيقاف وإعادة تفعيل حسابك'
        body = 'تمت إعادة تفعيل حسابك من الإدارة؛ يمكنك الآن بدء العمل واستقبال الطلبات.'

    channel = f'orders:driver_{driver_user.id}'
    data = {
        'driver_id': str(driver_user.id),
        'username': driver_user.username,
        'suspension_type': 'NONE',
        'is_active': True,
        'message': body,
    }
    Notification.objects.create(
        user=driver_user,
        title=title,
        message=body,
        notification_type=Notification.NotificationType.SYSTEM,
        data={'event': 'DRIVER_UNSUSPENDED', 'url': '/(tabs)'},
    )
    publish_centrifugo_event(channel, 'DRIVER_UNSUSPENDED', data)
    send_fcm_push_notification_async(
        user_id=driver_user.id,
        title=title,
        body=body,
        data={'event': 'DRIVER_UNSUSPENDED', 'url': '/(tabs)'},
        channel_id='offers_urgent_v2',
        priority='high',
    )
    return True


def notify_supervisors_new_store_application(restaurant, owner):
    """Alerts supervisors in real time + via push when a store or home business applies."""
    from django.core.cache import cache
    from django.contrib.auth import get_user_model
    from django.db.models import Q
    from apps.notifications.models import Notification

    cache.delete('supervisor_stats:v1')
    try:
        from apps.deliveries.views_stores import invalidate_supervisor_stores_cache
        invalidate_supervisor_stores_cache()
    except Exception:
        pass

    User = get_user_model()
    owner_name = (owner.get_full_name() or owner.username).strip()
    kind_display = restaurant.get_business_kind_display()
    first_zone = restaurant.delivery_zones.filter(is_active=True).first()
    zone_name = first_zone.name if first_zone else ''

    payload = {
        'store_id': str(restaurant.id),
        'store_name': restaurant.name,
        'business_kind': restaurant.business_kind,
        'business_kind_display': kind_display,
        'owner_name': owner_name,
        'owner_phone': getattr(owner, 'phone_number', '') or '',
        'zone_name': zone_name,
        'store_type': restaurant.store_type,
    }
    publish_centrifugo_event('supervisor:operations', 'STORE_REGISTERED', payload)

    icon = '🏠' if restaurant.business_kind == 'HOME_BASED' else '🏪'
    title = f"طلب انضمام {kind_display} جديد {icon}"
    body = f"تقدّم {owner_name} بطلب تسجيل «{restaurant.name}» ({kind_display}) وبانتظار مراجعتك واعتمادك."
    sup_ids = list(
        User.objects.filter(is_active=True)
        .filter(
            Q(role__in=['SUPERVISOR', 'OPS_MANAGER', 'ADMIN'])
            | Q(is_staff=True)
            | Q(is_superuser=True)
        )
        .values_list('id', flat=True)
    )
    if sup_ids:
        Notification.objects.bulk_create([
            Notification(
                user_id=sid,
                title=title,
                message=body,
                notification_type=Notification.NotificationType.SYSTEM,
                data={
                    'event': 'STORE_REGISTERED',
                    'store_id': str(restaurant.id),
                    'business_kind': restaurant.business_kind,
                    'url': '/?tab=store_applications',
                },
            )
            for sid in sup_ids
        ])
    send_fcm_to_supervisors(
        title=title,
        body=body,
        data={
            'event': 'STORE_REGISTERED',
            'store_id': str(restaurant.id),
            'business_kind': restaurant.business_kind,
            'url': '/?tab=store_applications',
        },
        channel_id='general_alerts_v2',
        priority='high',
    )
    return True


def notify_merchant_approved(restaurant):
    """Notifies merchant owner via DB, Centrifugo, and FCM when their store is approved and activated."""
    from apps.notifications.models import Notification

    owner = restaurant.owner
    title = "تم قبول وتفعيل متجرك بنجاح 🎉"
    body = f"تهانينا! تمت مراجعة واعتماد «{restaurant.name}» بنجاح، يمكنك الآن دخول لوحة التاجر وإضافة منتجاتك."
    channel = f"orders:merchant_{owner.id}"
    data = {
        'store_id': str(restaurant.id),
        'store_name': restaurant.name,
        'business_kind': restaurant.business_kind,
        'approval_status': 'APPROVED',
        'is_active': True,
        'commission_rate': float(restaurant.commission_rate) if restaurant.commission_rate is not None else None,
        'message': body,
    }
    Notification.objects.create(
        user=owner,
        title=title,
        message=body,
        notification_type=Notification.NotificationType.SYSTEM,
        data={'event': 'STORE_APPROVED', 'store_id': str(restaurant.id), 'url': '/'},
    )
    publish_centrifugo_event(channel, 'STORE_APPROVED', data)
    send_fcm_push_notification(
        user_id=owner.id,
        title=title,
        body=body,
        data={'event': 'STORE_APPROVED', 'store_id': str(restaurant.id), 'url': '/'},
        channel_id='orders_urgent_v2',
        priority='high',
    )
    return True


def notify_merchant_rejected(restaurant, reason=''):
    """Notifies merchant owner via DB, Centrifugo, and FCM when their store application is rejected."""
    from apps.notifications.models import Notification

    owner = restaurant.owner
    clean_reason = str(reason or '').strip()
    title = "تحديث بخصوص طلب انضمام المتجر"
    body = (
        f"تعذر قبول طلب انضمام «{restaurant.name}» حالياً: {clean_reason}"
        if clean_reason
        else f"تعذر قبول طلب انضمام «{restaurant.name}» حالياً، يرجى التواصل مع الدعم الفني لمزيد من التفاصيل."
    )
    channel = f"orders:merchant_{owner.id}"
    data = {
        'store_id': str(restaurant.id),
        'store_name': restaurant.name,
        'business_kind': restaurant.business_kind,
        'approval_status': 'REJECTED',
        'rejection_reason': clean_reason,
        'is_active': False,
        'message': body,
    }
    Notification.objects.create(
        user=owner,
        title=title,
        message=body,
        notification_type=Notification.NotificationType.SYSTEM,
        data={'event': 'STORE_REJECTED', 'store_id': str(restaurant.id), 'reason': clean_reason},
    )
    publish_centrifugo_event(channel, 'STORE_REJECTED', data)
    send_fcm_push_notification(
        user_id=owner.id,
        title=title,
        body=body,
        data={'event': 'STORE_REJECTED', 'store_id': str(restaurant.id), 'reason': clean_reason},
        channel_id='orders_urgent_v2',
        priority='high',
    )
    return True

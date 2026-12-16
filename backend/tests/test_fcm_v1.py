import json
from unittest.mock import MagicMock, patch
import pytest
from django.core.cache import cache
from apps.notifications.models import DevicePushToken
from apps.accounts.models import User


@pytest.mark.django_db
class TestFcmHttpV1:
    def test_service_account_mints_real_google_oauth_token(self):
        from apps.notifications.services import _get_fcm_v1_auth

        cache.delete('fcm:v1:access_token')
        project_id, bearer = _get_fcm_v1_auth()
        assert project_id == 'hatly-2921e'
        assert isinstance(bearer, str) and len(bearer) > 20

    def test_send_fcm_v1_formats_string_data_and_deactivates_unregistered(self):
        from apps.notifications.services import send_fcm_push_notification

        user = User.objects.create_user(username='fcm_v1_tester', password='secret', role=User.Roles.DRIVER)
        DevicePushToken.objects.create(user=user, token='fcm-native-valid-tok', platform='android')
        DevicePushToken.objects.create(user=user, token='fcm-native-dead-tok', platform='android')

        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.text = '{"name":"projects/hatly-2921e/messages/123"}'

        dead_resp = MagicMock()
        dead_resp.status_code = 404
        dead_resp.text = '{"error":{"code":404,"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}'

        calls = []

        def fake_post(url, json=None, headers=None, timeout=None):
            calls.append((url, json, headers))
            if json['message']['token'] == 'fcm-native-dead-tok':
                return dead_resp
            return ok_resp

        with patch('apps.notifications.services._get_fcm_v1_auth', return_value=('hatly-2921e', 'ya29.test_bearer')), \
             patch('apps.notifications.services._centrifugo_session.post', side_effect=fake_post):
            sent = send_fcm_push_notification(
                user_id=user.id,
                title='عرض توصيل جديد',
                body='طلب جديد بقيمة 125.5 ج.م',
                data={'order_id': 42, 'nested': {'a': 1}, 'urgent': True},
                channel_id='offers_urgent',
                priority='high',
            )

        assert sent is True
        assert len(calls) == 2
        url, payload, headers = calls[0]
        assert url == 'https://fcm.googleapis.com/v1/projects/hatly-2921e/messages:send'
        assert headers['Authorization'] == 'Bearer ya29.test_bearer'
        msg = payload['message']
        assert msg['data']['order_id'] == '42'
        assert msg['data']['urgent'] == 'true'
        assert json.loads(msg['data']['nested']) == {'a': 1}
        assert msg['android']['priority'] == 'HIGH'
        assert msg['android']['notification']['channel_id'] == 'offers_urgent'
        assert msg['webpush']['headers']['Urgency'] == 'high'
        assert msg['webpush']['notification']['dir'] == 'rtl'
        assert msg['webpush']['notification']['lang'] == 'ar'

        assert DevicePushToken.objects.get(token='fcm-native-valid-tok').is_active is True
        assert DevicePushToken.objects.get(token='fcm-native-dead-tok').is_active is False

    def test_web_config_endpoint_and_long_web_token_registration(self):
        from django.test import override_settings
        from rest_framework.test import APIClient

        client = APIClient()
        with override_settings(FCM_WEB_VAPID_KEY=''):
            res = client.get('/api/v1/notifications/web-config/')
            assert res.status_code == 200
            body = res.json()
            assert body['enabled'] is False
            assert body['config']['projectId'] == 'hatly-2921e'
            assert body['config']['appId'] == '1:925972697036:web:826d74331cadead9a51769'

        with override_settings(FCM_WEB_VAPID_KEY='BN_TEST_VAPID_PUBLIC_KEY'):
            res = client.get('/api/v1/notifications/web-config/')
            assert res.status_code == 200
            body = res.json()
            assert body['enabled'] is True
            assert body['vapid_key'] == 'BN_TEST_VAPID_PUBLIC_KEY'

        user = User.objects.create_user(username='fcm_web_tester', password='secret', role=User.Roles.CUSTOMER)
        client.force_authenticate(user=user)
        long_token = 'fcm-web-' + ('a' * 320)
        reg = client.post('/api/v1/notifications/register-device/', {
            'token': long_token,
            'platform': 'web',
            'device_name': 'Chrome Web',
        }, format='json')
        assert reg.status_code == 200
        assert reg.json()['platform'] == 'web'
        assert DevicePushToken.objects.get(token=long_token).user_id == user.id

    def test_data_only_urgent_offer_for_android_keeps_webpush_for_web(self):
        from apps.notifications.services import send_fcm_push_notification

        user = User.objects.create_user(username='fcm_data_only_driver', password='secret', role=User.Roles.DRIVER)
        DevicePushToken.objects.create(user=user, token='android-driver-fcm-tok', platform='android')
        DevicePushToken.objects.create(user=user, token='web-driver-fcm-tok', platform='web')

        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.text = '{"name":"projects/hatly-2921e/messages/999"}'

        captured = {}

        def fake_post(url, json=None, headers=None, timeout=None):
            tok = json['message']['token']
            captured[tok] = json['message']
            return ok_resp

        with patch('apps.notifications.services._get_fcm_v1_auth', return_value=('hatly-2921e', 'ya29.test_bearer')), \
             patch('apps.notifications.services._centrifugo_session.post', side_effect=fake_post):
            sent = send_fcm_push_notification(
                user_id=user.id,
                title='طلب توصيل جديد #771',
                body='شاورما • أرباحك 45 ج.م',
                data={'event': 'NEW_DELIVERY_OFFER', 'offer_kind': 'delivery', 'offer_id': 'off-771'},
                category_id='OFFER_ACTIONS',
                channel_id='offers_urgent',
                priority='high',
                data_only=True,
                ttl_seconds=60,
            )

        assert sent is True
        android_msg = captured['android-driver-fcm-tok']
        assert 'notification' not in android_msg
        assert 'notification' not in android_msg['android']
        assert android_msg['android']['priority'] == 'HIGH'
        assert android_msg['android']['ttl'] == '60s'
        assert android_msg['data']['title'] == 'طلب توصيل جديد #771'
        assert android_msg['data']['body'] == 'شاورما • أرباحك 45 ج.م'
        assert android_msg['data']['channel_id'] == 'offers_urgent'
        assert android_msg['data']['urgent'] == 'true'

        web_msg = captured['web-driver-fcm-tok']
        assert 'notification' in web_msg
        assert 'webpush' in web_msg
        assert web_msg['webpush']['notification']['title'] == 'طلب توصيل جديد #771'

    def test_order_signals_dispatch_fcm_to_customer_and_merchant(self, customer_user, restaurant, customer_address):
        from apps.orders.models import Order

        merchant_user = restaurant.owner
        DevicePushToken.objects.create(user=customer_user, token='cust-android-tok', platform='android')
        DevicePushToken.objects.create(user=merchant_user, token='merch-web-tok', platform='web')

        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.text = '{"name":"projects/hatly-2921e/messages/321"}'

        sent_payloads = []

        def fake_post(url, json=None, headers=None, timeout=None):
            sent_payloads.append(json['message'])
            return ok_resp

        with patch('apps.notifications.services._get_fcm_v1_auth', return_value=('hatly-2921e', 'ya29.test_bearer')), \
             patch('apps.notifications.services._centrifugo_session.post', side_effect=fake_post):
            order = Order.objects.create(
                customer=customer_user,
                restaurant=restaurant,
                delivery_address=customer_address,
                subtotal=100.00,
                delivery_fee=15.00,
                total_amount=115.00,
                status=Order.Status.PENDING,
            )
            order.transition_to(Order.Status.CONFIRMED)

        tokens_sent = [p['token'] for p in sent_payloads]
        assert 'cust-android-tok' in tokens_sent
        assert 'merch-web-tok' in tokens_sent
        cust_events = [p['data'].get('status') for p in sent_payloads if p['token'] == 'cust-android-tok']
        assert 'PENDING' in cust_events
        assert 'CONFIRMED' in cust_events
        merch_events = [p['data'].get('event') for p in sent_payloads if p['token'] == 'merch-web-tok']
        assert 'NEW_ORDER' in merch_events

    def test_support_and_supervisor_fcm_dispatch(self, customer_user):
        from apps.support.models import SupportTicket, TicketMessage
        from apps.support.services import broadcast_ticket_event, broadcast_ticket_message

        sup_user = User.objects.create_user(username='sup_fcm_tester', password='secret', role=User.Roles.SUPERVISOR)
        DevicePushToken.objects.create(user=sup_user, token='sup-web-tok', platform='web')
        DevicePushToken.objects.create(user=customer_user, token='cust-fcm-support-tok', platform='android')

        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.text = '{"name":"projects/hatly-2921e/messages/654"}'

        sent_payloads = []

        def fake_post(url, json=None, headers=None, timeout=None):
            sent_payloads.append(json['message'])
            return ok_resp

        ticket = SupportTicket.objects.create(
            user=customer_user,
            user_role='CUSTOMER',
            subject='مشكلة في الطلب',
        )
        initial_msg = TicketMessage.objects.create(
            ticket=ticket,
            sender=customer_user,
            message_text='الطلب متأخر',
        )
        staff_reply = TicketMessage.objects.create(
            ticket=ticket,
            sender=sup_user,
            message_text='تم التواصل مع الكابتن وسيصلك خلال دقائق',
        )

        with patch('apps.notifications.services._get_fcm_v1_auth', return_value=('hatly-2921e', 'ya29.test_bearer')), \
             patch('apps.notifications.services._centrifugo_session.post', side_effect=fake_post), \
             patch('apps.notifications.services.publish_centrifugo_event', return_value=True), \
             patch('apps.support.services.publish_centrifugo_event', return_value=True):
            broadcast_ticket_event(ticket, 'ticket_created')
            broadcast_ticket_message(initial_msg)
            broadcast_ticket_message(staff_reply)

        sup_pushes = [p for p in sent_payloads if p['token'] == 'sup-web-tok']
        cust_pushes = [p for p in sent_payloads if p['token'] == 'cust-fcm-support-tok']
        assert len(sup_pushes) == 1  # No duplicate push from initial_msg on ticket creation
        assert sup_pushes[0]['data']['event'] == 'SUPPORT_TICKET_CREATED'
        assert len(cust_pushes) == 1
        assert cust_pushes[0]['data']['event'] == 'SUPPORT_NEW_MESSAGE'

    def test_fcm_v1_validate_only_dry_run_against_google(self):
        import requests
        from apps.notifications.services import _get_fcm_v1_auth

        project_id, bearer = _get_fcm_v1_auth()
        assert project_id == 'hatly-2921e'
        resp = requests.post(
            f'https://fcm.googleapis.com/v1/projects/{project_id}/messages:send',
            headers={'Authorization': f'Bearer {bearer}', 'Content-Type': 'application/json'},
            json={
                'validate_only': True,
                'message': {
                    'topic': 'hatly_healthcheck',
                    'notification': {'title': 'Ping', 'body': 'Check'},
                },
            },
            timeout=10,
        )
        assert resp.status_code == 200
        assert 'projects/hatly-2921e/messages/' in resp.json().get('name', '')

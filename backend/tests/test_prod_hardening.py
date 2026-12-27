import uuid
from decimal import Decimal
from unittest.mock import MagicMock, patch

import pytest
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from rest_framework.test import APIClient

from apps.accounts.models import Address, User
from apps.orders.models import Order, OrderReturn
from apps.payments.models import Currency
from apps.restaurants.models import Restaurant
from apps.support.models import SupportTicket
from apps.support.services import build_support_attachment_url, sign_support_media_key


@pytest.fixture
def hardening_env(db):
    cache.clear()
    tag = uuid.uuid4().hex[:6]
    curr, _ = Currency.objects.get_or_create(
        code='EGP', defaults={'name': 'جنيه مصري', 'symbol': 'ج.م', 'is_active': True}
    )
    sup = User.objects.create_user(
        username=f'sup_h_{tag}', password='pw', role=User.Roles.SUPERVISOR, is_staff=True
    )
    merchant = User.objects.create_user(
        username=f'mer_h_{tag}', password='pw', role=User.Roles.MERCHANT
    )
    cust = User.objects.create_user(
        username=f'cus_h_{tag}',
        password='pw',
        role=User.Roles.CUSTOMER,
        phone_number=f'010{uuid.uuid4().int % 100000000:08d}',
    )
    store = Restaurant.objects.create(
        owner=merchant,
        name=f'متجر اختبار {tag}',
        currency=curr,
        latitude=30.1498,
        longitude=31.6307,
        delivery_fee=Decimal('20.00'),
        delivery_mode=Restaurant.DeliveryMode.PLATFORM_MANAGED,
        estimated_prep_time_minutes=20,
    )
    addr = Address.objects.create(
        user=cust, title='Home', street='Test St', latitude=30.155, longitude=31.635
    )
    order = Order.objects.create(
        customer=cust,
        restaurant=store,
        delivery_address=addr,
        delivery_address_snapshot={'street': addr.street, 'latitude': addr.latitude, 'longitude': addr.longitude},
        currency=curr.code,
        status=Order.Status.PENDING,
        payment_method=Order.PaymentMethod.COD,
        subtotal=Decimal('100.00'),
        delivery_fee=Decimal('0.00'),
        total_amount=Decimal('100.00'),
        prep_time_minutes=20,
    )
    ticket = SupportTicket.objects.create(
        user=cust,
        user_role='CUSTOMER',
        order=order,
        category=SupportTicket.Category.ORDER_ISSUE,
        subject='Test refund cap',
    )
    return {'sup': sup, 'merchant': merchant, 'cust': cust, 'store': store, 'order': order, 'ticket': ticket}


@pytest.mark.django_db
def test_cumulative_partial_refund_cap(hardening_env):
    env = hardening_env
    order = env['order']
    order.status = Order.Status.DELIVERED
    order.save(update_fields=['status'])

    c = APIClient()
    c.force_authenticate(user=env['sup'])

    # First partial refund: 70 / 100 -> allowed (201)
    r1 = c.post(
        f"/api/v1/support/tickets/{env['ticket'].id}/create-return/",
        {'return_type': 'REFUND_ONLY', 'liability': 'PLATFORM', 'refund_amount': '70.00', 'reason': 'First'},
        format='json',
    )
    assert r1.status_code == 201, r1.data

    # Second partial refund via support ticket: 70 / 100 -> blocked (400)
    r2 = c.post(
        f"/api/v1/support/tickets/{env['ticket'].id}/create-return/",
        {'return_type': 'REFUND_ONLY', 'liability': 'PLATFORM', 'refund_amount': '70.00', 'reason': 'Too much'},
        format='json',
    )
    assert r2.status_code == 400, r2.data

    # Second partial refund via supervisor order endpoint: 40 / 100 -> blocked (400)
    r3 = c.post(
        f"/api/v1/supervisor/orders/{order.id}/create-return/",
        {'return_type': 'REFUND_ONLY', 'liability': 'PLATFORM', 'refund_amount': '40.00', 'reason': 'Still too much'},
        format='json',
    )
    assert r3.status_code == 400, r3.data

    # A REJECTED return does not count toward the remaining 30 cap
    OrderReturn.objects.create(
        order=order,
        customer=env['cust'],
        restaurant=env['store'],
        return_type=OrderReturn.ReturnType.REFUND_ONLY,
        liability=OrderReturn.Liability.PLATFORM,
        refund_amount=Decimal('50.00'),
        status=OrderReturn.Status.REJECTED,
        reason='Rejected earlier',
    )

    # Exact remaining 30 / 100 -> allowed (201)
    r4 = c.post(
        f"/api/v1/supervisor/orders/{order.id}/create-return/",
        {'return_type': 'REFUND_ONLY', 'liability': 'PLATFORM', 'refund_amount': '30.00', 'reason': 'Remaining'},
        format='json',
    )
    assert r4.status_code == 201, r4.data


@pytest.mark.django_db
def test_dispatch_double_fire_guard_and_failure_alert(hardening_env):
    env = hardening_env
    order = env['order']

    c = APIClient()
    c.force_authenticate(user=env['merchant'])

    mock_client = MagicMock()
    with patch('core.inngest_client.inngest_client', mock_client):
        r1 = c.patch(
            f"/api/v1/merchant/orders/{order.id}/status/",
            {'status': 'CONFIRMED'},
            format='json',
        )
        assert r1.status_code == 200, r1.data
        r2 = c.patch(
            f"/api/v1/merchant/orders/{order.id}/status/",
            {'status': 'PREPARING'},
            format='json',
        )
        assert r2.status_code == 200, r2.data
        assert mock_client.send_sync.call_count == 1
        sent_event = mock_client.send_sync.call_args[0][0]
        assert sent_event.id == f"order-prep-{order.id}"

    # Failure clears cache lock and publishes DISPATCH_FAILED_ALERT
    cache.clear()
    order.status = Order.Status.PENDING
    order.save(update_fields=['status'])
    failing_client = MagicMock()
    failing_client.send_sync.side_effect = RuntimeError('inngest down')
    with patch('core.inngest_client.inngest_client', failing_client), \
         patch('apps.orders.views.publish_centrifugo_event') as mock_pub:
        r3 = c.patch(
            f"/api/v1/merchant/orders/{order.id}/status/",
            {'status': 'CONFIRMED'},
            format='json',
        )
        assert r3.status_code == 200
        assert cache.get(f"dispatch_scheduled:{order.id}") is None
        alert_calls = [
            call for call in mock_pub.call_args_list
            if call.args[:2] == ('supervisor:operations', 'DISPATCH_FAILED_ALERT')
            or (call.kwargs.get('channel') == 'supervisor:operations' and call.kwargs.get('event_type') == 'DISPATCH_FAILED_ALERT')
        ]
        assert len(alert_calls) == 1


@pytest.mark.django_db
def test_support_media_proxy_auth_and_signatures(hardening_env):
    env = hardening_env
    anon = APIClient()
    auth = APIClient()
    auth.force_authenticate(user=env['cust'])

    private_key = f"support/hardening_{uuid.uuid4().hex[:8]}.txt"
    default_storage.save(private_key, ContentFile(b'secret-attachment'))
    try:
        # Anonymous unsigned private prefix -> 403
        assert anon.get(f"/api/v1/support/media/{private_key}").status_code == 403
        assert anon.get("/api/v1/support/media/deliveries/proof_missing.jpg").status_code == 403
        assert anon.get(f"/api/v1/support/media/{private_key}?sig=badbadbad").status_code == 403

        # Signed URL -> 200 + private cache header
        sig = sign_support_media_key(private_key)
        r_sig = anon.get(f"/api/v1/support/media/{private_key}?sig={sig}")
        assert r_sig.status_code == 200
        assert 'private' in r_sig.get('Cache-Control', '')

        # Helper attaches matching signature
        fake_att = MagicMock()
        fake_att.name = private_key
        signed_url = build_support_attachment_url(fake_att)
        assert f"?sig={sig}" in signed_url

        # Authenticated user -> 200
        assert auth.get(f"/api/v1/support/media/{private_key}").status_code == 200

        # Public catalog prefix -> NOT 403 (404 because file doesn't exist)
        assert anon.get("/api/v1/support/media/restaurants/nonexistent.png").status_code == 404

        # Path traversal -> 404
        assert anon.get("/api/v1/support/media/support/../secret.env").status_code == 404
    finally:
        if default_storage.exists(private_key):
            default_storage.delete(private_key)


@pytest.mark.django_db
def test_gps_role_accuracy_jump_and_batch_privacy(hardening_env):
    from apps.deliveries.models import DeliveryTrip, DriverProfile

    env = hardening_env
    # Non-driver blocked with 403
    c_cust = APIClient()
    c_cust.force_authenticate(user=env['cust'])
    assert c_cust.post('/api/v1/driver/gps/', {'latitude': 30.05, 'longitude': 31.23}, format='json').status_code == 403

    drv = User.objects.create_user(
        username=f"drv_h_{uuid.uuid4().hex[:6]}",
        password='pw',
        role=User.Roles.DRIVER,
        phone_number=f"012{uuid.uuid4().int % 100000000:08d}",
    )
    DriverProfile.objects.create(user=drv, is_online=True, approval_status=DriverProfile.ApprovalStatus.APPROVED)

    o1 = env['order']
    o2 = Order.objects.create(
        customer=env['cust'],
        restaurant=env['store'],
        delivery_address=o1.delivery_address,
        delivery_address_snapshot=o1.delivery_address_snapshot,
        currency=o1.currency,
        status=Order.Status.PREPARING,
        payment_method=Order.PaymentMethod.COD,
        subtotal=Decimal('80.00'),
        delivery_fee=Decimal('0.00'),
        total_amount=Decimal('80.00'),
    )
    DeliveryTrip.objects.create(order=o1, driver=drv, status=DeliveryTrip.Status.PICKED_UP, delivery_sequence=1)
    DeliveryTrip.objects.create(order=o2, driver=drv, status=DeliveryTrip.Status.PICKED_UP, delivery_sequence=2)

    c_drv = APIClient()
    c_drv.force_authenticate(user=drv)

    # Low accuracy (>120m) ignored
    cache.clear()
    r_acc = c_drv.post('/api/v1/driver/gps/', {'latitude': 30.05, 'longitude': 31.23, 'accuracy': 250.0}, format='json')
    assert r_acc.status_code == 200
    assert r_acc.data['status'] == 'ignored_low_accuracy'

    # Valid fix broadcasts live coords to Stop 1 and privacy-masked heartbeat to Stop 2
    cache.clear()
    with patch('apps.deliveries.services.publish_centrifugo_event') as mock_pub, \
         patch('apps.deliveries.services.get_redis_client', return_value=None):
        r_ok = c_drv.post('/api/v1/driver/gps/', {'latitude': 30.05, 'longitude': 31.23, 'accuracy': 12.0}, format='json')
        assert r_ok.status_code == 200
        assert r_ok.data['status'] == 'ok'

        o1_calls = [k.kwargs.get('data') for k in mock_pub.call_args_list if k.kwargs.get('channel') == f"orders:order_{o1.id}"]
        o2_calls = [k.kwargs.get('data') for k in mock_pub.call_args_list if k.kwargs.get('channel') == f"orders:order_{o2.id}"]
        assert len(o1_calls) == 1 and o1_calls[0]['location_hidden'] is False and o1_calls[0]['latitude'] == 30.05
        assert len(o2_calls) == 1 and o2_calls[0]['location_hidden'] is True and 'latitude' not in o2_calls[0]


def test_cairo_rush_hour_multiplier():
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from apps.deliveries.osrm_service import get_cairo_traffic_multiplier

    tz = ZoneInfo('Africa/Cairo')
    assert get_cairo_traffic_multiplier(datetime(2026, 12, 27, 9, 0, tzinfo=tz)) == 1.35   # Sunday morning
    assert get_cairo_traffic_multiplier(datetime(2026, 12, 28, 15, 30, tzinfo=tz)) == 1.45  # Monday afternoon
    assert get_cairo_traffic_multiplier(datetime(2026, 12, 24, 21, 0, tzinfo=tz)) == 1.30   # Thursday evening
    assert get_cairo_traffic_multiplier(datetime(2026, 12, 28, 3, 0, tzinfo=tz)) == 1.10    # Late night


@pytest.mark.django_db
def test_geocode_search_ranks_area_above_distant_poi(hardening_env):
    from apps.restaurants.models import DeliveryZone

    zone = DeliveryZone.objects.create(
        name='اكتوبر وزايد',
        city='الجيزة',
        currency=hardening_env['store'].currency,
        is_active=True,
        polygon_coordinates=[
            [30.00, 30.98],
            [30.06, 30.98],
            [30.06, 31.06],
            [30.00, 31.06],
        ],
    )
    assert zone.is_active is True

    fake_hits = [
        {'display_name': 'مطعم التكية، المعادى', 'lat': 30.0238, 'lng': 31.0214, 'source': 'overture_poi'},
        {'display_name': 'المعادي، القاهرة', 'lat': 29.9742, 'lng': 31.2384, 'source': 'overture_poi'},
        {'display_name': 'المعادي الجديدة', 'lat': 29.9698, 'lng': 31.2695, 'source': 'egypt_osm'},
    ]
    c = APIClient()
    with patch('apps.accounts.meili_places.search_places_meilisearch', return_value=fake_hits):
        r = c.get('/api/v1/auth/geocode-search/?q=%D8%A7%D9%84%D9%85%D8%B9%D8%A7%D8%AF%D9%8A')
    assert r.status_code == 200
    labels = [x['display_name'] for x in r.data['results']]
    assert labels[0] == 'المعادي، القاهرة', labels
    assert labels[-1] == 'مطعم التكية، المعادى', labels

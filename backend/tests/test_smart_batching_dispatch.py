import datetime
import uuid
from decimal import Decimal
import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.accounts.models import Address, PlatformSetting, User
from apps.deliveries.batching import (
    evaluate_batch_compatibility,
    get_effective_dispatch_settings,
    sync_driver_busy_flag,
)
from apps.deliveries.dispatch import (
    accept_delivery_offer,
    broadcast_delivery_offers,
    find_candidate_drivers,
)
from apps.deliveries.models import DeliveryBatch, DeliveryOffer, DeliveryTrip, DriverProfile, SupervisorActionLog
from apps.orders.models import Order
from apps.orders.serializers import OrderDetailSerializer
from apps.payments.models import Currency
from apps.restaurants.models import Restaurant


@pytest.fixture
def setup_batch_env(db):
    cache.clear()
    ps = PlatformSetting.get_settings()
    ps.dispatch_mode = PlatformSetting.DispatchMode.SINGLE
    ps.batch_scope = PlatformSetting.BatchScope.NEARBY_STORES
    ps.max_orders_per_driver = 2
    ps.max_pickup_distance_km = 1.0
    ps.max_detour_km = 4.0
    ps.max_detour_minutes = 15
    ps.max_prep_gap_minutes = 15
    ps.extra_drop_bonus = Decimal('12.00')
    ps.allow_supervisor_multi_assign = True
    ps.auto_batch_on_surge = False
    ps.cod_max_ceiling = Decimal('500.00')
    ps.save()

    curr, _ = Currency.objects.get_or_create(code='EGP', defaults={'name': 'جنيه مصري', 'symbol': 'ج.م', 'is_active': True})
    tag = uuid.uuid4().hex[:6]

    sup = User.objects.create_user(username=f'sup_{tag}', password='pw', role=User.Roles.SUPERVISOR, is_staff=True)
    adm = User.objects.create_user(username=f'adm_{tag}', password='pw', role=User.Roles.ADMIN, is_staff=True, is_superuser=True)
    merchant = User.objects.create_user(username=f'mer_{tag}', password='pw', role=User.Roles.MERCHANT)
    cust1 = User.objects.create_user(username=f'c1_{tag}', password='pw', role=User.Roles.CUSTOMER, phone_number=f'010{uuid.uuid4().int % 100000000:08d}')
    cust2 = User.objects.create_user(username=f'c2_{tag}', password='pw', role=User.Roles.CUSTOMER, phone_number=f'011{uuid.uuid4().int % 100000000:08d}')
    drv = User.objects.create_user(username=f'drv_{tag}', password='pw', role=User.Roles.DRIVER, phone_number=f'012{uuid.uuid4().int % 100000000:08d}')
    drv_prof = DriverProfile.objects.create(
        user=drv,
        is_online=True,
        is_busy=False,
        current_latitude=30.1496,
        current_longitude=31.6305,
        cash_in_hand=Decimal('0.00'),
        approval_status=DriverProfile.ApprovalStatus.APPROVED,
    )

    store_a = Restaurant.objects.create(
        owner=merchant,
        name='متجر أ',
        currency=curr,
        latitude=30.1498,
        longitude=31.6307,
        delivery_fee=Decimal('20.00'),
        estimated_prep_time_minutes=20,
    )
    store_b = Restaurant.objects.create(
        owner=merchant,
        name='متجر ب القريب',
        currency=curr,
        latitude=30.1510,
        longitude=31.6315,  # ~150m away from store A
        delivery_fee=Decimal('20.00'),
        estimated_prep_time_minutes=20,
    )
    addr1 = Address.objects.create(
        user=cust1, title='البيت 1', street='شارع 1 السري', latitude=30.1580, longitude=31.6350
    )
    addr2 = Address.objects.create(
        user=cust2, title='البيت 2', street='شارع 2 القريب', latitude=30.1605, longitude=31.6365
    )

    def make_order(cust, store, addr, total='100.00', payment=Order.PaymentMethod.COD, large=False):
        return Order.objects.create(
            customer=cust,
            restaurant=store,
            delivery_address=addr,
            delivery_address_snapshot={'street': addr.street, 'latitude': addr.latitude, 'longitude': addr.longitude},
            currency=curr.code,
            status=Order.Status.PREPARING,
            payment_method=payment,
            subtotal=Decimal(total),
            delivery_fee=Decimal('20.00'),
            total_amount=Decimal(total),
            is_large_order=large,
        )

    return {
        'ps': ps,
        'sup': sup,
        'adm': adm,
        'cust1': cust1,
        'cust2': cust2,
        'drv': drv,
        'drv_prof': drv_prof,
        'store_a': store_a,
        'store_b': store_b,
        'addr1': addr1,
        'addr2': addr2,
        'make_order': make_order,
    }


@pytest.mark.django_db
def test_dispatch_settings_permissions_and_audit(setup_batch_env):
    env = setup_batch_env
    # Customer & Driver blocked
    for user in (env['cust1'], env['drv']):
        c = APIClient()
        c.force_authenticate(user=user)
        assert c.get('/api/v1/supervisor/dispatch/settings/').status_code == status.HTTP_403_FORBIDDEN
        assert c.patch('/api/v1/supervisor/dispatch/settings/', {'dispatch_mode': 'SMART_BATCH'}, format='json').status_code == status.HTTP_403_FORBIDDEN

    # Supervisor allowed to read & update
    c_sup = APIClient()
    c_sup.force_authenticate(user=env['sup'])
    r_get = c_sup.get('/api/v1/supervisor/dispatch/settings/')
    assert r_get.status_code == 200
    assert r_get.data['dispatch_mode'] == 'SINGLE'

    r_patch = c_sup.patch(
        '/api/v1/supervisor/dispatch/settings/',
        {'dispatch_mode': 'SMART_BATCH', 'batch_scope': 'SAME_STORE', 'max_orders_per_driver': 3, 'extra_drop_bonus': '15.00'},
        format='json',
    )
    assert r_patch.status_code == 200
    assert r_patch.data['dispatch_mode'] == 'SMART_BATCH'
    assert r_patch.data['batch_scope'] == 'SAME_STORE'
    assert r_patch.data['max_orders_per_driver'] == 3
    assert r_patch.data['extra_drop_bonus'] == '15.00'
    assert SupervisorActionLog.objects.filter(action_type=SupervisorActionLog.ActionType.DISPATCH_SETTINGS_UPDATED).exists()

    # Validation checks
    assert c_sup.patch('/api/v1/supervisor/dispatch/settings/', {'dispatch_mode': 'INVALID'}, format='json').status_code == 400
    assert c_sup.patch('/api/v1/supervisor/dispatch/settings/', {'extra_drop_bonus': '-5'}, format='json').status_code == 400

    # Admin also allowed
    c_adm = APIClient()
    c_adm.force_authenticate(user=env['adm'])
    r_adm = c_adm.patch('/api/v1/supervisor/dispatch/settings/', {'dispatch_mode': 'MANUAL_ONLY'}, format='json')
    assert r_adm.status_code == 200
    assert r_adm.data['dispatch_mode'] == 'MANUAL_ONLY'


@pytest.mark.django_db
def test_single_manual_and_smart_batch_modes(setup_batch_env):
    env = setup_batch_env
    o1 = env['make_order'](env['cust1'], env['store_a'], env['addr1'], total='100.00')
    o2 = env['make_order'](env['cust2'], env['store_a'], env['addr2'], total='100.00')
    o_b = env['make_order'](env['cust2'], env['store_b'], env['addr2'], total='100.00')
    o_large = env['make_order'](env['cust2'], env['store_a'], env['addr2'], total='100.00', large=True)

    # 1. MANUAL_ONLY returns no auto candidates
    env['ps'].dispatch_mode = PlatformSetting.DispatchMode.MANUAL_ONLY
    env['ps'].save()
    assert find_candidate_drivers(o1, radius_km=5.0) == []

    # 2. SINGLE mode blocks busy driver with 1 active trip
    env['ps'].dispatch_mode = PlatformSetting.DispatchMode.SINGLE
    env['ps'].save()
    t1 = DeliveryTrip.objects.create(order=o1, driver=env['drv'], status=DeliveryTrip.Status.ACCEPTED, accepted_at=timezone.now())
    sync_driver_busy_flag(env['drv'])
    env['drv_prof'].refresh_from_db()
    assert env['drv_prof'].is_busy is True
    assert find_candidate_drivers(o2, radius_km=5.0) == []

    # 3. SMART_BATCH + SAME_STORE allows o2 (same store), rejects o_b (other store), rejects o_large
    env['ps'].dispatch_mode = PlatformSetting.DispatchMode.SMART_BATCH
    env['ps'].batch_scope = PlatformSetting.BatchScope.SAME_STORE
    env['ps'].max_orders_per_driver = 2
    env['ps'].save()
    sync_driver_busy_flag(env['drv'])
    env['drv_prof'].refresh_from_db()
    assert env['drv_prof'].is_busy is False

    cands, meta = find_candidate_drivers(o2, radius_km=5.0, return_addon_meta=True)
    assert len(cands) == 1 and cands[0][0].id == env['drv'].id
    assert meta[str(env['drv'].id)]['is_addon_offer'] is True
    assert find_candidate_drivers(o_b, radius_km=5.0) == []
    assert find_candidate_drivers(o_large, radius_km=5.0) == []

    # 4. NEARBY_STORES allows o_b
    env['ps'].batch_scope = PlatformSetting.BatchScope.NEARBY_STORES
    env['ps'].save()
    cands_b, _ = find_candidate_drivers(o_b, radius_km=5.0, return_addon_meta=True)
    assert len(cands_b) == 1

    # 5. COD ceiling blocks batching when cash exceeds limit
    env['drv_prof'].cash_in_hand = Decimal('350.00')  # 350 + 100 active + 100 new = 550 > 500
    env['drv_prof'].save()
    assert find_candidate_drivers(o2, radius_km=5.0) == []


@pytest.mark.django_db
def test_addon_accept_sequence_privacy_and_completion_lifecycle(setup_batch_env):
    env = setup_batch_env
    env['ps'].dispatch_mode = PlatformSetting.DispatchMode.SMART_BATCH
    env['ps'].max_orders_per_driver = 2
    env['ps'].extra_drop_bonus = Decimal('12.00')
    env['ps'].save()

    o1 = env['make_order'](env['cust1'], env['store_a'], env['addr1'], total='100.00')
    o2 = env['make_order'](env['cust2'], env['store_a'], env['addr2'], total='100.00')

    # Accept o1 as normal trip
    t1 = DeliveryTrip.objects.create(
        order=o1, driver=env['drv'], status=DeliveryTrip.Status.ACCEPTED,
        driver_earnings=Decimal('20.00'), accepted_at=timezone.now(),
    )
    sync_driver_busy_flag(env['drv'])

    # Broadcast o2 as Add-on offer to drv
    cands, addon_meta = find_candidate_drivers(o2, radius_km=5.0, return_addon_meta=True)
    assert len(cands) == 1
    offers = broadcast_delivery_offers(o2, cands, addon_meta_by_driver=addon_meta)
    assert offers[0].is_addon_offer is True
    assert offers[0].driver_earnings == Decimal('12.00')

    ok, t2 = accept_delivery_offer(offers[0].id, env['drv'])
    assert ok is True
    t1.refresh_from_db()
    t2.refresh_from_db()
    assert t1.batch_id is not None and t1.batch_id == t2.batch_id
    assert sorted([t1.delivery_sequence, t2.delivery_sequence]) == [1, 2]

    # Now driver reached max_orders=2 so is_busy must be True
    env['drv_prof'].refresh_from_db()
    assert env['drv_prof'].is_busy is True

    # Customer privacy check on the second stop
    second_order = o2 if t2.delivery_sequence == 2 else o1
    first_addr_street = env['addr1'].street if second_order == o2 else env['addr2'].street
    serialized = OrderDetailSerializer(second_order).data
    assert serialized['delivery_info']['stops_ahead'] == 1
    assert 'طلب قريب' in serialized['delivery_info']['batch_delivery_message']
    assert first_addr_street not in str(serialized['delivery_info'])

    # Complete first stop -> driver has 1 left (< 2) -> is_busy=False, batch still ACTIVE
    first_trip = t1 if t1.delivery_sequence == 1 else t2
    second_trip = t2 if first_trip == t1 else t1
    assert first_trip.verify_otp_and_complete(first_trip.delivery_otp) is True
    env['drv_prof'].refresh_from_db()
    batch = DeliveryBatch.objects.get(id=t1.batch_id)
    assert env['drv_prof'].is_busy is False
    assert batch.status == DeliveryBatch.Status.ACTIVE

    # Complete second stop -> batch becomes COMPLETED
    assert second_trip.verify_otp_and_complete(second_trip.delivery_otp) is True
    batch.refresh_from_db()
    assert batch.status == DeliveryBatch.Status.COMPLETED


@pytest.mark.django_db
def test_supervisor_multi_order_preview_direct_and_offer(setup_batch_env):
    env = setup_batch_env
    o1 = env['make_order'](env['cust1'], env['store_a'], env['addr1'], total='120.00')
    o2 = env['make_order'](env['cust2'], env['store_b'], env['addr2'], total='80.00')
    o3 = env['make_order'](env['cust1'], env['store_a'], env['addr1'], total='90.00')
    o4 = env['make_order'](env['cust2'], env['store_a'], env['addr2'], total='90.00')

    c_sup = APIClient()
    c_sup.force_authenticate(user=env['sup'])

    # Preview without side effects
    r_prev = c_sup.post(
        '/api/v1/supervisor/dispatch/assign/',
        {'order_ids': [str(o1.id), str(o2.id)], 'driver_id': str(env['drv'].id), 'mode': 'direct', 'preview': True},
        format='json',
    )
    assert r_prev.status_code == 200
    assert r_prev.data['orders_count'] == 2
    assert len(r_prev.data['stops']) == 2
    assert DeliveryTrip.objects.count() == 0

    # Block multi-assign when SINGLE and allow_supervisor_multi_assign=False
    env['ps'].allow_supervisor_multi_assign = False
    env['ps'].save()
    r_blk = c_sup.post(
        '/api/v1/supervisor/dispatch/assign/',
        {'order_ids': [str(o1.id), str(o2.id)], 'driver_id': str(env['drv'].id), 'mode': 'direct'},
        format='json',
    )
    assert r_blk.status_code == 400

    # Enable override and assign 2 orders directly
    env['ps'].allow_supervisor_multi_assign = True
    env['ps'].save()
    r_dir = c_sup.post(
        '/api/v1/supervisor/dispatch/assign/',
        {'order_ids': [str(o1.id), str(o2.id)], 'driver_id': str(env['drv'].id), 'mode': 'direct'},
        format='json',
    )
    assert r_dir.status_code == 200
    assert r_dir.data['orders_count'] == 2
    assert r_dir.data['batch_id'] is not None
    assert DeliveryTrip.objects.filter(batch_id=r_dir.data['batch_id']).count() == 2

    # Multi-order offer claims both orders atomically on accept
    r_off = c_sup.post(
        '/api/v1/supervisor/dispatch/assign/',
        {'order_ids': [str(o3.id), str(o4.id)], 'driver_id': str(env['drv'].id), 'mode': 'offer'},
        format='json',
    )
    assert r_off.status_code == 200
    offer = DeliveryOffer.objects.get(order=o3, driver=env['drv'])
    assert len(offer.batch_order_ids) == 2
    ok, _trip = accept_delivery_offer(offer.id, env['drv'])
    assert ok is True
    assert DeliveryTrip.objects.filter(order=o3).exists()
    assert DeliveryTrip.objects.filter(order=o4).exists()

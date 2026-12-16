from datetime import timedelta
from decimal import Decimal
import pytest
from django.utils import timezone
from rest_framework import status

from apps.accounts.models import PlatformSetting, User
from apps.deliveries.models import (
    DeliveryOffer,
    DeliveryTrip,
    DeliveryZone,
    DriverCashSettlement,
    DriverPayoutRequest,
    DriverProfile,
    SupervisorActionLog,
)
from apps.orders.models import Order, OrderReturn
from apps.payments.models import Transaction, Wallet
from apps.support.models import SupportTicket


@pytest.mark.django_db
def test_supervisor_driver_detail_metrics_and_lists(
    api_client, restaurant, customer_user, customer_address
):
    PlatformSetting.objects.update_or_create(id=1, defaults={'cod_max_ceiling': Decimal('500.00')})
    sup = User.objects.create_user(username='drv_det_sup', password='secret', role=User.Roles.SUPERVISOR)
    driver = User.objects.create_user(
        username='drv_det_1',
        password='secret',
        role=User.Roles.DRIVER,
        first_name='كريم',
        last_name='عادل',
        phone_number='01055556666',
    )
    zone = DeliveryZone.objects.create(
        name='منطقة الاختبار',
        city='القاهرة',
        center_latitude=30.15,
        center_longitude=31.61,
        radius_km=8.0,
    )
    profile = DriverProfile.objects.create(
        user=driver,
        vehicle_type=DriverProfile.VehicleTypes.MOTORCYCLE,
        license_plate='ABC-999',
        zone=zone,
        is_online=True,
        cash_in_hand=Decimal('250.00'),
        rating=4.8,
        total_delivered_orders=12,
    )

    now = timezone.now()
    o1 = Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        subtotal=Decimal('180.00'),
        delivery_fee=Decimal('20.00'),
        total_amount=Decimal('200.00'),
        status=Order.Status.DELIVERED,
        payment_method=Order.PaymentMethod.COD,
    )
    o2 = Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        subtotal=Decimal('100.00'),
        delivery_fee=Decimal('15.00'),
        total_amount=Decimal('115.00'),
        status=Order.Status.ON_THE_WAY,
        payment_method=Order.PaymentMethod.CARD,
    )

    DeliveryTrip.objects.create(
        order=o1,
        driver=driver,
        status=DeliveryTrip.Status.COMPLETED,
        distance_km=4.5,
        driver_earnings=Decimal('20.00'),
        accepted_at=now - timedelta(minutes=25),
        picked_up_at=now - timedelta(minutes=15),
        completed_at=now - timedelta(minutes=5),
    )
    DeliveryTrip.objects.create(
        order=o2,
        driver=driver,
        status=DeliveryTrip.Status.PICKED_UP,
        distance_km=2.0,
        driver_earnings=Decimal('15.00'),
        accepted_at=now - timedelta(minutes=10),
    )

    # Offers: 2 accepted, 1 rejected -> 66.7%
    DeliveryOffer.objects.create(
        order=o1,
        driver=driver,
        status=DeliveryOffer.Status.ACCEPTED,
        expires_at=now + timedelta(minutes=5),
        response_time_seconds=8.0,
    )
    DeliveryOffer.objects.create(
        order=o2,
        driver=driver,
        status=DeliveryOffer.Status.ACCEPTED,
        expires_at=now + timedelta(minutes=5),
        response_time_seconds=12.0,
    )
    DeliveryOffer.objects.create(
        order=o2,
        driver=driver,
        status=DeliveryOffer.Status.REJECTED,
        expires_at=now + timedelta(minutes=5),
        response_time_seconds=4.0,
    )

    wallet = Wallet.objects.create(user=driver, balance=Decimal('120.00'), currency='EGP')
    Transaction.objects.create(
        wallet=wallet,
        amount=Decimal('20.00'),
        transaction_type=Transaction.Types.TOPUP,
        reference_id='EARN-TEST1',
        description='أرباح رحلة',
    )
    DriverCashSettlement.objects.create(
        driver=driver,
        supervisor=sup,
        amount=Decimal('150.00'),
        balance_before=Decimal('400.00'),
        balance_after=Decimal('250.00'),
        status=DriverCashSettlement.Status.APPROVED,
    )
    DriverPayoutRequest.objects.create(
        driver=driver,
        amount=Decimal('50.00'),
        balance_before=Decimal('170.00'),
        balance_after=Decimal('120.00'),
        status=DriverPayoutRequest.Status.PENDING,
    )
    OrderReturn.objects.create(
        order=o1,
        customer=customer_user,
        restaurant=restaurant,
        driver=driver,
        return_type=OrderReturn.ReturnType.PHYSICAL_RETURN,
        liability=OrderReturn.Liability.MERCHANT,
        status=OrderReturn.Status.ASSIGNED,
        refund_amount=Decimal('50.00'),
        driver_earnings=Decimal('15.00'),
    )
    SupportTicket.objects.create(
        user=driver,
        user_role=User.Roles.DRIVER,
        category=SupportTicket.Category.DRIVER_ISSUE,
        subject='مشكلة في التوصيل',
    )

    api_client.force_authenticate(user=sup)
    res = api_client.get(f'/api/v1/supervisor/drivers/{driver.id}/detail/?days=30')
    assert res.status_code == status.HTTP_200_OK
    assert res.data['driver']['name'] == 'كريم عادل'
    assert res.data['driver']['zone_name'] == 'منطقة الاختبار'
    assert res.data['driver']['wallet_balance'] == 120.0
    assert res.data['performance']['total_trips'] == 2
    assert res.data['performance']['completed_trips'] == 1
    assert res.data['performance']['active_trips'] == 1
    assert res.data['performance']['total_distance_km'] == 4.5
    assert res.data['performance']['total_earnings'] == 20.0
    assert res.data['performance']['avg_pickup_minutes'] == 10.0
    assert res.data['performance']['avg_delivery_minutes'] == 20.0
    assert res.data['performance']['offers_accepted'] == 2
    assert res.data['performance']['offers_rejected'] == 1
    assert res.data['performance']['acceptance_rate'] == 66.7
    assert res.data['performance']['approved_settlements_total'] == 150.0
    assert res.data['performance']['pending_payouts_count'] == 1
    assert len(res.data['trips']) == 2
    assert len(res.data['settlements']) == 1
    assert len(res.data['payout_requests']) == 1
    assert len(res.data['transactions']) == 1
    assert len(res.data['returns']) == 1
    assert len(res.data['support_tickets']) == 1


@pytest.mark.django_db
def test_supervisor_driver_profile_update_rbac_and_audit(api_client):
    sup = User.objects.create_user(username='drv_upd_sup', password='secret', role=User.Roles.SUPERVISOR)
    ops = User.objects.create_user(username='drv_upd_ops', password='secret', role=User.Roles.OPS_MANAGER)
    driver = User.objects.create_user(username='drv_upd_1', password='secret', role=User.Roles.DRIVER)
    profile = DriverProfile.objects.create(user=driver, vehicle_type=DriverProfile.VehicleTypes.MOTORCYCLE)
    zone = DeliveryZone.objects.create(
        name='الزون الجديد',
        city='القاهرة',
        center_latitude=30.10,
        center_longitude=31.60,
        radius_km=6.0,
    )

    api_client.force_authenticate(user=sup)
    deny_res = api_client.patch(
        f'/api/v1/supervisor/drivers/{driver.id}/profile/',
        {'zone_id': str(zone.id), 'vehicle_type': 'CAR'},
        format='json',
    )
    assert deny_res.status_code == status.HTTP_403_FORBIDDEN

    api_client.force_authenticate(user=ops)
    ok_res = api_client.patch(
        f'/api/v1/supervisor/drivers/{driver.id}/profile/',
        {
            'zone_id': str(zone.id),
            'vehicle_type': 'CAR',
            'license_plate': 'ق هـ 7744',
            'reason': 'ترقية لسيارة للطلبات الكبيرة',
        },
        format='json',
    )
    assert ok_res.status_code == status.HTTP_200_OK
    profile.refresh_from_db()
    assert profile.zone_id == zone.id
    assert profile.vehicle_type == DriverProfile.VehicleTypes.CAR
    assert profile.license_plate == 'ق هـ 7744'
    assert SupervisorActionLog.objects.filter(
        action_type=SupervisorActionLog.ActionType.DRIVER_PROFILE_UPDATED,
        target_id=str(driver.id),
    ).exists()

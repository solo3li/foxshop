from decimal import Decimal
import pytest
from rest_framework import status

from apps.accounts.models import PlatformSetting, User
from apps.deliveries.models import SupervisorActionLog
from apps.menus.models import MenuCategory, MenuItem
from apps.orders.models import Order, OrderItem, OrderReturn
from apps.payments.models import VendorInvoice
from apps.restaurants.models import Restaurant


@pytest.mark.django_db
def test_supervisor_stores_list_analytics_and_detail_metrics(
    api_client, restaurant, customer_user, customer_address
):
    PlatformSetting.objects.update_or_create(
        id=1,
        defaults={'platform_commission_percent': Decimal('15.00')},
    )
    restaurant.commission_rate = Decimal('10.00')
    restaurant.save(update_fields=['commission_rate'])

    sup = User.objects.create_user(username='st_sup1', password='secret', role=User.Roles.SUPERVISOR)
    cat = MenuCategory.objects.create(restaurant=restaurant, name='مشويات')
    item = MenuItem.objects.create(category=cat, name='ساندوتش مشوي', base_price=Decimal('100.00'), is_available=True)

    o_cod = Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        subtotal=Decimal('200.00'),
        delivery_fee=Decimal('20.00'),
        total_amount=Decimal('220.00'),
        status=Order.Status.DELIVERED,
        payment_method=Order.PaymentMethod.COD,
    )
    OrderItem.objects.create(
        order=o_cod,
        menu_item=item,
        item_name=item.name,
        unit_price=Decimal('100.00'),
        quantity=2,
        total_price=Decimal('200.00'),
    )
    o_card = Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        subtotal=Decimal('100.00'),
        delivery_fee=Decimal('15.00'),
        total_amount=Decimal('115.00'),
        status=Order.Status.DELIVERED,
        payment_method=Order.PaymentMethod.CARD,
    )
    OrderItem.objects.create(
        order=o_card,
        menu_item=item,
        item_name=item.name,
        unit_price=Decimal('100.00'),
        quantity=1,
        total_price=Decimal('100.00'),
    )
    Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        subtotal=Decimal('50.00'),
        delivery_fee=Decimal('10.00'),
        total_amount=Decimal('60.00'),
        status=Order.Status.CANCELLED,
        payment_method=Order.PaymentMethod.COD,
    )
    OrderReturn.objects.create(
        order=o_cod,
        customer=customer_user,
        restaurant=restaurant,
        return_type=OrderReturn.ReturnType.REFUND_ONLY,
        liability=OrderReturn.Liability.MERCHANT,
        status=OrderReturn.Status.COMPLETED,
        refund_amount=Decimal('25.00'),
    )

    api_client.force_authenticate(user=sup)
    list_res = api_client.get('/api/v1/supervisor/stores/?days=30')
    assert list_res.status_code == status.HTTP_200_OK
    assert list_res.data['total_count'] == 1
    row = list_res.data['stores'][0]
    assert row['id'] == str(restaurant.id)
    assert row['period_orders'] == 3
    assert row['delivered_orders'] == 2
    assert row['cancelled_orders'] == 1
    assert row['cancellation_rate'] == 33.3
    assert row['gmv_total'] == 300.0
    assert row['gmv_cod'] == 200.0
    assert row['gmv_online'] == 100.0
    assert row['estimated_commission'] == 30.0
    assert row['returns_count'] == 1
    assert row['returns_amount'] == 25.0
    assert row['unbilled_orders_count'] == 2
    assert row['unbilled_sales_total'] == 300.0

    analytics_res = api_client.get('/api/v1/supervisor/stores/analytics/?days=30')
    assert analytics_res.status_code == status.HTTP_200_OK
    assert analytics_res.data['summary']['gmv_total'] == 300.0
    assert analytics_res.data['summary']['total_estimated_commission'] == 30.0
    assert len(analytics_res.data['top_by_gmv']) == 1
    assert len(analytics_res.data['watchlist']) == 1

    detail_res = api_client.get(f'/api/v1/supervisor/stores/{restaurant.id}/?days=30')
    assert detail_res.status_code == status.HTTP_200_OK
    assert detail_res.data['top_items'][0]['item_name'] == 'ساندوتش مشوي'
    assert detail_res.data['top_items'][0]['total_qty'] == 3
    assert len(detail_res.data['recent_orders']) == 3
    assert len(detail_res.data['recent_returns']) == 1


@pytest.mark.django_db
def test_supervisor_store_actions_rbac_and_audit_logs(api_client, restaurant, customer_user):
    sup = User.objects.create_user(username='st_sup2', password='secret', role=User.Roles.SUPERVISOR)
    ops = User.objects.create_user(username='st_ops2', password='secret', role=User.Roles.OPS_MANAGER)

    # Customer blocked
    api_client.force_authenticate(user=customer_user)
    assert api_client.get('/api/v1/supervisor/stores/').status_code == status.HTTP_403_FORBIDDEN

    # Supervisor can toggle busy
    api_client.force_authenticate(user=sup)
    busy_res = api_client.post(
        f'/api/v1/supervisor/stores/{restaurant.id}/action/',
        {'action': 'toggle_busy', 'is_busy': True},
        format='json',
    )
    assert busy_res.status_code == status.HTTP_200_OK
    restaurant.refresh_from_db()
    assert restaurant.is_busy is True
    assert SupervisorActionLog.objects.filter(
        action_type=SupervisorActionLog.ActionType.STORE_BUSY_TOGGLED,
        target_id=str(restaurant.id),
    ).exists()

    # Deactivating requires a reason
    bad_deact = api_client.post(
        f'/api/v1/supervisor/stores/{restaurant.id}/action/',
        {'action': 'toggle_active', 'is_active': False, 'reason': ''},
        format='json',
    )
    assert bad_deact.status_code == status.HTTP_400_BAD_REQUEST

    good_deact = api_client.post(
        f'/api/v1/supervisor/stores/{restaurant.id}/action/',
        {'action': 'toggle_active', 'is_active': False, 'reason': 'إغلاق مؤقت للمراجعة'},
        format='json',
    )
    assert good_deact.status_code == status.HTTP_200_OK
    restaurant.refresh_from_db()
    assert restaurant.is_active is False

    # Regular supervisor cannot modify commercial rates / delivery mode
    sup_comm = api_client.post(
        f'/api/v1/supervisor/stores/{restaurant.id}/action/',
        {'action': 'update_commercial', 'commission_rate': '12.5'},
        format='json',
    )
    assert sup_comm.status_code == status.HTTP_403_FORBIDDEN

    # Ops manager CAN update commission_rate and delivery_mode
    api_client.force_authenticate(user=ops)
    ops_comm = api_client.post(
        f'/api/v1/supervisor/stores/{restaurant.id}/action/',
        {
            'action': 'update_commercial',
            'commission_rate': '12.50',
            'delivery_mode': Restaurant.DeliveryMode.STORE_OWN_FLEET,
            'reason': 'تعديل اتفاق الشراكة',
        },
        format='json',
    )
    assert ops_comm.status_code == status.HTTP_200_OK
    restaurant.refresh_from_db()
    assert restaurant.commission_rate == Decimal('12.50')
    assert restaurant.delivery_mode == Restaurant.DeliveryMode.STORE_OWN_FLEET
    assert SupervisorActionLog.objects.filter(
        action_type=SupervisorActionLog.ActionType.STORE_SETTINGS_UPDATED,
        target_id=str(restaurant.id),
    ).exists()

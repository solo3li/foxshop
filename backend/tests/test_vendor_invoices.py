from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
import pytest
from django.utils import timezone
from rest_framework import status
from apps.accounts.models import PlatformSetting, User
from apps.notifications.models import DevicePushToken
from apps.orders.models import Order, OrderReturn
from apps.payments.models import VendorInvoice


@pytest.mark.django_db
def test_vendor_invoice_accounting_vat_deductions_and_idempotency(
    api_client, restaurant, customer_user, customer_address
):
    PlatformSetting.objects.update_or_create(
        id=1,
        defaults={
            'platform_commission_percent': Decimal('15.00'),
            'commission_vat_percent': Decimal('14.00'),
        },
    )
    restaurant.commission_rate = Decimal('10.00')
    restaurant.save(update_fields=['commission_rate'])

    sup = User.objects.create_user(username='inv_sup', password='secret', role=User.Roles.SUPERVISOR)
    today = timezone.now().date()

    # 1. COD order (subtotal 200) -> merchant collects cash, owes 10% = 20 commission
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
    # 2. CARD order (subtotal 100, platform-funded discount 10) -> platform holds 100 + 10 coupon credit
    o_card = Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        subtotal=Decimal('100.00'),
        delivery_fee=Decimal('15.00'),
        discount_amount=Decimal('10.00'),
        coupon_funded_by='PLATFORM',
        total_amount=Decimal('105.00'),
        status=Order.Status.DELIVERED,
        payment_method=Order.PaymentMethod.CARD,
    )
    # 3. Store-fleet COD order where 10% commission (10.00) was ALREADY deducted from wallet
    o_already = Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        subtotal=Decimal('100.00'),
        delivery_fee=Decimal('10.00'),
        total_amount=Decimal('110.00'),
        status=Order.Status.DELIVERED,
        payment_method=Order.PaymentMethod.COD,
        is_commission_deducted=True,
    )
    # Merchant-liable return of 25.00 on o_cod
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
    res = api_client.post('/api/v1/supervisor/invoices/generate/', {
        'start_date': (today - timedelta(days=1)).isoformat(),
        'end_date': today.isoformat(),
        'restaurant_id': str(restaurant.id),
    }, format='json')
    assert res.status_code == status.HTTP_201_CREATED
    assert res.data['created_count'] == 1
    inv_id = res.data['invoices'][0]['id']

    inv = VendorInvoice.objects.get(id=inv_id)
    assert inv.status == VendorInvoice.Status.DRAFT
    assert inv.orders_count == 3
    assert inv.cod_gross_sales == Decimal('300.00')
    assert inv.online_gross_sales == Decimal('100.00')
    assert inv.total_gross_sales == Decimal('400.00')
    # 10% of 400 = 40; already deducted on o_already = 10 -> net_comm = 30.00
    assert inv.commission_amount == Decimal('40.00')
    assert inv.already_deducted_commission == Decimal('10.00')
    assert inv.net_commission == Decimal('30.00')
    # 14% VAT on net_comm (30.00) = 4.20
    assert inv.vat_amount == Decimal('4.20')
    assert inv.returns_deductions == Decimal('25.00')
    assert inv.platform_coupon_credits == Decimal('10.00')
    # net = online(100) + coupon(10) - net_comm(30) - vat(4.20) - return(25) = 50.80
    assert inv.net_amount == Decimal('50.80')
    assert inv.direction == VendorInvoice.Direction.PAYABLE_TO_VENDOR

    # Generating again on the same dates skips already-invoiced orders (no double billing)
    res_dup = api_client.post('/api/v1/supervisor/invoices/generate/', {
        'start_date': (today - timedelta(days=1)).isoformat(),
        'end_date': today.isoformat(),
        'restaurant_id': str(restaurant.id),
    }, format='json')
    assert res_dup.status_code == status.HTTP_200_OK
    assert res_dup.data['created_count'] == 0

    # Add manual adjustment (-60.00 penalty) -> flips invoice from +50.80 to -9.20 DUE_FROM_VENDOR
    adj_res = api_client.post(f'/api/v1/supervisor/invoices/{inv_id}/adjustments/', {
        'title': 'غرامة تأخير',
        'amount': '-60.00',
    }, format='json')
    assert adj_res.status_code == status.HTTP_200_OK
    inv.refresh_from_db()
    assert inv.net_amount == Decimal('-9.20')
    assert inv.direction == VendorInvoice.Direction.DUE_FROM_VENDOR


@pytest.mark.django_db
def test_vendor_invoice_visibility_payment_flow_and_admin_views(
    api_client, client, restaurant, customer_user, customer_address
):
    PlatformSetting.objects.update_or_create(
        id=1,
        defaults={
            'platform_commission_percent': Decimal('15.00'),
            'commission_vat_percent': Decimal('0.00'),
        },
    )
    sup = User.objects.create_user(username='inv_sup_2', password='secret', role=User.Roles.SUPERVISOR)
    admin_user = User.objects.create_superuser(username='inv_admin', password='secret', email='admin@hatly.local')
    DevicePushToken.objects.create(user=restaurant.owner, token='merch-inv-tok', platform='web')
    DevicePushToken.objects.create(user=sup, token='sup-inv-tok', platform='web')

    today = timezone.now().date()
    Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        subtotal=Decimal('200.00'),
        delivery_fee=Decimal('20.00'),
        total_amount=Decimal('220.00'),
        status=Order.Status.DELIVERED,
        payment_method=Order.PaymentMethod.COD,
    )

    api_client.force_authenticate(user=sup)
    gen_res = api_client.post('/api/v1/supervisor/invoices/generate/', {
        'start_date': today.isoformat(),
        'end_date': today.isoformat(),
        'restaurant_id': str(restaurant.id),
    }, format='json')
    inv_id = gen_res.data['invoices'][0]['id']

    # DRAFT is hidden from merchant
    api_client.force_authenticate(user=restaurant.owner)
    m_list = api_client.get('/api/v1/merchant/invoices/')
    assert m_list.status_code == status.HTTP_200_OK
    assert m_list.data['invoices'] == []
    assert api_client.get(f'/api/v1/merchant/invoices/{inv_id}/').status_code == status.HTTP_404_NOT_FOUND

    # Supervisor issues invoice -> triggers FCM and becomes visible to merchant
    api_client.force_authenticate(user=sup)
    with patch('apps.payments.invoice_service.send_fcm_push_notification_async') as mock_fcm, \
         patch('apps.payments.invoice_service.publish_centrifugo_event', return_value=True):
        issue_res = api_client.post(f'/api/v1/supervisor/invoices/{inv_id}/issue/', {}, format='json')
        assert issue_res.status_code == status.HTTP_200_OK
        assert issue_res.data['invoice']['status'] == 'ISSUED'
        assert mock_fcm.called

    api_client.force_authenticate(user=restaurant.owner)
    m_list_after = api_client.get('/api/v1/merchant/invoices/')
    assert len(m_list_after.data['invoices']) == 1
    assert m_list_after.data['summary']['total_due_from_vendor'] == 30.0

    # Merchant submits InstaPay reference -> UNDER_REVIEW
    with patch('apps.payments.invoice_service.send_fcm_to_supervisors') as mock_sup_fcm, \
         patch('apps.payments.invoice_service.publish_centrifugo_event', return_value=True):
        sub_res = api_client.post(f'/api/v1/merchant/invoices/{inv_id}/submit-payment/', {
            'payment_method_used': 'INSTAPAY',
            'payment_reference': 'IPN-884422',
        }, format='json')
        assert sub_res.status_code == status.HTTP_200_OK
        assert sub_res.data['invoice']['status'] == 'UNDER_REVIEW'
        assert mock_sup_fcm.called

    # Supervisor rejects then merchant resubmits and supervisor approves -> PAID
    api_client.force_authenticate(user=sup)
    rej_res = api_client.post(f'/api/v1/supervisor/invoices/{inv_id}/review-payment/', {
        'action': 'reject',
        'rejection_reason': 'الرقم المرجعي غير واضح',
    }, format='json')
    assert rej_res.status_code == status.HTTP_200_OK
    assert rej_res.data['invoice']['status'] == 'ISSUED'

    api_client.force_authenticate(user=restaurant.owner)
    api_client.post(f'/api/v1/merchant/invoices/{inv_id}/submit-payment/', {
        'payment_method_used': 'INSTAPAY',
        'payment_reference': 'IPN-999111',
    }, format='json')

    api_client.force_authenticate(user=sup)
    app_res = api_client.post(f'/api/v1/supervisor/invoices/{inv_id}/review-payment/', {
        'action': 'approve',
    }, format='json')
    assert app_res.status_code == status.HTTP_200_OK
    assert app_res.data['invoice']['status'] == 'PAID'

    # Django Admin views render cleanly (200 OK)
    client.force_login(admin_user)
    assert client.get('/admin/payments/vendorinvoice/').status_code == 200
    assert client.get('/admin/payments/vendorinvoice/generate/').status_code == 200
    assert client.get(f'/admin/payments/vendorinvoice/{inv_id}/print/').status_code == 200
    assert client.get('/admin/accounts/platformsetting/1/change/').status_code == 200


@pytest.mark.django_db
def test_instapay_payment_settings_rbac_audit_and_merchant_propagation(api_client, restaurant):
    from apps.deliveries.models import SupervisorActionLog

    sup = User.objects.create_user(username='pay_sup', password='secret', role=User.Roles.SUPERVISOR)
    ops = User.objects.create_user(username='pay_ops', password='secret', role=User.Roles.OPS_MANAGER)

    # Regular supervisor can read but CANNOT mutate payment settings
    api_client.force_authenticate(user=sup)
    get_res = api_client.get('/api/v1/supervisor/invoices/payment-settings/')
    assert get_res.status_code == status.HTTP_200_OK
    assert get_res.data['can_edit'] is False

    deny_res = api_client.patch('/api/v1/supervisor/invoices/payment-settings/', {
        'platform_instapay_phone': '01099999999',
    }, format='json')
    assert deny_res.status_code == status.HTTP_403_FORBIDDEN

    # Ops manager updates InstaPay name, phone, and address
    api_client.force_authenticate(user=ops)
    patch_res = api_client.patch('/api/v1/supervisor/invoices/payment-settings/', {
        'platform_instapay_name': 'شركة هاتلي للخدمات',
        'platform_instapay_phone': '01012345678',
        'platform_instapay_address': 'hatly.pay@instapay',
    }, format='json')
    assert patch_res.status_code == status.HTTP_200_OK
    assert patch_res.data['platform_finance']['platform_instapay_name'] == 'شركة هاتلي للخدمات'
    assert patch_res.data['platform_finance']['platform_instapay_phone'] == '01012345678'
    assert patch_res.data['platform_finance']['platform_instapay_address'] == 'hatly.pay@instapay'

    assert SupervisorActionLog.objects.filter(
        action_type=SupervisorActionLog.ActionType.FINANCE_SETTINGS_UPDATED
    ).exists()

    # Merchant sees updated InstaPay fields immediately in /api/v1/merchant/invoices/
    api_client.force_authenticate(user=restaurant.owner)
    m_res = api_client.get('/api/v1/merchant/invoices/')
    assert m_res.status_code == status.HTTP_200_OK
    pf = m_res.data['platform_finance']
    assert pf['platform_instapay_name'] == 'شركة هاتلي للخدمات'
    assert pf['platform_instapay_phone'] == '01012345678'
    assert pf['platform_instapay_address'] == 'hatly.pay@instapay'

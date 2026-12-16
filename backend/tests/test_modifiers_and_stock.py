import pytest
from decimal import Decimal
from rest_framework import status
from apps.menus.models import MenuCategory, MenuItem, ModifierGroup, Modifier
from apps.orders.models import Order


@pytest.mark.django_db
def test_shared_modifier_library_category_inheritance_and_toggle(
    api_client, merchant_user, customer_user, restaurant, customer_address
):
    cat = MenuCategory.objects.create(restaurant=restaurant, name='مشويات', order=1)
    item_in_cat = MenuItem.objects.create(
        category=cat,
        name='كفتة مشوية',
        base_price=Decimal('180.00'),
        is_available=True,
    )

    api_client.force_authenticate(user=merchant_user)
    create_res = api_client.post(
        '/api/v1/merchant/menus/modifier-groups/',
        {
            'name': 'صوصات الشوي',
            'is_required': False,
            'max_selections': 1,
            'category_ids': [str(cat.id)],
            'modifiers': [
                {'name': 'طحينة', 'price_delta': '10.00', 'is_available': True},
                {'name': 'ثومية', 'price_delta': '15.00', 'is_available': True},
            ],
        },
        format='json',
    )
    assert create_res.status_code == status.HTTP_201_CREATED
    group_id = create_res.data['id']
    tahini_mod = next(m for m in create_res.data['modifiers'] if m['name'] == 'طحينة')
    garlic_mod = next(m for m in create_res.data['modifiers'] if m['name'] == 'ثومية')

    # Customer sees category-inherited modifiers on the item
    api_client.force_authenticate(user=customer_user)
    menu_res = api_client.get(f'/api/v1/customer/menus/restaurant/{restaurant.id}/')
    assert menu_res.status_code == status.HTTP_200_OK
    items_payload = menu_res.data[0]['items']
    kofta = next(i for i in items_payload if i['id'] == str(item_in_cat.id))
    assert len(kofta['modifier_groups']) == 1
    assert {m['name'] for m in kofta['modifier_groups'][0]['modifiers']} == {'طحينة', 'ثومية'}

    # Merchant toggles "ثومية" off globally in 1 click
    api_client.force_authenticate(user=merchant_user)
    toggle_res = api_client.post(
        f'/api/v1/merchant/menus/modifier-groups/{group_id}/toggle-modifier/{garlic_mod["id"]}/'
    )
    assert toggle_res.status_code == status.HTTP_200_OK
    assert toggle_res.data['is_available'] is False

    # Customer cannot check out with disabled modifier
    api_client.force_authenticate(user=customer_user)
    bad_checkout = api_client.post(
        '/api/v1/customer/orders/checkout/',
        {
            'restaurant_id': str(restaurant.id),
            'delivery_address_id': str(customer_address.id),
            'items': [
                {
                    'menu_item_id': str(item_in_cat.id),
                    'quantity': 1,
                    'modifier_ids': [garlic_mod['id']],
                }
            ],
        },
        format='json',
    )
    assert bad_checkout.status_code == status.HTTP_400_BAD_REQUEST

    # Customer cannot exceed max_selections (=1) even with repeated/multiple mods
    # First re-enable garlic so both are available, then send both -> exceeds max_selections=1
    api_client.force_authenticate(user=merchant_user)
    api_client.post(
        f'/api/v1/merchant/menus/modifier-groups/{group_id}/toggle-modifier/{garlic_mod["id"]}/'
    )
    api_client.force_authenticate(user=customer_user)
    over_max = api_client.post(
        '/api/v1/customer/orders/checkout/',
        {
            'restaurant_id': str(restaurant.id),
            'delivery_address_id': str(customer_address.id),
            'items': [
                {
                    'menu_item_id': str(item_in_cat.id),
                    'quantity': 1,
                    'modifier_ids': [tahini_mod['id'], garlic_mod['id']],
                }
            ],
        },
        format='json',
    )
    assert over_max.status_code == status.HTTP_400_BAD_REQUEST
    assert 'الحد الأقصى' in str(over_max.data)


@pytest.mark.django_db
def test_decimal_stock_deduction_validation_and_cancel_restoration(
    api_client, merchant_user, customer_user, restaurant, customer_address
):
    cat = MenuCategory.objects.create(restaurant=restaurant, name='لحوم طازجة', order=1)
    beef = MenuItem.objects.create(
        category=cat,
        name='لحم كندوز مفروم',
        base_price=Decimal('320.00'),
        pricing_unit=MenuItem.PricingUnit.KG,
        weight_step=Decimal('0.25'),
        min_order_quantity=Decimal('0.25'),
        is_stock_tracked=True,
        stock_quantity=Decimal('2.00'),
        barcode='6221000001234',
        sku='BEEF-MINCE',
        is_available=True,
    )

    # Merchant updates stock to decimal 5.50 via quick-stock endpoint
    api_client.force_authenticate(user=merchant_user)
    stock_res = api_client.patch(
        f'/api/v1/merchant/menus/items/{beef.id}/stock/',
        {'stock_quantity': '5.50', 'is_stock_tracked': True},
        format='json',
    )
    assert stock_res.status_code == status.HTTP_200_OK
    beef.refresh_from_db()
    assert beef.stock_quantity == Decimal('5.50')

    # Customer places order for 1.5 kg -> subtotal 480.00, stock drops to 4.00
    api_client.force_authenticate(user=customer_user)
    order_res = api_client.post(
        '/api/v1/customer/orders/checkout/',
        {
            'restaurant_id': str(restaurant.id),
            'delivery_address_id': str(customer_address.id),
            'items': [
                {
                    'menu_item_id': str(beef.id),
                    'quantity': 1,
                    'requested_weight': 1.5,
                }
            ],
        },
        format='json',
    )
    assert order_res.status_code == status.HTTP_201_CREATED
    assert Decimal(str(order_res.data['subtotal'])) == Decimal('480.00')
    beef.refresh_from_db()
    assert beef.stock_quantity == Decimal('4.00')

    order = Order.objects.get(id=order_res.data['id'])
    assert order.is_stock_deducted is True

    # Combined cart lines exceeding 4.00 remaining (2.5 + 2.0 = 4.5) must be rejected
    exceed_res = api_client.post(
        '/api/v1/customer/orders/checkout/',
        {
            'restaurant_id': str(restaurant.id),
            'delivery_address_id': str(customer_address.id),
            'items': [
                {'menu_item_id': str(beef.id), 'quantity': 1, 'requested_weight': 2.5},
                {'menu_item_id': str(beef.id), 'quantity': 1, 'requested_weight': 2.0},
            ],
        },
        format='json',
    )
    assert exceed_res.status_code == status.HTTP_400_BAD_REQUEST
    beef.refresh_from_db()
    assert beef.stock_quantity == Decimal('4.00')

    # Cancelling order restores stock to 5.50 atomically and idempotently
    order.transition_to(Order.Status.CANCELLED)
    beef.refresh_from_db()
    order.refresh_from_db()
    assert beef.stock_quantity == Decimal('5.50')
    assert order.is_stock_deducted is False

    # Re-calling restore_tracked_stock is a safe no-op
    order.restore_tracked_stock()
    beef.refresh_from_db()
    assert beef.stock_quantity == Decimal('5.50')


@pytest.mark.django_db
def test_gram_pricing_calculation(
    api_client, customer_user, restaurant, customer_address
):
    cat = MenuCategory.objects.create(restaurant=restaurant, name='جبن وألبان', order=1)
    cheese = MenuItem.objects.create(
        category=cat,
        name='جبنة شيدر مستوردة',
        base_price=Decimal('400.00'),  # 400 EGP per 1000g (1kg)
        pricing_unit=MenuItem.PricingUnit.GRAM,
        weight_step=Decimal('250.00'),
        min_order_quantity=Decimal('250.00'),
        is_stock_tracked=True,
        stock_quantity=Decimal('2000.00'),
        is_available=True,
    )

    api_client.force_authenticate(user=customer_user)
    res = api_client.post(
        '/api/v1/customer/orders/checkout/',
        {
            'restaurant_id': str(restaurant.id),
            'delivery_address_id': str(customer_address.id),
            'items': [
                {
                    'menu_item_id': str(cheese.id),
                    'quantity': 1,
                    'requested_weight': 250,
                }
            ],
        },
        format='json',
    )
    assert res.status_code == status.HTTP_201_CREATED
    assert Decimal(str(res.data['subtotal'])) == Decimal('100.00')
    cheese.refresh_from_db()
    assert cheese.stock_quantity == Decimal('1750.00')

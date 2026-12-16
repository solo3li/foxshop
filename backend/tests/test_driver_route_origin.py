import pytest
from decimal import Decimal
from rest_framework import status
from apps.orders.models import Order
from apps.deliveries.models import DeliveryTrip, DriverProfile


@pytest.mark.django_db
def test_driver_route_near_destination_does_not_overwrite_profile_coords(
    api_client, customer_user, driver_user, restaurant, menu_item, customer_address
):
    order = Order.objects.create(
        customer=customer_user,
        restaurant=restaurant,
        delivery_address=customer_address,
        delivery_address_snapshot={
            'latitude': str(customer_address.latitude),
            'longitude': str(customer_address.longitude),
        },
        status=Order.Status.ON_THE_WAY,
        payment_method=Order.PaymentMethod.COD,
        subtotal=Decimal('45.00'),
        delivery_fee=Decimal('12.00'),
        total_amount=Decimal('57.00'),
    )
    trip = DeliveryTrip.objects.create(
        order=order,
        driver=driver_user,
        status=DeliveryTrip.Status.PICKED_UP,
        driver_earnings=Decimal('10.00'),
    )

    profile = DriverProfile.objects.get(user=driver_user)
    near_lat = float(customer_address.latitude) + 0.0001
    near_lng = float(customer_address.longitude) - 0.0001
    profile.current_latitude = Decimal(str(near_lat))
    profile.current_longitude = Decimal(str(near_lng))
    profile.save(update_fields=['current_latitude', 'current_longitude'])

    api_client.force_authenticate(user=driver_user)
    res = api_client.post(
        f'/api/v1/driver/trips/{trip.id}/route/',
        {'origin_lat': near_lat, 'origin_lon': near_lng, 'force_refresh': True},
        format='json',
    )
    assert res.status_code == status.HTTP_200_OK
    assert float(res.data['origin']['latitude']) == pytest.approx(near_lat, abs=1e-5)
    assert float(res.data['origin']['longitude']) == pytest.approx(near_lng, abs=1e-5)
    assert res.data['distance_km'] == 0.0

    profile.refresh_from_db()
    assert float(profile.current_latitude) == pytest.approx(near_lat, abs=1e-5)
    assert float(profile.current_longitude) == pytest.approx(near_lng, abs=1e-5)

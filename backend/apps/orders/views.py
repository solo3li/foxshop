from rest_framework import generics, permissions, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from django.core.cache import cache
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce, TruncDate, TruncHour
from django.utils import timezone
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from core.image_utils import build_imgproxy_url
from .models import Order, OrderItem
from .serializers import OrderDetailSerializer, OrderCreateSerializer
from apps.notifications.services import publish_centrifugo_event, send_fcm_push_notification_async
from apps.payments.models import Wallet, Transaction

ACTIVE_ORDER_STATUSES = [
    Order.Status.PENDING,
    Order.Status.CONFIRMED,
    Order.Status.PREPARING,
    Order.Status.READY_FOR_PICKUP,
    Order.Status.ON_THE_WAY,
    'READY',
    'ASSIGNED',
    'PICKED_UP',
    'OUT_FOR_DELIVERY',
]

ARABIC_WEEKDAYS = [
    'الإثنين',
    'الثلاثاء',
    'الأربعاء',
    'الخميس',
    'الجمعة',
    'السبت',
    'الأحد',
]


class MerchantOrdersPagination(PageNumberPagination):
    page_size = 30
    page_size_query_param = 'page_size'
    max_page_size = 100


def _format_arabic_hour(hour: int) -> str:
    if hour == 0:
        return "12:00 ص"
    if hour < 12:
        return f"{hour}:00 ص"
    if hour == 12:
        return "12:00 م"
    return f"{hour - 12}:00 م"

class CustomerOrderQuoteView(APIView):
    """
    Customer-safe pricing quote preview for Cart / Checkout.
    NEVER exposes internal driver payout, delivery subsidy, or commission rates.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        from apps.restaurants.models import Restaurant, calculate_order_pricing
        from apps.accounts.models import Address

        restaurant_id = request.data.get('restaurant_id')
        if not restaurant_id:
            return Response({'error': 'restaurant_id مطلوب'}, status=status.HTTP_400_BAD_REQUEST)

        restaurant = Restaurant.objects.filter(id=restaurant_id, is_active=True).first()
        if not restaurant:
            return Response({'error': 'المتجر غير موجود أو غير متاح'}, status=status.HTTP_404_NOT_FOUND)

        try:
            subtotal = max(Decimal('0.00'), Decimal(str(request.data.get('subtotal', '0.00'))))
        except (InvalidOperation, TypeError, ValueError):
            subtotal = Decimal('0.00')

        try:
            total_weight_kg = max(Decimal('0.000'), Decimal(str(request.data.get('total_weight_kg', '0.000'))))
        except (InvalidOperation, TypeError, ValueError):
            total_weight_kg = Decimal('0.000')

        try:
            total_items_count = max(0, int(request.data.get('total_items_count', 0) or 0))
        except (TypeError, ValueError):
            total_items_count = 0

        lat = request.data.get('latitude')
        lng = request.data.get('longitude')
        address_id = request.data.get('address_id')
        is_estimated_location = False

        if address_id and request.user and request.user.is_authenticated:
            addr = Address.objects.filter(id=address_id, user=request.user).first()
            if addr:
                lat = addr.latitude
                lng = addr.longitude

        if lat is None or lng is None:
            lat = restaurant.latitude
            lng = restaurant.longitude
            is_estimated_location = True

        fee_info = calculate_order_pricing(
            restaurant,
            lat,
            lng,
            subtotal=subtotal,
            total_weight_kg=total_weight_kg,
            total_items_count=total_items_count,
        )

        coupon_code = str(request.data.get('coupon_code') or '').strip().upper()
        discount_amount = Decimal('0.00')
        coupon_valid = False
        coupon_error = None
        if coupon_code:
            if not (request.user and request.user.is_authenticated):
                coupon_error = 'سجل الدخول لتطبيق كوبون الخصم'
            else:
                from apps.promotions.models import Coupon
                from apps.promotions.services import validate_coupon_eligibility
                from rest_framework import serializers as drf_serializers

                coupon_obj = Coupon.objects.select_related('restaurant').filter(code=coupon_code).first()
                if not coupon_obj:
                    coupon_error = 'كوبون الخصم غير صالح أو منتهي الصلاحية'
                else:
                    try:
                        discount_amount, _ = validate_coupon_eligibility(
                            coupon=coupon_obj,
                            user=request.user,
                            subtotal=subtotal,
                            delivery_fee=fee_info['delivery_fee'],
                            restaurant_id=restaurant.id,
                            preview_mode=False,
                        )
                        coupon_valid = True
                        if (
                            coupon_obj.funded_by == 'PLATFORM'
                            and coupon_obj.discount_type != 'FREE_DELIVERY'
                            and discount_amount > Decimal('0.00')
                        ):
                            fee_info = calculate_order_pricing(
                                restaurant,
                                lat,
                                lng,
                                subtotal=subtotal,
                                platform_coupon_discount=discount_amount,
                                total_weight_kg=total_weight_kg,
                                total_items_count=total_items_count,
                            )
                    except drf_serializers.ValidationError as exc:
                        detail = exc.detail
                        if isinstance(detail, dict):
                            first_val = next(iter(detail.values()), 'كوبون غير صالح')
                            coupon_error = str(first_val[0] if isinstance(first_val, list) else first_val)
                        elif isinstance(detail, list):
                            coupon_error = str(detail[0])
                        else:
                            coupon_error = str(detail)

        delivery_fee = fee_info['delivery_fee']
        original_delivery_fee = fee_info['original_delivery_fee']
        delivery_savings = fee_info['delivery_savings']
        service_fee = fee_info['service_fee']
        heavy_order_fee = fee_info.get('heavy_order_fee', Decimal('0.00'))
        req_assistants = int(fee_info.get('required_assistants') or 0)
        estimated_total = max(Decimal('0.00'), subtotal + delivery_fee + service_fee + heavy_order_fee - discount_amount)

        raw_hint = fee_info.get('subsidy_hint')
        subsidy_hint = None
        if raw_hint:
            subsidy_hint = {
                'unlocked_min_fee': bool(raw_hint['unlocked_min_fee']),
                'is_free_delivery': bool(raw_hint['is_free_delivery']),
                'stage': raw_hint['stage'],
                'target_subtotal': float(raw_hint['target_subtotal']),
                'remaining_amount': float(raw_hint['remaining_amount']),
                'progress_percent': int(raw_hint['progress_percent']),
                'message': raw_hint['message'],
            }

        return Response({
            'subtotal': str(subtotal.quantize(Decimal('0.01'))),
            'delivery_fee': str(delivery_fee.quantize(Decimal('0.01'))),
            'original_delivery_fee': str(original_delivery_fee.quantize(Decimal('0.01'))),
            'delivery_savings': str(delivery_savings.quantize(Decimal('0.01'))),
            'service_fee': str(service_fee.quantize(Decimal('0.01'))),
            'heavy_order_fee': str(heavy_order_fee.quantize(Decimal('0.01'))),
            'required_assistants': req_assistants,
            'discount_amount': str(discount_amount.quantize(Decimal('0.01'))),
            'estimated_total': str(estimated_total.quantize(Decimal('0.01'))),
            'is_surge_applied': bool(fee_info.get('is_surge_applied', False)),
            'surge_percent': float(fee_info.get('surge_percent', 0)),
            'driving_distance_km': float(fee_info.get('driving_distance_km', 0)),
            'currency': str(getattr(restaurant, 'currency_id', 'EGP') or 'EGP'),
            'min_order_amount': str(Decimal(str(fee_info.get('min_order_amount') or '0.00')).quantize(Decimal('0.01'))),
            'min_order_remaining': str(Decimal(str(fee_info.get('min_order_remaining') or '0.00')).quantize(Decimal('0.01'))),
            'below_min_order': bool(fee_info.get('below_min_order', False)),
            'zone_name': str(fee_info.get('zone_name') or ''),
            'subsidy_hint': subsidy_hint,
            'coupon_valid': coupon_valid,
            'coupon_error': coupon_error,
            'is_estimated_location': is_estimated_location,
        })


class CustomerOrderCreateView(generics.CreateAPIView):
    serializer_class = OrderCreateSerializer
    permission_classes = [permissions.IsAuthenticated]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        order = serializer.save()

        # Real-time event to merchant channel
        publish_centrifugo_event(
            channel=f"orders:merchant_{order.restaurant.owner_id}",
            event_type="NEW_ORDER",
            data={'order_id': str(order.id), 'order_number': order.order_number, 'total': str(order.total_amount)}
        )

        return Response(OrderDetailSerializer(order, context={'request': request}).data, status=status.HTTP_201_CREATED)


from core.cache_utils import (
    PreSerializedJSONResponse,
    apply_safe_limit,
    dumps_json_bytes,
    get_cached_bytes,
    set_cached_bytes,
)


def _customer_order_queryset(user):
    return (
        Order.objects.filter(customer=user)
        .select_related(
            'customer',
            'restaurant',
            'restaurant__owner',
            'delivery_address',
            'delivery_trip',
            'delivery_trip__driver',
            'delivery_trip__driver__driver_profile',
        )
        .prefetch_related(
            'items__modifiers',
            'items__menu_item',
            'status_history',
            'returns',
            'returns__driver',
            'returns__driver__driver_profile',
            'returns__customer',
            'returns__restaurant',
            'returns__restaurant__owner',
            'returns__assistance_requests',
            'delivery_trip__assistants__driver',
            'delivery_trip__assistants__driver__driver_profile',
        )
    )


class CustomerOrderListView(generics.ListAPIView):
    serializer_class = OrderDetailSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return apply_safe_limit(_customer_order_queryset(self.request.user), self.request, default_limit=50, max_limit=200)


class CustomerOrderDetailView(generics.RetrieveAPIView):
    serializer_class = OrderDetailSerializer
    permission_classes = [permissions.IsAuthenticated]
    lookup_field = 'id'

    def get_queryset(self):
        return _customer_order_queryset(self.request.user)


class CustomerOrderRouteView(APIView):
    """GET /api/v1/customer/orders/<uuid:id>/route/ — Dedicated cached route polyline endpoint (keeps OrderSerializer non-blocking)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, id):
        order = (
            Order.objects.filter(id=id, customer=request.user)
            .select_related('restaurant', 'delivery_address', 'delivery_trip', 'delivery_trip__driver', 'delivery_trip__driver__driver_profile')
            .first()
        )
        if not order:
            return Response({'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        trip = getattr(order, 'delivery_trip', None)
        if not trip or order.status in (Order.Status.DELIVERED, Order.Status.CANCELLED):
            return Response({'route_polyline': '', 'cached': True})

        cache_key = f"order_route:{trip.id}:{trip.status}"
        cached = cache.get(cache_key)
        if cached:
            return Response({'route_polyline': cached, 'cached': True})

        from apps.deliveries.osrm_service import get_driving_route
        rest_lat = getattr(order.restaurant, 'latitude', None)
        rest_lng = getattr(order.restaurant, 'longitude', None)
        addr = getattr(order, 'delivery_address_snapshot', None) or {}
        cust_lat = addr.get('latitude') if isinstance(addr, dict) else None
        cust_lng = addr.get('longitude') if isinstance(addr, dict) else None
        if (cust_lat is None or cust_lng is None) and order.delivery_address:
            cust_lat = order.delivery_address.latitude
            cust_lng = order.delivery_address.longitude

        driver = trip.driver
        prof = getattr(driver, 'driver_profile', None) if driver else None
        driver_lat = getattr(prof, 'current_latitude', None)
        driver_lng = getattr(prof, 'current_longitude', None)

        orig_lat, orig_lng, dst_lat, dst_lng = None, None, None, None
        if trip.status in ('ACCEPTED', 'ARRIVED_AT_STORE') and driver_lat and driver_lng and rest_lat and rest_lng:
            orig_lat, orig_lng, dst_lat, dst_lng = float(driver_lat), float(driver_lng), float(rest_lat), float(rest_lng)
        elif rest_lat and rest_lng and cust_lat and cust_lng:
            orig_lat, orig_lng, dst_lat, dst_lng = float(rest_lat), float(rest_lng), float(cust_lat), float(cust_lng)

        polyline = ''
        if orig_lat is not None and dst_lat is not None:
            osrm_res = get_driving_route(orig_lat, orig_lng, dst_lat, dst_lng, overview=True)
            if osrm_res and osrm_res.get('polyline'):
                polyline = osrm_res['polyline']
                cache.set(cache_key, polyline, timeout=60)
        return Response({'route_polyline': polyline, 'cached': False})


def _refund_or_release_order(order, note_prefix="استرداد قيمة الطلب الملغي"):
    """Refund customer wallet or release CARD pre-auth hold when an order is cancelled/rejected."""
    if order.payment_method == Order.PaymentMethod.WALLET and order.payment_status == Order.PaymentStatus.PAID:
        refund_amount = Decimal(str(order.total_amount))
        if refund_amount > Decimal('0.00'):
            wallet, _ = Wallet.objects.select_for_update().get_or_create(
                user=order.customer,
                defaults={'currency': order.currency or 'EGP', 'balance': Decimal('0.00')}
            )
            wallet.balance = Decimal(str(wallet.balance)) + refund_amount
            wallet.save(update_fields=['balance', 'updated_at'])
            Transaction.objects.create(
                wallet=wallet,
                amount=refund_amount,
                transaction_type=Transaction.Types.REFUND,
                reference_id=f"REF-{order.order_number}",
                description=f"{note_prefix} #{order.order_number}"
            )
        order.payment_status = Order.PaymentStatus.REFUNDED
        order.save(update_fields=['payment_status', 'updated_at'])
    elif order.payment_method == Order.PaymentMethod.CARD:
        if Decimal(str(order.preauth_hold_amount)) > Decimal('0.00') or order.payment_status == Order.PaymentStatus.PAID:
            order.preauth_hold_amount = Decimal('0.00')
            order.payment_status = Order.PaymentStatus.REFUNDED
            order.save(update_fields=['preauth_hold_amount', 'payment_status', 'updated_at'])

    # F16: Restore coupon usage upon cancellation / rejection
    try:
        from apps.promotions.models import CouponUsage
        usages = CouponUsage.objects.filter(order=order)
        if usages.exists():
            usages.delete()
        else:
            coupon = getattr(order, 'coupon', None)
            if coupon and order.customer:
                usage = CouponUsage.objects.filter(coupon=coupon, user=order.customer).order_by('-used_at').first()
                if usage:
                    usage.delete()
    except Exception:
        pass


class CustomerCancelOrderView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, id):
        with transaction.atomic():
            try:
                order = Order.objects.select_for_update().get(id=id, customer=request.user)
            except Order.DoesNotExist:
                return Response({'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)

            if order.status != Order.Status.PENDING:
                return Response({'error': 'لا يمكن إلغاء الطلب بعد قبوله والبدء في تجهيزه من قِبل المطعم'}, status=status.HTTP_400_BAD_REQUEST)

            order.transition_to(Order.Status.CANCELLED, note="تم الإلغاء بواسطة العميل")
            _refund_or_release_order(order, note_prefix="استرداد قيمة الطلب الملغي")

        publish_centrifugo_event(
            channel=f"orders:order_{order.id}",
            event_type="ORDER_CANCELLED",
            data={'order_id': str(order.id), 'status': Order.Status.CANCELLED}
        )
        return Response({'message': 'تم إلغاء الطلب بنجاح', 'order': OrderDetailSerializer(order, context={'request': request}).data})


class MerchantOrderListView(generics.ListAPIView):
    serializer_class = OrderDetailSerializer
    permission_classes = [permissions.IsAuthenticated]
    live_only = False

    def get_queryset(self):
        user = self.request.user
        qs = Order.objects.filter(restaurant__owner=user).select_related(
            'customer',
            'restaurant',
            'restaurant__owner',
            'delivery_address',
            'delivery_trip',
            'delivery_trip__driver',
            'delivery_trip__driver__driver_profile',
        ).prefetch_related(
            'items__modifiers',
            'items__menu_item',
            'status_history',
            'returns',
            'returns__driver',
            'returns__driver__driver_profile',
            'returns__customer',
            'returns__restaurant',
            'returns__restaurant__owner',
            'delivery_trip__assistants__driver',
        ).order_by('-created_at')

        # Live / active-only filter
        live_param = str(self.request.query_params.get('live_only', '')).strip().lower()
        if self.live_only or live_param in ('1', 'true', 'yes'):
            qs = qs.filter(status__in=ACTIVE_ORDER_STATUSES)

        # Status filter
        status_filter = self.request.query_params.get('status')
        if status_filter and status_filter.upper() != 'ALL':
            qs = qs.filter(status=status_filter.upper())

        # Search filter (order number, customer phone, customer name)
        search_query = self.request.query_params.get('search')
        if search_query:
            search_query = search_query.strip()
            qs = qs.filter(
                Q(order_number__icontains=search_query) |
                Q(customer__phone_number__icontains=search_query) |
                Q(customer__first_name__icontains=search_query) |
                Q(customer__last_name__icontains=search_query) |
                Q(customer__username__icontains=search_query)
            )

        # Payment method filter
        payment_method = self.request.query_params.get('payment_method')
        if payment_method and payment_method.upper() != 'ALL':
            qs = qs.filter(payment_method=payment_method.upper())

        # Date range filters
        date_from = self.request.query_params.get('date_from')
        date_to = self.request.query_params.get('date_to')
        if date_from:
            try:
                dt_from = datetime.fromisoformat(date_from)
                qs = qs.filter(created_at__gte=dt_from)
            except (ValueError, TypeError):
                pass
        if date_to:
            try:
                dt_to = datetime.fromisoformat(date_to)
                qs = qs.filter(created_at__lte=dt_to)
            except (ValueError, TypeError):
                pass

        return qs

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        if 'page' in request.query_params:
            paginator = MerchantOrdersPagination()
            page = paginator.paginate_queryset(queryset, request, view=self)
            if page is not None:
                serializer = self.get_serializer(page, many=True)
                return paginator.get_paginated_response(serializer.data)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)


class MerchantOrderDetailView(generics.RetrieveAPIView):
    serializer_class = OrderDetailSerializer
    permission_classes = [permissions.IsAuthenticated]
    lookup_field = 'id'

    def get_queryset(self):
        return Order.objects.filter(
            restaurant__owner=self.request.user
        ).select_related(
            'customer',
            'restaurant',
            'restaurant__owner',
            'delivery_address',
            'delivery_trip',
            'delivery_trip__driver',
            'delivery_trip__driver__driver_profile',
        ).prefetch_related(
            'items__modifiers',
            'items__menu_item',
            'status_history',
            'returns',
            'returns__driver',
            'returns__driver__driver_profile',
            'returns__customer',
            'returns__restaurant',
            'returns__restaurant__owner',
            'delivery_trip__assistants__driver',
        )


class MerchantUpdateOrderStatusView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, id):
        return self.post(request, id)

    def post(self, request, id):
        new_status = request.data.get('status')
        prep_time = request.data.get('prep_time_minutes') or request.data.get('prep_time') or request.data.get('estimated_prep_time')
        reason = request.data.get('reason', '')

        with transaction.atomic():
            try:
                order = Order.objects.select_for_update().select_related(
                    'restaurant', 'restaurant__owner', 'customer'
                ).get(id=id, restaurant__owner=request.user)
            except Order.DoesNotExist:
                return Response({'error': 'الطلب غير موجود أو لا تملك صلاحية إدارته'}, status=status.HTTP_404_NOT_FOUND)

            valid_transitions = [
                Order.Status.CONFIRMED,
                Order.Status.PREPARING,
                Order.Status.READY_FOR_PICKUP,
                Order.Status.CANCELLED
            ]

            from apps.restaurants.models import Restaurant
            if order.restaurant.delivery_mode == Restaurant.DeliveryMode.STORE_OWN_FLEET:
                valid_transitions.extend([Order.Status.ON_THE_WAY, Order.Status.DELIVERED])

            if new_status not in valid_transitions:
                return Response({'error': f'الحالة غير صالحة. الحالات المسموحة: {valid_transitions}'}, status=status.HTTP_400_BAD_REQUEST)

            old_status = order.status
            if old_status == Order.Status.CANCELLED and new_status == Order.Status.CANCELLED:
                return Response({'error': 'الطلب ملغي بالفعل'}, status=status.HTTP_400_BAD_REQUEST)

            if old_status in [Order.Status.DELIVERED, Order.Status.CANCELLED] and new_status != old_status:
                return Response(
                    {'error': f'لا يمكن تغيير حالة الطلب بعد الوصول إلى الحالة النهائية {old_status}'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            if prep_time:
                order.prep_time_minutes = int(prep_time)
                order.save(update_fields=['prep_time_minutes'])

            if new_status == Order.Status.CANCELLED and reason:
                order.cancellation_reason = reason
                order.save(update_fields=['cancellation_reason'])

            # Require customer OTP BEFORE transitioning STORE_OWN_FLEET order to DELIVERED
            if (
                new_status == Order.Status.DELIVERED
                and order.restaurant.delivery_mode == Restaurant.DeliveryMode.STORE_OWN_FLEET
                and not order.is_platform_overflow
                and order.store_delivery_otp
            ):
                entered_otp = str(request.data.get('delivery_otp') or request.data.get('otp') or '').strip()
                if not entered_otp:
                    return Response({'error': 'يرجى إدخال كود التحقق (OTP) من العميل لتأكيد التسليم.'}, status=status.HTTP_400_BAD_REQUEST)
                if entered_otp != str(order.store_delivery_otp).strip():
                    return Response({'error': 'كود التحقق (OTP) غير صحيح.'}, status=status.HTTP_400_BAD_REQUEST)

            if old_status != new_status:
                order.transition_to(new_status, note=reason or f"تحديث الحالة بواسطة المطعم إلى {new_status}")

            if new_status == Order.Status.CANCELLED:
                _refund_or_release_order(order, note_prefix="استرداد قيمة الطلب المرفوض/الملغي من المتجر")
                try:
                    from apps.deliveries.models import DeliveryTrip, DeliveryOffer
                    DeliveryOffer.objects.filter(
                        order=order,
                        status=DeliveryOffer.Status.PENDING,
                    ).update(status=DeliveryOffer.Status.REVOKED)
                    trip = DeliveryTrip.objects.select_related('driver').filter(order=order).first()
                    if trip and trip.status not in [DeliveryTrip.Status.COMPLETED, DeliveryTrip.Status.CANCELLED]:
                        assigned_driver = trip.driver
                        trip.status = DeliveryTrip.Status.CANCELLED
                        trip.save(update_fields=['status'])
                        if assigned_driver:
                            from apps.deliveries.batching import sync_driver_busy_flag, update_batch_status_if_complete
                            sync_driver_busy_flag(assigned_driver, exclude_trip_id=trip.id)
                            if trip.batch_id:
                                update_batch_status_if_complete(trip.batch_id)
                            publish_centrifugo_event(
                                f"orders:driver_{assigned_driver.id}",
                                "TRIP_CANCELLED",
                                {
                                    'event': 'TRIP_CANCELLED',
                                    'trip_id': str(trip.id),
                                    'order_id': str(order.id),
                                    'order_number': order.order_number,
                                    'reason': reason or 'تم إلغاء الطلب من المتجر',
                                },
                            )
                            send_fcm_push_notification_async(
                                user_id=assigned_driver.id,
                                title=f"تم إلغاء الرحلة #{order.order_number} ❌",
                                body=reason or 'قام المتجر بإلغاء الطلب',
                                data={
                                    'event': 'TRIP_CANCELLED',
                                    'trip_id': str(trip.id),
                                    'order_id': str(order.id),
                                    'order_number': order.order_number,
                                },
                                channel_id='offers_urgent_v2',
                                priority='high',
                            )
                except Exception:
                    pass

            # F9: Idempotent commission deduction on STORE_OWN_FLEET COD orders (lower own-fleet default %)
            if new_status == Order.Status.DELIVERED and order.restaurant.delivery_mode == Restaurant.DeliveryMode.STORE_OWN_FLEET and not order.is_platform_overflow:
                update_fields = []
                if not order.is_settled_with_merchant:
                    order.is_settled_with_merchant = True
                    update_fields.append('is_settled_with_merchant')

                if order.payment_method == Order.PaymentMethod.COD and not order.is_commission_deducted:
                    from apps.accounts.models import PlatformSetting
                    platform_setting = PlatformSetting.get_settings()
                    if order.restaurant.commission_rate is not None:
                        comm_rate = Decimal(str(order.restaurant.commission_rate))
                    else:
                        comm_rate = Decimal(str(getattr(platform_setting, 'own_fleet_commission_percent', None) or Decimal('10.00')))
                    # Net platform commission on STORE_OWN_FLEET applies on total customer bill (subtotal + delivery_fee)
                    billable_base = Decimal(str(order.subtotal or 0)) + Decimal(str(order.delivery_fee or 0))
                    comm_amount = round(billable_base * (comm_rate / Decimal('100.0')), 2)

                    merchant_user = order.restaurant.owner
                    currency_code = order.restaurant.currency_id or 'EGP'
                    wallet, _ = Wallet.objects.select_for_update().get_or_create(
                        user=merchant_user,
                        defaults={'currency': currency_code, 'balance': Decimal('0.00')}
                    )
                    wallet.balance = Decimal(str(wallet.balance)) - comm_amount
                    wallet.save(update_fields=['balance', 'updated_at'])

                    Transaction.objects.create(
                        wallet=wallet,
                        amount=-comm_amount,
                        transaction_type=Transaction.Types.PAYOUT,
                        reference_id=f"COMM-{str(order.id)[:8]}",
                        description=f"عمولة المنصة عن طلب أسطول المتجر الخاص #{order.order_number}"
                    )
                    order.is_commission_deducted = True
                    update_fields.append('is_commission_deducted')

                if update_fields:
                    order.save(update_fields=update_fields)

        # Trigger auto-dispatch ONCE when order enters CONFIRMED/PREPARING (ONLY if platform managed)
        if new_status in [Order.Status.CONFIRMED, Order.Status.PREPARING]:
            if order.restaurant.delivery_mode == Restaurant.DeliveryMode.PLATFORM_MANAGED:
                from django.core.cache import cache as _dj_cache
                dispatch_key = f"dispatch_scheduled:{order.id}"
                if _dj_cache.add(dispatch_key, 1, timeout=3600):
                    try:
                        import inngest
                        from core.inngest_client import inngest_client
                        inngest_client.send_sync(
                            inngest.Event(
                                id=f"order-prep-{order.id}",
                                name="order/prep.scheduled",
                                data={"order_id": str(order.id), "prep_minutes": order.prep_time_minutes or 25}
                            )
                        )
                    except Exception as exc:
                        _dj_cache.delete(dispatch_key)
                        import logging as _logging
                        _logging.getLogger(__name__).error(
                            "Failed to schedule auto-dispatch for order %s: %s", order.order_number, exc
                        )
                        try:
                            publish_centrifugo_event(
                                "supervisor:operations",
                                "DISPATCH_FAILED_ALERT",
                                {
                                    'type': 'DISPATCH_SCHEDULE_FAILED',
                                    'order_id': str(order.id),
                                    'order_number': order.order_number,
                                    'restaurant_name': order.restaurant.name if order.restaurant else '',
                                    'message': f"تعذرت الجدولة الآلية للطلب #{order.order_number} — يرجى التعيين اليدوي من لوحة المشرف.",
                                },
                            )
                        except Exception:
                            pass

        # Real-time event to customer and order tracking
        publish_centrifugo_event(
            channel=f"orders:order_{order.id}",
            event_type="STATUS_CHANGED",
            data={'order_id': str(order.id), 'status': order.status, 'status_display': order.get_status_display()}
        )

        return Response({'message': 'تم تحديث حالة الطلب', 'order': OrderDetailSerializer(order, context={'request': request}).data})


class MerchantConfirmWeightsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, id):
        items_data = request.data.get('items', [])
        if not items_data:
            return Response({'error': 'يرجى تزويد قائمة الأوزان الفعلية للأصناف'}, status=status.HTTP_400_BAD_REQUEST)

        from apps.menus.models import MenuItem

        with transaction.atomic():
            try:
                order = Order.objects.select_for_update().get(id=id, restaurant__owner=request.user)
            except Order.DoesNotExist:
                return Response({'error': 'الطلب غير موجود أو لا تملك صلاحية إدارته'}, status=status.HTTP_404_NOT_FOUND)

            if order.status in [Order.Status.DELIVERED, Order.Status.CANCELLED]:
                return Response({'error': 'لا يمكن تعديل أوزان طلب مكتمل أو ملغي'}, status=status.HTTP_400_BAD_REQUEST)

            if order.is_weight_confirmed:
                return Response({'error': 'تم تأكيد الأوزان لهذا الطلب مسبقاً'}, status=status.HTTP_400_BAD_REQUEST)

            initial_authorized = Decimal(str(order.total_amount))
            initial_hold = Decimal(str(order.preauth_hold_amount))

            updated_items_count = 0
            for item_entry in items_data:
                item_id = item_entry.get('item_id') or item_entry.get('id')
                actual_w = item_entry.get('actual_weight')
                if not item_id or actual_w is None:
                    continue

                try:
                    actual_weight = Decimal(str(actual_w))
                except (InvalidOperation, ValueError, TypeError):
                    transaction.set_rollback(True)
                    return Response({'error': f'قيمة الوزن الفعلي غير صالحة للصنف: {actual_w}'}, status=status.HTTP_400_BAD_REQUEST)

                if not actual_weight.is_finite():
                    transaction.set_rollback(True)
                    return Response({'error': f'قيمة الوزن الفعلي غير صالحة للصنف: {actual_w}'}, status=status.HTTP_400_BAD_REQUEST)

                if actual_weight < Decimal('0.000') or (
                    actual_weight == Decimal('0.000')
                    and order.payment_method not in [Order.PaymentMethod.CARD, Order.PaymentMethod.WALLET]
                ):
                    transaction.set_rollback(True)
                    return Response({'error': 'يجب أن يكون الوزن الفعلي أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)

                try:
                    order_item = order.items.get(id=item_id)
                except OrderItem.DoesNotExist:
                    continue

                order_item.actual_weight = actual_weight
                order_item.is_weighted = True
                updated_items_count += 1

                if actual_weight == Decimal('0.000'):
                    order_item.total_price = Decimal('0.00')
                else:
                    # Recalculate price
                    unit_price = order_item.unit_price
                    pricing_unit = getattr(order_item.menu_item, 'pricing_unit', MenuItem.PricingUnit.PIECE) if order_item.menu_item else MenuItem.PricingUnit.PIECE

                    if pricing_unit == MenuItem.PricingUnit.GRAM:
                        base_line_price = round((unit_price / Decimal('1000')) * actual_weight, 2)
                    else:
                        base_line_price = round(unit_price * actual_weight, 2)

                    modifiers_delta = sum((Decimal(str(m.price_delta)) for m in order_item.modifiers.all()), Decimal('0.00'))
                    order_item.total_price = base_line_price + modifiers_delta

                order_item.save(update_fields=['actual_weight', 'is_weighted', 'total_price'])

            if updated_items_count == 0:
                transaction.set_rollback(True)
                return Response({'error': 'لم يتم تحديث أي صنف، يرجى التأكد من معرفات الأصناف والأوزان'}, status=status.HTTP_400_BAD_REQUEST)

            # Recalculate order subtotal and final total
            new_subtotal = sum((i.total_price for i in order.items.all()), Decimal('0.00'))
            exact_total = max(
                Decimal('0.00'),
                new_subtotal
                + order.delivery_fee
                + (order.service_fee or Decimal('0.00'))
                + (order.heavy_order_fee or Decimal('0.00'))
                - order.discount_amount,
            )

            # Enforce pre-auth hold ceiling on CARD orders when hold was placed (reject extreme overruns)
            if order.payment_method == Order.PaymentMethod.CARD and initial_hold > Decimal('0.00') and exact_total > initial_authorized * Decimal('1.3'):
                transaction.set_rollback(True)
                return Response(
                    {'error': 'إجمالي الفاتورة بعد الوزن الفعلي يتجاوز سقف الحجز المسبق المعتمد'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            captured_amount = exact_total
            released_hold = max(Decimal('0.00'), initial_authorized - exact_total)

            if order.payment_method == Order.PaymentMethod.CARD:
                order.payment_status = Order.PaymentStatus.PAID
            elif order.payment_method == Order.PaymentMethod.WALLET and order.payment_status == Order.PaymentStatus.PAID:
                if released_hold > Decimal('0.00'):
                    wallet, _ = Wallet.objects.select_for_update().get_or_create(
                        user=order.customer,
                        defaults={'currency': order.currency or 'EGP', 'balance': Decimal('0.00')}
                    )
                    wallet.balance = Decimal(str(wallet.balance)) + released_hold
                    wallet.save(update_fields=['balance', 'updated_at'])
                    Transaction.objects.create(
                        wallet=wallet,
                        amount=released_hold,
                        transaction_type=Transaction.Types.REFUND,
                        reference_id=f"WGT-REF-{order.order_number}",
                        description=f"استرداد فرق الوزن الفعلي للطلب #{order.order_number}"
                    )
                elif exact_total > initial_authorized:
                    extra_delta = exact_total - initial_authorized
                    wallet = Wallet.objects.select_for_update().filter(user=order.customer).first()
                    if wallet is None or Decimal(str(wallet.balance)) < extra_delta:
                        transaction.set_rollback(True)
                        return Response(
                            {'error': 'رصيد المحفظة غير كافٍ لتغطية الزيادة في الوزن'},
                            status=status.HTTP_400_BAD_REQUEST
                        )
                    wallet.balance = Decimal(str(wallet.balance)) - extra_delta
                    wallet.save(update_fields=['balance', 'updated_at'])
                    Transaction.objects.create(
                        wallet=wallet,
                        amount=-extra_delta,
                        transaction_type=Transaction.Types.ORDER_PAYMENT,
                        reference_id=f"WGT-ADD-{order.order_number}",
                        description=f"خصم فرق زيادة الوزن الفعلي للطلب #{order.order_number}"
                    )

            order.subtotal = new_subtotal
            order.total_amount = exact_total
            order.preauth_hold_amount = Decimal('0.00')
            order.is_weight_confirmed = True

            order.save(update_fields=[
                'subtotal', 'total_amount', 'preauth_hold_amount',
                'is_weight_confirmed', 'payment_status', 'updated_at'
            ])

        # Real-time event to customer channel
        publish_centrifugo_event(
            channel=f"orders:order_{order.id}",
            event_type="order.weight_confirmed",
            data={
                'order_id': str(order.id),
                'order_number': order.order_number,
                'subtotal': float(order.subtotal),
                'total_amount': float(order.total_amount),
                'captured_amount': float(captured_amount),
                'released_hold': float(released_hold),
                'preauth_hold_amount': 0.0,
                'is_weight_confirmed': True,
                'items': [
                    {
                        'id': str(i.id),
                        'item_name': i.item_name,
                        'actual_weight': float(i.actual_weight) if i.actual_weight is not None else None,
                        'total_price': float(i.total_price)
                    }
                    for i in order.items.all()
                ]
            }
        )

        return Response({
            'message': 'تم تأكيد الوزن الفعلي وإعادة احتساب إجمالي الفاتورة بنجاح',
            'captured_amount': float(captured_amount),
            'released_hold': float(released_hold),
            'order': OrderDetailSerializer(order, context={'request': request}).data
        }, status=status.HTTP_200_OK)


class MerchantAnalyticsView(APIView):
    """
    GET /api/v1/merchant/orders/analytics/?range=today|week|month
    (and /api/v1/merchant/analytics/?range=today|week|month)
    Real aggregated merchant sales, trends, top items, and peak hours cached in Redis (TTL 30s).
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        range_key = str(request.query_params.get('range', 'week') or 'week').strip().lower()
        if range_key not in ('today', 'week', 'month'):
            range_key = 'week'

        cache_key = f"merchant_analytics:{user.id}:{range_key}"
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(cached_bytes, status=status.HTTP_200_OK, headers={'X-Cache': 'HIT'})

        from apps.restaurants.models import Restaurant

        if user.is_staff or user.is_superuser or getattr(user, 'role', '') == 'ADMIN':
            restaurants_qs = Restaurant.objects.all()
            base_orders = Order.objects.all()
        else:
            restaurants_qs = Restaurant.objects.filter(owner=user)
            base_orders = Order.objects.filter(restaurant__owner=user)

        restaurant = restaurants_qs.first()
        restaurant_rating = float(restaurant.rating) if (restaurant and restaurant.rating is not None) else 0.0

        now = timezone.localtime(timezone.now())
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

        if range_key == 'today':
            current_start = today_start
            prev_start = today_start - timedelta(days=1)
            prev_end = today_start
        elif range_key == 'month':
            current_start = today_start - timedelta(days=29)
            prev_start = current_start - timedelta(days=30)
            prev_end = current_start
        else:  # week
            current_start = today_start - timedelta(days=6)
            prev_start = current_start - timedelta(days=7)
            prev_end = current_start

        window_orders = base_orders.filter(created_at__gte=current_start, created_at__lte=now)
        delivered_qs = window_orders.filter(status=Order.Status.DELIVERED)

        total_revenue = float(
            delivered_qs.aggregate(total=Coalesce(Sum('total_amount'), Decimal('0.00')))['total'] or 0.0
        )
        previous_revenue = float(
            base_orders.filter(
                status=Order.Status.DELIVERED,
                created_at__gte=prev_start,
                created_at__lt=prev_end,
            ).aggregate(total=Coalesce(Sum('total_amount'), Decimal('0.00')))['total']
            or 0.0
        )

        if previous_revenue > 0:
            revenue_trend_pct = round(((total_revenue - previous_revenue) / previous_revenue) * 100.0, 1)
        elif total_revenue > 0:
            revenue_trend_pct = 100.0
        else:
            revenue_trend_pct = 0.0

        completed_orders = delivered_qs.count()
        cancelled_orders = window_orders.filter(status=Order.Status.CANCELLED).count()
        active_orders = base_orders.filter(status__in=ACTIVE_ORDER_STATUSES).count()
        avg_order_value = round(total_revenue / completed_orders, 2) if completed_orders > 0 else 0.0
        total_finalized = completed_orders + cancelled_orders
        completion_rate_pct = (
            round((completed_orders / total_finalized) * 100.0, 1) if total_finalized > 0 else 0.0
        )

        # Time-series buckets
        series = []
        if range_key == 'today':
            hourly_rows = (
                delivered_qs.annotate(bucket=TruncHour('created_at'))
                .values('bucket')
                .annotate(
                    revenue=Coalesce(Sum('total_amount'), Decimal('0.00')),
                    orders=Count('id'),
                )
            )
            by_hour = {}
            for row in hourly_rows:
                b = row['bucket']
                if b is None:
                    continue
                hr = timezone.localtime(b).hour if timezone.is_aware(b) else b.hour
                prev_rev, prev_cnt = by_hour.get(hr, (0.0, 0))
                by_hour[hr] = (prev_rev + float(row['revenue'] or 0.0), prev_cnt + int(row['orders'] or 0))

            for hr in range(24):
                rev, cnt = by_hour.get(hr, (0.0, 0))
                series.append({
                    'label': f'{hr:02d}:00',
                    'revenue': round(rev, 2),
                    'orders': cnt,
                })
        else:
            daily_rows = (
                delivered_qs.annotate(bucket=TruncDate('created_at'))
                .values('bucket')
                .annotate(
                    revenue=Coalesce(Sum('total_amount'), Decimal('0.00')),
                    orders=Count('id'),
                )
            )
            by_date = {}
            for row in daily_rows:
                b = row['bucket']
                if b is None:
                    continue
                by_date[b] = (float(row['revenue'] or 0.0), int(row['orders'] or 0))

            num_days = 7 if range_key == 'week' else 30
            start_day = current_start.date()
            for offset in range(num_days):
                day_dt = start_day + timedelta(days=offset)
                rev, cnt = by_date.get(day_dt, (0.0, 0))
                label = (
                    ARABIC_WEEKDAYS[day_dt.weekday()]
                    if range_key == 'week'
                    else f'{day_dt.day:02d}/{day_dt.month:02d}'
                )
                series.append({
                    'label': label,
                    'revenue': round(rev, 2),
                    'orders': cnt,
                })

        # Top 5 items by quantity
        top_items_rows = (
            OrderItem.objects.filter(order__in=delivered_qs)
            .values('menu_item_id', 'item_name', 'menu_item__image')
            .annotate(
                total_qty=Coalesce(Sum('quantity'), 0),
                total_rev=Coalesce(Sum('total_price'), Decimal('0.00')),
            )
            .order_by('-total_qty', '-total_rev')[:5]
        )
        top_items = []
        for row in top_items_rows:
            img_path = row.get('menu_item__image')
            img_url = None
            if img_path:
                try:
                    raw_url = str(img_path) if str(img_path).startswith(('http://', 'https://')) else default_storage.url(img_path)
                    img_url = build_imgproxy_url(raw_url, request=request, width=160, height=160, quality=75) or raw_url
                except Exception:
                    img_url = None
            top_items.append({
                'id': str(row['menu_item_id']) if row['menu_item_id'] else row['item_name'],
                'name': row['item_name'],
                'quantity': int(row['total_qty'] or 0),
                'revenue': round(float(row['total_rev'] or 0.0), 2),
                'image': img_url,
            })

        # Top 3 peak hours by completed order count
        peak_hour_rows = (
            delivered_qs.annotate(bucket=TruncHour('created_at'))
            .values('bucket')
            .annotate(orders=Count('id'))
        )
        hour_totals: dict[int, int] = {}
        for row in peak_hour_rows:
            b = row['bucket']
            if b is None:
                continue
            hr = timezone.localtime(b).hour if timezone.is_aware(b) else b.hour
            hour_totals[hr] = hour_totals.get(hr, 0) + int(row['orders'] or 0)

        sorted_hours = sorted(hour_totals.items(), key=lambda item: (-item[1], item[0]))[:3]
        peak_hours = [
            {
                'hour': int(hr),
                'label': _format_arabic_hour(int(hr)),
                'orders': int(cnt),
            }
            for hr, cnt in sorted_hours
            if cnt > 0
        ]

        payload = {
            'range': range_key,
            'restaurant_rating': round(restaurant_rating, 2),
            'summary': {
                'total_revenue': round(total_revenue, 2),
                'previous_revenue': round(previous_revenue, 2),
                'revenue_trend_pct': revenue_trend_pct,
                'completed_orders': completed_orders,
                'cancelled_orders': cancelled_orders,
                'active_orders': active_orders,
                'avg_order_value': avg_order_value,
                'completion_rate_pct': completion_rate_pct,
            },
            'series': series,
            'top_items': top_items,
            'peak_hours': peak_hours,
        }

        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, timeout=30)
        return PreSerializedJSONResponse(raw_bytes, status=status.HTTP_200_OK, headers={'X-Cache': 'MISS'})


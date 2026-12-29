import logging
import secrets
from decimal import Decimal
from django.core.cache import cache
from django.utils import timezone
from django.db import transaction
from django.db.models import Sum
from rest_framework import permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response

from apps.accounts.models import User, PlatformSetting
from apps.restaurants.models import Restaurant
from apps.orders.models import Order
from apps.deliveries.models import DriverProfile, ShiftSettlement
from apps.deliveries.permissions import IsApprovedDriver
from apps.deliveries.serializers import ShiftSettlementSerializer
from apps.payments.models import Wallet, Transaction
from apps.notifications.services import publish_centrifugo_event

logger = logging.getLogger(__name__)


class DriverPendingSettlementsView(APIView):
    """
    Returns pending shift settlements for the authenticated driver.
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request):
        settlements = ShiftSettlement.objects.filter(
            driver=request.user,
            status=ShiftSettlement.Status.PENDING
        ).select_related('restaurant').prefetch_related('orders').order_by('-created_at')

        serializer = ShiftSettlementSerializer(settlements, many=True)
        return Response({
            'count': len(serializer.data),
            'settlements': serializer.data
        }, status=status.HTTP_200_OK)


class DriverVerifySettlementOTPView(APIView):
    """
    Verifies the 6-digit OTP code provided by the merchant to finalize shift cash settlement.
    Clears the driver's cash_in_hand for those orders, records settlement as completed,
    and automatically deducts platform commission from merchant's wallet balance.
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request):
        otp_code = str(request.data.get('otp_code') or request.data.get('otp') or '').strip()
        settlement_id = request.data.get('settlement_id')
        restaurant_id = request.data.get('restaurant_id') or request.data.get('restaurant')

        if not otp_code:
            return Response({'error': 'يرجى إدخال رمز التحقق (OTP)'}, status=status.HTTP_400_BAD_REQUEST)

        qs = ShiftSettlement.objects.filter(
            driver=request.user,
            status=ShiftSettlement.Status.PENDING,
            otp_code=otp_code
        )
        if settlement_id:
            qs = qs.filter(id=settlement_id)
        if restaurant_id:
            qs = qs.filter(restaurant_id=restaurant_id)

        settlement = qs.first()
        if not settlement:
            return Response({
                'error': 'رمز التحقق (OTP) غير صحيح أو انتهت صلاحية التسوية'
            }, status=status.HTTP_400_BAD_REQUEST)

        if settlement.is_expired:
            return Response({
                'error': 'انتهت صلاحية رمز التحقق (OTP) للتسوية (صالح لمدة ساعتين فقط). يرجى مطالبة التاجر بإنشاء رمز جديد.'
            }, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            settlement = ShiftSettlement.objects.select_for_update().filter(
                id=settlement.id,
                status=ShiftSettlement.Status.PENDING
            ).first()
            if not settlement:
                return Response({
                    'error': 'تمت معالجة هذه التسوية مسبقاً أو تم إلغاؤها'
                }, status=status.HTTP_400_BAD_REQUEST)

            settlement.status = ShiftSettlement.Status.COMPLETED
            settlement.settled_at = timezone.now()
            settlement.save(update_fields=['status', 'settled_at'])

            # 1. Clear driver cash_in_hand
            profile, _ = DriverProfile.objects.get_or_create(user=request.user)
            # Reduce driver cash_in_hand by total goods amount (or the collected COD)
            profile.cash_in_hand = max(Decimal('0.00'), profile.cash_in_hand - settlement.total_goods_amount)
            profile.save(update_fields=['cash_in_hand'])

            # 2. Mark orders as settled with merchant
            settlement.orders.update(is_settled_with_merchant=True)

            # 3. Deduct platform commission from merchant's wallet
            merchant_user = settlement.restaurant.owner
            currency_code = settlement.restaurant.currency_id or 'EGP'
            wallet, _ = Wallet.objects.get_or_create(
                user=merchant_user,
                defaults={'currency': currency_code, 'balance': Decimal('0.00')}
            )
            wallet.balance = Decimal(str(wallet.balance)) - settlement.platform_commission_amount
            wallet.save(update_fields=['balance'])

            Transaction.objects.create(
                wallet=wallet,
                amount=-settlement.platform_commission_amount,
                transaction_type=Transaction.Types.PAYOUT,
                reference_id=f"SETTLE-{str(settlement.id)[:8]}",
                description=f"عمولة المنصة عن تسوية كاش شفت مع الكابتن {request.user.username} - متجر {settlement.restaurant.name}"
            )

        all_settled = not Order.objects.filter(
            delivery_trip__driver=request.user,
            status=Order.Status.DELIVERED,
            payment_method=Order.PaymentMethod.COD,
            is_settled_with_merchant=False,
        ).exists()
        close_shift = bool(request.data.get('close_shift_when_done'))
        if all_settled:
            update_fields = []
            if profile.is_settling_custody:
                profile.is_settling_custody = False
                update_fields.append('is_settling_custody')
            if close_shift and profile.is_online:
                profile.is_online = False
                update_fields.append('is_online')
            if update_fields:
                profile.save(update_fields=update_fields)

        ver_key = f"settlement_route_v:{request.user.id}"
        cache.set(ver_key, (cache.get(ver_key) or 0) + 1, timeout=3600)
        cache.delete_many([
            f"driver_analytics:{request.user.id}",
            'supervisor_cash_reconciliation:v1',
            'supervisor_stats:v1',
            'supervisor_settlement_routes:v1',
        ])

        publish_centrifugo_event(
            channel="supervisor:operations",
            event_type="SETTLEMENT_ROUTE_UPDATED",
            data={
                'driver_id': str(request.user.id),
                'is_settling_custody': bool(profile.is_settling_custody),
                'all_settled': all_settled,
                'remaining_cash_in_hand': float(profile.cash_in_hand),
            },
        )

        # Real-time WebSocket notifications to both parties
        publish_centrifugo_event(
            channel=f"orders:merchant_{settlement.restaurant.owner_id}",
            event_type="SETTLEMENT_COMPLETED",
            data={
                'settlement_id': str(settlement.id),
                'driver_name': request.user.get_full_name() or request.user.username,
                'total_goods_amount': float(settlement.total_goods_amount),
                'platform_commission': float(settlement.platform_commission_amount),
                'settled_at': settlement.settled_at.isoformat()
            }
        )

        publish_centrifugo_event(
            channel=f"driver_{request.user.id}",
            event_type="SETTLEMENT_COMPLETED",
            data={
                'settlement_id': str(settlement.id),
                'restaurant_name': settlement.restaurant.name,
                'total_goods_amount': float(settlement.total_goods_amount),
                'remaining_cash_in_hand': float(profile.cash_in_hand),
                'settled_at': settlement.settled_at.isoformat()
            }
        )

        return Response({
            'message': 'تم التحقق بنجاح وإتمام تسوية الشفت النقدية',
            'settlement': ShiftSettlementSerializer(settlement).data,
            'remaining_cash_in_hand': float(profile.cash_in_hand),
            'all_settled': all_settled,
            'is_online': bool(profile.is_online),
        }, status=status.HTTP_200_OK)


class DriverSettlementRouteView(APIView):
    """
    GET / POST /api/v1/driver/settlement/route/
    Builds a single multi-stop nearest-neighbor route connecting all stores
    where the driver currently owes unsettled COD cash, so the driver can settle
    all custodies in one continuous trip and close their shift.
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def _build_route(self, request, pause_offers=False):
        from .services import build_driver_settlement_route

        profile, _ = DriverProfile.objects.get_or_create(user=request.user)
        platform_setting = PlatformSetting.get_settings()
        cod_ceiling = float(getattr(platform_setting, 'cod_max_ceiling', Decimal('1000.00')) or Decimal('1000.00'))
        cash_in_hand = float(profile.cash_in_hand or 0.0)

        raw_lat = request.query_params.get('lat') or request.data.get('lat')
        raw_lng = request.query_params.get('lng') or request.data.get('lng')
        cur_lat = float(raw_lat) if raw_lat else None
        cur_lng = float(raw_lng) if raw_lng else None

        raw_include = request.query_params.get('include_polyline')
        if raw_include is None and isinstance(request.data, dict) and 'include_polyline' in request.data:
            raw_include = str(request.data.get('include_polyline'))
        include_polyline = str(raw_include if raw_include is not None else 'true').lower() != 'false'

        route_ver = cache.get(f"settlement_route_v:{request.user.id}") or 0
        eff_lat = cur_lat if cur_lat is not None else (float(profile.current_latitude) if profile.current_latitude is not None else None)
        eff_lng = cur_lng if cur_lng is not None else (float(profile.current_longitude) if profile.current_longitude is not None else None)
        lat_grid = f"{eff_lat:.3f}" if eff_lat is not None else "none"
        lng_grid = f"{eff_lng:.3f}" if eff_lng is not None else "none"
        cache_key = f"settlement_route:{request.user.id}:v{route_ver}:{lat_grid}:{lng_grid}:{int(include_polyline)}"

        route_data = cache.get(cache_key)
        if route_data is None:
            route_data = build_driver_settlement_route(
                request.user,
                profile,
                cur_lat=cur_lat,
                cur_lng=cur_lng,
                include_polyline=include_polyline,
            )
            cache.set(cache_key, route_data, timeout=20)

        if pause_offers:
            profile.is_online = False
            profile.is_settling_custody = route_data['stops_count'] > 0
            profile.save(update_fields=['is_online', 'is_settling_custody'])
            cache.delete(f"driver_analytics:{request.user.id}")
            publish_centrifugo_event(
                channel="supervisor:operations",
                event_type="SETTLEMENT_ROUTE_UPDATED",
                data={
                    'driver_id': str(request.user.id),
                    'is_settling_custody': profile.is_settling_custody,
                    'stops_count': route_data['stops_count'],
                },
            )

        return Response({
            **route_data,
            'cash_in_hand': cash_in_hand,
            'cod_max_ceiling': cod_ceiling,
            'ceiling_reached': cash_in_hand >= cod_ceiling and cod_ceiling > 0,
            'is_online': bool(profile.is_online),
            'is_settling_custody': bool(profile.is_settling_custody),
        })

    def get(self, request):
        return self._build_route(request, pause_offers=False)

    def post(self, request):
        if str(request.data.get('action', '')).lower() == 'stop':
            profile, _ = DriverProfile.objects.get_or_create(user=request.user)
            profile.is_settling_custody = False
            profile.save(update_fields=['is_settling_custody'])
            publish_centrifugo_event(
                channel="supervisor:operations",
                event_type="SETTLEMENT_ROUTE_UPDATED",
                data={'driver_id': str(request.user.id), 'is_settling_custody': False},
            )
            return Response({'is_settling_custody': False})
        return self._build_route(request, pause_offers=True)


class MerchantSettlementsListView(APIView):
    """
    Returns list of shift settlements and active unsettled drivers for merchant (supports multi-branch merchants).
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request):
        restaurant_id = request.query_params.get('restaurant_id') or request.query_params.get('restaurant')
        restaurants_qs = Restaurant.objects.filter(owner=request.user)
        if restaurant_id:
            restaurants_qs = restaurants_qs.filter(id=restaurant_id)
        if not restaurants_qs.exists():
            return Response({'error': 'لا يوجد متجر مسجل لهذا الحساب'}, status=status.HTTP_404_NOT_FOUND)

        base_filter = {'restaurant__owner': request.user}
        if restaurant_id:
            base_filter['restaurant_id'] = restaurant_id

        # Past / current settlements across all owned branches (or selected branch)
        settlements = ShiftSettlement.objects.filter(
            **base_filter
        ).select_related('driver', 'restaurant').prefetch_related('orders').order_by('-created_at')

        # Find delivered COD orders that have not been settled yet
        unsettled_orders = Order.objects.filter(
            **base_filter,
            status=Order.Status.DELIVERED,
            payment_method=Order.PaymentMethod.COD,
            is_settled_with_merchant=False
        ).select_related('delivery_trip__driver', 'restaurant')

        # Group by (driver, restaurant) so multi-branch merchants see per-branch settlement amounts
        drivers_map = {}
        for order in unsettled_orders:
            driver = getattr(order.delivery_trip, 'driver', None) if hasattr(order, 'delivery_trip') else None
            if not driver:
                continue
            driver_id = str(driver.id)
            rest_id = str(order.restaurant_id)
            map_key = f"{driver_id}:{rest_id}"
            if map_key not in drivers_map:
                drivers_map[map_key] = {
                    'driver_id': driver_id,
                    'driver_name': driver.get_full_name() or driver.username,
                    'phone_number': getattr(driver, 'phone_number', '') or '',
                    'restaurant_id': rest_id,
                    'restaurant_name': order.restaurant.name if order.restaurant else '',
                    'orders_count': 0,
                    'total_goods_amount': Decimal('0.00'),
                    'order_ids': []
                }
            drivers_map[map_key]['orders_count'] += 1
            drivers_map[map_key]['total_goods_amount'] += order.subtotal
            drivers_map[map_key]['order_ids'].append(str(order.id))

        # Format unsettled drivers list
        unsettled_drivers = [
            {
                'driver_id': v['driver_id'],
                'driver_name': v['driver_name'],
                'phone_number': v['phone_number'],
                'restaurant_id': v['restaurant_id'],
                'restaurant_name': v['restaurant_name'],
                'orders_count': v['orders_count'],
                'total_goods_amount': float(v['total_goods_amount']),
                'order_ids': v['order_ids']
            }
            for v in drivers_map.values()
        ]

        serializer = ShiftSettlementSerializer(settlements, many=True)
        return Response({
            'settlements': serializer.data,
            'unsettled_drivers': unsettled_drivers
        }, status=status.HTTP_200_OK)


class MerchantPendingSettlementsView(APIView):
    """
    Returns active PENDING settlements showing the 6-digit OTP code to hand to the driver (supports multi-branch merchants).
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request):
        restaurant_id = request.query_params.get('restaurant_id') or request.query_params.get('restaurant')
        restaurants_qs = Restaurant.objects.filter(owner=request.user)
        if restaurant_id:
            restaurants_qs = restaurants_qs.filter(id=restaurant_id)
        if not restaurants_qs.exists():
            return Response({'error': 'لا يوجد متجر مسجل لهذا الحساب'}, status=status.HTTP_404_NOT_FOUND)

        base_filter = {
            'restaurant__owner': request.user,
            'status': ShiftSettlement.Status.PENDING,
        }
        if restaurant_id:
            base_filter['restaurant_id'] = restaurant_id

        pending = ShiftSettlement.objects.filter(
            **base_filter
        ).select_related('driver', 'restaurant').prefetch_related('orders').order_by('-created_at')

        serializer = ShiftSettlementSerializer(pending, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class MerchantCreateSettlementOTPView(APIView):
    """
    Initiates a shift settlement with a driver, calculating 100% merchandise value and generating OTP.
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request):
        driver_id = request.data.get('driver_id')
        if not driver_id:
            return Response({'error': 'يرجى تحديد الكابتن المراد عمل التسوية معه'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            driver = User.objects.get(id=driver_id, role=User.Roles.DRIVER)
        except User.DoesNotExist:
            return Response({'error': 'الكابتن المحدد غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        restaurant_id = request.data.get('restaurant_id') or request.data.get('restaurant')
        if restaurant_id:
            restaurant = Restaurant.objects.filter(owner=request.user, id=restaurant_id).first()
        else:
            restaurant = Restaurant.objects.filter(
                owner=request.user,
                orders__delivery_trip__driver=driver,
                orders__status=Order.Status.DELIVERED,
                orders__payment_method=Order.PaymentMethod.COD,
                orders__is_settled_with_merchant=False
            ).first() or Restaurant.objects.filter(owner=request.user).first()

        if not restaurant:
            return Response({'error': 'لا يوجد متجر مسجل لهذا الحساب'}, status=status.HTTP_404_NOT_FOUND)

        # Find all unsettled delivered COD orders for this restaurant and driver
        unsettled_orders = Order.objects.filter(
            restaurant=restaurant,
            delivery_trip__driver=driver,
            status=Order.Status.DELIVERED,
            payment_method=Order.PaymentMethod.COD,
            is_settled_with_merchant=False
        )

        orders_count = unsettled_orders.count()
        if orders_count == 0:
            return Response({
                'error': 'لا توجد طلبات كاش مستحقة التسوية مع هذا الكابتن حالياً'
            }, status=status.HTTP_400_BAD_REQUEST)

        # 100% of merchandise value (subtotal without deduction of platform commission at driver level)
        total_goods_amount = unsettled_orders.aggregate(total=Sum('subtotal'))['total'] or Decimal('0.00')

        # Commission rate from platform settings
        platform_setting = PlatformSetting.get_settings()
        comm_rate = Decimal(str(platform_setting.platform_commission_percent))
        commission_amount = round(total_goods_amount * (comm_rate / Decimal('100.0')), 2)

        # Create or update existing pending settlement for this driver
        settlement = ShiftSettlement.objects.filter(
            restaurant=restaurant,
            driver=driver,
            status=ShiftSettlement.Status.PENDING
        ).first()

        if not settlement:
            settlement = ShiftSettlement.objects.create(
                restaurant=restaurant,
                driver=driver,
                orders_count=orders_count,
                total_goods_amount=total_goods_amount,
                platform_commission_amount=commission_amount,
                status=ShiftSettlement.Status.PENDING
            )
        else:
            settlement.orders_count = orders_count
            settlement.total_goods_amount = total_goods_amount
            settlement.platform_commission_amount = commission_amount
            settlement.otp_code = f"{secrets.randbelow(900000) + 100000}"
            settlement.created_at = timezone.now()
            settlement.save(update_fields=['orders_count', 'total_goods_amount', 'platform_commission_amount', 'otp_code', 'created_at'])

        settlement.orders.set(unsettled_orders)

        ver_key = f"settlement_route_v:{driver.id}"
        cache.set(ver_key, (cache.get(ver_key) or 0) + 1, timeout=3600)
        cache.delete('supervisor_settlement_routes:v1')

        # Real-time event to driver
        publish_centrifugo_event(
            channel=f"driver_{driver.id}",
            event_type="SETTLEMENT_INITIATED",
            data={
                'settlement_id': str(settlement.id),
                'restaurant_name': restaurant.name,
                'total_goods_amount': float(settlement.total_goods_amount),
                'orders_count': settlement.orders_count
            }
        )

        return Response({
            'message': 'تم إنشاء كود تسوية الشفت بنجاح. يرجى إعطاء الكود للكابتن عند استلام الكاش.',
            'settlement': ShiftSettlementSerializer(settlement).data,
            'otp_code': settlement.otp_code
        }, status=status.HTTP_201_CREATED)

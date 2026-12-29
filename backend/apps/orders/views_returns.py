import json
from decimal import Decimal, InvalidOperation
from datetime import timedelta
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from django.utils import timezone
from rest_framework import permissions, status, parsers
from rest_framework.views import APIView
from rest_framework.response import Response
from core.image_utils import build_imgproxy_url

from apps.accounts.models import User
from apps.deliveries.models import DriverProfile
from apps.deliveries.permissions import IsApprovedDriver
from apps.deliveries.osrm_service import get_driving_route
from apps.notifications.services import (
    publish_centrifugo_event,
    send_fcm_push_notification,
    send_fcm_push_notification_async,
)
from apps.orders.models import Order, OrderReturn, OrderReturnAssistant
from apps.orders.serializers import OrderReturnSerializer
from apps.support.models import SupportTicket


def _compute_return_earnings(order, raw_fee=None):
    if raw_fee not in (None, ''):
        try:
            val = Decimal(str(raw_fee))
            if val > Decimal('0.00'):
                return val.quantize(Decimal('0.01'))
        except (InvalidOperation, ValueError, TypeError):
            pass
    from apps.deliveries.models import resolve_return_driver_earnings
    return resolve_return_driver_earnings(order)


def _build_returnless_advisory(refund_amount: Decimal, driver_earnings: Decimal):
    threshold = (Decimal(str(driver_earnings)) * Decimal('2')).quantize(Decimal('0.01'))
    if Decimal(str(refund_amount)) < threshold and driver_earnings > Decimal('0.00'):
        return {
            'recommended': True,
            'threshold_amount': float(threshold),
            'driver_earnings': float(driver_earnings),
            'message': f"تنبيه: قيمة المرتجع ({refund_amount} ج.م) أقل من ضعف تكلفة مشوار الكابتن ({threshold} ج.م). يُنصح بـ REFUND_ONLY لتجنب خسارة لوجستية.",
        }
    return None


def _is_support_or_supervisor(user):
    return bool(
        user.is_authenticated
        and (
            user.is_superuser
            or user.is_staff
            or getattr(user, 'role', '') in ['ADMIN', 'SUPERVISOR', 'OPS_MANAGER']
        )
    )


def _validate_cumulative_refund(order, refund_amount: Decimal):
    """Ensure sum of all non-rejected refunds for `order` never exceeds order.total_amount."""
    from django.db.models import Sum
    already_refunded = (
        OrderReturn.objects.filter(order=order)
        .exclude(status=OrderReturn.Status.REJECTED)
        .aggregate(total=Sum('refund_amount'))['total']
        or Decimal('0.00')
    )
    remaining = max(Decimal('0.00'), Decimal(str(order.total_amount)) - Decimal(str(already_refunded)))
    if refund_amount > remaining:
        return False, (
            f"إجمالي المرتجعات سيتجاوز قيمة الطلب ({order.total_amount} ج.م). "
            f"المُسترد/المفتوح مسبقاً: {already_refunded} ج.م — المتبقي المسموح: {remaining} ج.م."
        )
    return True, ''


class SupportCreateReturnView(APIView):
    """
    POST /api/v1/support/tickets/<uuid:ticket_id>/create-return/
    Support / Supervisor creates a return/refund request linked to a ticket's order.
    - REFUND_ONLY: immediately executes refund to customer wallet & applies liability.
    - PHYSICAL_RETURN: creates APPROVED return (or ASSIGNED if driver_id provided) with
      return_pickup_otp (shown to Driver, entered by Customer) and return_store_otp (shown to Merchant).
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, ticket_id):
        if not _is_support_or_supervisor(request.user):
            return Response({'error': 'غير مصرح لك بإنشاء طلبات الإرجاع'}, status=status.HTTP_403_FORBIDDEN)

        ticket = SupportTicket.objects.select_related('order', 'order__restaurant', 'order__customer').filter(id=ticket_id).first()
        if not ticket:
            return Response({'error': 'التذكرة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
        if not ticket.order:
            return Response({'error': 'هذه التذكرة غير مرتبطة بطلب'}, status=status.HTTP_400_BAD_REQUEST)

        order = ticket.order
        return_type = str(request.data.get('return_type', OrderReturn.ReturnType.REFUND_ONLY)).upper().strip()
        liability = str(request.data.get('liability', OrderReturn.Liability.PLATFORM)).upper().strip()
        reason = str(request.data.get('reason', '') or '').strip()
        driver_id = request.data.get('driver_id')

        if return_type not in OrderReturn.ReturnType.values:
            return Response({'error': 'نوع الإرجاع غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
        if liability not in OrderReturn.Liability.values:
            return Response({'error': 'جهة التحمل غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)

        raw_amount = request.data.get('refund_amount', order.total_amount)
        try:
            refund_amount = Decimal(str(raw_amount))
        except (InvalidOperation, ValueError, TypeError):
            return Response({'error': 'قيمة مبلغ الاسترداد غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)

        if refund_amount <= Decimal('0.00') or refund_amount > Decimal(str(order.total_amount)):
            return Response(
                {'error': f'مبلغ الاسترداد يجب أن يكون أكبر من 0 ولا يتجاوز إجمالي الطلب ({order.total_amount})'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        driver_user = None
        if driver_id:
            driver_user = User.objects.filter(id=driver_id, role=User.Roles.DRIVER).first()
            if not driver_user:
                return Response({'error': 'الكابتن المحدد غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            locked_order = Order.objects.select_for_update().get(id=order.id)
            ok_cap, cap_err = _validate_cumulative_refund(locked_order, refund_amount)
            if not ok_cap:
                return Response({'error': cap_err}, status=status.HTTP_400_BAD_REQUEST)
            ret = OrderReturn.objects.create(
                order=locked_order,
                ticket=ticket,
                customer=locked_order.customer,
                restaurant=locked_order.restaurant,
                driver=driver_user if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN else None,
                return_type=return_type,
                liability=liability,
                refund_amount=refund_amount,
                driver_earnings=(
                    _compute_return_earnings(order, request.data.get('driver_earnings'))
                    if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN
                    else Decimal('0.00')
                ),
                offered_at=(timezone.now() if (driver_user and return_type == OrderReturn.ReturnType.PHYSICAL_RETURN) else None),
                reason=reason or f"مرتجع من تذكرة الدعم #{ticket.ticket_number}",
                created_by=request.user,
                approved_by=request.user,
                approved_at=timezone.now(),
                status=(
                    OrderReturn.Status.COMPLETED
                    if return_type == OrderReturn.ReturnType.REFUND_ONLY
                    else (OrderReturn.Status.OFFERED if driver_user else OrderReturn.Status.APPROVED)
                ),
            )
            if return_type == OrderReturn.ReturnType.REFUND_ONLY:
                ret.execute_refund()

        serialized = json.loads(json.dumps(OrderReturnSerializer(ret, context={'request': request}).data, cls=DjangoJSONEncoder))
        if order.customer_id:
            publish_centrifugo_event(
                f"orders:order_{order.id}",
                "RETURN_UPDATED",
                {'order_id': str(order.id), 'return_id': str(ret.id), 'status': ret.status},
            )
        if driver_user and return_type == OrderReturn.ReturnType.PHYSICAL_RETURN:
            publish_centrifugo_event(
                f"driver_{driver_user.id}",
                "RETURN_OFFER",
                {
                    **serialized,
                    'is_return_offer': True,
                    'expires_at': (timezone.now() + timedelta(seconds=60)).isoformat(),
                },
            )
            send_fcm_push_notification_async(
                user_id=driver_user.id,
                title=f"مهمة إرجاع أوردر #{order.order_number}",
                body=f"استلام من العميل ← {order.restaurant.name} • أرباحك {ret.driver_earnings} ج.م",
                data={
                    'event': 'RETURN_OFFER',
                    'offer_kind': 'return',
                    'offer_id': str(ret.id),
                    'return_id': str(ret.id),
                    'order_number': order.order_number,
                },
                category_id='OFFER_ACTIONS',
                channel_id='offers_urgent_v2',
                priority='high',
                data_only=True,
                ttl_seconds=60,
            )

        returnless_warning = (
            _build_returnless_advisory(refund_amount, ret.driver_earnings)
            if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN
            else None
        )
        return Response(
            {
                'message': 'تم إنشاء طلب الإرجاع بنجاح' if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN else 'تم تنفيذ الاسترداد المالي بنجاح',
                'return': OrderReturnSerializer(ret, context={'request': request}).data,
                'returnless_warning': returnless_warning,
            },
            status=status.HTTP_201_CREATED,
        )


class SupervisorReturnsListView(APIView):
    """GET /api/v1/supervisor/returns/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request):
        if not _is_support_or_supervisor(request.user):
            return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
        qs = OrderReturn.objects.select_related(
            'order',
            'order__delivery_address',
            'customer',
            'restaurant',
            'restaurant__owner',
            'driver',
            'driver__driver_profile',
            'ticket',
        ).prefetch_related(
            'order__items__menu_item',
            'assistants__driver',
            'assistance_requests',
        )[:50]
        return Response({'returns': OrderReturnSerializer(qs, many=True, context={'request': request}).data})


class SupervisorAssignReturnDriverView(APIView):
    """POST /api/v1/supervisor/returns/<uuid:return_id>/assign-driver/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, return_id):
        if not _is_support_or_supervisor(request.user):
            return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
        driver_id = request.data.get('driver_id')
        if not driver_id:
            return Response({'error': 'يرجى تحديد الكابتن (driver_id)'}, status=status.HTTP_400_BAD_REQUEST)
        driver_user = User.objects.filter(id=driver_id, role=User.Roles.DRIVER).first()
        if not driver_user:
            return Response({'error': 'الكابتن غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        ret = OrderReturn.objects.select_related('order').filter(id=return_id).first()
        if not ret:
            return Response({'error': 'طلب الإرجاع غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        if ret.return_type != OrderReturn.ReturnType.PHYSICAL_RETURN:
            return Response({'error': 'هذا الطلب استرداد مالي فقط ولا يحتاج كابتن'}, status=status.HTTP_400_BAD_REQUEST)

        ret.driver = driver_user
        ret.status = OrderReturn.Status.OFFERED
        ret.offered_at = timezone.now()
        if not ret.driver_earnings or Decimal(str(ret.driver_earnings)) <= Decimal('0.00'):
            ret.driver_earnings = _compute_return_earnings(ret.order, request.data.get('driver_earnings'))
        ret.save(update_fields=['driver', 'status', 'offered_at', 'driver_earnings', 'updated_at'])

        serialized = json.loads(json.dumps(OrderReturnSerializer(ret, context={'request': request}).data, cls=DjangoJSONEncoder))
        publish_centrifugo_event(
            f"orders:order_{ret.order_id}",
            "RETURN_UPDATED",
            {'order_id': str(ret.order_id), 'return_id': str(ret.id), 'status': ret.status},
        )
        publish_centrifugo_event(
            f"driver_{driver_user.id}",
            "RETURN_OFFER",
            {
                **serialized,
                'is_return_offer': True,
                'expires_at': (timezone.now() + timedelta(seconds=60)).isoformat(),
            },
        )
        send_fcm_push_notification_async(
            user_id=driver_user.id,
            title=f"مهمة إرجاع أوردر #{ret.order.order_number}",
            body=f"استلام من العميل ← {ret.restaurant.name} • أرباحك {ret.driver_earnings} ج.م",
            data={
                'event': 'RETURN_OFFER',
                'offer_kind': 'return',
                'offer_id': str(ret.id),
                'return_id': str(ret.id),
                'order_number': ret.order.order_number,
            },
            category_id='OFFER_ACTIONS',
            channel_id='offers_urgent',
            priority='high',
            data_only=True,
            ttl_seconds=60,
        )
        return Response({'message': 'تم إرسال عرض الإرجاع للكابتن بنجاح', 'return': serialized})


class CustomerConfirmReturnHandoverView(APIView):
    """
    POST /api/v1/customer/orders/returns/<uuid:return_id>/confirm-handover/
    Customer enters the 4-digit return_pickup_otp provided by the Driver to confirm
    handing the returned order to the driver.
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, return_id):
        otp = str(request.data.get('otp') or request.data.get('otp_code') or '').strip()
        if not otp:
            return Response({'error': 'يرجى إدخال رمز تأكيد تسليم المرتجع (OTP) من الكابتن'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            ret = OrderReturn.objects.select_for_update(of=('self',)).select_related('order', 'driver').filter(
                id=return_id,
                customer=request.user,
            ).first()
            if not ret:
                return Response({'error': 'طلب الإرجاع غير موجود'}, status=status.HTTP_404_NOT_FOUND)
            if ret.status != OrderReturn.Status.ASSIGNED:
                return Response({'error': f'لا يمكن تأكيد التسليم في الحالة الحالية ({ret.get_status_display()})'}, status=status.HTTP_400_BAD_REQUEST)
            if otp != str(ret.return_pickup_otp).strip():
                return Response({'error': 'رمز التحقق (OTP) غير صحيح! تأكد من الرمز الظاهر لدى الكابتن.'}, status=status.HTTP_400_BAD_REQUEST)

            ret.status = OrderReturn.Status.PICKED_UP_FROM_CUSTOMER
            ret.picked_up_at = timezone.now()
            ret.save(update_fields=['status', 'picked_up_at', 'updated_at'])

        if ret.driver_id:
            publish_centrifugo_event(
                f"driver_{ret.driver_id}",
                "RETURN_HANDOVER_CONFIRMED",
                {'return_id': str(ret.id), 'order_number': ret.order.order_number},
            )
        publish_centrifugo_event(
            f"orders:order_{ret.order_id}",
            "RETURN_UPDATED",
            {'order_id': str(ret.order_id), 'return_id': str(ret.id), 'status': ret.status},
        )
        try:
            from apps.deliveries.suspension_service import apply_pending_suspension_if_idle
            apply_pending_suspension_if_idle(request.user)
        except Exception:
            pass
        return Response({
            'message': 'تم تأكيد تسليم المرتجع للكابتن بنجاح',
            'return': OrderReturnSerializer(ret, context={'request': request}).data,
        })


class DriverReturnsListView(APIView):
    """GET /api/v1/driver/returns/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request):
        base_qs = OrderReturn.objects.filter(driver=request.user).select_related(
            'order', 'order__delivery_address', 'customer', 'restaurant', 'restaurant__owner'
        ).prefetch_related('order__items__menu_item')
        active_qs = base_qs.filter(
            status__in=[OrderReturn.Status.ASSIGNED, OrderReturn.Status.PICKED_UP_FROM_CUSTOMER]
        )
        offered_qs = base_qs.filter(status=OrderReturn.Status.OFFERED)

        returns_data = list(OrderReturnSerializer(active_qs, many=True, context={'request': request}).data)
        asst_qs = OrderReturnAssistant.objects.filter(
            driver=request.user,
            status__in=[
                OrderReturnAssistant.Status.ACCEPTED,
                OrderReturnAssistant.Status.ARRIVED_AT_CUSTOMER,
                OrderReturnAssistant.Status.PICKED_UP_FROM_CUSTOMER,
            ],
            order_return__status__in=[OrderReturn.Status.ASSIGNED, OrderReturn.Status.PICKED_UP_FROM_CUSTOMER],
        ).select_related('order_return', 'order_return__order', 'order_return__customer', 'order_return__restaurant', 'order_return__driver')
        for asst in asst_qs:
            returns_data.append(
                OrderReturnSerializer(asst.order_return, context={'request': request, 'assistant_assignment': asst}).data
            )

        return Response({
            'returns': returns_data,
            'offered_returns': OrderReturnSerializer(offered_qs, many=True, context={'request': request}).data,
        })


class DriverReturnAcceptView(APIView):
    """POST /api/v1/driver/returns/<uuid:return_id>/accept/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, return_id):
        with transaction.atomic():
            ret = OrderReturn.objects.select_for_update(of=('self',)).select_related(
                'order', 'customer', 'restaurant'
            ).filter(
                id=return_id,
                driver=request.user,
            ).first()
            if not ret:
                return Response({'error': 'طلب الإرجاع غير موجود'}, status=status.HTTP_404_NOT_FOUND)
            if ret.status != OrderReturn.Status.OFFERED:
                return Response({'error': f'لا يمكن قبول المهمة في حالتها الحالية ({ret.get_status_display()})'}, status=status.HTTP_400_BAD_REQUEST)

            ret.status = OrderReturn.Status.ASSIGNED
            ret.save(update_fields=['status', 'updated_at'])

            DriverProfile.objects.filter(user=request.user).update(is_busy=True, is_online=True)

        publish_centrifugo_event(
            f"orders:order_{ret.order_id}",
            "RETURN_UPDATED",
            {'order_id': str(ret.order_id), 'return_id': str(ret.id), 'status': ret.status},
        )
        try:
            from apps.deliveries.suspension_service import apply_pending_suspension_if_idle
            apply_pending_suspension_if_idle(request.user)
        except Exception:
            pass
        return Response({
            'message': 'تم قبول رحلة الإرجاع بنجاح',
            'return': OrderReturnSerializer(ret, context={'request': request}).data,
        })


class DriverReturnRejectView(APIView):
    """POST /api/v1/driver/returns/<uuid:return_id>/reject/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, return_id):
        with transaction.atomic():
            ret = OrderReturn.objects.select_for_update(of=('self',)).filter(
                id=return_id,
                driver=request.user,
            ).first()
            if not ret:
                return Response({'error': 'طلب الإرجاع غير موجود'}, status=status.HTTP_404_NOT_FOUND)
            if ret.status != OrderReturn.Status.OFFERED:
                return Response({'error': 'لا يمكن رفض المهمة بعد قبولها'}, status=status.HTTP_400_BAD_REQUEST)

            ret.driver = None
            ret.status = OrderReturn.Status.APPROVED
            ret.offered_at = None
            ret.save(update_fields=['driver', 'status', 'offered_at', 'updated_at'])

        publish_centrifugo_event(
            f"orders:order_{ret.order_id}",
            "RETURN_UPDATED",
            {'order_id': str(ret.order_id), 'return_id': str(ret.id), 'status': ret.status},
        )
        try:
            from apps.deliveries.suspension_service import apply_pending_suspension_if_idle
            apply_pending_suspension_if_idle(request.user)
        except Exception:
            pass
        return Response({'message': 'تم رفض عرض الإرجاع وإعادته للمشرف'})


class DriverReturnRouteView(APIView):
    """POST /api/v1/driver/returns/<uuid:return_id>/route/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, return_id):
        ret = OrderReturn.objects.select_related(
            'order', 'order__delivery_address', 'customer', 'restaurant'
        ).filter(id=return_id, driver=request.user).first()
        if not ret:
            return Response({'error': 'مهمة الإرجاع غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        driver_profile = getattr(request.user, 'driver_profile', None)
        origin_lat = request.data.get('origin_lat') or (driver_profile.current_latitude if driver_profile else None)
        origin_lon = request.data.get('origin_lon') or (driver_profile.current_longitude if driver_profile else None)

        to_customer = ret.status in [OrderReturn.Status.OFFERED, OrderReturn.Status.ASSIGNED]
        if to_customer:
            snap = dict(getattr(ret.order, 'delivery_address_snapshot', None) or {})
            dest_lat = snap.get('latitude')
            dest_lon = snap.get('longitude')
            if (dest_lat is None or dest_lon is None) and ret.order and ret.order.delivery_address:
                dest_lat = ret.order.delivery_address.latitude
                dest_lon = ret.order.delivery_address.longitude
            dest_name = (ret.customer.get_full_name() or ret.customer.username) if ret.customer else 'العميل'
            dest_type = 'CUSTOMER'
        else:
            dest_lat = ret.restaurant.latitude if ret.restaurant else None
            dest_lon = ret.restaurant.longitude if ret.restaurant else None
            dest_name = ret.restaurant.name if ret.restaurant else 'المتجر'
            dest_type = 'RESTAURANT'

        if dest_lat is None or dest_lon is None:
            return Response({'error': 'إحداثيات الوجهة غير متوفرة'}, status=status.HTTP_400_BAD_REQUEST)

        dest_lat = float(dest_lat)
        dest_lon = float(dest_lon)

        if not origin_lat or not origin_lon:
            if to_customer and ret.restaurant and ret.restaurant.latitude and ret.restaurant.longitude:
                origin_lat = float(ret.restaurant.latitude)
                origin_lon = float(ret.restaurant.longitude)
            else:
                origin_lat = dest_lat - 0.012
                origin_lon = dest_lon - 0.010

        origin_lat = float(origin_lat)
        origin_lon = float(origin_lon)

        route = get_driving_route(origin_lat, origin_lon, dest_lat, dest_lon, overview=True)
        return Response({
            'return_id': str(ret.id),
            'status': ret.status,
            'origin': {'latitude': origin_lat, 'longitude': origin_lon},
            'destination': {
                'latitude': dest_lat,
                'longitude': dest_lon,
                'name': dest_name,
                'type': dest_type,
            },
            'distance_km': route.get('distance_km', 0.0),
            'duration_mins': route.get('duration_mins', 10),
            'polyline': route.get('polyline', ''),
            'steps': route.get('steps', []),
        })


class DriverReturnPickupPhotoView(APIView):
    """POST /api/v1/driver/returns/<uuid:return_id>/pickup-photo/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, return_id):
        ret = OrderReturn.objects.filter(id=return_id, driver=request.user).first()
        if not ret:
            return Response({'error': 'مهمة الإرجاع غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
        photo = request.FILES.get('pickup_photo') or request.FILES.get('photo')
        if not photo:
            return Response({'error': 'يرجى إرفاق صورة المرتجع'}, status=status.HTTP_400_BAD_REQUEST)
        ret.pickup_photo = photo
        ret.save(update_fields=['pickup_photo', 'updated_at'])
        return Response({'message': 'تم حفظ صورة استلام المرتجع', 'return': OrderReturnSerializer(ret, context={'request': request}).data})


class DriverReturnCompleteStoreView(APIView):
    """
    POST /api/v1/driver/returns/<uuid:return_id>/complete-store/
    Driver uploads store_dropoff_photo + enters return_store_otp (from Merchant)
    to finalize returning items to the store and trigger customer refund.
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, return_id):
        otp = str(request.data.get('otp') or request.data.get('otp_code') or '').strip()
        photo = request.FILES.get('store_dropoff_photo') or request.FILES.get('photo') or request.FILES.get('pod_photo')
        if not photo:
            return Response({'error': 'يجب تصوير المرتجع عند تسليمه للمتجر'}, status=status.HTTP_400_BAD_REQUEST)
        if not otp:
            return Response({'error': 'يرجى إدخال رمز استلام المتجر (OTP)'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            ret = OrderReturn.objects.select_for_update(of=('self',)).select_related('order', 'restaurant', 'customer').filter(
                id=return_id,
                driver=request.user,
            ).first()
            if not ret:
                return Response({'error': 'مهمة الإرجاع غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
            if ret.status != OrderReturn.Status.PICKED_UP_FROM_CUSTOMER:
                return Response({'error': 'يجب أن يؤكد العميل تسليم المرتجع لك أولاً عبر رمز التحقق'}, status=status.HTTP_400_BAD_REQUEST)
            if otp != str(ret.return_store_otp).strip():
                return Response({'error': 'رمز استلام المتجر (OTP) غير صحيح!'}, status=status.HTTP_400_BAD_REQUEST)

            ret.store_dropoff_photo = photo
            ret.status = OrderReturn.Status.COMPLETED
            ret.save(update_fields=['store_dropoff_photo', 'status', 'updated_at'])
            ret.execute_refund()

            for asst in ret.assistants.exclude(
                status__in=[OrderReturnAssistant.Status.COMPLETED, OrderReturnAssistant.Status.CANCELLED]
            ).select_related('driver__driver_profile'):
                asst.mark_completed()

            if Decimal(str(ret.driver_earnings or '0.00')) > Decimal('0.00'):
                from apps.payments.models import Wallet, Transaction
                ref_id = f"RETEARN-{str(ret.id)[:8].upper()}"
                if not Transaction.objects.filter(reference_id=ref_id).exists():
                    wallet, _ = Wallet.objects.select_for_update().get_or_create(
                        user=request.user,
                        defaults={'currency': getattr(ret.order, 'currency', 'EGP') or 'EGP', 'balance': Decimal('0.00')},
                    )
                    earn_amt = Decimal(str(ret.driver_earnings))
                    wallet.balance = Decimal(str(wallet.balance)) + earn_amt
                    wallet.save(update_fields=['balance', 'updated_at'])
                    Transaction.objects.create(
                        wallet=wallet,
                        amount=earn_amt,
                        transaction_type=Transaction.Types.PAYOUT,
                        reference_id=ref_id,
                        description=f"أرباح رحلة إرجاع للطلب #{ret.order.order_number}",
                    )

            DriverProfile.objects.filter(user=request.user).update(is_busy=False)

        publish_centrifugo_event(
            f"orders:order_{ret.order_id}",
            "RETURN_UPDATED",
            {'order_id': str(ret.order_id), 'return_id': str(ret.id), 'status': ret.status},
        )
        try:
            from apps.deliveries.suspension_service import apply_pending_suspension_if_idle
            apply_pending_suspension_if_idle(request.user)
        except Exception:
            pass
        return Response({
            'message': 'تم تسليم المرتجع للمتجر ورد المبلغ لمحفظة العميل بنجاح',
            'return': OrderReturnSerializer(ret, context={'request': request}).data,
        })


class SupervisorOrdersListView(APIView):
    """
    GET /api/v1/supervisor/orders/
    Query params: q, status, payment_method, has_return, date_from, date_to
    Supports searching by order_number, customer username, customer email, phone, or restaurant name.
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request):
        if not _is_support_or_supervisor(request.user):
            return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)

        from django.db.models import Q
        from apps.orders.models import Order

        qs = Order.objects.select_related(
            'customer', 'restaurant', 'delivery_trip', 'delivery_trip__driver'
        ).prefetch_related('items', 'returns', 'returns__driver').order_by('-created_at')

        q = str(request.query_params.get('q', '') or '').strip()
        if q:
            qs = qs.filter(
                Q(order_number__icontains=q)
                | Q(customer__username__icontains=q)
                | Q(customer__email__icontains=q)
                | Q(customer__phone_number__icontains=q)
                | Q(customer__first_name__icontains=q)
                | Q(customer__last_name__icontains=q)
                | Q(restaurant__name__icontains=q)
            )

        status_filter = str(request.query_params.get('status', '') or '').strip().upper()
        if status_filter and status_filter != 'ALL':
            qs = qs.filter(status=status_filter)

        payment_method = str(request.query_params.get('payment_method', '') or '').strip().upper()
        if payment_method and payment_method != 'ALL':
            qs = qs.filter(payment_method=payment_method)

        has_return = str(request.query_params.get('has_return', '') or '').strip().lower()
        if has_return in ('1', 'true', 'yes'):
            qs = qs.filter(returns__isnull=False).distinct()
        elif has_return in ('0', 'false', 'no'):
            qs = qs.filter(returns__isnull=True)

        date_from = str(request.query_params.get('date_from', '') or '').strip()
        if date_from:
            qs = qs.filter(created_at__date__gte=date_from)

        date_to = str(request.query_params.get('date_to', '') or '').strip()
        if date_to:
            qs = qs.filter(created_at__date__lte=date_to)

        total_count = qs.count()
        page_param = request.query_params.get('page')
        page_num = 1
        page_size = 30
        offset = 0
        if page_param is not None:
            try:
                page_num = max(1, int(page_param))
            except (ValueError, TypeError):
                page_num = 1
            try:
                page_size = max(1, min(100, int(request.query_params.get('page_size', 30))))
            except (ValueError, TypeError):
                page_size = 30
            offset = (page_num - 1) * page_size
            orders = list(qs[offset:offset + page_size])
        else:
            orders = list(qs[:100])

        results = []
        for o in orders:
            cust = o.customer
            trip = getattr(o, 'delivery_trip', None)
            trip_driver = getattr(trip, 'driver', None) if trip else None
            latest_ret = o.returns.all()[0] if o.returns.all() else None
            logo_url = None
            if o.restaurant and o.restaurant.logo:
                try:
                    raw_logo = o.restaurant.logo.url
                    logo_url = build_imgproxy_url(raw_logo, request=request, width=160, height=160, quality=75) or raw_logo
                except Exception:
                    logo_url = None
            results.append({
                'id': str(o.id),
                'order_number': o.order_number,
                'status': o.status,
                'status_display': o.get_status_display(),
                'payment_method': o.payment_method,
                'payment_status': o.payment_status,
                'subtotal': str(o.subtotal),
                'delivery_fee': str(o.delivery_fee),
                'total_amount': str(o.total_amount),
                'items_count': sum(it.quantity for it in o.items.all()),
                'created_at': o.created_at.isoformat() if o.created_at else None,
                'customer': {
                    'id': str(cust.id),
                    'username': cust.username,
                    'email': cust.email or '',
                    'name': cust.get_full_name() or cust.username,
                    'phone': getattr(cust, 'phone_number', '') or '',
                } if cust else None,
                'restaurant': {
                    'id': str(o.restaurant.id),
                    'name': o.restaurant.name,
                    'logo': logo_url,
                } if o.restaurant else None,
                'driver': {
                    'id': str(trip_driver.id),
                    'name': trip_driver.get_full_name() or trip_driver.username,
                    'phone': getattr(trip_driver, 'phone_number', '') or '',
                } if trip_driver else None,
                'active_return': {
                    'id': str(latest_ret.id),
                    'status': latest_ret.status,
                    'status_display': latest_ret.get_status_display(),
                    'refund_amount': str(latest_ret.refund_amount),
                    'driver_id': str(latest_ret.driver_id) if latest_ret.driver_id else None,
                    'driver_name': (latest_ret.driver.get_full_name() or latest_ret.driver.username) if latest_ret.driver else None,
                } if latest_ret else None,
            })

        resp_data = {
            'count': len(results),
            'total_count': total_count,
            'orders': results,
        }
        if page_param is not None:
            resp_data['page'] = page_num
            resp_data['page_size'] = page_size
            resp_data['has_next'] = (offset + page_size) < total_count
        return Response(resp_data)


class SupervisorOrderDetailView(APIView):
    """GET /api/v1/supervisor/orders/<uuid:order_id>/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request, order_id):
        if not _is_support_or_supervisor(request.user):
            return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)

        from apps.orders.models import Order
        from apps.orders.serializers import OrderDetailSerializer

        order = Order.objects.select_related(
            'customer', 'restaurant', 'restaurant__owner', 'delivery_address',
            'delivery_trip', 'delivery_trip__driver', 'delivery_trip__driver__driver_profile',
        ).prefetch_related('items__menu_item', 'status_history', 'returns', 'returns__driver').filter(id=order_id).first()

        if not order:
            return Response({'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        data = OrderDetailSerializer(order, context={'request': request}).data
        data['customer_username'] = order.customer.username if order.customer else ''
        data['customer_email'] = order.customer.email if order.customer else ''
        data['estimated_return_driver_earnings'] = float(_compute_return_earnings(order))
        data['returns'] = OrderReturnSerializer(order.returns.all(), many=True, context={'request': request}).data
        return Response({'order': data})


class SupervisorOrderCreateReturnView(APIView):
    """
    POST /api/v1/supervisor/orders/<uuid:order_id>/create-return/
    Supervisor creates a return (usually PHYSICAL_RETURN) directly on an order
    and optionally offers it to a selected driver.
    """
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, order_id):
        if not _is_support_or_supervisor(request.user):
            return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)

        from apps.orders.models import Order

        order = Order.objects.select_related('customer', 'restaurant').filter(id=order_id).first()
        if not order:
            return Response({'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        existing_open = OrderReturn.objects.filter(
            order=order,
            status__in=[
                OrderReturn.Status.PENDING_APPROVAL,
                OrderReturn.Status.APPROVED,
                OrderReturn.Status.OFFERED,
                OrderReturn.Status.ASSIGNED,
                OrderReturn.Status.PICKED_UP_FROM_CUSTOMER,
            ],
        ).first()
        if existing_open:
            return Response(
                {'error': f'يوجد طلب إرجاع مفتوح بالفعل لهذا الطلب ({existing_open.get_status_display()})'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return_type = str(request.data.get('return_type', OrderReturn.ReturnType.PHYSICAL_RETURN)).upper().strip()
        liability = str(request.data.get('liability', OrderReturn.Liability.PLATFORM)).upper().strip()
        reason = str(request.data.get('reason', '') or '').strip()
        driver_id = request.data.get('driver_id')

        if return_type not in OrderReturn.ReturnType.values:
            return Response({'error': 'نوع الإرجاع غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
        if liability not in OrderReturn.Liability.values:
            return Response({'error': 'جهة التحمل غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)

        raw_amount = request.data.get('refund_amount', order.total_amount)
        try:
            refund_amount = Decimal(str(raw_amount))
        except (InvalidOperation, ValueError, TypeError):
            return Response({'error': 'قيمة مبلغ الاسترداد غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)

        if refund_amount <= Decimal('0.00') or refund_amount > Decimal(str(order.total_amount)):
            return Response(
                {'error': f'مبلغ الاسترداد يجب أن يكون أكبر من 0 ولا يتجاوز إجمالي الطلب ({order.total_amount})'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        driver_user = None
        if driver_id:
            driver_user = User.objects.filter(id=driver_id, role=User.Roles.DRIVER).first()
            if not driver_user:
                return Response({'error': 'الكابتن المحدد غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            locked_order = Order.objects.select_for_update().get(id=order.id)
            ok_cap, cap_err = _validate_cumulative_refund(locked_order, refund_amount)
            if not ok_cap:
                return Response({'error': cap_err}, status=status.HTTP_400_BAD_REQUEST)
            ret = OrderReturn.objects.create(
                order=locked_order,
                customer=locked_order.customer,
                restaurant=locked_order.restaurant,
                driver=driver_user if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN else None,
                return_type=return_type,
                liability=liability,
                refund_amount=refund_amount,
                driver_earnings=(
                    _compute_return_earnings(order, request.data.get('driver_earnings'))
                    if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN
                    else Decimal('0.00')
                ),
                offered_at=(timezone.now() if (driver_user and return_type == OrderReturn.ReturnType.PHYSICAL_RETURN) else None),
                reason=reason or f"مرتجع من لوحة المشرف للطلب #{order.order_number}",
                created_by=request.user,
                approved_by=request.user,
                approved_at=timezone.now(),
                status=(
                    OrderReturn.Status.COMPLETED
                    if return_type == OrderReturn.ReturnType.REFUND_ONLY
                    else (OrderReturn.Status.OFFERED if driver_user else OrderReturn.Status.APPROVED)
                ),
            )
            if return_type == OrderReturn.ReturnType.REFUND_ONLY:
                ret.execute_refund()

        serialized = json.loads(json.dumps(OrderReturnSerializer(ret, context={'request': request}).data, cls=DjangoJSONEncoder))
        if order.customer_id:
            publish_centrifugo_event(
                f"orders:order_{order.id}",
                "RETURN_UPDATED",
                {'order_id': str(order.id), 'return_id': str(ret.id), 'status': ret.status},
            )
        if driver_user and return_type == OrderReturn.ReturnType.PHYSICAL_RETURN:
            publish_centrifugo_event(
                f"driver_{driver_user.id}",
                "RETURN_OFFER",
                {
                    **serialized,
                    'is_return_offer': True,
                    'expires_at': (timezone.now() + timedelta(seconds=60)).isoformat(),
                },
            )
            send_fcm_push_notification_async(
                user_id=driver_user.id,
                title=f"مهمة إرجاع أوردر #{order.order_number}",
                body=f"استلام من العميل ← {order.restaurant.name} • أرباحك {ret.driver_earnings} ج.م",
                data={
                    'event': 'RETURN_OFFER',
                    'offer_kind': 'return',
                    'offer_id': str(ret.id),
                    'return_id': str(ret.id),
                    'order_number': order.order_number,
                },
                category_id='OFFER_ACTIONS',
                channel_id='offers_urgent_v2',
                priority='high',
                data_only=True,
                ttl_seconds=60,
            )

        returnless_warning = (
            _build_returnless_advisory(refund_amount, ret.driver_earnings)
            if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN
            else None
        )
        return Response(
            {
                'message': 'تم إنشاء رحلة الإرجاع وإرسال العرض للكابتن بنجاح' if driver_user else 'تم إنشاء طلب الإرجاع بنجاح',
                'return': serialized,
                'returnless_warning': returnless_warning,
            },
            status=status.HTTP_201_CREATED,
        )


class DriverReturnRequestAssistanceView(APIView):
    """POST /api/v1/driver/returns/<uuid:return_id>/request-assistance/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, return_id):
        from apps.deliveries.models import AssistanceRequest
        from apps.support.models import SupportTicket, TicketMessage

        ret = OrderReturn.objects.select_related('order', 'order__restaurant', 'driver').filter(
            id=return_id, driver=request.user
        ).first()
        if not ret:
            return Response({'error': 'مهمة الإرجاع غير موجودة أو لا تنتمي لك كقائد'}, status=status.HTTP_404_NOT_FOUND)
        if ret.status not in (OrderReturn.Status.ASSIGNED, OrderReturn.Status.PICKED_UP_FROM_CUSTOMER):
            return Response({'error': 'يمكن طلب المساعدة فقط أثناء رحلة الإرجاع النشطة'}, status=status.HTTP_400_BAD_REQUEST)

        existing = ret.assistance_requests.filter(status=AssistanceRequest.Status.PENDING).first()
        if existing:
            return Response({
                'message': 'لديك طلب مساعدة قيد المراجعة بالفعل من المشرف',
                'ticket_id': str(existing.ticket_id) if existing.ticket_id else None,
                'return': OrderReturnSerializer(ret, context={'request': request}).data,
            }, status=status.HTTP_200_OK)

        count = int(request.data.get('count') or 1)
        count = max(1, min(3, count))
        reason = str(request.data.get('reason') or 'طلب مساعدة كابتن في إرجاع أوردر كبير').strip()
        photo = request.FILES.get('photo')

        ticket = SupportTicket.objects.create(
            user=request.user,
            user_role='DRIVER',
            order=ret.order,
            category=SupportTicket.Category.ASSISTANCE_REQUEST,
            priority=SupportTicket.Priority.HIGH,
            subject=f"طلب مساعدة إرجاع ({count}) للطلب #{ret.order.order_number}",
        )
        TicketMessage.objects.create(
            ticket=ticket,
            sender=request.user,
            message_text=f"سبب طلب المساعدة (إرجاع): {reason}\nعدد الطيارين المطلوب: {count}",
            attachment=photo if photo else None,
        )
        ar = AssistanceRequest.objects.create(
            order_return=ret,
            driver=request.user,
            ticket=ticket,
            requested_count=count,
            reason=reason,
            photo=photo if photo else None,
            status=AssistanceRequest.Status.PENDING,
        )

        publish_centrifugo_event("supervisor:operations", "ASSISTANCE_REQUEST_CREATED", {
            'assistance_request_id': str(ar.id),
            'ticket_id': str(ticket.id),
            'order_number': ret.order.order_number,
            'driver_name': request.user.get_full_name() or request.user.username,
            'requested_count': count,
            'reason': reason,
            'is_return': True,
        })
        publish_centrifugo_event("support_desk_updates", "NEW_TICKET", {'ticket_id': str(ticket.id)})
        from apps.notifications.services import send_fcm_to_supervisors
        send_fcm_to_supervisors(
            title=f"طلب مساعدة مرتجع #{ret.order.order_number} 🤝",
            body=f"الكابتن {request.user.get_full_name() or request.user.username} طلب {count} مساعد",
            data={
                'event': 'ASSISTANCE_REQUEST_CREATED',
                'assistance_request_id': str(ar.id),
                'ticket_id': str(ticket.id),
                'order_number': ret.order.order_number,
                'url': '/',
            },
            priority='high',
        )

        return Response({
            'message': 'تم إرسال طلب المساعدة للمشرف للمراجعة والموافقة',
            'ticket_id': str(ticket.id),
            'return': OrderReturnSerializer(ret, context={'request': request}).data,
        }, status=status.HTTP_201_CREATED)


class DriverReturnAssistantStatusView(APIView):
    """POST /api/v1/driver/return-assistants/<uuid:assistant_id>/status/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, assistant_id):
        asst = OrderReturnAssistant.objects.select_related('order_return', 'order_return__order', 'driver__driver_profile').filter(
            id=assistant_id, driver=request.user
        ).first()
        if not asst:
            return Response({'error': 'مهمة مساعدة الإرجاع غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        new_status = request.data.get('status')
        allowed = {
            OrderReturnAssistant.Status.ARRIVED_AT_CUSTOMER,
            OrderReturnAssistant.Status.PICKED_UP_FROM_CUSTOMER,
            OrderReturnAssistant.Status.COMPLETED,
        }
        if new_status not in allowed:
            return Response({'error': 'حالة غير صالحة لمساعد الإرجاع'}, status=status.HTTP_400_BAD_REQUEST)

        if new_status == OrderReturnAssistant.Status.COMPLETED:
            asst.mark_completed()
        else:
            asst.status = new_status
            if new_status == OrderReturnAssistant.Status.PICKED_UP_FROM_CUSTOMER and not asst.picked_up_at:
                asst.picked_up_at = timezone.now()
                asst.save(update_fields=['status', 'picked_up_at'])
            else:
                asst.save(update_fields=['status'])

        if asst.order_return.driver_id:
            publish_centrifugo_event(f"driver_{asst.order_return.driver_id}", "RETURN_UPDATED", {'return_id': str(asst.order_return_id)})
        return Response({
            'message': 'تم تحديث حالة مساعد الإرجاع بنجاح',
            'return': OrderReturnSerializer(asst.order_return, context={'request': request, 'assistant_assignment': asst}).data,
        })


class SupervisorReturnAssignTeamView(APIView):
    """POST /api/v1/supervisor/returns/<uuid:return_id>/assign-team/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, return_id):
        if not _is_support_or_supervisor(request.user):
            return Response({'error': 'غير مصرح لك'}, status=status.HTTP_403_FORBIDDEN)
        from apps.deliveries.dispatch import DEFAULT_ASSISTANT_FEE
        ret = OrderReturn.objects.select_related('order', 'driver').filter(id=return_id).first()
        if not ret:
            return Response({'error': 'طلب الإرجاع غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        add_ids = request.data.get('assistant_ids') or []
        remove_id = request.data.get('remove_assistant_id')

        with transaction.atomic():
            if remove_id:
                asst = OrderReturnAssistant.objects.filter(order_return=ret, driver_id=remove_id).first()
                if asst:
                    asst.status = OrderReturnAssistant.Status.CANCELLED
                    asst.save(update_fields=['status'])
                    DriverProfile.objects.filter(user_id=remove_id).update(is_busy=False)

            for a_id in add_ids:
                if str(a_id) == str(ret.driver_id or ''):
                    continue
                a_user = User.objects.filter(id=a_id, role=User.Roles.DRIVER).first()
                if not a_user:
                    continue
                from apps.deliveries.models import resolve_zone_assistant_fee
                asst, created = OrderReturnAssistant.objects.get_or_create(
                    order_return=ret,
                    driver=a_user,
                    defaults={'status': OrderReturnAssistant.Status.ACCEPTED, 'assistant_fee': resolve_zone_assistant_fee(ret.order)},
                )
                if not created and asst.status == OrderReturnAssistant.Status.CANCELLED:
                    asst.status = OrderReturnAssistant.Status.ACCEPTED
                    asst.save(update_fields=['status'])
                DriverProfile.objects.filter(user=a_user).update(is_busy=True, is_online=True)
                publish_centrifugo_event(f"driver_{a_user.id}", "RETURN_UPDATED", {'return_id': str(ret.id)})

        if ret.driver_id:
            publish_centrifugo_event(f"driver_{ret.driver_id}", "RETURN_UPDATED", {'return_id': str(ret.id)})
        return Response({'message': 'تم تحديث فريق رحلة الإرجاع بنجاح', 'return': OrderReturnSerializer(ret, context={'request': request}).data})

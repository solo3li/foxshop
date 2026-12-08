from decimal import Decimal, InvalidOperation
from django.db import transaction
from django.utils import timezone
from rest_framework import permissions, status, parsers
from rest_framework.views import APIView
from rest_framework.response import Response

from apps.accounts.models import User
from apps.notifications.services import publish_centrifugo_event
from apps.orders.models import OrderReturn
from apps.orders.serializers import OrderReturnSerializer
from apps.support.models import SupportTicket


def _is_support_or_supervisor(user):
    return bool(
        user.is_authenticated
        and (
            user.is_superuser
            or user.is_staff
            or getattr(user, 'role', '') in ['ADMIN', 'SUPERVISOR', 'OPS_MANAGER']
        )
    )


class SupportCreateReturnView(APIView):
    """
    POST /api/v1/support/tickets/<uuid:ticket_id>/create-return/
    Support / Supervisor creates a return/refund request linked to a ticket's order.
    - REFUND_ONLY: immediately executes refund to customer wallet & applies liability.
    - PHYSICAL_RETURN: creates APPROVED return (or ASSIGNED if driver_id provided) with
      return_pickup_otp (shown to Driver, entered by Customer) and return_store_otp (shown to Merchant).
    """
    permission_classes = [permissions.IsAuthenticated]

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
            ret = OrderReturn.objects.create(
                order=order,
                ticket=ticket,
                customer=order.customer,
                restaurant=order.restaurant,
                driver=driver_user if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN else None,
                return_type=return_type,
                liability=liability,
                refund_amount=refund_amount,
                reason=reason or f"مرتجع من تذكرة الدعم #{ticket.ticket_number}",
                created_by=request.user,
                approved_by=request.user,
                approved_at=timezone.now(),
                status=(
                    OrderReturn.Status.COMPLETED
                    if return_type == OrderReturn.ReturnType.REFUND_ONLY
                    else (OrderReturn.Status.ASSIGNED if driver_user else OrderReturn.Status.APPROVED)
                ),
            )
            if return_type == OrderReturn.ReturnType.REFUND_ONLY:
                ret.execute_refund()

        if order.customer_id:
            publish_centrifugo_event(
                f"orders:order_{order.id}",
                "RETURN_UPDATED",
                {'order_id': str(order.id), 'return_id': str(ret.id), 'status': ret.status},
            )
        if driver_user:
            publish_centrifugo_event(
                f"driver_{driver_user.id}",
                "RETURN_ASSIGNED",
                {'return_id': str(ret.id), 'order_number': order.order_number},
            )

        return Response(
            {
                'message': 'تم إنشاء طلب الإرجاع بنجاح' if return_type == OrderReturn.ReturnType.PHYSICAL_RETURN else 'تم تنفيذ الاسترداد المالي بنجاح',
                'return': OrderReturnSerializer(ret, context={'request': request}).data,
            },
            status=status.HTTP_201_CREATED,
        )


class SupervisorReturnsListView(APIView):
    """GET /api/v1/supervisor/returns/"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not _is_support_or_supervisor(request.user):
            return Response({'error': 'غير مصرح'}, status=status.HTTP_403_FORBIDDEN)
        qs = OrderReturn.objects.select_related('order', 'customer', 'restaurant', 'driver', 'ticket')[:50]
        return Response({'returns': OrderReturnSerializer(qs, many=True, context={'request': request}).data})


class SupervisorAssignReturnDriverView(APIView):
    """POST /api/v1/supervisor/returns/<uuid:return_id>/assign-driver/"""
    permission_classes = [permissions.IsAuthenticated]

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
        ret.status = OrderReturn.Status.ASSIGNED
        ret.save(update_fields=['driver', 'status', 'updated_at'])

        publish_centrifugo_event(
            f"orders:order_{ret.order_id}",
            "RETURN_UPDATED",
            {'order_id': str(ret.order_id), 'return_id': str(ret.id), 'status': ret.status},
        )
        publish_centrifugo_event(
            f"driver_{driver_user.id}",
            "RETURN_ASSIGNED",
            {'return_id': str(ret.id), 'order_number': ret.order.order_number},
        )
        return Response({'message': 'تم تعيين الكابتن للمرتجع بنجاح', 'return': OrderReturnSerializer(ret, context={'request': request}).data})


class CustomerConfirmReturnHandoverView(APIView):
    """
    POST /api/v1/customer/orders/returns/<uuid:return_id>/confirm-handover/
    Customer enters the 4-digit return_pickup_otp provided by the Driver to confirm
    handing the returned order to the driver.
    """
    permission_classes = [permissions.IsAuthenticated]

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
        return Response({
            'message': 'تم تأكيد تسليم المرتجع للكابتن بنجاح ✅',
            'return': OrderReturnSerializer(ret, context={'request': request}).data,
        })


class DriverReturnsListView(APIView):
    """GET /api/v1/driver/returns/"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = OrderReturn.objects.filter(
            driver=request.user,
            status__in=[OrderReturn.Status.ASSIGNED, OrderReturn.Status.PICKED_UP_FROM_CUSTOMER],
        ).select_related('order', 'customer', 'restaurant')
        return Response({'returns': OrderReturnSerializer(qs, many=True, context={'request': request}).data})


class DriverReturnPickupPhotoView(APIView):
    """POST /api/v1/driver/returns/<uuid:return_id>/pickup-photo/"""
    permission_classes = [permissions.IsAuthenticated]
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
        return Response({'message': 'تم حفظ صورة استلام المرتجع 📸', 'return': OrderReturnSerializer(ret, context={'request': request}).data})


class DriverReturnCompleteStoreView(APIView):
    """
    POST /api/v1/driver/returns/<uuid:return_id>/complete-store/
    Driver uploads store_dropoff_photo + enters return_store_otp (from Merchant)
    to finalize returning items to the store and trigger customer refund.
    """
    permission_classes = [permissions.IsAuthenticated]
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

        publish_centrifugo_event(
            f"orders:order_{ret.order_id}",
            "RETURN_UPDATED",
            {'order_id': str(ret.order_id), 'return_id': str(ret.id), 'status': ret.status},
        )
        return Response({
            'message': 'تم تسليم المرتجع للمتجر ورد المبلغ لمحفظة العميل بنجاح ✅',
            'return': OrderReturnSerializer(ret, context={'request': request}).data,
        })

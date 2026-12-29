from decimal import Decimal
from django.db.models import Count, Q, Sum
from rest_framework import generics, permissions, status, parsers
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from django.utils import timezone
from django.core.cache import cache
from core.cache_utils import (
    PreSerializedJSONResponse,
    dumps_json_bytes,
    get_cached_bytes,
    set_cached_bytes,
)
from .models import (
    DriverProfile, DeliveryTrip, DeliveryOffer, DeliveryTripAssistant,
    haversine_distance_km,
)
from .serializers import (
    DriverProfileSerializer, DeliveryTripDetailSerializer, DeliveryTripListSerializer,
    DeliveryOfferDetailSerializer, UpdateGPSInputSerializer, VerifyOTPInputSerializer,
    build_restaurant_logo,
)
from .services import update_driver_gps
from .permissions import IsApprovedDriver
from apps.orders.models import Order
from apps.notifications.services import publish_centrifugo_event


def _invalidate_driver_analytics(user_id):
    if user_id:
        cache.delete(f"driver_analytics:{user_id}")


class DriverTripsPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 50

class DriverProfileView(generics.RetrieveUpdateAPIView):
    serializer_class = DriverProfileSerializer
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get_object(self):
        profile, _ = DriverProfile.objects.get_or_create(user=self.request.user)
        return profile

    def perform_update(self, serializer):
        serializer.save()
        _invalidate_driver_analytics(self.request.user.id)


class DriverToggleOnlineView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request):
        profile, _ = DriverProfile.objects.get_or_create(user=request.user)
        if not profile.is_online and profile.is_shift_locked:
            from zoneinfo import ZoneInfo
            cairo_tz = ZoneInfo('Africa/Cairo')
            unlock_str = profile.shift_locked_until.astimezone(cairo_tz).strftime('%Y-%m-%d %H:%M')
            return Response(
                {
                    'error': f"تم قفل ورديتك من قِبل المشرف لباقي اليوم حتى {unlock_str}. السبب: {profile.shift_lock_reason or 'قرار إداري'}",
                    'is_shift_locked': True,
                    'shift_locked_until': profile.shift_locked_until.isoformat(),
                    'shift_lock_reason': profile.shift_lock_reason or '',
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        profile.is_online = not profile.is_online
        profile.save(update_fields=['is_online'])
        _invalidate_driver_analytics(request.user.id)
        return Response({
            'is_online': profile.is_online,
            'is_shift_locked': profile.is_shift_locked,
            'shift_locked_until': profile.shift_locked_until.isoformat() if profile.shift_locked_until else None,
            'shift_lock_reason': profile.shift_lock_reason or '',
            'message': f"الكابتن الآن {'متصل ومستعد لاستقبال الطلبات' if profile.is_online else 'غير متصل'}"
        })


class DriverUpdateGPSView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request):
        if getattr(request.user, 'role', '') != 'DRIVER' and not request.user.is_superuser:
            return Response({'error': 'غير مصرح — تحديث الموقع متاح للكباتن فقط'}, status=status.HTTP_403_FORBIDDEN)

        # Lightweight anti-spam rate guard (ignore bursts faster than 1.5s)
        from django.core.cache import cache as _gps_cache
        rl_key = f"driver_gps_rl:{request.user.id}"
        if not _gps_cache.add(rl_key, 1, timeout=2):
            return Response({'status': 'throttled'}, status=status.HTTP_200_OK)

        serializer = UpdateGPSInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        res = update_driver_gps(
            driver_user=request.user,
            latitude=serializer.validated_data['latitude'],
            longitude=serializer.validated_data['longitude'],
            heading=serializer.validated_data.get('heading', 0.0),
            speed=serializer.validated_data.get('speed', 0.0),
            accuracy=serializer.validated_data.get('accuracy'),
        )
        return Response(res if isinstance(res, dict) else {'status': 'ok'})


class DriverCurrentTripView(generics.RetrieveAPIView):
    serializer_class = DeliveryTripDetailSerializer
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get_object(self):
        return (
            DeliveryTrip.objects.filter(
                driver=self.request.user,
                status__in=[
                    DeliveryTrip.Status.OFFERED,
                    DeliveryTrip.Status.ACCEPTED,
                    DeliveryTrip.Status.ARRIVED_AT_STORE,
                    DeliveryTrip.Status.PICKED_UP,
                    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
                ],
            )
            .select_related(
                'order__restaurant',
                'order__customer',
                'order__delivery_address',
                'driver__driver_profile',
            )
            .prefetch_related(
                'order__items__modifiers',
                'assistants__driver__driver_profile',
                'assistance_requests',
            )
            .first()
        )

    def retrieve(self, request, *args, **kwargs):
        trip = self.get_object()
        if trip:
            serializer = self.get_serializer(trip)
            data = dict(serializer.data)
            from apps.deliveries.batching import get_driver_active_trips
            all_active = list(get_driver_active_trips(request.user))
            data['active_trips_count'] = len(all_active)
            data['batch_id'] = str(trip.batch_id) if trip.batch_id else None
            data['pickup_sequence'] = trip.pickup_sequence
            data['delivery_sequence'] = trip.delivery_sequence
            data['is_addon_offer'] = bool(trip.is_addon_offer)
            dp_req = getattr(request.user, 'driver_profile', None)
            hide_payout = bool(dp_req and dp_req.agency_id and dp_req.agency and dp_req.agency.hide_payout_from_driver)
            data['active_trips'] = [
                {
                    'id': str(t.id),
                    'order_id': str(t.order_id),
                    'order_number': t.order.order_number,
                    'status': t.status,
                    'pickup_sequence': t.pickup_sequence,
                    'delivery_sequence': t.delivery_sequence,
                    'restaurant_name': t.order.restaurant.name if t.order.restaurant else '',
                    'restaurant_address': t.order.restaurant.address_text if t.order.restaurant else '',
                    'customer_address': (t.order.delivery_address_snapshot or {}).get('street', ''),
                    'driver_earnings': '0.00' if hide_payout else str(t.driver_earnings),
                    'hide_payout': hide_payout,
                    'is_addon_offer': bool(t.is_addon_offer),
                    'extra_drop_bonus': '0.00' if hide_payout else str(t.extra_drop_bonus or '0.00'),
                }
                for t in all_active
            ]
            return Response(data)

        # Check if user is an active ASSISTANT on a large-order trip
        asst = (
            DeliveryTripAssistant.objects.filter(
                driver=request.user,
                status__in=[
                    DeliveryTripAssistant.Status.ACCEPTED,
                    DeliveryTripAssistant.Status.ARRIVED_AT_STORE,
                    DeliveryTripAssistant.Status.PICKED_UP,
                ],
                trip__status__in=[
                    DeliveryTrip.Status.ACCEPTED,
                    DeliveryTrip.Status.ARRIVED_AT_STORE,
                    DeliveryTrip.Status.PICKED_UP,
                    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
                ],
            )
            .select_related(
                'trip',
                'trip__order',
                'trip__order__restaurant',
                'trip__order__customer',
                'trip__order__delivery_address',
                'trip__driver',
                'trip__driver__driver_profile',
            )
            .prefetch_related(
                'trip__order__items__modifiers',
                'trip__assistants__driver__driver_profile',
                'trip__assistance_requests',
            )
            .first()
        )
        if asst:
            serializer = DeliveryTripDetailSerializer(asst.trip, context={'request': request, 'assistant_assignment': asst})
            return Response(serializer.data)

        # Fallback: check if driver has an active pending DeliveryOffer
        now = timezone.now()
        offer = DeliveryOffer.objects.filter(
            driver=request.user,
            status=DeliveryOffer.Status.PENDING,
            expires_at__gt=now
        ).select_related('order', 'order__restaurant', 'order__customer', 'trip', 'trip__driver').first()

        if offer:
            leader_name = (offer.trip.driver.get_full_name() or offer.trip.driver.username) if offer.trip and offer.trip.driver else None
            restaurant_logo = build_restaurant_logo(offer.order.restaurant, request=request)
            restaurant_phone = getattr(offer.order.restaurant, 'phone', '') or ''
            offer_data = {
                'id': str(offer.id),
                'trip_id': str(offer.trip_id) if offer.trip_id else None,
                'offer_role': offer.offer_role,
                'is_large_order': bool(offer.order.is_large_order or offer.offer_role == DeliveryOffer.OfferRole.ASSISTANT),
                'leader_name': leader_name,
                'order': {
                    'id': str(offer.order.id),
                    'order_number': offer.order.order_number,
                    'customer': {
                        'first_name': offer.order.customer.first_name if offer.order.customer else '',
                        'phone_number': offer.order.customer.phone_number if offer.order.customer else '',
                    } if offer.order.customer else None,
                    'restaurant': {
                        'id': str(offer.order.restaurant.id),
                        'name': offer.order.restaurant.name,
                        'phone_number': restaurant_phone,
                        'address_text': offer.order.restaurant.address_text or '',
                        'logo': restaurant_logo,
                        'latitude': float(offer.order.restaurant.latitude or 0),
                        'longitude': float(offer.order.restaurant.longitude or 0),
                    },
                    'delivery_address': offer.order.delivery_address_snapshot or {},
                    'delivery_address_snapshot': offer.order.delivery_address_snapshot or {},
                },
                'restaurant': {
                    'id': str(offer.order.restaurant.id),
                    'name': offer.order.restaurant.name,
                    'phone_number': restaurant_phone,
                    'address_text': offer.order.restaurant.address_text or '',
                    'logo': restaurant_logo,
                },
                'status': 'OFFERED',
                'driver_earnings': '0.00' if bool(getattr(request.user, 'driver_profile', None) and request.user.driver_profile.agency_id and request.user.driver_profile.agency and request.user.driver_profile.agency.hide_payout_from_driver) else str(offer.driver_earnings),
                'hide_payout': bool(getattr(request.user, 'driver_profile', None) and request.user.driver_profile.agency_id and request.user.driver_profile.agency and request.user.driver_profile.agency.hide_payout_from_driver),
                'distance_km': float(offer.estimated_distance_km or 0),
                'expires_at': offer.expires_at.isoformat(),
                'is_offer': True,
                'is_addon_offer': bool(offer.is_addon_offer),
                'detour_km': float(offer.detour_km or 0.0),
                'detour_minutes': float(offer.detour_minutes or 0.0),
                'extra_drop_bonus': str(offer.extra_drop_bonus or '0.00'),
                'batch_order_ids': offer.batch_order_ids or [],
                'batch_orders_count': len(offer.batch_order_ids) if offer.batch_order_ids else 1,
            }
            return Response(offer_data)

        return Response(None, status=status.HTTP_200_OK)


class DriverOffersListView(generics.ListAPIView):
    """List active pending offers for the authenticated driver."""
    serializer_class = DeliveryOfferDetailSerializer
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get_queryset(self):
        now = timezone.now()
        return (
            DeliveryOffer.objects.filter(
                driver=self.request.user,
                status=DeliveryOffer.Status.PENDING,
                expires_at__gt=now,
            )
            .select_related(
                'order',
                'order__restaurant',
                'order__customer',
                'trip',
                'trip__driver',
            )
            .annotate(items_count=Count('order__items'))
            .order_by('-offered_at')
        )


class DriverAcceptOfferView(APIView):
    """Driver accepts an offer atomically. Creates DeliveryTrip or DeliveryTripAssistant on success."""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, id):
        from .dispatch import accept_delivery_offer
        success, result = accept_delivery_offer(offer_id=id, driver_user=request.user)
        if not success:
            return Response({'error': result}, status=status.HTTP_409_CONFLICT)
        _invalidate_driver_analytics(request.user.id)
        if isinstance(result, DeliveryTripAssistant):
            return Response({
                'message': 'تم قبول طلب المساعدة والانضمام لفريق التوصيل',
                'trip': DeliveryTripDetailSerializer(result.trip, context={'request': request, 'assistant_assignment': result}).data
            })
        return Response({
            'message': 'تم قبول العرض بنجاح وبدء مهمة التوصيل',
            'trip': DeliveryTripDetailSerializer(result, context={'request': request}).data
        })


class DriverRejectOfferView(APIView):
    """Driver explicitly rejects an offer."""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, id):
        from .dispatch import reject_delivery_offer
        success, msg = reject_delivery_offer(offer_id=id, driver_user=request.user)
        if not success:
            return Response({'error': msg}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'message': msg})


class DriverAcceptTripView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, id):
        # 1. First check if id is an offer id (backward-compatible fallback)
        if DeliveryOffer.objects.filter(id=id, driver=request.user).exists():
            from .dispatch import accept_delivery_offer
            success, result = accept_delivery_offer(offer_id=id, driver_user=request.user)
            if not success:
                return Response({'error': result}, status=status.HTTP_409_CONFLICT)
            _invalidate_driver_analytics(request.user.id)
            return Response({'message': 'تم قبول العرض بنجاح وبدء الرحلة', 'trip': DeliveryTripDetailSerializer(result, context={'request': request}).data})

        # 2. Existing trip check
        trip = DeliveryTrip.objects.filter(
            Q(id=id) & (Q(driver=request.user) | Q(last_offered_to=request.user)),
            status=DeliveryTrip.Status.OFFERED
        ).first()

        if not trip:
            return Response({'error': 'عرض التوصيل غير متوفر أو تم سحبه/انتهت مهلته'}, status=status.HTTP_404_NOT_FOUND)

        trip.driver = request.user
        trip.status = DeliveryTrip.Status.ACCEPTED
        trip.accepted_at = timezone.now()
        trip.save(update_fields=['driver', 'status', 'accepted_at'])

        if hasattr(request.user, 'driver_profile'):
            profile = request.user.driver_profile
            profile.is_busy = True
            profile.save(update_fields=['is_busy'])
        _invalidate_driver_analytics(request.user.id)

        # Notify Customer, Restaurant, and Supervisor
        assign_payload = {
            'order_id': str(trip.order.id),
            'trip_status': trip.status,
            'driver_name': request.user.username,
            'driver_phone': request.user.phone_number,
        }
        publish_centrifugo_event(f"orders:order_{trip.order.id}", "DRIVER_ASSIGNED", assign_payload)
        if trip.order.customer_id:
            publish_centrifugo_event(f"orders:user_{trip.order.customer_id}", "DRIVER_ASSIGNED", assign_payload)
        if trip.order.restaurant_id and getattr(trip.order.restaurant, 'owner_id', None):
            publish_centrifugo_event(f"orders:merchant_{trip.order.restaurant.owner_id}", "DRIVER_ASSIGNED", assign_payload)
        publish_centrifugo_event("supervisor:operations", "DRIVER_ASSIGNED", assign_payload)

        return Response({'message': 'تم قبول الطلب بنجاح', 'trip': DeliveryTripDetailSerializer(trip, context={'request': request}).data})


class DriverRejectTripView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, id):
        if DeliveryOffer.objects.filter(id=id, driver=request.user).exists():
            from .dispatch import reject_delivery_offer
            success, msg = reject_delivery_offer(offer_id=id, driver_user=request.user)
            return Response({'message': msg})

        from .dispatch import handle_driver_timeout_or_rejection
        handle_driver_timeout_or_rejection(trip_id=id, driver_id=request.user.id)
        return Response({'message': 'تم رفض العرض وتوجيهه للكابتن التالي'})


class DriverPickupOrderView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, id):
        try:
            trip = DeliveryTrip.objects.select_related('order', 'order__restaurant').get(id=id, driver=request.user)
        except DeliveryTrip.DoesNotExist:
            return Response({'error': 'رحلة التوصيل غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        from .services import get_driver_store_pending_custody
        custody = get_driver_store_pending_custody(request.user, trip.order.restaurant)
        if custody:
            return Response(
                {
                    'error': f"عليك عهدة كاش سابقة لمتجر {custody['restaurant_name']} بقيمة {custody['total_amount']} ج.م ({custody['orders_count']} طلب). يرجى تسليم العهدة وإدخال رمز OTP المتجر أولاً.",
                    'pending_store_custody': custody,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        pickup_photo = (
            request.FILES.get('pickup_photo')
            or request.FILES.get('photo')
            or request.FILES.get('image')
        )
        if not pickup_photo:
            return Response({'error': 'يجب تصوير الطلب عند الاستلام من المطعم أولاً'}, status=status.HTTP_400_BAD_REQUEST)

        trip.pickup_photo = pickup_photo
        trip.status = DeliveryTrip.Status.PICKED_UP
        trip.picked_up_at = timezone.now()
        trip.save(update_fields=['status', 'picked_up_at', 'pickup_photo'])

        trip.order.transition_to(Order.Status.ON_THE_WAY, note="استلم الكابتن الطلب وهو في الطريق للعميل")
        _invalidate_driver_analytics(request.user.id)

        # Real-time event
        publish_centrifugo_event(
            channel=f"orders:order_{trip.order.id}",
            event_type="ORDER_PICKED_UP",
            data={'status': Order.Status.ON_THE_WAY, 'otp': trip.delivery_otp}
        )

        return Response({'message': 'تم تأكيد الاستلام بالصورة وبدء التوصيل للعميل', 'trip': DeliveryTripDetailSerializer(trip, context={'request': request}).data})


class DriverVerifyOTPAndCompleteView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, id):
        try:
            trip = DeliveryTrip.objects.get(id=id, driver=request.user)
        except DeliveryTrip.DoesNotExist:
            return Response({'error': 'رحلة التوصيل غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        pod_photo = (
            request.FILES.get('pod_photo')
            or request.FILES.get('proof_photo')
            or request.FILES.get('delivery_photo')
            or request.FILES.get('proof_of_delivery_photo')
            or request.FILES.get('photo')
            or request.data.get('pod_photo')
            or request.data.get('proof_photo')
            or request.data.get('delivery_photo')
            or request.data.get('proof_of_delivery_photo')
            or request.data.get('photo')
            or request.data.get('photo_url')
        )

        is_contactless = str(request.data.get('is_contactless', '')).lower() in ('true', '1') or request.data.get('is_contactless') is True
        if is_contactless:
            # F17: Enforce Proof of Delivery (POD) photo for contactless delivery
            if not pod_photo:
                return Response({'error': 'يجب إرفاق صورة إثبات التسليم للطلبات بدون تواصل'}, status=status.HTTP_400_BAD_REQUEST)

            if isinstance(pod_photo, str):
                pod_str = pod_photo.strip()
                if not (pod_str.startswith('http://') or pod_str.startswith('https://')):
                    return Response({'error': 'رابط صورة إثبات التسليم غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
            elif not (hasattr(pod_photo, 'read') or hasattr(pod_photo, 'name')):
                return Response({'error': 'ملف صورة إثبات التسليم غير صالح'}, status=status.HTTP_400_BAD_REQUEST)

            if hasattr(pod_photo, 'read') or hasattr(pod_photo, 'name'):
                trip.pod_photo = pod_photo

            # Complete via contactless Proof of Delivery (POD) photo
            trip.status = DeliveryTrip.Status.COMPLETED
            from django.utils import timezone
            trip.completed_at = timezone.now()
            note_text = request.data.get('note', 'تسليم بدون تواصل مع إثبات بالصورة عند الباب')
            trip.save(update_fields=['status', 'completed_at', 'pod_photo'])

            trip.order.transition_to(Order.Status.DELIVERED, note=f"تم التسليم بدون تواصل بواسطة الكابتن {request.user.username}: {note_text}")
            dp = getattr(request.user, 'driver_profile', None)
            is_store_captain = bool(dp and dp.own_fleet_restaurant_id)
            assigned_agency = dp.agency if (dp and dp.agency_id and not is_store_captain) else None
            if assigned_agency:
                trip.agency = assigned_agency
                trip.driver_earnings = assigned_agency.compute_payout(trip.distance_km, trip.driver_earnings)
                trip.save(update_fields=['agency', 'driver_earnings'])
            elif is_store_captain:
                trip.driver_earnings = Decimal('0.00')
                trip.save(update_fields=['driver_earnings'])

            if dp:
                from apps.deliveries.batching import count_driver_active_trips, get_effective_dispatch_settings, update_batch_status_if_complete
                eff = get_effective_dispatch_settings()
                remaining = count_driver_active_trips(request.user, exclude_trip_id=trip.id)
                dp.is_busy = remaining >= max(1, int(eff['effective_max_orders'])) if remaining > 0 else False
                dp.total_delivered_orders += 1
                if not is_store_captain and not assigned_agency and trip.order.payment_method == Order.PaymentMethod.COD:
                    dp.cash_in_hand += trip.order.total_amount
                dp.save()
                if trip.batch_id:
                    update_batch_status_if_complete(trip.batch_id)

            if not is_store_captain and not assigned_agency and Decimal(str(trip.driver_earnings or '0.00')) > Decimal('0.00'):
                from apps.payments.models import Wallet, Transaction
                ref_id = f"EARN-{str(trip.id)[:8].upper()}"
                if not Transaction.objects.filter(reference_id=ref_id).exists():
                    wallet, _ = Wallet.objects.select_for_update().get_or_create(
                        user=request.user,
                        defaults={'currency': getattr(trip.order, 'currency', 'EGP') or 'EGP', 'balance': Decimal('0.00')},
                    )
                    earn_amt = Decimal(str(trip.driver_earnings))
                    wallet.balance = Decimal(str(wallet.balance)) + earn_amt
                    wallet.save(update_fields=['balance', 'updated_at'])
                    Transaction.objects.create(
                        wallet=wallet,
                        amount=earn_amt,
                        transaction_type=Transaction.Types.TOPUP,
                        reference_id=ref_id,
                        description=f"أرباح توصيل الطلب #{trip.order.order_number}",
                    )

            publish_centrifugo_event(
                channel=f"orders:order_{trip.order.id}",
                event_type="ORDER_DELIVERED",
                data={'status': Order.Status.DELIVERED}
            )
            _invalidate_driver_analytics(request.user.id)
            try:
                from apps.deliveries.suspension_service import apply_pending_suspension_if_idle
                apply_pending_suspension_if_idle(request.user)
            except Exception:
                pass
            return Response({'message': 'تم إثبات التسليم بالصورة وإكمال الطلب بنجاح', 'trip': DeliveryTripDetailSerializer(trip, context={'request': request}).data})

        if not pod_photo or not (hasattr(pod_photo, 'read') or hasattr(pod_photo, 'name')):
            return Response({'error': 'يجب تصوير الطلب عند التسليم للعميل قبل تأكيد الإنهاء'}, status=status.HTTP_400_BAD_REQUEST)

        serializer = VerifyOTPInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        otp = serializer.validated_data['otp']

        from django.db import transaction
        with transaction.atomic():
            success = trip.verify_otp_and_complete(otp)
            if not success:
                return Response({'error': 'كود التحقق (OTP) غير صحيح! يرجى التأكد من العميل.'}, status=status.HTTP_400_BAD_REQUEST)
            trip.pod_photo = pod_photo
            trip.save(update_fields=['pod_photo'])

        # Real-time event
        publish_centrifugo_event(
            channel=f"orders:order_{trip.order.id}",
            event_type="ORDER_DELIVERED",
            data={'status': Order.Status.DELIVERED}
        )
        _invalidate_driver_analytics(request.user.id)
        try:
            from apps.deliveries.suspension_service import apply_pending_suspension_if_idle
            apply_pending_suspension_if_idle(request.user)
        except Exception:
            pass

        return Response({'message': 'تم إثبات التسليم بالصورة ورمز التحقق وإكمال الطلب بنجاح', 'trip': DeliveryTripDetailSerializer(trip, context={'request': request}).data})


class DriverShiftView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request):
        status_val = request.data.get('status', 'TOGGLE').upper()
        profile, _ = DriverProfile.objects.get_or_create(user=request.user)

        wants_online = status_val == 'ONLINE' or (status_val not in ('BREAK', 'OFFLINE') and not profile.is_online)
        if wants_online and profile.is_shift_locked:
            from zoneinfo import ZoneInfo
            cairo_tz = ZoneInfo('Africa/Cairo')
            unlock_str = profile.shift_locked_until.astimezone(cairo_tz).strftime('%Y-%m-%d %H:%M')
            return Response(
                {
                    'error': f"تم قفل ورديتك من قِبل المشرف لباقي اليوم حتى {unlock_str}. السبب: {profile.shift_lock_reason or 'قرار إداري'}",
                    'is_shift_locked': True,
                    'shift_locked_until': profile.shift_locked_until.isoformat(),
                    'shift_lock_reason': profile.shift_lock_reason or '',
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        wants_unavailable = status_val in ('BREAK', 'OFFLINE') or (
            status_val not in ('ONLINE',) and profile.is_online
        )
        if wants_unavailable:
            has_active_trip = DeliveryTrip.objects.filter(
                driver=request.user,
                status__in=[
                    DeliveryTrip.Status.ACCEPTED,
                    DeliveryTrip.Status.ARRIVED_AT_STORE,
                    DeliveryTrip.Status.PICKED_UP,
                    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
                ],
            ).exists()
            if has_active_trip:
                return Response(
                    {'error': 'لا يمكنك الدخول في استراحة أو إنهاء العمل أثناء وجود طلب نشط. يرجى إتمام الطلب أولاً.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if status_val == 'ONLINE':
            profile.is_online = True
            msg = "الكابتن الآن متصل ومستعد للعمل"
        elif status_val == 'BREAK':
            profile.is_online = False
            msg = "الكابتن الآن في استراحة مؤقتة"
        elif status_val == 'OFFLINE':
            profile.is_online = False
            msg = "تم إنهاء الوردية، الكابتن غير متصل"
        else:
            profile.is_online = not profile.is_online
            msg = f"الكابتن الآن {'متصل' if profile.is_online else 'غير متصل'}"

        profile.save(update_fields=['is_online'])
        _invalidate_driver_analytics(request.user.id)
        return Response({
            'is_online': profile.is_online,
            'status': 'ONLINE' if profile.is_online else ('BREAK' if status_val == 'BREAK' else 'OFFLINE'),
            'is_shift_locked': profile.is_shift_locked,
            'shift_locked_until': profile.shift_locked_until.isoformat() if profile.shift_locked_until else None,
            'shift_lock_reason': profile.shift_lock_reason or '',
            'message': msg
        })


class DriverTripsListView(generics.ListAPIView):
    serializer_class = DeliveryTripListSerializer
    pagination_class = DriverTripsPagination
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get_queryset(self):
        status_filter = self.request.query_params.get('status')
        qs = (
            DeliveryTrip.objects.filter(driver=self.request.user)
            .select_related(
                'order__restaurant',
                'order__customer',
                'order__delivery_address',
            )
            .order_by('-offered_at')
        )

        if status_filter and status_filter.upper() != 'ALL':
            if status_filter.upper() == 'COMPLETED':
                qs = qs.filter(status=DeliveryTrip.Status.COMPLETED)
            elif status_filter.upper() == 'CANCELLED':
                qs = qs.filter(status=DeliveryTrip.Status.CANCELLED)
            elif status_filter.upper() == 'ACTIVE':
                qs = qs.filter(status__in=[
                    DeliveryTrip.Status.OFFERED,
                    DeliveryTrip.Status.ACCEPTED,
                    DeliveryTrip.Status.ARRIVED_AT_STORE,
                    DeliveryTrip.Status.PICKED_UP,
                    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
                ])
            else:
                qs = qs.filter(status=status_filter.upper())
        return qs


class DriverTripDetailView(generics.RetrieveAPIView):
    serializer_class = DeliveryTripDetailSerializer
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]
    lookup_field = 'id'

    def get_queryset(self):
        return (
            DeliveryTrip.objects.filter(driver=self.request.user)
            .select_related(
                'order__restaurant',
                'order__customer',
                'order__delivery_address',
                'driver__driver_profile',
            )
            .prefetch_related(
                'order__items__modifiers',
                'assistants__driver__driver_profile',
                'assistance_requests',
            )
        )


class DriverRouteView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, id):
        try:
            trip = DeliveryTrip.objects.select_related('order__restaurant', 'order__customer').get(id=id, driver=request.user)
        except DeliveryTrip.DoesNotExist:
            return Response({'error': 'الرحلة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        driver_profile = getattr(request.user, 'driver_profile', None)
        origin_lat = request.data.get('origin_lat') or (driver_profile.current_latitude if driver_profile else None)
        origin_lon = request.data.get('origin_lon') or (driver_profile.current_longitude if driver_profile else None)

        # Destination logic
        is_to_store = trip.status in [DeliveryTrip.Status.OFFERED, DeliveryTrip.Status.ACCEPTED, DeliveryTrip.Status.ARRIVED_AT_STORE]
        if is_to_store:
            dest_lat = trip.order.restaurant.latitude if (trip.order and trip.order.restaurant) else None
            dest_lon = trip.order.restaurant.longitude if (trip.order and trip.order.restaurant) else None
            dest_name = trip.order.restaurant.name if (trip.order and trip.order.restaurant) else 'المطعم'
            dest_type = 'RESTAURANT'
        else:
            addr = dict(trip.order.delivery_address_snapshot or {}) if trip.order else {}
            dest_lat = addr.get('latitude')
            dest_lon = addr.get('longitude')
            if (not dest_lat or not dest_lon) and trip.order and trip.order.delivery_address:
                dest_lat = trip.order.delivery_address.latitude
                dest_lon = trip.order.delivery_address.longitude
            dest_name = ((trip.order.customer.first_name if trip.order and trip.order.customer else None) or 'العميل')
            dest_type = 'CUSTOMER'

        if not dest_lat or not dest_lon:
            return Response({'error': 'إحداثيات الوجهة غير متوفرة'}, status=status.HTTP_400_BAD_REQUEST)

        # Only synthesize a temporary display origin if the driver has never reported GPS yet.
        # Never mutate DriverProfile coordinates or teleport a real driver who arrived near destination.
        if not origin_lat or not origin_lon:
            if is_to_store:
                origin_lat = float(dest_lat) - 0.015
                origin_lon = float(dest_lon) - 0.012
            else:
                rest = trip.order.restaurant if (trip.order and trip.order.restaurant) else None
                if rest and rest.latitude and rest.longitude:
                    try:
                        r_lat = float(rest.latitude)
                        r_lon = float(rest.longitude)
                        if abs(r_lat - float(dest_lat)) > 0.001 or abs(r_lon - float(dest_lon)) > 0.001:
                            origin_lat = r_lat
                            origin_lon = r_lon
                        else:
                            origin_lat = float(dest_lat) - 0.016
                            origin_lon = float(dest_lon) - 0.012
                    except Exception:
                        origin_lat = float(dest_lat) - 0.016
                        origin_lon = float(dest_lon) - 0.012
                else:
                    origin_lat = float(dest_lat) - 0.016
                    origin_lon = float(dest_lon) - 0.012

        origin_lat = float(origin_lat)
        origin_lon = float(origin_lon)
        dest_lat = float(dest_lat)
        dest_lon = float(dest_lon)

        if abs(origin_lat - dest_lat) < 0.0003 and abs(origin_lon - dest_lon) < 0.0003:
            return Response({
                'phase': dest_type,
                'destination_name': dest_name,
                'origin': {'latitude': origin_lat, 'longitude': origin_lon},
                'destination': {'latitude': dest_lat, 'longitude': dest_lon},
                'polyline': '',
                'distance_km': 0.0,
                'duration_minutes': 0,
                'steps': [],
                'is_cached': False,
            })

        import re
        import requests
        from apps.accounts.models import PlatformSetting

        from .osrm_service import get_driving_route

        force_refresh = bool(request.data.get('force_refresh', False))
        cache_key = f"trip_route:{trip.id}:{dest_type}"

        if not force_refresh:
            cached_bytes = get_cached_bytes(cache_key)
            if cached_bytes is not None:
                import orjson as _orjson
                cached_data = _orjson.loads(cached_bytes)
                if cached_data and cached_data.get('polyline') and (float(cached_data.get('distance_km', 0)) > 0):
                    c_orig = cached_data.get('origin') or {}
                    try:
                        d_moved = haversine_distance_km(
                            origin_lat, origin_lon,
                            float(c_orig.get('latitude', origin_lat)),
                            float(c_orig.get('longitude', origin_lon)),
                        )
                    except Exception:
                        d_moved = 0.0
                    if d_moved <= 0.15:
                        cached_data['is_cached'] = True
                        return PreSerializedJSONResponse(dumps_json_bytes(cached_data), headers={'X-Cache': 'HIT'})

        polyline_points = ""
        distance_km = round(trip.distance_km or 0.0, 2)
        duration_mins = 15
        steps_list = []

        # OSRM Only (OSM road network, free & 100% aligned with OSM tiles)
        osrm_res = get_driving_route(origin_lat, origin_lon, dest_lat, dest_lon, overview=True)
        if osrm_res and osrm_res.get('polyline'):
            polyline_points = osrm_res['polyline']
            distance_km = osrm_res['distance_km']
            duration_mins = osrm_res['duration_minutes']
            steps_list = osrm_res.get('steps', [])
        else:
            distance_km = round(haversine_distance_km(origin_lat, origin_lon, dest_lat, dest_lon), 2)
            duration_mins = max(1, round((distance_km / 30.0) * 60))

        result = {
            'phase': dest_type,
            'destination_name': dest_name,
            'origin': {'latitude': origin_lat, 'longitude': origin_lon},
            'destination': {'latitude': dest_lat, 'longitude': dest_lon},
            'polyline': polyline_points,
            'distance_km': distance_km,
            'duration_minutes': duration_mins,
            'steps': steps_list,
            'is_cached': False
        }

        raw_bytes = dumps_json_bytes(result)
        # Cache for 15 minutes (or until phase transition / forced recalculation)
        if polyline_points:
            set_cached_bytes(cache_key, raw_bytes, timeout=900)

        return PreSerializedJSONResponse(raw_bytes, headers={'X-Cache': 'MISS'})


class DriverAnalyticsView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request):
        from apps.accounts.models import PlatformSetting
        from datetime import timedelta

        cache_key = f"driver_analytics:{request.user.id}"
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(cached_bytes, headers={'X-Cache': 'HIT'})

        profile = getattr(request.user, 'driver_profile', None)
        if not profile:
            profile, _ = DriverProfile.objects.get_or_create(user=request.user)

        now = timezone.now()
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        week_start = today_start - timedelta(days=7)
        month_start = today_start.replace(day=1)

        agg = DeliveryTrip.objects.filter(
            driver=request.user,
            status=DeliveryTrip.Status.COMPLETED,
        ).aggregate(
            earnings_today=Sum('driver_earnings', filter=Q(completed_at__gte=today_start)),
            earnings_week=Sum('driver_earnings', filter=Q(completed_at__gte=week_start)),
            earnings_month=Sum('driver_earnings', filter=Q(completed_at__gte=month_start)),
            trips_today_count=Count('id', filter=Q(completed_at__gte=today_start)),
            trips_week_count=Count('id', filter=Q(completed_at__gte=week_start)),
            distance_total=Sum('distance_km'),
        )

        earnings_today = agg['earnings_today'] or 0
        earnings_week = agg['earnings_week'] or 0
        earnings_month = agg['earnings_month'] or 0
        trips_today_count = agg['trips_today_count'] or 0
        trips_week_count = agg['trips_week_count'] or 0
        distance_total = agg['distance_total'] or 0

        platform_settings = PlatformSetting.get_settings()
        cod_ceiling = platform_settings.cod_max_ceiling

        payload = {
            'total_delivered': profile.total_delivered_orders,
            'rating': profile.rating,
            'cash_in_hand': str(profile.cash_in_hand),
            'cod_max_ceiling': str(cod_ceiling),
            'earnings_today': str(earnings_today),
            'earnings_week': str(earnings_week),
            'earnings_month': str(earnings_month),
            'trips_today_count': trips_today_count,
            'trips_week_count': trips_week_count,
            'total_distance_km': round(float(distance_total), 1),
            'vehicle_type': profile.get_vehicle_type_display(),
            'vehicle_type_code': profile.vehicle_type,
            'license_plate': profile.license_plate,
            'is_online': profile.is_online,
            'is_shift_locked': profile.is_shift_locked,
            'shift_locked_until': profile.shift_locked_until.isoformat() if profile.shift_locked_until else None,
            'shift_lock_reason': profile.shift_lock_reason or '',
            'current_latitude': float(profile.current_latitude) if profile.current_latitude else 30.1200,
            'current_longitude': float(profile.current_longitude) if profile.current_longitude else 31.6100,
        }
        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, timeout=30)
        return PreSerializedJSONResponse(raw_bytes, headers={'X-Cache': 'MISS'})


class DriverWalletPayoutRequestView(APIView):
    """POST /api/v1/driver/wallet/payout-request/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request):
        import uuid
        from decimal import Decimal, InvalidOperation
        from django.db import transaction
        from apps.payments.models import Wallet, Transaction
        from apps.payments.serializers import TransactionSerializer
        from .models import DriverPayoutRequest

        raw_amount = request.data.get('amount')
        note = str(request.data.get('note', '') or '').strip()

        if raw_amount is None or str(raw_amount).strip() == '':
            return Response({'error': 'يرجى تحديد مبلغ السحب'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            amount = Decimal(str(raw_amount))
        except (InvalidOperation, ValueError, TypeError):
            return Response({'error': 'قيمة المبلغ غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)

        if not amount.is_finite():
            return Response({'error': 'قيمة المبلغ غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)

        if amount <= Decimal('0.00'):
            return Response({'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)

        min_payout = Decimal('50.00')
        if amount < min_payout:
            return Response(
                {'error': f'الحد الأدنى لسحب الأرباح هو {min_payout} ج.م'},
                status=status.HTTP_400_BAD_REQUEST
            )

        with transaction.atomic():
            wallet, _ = Wallet.objects.select_for_update().get_or_create(
                user=request.user,
                defaults={'currency': 'EGP', 'balance': Decimal('0.00')}
            )
            current_balance = Decimal(str(wallet.balance))
            if current_balance < amount:
                return Response(
                    {'error': 'رصيد المحفظة غير كافٍ لإتمام طلب السحب'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            wallet.balance = current_balance - amount
            wallet.save(update_fields=['balance', 'updated_at'])

            ref_id = f"PAYREQ-{uuid.uuid4().hex[:8].upper()}"
            tx = Transaction.objects.create(
                wallet=wallet,
                amount=-amount,
                transaction_type=Transaction.Types.PAYOUT,
                reference_id=ref_id,
                description=note or f"طلب سحب أرباح بمبلغ {amount} {wallet.currency}"
            )
            payout_req = DriverPayoutRequest.objects.create(
                driver=request.user,
                amount=amount,
                balance_before=current_balance,
                balance_after=wallet.balance,
                status=DriverPayoutRequest.Status.PENDING,
                reference_number=ref_id,
                notes=note or f"طلب سحب أرباح بمبلغ {amount} {wallet.currency}",
            )

        return Response({
            'message': f'تم رفع طلب سحب مبلغ {amount} {wallet.currency} بنجاح',
            'balance': str(wallet.balance),
            'currency': wallet.currency,
            'payout_request_id': str(payout_req.id),
            'transaction': TransactionSerializer(tx).data,
        }, status=status.HTTP_201_CREATED)


class DriverWalletCashDepositView(APIView):
    """POST /api/v1/driver/wallet/cash-deposit/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request):
        return Response(
            {'error': 'تم إيقاف التوريد العام للمنصة؛ يرجى تسليم العهدة للمتجر مباشرة عبر رمز OTP المتجر.'},
            status=status.HTTP_400_BAD_REQUEST,
        )


class DriverWalletTransactionsView(APIView):
    """GET /api/v1/driver/wallet/transactions/"""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def get(self, request):
        from apps.payments.models import Wallet, Transaction
        from apps.payments.serializers import TransactionSerializer
        from .models import DriverCashSettlement, DriverPayoutRequest
        from apps.support.services import build_support_attachment_url

        wallet, _ = Wallet.objects.get_or_create(user=request.user)
        txs = list(Transaction.objects.filter(wallet=wallet).order_by('-created_at')[:50])
        tx_refs = [t.reference_id for t in txs if t.reference_id]
        payouts_by_ref = (
            {
                pr.reference_number: pr
                for pr in DriverPayoutRequest.objects.filter(
                    driver=request.user,
                    reference_number__in=tx_refs,
                ).select_related('reviewed_by')
                if pr.reference_number
            }
            if tx_refs
            else {}
        )

        settlements = list(
            DriverCashSettlement.objects.filter(driver=request.user)
            .select_related('supervisor', 'approved_by')
            .order_by('-created_at')[:20]
        )
        settlements_by_ref = {
            s.reference_number: s
            for s in settlements
            if s.reference_number
        }

        tx_data = TransactionSerializer(txs, many=True).data
        for item in tx_data:
            ref = item.get('reference_id') or ''
            pr = payouts_by_ref.get(ref)
            if pr:
                item['payout_status'] = pr.status
                item['payout_status_display'] = pr.get_status_display()
                item['balance_before'] = str(pr.balance_before)
                item['balance_after'] = str(pr.balance_after)
                item['rejection_reason'] = pr.rejection_reason
                item['reviewed_by_name'] = (pr.reviewed_by.get_full_name() or pr.reviewed_by.username) if pr.reviewed_by else None
                item['reviewed_at'] = pr.reviewed_at.isoformat() if pr.reviewed_at else None

            st = settlements_by_ref.get(ref)
            if st:
                item['receipt_screenshot_url'] = build_support_attachment_url(st.receipt_screenshot, request=request) if st.receipt_screenshot else None
                if not item.get('reviewed_by_name'):
                    item['approved_by_name'] = (st.approved_by.get_full_name() or st.approved_by.username) if st.approved_by else (
                        (st.supervisor.get_full_name() or st.supervisor.username) if st.supervisor else None
                    )
                    item['approved_at'] = st.approved_at.isoformat() if st.approved_at else None

        settlement_list = [
            {
                'id': str(s.id),
                'amount': str(s.amount),
                'status': s.status,
                'status_display': s.get_status_display(),
                'reference_number': s.reference_number,
                'receipt_screenshot_url': build_support_attachment_url(s.receipt_screenshot, request=request) if s.receipt_screenshot else None,
                'balance_before': str(s.balance_before),
                'balance_after': str(s.balance_after),
                'rejection_reason': s.rejection_reason,
                'approved_by_name': (s.approved_by.get_full_name() or s.approved_by.username) if s.approved_by else (
                    (s.supervisor.get_full_name() or s.supervisor.username) if s.supervisor else None
                ),
                'approved_at': s.approved_at.isoformat() if s.approved_at else None,
                'notes': s.notes,
                'created_at': s.created_at.isoformat(),
            }
            for s in settlements
        ]

        return Response({
            'balance': str(wallet.balance),
            'currency': wallet.currency,
            'transactions': tx_data,
            'settlements': settlement_list,
        }, status=status.HTTP_200_OK)


class DriverRequestAssistanceView(APIView):
    """Leader submits an assistance request form (reason, count, optional photo) + opens SupportTicket for supervisor approval & chat."""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, id):
        from .models import AssistanceRequest
        from apps.support.models import SupportTicket, TicketMessage

        try:
            trip = DeliveryTrip.objects.select_related('order', 'order__restaurant', 'driver').get(id=id, driver=request.user)
        except DeliveryTrip.DoesNotExist:
            return Response({'error': 'الرحلة غير موجودة أو لا تنتمي لك كقائد'}, status=status.HTTP_404_NOT_FOUND)

        if trip.status not in (DeliveryTrip.Status.ACCEPTED, DeliveryTrip.Status.ARRIVED_AT_STORE):
            return Response({'error': 'يمكن طلب المساعدة فقط قبل استلام الطلب من المتجر'}, status=status.HTTP_400_BAD_REQUEST)

        existing = trip.assistance_requests.filter(status=AssistanceRequest.Status.PENDING).first()
        if existing:
            return Response({
                'message': 'لديك طلب مساعدة قيد المراجعة بالفعل من المشرف',
                'assistance_request': {
                    'id': str(existing.id),
                    'status': existing.status,
                    'requested_count': existing.requested_count,
                    'reason': existing.reason,
                    'ticket_id': str(existing.ticket_id) if existing.ticket_id else None,
                },
                'ticket_id': str(existing.ticket_id) if existing.ticket_id else None,
            }, status=status.HTTP_200_OK)

        count = int(request.data.get('count') or 1)
        count = max(1, min(3, count))
        reason = str(request.data.get('reason') or 'طلب مساعدة كابتن في توصيل أوردر كبير').strip()
        photo = request.FILES.get('photo')

        order = trip.order
        ticket = SupportTicket.objects.create(
            user=request.user,
            user_role='DRIVER',
            order=order,
            category=SupportTicket.Category.ASSISTANCE_REQUEST,
            priority=SupportTicket.Priority.HIGH,
            subject=f"طلب مساعدة طيار ({count}) للطلب #{order.order_number}",
        )
        TicketMessage.objects.create(
            ticket=ticket,
            sender=request.user,
            message_text=f"سبب طلب المساعدة: {reason}\nعدد الطيارين المطلوب: {count}",
            attachment=photo if photo else None,
        )
        ar = AssistanceRequest.objects.create(
            trip=trip,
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
            'order_number': order.order_number,
            'driver_name': request.user.get_full_name() or request.user.username,
            'requested_count': count,
            'reason': reason,
        })
        publish_centrifugo_event("support_desk_updates", "NEW_TICKET", {'ticket_id': str(ticket.id)})
        from apps.notifications.services import send_fcm_to_supervisors
        send_fcm_to_supervisors(
            title=f"طلب كابتن مساعد للطلب #{order.order_number} 🤝",
            body=f"الكابتن {request.user.get_full_name() or request.user.username} طلب {count} مساعد",
            data={
                'event': 'ASSISTANCE_REQUEST_CREATED',
                'assistance_request_id': str(ar.id),
                'ticket_id': str(ticket.id),
                'order_number': order.order_number,
                'url': '/',
            },
            priority='high',
        )

        return Response({
            'message': 'تم إرسال طلب المساعدة للمشرف للمراجعة والموافقة',
            'assistance_request': {
                'id': str(ar.id),
                'status': ar.status,
                'status_display': ar.get_status_display(),
                'requested_count': ar.requested_count,
                'reason': ar.reason,
                'ticket_id': str(ticket.id),
            },
            'ticket_id': str(ticket.id),
            'trip': DeliveryTripDetailSerializer(trip, context={'request': request}).data,
        }, status=status.HTTP_201_CREATED)


class DriverAssistantStatusUpdateView(APIView):
    """Assistant driver updates their own status (ARRIVED_AT_STORE -> PICKED_UP -> DELIVERED)."""
    permission_classes = [permissions.IsAuthenticated, IsApprovedDriver]

    def post(self, request, id):
        from .dispatch import broadcast_team_updated
        try:
            asst = DeliveryTripAssistant.objects.select_related('trip', 'trip__order', 'driver', 'driver__driver_profile').get(
                id=id, driver=request.user
            )
        except DeliveryTripAssistant.DoesNotExist:
            return Response({'error': 'مهمة المساعدة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        new_status = request.data.get('status')
        allowed = {
            DeliveryTripAssistant.Status.ARRIVED_AT_STORE,
            DeliveryTripAssistant.Status.PICKED_UP,
            DeliveryTripAssistant.Status.DELIVERED,
        }
        if new_status not in allowed:
            return Response({'error': 'حالة غير صالحة للمساعد'}, status=status.HTTP_400_BAD_REQUEST)

        if new_status == DeliveryTripAssistant.Status.DELIVERED:
            asst.mark_delivered()
        else:
            asst.status = new_status
            if new_status == DeliveryTripAssistant.Status.PICKED_UP and not asst.picked_up_at:
                asst.picked_up_at = timezone.now()
                asst.save(update_fields=['status', 'picked_up_at'])
            else:
                asst.save(update_fields=['status'])

        broadcast_team_updated(asst.trip)
        _invalidate_driver_analytics(request.user.id)
        return Response({
            'message': 'تم تحديث حالة المساعد بنجاح',
            'trip': DeliveryTripDetailSerializer(asst.trip, context={'request': request, 'assistant_assignment': asst}).data,
        }, status=status.HTTP_200_OK)

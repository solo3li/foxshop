from decimal import Decimal
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.deliveries.models import AgencySettlement, DeliveryTrip, DriverProfile, FleetAgency
from apps.deliveries.views_ops import (
    IsOpsManagerOrAdmin,
    IsSupervisorOrAbove,
    log_supervisor_action,
)
from apps.orders.models import Order
from apps.restaurants.models import Restaurant, calculate_order_pricing


def _serialize_agency(agency: FleetAgency) -> dict:
    unsettled_qs = DeliveryTrip.objects.filter(
        agency=agency,
        status=DeliveryTrip.Status.COMPLETED,
        is_agency_settled=False,
    ).select_related('order')
    unsettled_trips_count = unsettled_qs.count()
    unsettled_payout = unsettled_qs.aggregate(s=Sum('driver_earnings'))['s'] or Decimal('0.00')
    unsettled_cod = unsettled_qs.filter(
        order__payment_method=Order.PaymentMethod.COD
    ).aggregate(s=Sum('order__total_amount'))['s'] or Decimal('0.00')

    return {
        'id': str(agency.id),
        'name': agency.name,
        'contact_person': agency.contact_person,
        'phone': agency.phone,
        'manager_user_id': str(agency.manager_user_id) if agency.manager_user_id else None,
        'payout_model': agency.payout_model,
        'payout_model_label': agency.get_payout_model_display(),
        'fixed_payout_per_order': float(agency.fixed_payout_per_order),
        'tiered_rates': agency.tiered_rates or [],
        'cod_ceiling': float(agency.cod_ceiling),
        'hide_payout_from_driver': bool(agency.hide_payout_from_driver),
        'is_active': bool(agency.is_active),
        'drivers_count': agency.drivers.count(),
        'unsettled_trips_count': unsettled_trips_count,
        'unsettled_cod': float(unsettled_cod),
        'unsettled_payout': float(unsettled_payout),
        'unsettled_net': float(Decimal(str(unsettled_cod)) - Decimal(str(unsettled_payout))),
        'created_at': agency.created_at,
    }


def _serialize_driver_brief(p: DriverProfile) -> dict:
    u = p.user
    return {
        'id': str(p.id),
        'user_id': str(u.id),
        'name': f"{u.first_name or ''} {u.last_name or ''}".strip() or u.username,
        'phone_number': getattr(u, 'phone_number', '') or '',
        'vehicle_type': p.vehicle_type,
        'is_online': bool(p.is_online),
        'is_busy': bool(p.is_busy),
        'total_delivered_orders': p.total_delivered_orders,
        'agency_id': str(p.agency_id) if p.agency_id else None,
        'own_fleet_restaurant_id': str(p.own_fleet_restaurant_id) if p.own_fleet_restaurant_id else None,
    }


class SupervisorFleetAgenciesView(APIView):
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        agencies = FleetAgency.objects.all().prefetch_related('drivers')
        return Response({'agencies': [_serialize_agency(a) for a in agencies]})

    def post(self, request):
        if not IsOpsManagerOrAdmin().has_permission(request, self):
            return Response({'error': 'إنشاء مكاتب التوصيل متاح لمدير العمليات والأدمن فقط.'}, status=status.HTTP_403_FORBIDDEN)
        name = (request.data.get('name') or '').strip()
        if not name:
            return Response({'error': 'يرجى إدخال اسم المكتب.'}, status=status.HTTP_400_BAD_REQUEST)
        payout_model = (request.data.get('payout_model') or 'FLAT').upper()
        if payout_model not in dict(FleetAgency.PayoutModel.choices):
            payout_model = FleetAgency.PayoutModel.FLAT
        try:
            fixed_payout = Decimal(str(request.data.get('fixed_payout_per_order', '22.00')))
            cod_ceiling = Decimal(str(request.data.get('cod_ceiling', '15000.00')))
        except Exception:
            return Response({'error': 'قيم المبالغ غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
        tiered = request.data.get('tiered_rates')
        if not isinstance(tiered, list):
            tiered = [
                {'max_km': 4, 'payout': 20},
                {'max_km': 8, 'payout': 28},
                {'max_km': 999, 'payout': 35},
            ]
        agency = FleetAgency.objects.create(
            name=name,
            contact_person=(request.data.get('contact_person') or '').strip(),
            phone=(request.data.get('phone') or '').strip(),
            payout_model=payout_model,
            fixed_payout_per_order=max(Decimal('0.00'), fixed_payout),
            tiered_rates=tiered,
            cod_ceiling=max(Decimal('0.00'), cod_ceiling),
            hide_payout_from_driver=bool(request.data.get('hide_payout_from_driver', True)),
            is_active=bool(request.data.get('is_active', True)),
        )
        log_supervisor_action(request, 'AGENCY_CREATE', 'fleet_agency', str(agency.id), agency.name, {'payout_model': payout_model})
        return Response({'message': 'تم إنشاء مكتب التوصيل بنجاح.', 'agency': _serialize_agency(agency)}, status=status.HTTP_201_CREATED)


class SupervisorFleetAgencyDetailView(APIView):
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request, agency_id):
        agency = FleetAgency.objects.filter(id=agency_id).first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        drivers = DriverProfile.objects.filter(agency=agency).select_related('user')
        available_drivers = DriverProfile.objects.filter(
            agency__isnull=True,
            own_fleet_restaurant__isnull=True,
            approval_status=DriverProfile.ApprovalStatus.APPROVED,
        ).select_related('user')[:100]
        settlements = list(
            AgencySettlement.objects.filter(agency=agency)
            .order_by('-created_at')[:30]
            .values(
                'id', 'period_label', 'trips_count', 'cod_collected',
                'payout_due', 'adjustments', 'net_amount', 'status', 'notes', 'settled_at', 'created_at',
            )
        )
        return Response({
            'agency': _serialize_agency(agency),
            'drivers': [_serialize_driver_brief(d) for d in drivers],
            'available_drivers': [_serialize_driver_brief(d) for d in available_drivers],
            'settlements': settlements,
        })

    def patch(self, request, agency_id):
        if not IsOpsManagerOrAdmin().has_permission(request, self):
            return Response({'error': 'تعديل إعدادات المكتب متاح لمدير العمليات والأدمن فقط.'}, status=status.HTTP_403_FORBIDDEN)
        agency = FleetAgency.objects.filter(id=agency_id).first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        for f in ('name', 'contact_person', 'phone'):
            if f in request.data:
                setattr(agency, f, (request.data.get(f) or '').strip())
        if 'payout_model' in request.data and str(request.data['payout_model']).upper() in dict(FleetAgency.PayoutModel.choices):
            agency.payout_model = str(request.data['payout_model']).upper()
        for f in ('fixed_payout_per_order', 'cod_ceiling'):
            if f in request.data:
                try:
                    setattr(agency, f, max(Decimal('0.00'), Decimal(str(request.data[f]))))
                except Exception:
                    return Response({'error': f'قيمة غير صالحة للحقل {f}.'}, status=status.HTTP_400_BAD_REQUEST)
        if 'tiered_rates' in request.data and isinstance(request.data['tiered_rates'], list):
            agency.tiered_rates = request.data['tiered_rates']
        for f in ('hide_payout_from_driver', 'is_active'):
            if f in request.data:
                setattr(agency, f, bool(request.data[f]))
        agency.save()
        log_supervisor_action(request, 'AGENCY_UPDATE', 'fleet_agency', str(agency.id), agency.name, {'payout_model': agency.payout_model})
        return Response({'message': 'تم تحديث إعدادات المكتب.', 'agency': _serialize_agency(agency)})


class SupervisorAgencyAssignDriverView(APIView):
    permission_classes = [IsOpsManagerOrAdmin]

    def post(self, request, agency_id):
        agency = FleetAgency.objects.filter(id=agency_id).first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        driver_profile_id = request.data.get('driver_profile_id')
        action = (request.data.get('action') or 'assign').lower()
        profile = DriverProfile.objects.filter(id=driver_profile_id).select_related('user').first()
        if not profile:
            return Response({'error': 'الكابتن غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        if action == 'remove':
            if profile.agency_id == agency.id:
                profile.agency = None
                profile.save(update_fields=['agency'])
            return Response({'message': 'تم فصل الكابتن عن المكتب.'})
        if profile.own_fleet_restaurant_id:
            return Response({'error': 'هذا الكابتن مرتبط بأسطول متجر خاص.'}, status=status.HTTP_400_BAD_REQUEST)
        profile.agency = agency
        profile.save(update_fields=['agency'])
        log_supervisor_action(request, 'AGENCY_ASSIGN_DRIVER', 'fleet_agency', str(agency.id), agency.name, {'driver': profile.user.username})
        return Response({'message': 'تم ربط الكابتن بالمكتب بنجاح.', 'driver': _serialize_driver_brief(profile)})


class SupervisorAgencySettleView(APIView):
    """Atomic bulk settlement for all unsettled completed trips of a FleetAgency."""
    permission_classes = [IsOpsManagerOrAdmin]

    def post(self, request, agency_id):
        agency = FleetAgency.objects.filter(id=agency_id).first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            adjustments = Decimal(str(request.data.get('adjustments', '0.00')))
        except Exception:
            return Response({'error': 'قيمة التسويات غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
        period_label = (request.data.get('period_label') or timezone.now().strftime('%Y-%m-%d')).strip()[:120]
        notes = (request.data.get('notes') or '').strip()[:500]

        with transaction.atomic():
            trips = list(
                DeliveryTrip.objects.select_for_update(of=('self',))
                .filter(agency=agency, status=DeliveryTrip.Status.COMPLETED, is_agency_settled=False)
                .select_related('order')
            )
            if not trips:
                return Response({'error': 'لا توجد رحلات غير مسوّاة لهذا المكتب.'}, status=status.HTTP_400_BAD_REQUEST)

            payout_due = sum((Decimal(str(t.driver_earnings or '0.00')) for t in trips), Decimal('0.00')).quantize(Decimal('0.01'))
            cod_collected = sum(
                (Decimal(str(t.order.total_amount or '0.00')) for t in trips if t.order.payment_method == Order.PaymentMethod.COD),
                Decimal('0.00'),
            ).quantize(Decimal('0.01'))
            net_amount = (cod_collected - payout_due + adjustments).quantize(Decimal('0.01'))

            settlement = AgencySettlement.objects.create(
                agency=agency,
                period_label=period_label,
                trips_count=len(trips),
                cod_collected=cod_collected,
                payout_due=payout_due,
                adjustments=adjustments,
                net_amount=net_amount,
                status=AgencySettlement.Status.PAID,
                notes=notes,
                settled_by=request.user,
                settled_at=timezone.now(),
            )
            DeliveryTrip.objects.filter(id__in=[t.id for t in trips]).update(
                is_agency_settled=True,
                agency_settlement=settlement,
            )
            log_supervisor_action(
                request,
                'AGENCY_SETTLEMENT',
                'fleet_agency',
                str(agency.id),
                agency.name,
                {'trips': len(trips), 'cod': float(cod_collected), 'payout': float(payout_due), 'net': float(net_amount)},
            )
        return Response({
            'message': f'تمت تسوية {len(trips)} رحلة للمكتب بنجاح.',
            'settlement': {
                'id': str(settlement.id),
                'trips_count': settlement.trips_count,
                'cod_collected': float(settlement.cod_collected),
                'payout_due': float(settlement.payout_due),
                'adjustments': float(settlement.adjustments),
                'net_amount': float(settlement.net_amount),
                'period_label': settlement.period_label,
            },
        }, status=status.HTTP_201_CREATED)


# ── Merchant (Tager) Hybrid Overflow & Store Captains ──

class MerchantRequestPlatformDriverView(APIView):
    """Hybrid Overflow: STORE_OWN_FLEET merchant requests a Nawlny platform/agency driver for a busy order."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, id):
        with transaction.atomic():
            order = (
                Order.objects.select_for_update(of=('self',))
                .select_related('restaurant', 'delivery_address')
                .filter(id=id, restaurant__owner=request.user)
                .first()
            )
            if not order:
                return Response({'error': 'الطلب غير موجود أو لا يخص متجرك.'}, status=status.HTTP_404_NOT_FOUND)
            if order.restaurant.delivery_mode != Restaurant.DeliveryMode.STORE_OWN_FLEET:
                return Response({'error': 'هذا الطلب يدار بالفعل عبر أسطول ناولني.'}, status=status.HTTP_400_BAD_REQUEST)
            if order.status in (Order.Status.DELIVERED, Order.Status.CANCELLED):
                return Response({'error': 'لا يمكن طلب كابتن لطلب مكتمل أو ملغى.'}, status=status.HTTP_400_BAD_REQUEST)
            if order.is_platform_overflow:
                return Response({'error': 'تم تحويل هذا الطلب لأسطول ناولني بالفعل.'}, status=status.HTTP_400_BAD_REQUEST)

            # Compute independent driver payout using zone formula (fallback 20 EGP)
            payout = Decimal('20.00')
            try:
                if order.delivery_address_id and order.delivery_address:
                    orig_mode = order.restaurant.delivery_mode
                    order.restaurant.delivery_mode = Restaurant.DeliveryMode.PLATFORM_MANAGED
                    pricing = calculate_order_pricing(
                        order.restaurant,
                        order.delivery_address.latitude,
                        order.delivery_address.longitude,
                        subtotal=order.subtotal,
                    )
                    order.restaurant.delivery_mode = orig_mode
                    payout = Decimal(str(pricing.get('driver_payout') or '20.00'))
            except Exception:
                payout = Decimal('20.00')

            order.is_platform_overflow = True
            order.driver_payout_amount = payout
            order.save(update_fields=['is_platform_overflow', 'driver_payout_amount', 'updated_at'])

        # Dispatch asynchronously via existing Inngest auto-dispatcher (immediate, prep_minutes=0)
        try:
            import inngest
            from core.inngest_client import inngest_client
            inngest_client.send_sync(
                inngest.Event(
                    id=f"order-overflow-{order.id}",
                    name="order/prep.scheduled",
                    data={"order_id": str(order.id), "prep_minutes": 0},
                )
            )
        except Exception:
            try:
                from apps.deliveries.services import publish_centrifugo_event
                publish_centrifugo_event(
                    "supervisor:operations",
                    "DISPATCH_FAILED_ALERT",
                    {
                        'type': 'OVERFLOW_DISPATCH_FAILED',
                        'order_id': str(order.id),
                        'order_number': order.order_number,
                        'restaurant_name': order.restaurant.name if order.restaurant else '',
                        'message': f"طلب أسطول خاص محول لمنصة ناولني #{order.order_number} يحتاج تعيين كابتن.",
                    },
                )
            except Exception:
                pass
        return Response({
            'message': 'تم تحويل الطلب لأسطول ناولني — جارٍ البحث عن كابتن الآن.',
            'is_platform_overflow': True,
        })


class MerchantStoreCaptainsView(APIView):
    """Manage Store Captains (live tracking + OTP riders tied to a STORE_OWN_FLEET store)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك.'}, status=status.HTTP_404_NOT_FOUND)
        captains = DriverProfile.objects.filter(own_fleet_restaurant=restaurant).select_related('user')
        return Response({
            'delivery_mode': restaurant.delivery_mode,
            'captains': [_serialize_driver_brief(c) for c in captains],
        })

    def post(self, request):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك.'}, status=status.HTTP_404_NOT_FOUND)
        phone = (request.data.get('phone_number') or '').strip()
        name = (request.data.get('name') or '').strip()
        if not phone:
            return Response({'error': 'يرجى إدخال رقم هاتف الكابتن.'}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.filter(phone_number=phone).first()
        if not user:
            password = (request.data.get('password') or '').strip() or User.objects.make_random_password()
            username = f"sc_{phone[-8:]}"
            if User.objects.filter(username=username).exists():
                username = f"sc_{restaurant.id.hex[:4]}_{phone[-6:]}"
            user = User.objects.create_user(
                username=username,
                phone_number=phone,
                first_name=name or 'كابتن المتجر',
                password=password,
                role=User.Roles.DRIVER,
            )
        profile, _ = DriverProfile.objects.get_or_create(
            user=user,
            defaults={
                'approval_status': DriverProfile.ApprovalStatus.APPROVED,
                'own_fleet_restaurant': restaurant,
            },
        )
        if profile.agency_id:
            return Response({'error': 'هذا الرقم مرتبط بمكتب توصيل خارجي.'}, status=status.HTTP_400_BAD_REQUEST)
        if profile.own_fleet_restaurant_id and str(profile.own_fleet_restaurant_id) != str(restaurant.id):
            return Response({'error': 'هذا الرقم مرتبط بمتجر آخر.'}, status=status.HTTP_400_BAD_REQUEST)
        profile.own_fleet_restaurant = restaurant
        profile.approval_status = DriverProfile.ApprovalStatus.APPROVED
        profile.save(update_fields=['own_fleet_restaurant', 'approval_status'])
        return Response({
            'message': 'تم ربط كابتن المتجر بنجاح — يمكنه تسجيل الدخول بتطبيق الكابتن لتتبع الحي وOTP.',
            'captain': _serialize_driver_brief(profile),
        }, status=status.HTTP_201_CREATED)

from decimal import Decimal
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from django.utils.crypto import get_random_string
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.serializers import UserSerializer, normalize_digits
from apps.deliveries.models import AgencySettlement, DeliveryTrip, DriverProfile, FleetAgency
from apps.deliveries.views_ops import IsOpsManagerOrAdmin, log_supervisor_action
from apps.notifications.services import publish_centrifugo_event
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

    mgr = agency.manager_user
    assigned = list(
        agency.assigned_restaurants.all().values('id', 'name')
    )
    assigned_formatted = [{'id': str(r['id']), 'name': r['name']} for r in assigned]

    return {
        'id': str(agency.id),
        'name': agency.name,
        'contact_person': agency.contact_person,
        'phone': agency.phone,
        'city_area': agency.city_area or '',
        'notes': agency.notes or '',
        'approval_status': agency.approval_status,
        'rejection_reason': agency.rejection_reason or '',
        'approved_at': agency.approved_at.isoformat() if agency.approved_at else None,
        'manager_user_id': str(mgr.id) if mgr else None,
        'manager_username': mgr.username if mgr else '',
        'manager_name': (mgr.get_full_name() or mgr.username) if mgr else '',
        'manager_phone': (mgr.phone_number or '') if mgr else '',
        'assigned_restaurants': assigned_formatted,
        'assigned_restaurant_ids': [r['id'] for r in assigned_formatted],
        'is_store_scoped': len(assigned_formatted) > 0,
        'payout_model': agency.payout_model,
        'payout_model_label': agency.get_payout_model_display(),
        'fixed_payout_per_order': float(agency.fixed_payout_per_order),
        'tiered_rates': agency.tiered_rates or [],
        'cod_ceiling': float(agency.cod_ceiling),
        'hide_payout_from_driver': bool(agency.hide_payout_from_driver),
        'is_active': bool(agency.is_active),
        'drivers_count': agency.drivers.count(),
        'online_drivers_count': agency.drivers.filter(is_online=True, user__is_active=True).count(),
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
        'username': u.username,
        'name': f"{u.first_name or ''} {u.last_name or ''}".strip() or u.username,
        'phone_number': getattr(u, 'phone_number', '') or '',
        'vehicle_type': p.vehicle_type,
        'vehicle_type_display': p.get_vehicle_type_display(),
        'license_plate': p.license_plate or '',
        'is_active': bool(u.is_active),
        'approval_status': p.approval_status,
        'is_suspended': bool(p.is_suspended),
        'suspension_type': p.suspension_type,
        'is_online': bool(p.is_online),
        'is_busy': bool(p.is_busy),
        'total_delivered_orders': p.total_delivered_orders,
        'rating': float(p.rating or 5.0),
        'cash_in_hand': float(p.cash_in_hand or 0.0),
        'agency_id': str(p.agency_id) if p.agency_id else None,
        'own_fleet_restaurant_id': str(p.own_fleet_restaurant_id) if p.own_fleet_restaurant_id else None,
    }


def _sync_agency_manager_account(agency: FleetAgency, data: dict) -> tuple[User | None, str | None]:
    """Optional inline creation or linking of an AGENCY_MANAGER account when Admin/Ops manages an agency."""
    mgr_username = normalize_digits(str(data.get('manager_username') or '')).strip()
    mgr_password = str(data.get('manager_password') or '').strip()
    mgr_phone = normalize_digits(str(data.get('manager_phone') or '')).strip()
    mgr_name = str(data.get('manager_name') or agency.contact_person or agency.name).strip()

    if not mgr_username and not mgr_phone:
        return agency.manager_user, None

    if agency.manager_user_id and mgr_password and (not mgr_username or mgr_username == agency.manager_user.username):
        if len(mgr_password) < 6:
            return None, 'كلمة مرور مدير المكتب يجب أن لا تقل عن 6 أحرف.'
        u = agency.manager_user
        u.set_password(mgr_password)
        if mgr_name:
            u.first_name = mgr_name[:150]
        u.is_active = agency.is_active and agency.approval_status == FleetAgency.ApprovalStatus.APPROVED
        u.save()
        return u, None

    existing = None
    if mgr_username:
        existing = User.objects.filter(username__iexact=mgr_username).first()
    if not existing and mgr_phone:
        existing = User.objects.filter(phone_number=mgr_phone).first()

    if existing:
        if existing.role not in (User.Roles.AGENCY_MANAGER, User.Roles.CUSTOMER):
            return None, f'اسم المستخدم أو الرقم ({existing.username}) مستخدم بالفعل لدور آخر ({existing.get_role_display()}).'
        existing.role = User.Roles.AGENCY_MANAGER
        if mgr_password:
            if len(mgr_password) < 6:
                return None, 'كلمة مرور مدير المكتب يجب أن لا تقل عن 6 أحرف.'
            existing.set_password(mgr_password)
        existing.is_active = agency.is_active and agency.approval_status == FleetAgency.ApprovalStatus.APPROVED
        existing.save()
        agency.manager_user = existing
        agency.save(update_fields=['manager_user'])
        return existing, None

    if not mgr_username or not mgr_password:
        return None, 'لإنشاء حساب مدير مكتب جديد يرجى إدخال اسم المستخدم وكلمة المرور (6 أحرف على الأقل).'
    if len(mgr_password) < 6:
        return None, 'كلمة مرور مدير المكتب يجب أن لا تقل عن 6 أحرف.'

    new_user = User.objects.create_user(
        username=mgr_username,
        password=mgr_password,
        first_name=mgr_name[:150],
        phone_number=mgr_phone or None,
        role=User.Roles.AGENCY_MANAGER,
        is_active=agency.is_active and agency.approval_status == FleetAgency.ApprovalStatus.APPROVED,
    )
    agency.manager_user = new_user
    agency.save(update_fields=['manager_user'])
    return new_user, None


# ── Ops Manager / Admin Exclusive Agency Contracting & Bulk Settlements ──

class SupervisorFleetAgenciesView(APIView):
    """Restricted strictly to Admin & Ops Manager — regular Supervisors are isolated from external 3PL contracting."""
    permission_classes = [IsOpsManagerOrAdmin]

    def get(self, request):
        agencies = (
            FleetAgency.objects.all()
            .select_related('manager_user')
            .prefetch_related('drivers', 'assigned_restaurants')
            .order_by('approval_status', '-created_at')
        )
        restaurants = list(
            Restaurant.objects.filter(approval_status=Restaurant.ApprovalStatus.APPROVED)
            .order_by('name')
            .values('id', 'name')
        )
        return Response({
            'agencies': [_serialize_agency(a) for a in agencies],
            'restaurants': [{'id': str(r['id']), 'name': r['name']} for r in restaurants],
        })

    def post(self, request):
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

        with transaction.atomic():
            agency = FleetAgency.objects.create(
                name=name,
                contact_person=(request.data.get('contact_person') or '').strip(),
                phone=(request.data.get('phone') or '').strip(),
                city_area=(request.data.get('city_area') or '').strip(),
                notes=(request.data.get('notes') or '').strip(),
                payout_model=payout_model,
                fixed_payout_per_order=max(Decimal('0.00'), fixed_payout),
                tiered_rates=tiered,
                cod_ceiling=max(Decimal('0.00'), cod_ceiling),
                hide_payout_from_driver=bool(request.data.get('hide_payout_from_driver', True)),
                is_active=bool(request.data.get('is_active', True)),
                approval_status=FleetAgency.ApprovalStatus.APPROVED,
                approved_at=timezone.now(),
            )
            assigned_ids = request.data.get('assigned_restaurant_ids')
            if isinstance(assigned_ids, list):
                agency.assigned_restaurants.set(Restaurant.objects.filter(id__in=assigned_ids))

            _, mgr_err = _sync_agency_manager_account(agency, request.data)
            if mgr_err:
                transaction.set_rollback(True)
                return Response({'error': mgr_err}, status=status.HTTP_400_BAD_REQUEST)

        log_supervisor_action(request, 'AGENCY_CREATE', 'fleet_agency', str(agency.id), agency.name, {'payout_model': payout_model})
        return Response({'message': 'تم إنشاء مكتب التوصيل بنجاح.', 'agency': _serialize_agency(agency)}, status=status.HTTP_201_CREATED)


class SupervisorFleetAgencyDetailView(APIView):
    permission_classes = [IsOpsManagerOrAdmin]

    def get(self, request, agency_id):
        agency = (
            FleetAgency.objects.filter(id=agency_id)
            .select_related('manager_user')
            .prefetch_related('assigned_restaurants')
            .first()
        )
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
        restaurants = list(
            Restaurant.objects.filter(approval_status=Restaurant.ApprovalStatus.APPROVED)
            .order_by('name')
            .values('id', 'name')
        )
        return Response({
            'agency': _serialize_agency(agency),
            'drivers': [_serialize_driver_brief(d) for d in drivers],
            'available_drivers': [_serialize_driver_brief(d) for d in available_drivers],
            'settlements': settlements,
            'restaurants': [{'id': str(r['id']), 'name': r['name']} for r in restaurants],
        })

    def patch(self, request, agency_id):
        agency = FleetAgency.objects.filter(id=agency_id).select_related('manager_user').first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            for f in ('name', 'contact_person', 'phone', 'city_area', 'notes'):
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

            if 'assigned_restaurant_ids' in request.data and isinstance(request.data['assigned_restaurant_ids'], list):
                agency.assigned_restaurants.set(Restaurant.objects.filter(id__in=request.data['assigned_restaurant_ids']))

            if agency.manager_user_id and 'is_active' in request.data:
                mgr = agency.manager_user
                mgr.is_active = bool(agency.is_active and agency.approval_status == FleetAgency.ApprovalStatus.APPROVED)
                mgr.save(update_fields=['is_active'])

            _, mgr_err = _sync_agency_manager_account(agency, request.data)
            if mgr_err:
                transaction.set_rollback(True)
                return Response({'error': mgr_err}, status=status.HTTP_400_BAD_REQUEST)

        log_supervisor_action(request, 'AGENCY_UPDATE', 'fleet_agency', str(agency.id), agency.name, {'payout_model': agency.payout_model})
        return Response({'message': 'تم تحديث إعدادات المكتب.', 'agency': _serialize_agency(agency)})


class SupervisorAgencyActionView(APIView):
    """Approve or reject a pending self-registered FleetAgency application."""
    permission_classes = [IsOpsManagerOrAdmin]

    def post(self, request, agency_id):
        agency = FleetAgency.objects.filter(id=agency_id).select_related('manager_user').first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        action = str(request.data.get('action') or '').strip().lower()
        reason = str(request.data.get('reason') or '').strip()[:255]

        if action == 'approve':
            agency.approval_status = FleetAgency.ApprovalStatus.APPROVED
            agency.rejection_reason = ''
            agency.is_active = True
            if agency.approved_at is None:
                agency.approved_at = timezone.now()
            agency.save(update_fields=['approval_status', 'rejection_reason', 'is_active', 'approved_at'])
            if agency.manager_user_id:
                mgr = agency.manager_user
                mgr.is_active = True
                mgr.role = User.Roles.AGENCY_MANAGER
                mgr.save(update_fields=['is_active', 'role'])
                publish_centrifugo_event(f'orders:merchant_{mgr.id}', 'AGENCY_APPROVED', {
                    'agency_id': str(agency.id),
                    'agency_name': agency.name,
                    'message': f'تم اعتماد وتفعيل مكتب التوصيل ({agency.name}) بنجاح!',
                })
            log_supervisor_action(request, 'AGENCY_APPROVED', 'fleet_agency', str(agency.id), agency.name)
            return Response({'message': f'تم اعتماد وتفعيل مكتب التوصيل ({agency.name}) بنجاح.', 'agency': _serialize_agency(agency)})

        if action == 'reject':
            agency.approval_status = FleetAgency.ApprovalStatus.REJECTED
            agency.rejection_reason = reason
            agency.is_active = False
            agency.save(update_fields=['approval_status', 'rejection_reason', 'is_active'])
            if agency.manager_user_id:
                mgr = agency.manager_user
                mgr.is_active = False
                mgr.save(update_fields=['is_active'])
                publish_centrifugo_event(f'orders:merchant_{mgr.id}', 'AGENCY_REJECTED', {
                    'agency_id': str(agency.id),
                    'agency_name': agency.name,
                    'rejection_reason': reason,
                    'message': f'تم رفض طلب مكتب التوصيل: {reason}' if reason else 'تعذر اعتماد طلب مكتب التوصيل حالياً.',
                })
            log_supervisor_action(request, 'AGENCY_REJECTED', 'fleet_agency', str(agency.id), agency.name, {'reason': reason})
            return Response({'message': f'تم رفض طلب مكتب التوصيل ({agency.name}).', 'agency': _serialize_agency(agency)})

        return Response({'error': 'إجراء غير صالح (approve / reject).'}, status=status.HTTP_400_BAD_REQUEST)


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


# ── Self-Service Agency Onboarding (from Tager Partner Portal) ──

class AgencyRegisterView(APIView):
    """Self-service registration for a 3PL Fleet Agency from Tager registration page (enters PENDING approval)."""
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        from apps.accounts.pending_tokens import make_agency_pending_token

        agency_name = str(request.data.get('agency_name') or request.data.get('name') or '').strip()
        contact_person = str(request.data.get('contact_person') or request.data.get('first_name') or '').strip()
        city_area = str(request.data.get('city_area') or '').strip()
        notes = str(request.data.get('notes') or '').strip()[:500]
        username = normalize_digits(str(request.data.get('username') or '')).strip()
        phone = normalize_digits(str(request.data.get('phone_number') or request.data.get('phone') or '')).strip()
        password = str(request.data.get('password') or '').strip()

        if not agency_name:
            return Response({'error': 'يرجى إدخال اسم مكتب التوصيل.'}, status=status.HTTP_400_BAD_REQUEST)
        if not username or len(username) < 3:
            return Response({'error': 'يرجى إدخال اسم مستخدم صالح (3 أحرف على الأقل).'}, status=status.HTTP_400_BAD_REQUEST)
        if not phone:
            return Response({'error': 'يرجى إدخال رقم الهاتف للتواصل.'}, status=status.HTTP_400_BAD_REQUEST)
        if not password or len(password) < 6:
            return Response({'error': 'كلمة المرور يجب أن لا تقل عن 6 أحرف.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(username__iexact=username).exists():
            return Response({'error': 'اسم المستخدم مستخدم بالفعل، يرجى اختيار اسم آخر.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(phone_number=phone).exists():
            return Response({'error': 'رقم الهاتف مسجّل بالفعل في حساب آخر.'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            user = User.objects.create_user(
                username=username,
                password=password,
                first_name=contact_person or agency_name,
                phone_number=phone,
                role=User.Roles.AGENCY_MANAGER,
                is_active=False,
            )
            agency = FleetAgency.objects.create(
                name=agency_name,
                contact_person=contact_person or agency_name,
                phone=phone,
                city_area=city_area,
                notes=notes,
                manager_user=user,
                approval_status=FleetAgency.ApprovalStatus.PENDING,
                is_active=False,
            )

        publish_centrifugo_event('supervisor:operations', 'NEW_AGENCY_APPLICATION', {
            'agency_id': str(agency.id),
            'agency_name': agency.name,
            'phone': agency.phone,
            'message': f'طلب انضمام مكتب توصيل خارجي جديد: {agency.name}',
        })

        return Response({
            'message': 'تم استلام طلب انضمام مكتب التوصيل بنجاح، وسيتم مراجعته واعتماده من إدارة العمليات قريباً.',
            'user': UserSerializer(user, context={'request': request}).data,
            'user_id': str(user.id),
            'agency_id': str(agency.id),
            'agency_name': agency.name,
            'approval_status': agency.approval_status,
            'pending_token': make_agency_pending_token(user.id),
            'is_pending_approval': True,
        }, status=status.HTTP_201_CREATED)


class AgencyCheckStatusView(APIView):
    """Status polling + automatic JWT unlock for a pending AGENCY_MANAGER via signed X-Pending-Token."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from rest_framework_simplejwt.tokens import RefreshToken
        from apps.accounts.pending_tokens import extract_pending_token_from_request, verify_agency_pending_token

        pending_token = extract_pending_token_from_request(request)
        token_user = verify_agency_pending_token(pending_token) if pending_token else None
        if not token_user:
            return Response({'error': 'رمز التحقق غير صالح أو منتهي.'}, status=status.HTTP_401_UNAUTHORIZED)

        agency = FleetAgency.objects.filter(manager_user=token_user).order_by('-created_at').first()
        if not agency:
            return Response({'error': 'لم يتم العثور على مكتب التوصيل.'}, status=status.HTTP_404_NOT_FOUND)

        is_approved_active = (
            token_user.is_active
            and agency.is_active
            and agency.approval_status == FleetAgency.ApprovalStatus.APPROVED
        )
        payload = {
            'user_id': str(token_user.id),
            'agency_id': str(agency.id),
            'agency_name': agency.name,
            'is_active': is_approved_active,
            'approval_status': agency.approval_status,
            'rejection_reason': agency.rejection_reason or '',
            'status': 'ACTIVE' if is_approved_active else agency.approval_status,
        }
        if is_approved_active:
            refresh = RefreshToken.for_user(token_user)
            payload['access'] = str(refresh.access_token)
            payload['refresh'] = str(refresh)
            payload['user'] = UserSerializer(token_user, context={'request': request}).data
        return Response(payload)


# ── Isolated Agency Manager Portal API (/api/v1/agency/...) ──

def _get_manager_agency(user):
    if not user or not user.is_authenticated or not user.is_active:
        return None
    return (
        FleetAgency.objects.filter(
            manager_user=user,
            is_active=True,
            approval_status=FleetAgency.ApprovalStatus.APPROVED,
        )
        .select_related('manager_user')
        .prefetch_related('assigned_restaurants')
        .first()
    )


class AgencyPortalDashboardView(APIView):
    """Strictly isolated read-only contract + live captains + trips + settlements for the logged-in AGENCY_MANAGER."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)

        captains = DriverProfile.objects.filter(agency=agency).select_related('user').order_by('-is_online', '-created_at')
        recent_trips = (
            DeliveryTrip.objects.filter(agency=agency)
            .select_related('order', 'order__restaurant', 'driver')
            .order_by('-offered_at')[:50]
        )
        trips_data = [
            {
                'id': str(t.id),
                'order_number': t.order.order_number if t.order else '',
                'restaurant_name': t.order.restaurant.name if (t.order and t.order.restaurant) else '',
                'driver_name': (t.driver.get_full_name() or t.driver.username) if t.driver else '',
                'status': t.status,
                'status_display': t.get_status_display(),
                'payment_method': t.order.payment_method if t.order else '',
                'order_total': float(t.order.total_amount or 0) if t.order else 0.0,
                'agency_payout': float(t.driver_earnings or 0),
                'distance_km': float(t.distance_km or 0),
                'is_settled': bool(t.is_agency_settled),
                'offered_at': t.offered_at.isoformat() if t.offered_at else None,
                'completed_at': t.completed_at.isoformat() if t.completed_at else None,
            }
            for t in recent_trips
        ]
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
            'captains': [_serialize_driver_brief(c) for c in captains],
            'recent_trips': trips_data,
            'settlements': settlements,
        })


class AgencyPortalCaptainsView(APIView):
    """Agency Manager adds or links a captain to THEIR agency — activated immediately under agency responsibility."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)

        phone = normalize_digits(str(request.data.get('phone_number') or '')).strip()
        name = str(request.data.get('name') or '').strip()
        password = str(request.data.get('password') or '').strip()
        vehicle_type = str(request.data.get('vehicle_type') or 'MOTORCYCLE').strip().upper()
        if vehicle_type not in ('MOTORCYCLE', 'CAR', 'BICYCLE'):
            vehicle_type = 'MOTORCYCLE'
        license_plate = normalize_digits(str(request.data.get('license_plate') or '')).strip()

        if not phone:
            return Response({'error': 'يرجى إدخال رقم هاتف الكابتن.'}, status=status.HTTP_400_BAD_REQUEST)

        created_password = None
        user = User.objects.filter(phone_number=phone).first()
        if not user:
            if password and len(password) < 6:
                return Response({'error': 'كلمة المرور يجب أن لا تقل عن 6 أحرف.'}, status=status.HTTP_400_BAD_REQUEST)
            created_password = password or get_random_string(10)
            base_u = f"ag_{phone[-8:]}"
            username = base_u if not User.objects.filter(username=base_u).exists() else f"ag_{agency.id.hex[:4]}_{phone[-6:]}"
            user = User.objects.create_user(
                username=username,
                phone_number=phone,
                first_name=name or 'كابتن المكتب',
                password=created_password,
                role=User.Roles.DRIVER,
                is_active=True,
            )
        else:
            if user.role != User.Roles.DRIVER:
                return Response({'error': 'هذا الرقم مسجّل بدور غير كابتن ولا يمكن ربطه.'}, status=status.HTTP_400_BAD_REQUEST)

        profile, _ = DriverProfile.objects.get_or_create(
            user=user,
            defaults={
                'vehicle_type': vehicle_type,
                'license_plate': license_plate,
                'approval_status': DriverProfile.ApprovalStatus.APPROVED,
                'approved_at': timezone.now(),
                'agency': agency,
            },
        )
        if profile.own_fleet_restaurant_id:
            return Response({'error': 'هذا الكابتن مرتبط بأسطول متجر خاص.'}, status=status.HTTP_400_BAD_REQUEST)
        if profile.agency_id and str(profile.agency_id) != str(agency.id):
            return Response({'error': 'هذا الكابتن مرتبط بمكتب توصيل آخر بالفعل.'}, status=status.HTTP_400_BAD_REQUEST)
        if profile.suspension_type == DriverProfile.SuspensionType.PERMANENT:
            return Response({'error': 'هذا الكابتن محظور نهائياً من إدارة المنصة ولا يمكن تفعيله.'}, status=status.HTTP_403_FORBIDDEN)

        profile.agency = agency
        profile.vehicle_type = vehicle_type
        if license_plate or vehicle_type == 'BICYCLE':
            profile.license_plate = '' if vehicle_type == 'BICYCLE' else license_plate
        profile.approval_status = DriverProfile.ApprovalStatus.APPROVED
        if profile.approved_at is None:
            profile.approved_at = timezone.now()
        profile.save()

        if not user.is_active and not profile.is_suspended:
            user.is_active = True
            user.save(update_fields=['is_active'])

        return Response({
            'message': 'تم إضافة وتفعيل الكابتن في مكتبك فوراً — يمكنه تسجيل الدخول في تطبيق الكابتن الآن.',
            'captain': _serialize_driver_brief(profile),
            'credentials': {
                'username': user.username,
                'phone_number': user.phone_number,
                **({'password': created_password} if created_password else {}),
            },
        }, status=status.HTTP_201_CREATED)


class AgencyPortalCaptainDetailView(APIView):
    """Agency Manager updates, toggles active, resets password, or removes a captain belonging strictly to THEIR agency."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, profile_id):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)
        profile = DriverProfile.objects.filter(id=profile_id, agency=agency).select_related('user').first()
        if not profile:
            return Response({'error': 'الكابتن غير موجود في مكتبك.'}, status=status.HTTP_404_NOT_FOUND)

        user = profile.user
        if 'name' in request.data and str(request.data.get('name') or '').strip():
            user.first_name = str(request.data['name']).strip()[:150]
            user.save(update_fields=['first_name'])
        if 'vehicle_type' in request.data:
            vt = str(request.data['vehicle_type']).upper()
            if vt in ('MOTORCYCLE', 'CAR', 'BICYCLE'):
                profile.vehicle_type = vt
        if 'license_plate' in request.data:
            profile.license_plate = normalize_digits(str(request.data['license_plate'] or '')).strip()
        if 'password' in request.data and str(request.data.get('password') or '').strip():
            pwd = str(request.data['password']).strip()
            if len(pwd) < 6:
                return Response({'error': 'كلمة المرور يجب أن لا تقل عن 6 أحرف.'}, status=status.HTTP_400_BAD_REQUEST)
            user.set_password(pwd)
            user.save(update_fields=['password'])
        if 'is_active' in request.data:
            desired = bool(request.data['is_active'])
            if desired and (profile.is_suspended or profile.suspension_type == DriverProfile.SuspensionType.PERMANENT):
                return Response({'error': 'لا يمكن تفعيل كابتن موقوف من إدارة المنصة.'}, status=status.HTTP_403_FORBIDDEN)
            user.is_active = desired
            user.save(update_fields=['is_active'])
            if not desired:
                profile.is_online = False
        profile.save()
        return Response({'message': 'تم تحديث بيانات الكابتن.', 'captain': _serialize_driver_brief(profile)})

    def delete(self, request, profile_id):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)
        profile = DriverProfile.objects.filter(id=profile_id, agency=agency).select_related('user').first()
        if not profile:
            return Response({'error': 'الكابتن غير موجود في مكتبك.'}, status=status.HTTP_404_NOT_FOUND)
        profile.agency = None
        profile.is_online = False
        profile.save(update_fields=['agency', 'is_online'])
        return Response({'message': 'تم فصل الكابتن عن مكتبك بنجاح.'})


# ── Merchant (Tager) Hybrid Overflow & Store Own-Fleet Management ──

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
    """Manage Store Captains (live tracking + OTP riders tied strictly to a STORE_OWN_FLEET store)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك.'}, status=status.HTTP_404_NOT_FOUND)
        captains = DriverProfile.objects.filter(own_fleet_restaurant=restaurant).select_related('user').order_by('-is_online', '-created_at')
        active_orders = list(
            Order.objects.filter(
                restaurant=restaurant,
                is_platform_overflow=False,
                status__in=(Order.Status.CONFIRMED, Order.Status.PREPARING, Order.Status.READY_FOR_PICKUP, Order.Status.ON_THE_WAY),
            )
            .select_related('delivery_trip__driver')
            .order_by('-created_at')[:30]
        )
        orders_brief = [
            {
                'id': str(o.id),
                'order_number': o.order_number,
                'status': o.status,
                'total_amount': float(o.total_amount or 0),
                'assigned_driver_id': str(o.delivery_trip.driver_id) if (hasattr(o, 'delivery_trip') and o.delivery_trip and o.delivery_trip.driver_id) else None,
                'assigned_driver_name': (
                    (o.delivery_trip.driver.get_full_name() or o.delivery_trip.driver.username)
                    if (hasattr(o, 'delivery_trip') and o.delivery_trip and o.delivery_trip.driver)
                    else ''
                ),
            }
            for o in active_orders
        ]
        return Response({
            'delivery_mode': restaurant.delivery_mode,
            'captains': [_serialize_driver_brief(c) for c in captains],
            'active_orders': orders_brief,
        })

    def post(self, request):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك.'}, status=status.HTTP_404_NOT_FOUND)
        phone = normalize_digits(str(request.data.get('phone_number') or '')).strip()
        name = str(request.data.get('name') or '').strip()
        password = str(request.data.get('password') or '').strip()
        vehicle_type = str(request.data.get('vehicle_type') or 'MOTORCYCLE').strip().upper()
        if vehicle_type not in ('MOTORCYCLE', 'CAR', 'BICYCLE'):
            vehicle_type = 'MOTORCYCLE'
        license_plate = normalize_digits(str(request.data.get('license_plate') or '')).strip()

        if not phone:
            return Response({'error': 'يرجى إدخال رقم هاتف الكابتن.'}, status=status.HTTP_400_BAD_REQUEST)

        created_password = None
        user = User.objects.filter(phone_number=phone).first()
        if not user:
            if password and len(password) < 6:
                return Response({'error': 'كلمة المرور يجب أن لا تقل عن 6 أحرف.'}, status=status.HTTP_400_BAD_REQUEST)
            created_password = password or get_random_string(10)
            username = f"sc_{phone[-8:]}"
            if User.objects.filter(username=username).exists():
                username = f"sc_{restaurant.id.hex[:4]}_{phone[-6:]}"
            user = User.objects.create_user(
                username=username,
                phone_number=phone,
                first_name=name or 'كابتن المتجر',
                password=created_password,
                role=User.Roles.DRIVER,
                is_active=True,
            )
        profile, _ = DriverProfile.objects.get_or_create(
            user=user,
            defaults={
                'vehicle_type': vehicle_type,
                'license_plate': license_plate,
                'approval_status': DriverProfile.ApprovalStatus.APPROVED,
                'approved_at': timezone.now(),
                'own_fleet_restaurant': restaurant,
            },
        )
        if profile.agency_id:
            return Response({'error': 'هذا الرقم مرتبط بمكتب توصيل خارجي.'}, status=status.HTTP_400_BAD_REQUEST)
        if profile.own_fleet_restaurant_id and str(profile.own_fleet_restaurant_id) != str(restaurant.id):
            return Response({'error': 'هذا الرقم مرتبط بمتجر آخر.'}, status=status.HTTP_400_BAD_REQUEST)
        profile.own_fleet_restaurant = restaurant
        profile.vehicle_type = vehicle_type
        if license_plate or vehicle_type == 'BICYCLE':
            profile.license_plate = '' if vehicle_type == 'BICYCLE' else license_plate
        profile.approval_status = DriverProfile.ApprovalStatus.APPROVED
        if profile.approved_at is None:
            profile.approved_at = timezone.now()
        profile.save()
        if not user.is_active and not profile.is_suspended:
            user.is_active = True
            user.save(update_fields=['is_active'])
        return Response({
            'message': 'تم ربط وتفعيل كابتن المتجر بنجاح — يمكنه الدخول لتطبيق الكابتن الآن.',
            'captain': _serialize_driver_brief(profile),
            'credentials': {
                'username': user.username,
                'phone_number': user.phone_number,
                **({'password': created_password} if created_password else {}),
            },
        }, status=status.HTTP_201_CREATED)


class MerchantStoreCaptainDetailView(APIView):
    """Merchant edits, toggles active, resets password, or detaches one of their own store captains."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, profile_id):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك.'}, status=status.HTTP_404_NOT_FOUND)
        profile = DriverProfile.objects.filter(id=profile_id, own_fleet_restaurant=restaurant).select_related('user').first()
        if not profile:
            return Response({'error': 'الكابتن غير موجود في أسطول متجرك.'}, status=status.HTTP_404_NOT_FOUND)

        user = profile.user
        if 'name' in request.data and str(request.data.get('name') or '').strip():
            user.first_name = str(request.data['name']).strip()[:150]
            user.save(update_fields=['first_name'])
        if 'vehicle_type' in request.data:
            vt = str(request.data['vehicle_type']).upper()
            if vt in ('MOTORCYCLE', 'CAR', 'BICYCLE'):
                profile.vehicle_type = vt
        if 'license_plate' in request.data:
            profile.license_plate = normalize_digits(str(request.data['license_plate'] or '')).strip()
        if 'password' in request.data and str(request.data.get('password') or '').strip():
            pwd = str(request.data['password']).strip()
            if len(pwd) < 6:
                return Response({'error': 'كلمة المرور يجب أن لا تقل عن 6 أحرف.'}, status=status.HTTP_400_BAD_REQUEST)
            user.set_password(pwd)
            user.save(update_fields=['password'])
        if 'is_active' in request.data:
            desired = bool(request.data['is_active'])
            if desired and profile.is_suspended:
                return Response({'error': 'لا يمكن تفعيل كابتن موقوف من الإدارة.'}, status=status.HTTP_403_FORBIDDEN)
            user.is_active = desired
            user.save(update_fields=['is_active'])
            if not desired:
                profile.is_online = False
        profile.save()
        return Response({'message': 'تم تحديث بيانات الكابتن.', 'captain': _serialize_driver_brief(profile)})

    def delete(self, request, profile_id):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك.'}, status=status.HTTP_404_NOT_FOUND)
        profile = DriverProfile.objects.filter(id=profile_id, own_fleet_restaurant=restaurant).select_related('user').first()
        if not profile:
            return Response({'error': 'الكابتن غير موجود في أسطول متجرك.'}, status=status.HTTP_404_NOT_FOUND)
        profile.own_fleet_restaurant = None
        profile.is_online = False
        profile.save(update_fields=['own_fleet_restaurant', 'is_online'])
        return Response({'message': 'تم فصل الكابتن عن أسطول متجرك.'})


class MerchantAssignOwnCaptainView(APIView):
    """Assigns a STORE_OWN_FLEET order directly to one of the restaurant's own captains."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, id):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant or restaurant.delivery_mode != Restaurant.DeliveryMode.STORE_OWN_FLEET:
            return Response({'error': 'هذه الميزة متاحة فقط لمتاجر الأسطول الخاص.'}, status=status.HTTP_400_BAD_REQUEST)
        driver_profile_id = request.data.get('driver_profile_id')
        profile = DriverProfile.objects.filter(
            id=driver_profile_id,
            own_fleet_restaurant=restaurant,
            user__is_active=True,
        ).select_related('user').first()
        if not profile:
            return Response({'error': 'الكابتن غير موجود أو غير مفعّل في أسطول متجرك.'}, status=status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            order = (
                Order.objects.select_for_update(of=('self',))
                .filter(id=id, restaurant=restaurant, is_platform_overflow=False)
                .first()
            )
            if not order:
                return Response({'error': 'الطلب غير موجود أو محول لأسطول المنصة.'}, status=status.HTTP_404_NOT_FOUND)
            if order.status in (Order.Status.DELIVERED, Order.Status.CANCELLED):
                return Response({'error': 'لا يمكن إسناد طلب مكتمل أو ملغى.'}, status=status.HTTP_400_BAD_REQUEST)

            trip, _ = DeliveryTrip.objects.update_or_create(
                order=order,
                defaults={
                    'driver': profile.user,
                    'status': DeliveryTrip.Status.ACCEPTED,
                    'driver_earnings': Decimal('0.00'),
                    'accepted_at': timezone.now(),
                },
            )
            profile.is_busy = True
            profile.save(update_fields=['is_busy'])

        publish_centrifugo_event(f'orders:driver_{profile.user_id}', 'TRIP_ASSIGNED', {
            'trip_id': str(trip.id),
            'order_id': str(order.id),
            'order_number': order.order_number,
            'message': f'تم إسناد طلب متجرك #{order.order_number} إليك.',
        })
        return Response({
            'message': f'تم إسناد الطلب #{order.order_number} إلى الكابتن {profile.user.get_full_name() or profile.user.username}.',
            'trip_id': str(trip.id),
        })

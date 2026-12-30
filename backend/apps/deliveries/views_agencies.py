from datetime import datetime, timezone as dt_timezone
from decimal import Decimal
import json
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from django.utils.crypto import get_random_string
from rest_framework import parsers, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import PlatformSetting, User
from apps.accounts.serializers import UserSerializer, normalize_digits
from apps.deliveries.batching import (
    ACTIVE_TRIP_STATUSES,
    build_optimized_stop_sequence,
    sync_driver_busy_flag,
    update_batch_status_if_complete,
)
from apps.deliveries.models import AgencySettlement, DeliveryBatch, DeliveryTrip, DriverProfile, FleetAgency
from apps.deliveries.services import (
    get_redis_client,
    invalidate_driver_active_trips_cache,
    invalidate_driver_fleet_scope_cache,
)
from apps.deliveries.views_ops import (
    IsOpsManagerOrAdmin,
    IsSupervisorOrAbove,
    _build_receipt_url,
    log_supervisor_action,
)
from apps.notifications.services import publish_centrifugo_event
from apps.orders.models import Order
from apps.restaurants.models import Restaurant, calculate_order_pricing

OWN_FLEET_MAX_ORDERS_PER_CAPTAIN = 5
PRE_PICKUP_TRIP_STATUSES = (
    DeliveryTrip.Status.OFFERED,
    DeliveryTrip.Status.ACCEPTED,
    DeliveryTrip.Status.ARRIVED_AT_STORE,
)
POST_PICKUP_TRIP_STATUSES = (
    DeliveryTrip.Status.PICKED_UP,
    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
)


OPEN_AGENCY_SETTLEMENT_STATUSES = (
    AgencySettlement.Status.ISSUED,
    AgencySettlement.Status.PENDING,
    AgencySettlement.Status.UNDER_REVIEW,
)


def _platform_finance_info() -> dict:
    s = PlatformSetting.get_settings()
    return {
        'platform_legal_name': getattr(s, 'platform_legal_name', '') or 'ناولني لخدمات التوصيل',
        'platform_tax_number': getattr(s, 'platform_tax_number', '') or '',
        'platform_bank_name': getattr(s, 'platform_bank_name', '') or '',
        'platform_bank_account': getattr(s, 'platform_bank_account', '') or '',
        'platform_instapay_name': getattr(s, 'platform_instapay_name', '') or '',
        'platform_instapay_phone': getattr(s, 'platform_instapay_phone', '') or '',
        'platform_instapay_address': getattr(s, 'platform_instapay_address', '') or '',
    }


def _validate_agency_payment_proof(payment_method: str, reference: str, receipt_file) -> tuple[str, str | None]:
    """Rule A4: Receipt image OR reference is MANDATORY for INSTAPAY / BANK_TRANSFER, optional for CASH."""
    pm = str(payment_method or '').strip().upper()
    valid_methods = dict(AgencySettlement.PaymentMethod.choices)
    if pm not in valid_methods:
        return pm, 'يرجى اختيار طريقة التحويل / السداد (إنستاباي، تحويل بنكي، أو كاش).'
    if pm in (AgencySettlement.PaymentMethod.INSTAPAY, AgencySettlement.PaymentMethod.BANK_TRANSFER):
        if not receipt_file and not str(reference or '').strip():
            return pm, 'في حالة التحويل البنكي أو إنستاباي، يجب إرفاق صورة الإيصال أو إدخال الرقم المرجعي للتحويل.'
    return pm, None


def _serialize_agency_settlement(s: AgencySettlement, request=None) -> dict:
    agency = s.agency
    net_val = float(s.net_amount or 0)
    return {
        'id': str(s.id),
        'invoice_number': s.invoice_number or f"AG-INV-{str(s.id)[:6].upper()}",
        'agency_id': str(s.agency_id),
        'agency_name': agency.name if agency else '',
        'agency_phone': agency.phone if agency else '',
        'agency_payout_account': s.agency_payout_account or (agency.payout_bank_details if agency else '') or '',
        'period_label': s.period_label or '',
        'trips_count': int(s.trips_count or 0),
        'cod_collected': float(s.cod_collected or 0),
        'payout_due': float(s.payout_due or 0),
        'adjustments': float(s.adjustments or 0),
        'net_amount': net_val,
        'abs_net_amount': abs(net_val),
        'direction': s.direction,
        'direction_display': s.get_direction_display(),
        'status': s.status,
        'status_display': s.get_status_display(),
        'payment_method_used': s.payment_method_used or '',
        'payment_method_display': s.get_payment_method_used_display() if s.payment_method_used else '',
        'payment_reference': s.payment_reference or '',
        'payment_receipt_url': _build_receipt_url(s.payment_receipt, request=request),
        'initiated_by_agency': bool(s.initiated_by_agency),
        'submitted_at': s.submitted_at.isoformat() if s.submitted_at else None,
        'rejection_reason': s.rejection_reason or '',
        'notes': s.notes or '',
        'settled_by_name': (s.settled_by.get_full_name() or s.settled_by.username) if s.settled_by else '',
        'reviewed_by_name': (s.reviewed_by.get_full_name() or s.reviewed_by.username) if s.reviewed_by else '',
        'settled_at': s.settled_at.isoformat() if s.settled_at else None,
        'created_at': s.created_at.isoformat() if s.created_at else None,
    }


def _serialize_agency(agency: FleetAgency) -> dict:
    unsettled_qs = DeliveryTrip.objects.filter(
        agency=agency,
        status=DeliveryTrip.Status.COMPLETED,
        is_agency_settled=False,
        agency_settlement__isnull=True,
    ).select_related('order')
    unsettled_trips_count = unsettled_qs.count()
    unsettled_payout = unsettled_qs.aggregate(s=Sum('driver_earnings'))['s'] or Decimal('0.00')
    unsettled_cod = unsettled_qs.filter(
        order__payment_method=Order.PaymentMethod.COD
    ).aggregate(s=Sum('order__total_amount'))['s'] or Decimal('0.00')

    open_settlement_count = agency.settlements.filter(status__in=OPEN_AGENCY_SETTLEMENT_STATUSES).count()
    pending_review_count = agency.settlements.filter(status=AgencySettlement.Status.UNDER_REVIEW).count()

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
        'payout_bank_details': agency.payout_bank_details or '',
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
        'open_settlement_count': open_settlement_count,
        'pending_review_count': pending_review_count,
        'created_at': agency.created_at,
    }


def _fetch_redis_driver_telemetry(driver_user_ids: list) -> dict[str, dict]:
    """Batch-fetches live GPS pos + last_seen_at from Redis for a list of driver user IDs."""
    result: dict[str, dict] = {}
    uids = [str(uid) for uid in driver_user_ids if uid]
    if not uids:
        return result
    r = get_redis_client()
    if not r:
        return result
    try:
        pipe = r.pipeline()
        for uid in uids:
            pipe.get(f"driver:{uid}:pos")
            pipe.get(f"driver:{uid}:last_seen")
        raws = pipe.execute()
        for idx, uid in enumerate(uids):
            pos_raw = raws[idx * 2]
            seen_raw = raws[idx * 2 + 1]
            info: dict = {}
            if pos_raw:
                try:
                    pos = json.loads(pos_raw)
                    info['latitude'] = float(pos['latitude'])
                    info['longitude'] = float(pos['longitude'])
                    info['heading'] = float(pos.get('heading') or 0.0)
                    info['speed'] = float(pos.get('speed') or 0.0)
                    if pos.get('timestamp'):
                        info['last_seen_at'] = datetime.fromtimestamp(
                            float(pos['timestamp']), tz=dt_timezone.utc
                        ).isoformat()
                except Exception:
                    pass
            if 'last_seen_at' not in info and seen_raw:
                try:
                    ts_val = float(seen_raw.decode() if isinstance(seen_raw, (bytes, bytearray)) else seen_raw)
                    info['last_seen_at'] = datetime.fromtimestamp(ts_val, tz=dt_timezone.utc).isoformat()
                except Exception:
                    pass
            if info:
                result[uid] = info
    except Exception:
        pass
    return result


def _serialize_active_trip_brief(t: DeliveryTrip) -> dict:
    o = t.order
    rest = getattr(o, 'restaurant', None) if o else None
    addr = getattr(o, 'delivery_address', None) if o else None
    cust = getattr(o, 'customer', None) if o else None
    drv = t.driver
    is_picked_up = (
        t.status in POST_PICKUP_TRIP_STATUSES
        or (o is not None and o.status == Order.Status.ON_THE_WAY)
    )
    can_reassign_pre_pickup = (
        t.status in PRE_PICKUP_TRIP_STATUSES
        and o is not None
        and o.status not in (Order.Status.ON_THE_WAY, Order.Status.DELIVERED, Order.Status.CANCELLED)
    )
    addr_text = ''
    if addr:
        parts = [
            getattr(addr, 'title', '') or '',
            getattr(addr, 'address_line', '') or getattr(addr, 'street', '') or '',
        ]
        addr_text = ' - '.join([p for p in parts if p]).strip()
    return {
        'id': str(t.id),
        'order_id': str(o.id) if o else None,
        'order_number': o.order_number if o else '',
        'order_status': o.status if o else '',
        'status': t.status,
        'status_display': t.get_status_display(),
        'restaurant_id': str(rest.id) if rest else None,
        'restaurant_name': rest.name if rest else '',
        'pickup_lat': float(rest.latitude) if (rest and rest.latitude is not None) else None,
        'pickup_lng': float(rest.longitude) if (rest and rest.longitude is not None) else None,
        'customer_name': (cust.get_full_name() or cust.username) if cust else '',
        'customer_phone': (getattr(cust, 'phone_number', '') or '') if cust else '',
        'delivery_address_text': addr_text,
        'dropoff_lat': float(addr.latitude) if (addr and addr.latitude is not None) else None,
        'dropoff_lng': float(addr.longitude) if (addr and addr.longitude is not None) else None,
        'driver_id': str(drv.id) if drv else None,
        'driver_name': (drv.get_full_name() or drv.username) if drv else '',
        'payment_method': o.payment_method if o else '',
        'total_amount': float(o.total_amount or 0) if o else 0.0,
        'delivery_sequence': int(t.delivery_sequence or 1),
        'pickup_sequence': int(t.pickup_sequence or 1),
        'batch_id': str(t.batch_id) if t.batch_id else None,
        'is_picked_up': bool(is_picked_up),
        'can_reassign_pre_pickup': bool(can_reassign_pre_pickup),
        'accepted_at': t.accepted_at.isoformat() if t.accepted_at else None,
        'offered_at': t.offered_at.isoformat() if t.offered_at else None,
    }


def _serialize_driver_brief(
    p: DriverProfile,
    telemetry_map: dict | None = None,
    active_trips_map: dict | None = None,
) -> dict:
    u = p.user
    uid = str(u.id)
    tel = (telemetry_map or {}).get(uid, {})
    lat = tel.get('latitude')
    lng = tel.get('longitude')
    if lat is None and p.current_latitude is not None:
        lat = float(p.current_latitude)
    if lng is None and p.current_longitude is not None:
        lng = float(p.current_longitude)
    trips_list = (active_trips_map or {}).get(uid, [])
    return {
        'id': str(p.id),
        'user_id': uid,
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
        'is_busy': bool(p.is_busy) or len(trips_list) > 0,
        'total_delivered_orders': p.total_delivered_orders,
        'rating': float(p.rating or 5.0),
        'cash_in_hand': float(p.cash_in_hand or 0.0),
        'agency_id': str(p.agency_id) if p.agency_id else None,
        'own_fleet_restaurant_id': str(p.own_fleet_restaurant_id) if p.own_fleet_restaurant_id else None,
        'latitude': lat,
        'longitude': lng,
        'heading': float(tel.get('heading') or 0.0),
        'speed': float(tel.get('speed') or 0.0),
        'last_seen_at': tel.get('last_seen_at'),
        'active_trips_count': len(trips_list),
        'active_trips': trips_list,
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
    """
    GET: Accessible by all Supervisors + Ops Manager + Admin for operational visibility
         (General 3PL Agencies, Store-Scoped Agencies, and Store Own-Fleet restaurants + captains).
    POST: Restricted strictly to Admin & Ops Manager (contracting & pricing).
    """
    permission_classes = [IsSupervisorOrAbove]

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

        # Own-fleet stores + their live captains + overflow order stats
        own_stores = list(
            Restaurant.objects.filter(
                approval_status=Restaurant.ApprovalStatus.APPROVED,
                delivery_mode=Restaurant.DeliveryMode.STORE_OWN_FLEET,
            )
            .select_related('owner')
            .prefetch_related('delivery_zones')
            .order_by('name')
        )
        own_store_ids = [s.id for s in own_stores]
        captains_by_store: dict[str, list[dict]] = {}
        if own_store_ids:
            for cap in (
                DriverProfile.objects.filter(own_fleet_restaurant_id__in=own_store_ids)
                .select_related('user')
                .order_by('-is_online', '-created_at')
            ):
                captains_by_store.setdefault(str(cap.own_fleet_restaurant_id), []).append(
                    _serialize_driver_brief(cap)
                )

        overflow_counts: dict[str, int] = {}
        active_counts: dict[str, int] = {}
        if own_store_ids:
            from django.db.models import Count, Q
            for row in (
                Order.objects.filter(restaurant_id__in=own_store_ids)
                .values('restaurant_id')
                .annotate(
                    overflow_cnt=Count('id', filter=Q(is_platform_overflow=True)),
                    active_cnt=Count(
                        'id',
                        filter=Q(
                            status__in=[
                                Order.Status.PENDING,
                                Order.Status.CONFIRMED,
                                Order.Status.PREPARING,
                                Order.Status.READY_FOR_PICKUP,
                                Order.Status.ON_THE_WAY,
                            ]
                        ),
                    ),
                )
            ):
                sid = str(row['restaurant_id'])
                overflow_counts[sid] = int(row['overflow_cnt'] or 0)
                active_counts[sid] = int(row['active_cnt'] or 0)

        own_fleet_stores_data = []
        for s in own_stores:
            sid = str(s.id)
            caps = captains_by_store.get(sid, [])
            zones = [z.name for z in s.delivery_zones.all()]
            owner = s.owner
            own_fleet_stores_data.append({
                'id': sid,
                'name': s.name,
                'is_active': bool(s.is_active),
                'is_busy': bool(s.is_busy),
                'zone_names': zones,
                'owner_name': (owner.get_full_name() or owner.username) if owner else '',
                'owner_phone': (getattr(owner, 'phone_number', '') or '') if owner else '',
                'delivery_fee': float(s.delivery_fee or 0),
                'own_fleet_customer_pricing_mode': s.own_fleet_customer_pricing_mode,
                'own_fleet_driver_payout_mode': s.own_fleet_driver_payout_mode,
                'own_fleet_driver_fixed_payout': float(s.own_fleet_driver_fixed_payout or 0),
                'captains': caps,
                'captains_count': len(caps),
                'online_captains_count': sum(1 for c in caps if c['is_active'] and c['is_online']),
                'busy_captains_count': sum(1 for c in caps if c['is_active'] and c['is_busy']),
                'active_orders_count': active_counts.get(sid, 0),
                'overflow_orders_count': overflow_counts.get(sid, 0),
            })

        pending_mode_requests = list(
            Restaurant.objects.filter(
                approval_status=Restaurant.ApprovalStatus.APPROVED,
            )
            .exclude(pending_delivery_mode='')
            .select_related('owner')
            .order_by('-delivery_mode_requested_at')
        )
        pending_mode_data = [
            {
                'id': str(s.id),
                'name': s.name,
                'current_mode': s.delivery_mode,
                'pending_delivery_mode': s.pending_delivery_mode,
                'note': s.delivery_mode_request_note or '',
                'requested_at': s.delivery_mode_requested_at.isoformat() if s.delivery_mode_requested_at else None,
                'owner_name': (s.owner.get_full_name() or s.owner.username) if s.owner else '',
                'owner_phone': (getattr(s.owner, 'phone_number', '') or '') if s.owner else '',
            }
            for s in pending_mode_requests
        ]

        return Response({
            'agencies': [_serialize_agency(a) for a in agencies],
            'own_fleet_stores': own_fleet_stores_data,
            'pending_delivery_mode_requests': pending_mode_data,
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
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request, agency_id):
        from datetime import timedelta
        from django.db.models import Q
        from apps.deliveries.models import SupervisorActionLog

        agency = (
            FleetAgency.objects.filter(id=agency_id)
            .select_related('manager_user')
            .prefetch_related('assigned_restaurants')
            .first()
        )
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        drivers = list(
            DriverProfile.objects.filter(agency=agency)
            .select_related('user')
            .order_by('-is_online', '-created_at')
        )
        driver_user_ids = [d.user_id for d in drivers]
        telemetry_map = _fetch_redis_driver_telemetry(driver_user_ids)

        active_trips_qs = (
            DeliveryTrip.objects.filter(
                agency=agency,
                status__in=ACTIVE_TRIP_STATUSES,
            )
            .select_related('order', 'order__restaurant', 'order__delivery_address', 'order__customer', 'driver')
            .order_by('delivery_sequence', '-accepted_at', '-offered_at')
        )
        active_trips_by_driver: dict[str, list[dict]] = {}
        active_trips_flat: list[dict] = []
        for t in active_trips_qs:
            brief = _serialize_active_trip_brief(t)
            active_trips_flat.append(brief)
            if t.driver_id:
                active_trips_by_driver.setdefault(str(t.driver_id), []).append(brief)

        recent_trips_qs = (
            DeliveryTrip.objects.filter(agency=agency)
            .select_related('order', 'order__restaurant', 'driver')
            .order_by('-offered_at')[:80]
        )
        recent_trips_data = [
            {
                'id': str(t.id),
                'order_id': str(t.order_id) if t.order_id else None,
                'order_number': t.order.order_number if t.order else '',
                'restaurant_name': t.order.restaurant.name if (t.order and t.order.restaurant) else '',
                'driver_id': str(t.driver_id) if t.driver_id else None,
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
            for t in recent_trips_qs
        ]

        now = timezone.now()
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        week_start = today_start - timedelta(days=7)
        all_trips_qs = DeliveryTrip.objects.filter(agency=agency)
        trips_today = all_trips_qs.filter(offered_at__gte=today_start).count()
        trips_week = all_trips_qs.filter(offered_at__gte=week_start).count()
        trips_total = all_trips_qs.count()
        completed_total = all_trips_qs.filter(status=DeliveryTrip.Status.COMPLETED).count()

        available_drivers = DriverProfile.objects.filter(
            agency__isnull=True,
            own_fleet_restaurant__isnull=True,
            approval_status=DriverProfile.ApprovalStatus.APPROVED,
        ).select_related('user').order_by('-is_online', '-created_at')[:150]

        settlements_qs = (
            AgencySettlement.objects.filter(agency=agency)
            .select_related('agency', 'settled_by', 'reviewed_by')
            .order_by('-created_at')[:50]
        )
        settlements = [_serialize_agency_settlement(s, request=request) for s in settlements_qs]
        restaurants = list(
            Restaurant.objects.filter(approval_status=Restaurant.ApprovalStatus.APPROVED)
            .order_by('name')
            .values('id', 'name')
        )
        audit_qs = (
            SupervisorActionLog.objects.filter(
                Q(target_id=str(agency.id)) | Q(details__agency_id=str(agency.id))
            )
            .select_related('actor')
            .order_by('-created_at')[:30]
        )
        audit_logs = [
            {
                'id': str(log.id),
                'action_type': log.action_type,
                'actor_name': (log.actor.get_full_name() or log.actor.username) if log.actor else 'النظام',
                'actor_role': log.actor_role,
                'target_name': log.target_name,
                'details': log.details or {},
                'created_at': log.created_at.isoformat() if log.created_at else None,
            }
            for log in audit_qs
        ]

        serialized_agency = _serialize_agency(agency)
        cod_ceiling = float(serialized_agency.get('cod_ceiling') or 0)
        cod_util = round((float(serialized_agency.get('unsettled_cod') or 0) / cod_ceiling) * 100.0, 1) if cod_ceiling > 0 else 0.0
        avg_rating = round(sum(float(d.rating or 5.0) for d in drivers) / len(drivers), 2) if drivers else 5.0

        return Response({
            'agency': serialized_agency,
            'tracking_channel': f"tracking:agency_{agency.id}",
            'kpis': {
                'drivers_count': len(drivers),
                'online_drivers_count': sum(1 for d in drivers if d.user.is_active and d.is_online),
                'busy_drivers_count': sum(1 for d in drivers if d.user.is_active and (d.is_busy or len(active_trips_by_driver.get(str(d.user_id), [])) > 0)),
                'active_trips_count': len(active_trips_flat),
                'trips_today': trips_today,
                'trips_week': trips_week,
                'trips_total': trips_total,
                'completed_total': completed_total,
                'cod_utilization_pct': cod_util,
                'avg_driver_rating': avg_rating,
            },
            'drivers': [_serialize_driver_brief(d, telemetry_map, active_trips_by_driver) for d in drivers],
            'available_drivers': [_serialize_driver_brief(d) for d in available_drivers],
            'active_trips': active_trips_flat,
            'recent_trips': recent_trips_data,
            'settlements': settlements,
            'platform_finance': _platform_finance_info(),
            'audit_logs': audit_logs,
            'restaurants': [{'id': str(r['id']), 'name': r['name']} for r in restaurants],
        })

    def patch(self, request, agency_id):
        agency = FleetAgency.objects.filter(id=agency_id).select_related('manager_user').first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            for f in ('name', 'contact_person', 'phone', 'city_area', 'notes', 'payout_bank_details'):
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
    """Approve or reject a pending self-registered FleetAgency application (Supervisor / Ops Manager / Admin)."""
    permission_classes = [IsSupervisorOrAbove]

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
    permission_classes = [IsSupervisorOrAbove]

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
                invalidate_driver_fleet_scope_cache(profile.user_id)
            return Response({'message': 'تم فصل الكابتن عن المكتب.'})
        if profile.own_fleet_restaurant_id:
            return Response({'error': 'هذا الكابتن مرتبط بأسطول متجر خاص.'}, status=status.HTTP_400_BAD_REQUEST)
        profile.agency = agency
        profile.save(update_fields=['agency'])
        invalidate_driver_fleet_scope_cache(profile.user_id)
        log_supervisor_action(request, 'AGENCY_ASSIGN_DRIVER', 'fleet_agency', str(agency.id), agency.name, {'driver': profile.user.username})
        return Response({'message': 'تم ربط الكابتن بالمكتب بنجاح.', 'driver': _serialize_driver_brief(profile)})


class SupervisorAgencyCreateDriverView(APIView):
    """Supervisor / Ops Manager / Admin creates & immediately activates a new captain directly under an agency."""
    permission_classes = [IsSupervisorOrAbove]

    def post(self, request, agency_id):
        agency = FleetAgency.objects.filter(id=agency_id).first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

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
        elif user.role != User.Roles.DRIVER:
            return Response({'error': 'هذا الرقم مسجّل بدور غير كابتن ولا يمكن ربطه.'}, status=status.HTTP_400_BAD_REQUEST)

        profile, _ = DriverProfile.objects.get_or_create(
            user=user,
            defaults={
                'vehicle_type': vehicle_type,
                'license_plate': '' if vehicle_type == 'BICYCLE' else license_plate,
                'approval_status': DriverProfile.ApprovalStatus.APPROVED,
                'approved_at': timezone.now(),
                'agency': agency,
            },
        )
        if profile.own_fleet_restaurant_id:
            return Response({'error': 'هذا الكابتن مرتبط بأسطول متجر خاص.'}, status=status.HTTP_400_BAD_REQUEST)
        if profile.agency_id and str(profile.agency_id) != str(agency.id):
            return Response({'error': 'هذا الكابتن مرتبط بمكتب توصيل آخر بالفعل.'}, status=status.HTTP_400_BAD_REQUEST)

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
        invalidate_driver_fleet_scope_cache(user.id)

        log_supervisor_action(
            request,
            action_type='AGENCY_CREATE_DRIVER',
            target_type='FleetAgency',
            target_id=str(agency.id),
            target_name=agency.name,
            details={'agency_id': str(agency.id), 'driver_username': user.username, 'phone': phone},
        )
        return Response({
            'message': f'تم إنشاء وتفعيل الكابتن وربطه بمكتب «{agency.name}» بنجاح.',
            'driver': _serialize_driver_brief(profile),
            'credentials': {
                'username': user.username,
                'phone_number': user.phone_number,
                **({'password': created_password} if created_password else {}),
            },
        }, status=status.HTTP_201_CREATED)


class SupervisorOwnFleetStoreDetailView(APIView):
    """Full-page operational detail view for a STORE_OWN_FLEET restaurant in the Supervisor panel."""
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request, store_id):
        from datetime import timedelta
        from django.db.models import Q
        from apps.accounts.models import PlatformSetting
        from apps.deliveries.models import SupervisorActionLog

        store = (
            Restaurant.objects.filter(id=store_id)
            .select_related('owner')
            .prefetch_related('delivery_zones')
            .first()
        )
        if not store:
            return Response({'error': 'المتجر غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        captains = list(
            DriverProfile.objects.filter(own_fleet_restaurant=store)
            .select_related('user')
            .order_by('-is_online', '-created_at')
        )
        telemetry_map = _fetch_redis_driver_telemetry([c.user_id for c in captains])

        active_orders_qs = (
            Order.objects.filter(
                restaurant=store,
                status__in=(
                    Order.Status.PENDING,
                    Order.Status.CONFIRMED,
                    Order.Status.PREPARING,
                    Order.Status.READY_FOR_PICKUP,
                    Order.Status.ON_THE_WAY,
                ),
            )
            .select_related('delivery_trip', 'delivery_trip__driver', 'delivery_address', 'customer')
            .order_by('-created_at')[:50]
        )
        active_trips_by_driver: dict[str, list[dict]] = {}
        active_orders_data = []
        for o in active_orders_qs:
            trip = getattr(o, 'delivery_trip', None)
            has_drv = bool(trip and trip.driver_id and trip.status not in (DeliveryTrip.Status.CANCELLED, DeliveryTrip.Status.COMPLETED))
            if has_drv:
                active_trips_by_driver.setdefault(str(trip.driver_id), []).append(_serialize_active_trip_brief(trip))
            addr = getattr(o, 'delivery_address', None)
            cust = getattr(o, 'customer', None)
            active_orders_data.append({
                'id': str(o.id),
                'order_number': o.order_number,
                'status': o.status,
                'status_display': o.get_status_display(),
                'payment_method': o.payment_method,
                'subtotal': float(o.subtotal or 0),
                'delivery_fee': float(o.delivery_fee or 0),
                'total_amount': float(o.total_amount or 0),
                'is_platform_overflow': bool(o.is_platform_overflow),
                'customer_name': (cust.get_full_name() or cust.username) if cust else '',
                'delivery_address_text': getattr(addr, 'street', '') if addr else '',
                'dropoff_lat': float(addr.latitude) if (addr and addr.latitude is not None) else None,
                'dropoff_lng': float(addr.longitude) if (addr and addr.longitude is not None) else None,
                'assigned_driver_id': str(trip.driver_id) if has_drv else None,
                'assigned_driver_name': (trip.driver.get_full_name() or trip.driver.username) if has_drv else '',
                'created_at': o.created_at.isoformat() if o.created_at else None,
            })

        recent_orders_qs = (
            Order.objects.filter(restaurant=store)
            .select_related('delivery_trip__driver', 'customer')
            .order_by('-created_at')[:70]
        )
        recent_orders_data = []
        for o in recent_orders_qs:
            trip = getattr(o, 'delivery_trip', None)
            cust = getattr(o, 'customer', None)
            recent_orders_data.append({
                'id': str(o.id),
                'order_number': o.order_number,
                'status': o.status,
                'status_display': o.get_status_display(),
                'payment_method': o.payment_method,
                'subtotal': float(o.subtotal or 0),
                'delivery_fee': float(o.delivery_fee or 0),
                'total_amount': float(o.total_amount or 0),
                'platform_commission_amount': float(o.platform_commission_amount or 0),
                'is_platform_overflow': bool(o.is_platform_overflow),
                'customer_name': (cust.get_full_name() or cust.username) if cust else '',
                'driver_name': (trip.driver.get_full_name() or trip.driver.username) if (trip and trip.driver) else '',
                'created_at': o.created_at.isoformat() if o.created_at else None,
            })

        now = timezone.now()
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        week_start = today_start - timedelta(days=7)
        all_orders_qs = Order.objects.filter(restaurant=store)
        ps = PlatformSetting.get_settings()
        eff_comm = (
            float(store.commission_rate)
            if store.commission_rate is not None
            else float(getattr(ps, 'own_fleet_commission_percent', None) or 10.0)
        )

        audit_qs = (
            SupervisorActionLog.objects.filter(
                Q(target_id=str(store.id)) | Q(details__restaurant_id=str(store.id))
            )
            .select_related('actor')
            .order_by('-created_at')[:30]
        )
        audit_logs = [
            {
                'id': str(log.id),
                'action_type': log.action_type,
                'actor_name': (log.actor.get_full_name() or log.actor.username) if log.actor else 'النظام',
                'actor_role': log.actor_role,
                'target_name': log.target_name,
                'details': log.details or {},
                'created_at': log.created_at.isoformat() if log.created_at else None,
            }
            for log in audit_qs
        ]

        owner = store.owner
        return Response({
            'store': {
                'id': str(store.id),
                'name': store.name,
                'is_active': bool(store.is_active),
                'is_busy': bool(store.is_busy),
                'delivery_mode': store.delivery_mode,
                'delivery_mode_display': store.get_delivery_mode_display(),
                'pending_delivery_mode': store.pending_delivery_mode or '',
                'address_text': store.address_text or '',
                'latitude': float(store.latitude) if store.latitude is not None else None,
                'longitude': float(store.longitude) if store.longitude is not None else None,
                'zone_names': [z.name for z in store.delivery_zones.all()],
                'owner_name': (owner.get_full_name() or owner.username) if owner else '',
                'owner_phone': (getattr(owner, 'phone_number', '') or '') if owner else '',
                'delivery_fee': float(store.delivery_fee or 0),
                'own_fleet_customer_pricing_mode': store.own_fleet_customer_pricing_mode,
                'own_fleet_driver_payout_mode': store.own_fleet_driver_payout_mode,
                'own_fleet_driver_fixed_payout': float(store.own_fleet_driver_fixed_payout or 0),
                'effective_commission_rate': eff_comm,
            },
            'tracking_channel': f"tracking:store_{store.id}",
            'kpis': {
                'captains_count': len(captains),
                'online_captains_count': sum(1 for c in captains if c.user.is_active and c.is_online),
                'busy_captains_count': sum(1 for c in captains if c.user.is_active and (c.is_busy or len(active_trips_by_driver.get(str(c.user_id), [])) > 0)),
                'active_orders_count': len(active_orders_data),
                'overflow_orders_count': all_orders_qs.filter(is_platform_overflow=True).count(),
                'orders_today': all_orders_qs.filter(created_at__gte=today_start).count(),
                'orders_week': all_orders_qs.filter(created_at__gte=week_start).count(),
                'delivered_total': all_orders_qs.filter(status=Order.Status.DELIVERED).count(),
            },
            'captains': [_serialize_driver_brief(c, telemetry_map, active_trips_by_driver) for c in captains],
            'active_orders': active_orders_data,
            'recent_orders': recent_orders_data,
            'audit_logs': audit_logs,
        })


class SupervisorAgencySettlementsListView(APIView):
    """
    Read-only global directory of all 3PL Agency Settlement Invoices & Withdrawal Requests.
    Accessible to Supervisors (read-only), Ops Managers, and Admins (full approval/rejection power).
    """
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        from django.db.models import Q

        qs = (
            AgencySettlement.objects.all()
            .select_related('agency', 'settled_by', 'reviewed_by')
            .order_by('-created_at')
        )
        status_filter = str(request.query_params.get('status') or '').strip().upper()
        direction_filter = str(request.query_params.get('direction') or '').strip().upper()
        agency_id = str(request.query_params.get('agency_id') or '').strip()
        search = str(request.query_params.get('search') or '').strip()

        all_rows = list(qs)
        kpis = {
            'pending_review_count': 0,
            'pending_withdrawals_count': 0,
            'pending_withdrawals_total': 0.0,
            'pending_cod_reviews_count': 0,
            'pending_cod_reviews_total': 0.0,
            'issued_count': 0,
            'issued_total': 0.0,
            'paid_count': 0,
            'paid_payout_total': 0.0,
            'paid_cod_total': 0.0,
        }
        for row in all_rows:
            abs_net = float(abs(row.net_amount or 0))
            if row.status == AgencySettlement.Status.UNDER_REVIEW:
                kpis['pending_review_count'] += 1
                if row.direction == AgencySettlement.Direction.PAYABLE_TO_AGENCY:
                    kpis['pending_withdrawals_count'] += 1
                    kpis['pending_withdrawals_total'] = round(kpis['pending_withdrawals_total'] + abs_net, 2)
                elif row.direction == AgencySettlement.Direction.DUE_FROM_AGENCY:
                    kpis['pending_cod_reviews_count'] += 1
                    kpis['pending_cod_reviews_total'] = round(kpis['pending_cod_reviews_total'] + abs_net, 2)
            elif row.status == AgencySettlement.Status.ISSUED:
                kpis['issued_count'] += 1
                kpis['issued_total'] = round(kpis['issued_total'] + abs_net, 2)
            elif row.status == AgencySettlement.Status.PAID:
                kpis['paid_count'] += 1
                kpis['paid_payout_total'] = round(kpis['paid_payout_total'] + float(row.payout_due or 0), 2)
                kpis['paid_cod_total'] = round(kpis['paid_cod_total'] + float(row.cod_collected or 0), 2)

        filtered = qs
        if status_filter and status_filter != 'ALL':
            filtered = filtered.filter(status=status_filter)
        if direction_filter and direction_filter != 'ALL':
            filtered = filtered.filter(direction=direction_filter)
        if agency_id:
            filtered = filtered.filter(agency_id=agency_id)
        if search:
            filtered = filtered.filter(
                Q(invoice_number__icontains=search)
                | Q(agency__name__icontains=search)
                | Q(payment_reference__icontains=search)
                | Q(period_label__icontains=search)
            )

        user = request.user
        can_manage = bool(
            user.is_superuser or getattr(user, 'role', '') in ('ADMIN', 'OPS_MANAGER')
        )
        return Response({
            'settlements': [_serialize_agency_settlement(s, request=request) for s in filtered[:150]],
            'kpis': kpis,
            'platform_finance': _platform_finance_info(),
            'can_manage_settlements': can_manage,
        })


class SupervisorAgencySettleView(APIView):
    """
    Atomic single-batch official invoice issuance or direct settlement for all completed unsettled trips of a FleetAgency.
    Strictly Admin & Ops Manager only (403 for regular Supervisor).
    Supports:
      - mode='issue': Creates ISSUED invoice & locks trips until agency submits receipt & Admin approves.
      - mode='paid' (default): Creates PAID invoice with Rule A4 payment proof & marks trips is_agency_settled=True.
    """
    permission_classes = [IsOpsManagerOrAdmin]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, agency_id):
        agency = FleetAgency.objects.filter(id=agency_id).first()
        if not agency:
            return Response({'error': 'المكتب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            adjustments = Decimal(str(request.data.get('adjustments', '0.00')))
        except Exception:
            return Response({'error': 'قيمة التسويات غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)

        mode = str(request.data.get('mode') or 'paid').strip().lower()
        if mode not in ('issue', 'paid'):
            return Response({'error': 'نوع الإجراء غير صالح (issue أو paid).'}, status=status.HTTP_400_BAD_REQUEST)

        period_label = (request.data.get('period_label') or timezone.now().strftime('%Y-%m-%d')).strip()[:120]
        notes = (request.data.get('notes') or '').strip()[:500]
        raw_pm = str(request.data.get('payment_method_used') or '').strip().upper()
        payment_reference = str(request.data.get('payment_reference') or '').strip()[:120]
        receipt_file = request.FILES.get('payment_receipt')

        with transaction.atomic():
            agency = FleetAgency.objects.select_for_update().get(id=agency.id)
            if agency.settlements.filter(status__in=OPEN_AGENCY_SETTLEMENT_STATUSES).exists():
                return Response(
                    {'error': 'يوجد بالفعل فاتورة تسوية مفتوحة أو طلب قيد المراجعة لهذا المكتب. يرجى مراجعته أولاً.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            trips = list(
                DeliveryTrip.objects.select_for_update(of=('self',))
                .filter(
                    agency=agency,
                    status=DeliveryTrip.Status.COMPLETED,
                    is_agency_settled=False,
                    agency_settlement__isnull=True,
                )
                .select_related('order')
            )
            if not trips:
                return Response({'error': 'لا توجد رحلات مكتملة غير مسوّاة لهذا المكتب.'}, status=status.HTTP_400_BAD_REQUEST)

            payout_due = sum((Decimal(str(t.driver_earnings or '0.00')) for t in trips), Decimal('0.00')).quantize(Decimal('0.01'))
            cod_collected = sum(
                (Decimal(str(t.order.total_amount or '0.00')) for t in trips if t.order.payment_method == Order.PaymentMethod.COD),
                Decimal('0.00'),
            ).quantize(Decimal('0.01'))
            net_amount = (cod_collected - payout_due + adjustments).quantize(Decimal('0.01'))

            if mode == 'issue':
                settlement = AgencySettlement.objects.create(
                    agency=agency,
                    period_label=period_label,
                    trips_count=len(trips),
                    cod_collected=cod_collected,
                    payout_due=payout_due,
                    adjustments=adjustments,
                    net_amount=net_amount,
                    status=AgencySettlement.Status.ISSUED,
                    agency_payout_account=agency.payout_bank_details or '',
                    initiated_by_agency=False,
                    notes=notes,
                )
                DeliveryTrip.objects.filter(id__in=[t.id for t in trips]).update(
                    agency_settlement=settlement,
                )
                action_code = 'AGENCY_INVOICE_ISSUED'
                msg = f'تم إصدار فاتورة التسوية ({settlement.invoice_number}) لعدد {len(trips)} رحلة بنجاح.'
            else:
                pm_to_use = raw_pm or AgencySettlement.PaymentMethod.CASH
                if net_amount != Decimal('0.00'):
                    pm_to_use, proof_err = _validate_agency_payment_proof(pm_to_use, payment_reference, receipt_file)
                    if proof_err:
                        return Response({'error': proof_err}, status=status.HTTP_400_BAD_REQUEST)

                settlement = AgencySettlement.objects.create(
                    agency=agency,
                    period_label=period_label,
                    trips_count=len(trips),
                    cod_collected=cod_collected,
                    payout_due=payout_due,
                    adjustments=adjustments,
                    net_amount=net_amount,
                    status=AgencySettlement.Status.PAID,
                    payment_method_used=pm_to_use,
                    payment_reference=payment_reference,
                    payment_receipt=receipt_file,
                    agency_payout_account=agency.payout_bank_details or '',
                    initiated_by_agency=False,
                    notes=notes,
                    settled_by=request.user,
                    reviewed_by=request.user,
                    settled_at=timezone.now(),
                )
                DeliveryTrip.objects.filter(id__in=[t.id for t in trips]).update(
                    is_agency_settled=True,
                    agency_settlement=settlement,
                )
                action_code = 'AGENCY_SETTLEMENT_PAID'
                msg = f'تمت تسوية {len(trips)} رحلة للمكتب بفاتورة ({settlement.invoice_number}) بنجاح.'

            log_supervisor_action(
                request,
                action_code,
                'fleet_agency',
                str(agency.id),
                agency.name,
                {
                    'agency_id': str(agency.id),
                    'invoice_number': settlement.invoice_number,
                    'mode': mode,
                    'trips': len(trips),
                    'cod': float(cod_collected),
                    'payout': float(payout_due),
                    'net': float(net_amount),
                },
            )

        serialized = _serialize_agency_settlement(settlement, request=request)
        publish_centrifugo_event(f"tracking:agency_{agency.id}", action_code, {
            'settlement': serialized,
            'message': msg,
        })
        publish_centrifugo_event("supervisor:operations", action_code, {
            'agency_id': str(agency.id),
            'invoice_number': settlement.invoice_number,
            'status': settlement.status,
        })
        return Response({'message': msg, 'settlement': serialized}, status=status.HTTP_201_CREATED)


class SupervisorAgencySettlementReviewView(APIView):
    """
    Admin / Ops Manager approves or rejects an agency withdrawal request or COD remittance invoice.
    Strictly 403 for regular Supervisor.
    Enforces Rule A4 (receipt or reference mandatory for INSTAPAY / BANK_TRANSFER, optional for CASH).
    """
    permission_classes = [IsOpsManagerOrAdmin]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, settlement_id):
        action = str(request.data.get('action') or '').strip().lower()
        if action not in ('approve', 'reject'):
            return Response({'error': 'إجراء غير صالح (approve أو reject).'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            settlement = (
                AgencySettlement.objects.select_for_update(of=('self',))
                .select_related('agency')
                .filter(id=settlement_id)
                .first()
            )
            if not settlement:
                return Response({'error': 'فاتورة التسوية غير موجودة.'}, status=status.HTTP_404_NOT_FOUND)
            if settlement.status not in OPEN_AGENCY_SETTLEMENT_STATUSES:
                return Response(
                    {'error': f'لا يمكن مراجعة هذه الفاتورة في حالتها الحالية ({settlement.get_status_display()}).'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            agency = settlement.agency

            if action == 'approve':
                pm_in = str(request.data.get('payment_method_used') or settlement.payment_method_used or '').strip().upper()
                ref_in = str(request.data.get('payment_reference') or settlement.payment_reference or '').strip()[:120]
                receipt_in = request.FILES.get('payment_receipt')
                admin_notes = str(request.data.get('notes') or '').strip()[:500]
                effective_receipt = receipt_in or settlement.payment_receipt

                if settlement.direction == AgencySettlement.Direction.PAYABLE_TO_AGENCY:
                    # Admin is transferring payout to the agency — enforce Rule A4
                    pm_clean, proof_err = _validate_agency_payment_proof(pm_in, ref_in, effective_receipt)
                    if proof_err:
                        return Response({'error': proof_err}, status=status.HTTP_400_BAD_REQUEST)
                elif settlement.direction == AgencySettlement.Direction.DUE_FROM_AGENCY:
                    pm_clean, proof_err = _validate_agency_payment_proof(
                        pm_in or AgencySettlement.PaymentMethod.CASH,
                        ref_in,
                        effective_receipt,
                    )
                    if proof_err:
                        return Response({'error': proof_err}, status=status.HTTP_400_BAD_REQUEST)
                else:
                    pm_clean = pm_in or settlement.payment_method_used or AgencySettlement.PaymentMethod.CASH

                settlement.status = AgencySettlement.Status.PAID
                settlement.payment_method_used = pm_clean
                settlement.payment_reference = ref_in
                if receipt_in:
                    settlement.payment_receipt = receipt_in
                settlement.rejection_reason = ''
                if admin_notes:
                    settlement.notes = f"{settlement.notes}\n[اعتماد الإدارة] {admin_notes}".strip() if settlement.notes else admin_notes
                settlement.reviewed_by = request.user
                settlement.settled_by = request.user
                settlement.settled_at = timezone.now()
                settlement.save()

                DeliveryTrip.objects.filter(agency_settlement=settlement).update(is_agency_settled=True)
                action_code = 'AGENCY_SETTLEMENT_APPROVED'
                msg = f'تم اعتماد وإتمام الفاتورة ({settlement.invoice_number}) وتصفية {settlement.trips_count} رحلة بنجاح.'
            else:
                reason = str(request.data.get('reason') or request.data.get('rejection_reason') or '').strip()[:255]
                if not reason:
                    return Response({'error': 'يرجى إدخال سبب الرفض ليظهر لمدير المكتب.'}, status=status.HTTP_400_BAD_REQUEST)
                settlement.rejection_reason = reason
                settlement.reviewed_by = request.user
                if settlement.initiated_by_agency:
                    settlement.status = AgencySettlement.Status.REJECTED
                    settlement.save(update_fields=['status', 'rejection_reason', 'reviewed_by'])
                    # Release linked trips so the agency can re-submit cleanly
                    DeliveryTrip.objects.filter(agency_settlement=settlement, is_agency_settled=False).update(
                        agency_settlement=None,
                    )
                    msg = f'تم رفض الطلب ({settlement.invoice_number}) وإعادة الرحلات للرصيد غير المسوّى.'
                else:
                    # Admin-issued invoice: return to ISSUED so agency can re-upload valid receipt
                    settlement.status = AgencySettlement.Status.ISSUED
                    settlement.save(update_fields=['status', 'rejection_reason', 'reviewed_by'])
                    msg = f'تم رفض الإيصال وإعادة الفاتورة ({settlement.invoice_number}) لحالة بانتظار السداد.'
                action_code = 'AGENCY_SETTLEMENT_REJECTED'

            log_supervisor_action(
                request,
                action_code,
                'fleet_agency',
                str(agency.id),
                agency.name,
                {
                    'agency_id': str(agency.id),
                    'settlement_id': str(settlement.id),
                    'invoice_number': settlement.invoice_number,
                    'action': action,
                    'direction': settlement.direction,
                    'net_amount': float(settlement.net_amount),
                    'reason': settlement.rejection_reason,
                },
            )

        serialized = _serialize_agency_settlement(settlement, request=request)
        publish_centrifugo_event(f"tracking:agency_{agency.id}", action_code, {
            'settlement': serialized,
            'message': msg,
        })
        publish_centrifugo_event("supervisor:operations", action_code, {
            'agency_id': str(agency.id),
            'settlement_id': str(settlement.id),
            'status': settlement.status,
        })
        return Response({'message': msg, 'settlement': serialized})


# ── Self-Service Agency Onboarding (from Tager Partner Portal) ──

class SupervisorStoreDeliveryModeView(APIView):
    """
    Supervisor / Ops Manager / Admin approves or rejects a merchant's pending delivery_mode switch
    request, or directly switches a store between PLATFORM_MANAGED and STORE_OWN_FLEET.
    """
    permission_classes = [IsSupervisorOrAbove]

    def post(self, request, store_id):
        from django.core.cache import cache
        from apps.restaurants.views import invalidate_search_cache

        store = Restaurant.objects.filter(id=store_id).select_related('owner').first()
        if not store:
            return Response({'error': 'المتجر غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        action_type = str(request.data.get('action') or '').strip().lower()
        reason = str(request.data.get('reason') or '').strip()[:255]
        old_mode = store.delivery_mode

        if action_type == 'approve':
            if not store.pending_delivery_mode:
                return Response({'error': 'لا يوجد طلب تبديل معلق لهذا المتجر.'}, status=status.HTTP_400_BAD_REQUEST)
            new_mode = store.pending_delivery_mode
            store.delivery_mode = new_mode
            store.pending_delivery_mode = ''
            store.delivery_mode_request_note = ''
            store.delivery_mode_requested_at = None
            store.delivery_mode_rejection_reason = ''
            store.save(update_fields=[
                'delivery_mode', 'pending_delivery_mode', 'delivery_mode_request_note',
                'delivery_mode_requested_at', 'delivery_mode_rejection_reason',
            ])
            msg = f"تمت الموافقة على تحويل متجر «{store.name}» إلى {store.get_delivery_mode_display()}."
        elif action_type == 'reject':
            if not store.pending_delivery_mode:
                return Response({'error': 'لا يوجد طلب تبديل معلق لرفضه.'}, status=status.HTTP_400_BAD_REQUEST)
            rejected_target = store.pending_delivery_mode
            store.pending_delivery_mode = ''
            store.delivery_mode_request_note = ''
            store.delivery_mode_requested_at = None
            store.delivery_mode_rejection_reason = reason or 'تم رفض الطلب من الإدارة.'
            store.save(update_fields=[
                'pending_delivery_mode', 'delivery_mode_request_note',
                'delivery_mode_requested_at', 'delivery_mode_rejection_reason',
            ])
            new_mode = old_mode
            msg = f"تم رفض طلب تحويل متجر «{store.name}» ({rejected_target})."
        elif action_type == 'set':
            target_mode = str(request.data.get('delivery_mode') or '').strip().upper()
            if target_mode not in dict(Restaurant.DeliveryMode.choices):
                return Response({'error': 'نظام التوصيل غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
            new_mode = target_mode
            store.delivery_mode = target_mode
            store.pending_delivery_mode = ''
            store.delivery_mode_request_note = ''
            store.delivery_mode_requested_at = None
            store.delivery_mode_rejection_reason = ''
            store.save(update_fields=[
                'delivery_mode', 'pending_delivery_mode', 'delivery_mode_request_note',
                'delivery_mode_requested_at', 'delivery_mode_rejection_reason',
            ])
            msg = f"تم تحديث نظام التوصيل لمتجر «{store.name}» إلى {store.get_delivery_mode_display()}."
        else:
            return Response({'error': 'إجراء غير صالح (approve / reject / set).'}, status=status.HTTP_400_BAD_REQUEST)

        invalidate_search_cache(restaurant_id=store.id)
        cache.delete('supervisor_stores:ver')

        log_supervisor_action(
            request,
            action_type='SUPERVISOR_DELIVERY_MODE_DECISION',
            target_type='Restaurant',
            target_id=str(store.id),
            target_name=store.name,
            details={'action': action_type, 'from_mode': old_mode, 'to_mode': new_mode, 'reason': reason},
        )
        if store.owner_id:
            publish_centrifugo_event(
                f"orders:merchant_{store.owner_id}",
                "DELIVERY_MODE_DECISION",
                {
                    'restaurant_id': str(store.id),
                    'action': action_type,
                    'delivery_mode': store.delivery_mode,
                    'rejection_reason': store.delivery_mode_rejection_reason,
                    'message': msg,
                },
            )
        publish_centrifugo_event(
            "supervisor:operations",
            "STORE_DELIVERY_MODE_UPDATED",
            {'restaurant_id': str(store.id), 'delivery_mode': store.delivery_mode, 'action': action_type},
        )
        return Response({
            'message': msg,
            'delivery_mode': store.delivery_mode,
            'delivery_mode_display': store.get_delivery_mode_display(),
            'pending_delivery_mode': store.pending_delivery_mode,
        })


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
    """Strictly isolated contract + live radar captains + active/recent trips + settlements for the logged-in AGENCY_MANAGER."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)

        captains = list(
            DriverProfile.objects.filter(agency=agency)
            .select_related('user')
            .order_by('-is_online', '-created_at')
        )
        captain_user_ids = [c.user_id for c in captains]
        telemetry_map = _fetch_redis_driver_telemetry(captain_user_ids)

        active_trips_qs = (
            DeliveryTrip.objects.filter(
                agency=agency,
                status__in=ACTIVE_TRIP_STATUSES,
            )
            .select_related('order', 'order__restaurant', 'order__delivery_address', 'order__customer', 'driver')
            .order_by('delivery_sequence', '-accepted_at', '-offered_at')
        )
        active_trips_by_driver: dict[str, list[dict]] = {}
        active_trips_flat: list[dict] = []
        for t in active_trips_qs:
            brief = _serialize_active_trip_brief(t)
            active_trips_flat.append(brief)
            if t.driver_id:
                active_trips_by_driver.setdefault(str(t.driver_id), []).append(brief)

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
        settlements_qs = (
            AgencySettlement.objects.filter(agency=agency)
            .select_related('agency', 'settled_by', 'reviewed_by')
            .order_by('-created_at')[:40]
        )
        settlements = [_serialize_agency_settlement(s, request=request) for s in settlements_qs]
        has_open_settlement = agency.settlements.filter(status__in=OPEN_AGENCY_SETTLEMENT_STATUSES).exists()
        return Response({
            'agency': _serialize_agency(agency),
            'tracking_channel': f"tracking:agency_{agency.id}",
            'platform_finance': _platform_finance_info(),
            'has_open_settlement': has_open_settlement,
            'captains': [_serialize_driver_brief(c, telemetry_map, active_trips_by_driver) for c in captains],
            'active_trips': active_trips_flat,
            'recent_trips': trips_data,
            'settlements': settlements,
        })


class AgencyPortalPayoutSettingsView(APIView):
    """Agency Manager saves their bank / InstaPay payout account details for withdrawal requests."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)

        payout_details = str(request.data.get('payout_bank_details') or '').strip()[:255]
        agency.payout_bank_details = payout_details
        agency.save(update_fields=['payout_bank_details'])

        log_supervisor_action(
            request,
            'AGENCY_PAYOUT_SETTINGS_UPDATE',
            'fleet_agency',
            str(agency.id),
            agency.name,
            {'agency_id': str(agency.id), 'payout_bank_details': payout_details},
        )
        return Response({
            'message': 'تم حفظ بيانات حساب استلام المستحقات بنجاح.',
            'payout_bank_details': agency.payout_bank_details,
        })


class AgencyPortalRequestSettlementView(APIView):
    """
    Agency Manager submits a single-batch settlement request for ALL completed unsettled trips:
      - If net_amount < 0 (PAYABLE_TO_AGENCY): Withdrawal Request → UNDER_REVIEW until Admin/Ops transfers & uploads proof.
      - If net_amount > 0 (DUE_FROM_AGENCY): COD Remittance Request → requires Rule A4 proof → UNDER_REVIEW until Admin/Ops verifies.
    Atomically locks trips (agency_settlement=settlement) to prevent duplicate requests.
    """
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)

        period_label = (request.data.get('period_label') or f"طلب تسوية {timezone.now().strftime('%Y-%m-%d')}").strip()[:120]
        notes = str(request.data.get('notes') or '').strip()[:500]
        raw_pm = str(request.data.get('payment_method_used') or '').strip().upper()
        payment_reference = str(request.data.get('payment_reference') or '').strip()[:120]
        receipt_file = request.FILES.get('payment_receipt')
        payout_account = str(request.data.get('agency_payout_account') or agency.payout_bank_details or '').strip()[:255]

        with transaction.atomic():
            agency = FleetAgency.objects.select_for_update().get(id=agency.id)
            if agency.settlements.filter(status__in=OPEN_AGENCY_SETTLEMENT_STATUSES).exists():
                return Response(
                    {'error': 'يوجد بالفعل فاتورة تسوية مفتوحة أو طلب سحب قيد المراجعة لمكتبك. يرجى استكماله أو انتظار المراجعة أولاً.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            trips = list(
                DeliveryTrip.objects.select_for_update(of=('self',))
                .filter(
                    agency=agency,
                    status=DeliveryTrip.Status.COMPLETED,
                    is_agency_settled=False,
                    agency_settlement__isnull=True,
                )
                .select_related('order')
            )
            if not trips:
                return Response(
                    {'error': 'لا توجد رحلات مكتملة غير مسوّاة لرفع طلب تسوية أو سحب حالياً.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            payout_due = sum((Decimal(str(t.driver_earnings or '0.00')) for t in trips), Decimal('0.00')).quantize(Decimal('0.01'))
            cod_collected = sum(
                (Decimal(str(t.order.total_amount or '0.00')) for t in trips if t.order.payment_method == Order.PaymentMethod.COD),
                Decimal('0.00'),
            ).quantize(Decimal('0.01'))
            net_amount = (cod_collected - payout_due).quantize(Decimal('0.01'))

            if net_amount < Decimal('0.00'):
                # PAYABLE_TO_AGENCY — Withdrawal Request
                pm_clean = raw_pm or AgencySettlement.PaymentMethod.INSTAPAY
                if pm_clean not in dict(AgencySettlement.PaymentMethod.choices):
                    return Response({'error': 'طريقة استلام المستحقات غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
                if pm_clean != AgencySettlement.PaymentMethod.CASH and not payout_account:
                    return Response(
                        {'error': 'يرجى إدخال بيانات حساب الاستلام (إنستاباي أو الحساب البنكي) لتقديم طلب السحب.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if payout_account and payout_account != agency.payout_bank_details:
                    agency.payout_bank_details = payout_account
                    agency.save(update_fields=['payout_bank_details'])
                settlement = AgencySettlement.objects.create(
                    agency=agency,
                    period_label=period_label,
                    trips_count=len(trips),
                    cod_collected=cod_collected,
                    payout_due=payout_due,
                    adjustments=Decimal('0.00'),
                    net_amount=net_amount,
                    status=AgencySettlement.Status.UNDER_REVIEW,
                    payment_method_used=pm_clean,
                    agency_payout_account=payout_account or 'استلام نقدي (كاش)',
                    initiated_by_agency=True,
                    submitted_at=timezone.now(),
                    notes=notes,
                )
                msg = f'تم رفع طلب سحب مستحقات المكتب ({settlement.invoice_number}) بمبلغ {abs(float(net_amount)):.2f} ج.م بنجاح — قيد المراجعة المالية.'
            elif net_amount > Decimal('0.00'):
                # DUE_FROM_AGENCY — COD Remittance with Rule A4 proof
                pm_clean, proof_err = _validate_agency_payment_proof(raw_pm, payment_reference, receipt_file)
                if proof_err:
                    return Response({'error': proof_err}, status=status.HTTP_400_BAD_REQUEST)
                settlement = AgencySettlement.objects.create(
                    agency=agency,
                    period_label=period_label,
                    trips_count=len(trips),
                    cod_collected=cod_collected,
                    payout_due=payout_due,
                    adjustments=Decimal('0.00'),
                    net_amount=net_amount,
                    status=AgencySettlement.Status.UNDER_REVIEW,
                    payment_method_used=pm_clean,
                    payment_reference=payment_reference,
                    payment_receipt=receipt_file,
                    agency_payout_account=agency.payout_bank_details or '',
                    initiated_by_agency=True,
                    submitted_at=timezone.now(),
                    notes=notes,
                )
                msg = f'تم رفع إيصال سداد العهدة ({settlement.invoice_number}) بمبلغ {float(net_amount):.2f} ج.م بنجاح — قيد المراجعة المالية.'
            else:
                settlement = AgencySettlement.objects.create(
                    agency=agency,
                    period_label=period_label,
                    trips_count=len(trips),
                    cod_collected=cod_collected,
                    payout_due=payout_due,
                    adjustments=Decimal('0.00'),
                    net_amount=Decimal('0.00'),
                    status=AgencySettlement.Status.UNDER_REVIEW,
                    payment_method_used=raw_pm or AgencySettlement.PaymentMethod.CASH,
                    agency_payout_account=agency.payout_bank_details or '',
                    initiated_by_agency=True,
                    submitted_at=timezone.now(),
                    notes=notes,
                )
                msg = f'تم رفع طلب تسوية الدفعة المتعادلة ({settlement.invoice_number}) بنجاح — قيد المراجعة المالية.'

            DeliveryTrip.objects.filter(id__in=[t.id for t in trips]).update(
                agency_settlement=settlement,
            )

        log_supervisor_action(
            request,
            'AGENCY_SETTLEMENT_REQUESTED',
            'fleet_agency',
            str(agency.id),
            agency.name,
            {
                'agency_id': str(agency.id),
                'settlement_id': str(settlement.id),
                'invoice_number': settlement.invoice_number,
                'direction': settlement.direction,
                'trips_count': settlement.trips_count,
                'net_amount': float(settlement.net_amount),
            },
        )
        serialized = _serialize_agency_settlement(settlement, request=request)
        publish_centrifugo_event("supervisor:operations", "AGENCY_SETTLEMENT_SUBMITTED", {
            'agency_id': str(agency.id),
            'agency_name': agency.name,
            'settlement': serialized,
            'message': f"طلب تسوية/سحب جديد من مكتب «{agency.name}» ({settlement.invoice_number})",
        })
        return Response({'message': msg, 'settlement': serialized}, status=status.HTTP_201_CREATED)


class AgencyPortalSubmitPaymentView(APIView):
    """Agency Manager uploads COD payment proof (receipt / reference) for an Admin-issued ISSUED invoice."""
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request, settlement_id):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)

        raw_pm = str(request.data.get('payment_method_used') or '').strip().upper()
        payment_reference = str(request.data.get('payment_reference') or '').strip()[:120]
        receipt_file = request.FILES.get('payment_receipt')
        notes = str(request.data.get('notes') or '').strip()[:500]

        with transaction.atomic():
            settlement = (
                AgencySettlement.objects.select_for_update(of=('self',))
                .select_related('agency')
                .filter(id=settlement_id, agency=agency)
                .first()
            )
            if not settlement:
                return Response({'error': 'فاتورة التسوية غير موجودة أو لا تخص مكتبك.'}, status=status.HTTP_404_NOT_FOUND)
            if settlement.status not in (AgencySettlement.Status.ISSUED, AgencySettlement.Status.PENDING):
                return Response(
                    {'error': f'لا يمكن رفع إيصال لهذه الفاتورة في حالتها الحالية ({settlement.get_status_display()}).'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if settlement.direction == AgencySettlement.Direction.PAYABLE_TO_AGENCY:
                payout_account = str(request.data.get('agency_payout_account') or agency.payout_bank_details or '').strip()[:255]
                pm_clean = raw_pm or AgencySettlement.PaymentMethod.INSTAPAY
                if pm_clean not in dict(AgencySettlement.PaymentMethod.choices):
                    return Response({'error': 'طريقة الاستلام غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
                if pm_clean != AgencySettlement.PaymentMethod.CASH and not payout_account:
                    return Response({'error': 'يرجى إدخال بيانات حساب الاستلام (إنستاباي أو الحساب البنكي).'}, status=status.HTTP_400_BAD_REQUEST)
                settlement.payment_method_used = pm_clean
                settlement.agency_payout_account = payout_account or 'استلام نقدي (كاش)'
            else:
                pm_clean, proof_err = _validate_agency_payment_proof(raw_pm, payment_reference, receipt_file)
                if proof_err:
                    return Response({'error': proof_err}, status=status.HTTP_400_BAD_REQUEST)
                settlement.payment_method_used = pm_clean
                settlement.payment_reference = payment_reference
                if receipt_file:
                    settlement.payment_receipt = receipt_file

            settlement.status = AgencySettlement.Status.UNDER_REVIEW
            settlement.submitted_at = timezone.now()
            settlement.rejection_reason = ''
            if notes:
                settlement.notes = f"{settlement.notes}\n[المكتب] {notes}".strip() if settlement.notes else notes
            settlement.save()

        serialized = _serialize_agency_settlement(settlement, request=request)
        publish_centrifugo_event("supervisor:operations", "AGENCY_SETTLEMENT_SUBMITTED", {
            'agency_id': str(agency.id),
            'agency_name': agency.name,
            'settlement': serialized,
            'message': f"رفع مكتب «{agency.name}» إثبات السداد للفاتورة ({settlement.invoice_number})",
        })
        return Response({
            'message': f'تم إرسال إثبات السداد للفاتورة ({settlement.invoice_number}) للمراجعة المالية بنجاح.',
            'settlement': serialized,
        })


class AgencyPortalReassignTripView(APIView):
    """
    Agency Manager internally reassigns an active trip belonging strictly to THEIR agency
    to another active captain in the SAME agency — strictly BEFORE pickup (ACCEPTED / ARRIVED_AT_STORE / OFFERED).
    Logs an audit record and notifies Supervisor + old & new captains.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, trip_id):
        agency = _get_manager_agency(request.user)
        if not agency:
            return Response({'error': 'لا يوجد مكتب توصيل مفعّل مرتبط بحسابك.'}, status=status.HTTP_403_FORBIDDEN)

        target_profile_id = request.data.get('driver_profile_id')
        reason = str(request.data.get('reason') or '').strip()[:255]
        if not target_profile_id:
            return Response({'error': 'يرجى اختيار الكابتن البديل من مكتبك.'}, status=status.HTTP_400_BAD_REQUEST)

        target_profile = (
            DriverProfile.objects.filter(
                id=target_profile_id,
                agency=agency,
                user__is_active=True,
            )
            .select_related('user')
            .first()
        )
        if not target_profile:
            return Response({'error': 'الكابتن البديل غير موجود أو غير مفعّل في مكتبك.'}, status=status.HTTP_404_NOT_FOUND)
        if target_profile.is_suspended:
            return Response({'error': 'لا يمكن إسناد الرحلة لكابتن موقوف.'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            trip = (
                DeliveryTrip.objects.select_for_update(of=('self',))
                .select_related('order', 'order__restaurant', 'driver', 'batch')
                .filter(id=trip_id, agency=agency)
                .first()
            )
            if not trip:
                return Response({'error': 'الرحلة غير موجودة أو لا تخص مكتبك.'}, status=status.HTTP_404_NOT_FOUND)

            order = trip.order
            if not order or order.status in (Order.Status.DELIVERED, Order.Status.CANCELLED):
                return Response({'error': 'لا يمكن تبديل الكابتن لطلب مكتمل أو ملغى.'}, status=status.HTTP_400_BAD_REQUEST)

            # Strict Pre-Pickup guard
            if trip.status not in PRE_PICKUP_TRIP_STATUSES or order.status == Order.Status.ON_THE_WAY:
                return Response(
                    {'error': 'لا يمكن تبديل الكابتن بعد استلام الطلب من المتجر — يرجى التواصل مع المشرف للتدخل.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            old_driver = trip.driver
            if old_driver and old_driver.id == target_profile.user_id:
                return Response({'error': 'الرحلة مسندة بالفعل لهذا الكابتن.'}, status=status.HTTP_400_BAD_REQUEST)

            old_batch_id = trip.batch_id
            trip.driver = target_profile.user
            trip.status = DeliveryTrip.Status.ACCEPTED
            trip.accepted_at = timezone.now()
            trip.batch = None
            trip.pickup_sequence = 1
            trip.delivery_sequence = 1
            trip.save(update_fields=['driver', 'status', 'accepted_at', 'batch', 'pickup_sequence', 'delivery_sequence'])

            if old_batch_id:
                update_batch_status_if_complete(old_batch_id)
            if old_driver:
                sync_driver_busy_flag(old_driver)
            sync_driver_busy_flag(target_profile.user)

        if old_driver:
            invalidate_driver_active_trips_cache(old_driver.id)
        invalidate_driver_active_trips_cache(target_profile.user_id)

        new_driver_name = target_profile.user.get_full_name() or target_profile.user.username
        old_driver_name = (old_driver.get_full_name() or old_driver.username) if old_driver else ''

        log_supervisor_action(
            request,
            action_type='AGENCY_REASSIGN_TRIP',
            target_type='DeliveryTrip',
            target_id=str(trip.id),
            target_name=f"#{order.order_number}",
            details={
                'agency_id': str(agency.id),
                'agency_name': agency.name,
                'order_id': str(order.id),
                'order_number': order.order_number,
                'old_driver_id': str(old_driver.id) if old_driver else None,
                'old_driver_name': old_driver_name,
                'new_driver_id': str(target_profile.user_id),
                'new_driver_name': new_driver_name,
                'reason': reason,
            },
        )

        # Notify old driver, new driver, order, merchant, agency radar, and supervisor
        if old_driver:
            re_payload = {
                'trip_id': str(trip.id),
                'order_id': str(order.id),
                'order_number': order.order_number,
                'message': f"قام مدير مكتب «{agency.name}» بنقل الطلب #{order.order_number} لكابتن آخر.",
            }
            publish_centrifugo_event(f"orders:driver_{old_driver.id}", "TRIP_REASSIGNED", re_payload)
            publish_centrifugo_event(f"driver_{old_driver.id}", "TRIP_REASSIGNED", re_payload)

        new_payload = {
            'trip_id': str(trip.id),
            'order_id': str(order.id),
            'order_number': order.order_number,
            'restaurant_name': order.restaurant.name if order.restaurant else '',
            'message': f"أسند مدير مكتب «{agency.name}» الطلب #{order.order_number} إليك.",
        }
        publish_centrifugo_event(f"orders:driver_{target_profile.user_id}", "NEW_ASSIGNED_TRIP", new_payload)
        publish_centrifugo_event(f"driver_{target_profile.user_id}", "assigned_trip", new_payload)

        assign_notice = {
            'trip_id': str(trip.id),
            'order_id': str(order.id),
            'order_number': order.order_number,
            'driver_id': str(target_profile.user_id),
            'driver_name': new_driver_name,
            'agency_id': str(agency.id),
            'agency_name': agency.name,
            'reassigned_by_agency': True,
        }
        publish_centrifugo_event(f"orders:order_{order.id}", "DRIVER_ASSIGNED", assign_notice)
        if order.restaurant and order.restaurant.owner_id:
            publish_centrifugo_event(f"orders:merchant_{order.restaurant.owner_id}", "DRIVER_ASSIGNED", assign_notice)
        publish_centrifugo_event("supervisor:operations", "AGENCY_TRIP_REASSIGNED", assign_notice)
        publish_centrifugo_event(f"tracking:agency_{agency.id}", "FLEET_TRIP_UPDATED", assign_notice)

        return Response({
            'message': f"تم تبديل الكابتن للطلب #{order.order_number} إلى «{new_driver_name}» وإشعار المشرف بنجاح.",
            'trip': _serialize_active_trip_brief(trip),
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
        invalidate_driver_fleet_scope_cache(user.id)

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
        invalidate_driver_fleet_scope_cache(profile.user_id)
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
    """Manage Store Captains (live tracking radar + multi-order SMART_BATCH dispatch tied strictly to STORE_OWN_FLEET)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك.'}, status=status.HTTP_404_NOT_FOUND)
        captains = list(
            DriverProfile.objects.filter(own_fleet_restaurant=restaurant)
            .select_related('user')
            .order_by('-is_online', '-created_at')
        )
        captain_user_ids = [c.user_id for c in captains]
        profile_by_user_id = {str(c.user_id): str(c.id) for c in captains}
        telemetry_map = _fetch_redis_driver_telemetry(captain_user_ids)

        active_orders = list(
            Order.objects.filter(
                restaurant=restaurant,
                is_platform_overflow=False,
                status__in=(
                    Order.Status.CONFIRMED,
                    Order.Status.PREPARING,
                    Order.Status.READY_FOR_PICKUP,
                    Order.Status.ON_THE_WAY,
                ),
            )
            .select_related('delivery_trip', 'delivery_trip__driver', 'delivery_address', 'customer')
            .order_by('-created_at')[:50]
        )

        active_trips_by_driver: dict[str, list[dict]] = {}
        orders_brief = []
        for o in active_orders:
            trip = getattr(o, 'delivery_trip', None)
            has_driver = bool(
                trip
                and trip.driver_id
                and trip.status not in (DeliveryTrip.Status.CANCELLED, DeliveryTrip.Status.COMPLETED)
            )
            if has_driver:
                t_brief = _serialize_active_trip_brief(trip)
                active_trips_by_driver.setdefault(str(trip.driver_id), []).append(t_brief)

            addr = getattr(o, 'delivery_address', None)
            cust = getattr(o, 'customer', None)
            addr_text = ''
            if addr:
                parts = [
                    getattr(addr, 'title', '') or '',
                    getattr(addr, 'address_line', '') or getattr(addr, 'street', '') or '',
                ]
                addr_text = ' - '.join([p for p in parts if p]).strip()
            is_picked_up = bool(
                (trip and trip.status in POST_PICKUP_TRIP_STATUSES)
                or o.status == Order.Status.ON_THE_WAY
            )
            orders_brief.append({
                'id': str(o.id),
                'order_number': o.order_number,
                'status': o.status,
                'status_display': o.get_status_display(),
                'payment_method': o.payment_method,
                'total_amount': float(o.total_amount or 0),
                'customer_name': (cust.get_full_name() or cust.username) if cust else '',
                'customer_phone': (getattr(cust, 'phone_number', '') or '') if cust else '',
                'delivery_address_text': addr_text,
                'dropoff_lat': float(addr.latitude) if (addr and addr.latitude is not None) else None,
                'dropoff_lng': float(addr.longitude) if (addr and addr.longitude is not None) else None,
                'trip_id': str(trip.id) if (trip and has_driver) else None,
                'trip_status': trip.status if (trip and has_driver) else None,
                'trip_status_display': trip.get_status_display() if (trip and has_driver) else '',
                'assigned_driver_id': str(trip.driver_id) if has_driver else None,
                'assigned_driver_profile_id': profile_by_user_id.get(str(trip.driver_id)) if has_driver else None,
                'assigned_driver_name': (
                    (trip.driver.get_full_name() or trip.driver.username) if has_driver else ''
                ),
                'delivery_sequence': int(trip.delivery_sequence or 1) if has_driver else None,
                'batch_id': str(trip.batch_id) if (has_driver and trip.batch_id) else None,
                'is_picked_up': is_picked_up,
                'created_at': o.created_at.isoformat() if o.created_at else None,
            })

        return Response({
            'delivery_mode': restaurant.delivery_mode,
            'own_fleet_customer_pricing_mode': restaurant.own_fleet_customer_pricing_mode,
            'own_fleet_driver_payout_mode': restaurant.own_fleet_driver_payout_mode,
            'own_fleet_driver_fixed_payout': float(restaurant.own_fleet_driver_fixed_payout or 0),
            'max_orders_per_captain': OWN_FLEET_MAX_ORDERS_PER_CAPTAIN,
            'tracking_channel': f"tracking:store_{restaurant.id}",
            'store': {
                'id': str(restaurant.id),
                'name': restaurant.name,
                'latitude': float(restaurant.latitude) if restaurant.latitude is not None else None,
                'longitude': float(restaurant.longitude) if restaurant.longitude is not None else None,
            },
            'captains': [_serialize_driver_brief(c, telemetry_map, active_trips_by_driver) for c in captains],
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
        invalidate_driver_fleet_scope_cache(user.id)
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
        invalidate_driver_fleet_scope_cache(profile.user_id)
        return Response({'message': 'تم فصل الكابتن عن أسطول متجرك.'})


def _sync_own_fleet_driver_state(driver_user):
    """Recalculates busy flag & optimizes remaining SMART_BATCH stop sequence for a store captain."""
    if not driver_user:
        return
    remaining = list(
        DeliveryTrip.objects.filter(
            driver=driver_user,
            status__in=ACTIVE_TRIP_STATUSES,
        )
        .select_related('order', 'order__restaurant', 'order__delivery_address', 'batch')
        .order_by('delivery_sequence', 'accepted_at', 'offered_at')
    )
    if len(remaining) >= 2:
        seq = build_optimized_stop_sequence([t.order for t in remaining if t.order])
        seq_map = {str(item['order'].id): item for item in seq}
        for t in remaining:
            s = seq_map.get(str(t.order_id))
            if s:
                t.pickup_sequence = s['pickup_sequence']
                t.delivery_sequence = s['delivery_sequence']
                t.save(update_fields=['pickup_sequence', 'delivery_sequence'])
    elif len(remaining) == 1:
        t0 = remaining[0]
        if t0.delivery_sequence != 1 or t0.pickup_sequence != 1:
            t0.pickup_sequence = 1
            t0.delivery_sequence = 1
            t0.save(update_fields=['pickup_sequence', 'delivery_sequence'])

    prof = getattr(driver_user, 'driver_profile', None)
    if prof is not None:
        should_be_busy = len(remaining) > 0
        if prof.is_busy != should_be_busy:
            prof.is_busy = should_be_busy
            prof.save(update_fields=['is_busy'])
    invalidate_driver_active_trips_cache(driver_user.id)


def _assign_own_fleet_orders(request, restaurant, order_ids: list, driver_profile_id, force_after_pickup: bool = False, reason: str = ''):
    """
    Core handler for single or multi-order (SMART_BATCH up to 5) assignment & reassignment
    for STORE_OWN_FLEET merchants. Supports post-pickup reassignment with explicit confirmation.
    """
    if not restaurant or restaurant.delivery_mode != Restaurant.DeliveryMode.STORE_OWN_FLEET:
        return Response({'error': 'هذه الميزة متاحة فقط لمتاجر الأسطول الخاص.'}, status=status.HTTP_400_BAD_REQUEST)

    clean_ids = []
    for oid in (order_ids or []):
        s = str(oid or '').strip()
        if s and s not in clean_ids:
            clean_ids.append(s)
    if not clean_ids:
        return Response({'error': 'يرجى تحديد طلب واحد على الأقل.'}, status=status.HTTP_400_BAD_REQUEST)
    if len(clean_ids) > OWN_FLEET_MAX_ORDERS_PER_CAPTAIN:
        return Response(
            {'error': f'الحد الأقصى للتحميل في المرة الواحدة هو {OWN_FLEET_MAX_ORDERS_PER_CAPTAIN} طلبات.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    profile = (
        DriverProfile.objects.filter(
            id=driver_profile_id,
            own_fleet_restaurant=restaurant,
            user__is_active=True,
        )
        .select_related('user')
        .first()
    )
    if not profile:
        return Response({'error': 'الكابتن غير موجود أو غير مفعّل في أسطول متجرك.'}, status=status.HTTP_404_NOT_FOUND)
    if profile.is_suspended:
        return Response({'error': 'لا يمكن إسناد الطلبات لكابتن موقوف.'}, status=status.HTTP_400_BAD_REQUEST)

    displaced_notices: list[tuple[User, Order, DeliveryTrip]] = []
    assigned_trips: list[DeliveryTrip] = []
    old_batch_ids: set = set()
    affected_old_drivers: dict[str, User] = {}
    had_reassignment = False
    had_after_pickup = False

    with transaction.atomic():
        orders = list(
            Order.objects.select_for_update(of=('self',))
            .select_related('restaurant', 'delivery_address', 'delivery_trip', 'delivery_trip__driver')
            .filter(id__in=clean_ids, restaurant=restaurant, is_platform_overflow=False)
        )
        if len(orders) != len(clean_ids):
            return Response(
                {'error': 'بعض الطلبات المحددة غير موجودة أو محوّلة بالفعل لأسطول ناولني.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        picked_up_requiring_confirm = []
        for o in orders:
            if o.status in (Order.Status.DELIVERED, Order.Status.CANCELLED):
                return Response(
                    {'error': f'لا يمكن إسناد أو تبديل الطلب #{o.order_number} لأنه مكتمل أو ملغى.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            existing_trip = getattr(o, 'delivery_trip', None)
            is_different_driver = bool(
                existing_trip
                and existing_trip.driver_id
                and existing_trip.driver_id != profile.user_id
                and existing_trip.status not in (DeliveryTrip.Status.CANCELLED, DeliveryTrip.Status.COMPLETED)
            )
            is_picked_up = bool(
                (existing_trip and existing_trip.status in POST_PICKUP_TRIP_STATUSES)
                or o.status == Order.Status.ON_THE_WAY
            )
            if is_different_driver and is_picked_up:
                picked_up_requiring_confirm.append({
                    'id': str(o.id),
                    'order_number': o.order_number,
                    'current_driver_name': (
                        existing_trip.driver.get_full_name() or existing_trip.driver.username
                        if existing_trip and existing_trip.driver else ''
                    ),
                })

        if picked_up_requiring_confirm and not force_after_pickup:
            return Response(
                {
                    'error': 'بعض الطلبات تم استلامها بالفعل وفي الطريق (ON_THE_WAY) — يرجى تأكيد التبديل يدوياً.',
                    'requires_confirmation': True,
                    'picked_up_orders': picked_up_requiring_confirm,
                },
                status=status.HTTP_409_CONFLICT,
            )

        # Enforce max 5 active orders per own-fleet captain (excluding orders already on this captain)
        existing_target_trips = list(
            DeliveryTrip.objects.filter(
                driver=profile.user,
                status__in=ACTIVE_TRIP_STATUSES,
            )
            .exclude(order_id__in=[o.id for o in orders])
            .select_related('order', 'order__restaurant', 'order__delivery_address', 'batch')
        )
        projected_total = len(existing_target_trips) + len(orders)
        if projected_total > OWN_FLEET_MAX_ORDERS_PER_CAPTAIN:
            return Response(
                {
                    'error': f'الحد الأقصى لكابتن المتجر هو {OWN_FLEET_MAX_ORDERS_PER_CAPTAIN} طلبات نشطة معاً (يحمل حالياً {len(existing_target_trips)}).',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        batch_obj = None
        if projected_total >= 2:
            for et in existing_target_trips:
                if et.batch_id and et.batch and et.batch.status == DeliveryBatch.Status.ACTIVE:
                    batch_obj = et.batch
                    break
            if batch_obj is None:
                batch_obj = DeliveryBatch.objects.create(
                    driver=profile.user,
                    status=DeliveryBatch.Status.ACTIVE,
                    created_by=request.user,
                    is_manual=True,
                )
            for et in existing_target_trips:
                if et.batch_id != batch_obj.id:
                    et.batch = batch_obj
                    et.save(update_fields=['batch'])

        for o in orders:
            existing_trip = getattr(o, 'delivery_trip', None)
            old_driver = None
            was_picked_up = False
            if existing_trip:
                if existing_trip.driver_id and existing_trip.driver_id != profile.user_id:
                    old_driver = existing_trip.driver
                    had_reassignment = True
                    affected_old_drivers[str(old_driver.id)] = old_driver
                if existing_trip.batch_id and (batch_obj is None or existing_trip.batch_id != batch_obj.id):
                    old_batch_ids.add(existing_trip.batch_id)
                was_picked_up = (
                    existing_trip.status in POST_PICKUP_TRIP_STATUSES
                    or o.status == Order.Status.ON_THE_WAY
                )
                if was_picked_up and old_driver:
                    had_after_pickup = True

            next_status = (
                DeliveryTrip.Status.PICKED_UP
                if (was_picked_up and force_after_pickup)
                else DeliveryTrip.Status.ACCEPTED
            )
            trip, _ = DeliveryTrip.objects.update_or_create(
                order=o,
                defaults={
                    'driver': profile.user,
                    'status': next_status,
                    'driver_earnings': Decimal('0.00'),
                    'accepted_at': timezone.now(),
                    'batch': batch_obj,
                },
            )
            assigned_trips.append(trip)
            if old_driver:
                displaced_notices.append((old_driver, o, trip))

        # Optimize SMART_BATCH stop sequence for target driver
        all_target_trips = existing_target_trips + assigned_trips
        if len(all_target_trips) >= 2:
            seq = build_optimized_stop_sequence([t.order for t in all_target_trips if t.order])
            seq_map = {str(item['order'].id): item for item in seq}
            for t in all_target_trips:
                s = seq_map.get(str(t.order_id))
                if s:
                    t.pickup_sequence = s['pickup_sequence']
                    t.delivery_sequence = s['delivery_sequence']
                    t.save(update_fields=['pickup_sequence', 'delivery_sequence'])
        elif len(all_target_trips) == 1:
            t0 = all_target_trips[0]
            t0.pickup_sequence = 1
            t0.delivery_sequence = 1
            t0.save(update_fields=['pickup_sequence', 'delivery_sequence'])

        for bid in old_batch_ids:
            update_batch_status_if_complete(bid)

        profile.is_busy = True
        profile.save(update_fields=['is_busy'])

    # Post-commit sync + notifications + audit
    for old_drv in affected_old_drivers.values():
        _sync_own_fleet_driver_state(old_drv)
    invalidate_driver_active_trips_cache(profile.user_id)

    driver_name = profile.user.get_full_name() or profile.user.username

    if had_reassignment or had_after_pickup:
        log_supervisor_action(
            request,
            action_type='MERCHANT_OWN_FLEET_REASSIGN',
            target_type='Restaurant',
            target_id=str(restaurant.id),
            target_name=restaurant.name,
            details={
                'order_ids': [str(o.id) for o in orders],
                'order_numbers': [o.order_number for o in orders],
                'new_driver_id': str(profile.user_id),
                'new_driver_name': driver_name,
                'after_pickup': had_after_pickup,
                'reason': reason,
                'batch_id': str(batch_obj.id) if batch_obj else None,
            },
        )

    for old_drv, o, _ in displaced_notices:
        re_payload = {
            'order_id': str(o.id),
            'order_number': o.order_number,
            'message': f'قام متجر «{restaurant.name}» بنقل الطلب #{o.order_number} لكابتن آخر.',
        }
        publish_centrifugo_event(f'orders:driver_{old_drv.id}', 'TRIP_REASSIGNED', re_payload)
        publish_centrifugo_event(f'driver_{old_drv.id}', 'TRIP_REASSIGNED', re_payload)

    for t in assigned_trips:
        o = t.order
        assign_payload = {
            'trip_id': str(t.id),
            'order_id': str(o.id),
            'order_number': o.order_number,
            'driver_id': str(profile.user_id),
            'driver_name': driver_name,
            'delivery_sequence': t.delivery_sequence,
            'batch_id': str(batch_obj.id) if batch_obj else None,
            'message': f'تم إسناد طلب متجرك #{o.order_number} إليك.',
        }
        publish_centrifugo_event(f'orders:driver_{profile.user_id}', 'NEW_ASSIGNED_TRIP', assign_payload)
        publish_centrifugo_event(f'driver_{profile.user_id}', 'assigned_trip', assign_payload)
        publish_centrifugo_event(f'orders:order_{o.id}', 'DRIVER_ASSIGNED', assign_payload)

    publish_centrifugo_event(f'tracking:store_{restaurant.id}', 'FLEET_DISPATCH_UPDATED', {
        'restaurant_id': str(restaurant.id),
        'driver_id': str(profile.user_id),
        'order_ids': [str(o.id) for o in orders],
        'batch_id': str(batch_obj.id) if batch_obj else None,
    })

    if len(orders) == 1:
        msg = f'تم إسناد الطلب #{orders[0].order_number} إلى الكابتن {driver_name}.'
    else:
        msg = f'تم تجميع وإسناد {len(orders)} طلبات إلى الكابتن {driver_name} مع ترتيب المسار تلقائياً.'
    return Response({
        'message': msg,
        'trip_id': str(assigned_trips[0].id),
        'trip_ids': [str(t.id) for t in assigned_trips],
        'batch_id': str(batch_obj.id) if batch_obj else None,
        'total_active_on_captain': len(all_target_trips),
        'warning': 'تنبيه: الكابتن يحمل أكثر من 3 طلبات حالياً.' if len(all_target_trips) > 3 else None,
    })


class MerchantAssignOwnCaptainView(APIView):
    """Assigns or reassigns a single STORE_OWN_FLEET order to one of the restaurant's own captains."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, id):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        return _assign_own_fleet_orders(
            request=request,
            restaurant=restaurant,
            order_ids=[id],
            driver_profile_id=request.data.get('driver_profile_id'),
            force_after_pickup=bool(request.data.get('force_after_pickup', False)),
            reason=str(request.data.get('reason') or '').strip()[:255],
        )


class MerchantBatchAssignOwnFleetView(APIView):
    """Multi-Order SMART_BATCH assign/reassign (up to 5 orders) for STORE_OWN_FLEET restaurants."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        order_ids = request.data.get('order_ids') or []
        if not isinstance(order_ids, list):
            return Response({'error': 'order_ids يجب أن يكون قائمة طلبات.'}, status=status.HTTP_400_BAD_REQUEST)
        return _assign_own_fleet_orders(
            request=request,
            restaurant=restaurant,
            order_ids=order_ids,
            driver_profile_id=request.data.get('driver_profile_id'),
            force_after_pickup=bool(request.data.get('force_after_pickup', False)),
            reason=str(request.data.get('reason') or '').strip()[:255],
        )


class MerchantUnassignOwnCaptainView(APIView):
    """Unassigns an own-fleet order from its captain (with post-pickup confirmation guard)."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, id):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant or restaurant.delivery_mode != Restaurant.DeliveryMode.STORE_OWN_FLEET:
            return Response({'error': 'هذه الميزة متاحة فقط لمتاجر الأسطول الخاص.'}, status=status.HTTP_400_BAD_REQUEST)

        force_after_pickup = bool(request.data.get('force_after_pickup', False))
        reason = str(request.data.get('reason') or '').strip()[:255]

        with transaction.atomic():
            order = (
                Order.objects.select_for_update(of=('self',))
                .select_related('delivery_trip', 'delivery_trip__driver')
                .filter(id=id, restaurant=restaurant, is_platform_overflow=False)
                .first()
            )
            if not order:
                return Response({'error': 'الطلب غير موجود أو محول لأسطول ناولني.'}, status=status.HTTP_404_NOT_FOUND)
            if order.status in (Order.Status.DELIVERED, Order.Status.CANCELLED):
                return Response({'error': 'لا يمكن سحب طلب مكتمل أو ملغى.'}, status=status.HTTP_400_BAD_REQUEST)

            trip = getattr(order, 'delivery_trip', None)
            if not trip or not trip.driver_id:
                return Response({'error': 'هذا الطلب غير مسند لأي كابتن حالياً.'}, status=status.HTTP_400_BAD_REQUEST)

            is_picked_up = (
                trip.status in POST_PICKUP_TRIP_STATUSES
                or order.status == Order.Status.ON_THE_WAY
            )
            if is_picked_up and not force_after_pickup:
                return Response(
                    {
                        'error': 'الكابتن استلم الطلب بالفعل (ON_THE_WAY) — يرجى تأكيد السحب يدوياً.',
                        'requires_confirmation': True,
                        'order_number': order.order_number,
                    },
                    status=status.HTTP_409_CONFLICT,
                )

            old_driver = trip.driver
            old_batch_id = trip.batch_id
            trip.driver = None
            trip.batch = None
            trip.status = DeliveryTrip.Status.MANUAL_DISPATCH_REQUIRED
            trip.accepted_at = None
            trip.picked_up_at = None
            trip.pickup_sequence = 1
            trip.delivery_sequence = 1
            trip.save(update_fields=[
                'driver', 'batch', 'status', 'accepted_at', 'picked_up_at', 'pickup_sequence', 'delivery_sequence'
            ])

            if is_picked_up and order.status == Order.Status.ON_THE_WAY:
                order.status = Order.Status.READY_FOR_PICKUP
                order.save(update_fields=['status', 'updated_at'])

            if old_batch_id:
                update_batch_status_if_complete(old_batch_id)

        _sync_own_fleet_driver_state(old_driver)

        log_supervisor_action(
            request,
            action_type='MERCHANT_OWN_FLEET_UNASSIGN',
            target_type='Order',
            target_id=str(order.id),
            target_name=f"#{order.order_number}",
            details={
                'restaurant_id': str(restaurant.id),
                'old_driver_id': str(old_driver.id),
                'old_driver_name': old_driver.get_full_name() or old_driver.username,
                'after_pickup': is_picked_up,
                'reason': reason,
            },
        )

        un_payload = {
            'order_id': str(order.id),
            'order_number': order.order_number,
            'message': f'قام متجر «{restaurant.name}» بسحب الطلب #{order.order_number} من قائمتك.',
        }
        publish_centrifugo_event(f'orders:driver_{old_driver.id}', 'TRIP_UNASSIGNED', un_payload)
        publish_centrifugo_event(f'driver_{old_driver.id}', 'TRIP_UNASSIGNED', un_payload)
        publish_centrifugo_event(f'tracking:store_{restaurant.id}', 'FLEET_DISPATCH_UPDATED', {
            'restaurant_id': str(restaurant.id),
            'order_id': str(order.id),
            'unassigned': True,
        })

        return Response({'message': f'تم سحب الطلب #{order.order_number} وإعادته لقائمة الانتظار بنجاح.'})

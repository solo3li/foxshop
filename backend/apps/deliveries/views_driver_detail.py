from datetime import timedelta
from decimal import Decimal
from django.core.cache import cache
from django.db.models import Avg, Count, Q, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from core.image_utils import build_imgproxy_url
from apps.accounts.models import PlatformSetting
from apps.deliveries.models import (
    DeliveryOffer,
    DeliveryTrip,
    DeliveryTripAssistant,
    DeliveryZone,
    DriverCashSettlement,
    DriverPayoutRequest,
    DriverProfile,
    SupervisorActionLog,
)
from apps.deliveries.views_ops import (
    IsOpsManagerOrAdmin,
    IsSupervisorOrAbove,
    _build_receipt_url,
    log_supervisor_action,
)
from apps.orders.models import OrderReturn
from apps.payments.models import Transaction, Wallet
from apps.support.models import SupportTicket

ACTIVE_TRIP_STATUSES = (
    DeliveryTrip.Status.ACCEPTED,
    DeliveryTrip.Status.ARRIVED_AT_STORE,
    DeliveryTrip.Status.PICKED_UP,
    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
)


def _resolve_driver_profile(driver_id: str):
    """Resolve DriverProfile by int profile ID or User UUID."""
    profile = None
    if str(driver_id).isdigit():
        profile = (
            DriverProfile.objects.select_related('user', 'zone')
            .filter(id=int(driver_id))
            .first()
        )
    if not profile:
        profile = (
            DriverProfile.objects.select_related('user', 'zone')
            .filter(user_id=driver_id)
            .first()
        )
    return profile


def _parse_days(raw_days: str | None) -> tuple[str, object]:
    val = str(raw_days or '30').strip().lower()
    if val == 'all':
        return 'all', None
    try:
        days = int(val)
    except (ValueError, TypeError):
        days = 30
    days = max(1, min(days, 365))
    today_start = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    period_start = today_start if days == 1 else today_start - timedelta(days=days - 1)
    return str(days), period_start


def _media_url(field, request, width=700, height=700):
    if not field:
        return None
    try:
        url = field.url
    except Exception:
        return None
    if not url:
        return None
    if request and not url.startswith(('http://', 'https://')):
        url = request.build_absolute_uri(url)
    return build_imgproxy_url(url, request=request, width=width, height=height, quality=78) or url


def _compute_avg_minutes(trips_qs) -> tuple[float | None, float | None]:
    """Compute average pickup and total delivery times in minutes for completed trips."""
    pickup_mins = []
    delivery_mins = []
    for t in trips_qs.filter(status=DeliveryTrip.Status.COMPLETED).values(
        'accepted_at', 'picked_up_at', 'completed_at'
    )[:250]:
        acc = t['accepted_at']
        pu = t['picked_up_at']
        comp = t['completed_at']
        if acc and pu and pu >= acc:
            pickup_mins.append((pu - acc).total_seconds() / 60.0)
        if acc and comp and comp >= acc:
            delivery_mins.append((comp - acc).total_seconds() / 60.0)
    avg_pu = round(sum(pickup_mins) / len(pickup_mins), 1) if pickup_mins else None
    avg_del = round(sum(delivery_mins) / len(delivery_mins), 1) if delivery_mins else None
    return avg_pu, avg_del


class SupervisorDriverDetailView(APIView):
    """Comprehensive driver profile: KPIs, offer acceptance, trips + POD, wallet/cash, returns, tickets, audit log."""

    permission_classes = [IsSupervisorOrAbove]

    def get(self, request, driver_id):
        profile = _resolve_driver_profile(driver_id)
        if not profile:
            return Response({'error': 'الكابتن غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        user = profile.user
        from apps.deliveries.suspension_service import auto_lift_expired_suspension
        if auto_lift_expired_suspension(profile):
            user.refresh_from_db()
            profile.refresh_from_db()
        days_label, period_start = _parse_days(request.query_params.get('days'))
        trip_status = str(request.query_params.get('trip_status', 'ALL') or 'ALL').strip().upper()

        settings = PlatformSetting.get_settings()
        cod_ceiling = float(settings.cod_max_ceiling or Decimal('500.00'))
        cash_in_hand = float(profile.cash_in_hand or Decimal('0.00'))

        # Work mode resolution (consistent with Roster view)
        active_return = (
            OrderReturn.objects.filter(
                driver=user,
                status__in=[OrderReturn.Status.ASSIGNED, OrderReturn.Status.PICKED_UP_FROM_CUSTOMER],
            )
            .select_related('order')
            .first()
        )
        has_active_trip = DeliveryTrip.objects.filter(
            driver=user, status__in=ACTIVE_TRIP_STATUSES
        ).exists()
        if active_return:
            work_mode = 'RETURNING_ORDER'
        elif profile.is_settling_custody:
            work_mode = 'SETTLING_CUSTODY'
        elif has_active_trip or profile.is_busy:
            work_mode = 'DELIVERING_ORDER'
        elif profile.is_online:
            work_mode = 'AVAILABLE'
        else:
            work_mode = 'OFFLINE'

        # 1. Trips & Time KPIs
        trips_base = DeliveryTrip.objects.filter(driver=user)
        if period_start is not None:
            trips_period = trips_base.filter(offered_at__gte=period_start)
        else:
            trips_period = trips_base

        trips_agg = trips_period.aggregate(
            total_trips=Count('id'),
            completed_trips=Count('id', filter=Q(status=DeliveryTrip.Status.COMPLETED)),
            active_trips=Count('id', filter=Q(status__in=ACTIVE_TRIP_STATUSES)),
            cancelled_trips=Count('id', filter=Q(status=DeliveryTrip.Status.CANCELLED)),
            total_distance_km=Sum('distance_km', filter=Q(status=DeliveryTrip.Status.COMPLETED)),
            total_earnings=Sum('driver_earnings', filter=Q(status=DeliveryTrip.Status.COMPLETED)),
            cod_collected_period=Sum(
                'order__total_amount',
                filter=Q(status=DeliveryTrip.Status.COMPLETED, order__payment_method='COD'),
            ),
        )
        avg_pickup_min, avg_delivery_min = _compute_avg_minutes(trips_period)

        # 2. Offers Discipline KPIs
        offers_qs = DeliveryOffer.objects.filter(driver=user)
        if period_start is not None:
            offers_qs = offers_qs.filter(offered_at__gte=period_start)
        offers_agg = offers_qs.aggregate(
            total_offers=Count('id'),
            accepted=Count('id', filter=Q(status=DeliveryOffer.Status.ACCEPTED)),
            rejected=Count('id', filter=Q(status=DeliveryOffer.Status.REJECTED)),
            timed_out=Count('id', filter=Q(status=DeliveryOffer.Status.TIMED_OUT)),
            expired=Count('id', filter=Q(status=DeliveryOffer.Status.EXPIRED)),
            pending=Count('id', filter=Q(status=DeliveryOffer.Status.PENDING)),
            avg_response_sec=Avg('response_time_seconds', filter=Q(response_time_seconds__isnull=False)),
        )
        accepted_offers = int(offers_agg['accepted'] or 0)
        rejected_offers = int(offers_agg['rejected'] or 0)
        timed_out_offers = int(offers_agg['timed_out'] or 0)
        decided_offers = accepted_offers + rejected_offers + timed_out_offers
        acceptance_rate = round((accepted_offers / decided_offers) * 100, 1) if decided_offers > 0 else 100.0

        # 3. Assistant assignments
        asst_qs = DeliveryTripAssistant.objects.filter(driver=user).select_related(
            'trip__order', 'trip__order__restaurant'
        )
        if period_start is not None:
            asst_period = asst_qs.filter(accepted_at__gte=period_start)
        else:
            asst_period = asst_qs
        asst_agg = asst_period.aggregate(
            total_asst=Count('id'),
            completed_asst=Count('id', filter=Q(status=DeliveryTripAssistant.Status.DELIVERED)),
            asst_earnings=Sum('assistant_fee', filter=Q(status=DeliveryTripAssistant.Status.DELIVERED)),
        )

        # 4. Wallet & Financial Summaries
        wallet = Wallet.objects.filter(user=user).first()
        wallet_balance = float(wallet.balance) if wallet else 0.0
        wallet_currency = wallet.currency if wallet else 'EGP'

        settlements_qs = DriverCashSettlement.objects.filter(driver=user).select_related(
            'supervisor', 'approved_by'
        ).order_by('-created_at')
        settlements_period = settlements_qs.filter(created_at__gte=period_start) if period_start is not None else settlements_qs
        settle_agg = settlements_period.aggregate(
            approved_total=Sum('amount', filter=Q(status=DriverCashSettlement.Status.APPROVED)),
            pending_count=Count('id', filter=Q(status=DriverCashSettlement.Status.PENDING_APPROVAL)),
            pending_total=Sum('amount', filter=Q(status=DriverCashSettlement.Status.PENDING_APPROVAL)),
        )

        payouts_qs = DriverPayoutRequest.objects.filter(driver=user).select_related(
            'reviewed_by'
        ).order_by('-created_at')
        payouts_agg = payouts_qs.aggregate(
            approved_total=Sum('amount', filter=Q(status=DriverPayoutRequest.Status.APPROVED)),
            pending_count=Count('id', filter=Q(status=DriverPayoutRequest.Status.PENDING)),
            pending_total=Sum('amount', filter=Q(status=DriverPayoutRequest.Status.PENDING)),
        )

        # 5. Detailed Lists
        trips_list_qs = trips_period.select_related(
            'order', 'order__restaurant', 'order__customer'
        ).order_by('-offered_at')
        if trip_status and trip_status != 'ALL':
            if trip_status == 'ACTIVE':
                trips_list_qs = trips_list_qs.filter(status__in=ACTIVE_TRIP_STATUSES)
            else:
                trips_list_qs = trips_list_qs.filter(status=trip_status)

        trips_data = []
        for t in trips_list_qs[:40]:
            ord_obj = t.order
            cust = ord_obj.customer if ord_obj else None
            trips_data.append({
                'id': str(t.id),
                'order_id': str(ord_obj.id) if ord_obj else None,
                'order_number': ord_obj.order_number if ord_obj else '—',
                'restaurant_name': ord_obj.restaurant.name if (ord_obj and ord_obj.restaurant) else '—',
                'customer_name': (cust.get_full_name() or cust.username) if cust else 'عميل',
                'payment_method': ord_obj.payment_method if ord_obj else '',
                'order_total': float(ord_obj.total_amount or 0) if ord_obj else 0.0,
                'driver_earnings': float(t.driver_earnings or 0),
                'distance_km': round(float(t.distance_km or 0), 2),
                'status': t.status,
                'status_display': t.get_status_display(),
                'delivery_otp': t.delivery_otp,
                'offered_at': t.offered_at.isoformat() if t.offered_at else None,
                'accepted_at': t.accepted_at.isoformat() if t.accepted_at else None,
                'picked_up_at': t.picked_up_at.isoformat() if t.picked_up_at else None,
                'completed_at': t.completed_at.isoformat() if t.completed_at else None,
                'pickup_photo_url': _media_url(t.pickup_photo, request),
                'pod_photo_url': _media_url(t.pod_photo, request),
            })

        settlements_data = [
            {
                'id': str(s.id),
                'amount': float(s.amount or 0),
                'balance_before': float(s.balance_before or 0),
                'balance_after': float(s.balance_after or 0),
                'status': s.status,
                'status_display': s.get_status_display(),
                'supervisor_name': (s.supervisor.get_full_name() or s.supervisor.username) if s.supervisor else None,
                'approved_by_name': (s.approved_by.get_full_name() or s.approved_by.username) if s.approved_by else None,
                'reference_number': s.reference_number,
                'notes': s.notes,
                'rejection_reason': s.rejection_reason,
                'receipt_url': _build_receipt_url(s.receipt_screenshot, request=request),
                'created_at': s.created_at.isoformat() if s.created_at else None,
            }
            for s in settlements_qs[:20]
        ]

        payouts_data = [
            {
                'id': str(p.id),
                'amount': float(p.amount or 0),
                'balance_before': float(p.balance_before or 0),
                'balance_after': float(p.balance_after or 0),
                'status': p.status,
                'status_display': p.get_status_display(),
                'reference_number': p.reference_number,
                'notes': p.notes,
                'rejection_reason': p.rejection_reason,
                'reviewed_by_name': (p.reviewed_by.get_full_name() or p.reviewed_by.username) if p.reviewed_by else None,
                'created_at': p.created_at.isoformat() if p.created_at else None,
            }
            for p in payouts_qs[:20]
        ]

        transactions_data = (
            [
                {
                    'id': str(tx.id),
                    'amount': float(tx.amount or 0),
                    'transaction_type': tx.transaction_type,
                    'transaction_type_display': tx.get_transaction_type_display(),
                    'reference_id': tx.reference_id,
                    'description': tx.description,
                    'created_at': tx.created_at.isoformat() if tx.created_at else None,
                }
                for tx in Transaction.objects.filter(wallet=wallet).order_by('-created_at')[:25]
            ]
            if wallet
            else []
        )

        returns_data = [
            {
                'id': str(r.id),
                'order_number': r.order.order_number if r.order else '—',
                'restaurant_name': r.restaurant.name if r.restaurant else '—',
                'return_type_display': r.get_return_type_display(),
                'status': r.status,
                'status_display': r.get_status_display(),
                'liability_display': r.get_liability_display(),
                'refund_amount': float(r.refund_amount or 0),
                'driver_earnings': float(r.driver_earnings or 0),
                'created_at': r.created_at.isoformat() if r.created_at else None,
            }
            for r in (
                OrderReturn.objects.filter(driver=user)
                .select_related('order', 'restaurant')
                .order_by('-created_at')[:15]
            )
        ]

        assistant_data = [
            {
                'id': str(a.id),
                'order_number': a.trip.order.order_number if (a.trip and a.trip.order) else '—',
                'restaurant_name': (
                    a.trip.order.restaurant.name
                    if (a.trip and a.trip.order and a.trip.order.restaurant)
                    else '—'
                ),
                'status': a.status,
                'status_display': a.get_status_display(),
                'assistant_fee': float(a.assistant_fee or 0),
                'accepted_at': a.accepted_at.isoformat() if a.accepted_at else None,
                'delivered_at': a.delivered_at.isoformat() if a.delivered_at else None,
            }
            for a in asst_qs.order_by('-accepted_at')[:15]
        ]

        tickets_data = [
            {
                'id': str(tk.id),
                'ticket_number': tk.ticket_number,
                'subject': tk.subject,
                'status': tk.status,
                'status_display': tk.get_status_display(),
                'priority': tk.priority,
                'priority_display': tk.get_priority_display(),
                'category_display': tk.get_category_display(),
                'created_at': tk.created_at.isoformat() if tk.created_at else None,
            }
            for tk in SupportTicket.objects.filter(user=user).order_by('-created_at')[:15]
        ]

        audit_logs_data = [
            {
                'id': str(lg.id),
                'action_type': lg.action_type,
                'action_label': lg.get_action_type_display(),
                'actor_name': (lg.actor.get_full_name() or lg.actor.username) if lg.actor else 'النظام',
                'details': lg.details,
                'created_at': lg.created_at.isoformat() if lg.created_at else None,
            }
            for lg in (
                SupervisorActionLog.objects.filter(
                    Q(target_id=str(user.id)) | Q(target_id=str(profile.id))
                )
                .select_related('actor')
                .order_by('-created_at')[:20]
            )
        ]

        zones_list = [
            {'id': str(z.id), 'name': z.name}
            for z in DeliveryZone.objects.filter(is_active=True).order_by('name')
        ]

        sched_at = getattr(user, 'scheduled_deletion_at', None)
        days_until_deletion = None
        if sched_at is not None:
            rem_sec = max(0.0, (sched_at - timezone.now()).total_seconds())
            days_until_deletion = max(0, int((rem_sec + 86399) // 86400))

        from apps.deliveries.views_supervisor import build_driver_kyc_payload

        return Response({
            'days': days_label,
            'driver': {
                'id': str(user.id),
                'profile_id': profile.id,
                'name': user.get_full_name() or user.username,
                'username': user.username,
                'phone_number': user.phone_number or '',
                'email': user.email or '',
                'avatar_url': _media_url(user.avatar, request, width=256, height=256),
                **build_driver_kyc_payload(profile, request=request),
                'is_active': user.is_active,
                'is_online': profile.is_online,
                'is_busy': profile.is_busy,
                'is_settling_custody': bool(profile.is_settling_custody),
                'is_shift_locked': profile.is_shift_locked,
                'shift_locked_until': profile.shift_locked_until.isoformat() if profile.shift_locked_until else None,
                'shift_lock_reason': profile.shift_lock_reason or '',
                'is_suspended': bool(profile.is_suspended) or (not user.is_active and profile.approval_status == DriverProfile.ApprovalStatus.APPROVED),
                'suspension_type': profile.suspension_type if profile.suspension_type != DriverProfile.SuspensionType.NONE else ('INDEFINITE' if (not user.is_active and profile.approval_status == DriverProfile.ApprovalStatus.APPROVED) else 'NONE'),
                'suspended_until': profile.suspended_until.isoformat() if profile.suspended_until else None,
                'suspension_reason': profile.suspension_reason or '',
                'suspended_at': profile.suspended_at.isoformat() if profile.suspended_at else None,
                'pending_suspension': bool(profile.pending_suspension),
                'pending_suspension_type': profile.pending_suspension_type or 'NONE',
                'pending_suspension_until': profile.pending_suspension_until.isoformat() if profile.pending_suspension_until else None,
                'pending_suspension_reason': profile.pending_suspension_reason or '',
                'work_mode': work_mode,
                'active_return_order_number': (
                    active_return.order.order_number if (active_return and active_return.order) else None
                ),
                'vehicle_type': profile.vehicle_type,
                'vehicle_type_display': profile.get_vehicle_type_display(),
                'license_plate': profile.license_plate,
                'zone_id': str(profile.zone_id) if profile.zone_id else None,
                'zone_name': profile.zone.name if profile.zone else 'غير معين لمنطقة',
                'current_latitude': float(profile.current_latitude) if profile.current_latitude is not None else None,
                'current_longitude': float(profile.current_longitude) if profile.current_longitude is not None else None,
                'rating': round(float(profile.rating or 5.0), 2),
                'total_delivered_orders_lifetime': int(profile.total_delivered_orders or 0),
                'cash_in_hand': cash_in_hand,
                'cod_max_ceiling': cod_ceiling,
                'is_over_limit': cash_in_hand >= cod_ceiling,
                'wallet_balance': wallet_balance,
                'wallet_currency': wallet_currency,
                'deletion_requested': bool(profile.deletion_requested_at and sched_at is None),
                'deletion_requested_at': profile.deletion_requested_at.isoformat() if profile.deletion_requested_at else None,
                'deletion_reason': profile.deletion_reason or user.deletion_reason or '',
                'scheduled_deletion': bool(sched_at),
                'scheduled_deletion_at': sched_at.isoformat() if sched_at else None,
                'days_until_deletion': days_until_deletion,
                'is_deleted': bool(user.username and user.username.startswith('deleted_')),
                'joined_at': profile.created_at.isoformat() if profile.created_at else None,
            },
            'performance': {
                'total_trips': int(trips_agg['total_trips'] or 0),
                'completed_trips': int(trips_agg['completed_trips'] or 0),
                'active_trips': int(trips_agg['active_trips'] or 0),
                'cancelled_trips': int(trips_agg['cancelled_trips'] or 0),
                'total_distance_km': round(float(trips_agg['total_distance_km'] or 0), 2),
                'total_earnings': round(float(trips_agg['total_earnings'] or 0), 2),
                'cod_collected_period': round(float(trips_agg['cod_collected_period'] or 0), 2),
                'avg_pickup_minutes': avg_pickup_min,
                'avg_delivery_minutes': avg_delivery_min,
                'offers_total': int(offers_agg['total_offers'] or 0),
                'offers_accepted': accepted_offers,
                'offers_rejected': rejected_offers,
                'offers_timed_out': timed_out_offers,
                'offers_expired': int(offers_agg['expired'] or 0),
                'offers_pending': int(offers_agg['pending'] or 0),
                'acceptance_rate': acceptance_rate,
                'avg_offer_response_sec': (
                    round(float(offers_agg['avg_response_sec']), 1)
                    if offers_agg['avg_response_sec'] is not None
                    else None
                ),
                'assistant_tasks_count': int(asst_agg['total_asst'] or 0),
                'assistant_completed_count': int(asst_agg['completed_asst'] or 0),
                'assistant_earnings': round(float(asst_agg['asst_earnings'] or 0), 2),
                'approved_settlements_total': round(float(settle_agg['approved_total'] or 0), 2),
                'pending_settlements_count': int(settle_agg['pending_count'] or 0),
                'pending_settlements_total': round(float(settle_agg['pending_total'] or 0), 2),
                'approved_payouts_total': round(float(payouts_agg['approved_total'] or 0), 2),
                'pending_payouts_count': int(payouts_agg['pending_count'] or 0),
                'pending_payouts_total': round(float(payouts_agg['pending_total'] or 0), 2),
            },
            'trips': trips_data,
            'settlements': settlements_data,
            'payout_requests': payouts_data,
            'transactions': transactions_data,
            'returns': returns_data,
            'assistant_assignments': assistant_data,
            'support_tickets': tickets_data,
            'audit_logs': audit_logs_data,
            'zones': zones_list,
        })


class SupervisorDriverProfileUpdateView(APIView):
    """Update driver's operational zone, vehicle type, and license plate (OPS_MANAGER / ADMIN only)."""

    permission_classes = [IsOpsManagerOrAdmin]

    def patch(self, request, driver_id):
        profile = _resolve_driver_profile(driver_id)
        if not profile:
            return Response({'error': 'الكابتن غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        update_fields = []
        changes = {}
        reason = str(request.data.get('reason', '') or '').strip()

        if 'zone_id' in request.data:
            raw_zone = request.data.get('zone_id')
            prev_zone = profile.zone.name if profile.zone else None
            if raw_zone is None or str(raw_zone).strip() == '':
                if profile.zone_id is not None:
                    profile.zone = None
                    update_fields.append('zone')
                    changes['zone'] = {'from': prev_zone, 'to': None}
            else:
                zone_obj = DeliveryZone.objects.filter(id=raw_zone, is_active=True).first()
                if not zone_obj:
                    return Response({'error': 'المنطقة التشغيلية المحددة غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)
                if str(profile.zone_id or '') != str(zone_obj.id):
                    profile.zone = zone_obj
                    update_fields.append('zone')
                    changes['zone'] = {'from': prev_zone, 'to': zone_obj.name}

        if 'vehicle_type' in request.data and request.data.get('vehicle_type'):
            vtype = str(request.data.get('vehicle_type')).strip().upper()
            valid_types = {v[0] for v in DriverProfile.VehicleTypes.choices}
            if vtype not in valid_types:
                return Response({'error': 'نوع المركبة غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
            if vtype != profile.vehicle_type:
                changes['vehicle_type'] = {'from': profile.vehicle_type, 'to': vtype}
                profile.vehicle_type = vtype
                update_fields.append('vehicle_type')

        if 'license_plate' in request.data:
            plate = str(request.data.get('license_plate') or '').strip()
            if len(plate) > 50:
                return Response({'error': 'رقم اللوحة يتجاوز الحد المسموح (50 حرف)'}, status=status.HTTP_400_BAD_REQUEST)
            if plate != (profile.license_plate or ''):
                changes['license_plate'] = {'from': profile.license_plate, 'to': plate}
                profile.license_plate = plate
                update_fields.append('license_plate')

        if update_fields:
            profile.save(update_fields=update_fields)
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_PROFILE_UPDATED,
                target_type='DriverProfile',
                target_id=profile.user_id,
                target_name=profile.user.get_full_name() or profile.user.username,
                details={'changes': changes, 'reason': reason},
            )
            cache.delete('supervisor_stats:v1')

        return Response({
            'message': 'تم تحديث ملف الكابتن والمنطقة التشغيلية بنجاح',
            'zone_id': str(profile.zone_id) if profile.zone_id else None,
            'zone_name': profile.zone.name if profile.zone else 'غير معين لمنطقة',
            'vehicle_type': profile.vehicle_type,
            'vehicle_type_display': profile.get_vehicle_type_display(),
            'license_plate': profile.license_plate,
        })

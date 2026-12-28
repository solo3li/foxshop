import logging
from datetime import timedelta
from decimal import Decimal
from django.core.cache import cache
from django.utils import timezone
from django.db import transaction
from django.db.models import Sum, Q, Count
from rest_framework import permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response

from core.cache_utils import (
    PreSerializedJSONResponse,
    dumps_json_bytes,
    get_cached_bytes,
    set_cached_bytes,
)
from core.image_utils import build_imgproxy_url
from apps.accounts.models import User, PlatformSetting
from apps.deliveries.models import (
    DriverProfile,
    DeliveryTrip,
    DeliveryOffer,
    DriverCashSettlement,
    DeliveryZone,
    SupervisorActionLog
)
from apps.notifications.services import publish_centrifugo_event

logger = logging.getLogger(__name__)


def _build_receipt_url(receipt_field, request=None):
    """Build a clean absolute URL for settlement receipt screenshots."""
    if not receipt_field:
        return None
    try:
        url = receipt_field.url
    except Exception:
        return None
    if not url:
        return None
    if request and not url.startswith(('http://', 'https://')):
        url = request.build_absolute_uri(url)
    return build_imgproxy_url(url, request=request, width=900, height=900, quality=80) or url


class IsOpsManagerOrAdmin(permissions.BasePermission):
    """Allows access strictly to superusers or users with role ADMIN or OPS_MANAGER."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (
                request.user.is_superuser or
                getattr(request.user, 'role', '') in [User.Roles.ADMIN, User.Roles.OPS_MANAGER]
            )
        )


class IsSupervisorOrAbove(permissions.BasePermission):
    """Allows access to authenticated SUPERVISOR, OPS_MANAGER, ADMIN, staff, or superusers."""
    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        return bool(
            user and
            user.is_authenticated and
            (
                user.is_superuser or
                user.is_staff or
                getattr(user, 'role', '') in (
                    User.Roles.SUPERVISOR,
                    User.Roles.OPS_MANAGER,
                    User.Roles.ADMIN,
                )
            )
        )


def log_supervisor_action(request, action_type, target_type='', target_id='', target_name='', details=None):
    """Helper to record an immutable audit log entry for operations and supervisors."""
    try:
        user = request.user if request and request.user and request.user.is_authenticated else None
        role = getattr(user, 'role', 'ANONYMOUS') if user else 'SYSTEM'
        ip = None
        if request:
            x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
            if x_forwarded_for:
                ip = x_forwarded_for.split(',')[0].strip()
            else:
                ip = request.META.get('REMOTE_ADDR')

        return SupervisorActionLog.objects.create(
            actor=user,
            actor_role=role,
            action_type=action_type,
            target_type=target_type,
            target_id=str(target_id) if target_id else '',
            target_name=str(target_name) if target_name else '',
            details=details or {},
            ip_address=ip
        )
    except Exception as e:
        logger.warning(f"Failed to record supervisor action log: {e}")
        return None


class SupervisorTeamView(APIView):
    """Manage Supervisors and Ops Managers (List & Create)."""
    permission_classes = [IsOpsManagerOrAdmin]

    def get(self, request):
        search_query = request.query_params.get('search', '').strip()
        role_filter = request.query_params.get('role', 'all').strip().upper()

        qs = User.objects.filter(
            Q(role__in=[User.Roles.SUPERVISOR, User.Roles.OPS_MANAGER, User.Roles.ADMIN]) |
            Q(is_staff=True)
        ).prefetch_related('assigned_zones').order_by('-date_joined')

        if search_query:
            qs = qs.filter(
                Q(username__icontains=search_query) |
                Q(first_name__icontains=search_query) |
                Q(last_name__icontains=search_query) |
                Q(phone_number__icontains=search_query) |
                Q(email__icontains=search_query)
            )

        if role_filter != 'ALL':
            qs = qs.filter(role=role_filter)

        today_start = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)

        qs = qs.annotate(
            dispatches_today=Count(
                'supervisor_action_logs',
                filter=Q(
                    supervisor_action_logs__action_type=SupervisorActionLog.ActionType.MANUAL_DISPATCH,
                    supervisor_action_logs__created_at__gte=today_start,
                ),
                distinct=True,
            ),
            settlements_today=Count(
                'supervised_settlements',
                filter=Q(supervised_settlements__created_at__gte=today_start),
                distinct=True,
            ),
        )

        members = []
        for u in qs:
            zones = [
                {'id': str(z.id), 'name': z.name, 'code': z.code, 'city': z.city}
                for z in u.assigned_zones.all()
            ]

            members.append({
                'id': str(u.id),
                'username': u.username,
                'full_name': u.get_full_name() or u.username,
                'email': u.email or '',
                'phone_number': u.phone_number or '',
                'role': u.role,
                'role_display': u.get_role_display(),
                'is_active': u.is_active,
                'is_staff': u.is_staff,
                'last_login': u.last_login.strftime('%Y-%m-%d %H:%M') if u.last_login else None,
                'date_joined': u.date_joined.strftime('%Y-%m-%d'),
                'assigned_zones': zones,
                'metrics': {
                    'dispatches_today': u.dispatches_today or 0,
                    'settlements_today': u.settlements_today or 0,
                }
            })

        return Response({
            'count': len(members),
            'members': members
        })

    def post(self, request):
        username = request.data.get('username', '').strip()
        password = request.data.get('password', '').strip()
        email = request.data.get('email', '').strip()
        phone_number = request.data.get('phone_number', '').strip()
        first_name = request.data.get('first_name', '').strip()
        last_name = request.data.get('last_name', '').strip()
        role = request.data.get('role', User.Roles.SUPERVISOR).strip().upper()
        zone_ids = request.data.get('zone_ids', [])

        if not username:
            return Response({'error': 'اسم المستخدم مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
        if not password or len(password) < 6:
            return Response({'error': 'كلمة المرور يجب أن لا تقل عن 6 أحرف'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(username=username).exists():
            return Response({'error': 'اسم المستخدم مسجل مسبقاً'}, status=status.HTTP_400_BAD_REQUEST)
        if phone_number and User.objects.filter(phone_number=phone_number).exists():
            return Response({'error': 'رقم الهاتف مسجل مسبقاً'}, status=status.HTTP_400_BAD_REQUEST)

        valid_roles = [User.Roles.SUPERVISOR, User.Roles.OPS_MANAGER]
        if role not in valid_roles:
            role = User.Roles.SUPERVISOR

        user = User.objects.create(
            username=username,
            email=email,
            phone_number=phone_number or None,
            first_name=first_name,
            last_name=last_name,
            role=role,
            is_staff=True,
            is_active=True
        )
        user.set_password(password)
        user.save()

        if zone_ids:
            zones = DeliveryZone.objects.filter(id__in=zone_ids)
            user.assigned_zones.set(zones)

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.SUPERVISOR_CREATED,
            target_type='User',
            target_id=user.id,
            target_name=user.get_full_name() or user.username,
            details={'role': role, 'username': username}
        )

        return Response({
            'message': f"تم إنشاء حساب ({user.get_full_name() or user.username}) بنجاح",
            'id': str(user.id),
            'username': user.username,
            'role': user.role,
            'role_display': user.get_role_display()
        }, status=status.HTTP_201_CREATED)


class SupervisorTeamMemberDetailView(APIView):
    """Update or toggle status of a supervisor / ops manager."""
    permission_classes = [IsOpsManagerOrAdmin]

    def patch(self, request, user_id):
        target_user = User.objects.filter(id=user_id).first()
        if not target_user:
            return Response({'error': 'المستخدم غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        # Prevent non-superusers from modifying superusers or themselves maliciously
        if target_user.is_superuser and not request.user.is_superuser:
            return Response({'error': 'لا يمكنك تعديل حساب المدير العام الأعلى'}, status=status.HTTP_403_FORBIDDEN)

        updated_fields = []
        if 'is_active' in request.data:
            target_user.is_active = bool(request.data['is_active'])
            updated_fields.append('is_active')

        if 'role' in request.data:
            new_role = request.data['role'].strip().upper()
            if new_role in [User.Roles.SUPERVISOR, User.Roles.OPS_MANAGER, User.Roles.ADMIN]:
                target_user.role = new_role
                updated_fields.append('role')

        if 'first_name' in request.data:
            target_user.first_name = request.data['first_name'].strip()
            updated_fields.append('first_name')

        if 'last_name' in request.data:
            target_user.last_name = request.data['last_name'].strip()
            updated_fields.append('last_name')

        if 'phone_number' in request.data:
            target_user.phone_number = request.data['phone_number'].strip() or None
            updated_fields.append('phone_number')

        if 'password' in request.data and request.data['password']:
            pwd = request.data['password'].strip()
            if len(pwd) >= 6:
                target_user.set_password(pwd)
                updated_fields.append('password')

        if updated_fields:
            target_user.save()

        if 'zone_ids' in request.data:
            zones = DeliveryZone.objects.filter(id__in=request.data['zone_ids'])
            target_user.assigned_zones.set(zones)

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.SUPERVISOR_STATUS_TOGGLE,
            target_type='User',
            target_id=target_user.id,
            target_name=target_user.get_full_name() or target_user.username,
            details={'updated_fields': updated_fields, 'is_active': target_user.is_active}
        )

        return Response({
            'message': f"تم تحديث بيانات الحساب ({target_user.username}) بنجاح",
            'id': str(target_user.id),
            'is_active': target_user.is_active,
            'role': target_user.role
        })

    def delete(self, request, user_id):
        target_user = User.objects.filter(id=user_id).first()
        if not target_user:
            return Response({'error': 'المستخدم غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        if target_user == request.user:
            return Response({'error': 'لا يمكنك تعطيل حسابك بنفسك'}, status=status.HTTP_400_BAD_REQUEST)

        target_user.is_active = False
        target_user.save(update_fields=['is_active'])

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.SUPERVISOR_STATUS_TOGGLE,
            target_type='User',
            target_id=target_user.id,
            target_name=target_user.username,
            details={'action': 'deactivated'}
        )

        return Response({'message': f"تم تعطيل حساب ({target_user.username}) بنجاح"})


class SupervisorAuditLogView(APIView):
    """Operations Audit Log with filtering and optional pagination."""
    permission_classes = [IsOpsManagerOrAdmin]

    def get(self, request):
        action_type = request.query_params.get('action_type', '').strip()
        actor_id = request.query_params.get('actor_id', '').strip()
        search_query = request.query_params.get('search', '').strip()
        try:
            limit = max(1, min(int(request.query_params.get('limit', 60)), 200))
        except (ValueError, TypeError):
            limit = 60

        qs = SupervisorActionLog.objects.select_related('actor').order_by('-created_at')

        if action_type:
            qs = qs.filter(action_type=action_type)
        if actor_id:
            qs = qs.filter(actor_id=actor_id)
        if search_query:
            qs = qs.filter(
                Q(target_name__icontains=search_query) |
                Q(actor__username__icontains=search_query) |
                Q(target_id__icontains=search_query)
            )

        page_param = request.query_params.get('page')
        page_size_param = request.query_params.get('page_size')
        use_pagination = page_param is not None or page_size_param is not None
        total_count = None
        page = 1
        page_size = limit

        if use_pagination:
            try:
                page = max(1, int(page_param or 1))
            except (ValueError, TypeError):
                page = 1
            try:
                page_size = max(1, min(int(page_size_param or limit), 200))
            except (ValueError, TypeError):
                page_size = limit
            total_count = qs.count()
            offset = (page - 1) * page_size
            sliced_qs = qs[offset:offset + page_size]
        else:
            offset = 0
            sliced_qs = qs[:limit]

        logs = []
        for l in sliced_qs:
            logs.append({
                'id': str(l.id),
                'action_type': l.action_type,
                'action_label': l.get_action_type_display(),
                'actor_id': str(l.actor.id) if l.actor else None,
                'actor_name': l.actor.get_full_name() or l.actor.username if l.actor else 'النظام',
                'actor_role': l.actor_role or (l.actor.role if l.actor else 'SYSTEM'),
                'target_type': l.target_type,
                'target_id': l.target_id,
                'target_name': l.target_name,
                'details': l.details,
                'ip_address': l.ip_address,
                'created_at': l.created_at.strftime('%Y-%m-%d %H:%M:%S'),
            })

        resp = {
            'count': len(logs),
            'action_types': [
                {'value': choice[0], 'label': choice[1]}
                for choice in SupervisorActionLog.ActionType.choices
            ],
            'logs': logs,
        }
        if use_pagination:
            resp['total_count'] = total_count
            resp['page'] = page
            resp['page_size'] = page_size
            resp['has_next'] = (offset + len(logs)) < total_count
        return Response(resp)


class SupervisorPendingApprovalsView(APIView):
    """Review and decide on cash settlements awaiting supervisor/ops approval."""
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        pending_qs = DriverCashSettlement.objects.filter(
            status=DriverCashSettlement.Status.PENDING_APPROVAL
        ).select_related('driver', 'supervisor').order_by('-created_at')

        results = []
        for s in pending_qs:
            results.append({
                'id': str(s.id),
                'driver_id': str(s.driver.id),
                'driver_name': s.driver.get_full_name() or s.driver.username,
                'driver_phone': s.driver.phone_number or '',
                'supervisor_id': str(s.supervisor.id) if s.supervisor else None,
                'supervisor_name': (s.supervisor.get_full_name() or s.supervisor.username) if s.supervisor else 'مشرف العمليات',
                'amount': float(s.amount),
                'balance_before': float(s.balance_before),
                'balance_after': float(s.balance_after),
                'reference_number': s.reference_number or '',
                'receipt_screenshot_url': _build_receipt_url(s.receipt_screenshot, request=request),
                'notes': s.notes or '',
                'created_at': s.created_at.strftime('%Y-%m-%d %H:%M:%S'),
            })

        return Response({
            'count': len(results),
            'pending_approvals': results
        })

    def post(self, request, settlement_id):
        action = request.data.get('action', '').strip().lower()
        reason = request.data.get('reason', '').strip()

        if action not in ['approve', 'reject']:
            return Response({'error': 'الإجراء المطلوب يجب أن يكون approve أو reject'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            settlement = (
                DriverCashSettlement.objects.select_for_update()
                .filter(id=settlement_id)
                .select_related('driver')
                .first()
            )
            if not settlement:
                return Response({'error': 'سند التوريد غير موجود'}, status=status.HTTP_404_NOT_FOUND)

            if settlement.supervisor_id == request.user.id:
                return Response(
                    {'error': 'لا يمكنك اعتماد أو رفض سند توريد قمت بإنشائه بنفسك'},
                    status=status.HTTP_403_FORBIDDEN
                )

            if settlement.status != DriverCashSettlement.Status.PENDING_APPROVAL:
                return Response(
                    {'error': f'هذا السند تمت معالجته مسبقاً ({settlement.get_status_display()})'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            profile = DriverProfile.objects.select_for_update().filter(user=settlement.driver).first()
            if not profile:
                return Response({'error': 'ملف الكابتن غير موجود'}, status=status.HTTP_404_NOT_FOUND)

            if action == 'approve':
                from apps.deliveries.services import apply_general_cash_settlement
                balance_before, balance_after, surplus = apply_general_cash_settlement(
                    driver_user=settlement.driver,
                    profile=profile,
                    amount=settlement.amount,
                    reference_number=settlement.reference_number or f"SETTLE-{settlement.id}",
                )

                settlement.status = DriverCashSettlement.Status.APPROVED
                settlement.balance_before = balance_before
                settlement.balance_after = balance_after
                settlement.approved_by = request.user
                settlement.approved_at = timezone.now()
                settlement.save()

                # Centrifugo notify driver
                publish_centrifugo_event(
                    f"orders:driver_{profile.user.id}",
                    "CASH_SETTLED",
                    {
                        'amount': float(settlement.amount),
                        'new_balance': float(balance_after),
                        'message': f"تم اعتماد توريد مبلغ {settlement.amount} ج.م من قبل مدير العمليات. رصيدك الحالي {balance_after} ج.م"
                    }
                )

                log_supervisor_action(
                    request,
                    SupervisorActionLog.ActionType.CASH_APPROVED,
                    target_type='DriverCashSettlement',
                    target_id=settlement.id,
                    target_name=f"اعتماد توريد {settlement.amount} ج.م للكابتن {settlement.driver.username}",
                    details={'amount': float(settlement.amount), 'driver_id': str(settlement.driver.id)}
                )

                cache.delete_many([
                    'supervisor_cash_reconciliation:v1',
                    'supervisor_stats:v1',
                    'supervisor_settlement_routes:v1',
                ])

                return Response({
                    'message': f"تم اعتماد توريد مبلغ {settlement.amount} ج.م بنجاح وتحديث مديونية الكابتن",
                    'settlement_id': str(settlement.id),
                    'status': settlement.status,
                    'balance_after': float(balance_after)
                })

            else:  # reject
                settlement.status = DriverCashSettlement.Status.REJECTED
                settlement.rejection_reason = reason or "تم رفض السند بواسطة مدير العمليات"
                settlement.approved_by = request.user
                settlement.approved_at = timezone.now()
                settlement.save()

                log_supervisor_action(
                    request,
                    SupervisorActionLog.ActionType.CASH_REJECTED,
                    target_type='DriverCashSettlement',
                    target_id=settlement.id,
                    target_name=f"رفض توريد {settlement.amount} ج.م للكابتن {settlement.driver.username}",
                    details={'reason': settlement.rejection_reason}
                )

                cache.delete_many([
                    'supervisor_cash_reconciliation:v1',
                    'supervisor_stats:v1',
                    'supervisor_settlement_routes:v1',
                ])

                return Response({
                    'message': f"تم رفض سند التوريد ({settlement.rejection_reason})",
                    'settlement_id': str(settlement.id),
                    'status': settlement.status
                })


class SupervisorOpsAnalyticsView(APIView):
    """Executive KPIs and Fleet Health Metrics for Operations Manager."""
    permission_classes = [IsOpsManagerOrAdmin]

    def get(self, request):
        try:
            days = max(1, min(int(request.query_params.get('days', 1)), 90))
        except (ValueError, TypeError):
            days = 1

        cache_key = f"supervisor_ops_analytics:{days}"
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(cached_bytes, headers={'X-Cache': 'HIT'})

        today_start = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)
        period_start = today_start if days == 1 else today_start - timedelta(days=days - 1)

        # Team metrics (single conditional aggregate)
        supervisors_qs = User.objects.filter(
            Q(role__in=[User.Roles.SUPERVISOR, User.Roles.OPS_MANAGER]) | Q(is_staff=True)
        )
        team_agg = supervisors_qs.aggregate(
            total_supervisors=Count('id'),
            active_supervisors=Count('id', filter=Q(is_active=True)),
        )
        total_supervisors = team_agg['total_supervisors'] or 0
        active_supervisors = team_agg['active_supervisors'] or 0

        # Audit activity (single conditional aggregate)
        period_audits = SupervisorActionLog.objects.filter(created_at__gte=period_start)
        audit_agg = period_audits.aggregate(
            actions_today_count=Count('id'),
            manual_dispatches_today=Count(
                'id',
                filter=Q(action_type=SupervisorActionLog.ActionType.MANUAL_DISPATCH),
            ),
        )
        actions_today_count = audit_agg['actions_today_count'] or 0
        manual_dispatches_today = audit_agg['manual_dispatches_today'] or 0

        # Approvals & settlements (single conditional aggregate)
        cash_agg = DriverCashSettlement.objects.aggregate(
            pending_approvals_count=Count(
                'id',
                filter=Q(status=DriverCashSettlement.Status.PENDING_APPROVAL),
            ),
            approved_settlements_today=Sum(
                'amount',
                filter=Q(
                    status=DriverCashSettlement.Status.APPROVED,
                    created_at__gte=period_start,
                ),
            ),
        )
        pending_approvals_count = cash_agg['pending_approvals_count'] or 0
        approved_settlements_today = cash_agg['approved_settlements_today'] or Decimal('0.00')

        # Leaderboard of supervisors (annotated SQL query, zero per-supervisor queries)
        leaderboard_qs = (
            supervisors_qs.filter(is_active=True)
            .annotate(
                sup_dispatches=Count(
                    'supervisor_action_logs',
                    filter=Q(
                        supervisor_action_logs__action_type=SupervisorActionLog.ActionType.MANUAL_DISPATCH,
                        supervisor_action_logs__created_at__gte=period_start,
                    ),
                    distinct=True,
                ),
                sup_approved_drivers=Count(
                    'supervisor_action_logs',
                    filter=Q(
                        supervisor_action_logs__action_type=SupervisorActionLog.ActionType.DRIVER_APPROVED,
                        supervisor_action_logs__created_at__gte=period_start,
                    ),
                    distinct=True,
                ),
                sup_settlements=Count(
                    'supervised_settlements',
                    filter=Q(supervised_settlements__created_at__gte=period_start),
                    distinct=True,
                ),
            )
            [:10]
        )
        leaderboard_data = []
        for sup in leaderboard_qs:
            sup_dispatches = sup.sup_dispatches or 0
            sup_settlements = sup.sup_settlements or 0
            sup_approved_drivers = sup.sup_approved_drivers or 0
            leaderboard_data.append({
                'id': str(sup.id),
                'name': sup.get_full_name() or sup.username,
                'role': sup.get_role_display(),
                'dispatches': sup_dispatches,
                'settlements': sup_settlements,
                'approved_drivers': sup_approved_drivers,
                'total_actions': sup_dispatches + sup_settlements + sup_approved_drivers
            })
        leaderboard_data.sort(key=lambda x: x['total_actions'], reverse=True)

        # Zones overview (annotated SQL query, zero per-zone queries)
        zones_qs = DeliveryZone.objects.filter(is_active=True).annotate(
            drivers_count=Count('drivers', distinct=True),
            supervisors_count=Count('supervisors', distinct=True),
        )
        zones_overview = [
            {
                'id': str(z.id),
                'name': z.name,
                'code': z.code,
                'city': z.city,
                'radius_km': z.radius_km,
                'drivers_count': z.drivers_count,
                'supervisors_count': z.supervisors_count,
            }
            for z in zones_qs
        ]

        # Recent 10 critical events
        recent_events = [
            {
                'id': str(ev.id),
                'action_label': ev.get_action_type_display(),
                'actor_name': ev.actor.get_full_name() or ev.actor.username if ev.actor else 'النظام',
                'target_name': ev.target_name,
                'created_at': ev.created_at.strftime('%H:%M:%S')
            }
            for ev in period_audits.select_related('actor')[:10]
        ]

        payload = {
            'team': {
                'total_supervisors': total_supervisors,
                'active_supervisors': active_supervisors,
                'actions_today': actions_today_count,
            },
            'dispatches': {
                'manual_dispatches_today': manual_dispatches_today,
            },
            'cash': {
                'pending_approvals_count': pending_approvals_count,
                'approved_settlements_today': float(approved_settlements_today),
            },
            'leaderboard': leaderboard_data,
            'zones': zones_overview,
            'recent_events': recent_events
        }
        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, timeout=45)
        return PreSerializedJSONResponse(raw_bytes, headers={'X-Cache': 'MISS'})


class SupervisorDeliveryZonesView(APIView):
    """Operational Zones Management (Operational Cluster Model)."""
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        zones = (
            DeliveryZone.objects.annotate(drivers_count=Count('drivers', distinct=True))
            .prefetch_related('supervisors')
            .all()
        )
        results = []
        for z in zones:
            results.append({
                'id': str(z.id),
                'name': z.name,
                'code': z.code,
                'city': z.city,
                'center_latitude': float(z.center_latitude),
                'center_longitude': float(z.center_longitude),
                'radius_km': z.radius_km,
                'is_active': z.is_active,
                'drivers_count': z.drivers_count,
                'supervisors': [
                    {'id': str(s.id), 'name': s.get_full_name() or s.username}
                    for s in z.supervisors.all()
                ],
                'created_at': z.created_at.strftime('%Y-%m-%d')
            })
        return Response({'count': len(results), 'zones': results})

    def post(self, request):
        if not IsOpsManagerOrAdmin().has_permission(request, self):
            return Response({'error': 'إضافة المناطق التشغيلية مخصص لمدير العمليات فقط'}, status=status.HTTP_403_FORBIDDEN)

        name = request.data.get('name', '').strip()
        code = request.data.get('code', '').strip().upper()
        city = request.data.get('city', 'القاهرة').strip()
        lat = request.data.get('center_latitude')
        lng = request.data.get('center_longitude')
        radius = float(request.data.get('radius_km', 5.0))

        if not name or not code or lat is None or lng is None:
            return Response({'error': 'يرجى تزويد الاسم والكود والإحداثيات الجغرافية للمنطقة'}, status=status.HTTP_400_BAD_REQUEST)

        if DeliveryZone.objects.filter(code=code).exists():
            return Response({'error': 'كود المنطقة مسجل مسبقاً'}, status=status.HTTP_400_BAD_REQUEST)

        zone = DeliveryZone.objects.create(
            name=name,
            code=code,
            city=city,
            center_latitude=Decimal(str(lat)),
            center_longitude=Decimal(str(lng)),
            radius_km=radius,
            is_active=True
        )

        supervisor_ids = request.data.get('supervisor_ids', [])
        if supervisor_ids:
            supervisors = User.objects.filter(id__in=supervisor_ids)
            zone.supervisors.set(supervisors)

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.ZONE_CREATED,
            target_type='DeliveryZone',
            target_id=zone.id,
            target_name=f"{zone.name} ({zone.code})",
            details={'city': city, 'radius_km': radius}
        )

        return Response({
            'message': f"تم إنشاء منطقة التشغيل ({zone.name}) بنجاح",
            'id': str(zone.id),
            'name': zone.name,
            'code': zone.code
        }, status=status.HTTP_201_CREATED)


def _is_ops_manager_or_admin(user) -> bool:
    return bool(
        user
        and user.is_authenticated
        and (
            user.is_superuser
            or getattr(user, 'role', '') in (User.Roles.ADMIN, User.Roles.OPS_MANAGER)
        )
    )


def _mask_key(key: str) -> str:
    k = (key or '').strip()
    if not k:
        return ''
    if len(k) <= 10:
        return '•' * len(k)
    return f"{k[:6]}...{k[-4:]}"


def _serialize_map_settings(setting: PlatformSetting, can_edit: bool) -> dict:
    return {
        'map_tiles_provider': setting.map_tiles_provider or 'OSM',
        'effective_map_tiles_provider': setting.public_map_config()['effective_map_tiles_provider'],
        'routing_provider': setting.routing_provider or 'OSRM',
        'geocoding_provider': setting.geocoding_provider or 'NOMINATIM',
        'map_auto_fallback_to_osm': bool(setting.map_auto_fallback_to_osm),
        'map_config_version': int(setting.map_config_version or 1),
        'customer_show_in_app_map': bool(setting.customer_show_in_app_map),
        'customer_show_external_google_maps_btn': bool(setting.customer_show_external_google_maps_btn),
        'driver_show_in_app_map': bool(setting.driver_show_in_app_map),
        'driver_show_external_nav_btn': bool(setting.driver_show_external_nav_btn),
        'driver_default_nav_app': setting.driver_default_nav_app or 'google',
        'map_show_stores_customer': bool(setting.map_show_stores_customer),
        'map_show_stores_driver': bool(setting.map_show_stores_driver),
        'map_show_stores_supervisor': bool(setting.map_show_stores_supervisor),
        'map_hide_stores_driver_on_trip': bool(setting.map_hide_stores_driver_on_trip),
        'map_stores_color': setting.map_stores_color or '#D70F64',
        'map_stores_style': setting.map_stores_style or 'PIN_AND_LABEL',
        'google_maps_client_key': setting.google_maps_client_key or '',
        'has_google_server_key': bool((setting.google_maps_server_key or '').strip()),
        'google_maps_server_key_masked': _mask_key(setting.google_maps_server_key),
        'can_edit': can_edit,
        'updated_at': setting.updated_at.isoformat() if setting.updated_at else None,
    }


def _get_recent_map_audit_logs(limit: int = 10) -> list:
    rows = (
        SupervisorActionLog.objects.filter(
            action_type=SupervisorActionLog.ActionType.MAP_SETTINGS_UPDATED
        )
        .select_related('actor')
        .order_by('-created_at')[:limit]
    )
    out = []
    for lg in rows:
        actor_name = 'النظام'
        if lg.actor:
            actor_name = lg.actor.get_full_name() or lg.actor.username
        out.append({
            'id': str(lg.id),
            'actor_name': actor_name,
            'actor_role': lg.actor_role,
            'details': lg.details or {},
            'created_at': lg.created_at.isoformat() if lg.created_at else None,
        })
    return out


class SupervisorMapSettingsView(APIView):
    """
    GET/PATCH/POST /api/v1/supervisor/ops/map-settings/
    - GET: Any supervisor can view current active providers & recent map audit logs (server key masked).
    - PATCH: OPS_MANAGER or ADMIN only — updates providers/keys/app feature flags, bumps map_config_version,
      clears Google tile session cache, logs SupervisorActionLog, and broadcasts via Centrifugo.
    - POST {action: 'test_google'}: Live connectivity check for Google Tiles, Directions, and Geocoding APIs.
    - POST {action: 'preview_route', routing_provider?: 'OSRM'|'GOOGLE'}: Returns real Al-Shorouk demo route.
    """
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        setting = PlatformSetting.get_settings()
        return Response({
            'map_settings': _serialize_map_settings(setting, _is_ops_manager_or_admin(request.user)),
            'recent_logs': _get_recent_map_audit_logs(10),
        })

    def patch(self, request):
        if not _is_ops_manager_or_admin(request.user):
            return Response(
                {'error': 'تعديل إعدادات الخرائط ومفاتيح API متاح لمدير العمليات والأدمن فقط.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        setting = PlatformSetting.get_settings()
        data = request.data or {}
        changes = {}

        if 'map_tiles_provider' in data:
            val = str(data.get('map_tiles_provider') or '').upper()
            if val not in ('OSM', 'GOOGLE'):
                return Response({'error': 'قيمة مزود بلاطات الخريطة غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
            if setting.map_tiles_provider != val:
                changes['map_tiles_provider'] = {'from': setting.map_tiles_provider, 'to': val}
                setting.map_tiles_provider = val

        if 'routing_provider' in data:
            val = str(data.get('routing_provider') or '').upper()
            if val not in ('OSRM', 'GOOGLE'):
                return Response({'error': 'قيمة مزود التوجيه غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
            if setting.routing_provider != val:
                changes['routing_provider'] = {'from': setting.routing_provider, 'to': val}
                setting.routing_provider = val

        if 'geocoding_provider' in data:
            val = str(data.get('geocoding_provider') or '').upper()
            if val not in ('NOMINATIM', 'GOOGLE'):
                return Response({'error': 'قيمة مزود البحث والعناوين غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
            if setting.geocoding_provider != val:
                changes['geocoding_provider'] = {'from': setting.geocoding_provider, 'to': val}
                setting.geocoding_provider = val

        for bool_field in (
            'map_auto_fallback_to_osm',
            'customer_show_in_app_map',
            'customer_show_external_google_maps_btn',
            'driver_show_in_app_map',
            'driver_show_external_nav_btn',
            'map_show_stores_customer',
            'map_show_stores_driver',
            'map_show_stores_supervisor',
            'map_hide_stores_driver_on_trip',
        ):
            if bool_field in data:
                val = bool(data.get(bool_field))
                if getattr(setting, bool_field) != val:
                    changes[bool_field] = {'from': bool(getattr(setting, bool_field)), 'to': val}
                    setattr(setting, bool_field, val)

        if 'map_stores_color' in data:
            import re
            val = str(data.get('map_stores_color') or '').strip().upper()
            if not re.fullmatch(r'#[0-9A-F]{6}', val):
                return Response({'error': 'صيغة اللون غير صالحة. استخدم Hex مثل #D70F64.'}, status=status.HTTP_400_BAD_REQUEST)
            if (setting.map_stores_color or '').upper() != val:
                changes['map_stores_color'] = {'from': setting.map_stores_color, 'to': val}
                setting.map_stores_color = val

        if 'map_stores_style' in data:
            val = str(data.get('map_stores_style') or '').upper()
            if val not in ('PIN_AND_LABEL', 'LABEL_ONLY'):
                return Response({'error': 'شكل عرض المتاجر غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
            if setting.map_stores_style != val:
                changes['map_stores_style'] = {'from': setting.map_stores_style, 'to': val}
                setting.map_stores_style = val

        if 'driver_default_nav_app' in data:
            val = str(data.get('driver_default_nav_app') or '').lower()
            if val not in ('google', 'waze', 'apple'):
                return Response({'error': 'تطبيق الملاحة الافتراضي غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
            if setting.driver_default_nav_app != val:
                changes['driver_default_nav_app'] = {'from': setting.driver_default_nav_app, 'to': val}
                setting.driver_default_nav_app = val

        if 'google_maps_client_key' in data:
            val = str(data.get('google_maps_client_key') or '').strip()
            if setting.google_maps_client_key != val:
                changes['google_maps_client_key_updated'] = True
                setting.google_maps_client_key = val

        # Only update server key if explicitly provided non-empty (or clear_server_key flag)
        if data.get('clear_google_server_key'):
            changes['google_maps_server_key_cleared'] = True
            setting.google_maps_server_key = ''
        elif 'google_maps_server_key' in data:
            raw_srv = str(data.get('google_maps_server_key') or '').strip()
            if raw_srv:
                changes['google_maps_server_key_updated'] = True
                setting.google_maps_server_key = raw_srv

        setting.save()

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.MAP_SETTINGS_UPDATED,
            target_type='PlatformSetting',
            target_id='1',
            target_name='إعدادات الخرائط والتوجيه',
            details=changes,
        )

        return Response({
            'message': 'تم حفظ إعدادات الخرائط وبث التحديث لحظياً لجميع التطبيقات.',
            'map_settings': _serialize_map_settings(setting, True),
            'recent_logs': _get_recent_map_audit_logs(10),
        })

    def post(self, request):
        import requests
        action = str((request.data or {}).get('action') or 'test_google').strip()

        if action == 'preview_route':
            from apps.deliveries.osrm_service import (
                _get_google_driving_route,
                get_driving_route,
            )
            setting = PlatformSetting.get_settings()
            req_provider = str((request.data or {}).get('routing_provider') or setting.routing_provider or 'OSRM').upper()
            origin = (30.16199, 31.61026)
            store = (30.145962, 31.638703)
            customer = (30.150328, 31.605802)

            if req_provider == 'GOOGLE' and (setting.google_maps_server_key or '').strip():
                leg1 = _get_google_driving_route(origin[0], origin[1], store[0], store[1], setting.google_maps_server_key, overview=True)
                leg2 = _get_google_driving_route(store[0], store[1], customer[0], customer[1], setting.google_maps_server_key, overview=True)
                if not leg1:
                    leg1 = get_driving_route(origin[0], origin[1], store[0], store[1], overview=True)
                if not leg2:
                    leg2 = get_driving_route(store[0], store[1], customer[0], customer[1], overview=True)
            else:
                # Force OSRM preview cleanly
                import os
                osrm_url = os.environ.get('OSRM_BACKEND_URL', 'http://osrm:5000').rstrip('/')
                def _osrm(a, b):
                    try:
                        rr = requests.get(f"{osrm_url}/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}?overview=full&geometries=polyline", timeout=3)
                        if rr.status_code == 200:
                            routes = (rr.json() or {}).get('routes') or []
                            if routes:
                                return {
                                    'distance_km': round(routes[0]['distance'] / 1000.0, 2),
                                    'duration_mins': max(1, round(routes[0]['duration'] / 60.0)),
                                    'polyline': routes[0].get('geometry', ''),
                                    'provider': 'OSRM',
                                }
                    except Exception:
                        pass
                    return get_driving_route(a[0], a[1], b[0], b[1], overview=True)
                leg1 = _osrm(origin, store)
                leg2 = _osrm(store, customer)

            return Response({
                'origin': {'lat': origin[0], 'lng': origin[1], 'label': 'موقع الكابتن (تجريبي)'},
                'store': {'lat': store[0], 'lng': store[1], 'label': 'شاورما - الشروق'},
                'customer': {'lat': customer[0], 'lng': customer[1], 'label': 'العميل - المجاورة 2'},
                'leg1': leg1,
                'leg2': leg2,
                'requested_provider': req_provider,
            })

        if not _is_ops_manager_or_admin(request.user):
            return Response(
                {'error': 'فحص مفاتيح Google Maps متاح لمدير العمليات والأدمن فقط.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        setting = PlatformSetting.get_settings()
        override_key = str((request.data or {}).get('google_maps_server_key') or '').strip()
        api_key = override_key or (setting.google_maps_server_key or '').strip()
        if not api_key:
            return Response(
                {'error': 'لا يوجد مفتاح Google Maps سري (Server Key) محفوظ أو مُدخل للفحص.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        results = {
            'tiles': {'ok': False, 'detail': ''},
            'directions': {'ok': False, 'detail': ''},
            'geocoding': {'ok': False, 'detail': ''},
        }

        # 1. Google 2D Map Tiles API
        try:
            r = requests.post(
                f"https://tile.googleapis.com/v1/createSession?key={api_key}",
                json={'mapType': 'roadmap', 'language': 'ar-EG', 'region': 'EG'},
                timeout=5,
            )
            if r.status_code == 200 and (r.json() or {}).get('session'):
                results['tiles'] = {'ok': True, 'detail': 'متصل بنجاح (Session created)'}
            else:
                msg = ((r.json() or {}).get('error') or {}).get('message') or f"HTTP {r.status_code}"
                results['tiles'] = {'ok': False, 'detail': msg}
        except Exception as e:
            results['tiles'] = {'ok': False, 'detail': str(e)}

        # 2. Google Directions API
        try:
            r = requests.get(
                'https://maps.googleapis.com/maps/api/directions/json',
                params={'origin': '30.1200,31.6100', 'destination': '30.1300,31.6200', 'mode': 'driving', 'key': api_key},
                timeout=5,
            )
            d = r.json() if r.status_code == 200 else {}
            if d.get('status') == 'OK':
                results['directions'] = {'ok': True, 'detail': 'متصل بنجاح'}
            else:
                results['directions'] = {'ok': False, 'detail': d.get('error_message') or d.get('status') or f"HTTP {r.status_code}"}
        except Exception as e:
            results['directions'] = {'ok': False, 'detail': str(e)}

        # 3. Google Geocoding API
        try:
            r = requests.get(
                'https://maps.googleapis.com/maps/api/geocode/json',
                params={'latlng': '30.1200,31.6100', 'language': 'ar', 'key': api_key},
                timeout=5,
            )
            d = r.json() if r.status_code == 200 else {}
            if d.get('status') == 'OK':
                results['geocoding'] = {'ok': True, 'detail': 'متصل بنجاح'}
            else:
                results['geocoding'] = {'ok': False, 'detail': d.get('error_message') or d.get('status') or f"HTTP {r.status_code}"}
        except Exception as e:
            results['geocoding'] = {'ok': False, 'detail': str(e)}

        return Response({'results': results})

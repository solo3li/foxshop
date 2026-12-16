import logging
import time
from datetime import timedelta
from decimal import Decimal
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken

from .models import User, Address

logger = logging.getLogger(__name__)

ACCOUNT_DELETION_GRACE_DAYS = 30


ACTIVE_CUSTOMER_ORDER_STATUSES = (
    'PENDING',
    'CONFIRMED',
    'PREPARING',
    'READY_FOR_PICKUP',
    'ON_THE_WAY',
)

ACTIVE_TRIP_STATUSES = (
    'ACCEPTED',
    'ARRIVED_AT_STORE',
    'PICKED_UP',
    'ARRIVED_AT_CUSTOMER',
)

ACTIVE_RETURN_STATUSES = (
    'REQUESTED',
    'APPROVED',
    'ASSIGNED',
    'PICKED_UP_FROM_CUSTOMER',
)


def revoke_user_jwt_sessions(
    user: User,
    access_token=None,
    refresh_token_str: str | None = None,
    revoke_all: bool = False,
) -> None:
    """Revoke single session tokens (logout) or all tokens across devices (delete/suspend)."""
    if access_token is not None:
        jti = access_token.get('jti')
        exp = access_token.get('exp')
        if jti:
            ttl = 86400
            if exp is not None:
                try:
                    ttl = max(60, int(float(exp) - time.time()) + 60)
                except (TypeError, ValueError):
                    ttl = 86400
            cache.set(f"jwt_revoked_jti:{jti}", 1, timeout=ttl)

    if refresh_token_str:
        try:
            token = RefreshToken(refresh_token_str)
            token.blacklist()
        except Exception:
            pass

    if revoke_all and user is not None:
        cache.set(f"jwt_revoked_before:{user.id}", time.time(), timeout=86400 * 35)
        try:
            for outstanding in OutstandingToken.objects.filter(user=user):
                BlacklistedToken.objects.get_or_create(token=outstanding)
        except Exception:
            pass


def get_customer_deletion_blockers(user: User) -> list[str]:
    from apps.orders.models import Order, OrderReturn

    blockers: list[str] = []
    active_orders = Order.objects.filter(
        customer=user,
        status__in=ACTIVE_CUSTOMER_ORDER_STATUSES,
    ).count()
    if active_orders > 0:
        blockers.append(
            f"لديك {active_orders} طلب نشط حالياً. يرجى انتظار اكتمال أو إلغاء الطلبات الجارية قبل حذف الحساب."
        )

    active_returns = OrderReturn.objects.filter(
        customer=user,
        status__in=ACTIVE_RETURN_STATUSES,
    ).count()
    if active_returns > 0:
        blockers.append(
            f"لديك {active_returns} طلب مرتجع قيد التنفيذ حالياً. يرجى إتمامه أولاً."
        )
    return blockers


def get_driver_deletion_blockers(user: User, profile=None) -> list[str]:
    from apps.deliveries.models import (
        DeliveryTrip,
        DeliveryTripAssistant,
        DriverCashSettlement,
        DriverPayoutRequest,
        DriverProfile,
    )
    from apps.orders.models import OrderReturn

    if profile is None:
        profile = DriverProfile.objects.filter(user=user).first()

    blockers: list[str] = []
    active_trips = DeliveryTrip.objects.filter(
        driver=user,
        status__in=ACTIVE_TRIP_STATUSES,
    ).count()
    if active_trips > 0:
        blockers.append('لديك رحلة توصيل نشطة حالياً، يجب إتمامها أو تسليمها أولاً.')

    active_assistants = DeliveryTripAssistant.objects.filter(
        driver=user,
        status__in=('ACCEPTED', 'ARRIVED_AT_STORE', 'PICKED_UP'),
    ).count()
    if active_assistants > 0:
        blockers.append('لديك مهمة مساعدة توصيل نشطة حالياً.')

    active_returns = OrderReturn.objects.filter(
        driver=user,
        status__in=('ASSIGNED', 'PICKED_UP_FROM_CUSTOMER'),
    ).count()
    if active_returns > 0:
        blockers.append('لديك مهمة استلام مرتجع قيد التنفيذ.')

    if profile is not None:
        cash = Decimal(str(profile.cash_in_hand or '0.00'))
        if cash > Decimal('0.00'):
            blockers.append(
                f"توجد عُهدة كاش غير موردة بقيمة {cash:.2f} ج.م، يجب تسويتها أولاً."
            )
        if profile.is_settling_custody:
            blockers.append('الكابتن في رحلة تصفية عهدة نشطة حالياً.')

    pending_settlements = DriverCashSettlement.objects.filter(
        driver=user,
        status=DriverCashSettlement.Status.PENDING_APPROVAL,
    ).count()
    if pending_settlements > 0:
        blockers.append('توجد تسويات كاش بانتظار اعتماد المدير.')

    pending_payouts = DriverPayoutRequest.objects.filter(
        driver=user,
        status=DriverPayoutRequest.Status.PENDING,
    ).count()
    if pending_payouts > 0:
        blockers.append('يوجد طلب سحب أرباح قيد المراجعة.')

    return blockers


def schedule_user_deletion(
    user: User,
    reason: str = '',
    actor=None,
    grace_days: int = ACCOUNT_DELETION_GRACE_DAYS,
) -> dict:
    """
    Disable the user account immediately and schedule permanent anonymization after grace_days (30 days).
    For customers, grace starts upon deletion confirmation; for drivers, upon supervisor approval.
    """
    from apps.notifications.models import DevicePushToken
    from apps.deliveries.models import DriverProfile
    from apps.support.models import SupportTicket, TicketMessage

    now = timezone.now()
    scheduled_at = now + timedelta(days=grace_days)

    with transaction.atomic():
        locked_user = User.objects.select_for_update().get(pk=user.pk)
        if not locked_user.deletion_requested_at:
            locked_user.deletion_requested_at = now
        locked_user.scheduled_deletion_at = scheduled_at
        if reason:
            locked_user.deletion_reason = reason[:250]
        locked_user.is_active = False
        locked_user.save(
            update_fields=[
                'deletion_requested_at',
                'scheduled_deletion_at',
                'deletion_reason',
                'is_active',
            ]
        )

        DevicePushToken.objects.filter(user=locked_user).delete()

        profile = DriverProfile.objects.select_for_update().filter(user=locked_user).first()
        if profile is not None:
            profile.is_online = False
            profile.is_busy = False
            profile.is_settling_custody = False
            if not profile.deletion_requested_at:
                profile.deletion_requested_at = locked_user.deletion_requested_at
            if reason:
                profile.deletion_reason = reason[:250]
            profile.save(
                update_fields=[
                    'is_online',
                    'is_busy',
                    'is_settling_custody',
                    'deletion_requested_at',
                    'deletion_reason',
                ]
            )

        open_del_tickets = SupportTicket.objects.filter(
            user=locked_user,
            status__in=[
                SupportTicket.Status.OPEN,
                SupportTicket.Status.IN_PROGRESS,
                SupportTicket.Status.WAITING_USER,
            ],
            subject__startswith='طلب حذف حساب',
        )
        scheduled_date_str = timezone.localtime(scheduled_at).strftime('%Y-%m-%d')
        for tk in open_del_tickets:
            tk.status = SupportTicket.Status.IN_PROGRESS
            tk.save(update_fields=['status', 'updated_at'])
            TicketMessage.objects.create(
                ticket=tk,
                sender=actor or locked_user,
                is_internal_note=True,
                message_text=f"تم تعطيل الحساب وجدولة الحذف النهائي بعد {grace_days} يوماً بتاريخ {scheduled_date_str}.",
            )

        revoke_user_jwt_sessions(locked_user, revoke_all=True)

    cache.delete(f"driver_analytics:{user.id}")
    cache.delete('supervisor_stats:v1')

    return {
        'deletion_requested_at': locked_user.deletion_requested_at,
        'scheduled_deletion_at': scheduled_at,
        'scheduled_date_str': scheduled_date_str,
        'grace_days': grace_days,
    }


def restore_scheduled_deletion(user: User, actor=None, reactivate: bool = True) -> dict:
    """Cancel a pending 30-day scheduled deletion and reactivate the account."""
    from apps.deliveries.models import DriverProfile
    from apps.support.models import SupportTicket, TicketMessage

    with transaction.atomic():
        locked_user = User.objects.select_for_update().get(pk=user.pk)
        locked_user.deletion_requested_at = None
        locked_user.scheduled_deletion_at = None
        locked_user.deletion_reason = ''
        if reactivate:
            locked_user.is_active = True
        locked_user.save(
            update_fields=[
                'deletion_requested_at',
                'scheduled_deletion_at',
                'deletion_reason',
                'is_active',
            ]
        )

        profile = DriverProfile.objects.select_for_update().filter(user=locked_user).first()
        if profile is not None:
            profile.deletion_requested_at = None
            profile.deletion_reason = ''
            profile.save(update_fields=['deletion_requested_at', 'deletion_reason'])

        open_del_tickets = SupportTicket.objects.filter(
            user=locked_user,
            status__in=[
                SupportTicket.Status.OPEN,
                SupportTicket.Status.IN_PROGRESS,
                SupportTicket.Status.WAITING_USER,
            ],
            subject__startswith='طلب حذف حساب',
        )
        for tk in open_del_tickets:
            tk.status = SupportTicket.Status.CLOSED
            tk.save(update_fields=['status', 'updated_at'])
            TicketMessage.objects.create(
                ticket=tk,
                sender=actor or locked_user,
                is_internal_note=True,
                message_text='تم إلغاء جدولة الحذف واستعادة الحساب.',
            )

    cache.delete(f"driver_analytics:{user.id}")
    cache.delete('supervisor_stats:v1')
    return {'restored': True, 'is_active': locked_user.is_active}


def anonymize_and_deactivate_user(user: User, reason: str = '', actor=None) -> dict:
    """
    Final permanent step after 30-day grace period expires:
    Soft-delete & anonymize personal user data while keeping order/financial ledger referential integrity.
    """
    from apps.notifications.models import DevicePushToken
    from apps.deliveries.models import DriverProfile
    from apps.support.models import SupportTicket, TicketMessage

    with transaction.atomic():
        locked_user = User.objects.select_for_update().get(pk=user.pk)
        original_username = locked_user.username
        original_name = locked_user.get_full_name() or locked_user.username

        Address.objects.filter(user=locked_user).delete()
        DevicePushToken.objects.filter(user=locked_user).delete()

        anon_suffix = str(locked_user.id).replace('-', '')[:12]
        locked_user.username = f"deleted_{anon_suffix}"
        locked_user.first_name = 'مستخدم'
        locked_user.last_name = 'محذوف'
        locked_user.email = ''
        locked_user.phone_number = None
        locked_user.avatar = None
        locked_user.is_active = False
        if reason and not locked_user.deletion_reason:
            locked_user.deletion_reason = reason[:250]
        locked_user.set_unusable_password()
        locked_user.save()

        profile = DriverProfile.objects.select_for_update().filter(user=locked_user).first()
        if profile is not None:
            profile.is_online = False
            profile.is_busy = False
            profile.is_settling_custody = False
            profile.license_plate = ''
            profile.current_latitude = None
            profile.current_longitude = None
            profile.zone = None
            if reason and not profile.deletion_reason:
                profile.deletion_reason = reason[:250]
            profile.save(update_fields=[
                'is_online',
                'is_busy',
                'is_settling_custody',
                'license_plate',
                'current_latitude',
                'current_longitude',
                'zone',
                'deletion_reason',
            ])

        open_del_tickets = SupportTicket.objects.filter(
            user=locked_user,
            status__in=[
                SupportTicket.Status.OPEN,
                SupportTicket.Status.IN_PROGRESS,
                SupportTicket.Status.WAITING_USER,
            ],
            subject__startswith='طلب حذف حساب',
        )
        for tk in open_del_tickets:
            tk.status = SupportTicket.Status.RESOLVED
            tk.save(update_fields=['status', 'updated_at'])
            TicketMessage.objects.create(
                ticket=tk,
                sender=actor or locked_user,
                is_internal_note=True,
                message_text='تم تنفيذ حذف وإخفاء بيانات الحساب نهائياً بعد انتهاء مهلة الـ 30 يوماً.',
            )

        revoke_user_jwt_sessions(locked_user, revoke_all=True)

    cache.delete(f"driver_analytics:{user.id}")
    cache.delete('supervisor_stats:v1')

    return {
        'original_username': original_username,
        'original_name': original_name,
        'anonymized_username': f"deleted_{str(user.id).replace('-', '')[:12]}",
    }


def process_due_scheduled_deletions() -> dict:
    """
    Sweep all accounts whose 30-day scheduled deletion window has elapsed
    and permanently anonymize them if no active blockers remain.
    """
    now = timezone.now()
    due_users = (
        User.objects.filter(
            scheduled_deletion_at__isnull=False,
            scheduled_deletion_at__lte=now,
        )
        .exclude(username__startswith='deleted_')
        .order_by('scheduled_deletion_at')
    )

    processed = 0
    skipped = 0

    for u in due_users:
        if u.role == User.Roles.DRIVER:
            blockers = get_driver_deletion_blockers(u)
        else:
            blockers = get_customer_deletion_blockers(u)

        if blockers:
            skipped += 1
            logger.warning(
                "Skipped scheduled deletion for user %s due to active blockers: %s",
                u.id,
                blockers,
            )
            continue

        result = anonymize_and_deactivate_user(
            u,
            reason=u.deletion_reason or 'اكتمال مهلة الـ 30 يوماً للحذف النهائي',
        )
        if u.role == User.Roles.DRIVER:
            try:
                from apps.deliveries.models import DriverProfile, SupervisorActionLog
                profile = DriverProfile.objects.filter(user=u).first()
                SupervisorActionLog.objects.create(
                    actor=None,
                    actor_role='SYSTEM',
                    action_type=SupervisorActionLog.ActionType.DRIVER_DELETED,
                    target_type='DriverProfile',
                    target_id=str(profile.id if profile else u.id),
                    target_name=result.get('original_name') or u.username,
                    details={
                        'original_username': result.get('original_username'),
                        'anonymized_username': result.get('anonymized_username'),
                        'reason': u.deletion_reason or 'اكتمال مهلة الـ 30 يوماً',
                    },
                )
            except Exception:
                pass
        processed += 1

    return {'processed': processed, 'skipped': skipped}

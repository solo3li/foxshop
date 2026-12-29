import logging
from django.core.cache import cache
from django.utils import timezone

logger = logging.getLogger(__name__)

ACTIVE_TRIP_STATUSES = (
    'OFFERED',
    'ACCEPTED',
    'ARRIVED_AT_STORE',
    'PICKED_UP',
    'ARRIVED_AT_CUSTOMER',
)

ACTIVE_RETURN_STATUSES = (
    'ASSIGNED_TO_DRIVER',
    'PICKED_UP_FROM_CUSTOMER',
)


def has_active_driver_tasks(user) -> dict:
    """Checks whether the driver currently has any in-progress delivery trip or return task."""
    from apps.deliveries.models import DeliveryTrip, DeliveryTripAssistant
    from apps.orders.models import OrderReturn, OrderReturnAssistant

    active_trips = DeliveryTrip.objects.filter(
        driver=user,
        status__in=ACTIVE_TRIP_STATUSES,
    ).count()
    active_asst_trips = DeliveryTripAssistant.objects.filter(
        driver=user,
        status__in=('ACCEPTED', 'ARRIVED_AT_STORE', 'PICKED_UP'),
    ).count()
    active_returns = OrderReturn.objects.filter(
        driver=user,
        status__in=ACTIVE_RETURN_STATUSES,
    ).count()
    active_asst_returns = OrderReturnAssistant.objects.filter(
        driver=user,
        status__in=('ACCEPTED', 'PICKED_UP'),
    ).count()

    total_trips = active_trips + active_asst_trips
    total_returns = active_returns + active_asst_returns
    return {
        'has_active': (total_trips + total_returns) > 0,
        'active_trips': total_trips,
        'active_returns': total_returns,
    }


def auto_lift_expired_suspension(profile) -> bool:
    """
    Automatically lifts a TEMPORARY suspension once suspended_until has elapsed.
    Returns True if the suspension was lifted.
    """
    if profile is None:
        return False
    from apps.deliveries.models import DriverProfile

    if (
        profile.suspension_type == DriverProfile.SuspensionType.TEMPORARY
        and profile.suspended_until
        and profile.suspended_until <= timezone.now()
    ):
        user = profile.user
        profile.suspension_type = DriverProfile.SuspensionType.NONE
        profile.suspended_until = None
        profile.suspension_reason = ''
        profile.suspended_at = None
        profile.suspended_by = None
        profile.shift_locked_until = None
        profile.shift_lock_reason = ''
        profile.shift_locked_by = None
        profile.save(update_fields=[
            'suspension_type',
            'suspended_until',
            'suspension_reason',
            'suspended_at',
            'suspended_by',
            'shift_locked_until',
            'shift_lock_reason',
            'shift_locked_by',
        ])
        if (
            profile.approval_status == DriverProfile.ApprovalStatus.APPROVED
            and getattr(user, 'scheduled_deletion_at', None) is None
            and not user.is_active
        ):
            user.is_active = True
            user.save(update_fields=['is_active'])
        cache.delete('supervisor_stats:v1')
        cache.delete(f'driver_analytics:{user.id}')
        try:
            from apps.notifications.services import notify_driver_unsuspended, publish_centrifugo_event
            notify_driver_unsuspended(user, auto=True)
            publish_centrifugo_event('supervisor:operations', 'DRIVER_UNSUSPENDED', {
                'driver_id': str(user.id),
                'driver_name': user.get_full_name() or user.username,
                'auto': True,
            })
        except Exception as exc:
            logger.warning('auto_lift_expired_suspension notify failed: %s', exc)
        return True
    return False


def apply_suspension_now(profile, suspension_type: str, reason: str = '', until=None, actor=None):
    """Immediately suspends or permanently bans a driver and forces the app into Suspended Mode."""
    from apps.deliveries.models import DriverProfile
    from apps.accounts.account_lifecycle import revoke_user_jwt_sessions
    from apps.accounts.pending_tokens import make_driver_pending_token
    from apps.notifications.services import notify_driver_suspended, publish_centrifugo_event

    user = profile.user
    clean_reason = str(reason or '').strip()[:255]
    now = timezone.now()

    profile.suspension_type = suspension_type
    profile.suspended_until = until if suspension_type == DriverProfile.SuspensionType.TEMPORARY else None
    profile.suspension_reason = clean_reason
    profile.suspended_at = now
    profile.suspended_by = actor
    profile.is_online = False
    profile.pending_suspension = False
    profile.pending_suspension_type = DriverProfile.SuspensionType.NONE
    profile.pending_suspension_until = None
    profile.pending_suspension_reason = ''
    profile.pending_suspension_by = None
    if suspension_type == DriverProfile.SuspensionType.TEMPORARY and until:
        profile.shift_locked_until = until
        profile.shift_lock_reason = clean_reason
        profile.shift_locked_by = actor
    profile.save(update_fields=[
        'suspension_type',
        'suspended_until',
        'suspension_reason',
        'suspended_at',
        'suspended_by',
        'is_online',
        'pending_suspension',
        'pending_suspension_type',
        'pending_suspension_until',
        'pending_suspension_reason',
        'pending_suspension_by',
        'shift_locked_until',
        'shift_lock_reason',
        'shift_locked_by',
    ])

    if user.is_active:
        user.is_active = False
        user.save(update_fields=['is_active'])

    revoke_user_jwt_sessions(user, revoke_all=True)
    cache.delete(f'driver_analytics:{user.id}')
    cache.delete('supervisor_stats:v1')

    pending_token = make_driver_pending_token(user.id)
    notify_driver_suspended(
        user,
        suspension_type=suspension_type,
        reason=clean_reason,
        suspended_until=profile.suspended_until,
        pending_token=pending_token,
    )
    publish_centrifugo_event('supervisor:operations', 'DRIVER_SUSPENDED', {
        'driver_id': str(user.id),
        'driver_name': user.get_full_name() or user.username,
        'suspension_type': suspension_type,
        'suspended_until': profile.suspended_until.isoformat() if profile.suspended_until else None,
        'suspension_reason': clean_reason,
    })
    return profile


def schedule_or_apply_suspension(profile, suspension_type: str, reason: str = '', until=None, actor=None) -> dict:
    """
    Immediate suspension if driver has no active trip/return.
    Graceful deferred suspension if driver is currently delivering a trip/return:
    blocks new offers immediately and applies suspension automatically on completion.
    """
    from apps.deliveries.models import DriverProfile
    from apps.notifications.services import publish_centrifugo_event, send_fcm_push_notification_async

    user = profile.user
    clean_reason = str(reason or '').strip()[:255]
    active_info = has_active_driver_tasks(user)

    if not active_info['has_active']:
        apply_suspension_now(profile, suspension_type, reason=clean_reason, until=until, actor=actor)
        return {
            'deferred': False,
            'suspension_type': profile.suspension_type,
            'suspended_until': profile.suspended_until.isoformat() if profile.suspended_until else None,
            'suspension_reason': clean_reason,
            'active_tasks': active_info,
        }

    # Driver has an active trip/return: defer until idle and block new offers immediately
    profile.pending_suspension = True
    profile.pending_suspension_type = suspension_type
    profile.pending_suspension_until = until if suspension_type == DriverProfile.SuspensionType.TEMPORARY else None
    profile.pending_suspension_reason = clean_reason
    profile.pending_suspension_by = actor
    profile.save(update_fields=[
        'pending_suspension',
        'pending_suspension_type',
        'pending_suspension_until',
        'pending_suspension_reason',
        'pending_suspension_by',
    ])
    cache.delete('supervisor_stats:v1')

    publish_centrifugo_event(f'orders:driver_{user.id}', 'DRIVER_SUSPENSION_SCHEDULED', {
        'driver_id': str(user.id),
        'suspension_type': suspension_type,
        'suspended_until': profile.pending_suspension_until.isoformat() if profile.pending_suspension_until else None,
        'reason': clean_reason,
        'message': 'تم جدولة إيقاف حسابك تلقائياً فور إنهاء الطلب الحالي.',
    })
    publish_centrifugo_event('supervisor:operations', 'DRIVER_SUSPENSION_SCHEDULED', {
        'driver_id': str(user.id),
        'driver_name': user.get_full_name() or user.username,
        'suspension_type': suspension_type,
        'reason': clean_reason,
    })
    send_fcm_push_notification_async(
        user_id=user.id,
        title='تنبيه إداري بخصوص حسابك',
        body='يرجى إتمام توصيل الطلب الحالي؛ سيتم إيقاف الحساب تلقائياً فور التسليم.',
        data={'event': 'DRIVER_SUSPENSION_SCHEDULED'},
    )
    return {
        'deferred': True,
        'suspension_type': suspension_type,
        'suspended_until': profile.pending_suspension_until.isoformat() if profile.pending_suspension_until else None,
        'suspension_reason': clean_reason,
        'active_tasks': active_info,
    }


def apply_pending_suspension_if_idle(user) -> bool:
    """
    Hook called whenever a driver finishes/cancels a delivery trip or return task.
    If a deferred suspension was queued and the driver now has zero active tasks,
    applies the suspension immediately.
    """
    if not user:
        return False
    from apps.deliveries.models import DriverProfile

    profile = DriverProfile.objects.filter(user=user, pending_suspension=True).first()
    if not profile:
        return False
    if has_active_driver_tasks(user)['has_active']:
        return False

    susp_type = profile.pending_suspension_type or DriverProfile.SuspensionType.INDEFINITE
    if susp_type == DriverProfile.SuspensionType.NONE:
        susp_type = DriverProfile.SuspensionType.INDEFINITE

    apply_suspension_now(
        profile,
        suspension_type=susp_type,
        reason=profile.pending_suspension_reason or '',
        until=profile.pending_suspension_until,
        actor=profile.pending_suspension_by,
    )
    return True


def lift_suspension(profile, actor=None):
    """Clears active or deferred suspension (and shift lock) and restores the driver account."""
    from apps.deliveries.models import DriverProfile
    from apps.notifications.services import notify_driver_unsuspended, publish_centrifugo_event

    user = profile.user
    was_pending_only = bool(profile.pending_suspension and profile.suspension_type == DriverProfile.SuspensionType.NONE)

    profile.suspension_type = DriverProfile.SuspensionType.NONE
    profile.suspended_until = None
    profile.suspension_reason = ''
    profile.suspended_at = None
    profile.suspended_by = None
    profile.pending_suspension = False
    profile.pending_suspension_type = DriverProfile.SuspensionType.NONE
    profile.pending_suspension_until = None
    profile.pending_suspension_reason = ''
    profile.pending_suspension_by = None
    profile.shift_locked_until = None
    profile.shift_lock_reason = ''
    profile.shift_locked_by = None
    if profile.approval_status != DriverProfile.ApprovalStatus.APPROVED:
        profile.approval_status = DriverProfile.ApprovalStatus.APPROVED
        if profile.approved_at is None:
            profile.approved_at = timezone.now()
    profile.save(update_fields=[
        'suspension_type',
        'suspended_until',
        'suspension_reason',
        'suspended_at',
        'suspended_by',
        'pending_suspension',
        'pending_suspension_type',
        'pending_suspension_until',
        'pending_suspension_reason',
        'pending_suspension_by',
        'shift_locked_until',
        'shift_lock_reason',
        'shift_locked_by',
        'approval_status',
        'approved_at',
    ])

    if not user.is_active and getattr(user, 'scheduled_deletion_at', None) is None:
        user.is_active = True
        user.save(update_fields=['is_active'])

    cache.delete(f'driver_analytics:{user.id}')
    cache.delete('supervisor_stats:v1')

    notify_driver_unsuspended(user, auto=False, pending_cancelled=was_pending_only)
    publish_centrifugo_event('supervisor:operations', 'DRIVER_UNSUSPENDED', {
        'driver_id': str(user.id),
        'driver_name': user.get_full_name() or user.username,
        'auto': False,
    })
    return profile

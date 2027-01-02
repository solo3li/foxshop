from rest_framework import permissions


class IsApprovedDriver(permissions.BasePermission):
    """
    Defense-in-depth operational guard for driver endpoints.
    Ensures that accounts with role=DRIVER cannot perform any operational
    actions (go online, update GPS, accept offers/trips/returns, settle cash,
    or withdraw earnings) until an Admin or Supervisor approves the account.
    """
    message = 'حسابك قيد المراجعة والاعتماد من الإدارة؛ لا يمكنك بدء العمل أو تنفيذ عمليات التشغيل قبل التفعيل.'

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        if not user or not user.is_authenticated:
            return False
        if user.is_superuser or user.is_staff:
            return True
        if not getattr(user, 'is_active', False):
            return False
        if getattr(user, 'scheduled_deletion_at', None) is not None:
            return False
        if getattr(user, 'role', '') != 'DRIVER':
            self.message = 'هذا المسار مخصص لحسابات الكباتن المعتمدة فقط.'
            return False
        profile = getattr(user, 'driver_profile', None)
        if profile is None:
            from apps.deliveries.models import DriverProfile
            profile = DriverProfile.objects.filter(user=user).first()
        if profile is None:
            return False
        if getattr(profile, 'approval_status', 'PENDING') != 'APPROVED':
            return False
        from apps.deliveries.suspension_service import auto_lift_expired_suspension
        auto_lift_expired_suspension(profile)
        if getattr(profile, 'is_suspended', False):
            return False
        return True

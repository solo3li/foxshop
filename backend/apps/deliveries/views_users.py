from django.db.models import Count, Q
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.deliveries.models import DeliveryTrip, SupervisorActionLog
from apps.deliveries.views_ops import (
    IsOpsManagerOrAdmin,
    IsSupervisorOrAbove,
    log_supervisor_action,
)
from apps.orders.models import Order
from apps.restaurants.models import Restaurant
from apps.reviews.models import OrderReview, ProductReview


def _serialize_user_row(u):
    full_name = f"{u.first_name or ''} {u.last_name or ''}".strip() or u.username
    return {
        'id': str(u.id),
        'username': u.username,
        'first_name': u.first_name or '',
        'last_name': u.last_name or '',
        'full_name': full_name,
        'email': u.email or '',
        'phone_number': getattr(u, 'phone_number', '') or '',
        'role': u.role,
        'role_label': u.get_role_display(),
        'is_active': bool(u.is_active),
        'is_staff': bool(u.is_staff),
        'is_superuser': bool(u.is_superuser),
        'date_joined': u.date_joined,
        'last_login': u.last_login,
        'orders_count': getattr(u, 'annotated_orders_count', 0),
        'stores_count': getattr(u, 'annotated_stores_count', 0),
        'trips_count': getattr(u, 'annotated_trips_count', 0),
        'reviews_count': getattr(u, 'annotated_reviews_count', 0),
    }


def _actor_tier(user):
    if user.is_superuser or getattr(user, 'role', '') == User.Roles.ADMIN:
        return 'ADMIN'
    if getattr(user, 'role', '') == User.Roles.OPS_MANAGER:
        return 'OPS_MANAGER'
    return 'SUPERVISOR'


class SupervisorUsersDirectoryView(APIView):
    """Django-Admin-style platform users directory with strict RBAC (no secrets/hashes ever exposed)."""
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        role_filter = (request.query_params.get('role') or 'ALL').upper()
        status_filter = (request.query_params.get('status') or 'all').lower()
        q = (request.query_params.get('q') or '').strip()

        try:
            page = max(1, int(request.query_params.get('page') or 1))
        except ValueError:
            page = 1
        try:
            page_size = min(100, max(10, int(request.query_params.get('page_size') or 25)))
        except ValueError:
            page_size = 25

        base_qs = User.objects.all()
        counts_raw = base_qs.values('role').annotate(c=Count('id'))
        role_counts = {'ALL': base_qs.count()}
        for choice_val, _ in User.Roles.choices:
            role_counts[choice_val] = 0
        for row in counts_raw:
            role_counts[row['role']] = row['c']

        qs = base_qs.annotate(
            annotated_orders_count=Count('orders', distinct=True),
            annotated_stores_count=Count('owned_restaurants', distinct=True),
            annotated_trips_count=Count('delivery_trips', distinct=True),
            annotated_reviews_count=Count('reviews', distinct=True) + Count('product_reviews', distinct=True),
        )

        if role_filter != 'ALL' and role_filter in dict(User.Roles.choices):
            qs = qs.filter(role=role_filter)
        if status_filter == 'active':
            qs = qs.filter(is_active=True)
        elif status_filter == 'inactive':
            qs = qs.filter(is_active=False)
        if q:
            q_filter = (
                Q(first_name__icontains=q)
                | Q(last_name__icontains=q)
                | Q(username__icontains=q)
                | Q(email__icontains=q)
                | Q(phone_number__icontains=q)
            )
            if len(q) >= 8:
                q_filter |= Q(id__icontains=q)
            qs = qs.filter(q_filter)

        total = qs.count()
        offset = (page - 1) * page_size
        rows = qs.order_by('-date_joined')[offset:offset + page_size]

        return Response({
            'actor_tier': _actor_tier(request.user),
            'total': total,
            'page': page,
            'page_size': page_size,
            'role_counts': role_counts,
            'users': [_serialize_user_row(u) for u in rows],
        })


class SupervisorUserDetailView(APIView):
    """360-degree user profile & RBAC-protected update (prevents privilege escalation & self-lockout)."""
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request, user_id):
        u = User.objects.filter(id=user_id).first()
        if not u:
            return Response({'error': 'المستخدم غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        u.annotated_orders_count = Order.objects.filter(customer=u).count()
        u.annotated_stores_count = Restaurant.objects.filter(owner=u).count()
        u.annotated_trips_count = DeliveryTrip.objects.filter(driver=u).count()
        u.annotated_reviews_count = OrderReview.objects.filter(customer=u).count() + ProductReview.objects.filter(customer=u).count()

        recent_orders = list(
            Order.objects.filter(customer=u)
            .select_related('restaurant')
            .order_by('-created_at')[:10]
            .values('id', 'order_number', 'status', 'total_amount', 'created_at', 'restaurant__name')
        )
        stores = list(
            Restaurant.objects.filter(owner=u)
            .order_by('-created_at')[:10]
            .values('id', 'name', 'store_type', 'is_active', 'is_busy', 'rating', 'rating_count')
        )
        recent_trips = list(
            DeliveryTrip.objects.filter(driver=u)
            .order_by('-offered_at')[:10]
            .values('id', 'status', 'driver_earnings', 'offered_at', 'completed_at')
        )
        order_reviews = list(
            OrderReview.objects.filter(customer=u)
            .select_related('restaurant')
            .order_by('-created_at')[:10]
            .values('id', 'food_rating', 'packaging_rating', 'restaurant_comment', 'is_hidden', 'created_at', 'restaurant__name')
        )
        public_reviews = list(
            ProductReview.objects.filter(customer=u)
            .select_related('restaurant', 'menu_item')
            .order_by('-created_at')[:10]
            .values('id', 'rating', 'comment', 'is_verified', 'is_hidden', 'created_at', 'restaurant__name', 'menu_item__name')
        )
        audit_logs = list(
            SupervisorActionLog.objects.filter(target_type='user', target_id=str(u.id))
            .select_related('actor')
            .order_by('-created_at')[:15]
            .values('id', 'action_type', 'details', 'created_at', 'actor__first_name', 'actor__username')
        )

        tier = _actor_tier(request.user)
        can_toggle_active = (
            tier == 'ADMIN'
            or (tier == 'OPS_MANAGER' and u.role != User.Roles.ADMIN and not u.is_superuser)
            or (tier == 'SUPERVISOR' and u.role in (User.Roles.CUSTOMER, User.Roles.DRIVER))
        ) and str(u.id) != str(request.user.id)
        can_edit_role = (
            (tier == 'ADMIN' or (tier == 'OPS_MANAGER' and u.role != User.Roles.ADMIN and not u.is_superuser))
            and str(u.id) != str(request.user.id)
        )
        allowed_roles = (
            [c[0] for c in User.Roles.choices]
            if tier == 'ADMIN'
            else ([User.Roles.CUSTOMER, User.Roles.DRIVER, User.Roles.MERCHANT, User.Roles.SUPERVISOR, User.Roles.OPS_MANAGER] if tier == 'OPS_MANAGER' else [])
        )

        return Response({
            'user': _serialize_user_row(u),
            'permissions': {
                'actor_tier': tier,
                'can_toggle_active': can_toggle_active,
                'can_edit_role': can_edit_role,
                'allowed_roles': allowed_roles,
                'can_edit_profile': tier in ('ADMIN', 'OPS_MANAGER') and (tier == 'ADMIN' or (u.role != User.Roles.ADMIN and not u.is_superuser)),
            },
            'recent_orders': recent_orders,
            'stores': stores,
            'recent_trips': recent_trips,
            'order_reviews': order_reviews,
            'public_reviews': public_reviews,
            'audit_logs': audit_logs,
        })

    def patch(self, request, user_id):
        u = User.objects.filter(id=user_id).first()
        if not u:
            return Response({'error': 'المستخدم غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        tier = _actor_tier(request.user)
        reason = (request.data.get('reason') or '').strip()[:255]
        is_self = str(u.id) == str(request.user.id)
        target_is_admin = u.role == User.Roles.ADMIN or u.is_superuser

        if target_is_admin and tier != 'ADMIN':
            return Response({'error': 'لا تملك صلاحية تعديل حساب أدمن.'}, status=status.HTTP_403_FORBIDDEN)

        changes = {}

        # Toggle active status
        if 'is_active' in request.data:
            new_active = bool(request.data.get('is_active'))
            if new_active != bool(u.is_active):
                if is_self:
                    return Response({'error': 'لا يمكنك تعطيل حسابك الشخصي.'}, status=status.HTTP_400_BAD_REQUEST)
                if tier == 'SUPERVISOR' and u.role not in (User.Roles.CUSTOMER, User.Roles.DRIVER):
                    return Response({'error': 'المشرف يمكنه إيقاف/تفعيل العملاء والكباتن فقط.'}, status=status.HTTP_403_FORBIDDEN)
                if target_is_admin and not new_active:
                    other_admins = User.objects.filter(Q(role=User.Roles.ADMIN) | Q(is_superuser=True), is_active=True).exclude(id=u.id).count()
                    if other_admins == 0:
                        return Response({'error': 'لا يمكن تعطيل آخر أدمن نشط في المنصة.'}, status=status.HTTP_400_BAD_REQUEST)
                changes['is_active'] = {'from': bool(u.is_active), 'to': new_active}
                u.is_active = new_active

        # Change role (strictly OPS_MANAGER / ADMIN only)
        if 'role' in request.data and request.data['role'] != u.role:
            new_role = str(request.data['role']).upper()
            if new_role not in dict(User.Roles.choices):
                return Response({'error': 'الدور المطلوب غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
            if tier == 'SUPERVISOR':
                return Response({'error': 'لا تملك صلاحية تغيير أدوار المستخدمين.'}, status=status.HTTP_403_FORBIDDEN)
            if is_self:
                return Response({'error': 'لا يمكنك تغيير دورك الشخصي.'}, status=status.HTTP_400_BAD_REQUEST)
            if new_role == User.Roles.ADMIN and tier != 'ADMIN':
                return Response({'error': 'الترقية إلى أدمن متاحة للأدمن فقط.'}, status=status.HTTP_403_FORBIDDEN)
            if target_is_admin and new_role != User.Roles.ADMIN:
                other_admins = User.objects.filter(Q(role=User.Roles.ADMIN) | Q(is_superuser=True), is_active=True).exclude(id=u.id).count()
                if other_admins == 0:
                    return Response({'error': 'لا يمكن خفض صلاحية آخر أدمن نشط في المنصة.'}, status=status.HTTP_400_BAD_REQUEST)
            changes['role'] = {'from': u.role, 'to': new_role}
            u.role = new_role

        # Basic profile fields (OPS_MANAGER / ADMIN only)
        for field in ('first_name', 'last_name', 'email', 'phone_number'):
            if field in request.data:
                if tier == 'SUPERVISOR':
                    return Response({'error': 'تعديل بيانات الحساب متاح لمدير العمليات والأدمن فقط.'}, status=status.HTTP_403_FORBIDDEN)
                new_val = (request.data.get(field) or '').strip()
                old_val = getattr(u, field, '') or ''
                if new_val != old_val:
                    changes[field] = {'from': old_val, 'to': new_val}
                    setattr(u, field, new_val)

        if not changes:
            return Response({'message': 'لم يتم تغيير أي بيانات.', 'user': _serialize_user_row(u)})

        u.save()
        if reason:
            changes['reason'] = reason
        log_supervisor_action(
            request,
            'USER_UPDATE',
            'user',
            str(u.id),
            f"{u.first_name or ''} {u.last_name or ''}".strip() or u.username,
            changes,
        )
        return Response({'message': 'تم تحديث بيانات المستخدم بنجاح.', 'user': _serialize_user_row(u)})

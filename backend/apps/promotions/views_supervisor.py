from decimal import Decimal
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.deliveries.models import SupervisorActionLog
from apps.deliveries.views_ops import IsSupervisorOrAbove, log_supervisor_action
from apps.restaurants.models import Restaurant
from .models import Coupon
from .serializers import SupervisorCouponWriteSerializer


def _serialize_supervisor_coupon(coupon: Coupon, now=None) -> dict:
    if now is None:
        now = timezone.now()
    usage_count = int(getattr(coupon, 'usage_count', None) if getattr(coupon, 'usage_count', None) is not None else coupon.usages.count())
    total_discount_given = float(
        getattr(coupon, 'total_discount_given', None)
        if getattr(coupon, 'total_discount_given', None) is not None
        else (coupon.usages.aggregate(s=Sum('discount_applied'))['s'] or Decimal('0.00'))
    )
    is_expired = bool(coupon.valid_to and coupon.valid_to < now)
    is_exhausted = bool(coupon.total_usage_limit is not None and usage_count >= coupon.total_usage_limit)
    remaining_total_uses = (
        max(0, int(coupon.total_usage_limit) - usage_count)
        if coupon.total_usage_limit is not None
        else None
    )

    return {
        'id': str(coupon.id),
        'code': coupon.code,
        'discount_type': coupon.discount_type,
        'type_display': coupon.get_discount_type_display(),
        'discount_value': float(coupon.discount_value or 0),
        'min_order_amount': float(coupon.min_order_amount or 0),
        'max_discount_amount': float(coupon.max_discount_amount) if coupon.max_discount_amount is not None else None,
        'first_order_only': bool(coupon.first_order_only),
        'is_active': bool(coupon.is_active),
        'is_expired': is_expired,
        'is_exhausted': is_exhausted,
        'is_effective_active': bool(coupon.is_active and not is_expired and not is_exhausted and coupon.valid_from <= now),
        'funded_by': coupon.funded_by,
        'funded_by_display': coupon.get_funded_by_display(),
        'restaurant': str(coupon.restaurant_id) if coupon.restaurant_id else None,
        'restaurant_name': coupon.restaurant.name if coupon.restaurant else None,
        'scope': 'STORE' if coupon.restaurant_id else 'PLATFORM',
        'valid_from': coupon.valid_from.isoformat() if coupon.valid_from else None,
        'valid_to': coupon.valid_to.isoformat() if coupon.valid_to else None,
        'max_usage_per_user': int(coupon.max_usage_per_user or 1),
        'total_usage_limit': coupon.total_usage_limit,
        'usage_count': usage_count,
        'remaining_total_uses': remaining_total_uses,
        'total_discount_given': round(total_discount_given, 2),
    }


class SupervisorCouponListCreateView(APIView):
    """
    GET  /api/v1/supervisor/promotions/coupons/?scope=all|platform|stores&status=all|active|inactive|expired&funded_by=...&restaurant_id=...&search=...
    POST /api/v1/supervisor/promotions/coupons/
    """

    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        now = timezone.now()
        scope = str(request.query_params.get('scope') or 'all').strip().lower()
        status_filter = str(request.query_params.get('status') or 'all').strip().lower()
        funded_by = str(request.query_params.get('funded_by') or 'all').strip().upper()
        restaurant_id = str(request.query_params.get('restaurant_id') or '').strip()
        search = str(request.query_params.get('search') or '').strip()

        base_qs = (
            Coupon.objects.select_related('restaurant')
            .annotate(
                usage_count=Count('usages'),
                total_discount_given=Sum('usages__discount_applied'),
            )
            .order_by('-valid_from')
        )

        # Global KPI summary across all coupons (unfiltered by scope tabs so badges always stay accurate)
        all_rows = [_serialize_supervisor_coupon(c, now=now) for c in base_qs]
        summary = {
            'total': len(all_rows),
            'active_effective': sum(1 for r in all_rows if r['is_effective_active']),
            'platform_count': sum(1 for r in all_rows if r['scope'] == 'PLATFORM'),
            'stores_count': sum(1 for r in all_rows if r['scope'] == 'STORE'),
            'total_usages': sum(r['usage_count'] for r in all_rows),
            'total_discount_given': round(sum(r['total_discount_given'] for r in all_rows), 2),
            'expired_or_exhausted': sum(1 for r in all_rows if r['is_expired'] or r['is_exhausted']),
        }

        filtered = all_rows
        if scope == 'platform':
            filtered = [r for r in filtered if r['scope'] == 'PLATFORM']
        elif scope == 'stores':
            filtered = [r for r in filtered if r['scope'] == 'STORE']

        if funded_by in ('PLATFORM', 'MERCHANT'):
            filtered = [r for r in filtered if r['funded_by'] == funded_by]

        if restaurant_id:
            filtered = [r for r in filtered if r['restaurant'] == restaurant_id]

        if status_filter == 'active':
            filtered = [r for r in filtered if r['is_effective_active']]
        elif status_filter == 'inactive':
            filtered = [r for r in filtered if not r['is_active']]
        elif status_filter == 'expired':
            filtered = [r for r in filtered if r['is_expired'] or r['is_exhausted']]

        if search:
            q = search.lower()
            filtered = [
                r
                for r in filtered
                if q in r['code'].lower() or (r['restaurant_name'] and q in r['restaurant_name'].lower())
            ]

        restaurants = [
            {'id': str(r.id), 'name': r.name}
            for r in Restaurant.objects.order_by('name')
        ]

        return Response({
            'summary': summary,
            'restaurants': restaurants,
            'coupons': filtered,
        })

    def post(self, request):
        payload = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
        rest_id = payload.get('restaurant') or payload.get('restaurant_id') or None
        restaurant = None
        if rest_id:
            restaurant = Restaurant.objects.filter(pk=rest_id).first()
            if not restaurant:
                return Response({'error': 'المتجر المحدد غير موجود'}, status=status.HTTP_404_NOT_FOUND)
            payload['restaurant'] = str(restaurant.id)
        else:
            payload['restaurant'] = None

        funded_by = str(payload.get('funded_by') or Coupon.FundedBy.PLATFORM).upper()
        if funded_by not in (Coupon.FundedBy.PLATFORM, Coupon.FundedBy.MERCHANT):
            funded_by = Coupon.FundedBy.PLATFORM
        if restaurant is None:
            funded_by = Coupon.FundedBy.PLATFORM
        payload['funded_by'] = funded_by

        serializer = SupervisorCouponWriteSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        coupon = serializer.save(restaurant=restaurant, funded_by=funded_by)

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.COUPON_CREATED,
            target_type='Coupon',
            target_id=coupon.id,
            target_name=coupon.code,
            details={
                'discount_type': coupon.discount_type,
                'discount_value': float(coupon.discount_value or 0),
                'funded_by': coupon.funded_by,
                'restaurant_name': restaurant.name if restaurant else 'المنصة كاملة',
                'total_usage_limit': coupon.total_usage_limit,
                'max_usage_per_user': coupon.max_usage_per_user,
            },
        )
        return Response(
            {
                'message': f"تم إنشاء الكوبون {coupon.code} بنجاح",
                'coupon': _serialize_supervisor_coupon(coupon),
            },
            status=status.HTTP_201_CREATED,
        )


class SupervisorCouponDetailView(APIView):
    """
    PATCH /api/v1/supervisor/promotions/coupons/<uuid:pk>/
    """

    permission_classes = [IsSupervisorOrAbove]

    def patch(self, request, pk):
        coupon = Coupon.objects.select_related('restaurant').filter(pk=pk).first()
        if not coupon:
            return Response({'error': 'الكوبون غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        payload = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
        restaurant = coupon.restaurant
        if 'restaurant' in payload or 'restaurant_id' in payload:
            rest_id = payload.get('restaurant') or payload.get('restaurant_id') or None
            if rest_id:
                restaurant = Restaurant.objects.filter(pk=rest_id).first()
                if not restaurant:
                    return Response({'error': 'المتجر المحدد غير موجود'}, status=status.HTTP_404_NOT_FOUND)
                payload['restaurant'] = str(restaurant.id)
            else:
                restaurant = None
                payload['restaurant'] = None
                payload['funded_by'] = Coupon.FundedBy.PLATFORM

        serializer = SupervisorCouponWriteSerializer(coupon, data=payload, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = serializer.save(restaurant=restaurant)

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.COUPON_UPDATED,
            target_type='Coupon',
            target_id=updated.id,
            target_name=updated.code,
            details={
                'is_active': updated.is_active,
                'valid_to': updated.valid_to.isoformat() if updated.valid_to else None,
                'total_usage_limit': updated.total_usage_limit,
                'max_usage_per_user': updated.max_usage_per_user,
                'funded_by': updated.funded_by,
                'restaurant_name': restaurant.name if restaurant else 'المنصة كاملة',
            },
        )
        return Response({
            'message': f"تم تحديث الكوبون {updated.code} بنجاح",
            'coupon': _serialize_supervisor_coupon(updated),
        })


class SupervisorCouponToggleView(APIView):
    """
    POST /api/v1/supervisor/promotions/coupons/<uuid:pk>/toggle/
    Allows supervisor to enable/disable ANY platform or store coupon.
    """

    permission_classes = [IsSupervisorOrAbove]

    def post(self, request, pk):
        coupon = Coupon.objects.select_related('restaurant').filter(pk=pk).first()
        if not coupon:
            return Response({'error': 'الكوبون غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        coupon.is_active = not coupon.is_active
        coupon.save(update_fields=['is_active'])

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.COUPON_TOGGLED,
            target_type='Coupon',
            target_id=coupon.id,
            target_name=coupon.code,
            details={
                'is_active': coupon.is_active,
                'funded_by': coupon.funded_by,
                'restaurant_name': coupon.restaurant.name if coupon.restaurant else 'المنصة كاملة',
            },
        )

        return Response({
            'id': str(coupon.id),
            'code': coupon.code,
            'is_active': coupon.is_active,
            'message': f"تم {'تفعيل' if coupon.is_active else 'تعطيل'} الكوبون {coupon.code}",
            'coupon': _serialize_supervisor_coupon(coupon),
        })

from decimal import Decimal
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.deliveries.models import SupervisorActionLog
from apps.deliveries.views_ops import IsSupervisorOrAbove, log_supervisor_action
from apps.menus.models import MenuCategory, MenuItem
from apps.restaurants.models import Restaurant, StoreSector
from .models import Coupon, PromoBanner
from .serializers import PromoBannerSerializer, SupervisorCouponWriteSerializer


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
        'exclude_discounted_items': bool(coupon.exclude_discounted_items),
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


def _invalidate_catalog():
    from apps.restaurants.views import invalidate_search_cache
    invalidate_search_cache()


def _serialize_offer_item(item: MenuItem, now=None) -> dict:
    pricing = item.get_pricing_info(now=now)
    rest = item.category.restaurant
    return {
        'target_kind': 'ITEM',
        'target_id': str(item.id),
        'name': item.name,
        'category_name': item.category.name,
        'restaurant_id': str(rest.id),
        'restaurant_name': rest.name,
        'original_price': float(pricing['original_price']),
        'effective_price': float(pricing['effective_price']),
        'discount_type': item.discount_type,
        'discount_value': float(item.discount_value or 0),
        'discount_percent': int(pricing['discount_percent']),
        'starts_at': item.discount_starts_at.isoformat() if item.discount_starts_at else None,
        'ends_at': item.discount_ends_at.isoformat() if item.discount_ends_at else None,
        'is_effective_active': bool(pricing['has_discount'] and pricing['discount_source'] == 'ITEM'),
        'discount_disabled_by_supervisor': bool(item.discount_disabled_by_supervisor),
        'is_available': bool(item.is_available),
    }


def _serialize_offer_category(cat: MenuCategory, now=None) -> dict:
    pct = cat.get_active_discount_percent(now=now)
    rest = cat.restaurant
    return {
        'target_kind': 'CATEGORY',
        'target_id': str(cat.id),
        'name': cat.name,
        'category_name': cat.name,
        'restaurant_id': str(rest.id),
        'restaurant_name': rest.name,
        'original_price': None,
        'effective_price': None,
        'discount_type': cat.discount_type,
        'discount_value': float(cat.discount_value or 0),
        'discount_percent': int(round(float(pct))) if pct is not None else int(round(float(cat.discount_value or 0))),
        'starts_at': cat.discount_starts_at.isoformat() if cat.discount_starts_at else None,
        'ends_at': cat.discount_ends_at.isoformat() if cat.discount_ends_at else None,
        'is_effective_active': pct is not None,
        'discount_disabled_by_supervisor': bool(cat.discount_disabled_by_supervisor),
        'is_available': True,
    }


class SupervisorOfferListView(APIView):
    """GET /api/v1/supervisor/promotions/offers/"""
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        now = timezone.now()
        restaurant_id = str(request.query_params.get('restaurant_id') or '').strip()
        status_filter = str(request.query_params.get('status') or 'all').strip().lower()
        search = str(request.query_params.get('search') or '').strip().lower()

        items_qs = (
            MenuItem.objects.select_related('category', 'category__restaurant')
            .filter(~Q(discount_type=MenuItem.DiscountType.NONE) | Q(discount_disabled_by_supervisor=True))
            .order_by('-created_at')
        )
        cats_qs = (
            MenuCategory.objects.select_related('restaurant')
            .filter(~Q(discount_type=MenuCategory.DiscountType.NONE) | Q(discount_disabled_by_supervisor=True))
            .order_by('restaurant__name', 'name')
        )

        all_rows = (
            [_serialize_offer_category(c, now=now) for c in cats_qs]
            + [_serialize_offer_item(i, now=now) for i in items_qs]
        )

        summary = {
            'total_offers': len(all_rows),
            'active_item_offers': sum(1 for r in all_rows if r['target_kind'] == 'ITEM' and r['is_effective_active']),
            'active_category_offers': sum(1 for r in all_rows if r['target_kind'] == 'CATEGORY' and r['is_effective_active']),
            'disabled_offers': sum(1 for r in all_rows if r['discount_disabled_by_supervisor']),
            'stores_with_offers': len({r['restaurant_id'] for r in all_rows if r['is_effective_active']}),
        }

        filtered = all_rows
        if restaurant_id:
            filtered = [r for r in filtered if r['restaurant_id'] == restaurant_id]
        if status_filter == 'active':
            filtered = [r for r in filtered if r['is_effective_active']]
        elif status_filter == 'disabled':
            filtered = [r for r in filtered if r['discount_disabled_by_supervisor']]
        if search:
            filtered = [
                r for r in filtered
                if search in r['name'].lower() or search in r['restaurant_name'].lower() or search in r['category_name'].lower()
            ]

        restaurants = [{'id': str(r.id), 'name': r.name} for r in Restaurant.objects.order_by('name')]
        return Response({'summary': summary, 'restaurants': restaurants, 'offers': filtered})


class SupervisorOfferToggleView(APIView):
    """POST /api/v1/supervisor/promotions/offers/toggle/"""
    permission_classes = [IsSupervisorOrAbove]

    def post(self, request):
        target_kind = str(request.data.get('target_kind') or 'ITEM').strip().upper()
        target_id = request.data.get('target_id')
        if not target_id:
            return Response({'error': 'معرف العرض مطلوب'}, status=status.HTTP_400_BAD_REQUEST)

        if target_kind == 'CATEGORY':
            obj = MenuCategory.objects.select_related('restaurant').filter(pk=target_id).first()
            if not obj:
                return Response({'error': 'القسم غير موجود'}, status=status.HTTP_404_NOT_FOUND)
            disable = request.data.get('disable')
            obj.discount_disabled_by_supervisor = (not obj.discount_disabled_by_supervisor) if disable is None else bool(disable)
            obj.save(update_fields=['discount_disabled_by_supervisor'])
            _invalidate_catalog()
            row = _serialize_offer_category(obj)
            rest_name = obj.restaurant.name
        else:
            obj = MenuItem.objects.select_related('category', 'category__restaurant').filter(pk=target_id).first()
            if not obj:
                return Response({'error': 'المنتج غير موجود'}, status=status.HTTP_404_NOT_FOUND)
            disable = request.data.get('disable')
            obj.discount_disabled_by_supervisor = (not obj.discount_disabled_by_supervisor) if disable is None else bool(disable)
            obj.save(update_fields=['discount_disabled_by_supervisor'])
            _invalidate_catalog()
            row = _serialize_offer_item(obj)
            rest_name = obj.category.restaurant.name

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.OFFER_DISABLED,
            target_type=target_kind,
            target_id=obj.id,
            target_name=obj.name,
            details={
                'restaurant_name': rest_name,
                'discount_disabled_by_supervisor': obj.discount_disabled_by_supervisor,
            },
        )
        action_label = 'إيقاف العرض رقابياً' if obj.discount_disabled_by_supervisor else 'إعادة السماح بالعرض'
        return Response({'message': f'تم {action_label} لـ "{obj.name}"', 'offer': row})


class SupervisorBannerListCreateView(APIView):
    """GET/POST /api/v1/supervisor/promotions/banners/"""
    permission_classes = [IsSupervisorOrAbove]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        banners = PromoBanner.objects.select_related('target_restaurant').order_by('sort_order', '-created_at')
        data = PromoBannerSerializer(banners, many=True, context={'request': request}).data
        restaurants = [{'id': str(r.id), 'name': r.name} for r in Restaurant.objects.order_by('name')]
        sectors = [{'code': s.code, 'name': s.name} for s in StoreSector.objects.filter(is_active=True).order_by('sort_order', 'name')]
        summary = {
            'total': len(data),
            'active_now': sum(1 for b in data if b['is_currently_active']),
            'inactive': sum(1 for b in data if not b['is_active']),
        }
        return Response({'summary': summary, 'banners': data, 'restaurants': restaurants, 'sectors': sectors})

    def post(self, request):
        serializer = PromoBannerSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        banner = serializer.save()
        _invalidate_catalog()

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.BANNER_CREATED,
            target_type='PromoBanner',
            target_id=banner.id,
            target_name=banner.title,
            details={'target_type': banner.target_type, 'coupon_code': banner.coupon_code},
        )
        return Response(
            {
                'message': f'تم إضافة البنر "{banner.title}" بنجاح',
                'banner': PromoBannerSerializer(banner, context={'request': request}).data,
            },
            status=status.HTTP_201_CREATED,
        )


class SupervisorBannerDetailView(APIView):
    """PATCH/DELETE /api/v1/supervisor/promotions/banners/<uuid:pk>/"""
    permission_classes = [IsSupervisorOrAbove]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def patch(self, request, pk):
        banner = PromoBanner.objects.select_related('target_restaurant').filter(pk=pk).first()
        if not banner:
            return Response({'error': 'البنر غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        serializer = PromoBannerSerializer(banner, data=request.data, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        _invalidate_catalog()

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.BANNER_UPDATED,
            target_type='PromoBanner',
            target_id=updated.id,
            target_name=updated.title,
            details={'is_active': updated.is_active, 'target_type': updated.target_type},
        )
        return Response({
            'message': f'تم تحديث البنر "{updated.title}"',
            'banner': PromoBannerSerializer(updated, context={'request': request}).data,
        })

    def delete(self, request, pk):
        banner = PromoBanner.objects.filter(pk=pk).first()
        if not banner:
            return Response({'error': 'البنر غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        title = banner.title
        banner_id = banner.id
        banner.delete()
        _invalidate_catalog()
        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.BANNER_TOGGLED,
            target_type='PromoBanner',
            target_id=banner_id,
            target_name=title,
            details={'deleted': True},
        )
        return Response({'message': f'تم حذف البنر "{title}"'})


class SupervisorBannerToggleView(APIView):
    """POST /api/v1/supervisor/promotions/banners/<uuid:pk>/toggle/"""
    permission_classes = [IsSupervisorOrAbove]

    def post(self, request, pk):
        banner = PromoBanner.objects.select_related('target_restaurant').filter(pk=pk).first()
        if not banner:
            return Response({'error': 'البنر غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        banner.is_active = not banner.is_active
        banner.save(update_fields=['is_active'])
        _invalidate_catalog()
        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.BANNER_TOGGLED,
            target_type='PromoBanner',
            target_id=banner.id,
            target_name=banner.title,
            details={'is_active': banner.is_active},
        )
        return Response({
            'message': f"تم {'تفعيل' if banner.is_active else 'تعطيل'} البنر \"{banner.title}\"",
            'banner': PromoBannerSerializer(banner, context={'request': request}).data,
        })

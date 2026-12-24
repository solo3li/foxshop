from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.generics import ListCreateAPIView
from django.utils import timezone
from django.db import models
from django.db.models import Count, F, Q
from decimal import Decimal
from core.cache_utils import (
    PreSerializedJSONResponse,
    dumps_json_bytes,
    get_cached_bytes,
    get_coupons_version,
    invalidate_coupons_cache,
    set_cached_bytes,
)
from .models import Coupon, CouponUsage
from .serializers import (
    ValidateCouponInputSerializer,
    CouponDetailSerializer,
    MerchantCouponSerializer
)
from .services import validate_coupon_eligibility
from apps.restaurants.models import Restaurant


class CustomerValidateCouponView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = ValidateCouponInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        code = serializer.validated_data['code'].strip().upper()
        subtotal = serializer.validated_data['subtotal']
        eligible_subtotal = serializer.validated_data.get('eligible_subtotal')
        delivery_fee = serializer.validated_data.get('delivery_fee', Decimal('0.00'))
        restaurant_id = serializer.validated_data.get('restaurant_id')
        preview_mode = bool(serializer.validated_data.get('preview_mode', False))

        coupon = Coupon.objects.select_related('restaurant').annotate(usage_count=Count('usages')).filter(code=code).first()
        if not coupon:
            return Response({'error': 'كوبون الخصم غير صالح أو منتهي الصلاحية'}, status=status.HTTP_400_BAD_REQUEST)

        from rest_framework import serializers as drf_serializers
        try:
            discount_amount, preview_note = validate_coupon_eligibility(
                coupon=coupon,
                user=request.user,
                subtotal=subtotal,
                delivery_fee=delivery_fee,
                restaurant_id=restaurant_id,
                preview_mode=preview_mode,
                eligible_subtotal=eligible_subtotal,
            )
        except drf_serializers.ValidationError as exc:
            detail = exc.detail
            if isinstance(detail, dict):
                first_val = next(iter(detail.values()), 'كوبون الخصم غير صالح')
                msg = first_val[0] if isinstance(first_val, list) and first_val else str(first_val)
            elif isinstance(detail, list) and detail:
                msg = str(detail[0])
            else:
                msg = str(detail)
            return Response({'error': msg}, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'valid': True,
            'code': coupon.code,
            'discount_type': coupon.discount_type,
            'is_free_delivery': coupon.discount_type == Coupon.DiscountTypes.FREE_DELIVERY,
            'discount_amount': discount_amount,
            'final_subtotal': max(Decimal('0.00'), subtotal - discount_amount),
            'note': preview_note,
            'coupon': CouponDetailSerializer(coupon).data,
        }, status=status.HTTP_200_OK)


class CustomerListCouponsView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        restaurant_id = request.query_params.get('restaurant_id') or ''
        include_stores = '1' if request.query_params.get('include_stores') == '1' else '0'
        ver = get_coupons_version()
        cache_key = f'foxshop:coupons:v{ver}:{restaurant_id or "platform"}:{include_stores}'

        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(
                cached_bytes,
                status=status.HTTP_200_OK,
                headers={'X-Cache': 'HIT', 'Cache-Control': 'public, max-age=60, stale-while-revalidate=120'},
            )

        now = timezone.now()
        qs = (
            Coupon.objects.select_related('restaurant')
            .annotate(usage_count=Count('usages'))
            .filter(is_active=True, valid_from__lte=now, valid_to__gte=now)
            .filter(Q(total_usage_limit__isnull=True) | Q(usage_count__lt=F('total_usage_limit')))
        )
        if restaurant_id:
            qs = qs.filter(models.Q(restaurant__isnull=True) | models.Q(restaurant_id=restaurant_id))
        elif include_stores != '1':
            qs = qs.filter(restaurant__isnull=True)

        coupons = qs.order_by('-discount_value')
        serializer = CouponDetailSerializer(coupons, many=True)
        raw_bytes = dumps_json_bytes(serializer.data)
        set_cached_bytes(cache_key, raw_bytes, 120)
        return PreSerializedJSONResponse(
            raw_bytes,
            status=status.HTTP_200_OK,
            headers={'X-Cache': 'MISS', 'Cache-Control': 'public, max-age=60, stale-while-revalidate=120'},
        )


# --- Merchant Coupons APIs ---

class MerchantCouponListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _get_merchant_restaurants(self, request):
        if request.user.is_staff or request.user.is_superuser or getattr(request.user, 'role', '') == 'ADMIN':
            return Restaurant.objects.all()
        return request.user.owned_restaurants.all()

    def get(self, request):
        restaurants = self._get_merchant_restaurants(request)
        if not restaurants.exists():
            return Response({'error': 'المستخدم الحالي ليس لديه متجر مسجل'}, status=status.HTTP_403_FORBIDDEN)

        coupons = (
            Coupon.objects.filter(restaurant__in=restaurants)
            .select_related('restaurant')
            .annotate(usage_count=Count('usages'))
            .order_by('-valid_from')
        )
        serializer = MerchantCouponSerializer(coupons, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        restaurants = self._get_merchant_restaurants(request)
        if not restaurants.exists():
            return Response({'error': 'المستخدم الحالي ليس لديه متجر مسجل'}, status=status.HTTP_403_FORBIDDEN)

        requested_rest_id = request.data.get('restaurant') or request.data.get('restaurant_id')
        restaurant = None
        if requested_rest_id:
            restaurant = restaurants.filter(id=requested_rest_id).first()
        if not restaurant:
            restaurant = restaurants.first()

        serializer = MerchantCouponSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        coupon = serializer.save(
            restaurant=restaurant,
            funded_by=Coupon.FundedBy.MERCHANT
        )
        invalidate_coupons_cache()
        return Response(MerchantCouponSerializer(coupon).data, status=status.HTTP_201_CREATED)


class MerchantCouponToggleView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            if request.user.is_staff or request.user.is_superuser or getattr(request.user, 'role', '') == 'ADMIN':
                coupon = Coupon.objects.select_related('restaurant').get(id=pk)
            else:
                coupon = Coupon.objects.select_related('restaurant').get(id=pk, restaurant__owner=request.user)
        except Coupon.DoesNotExist:
            return Response({'error': 'الكوبون غير موجود أو ليس لديك صلاحية تعديله'}, status=status.HTTP_404_NOT_FOUND)

        coupon.is_active = not coupon.is_active
        coupon.save(update_fields=['is_active'])
        invalidate_coupons_cache()

        return Response({
            'id': coupon.id,
            'code': coupon.code,
            'is_active': coupon.is_active,
            'message': f"تم {'تفعيل' if coupon.is_active else 'تعطيل'} الكوبون {coupon.code} بنجاح"
        }, status=status.HTTP_200_OK)

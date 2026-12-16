from decimal import Decimal
from django.utils import timezone
from rest_framework import serializers

from apps.orders.models import Order
from .models import Coupon, CouponUsage


def validate_coupon_eligibility(
    *,
    coupon: Coupon,
    user,
    subtotal: Decimal,
    delivery_fee: Decimal = Decimal('0.00'),
    restaurant_id=None,
    preview_mode: bool = False,
    eligible_subtotal: Decimal | None = None,
) -> tuple[Decimal, str | None]:
    """
    Shared single source of truth for coupon eligibility & discount calculation.
    Raises serializers.ValidationError on ineligible coupon; returns (discount_amount, preview_note).
    """
    now = timezone.now()
    if not coupon.is_active or coupon.valid_from > now or coupon.valid_to < now:
        raise serializers.ValidationError({'coupon_code': 'كوبون الخصم غير صالح أو منتهي الصلاحية'})

    preview_note: str | None = None
    if coupon.restaurant_id:
        if restaurant_id:
            if str(coupon.restaurant_id) != str(restaurant_id):
                store_title = coupon.restaurant.name if coupon.restaurant else 'متجر آخر'
                raise serializers.ValidationError({
                    'coupon_code': f'هذا الكوبون صالح فقط للطلب من {store_title}'
                })
        elif not preview_mode:
            store_title = coupon.restaurant.name if coupon.restaurant else 'متجر محدد'
            raise serializers.ValidationError({
                'coupon_code': f'هذا الكوبون خاص بـ "{store_title}" فقط وغير متاح لهذا الطلب'
            })
        else:
            store_title = coupon.restaurant.name if coupon.restaurant else 'متجر محدد'
            preview_note = f'متاح فقط عند الطلب من: {store_title}'

    if coupon.total_usage_limit is not None:
        total_used = CouponUsage.objects.filter(coupon=coupon).count()
        if total_used >= coupon.total_usage_limit:
            raise serializers.ValidationError({'coupon_code': 'لقد وصل هذا الكوبون إلى الحد الأقصى الإجمالي للاستخدام'})

    usage_count = CouponUsage.objects.filter(coupon=coupon, user=user).count()
    if usage_count >= coupon.max_usage_per_user:
        raise serializers.ValidationError({'coupon_code': 'لقد استنفدت الحد الأقصى المسموح لاستخدام هذا الكوبون'})

    if coupon.first_order_only:
        has_previous_order = Order.objects.filter(customer=user).exclude(status=Order.Status.CANCELLED).exists()
        if has_previous_order:
            raise serializers.ValidationError({'coupon_code': 'هذا الكوبون مخصص للعملاء الجدد وللطلب الأول فقط'})

    effective_subtotal = Decimal(str(subtotal))
    if coupon.exclude_discounted_items and eligible_subtotal is not None:
        effective_subtotal = Decimal(str(eligible_subtotal))
        if effective_subtotal <= Decimal('0.00'):
            raise serializers.ValidationError({
                'coupon_code': 'هذا الكوبون لا يسري على المنتجات التي عليها عروض خصم، ولا توجد أصناف أخرى بالسلة'
            })

    if effective_subtotal < coupon.min_order_amount:
        raise serializers.ValidationError({
            'coupon_code': f'الحد الأدنى لقيمة الأصناف المؤهلة لتطبيق هذا الكوبون هو {coupon.min_order_amount}'
        })

    discount_amount = coupon.calculate_discount(effective_subtotal, delivery_fee)
    return discount_amount, preview_note

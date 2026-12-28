from rest_framework import serializers
from django.utils import timezone
from .models import OrderReview, ProductReview, ReviewReply, ReviewReport
from apps.orders.models import Order, OrderItem


def _mask_customer_name(user):
    if not user:
        return 'عميل ناولني'
    first = (getattr(user, 'first_name', '') or '').strip()
    last = (getattr(user, 'last_name', '') or '').strip()
    if first and last:
        return f"{first} {last[0]}."
    if first:
        return first
    return (getattr(user, 'username', '') or 'عميل ناولني')[:12]


class ReviewReplySerializer(serializers.ModelSerializer):
    author_name = serializers.SerializerMethodField()
    role_label = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()

    class Meta:
        model = ReviewReply
        fields = [
            'id', 'author_name', 'author_role', 'role_label',
            'body', 'is_hidden', 'hidden_reason', 'created_at', 'can_delete',
        ]

    def get_author_name(self, obj):
        if obj.author_role == ReviewReply.AuthorRole.MERCHANT:
            if obj.order_review_id and obj.order_review and obj.order_review.restaurant:
                return obj.order_review.restaurant.name
            if obj.product_review_id and obj.product_review and obj.product_review.restaurant:
                return obj.product_review.restaurant.name
            return 'المتجر'
        if obj.author_role in (ReviewReply.AuthorRole.SUPERVISOR, ReviewReply.AuthorRole.ADMIN):
            return 'إدارة ناولني'
        return _mask_customer_name(obj.author)

    def get_role_label(self, obj):
        return obj.get_author_role_display()

    def get_can_delete(self, obj):
        req = self.context.get('request')
        if not req or not req.user or not req.user.is_authenticated:
            return False
        return str(obj.author_id) == str(req.user.id)


class OrderReviewCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderReview
        fields = [
            'food_rating', 'packaging_rating', 'restaurant_comment',
            'delivery_speed_rating', 'driver_rating', 'driver_comment',
        ]

    def validate(self, attrs):
        order_id = self.context.get('order_id')
        user = self.context['request'].user

        try:
            order = Order.objects.select_related('restaurant', 'delivery_trip__driver').get(id=order_id, customer=user)
        except Order.DoesNotExist:
            raise serializers.ValidationError("الطلب غير موجود أو لا ينتمي لحسابك.")

        if order.status != Order.Status.DELIVERED:
            raise serializers.ValidationError("لا يمكن تقييم الطلب إلا بعد استلامه بنجاح.")

        if hasattr(order, 'review'):
            raise serializers.ValidationError("تم تقييم هذا الطلب مسبقاً.")

        attrs['order'] = order
        attrs['customer'] = user
        attrs['restaurant'] = order.restaurant
        if hasattr(order, 'delivery_trip') and order.delivery_trip and order.delivery_trip.driver:
            attrs['driver'] = order.delivery_trip.driver

        return attrs

    def create(self, validated_data):
        return OrderReview.objects.create(**validated_data)


class OrderReviewDetailSerializer(serializers.ModelSerializer):
    customer_name = serializers.SerializerMethodField()
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    order_number = serializers.CharField(source='order.order_number', read_only=True)
    overall_rating = serializers.SerializerMethodField()
    is_verified = serializers.SerializerMethodField()
    replies = serializers.SerializerMethodField()
    open_reports_count = serializers.SerializerMethodField()
    review_type = serializers.SerializerMethodField()

    class Meta:
        model = OrderReview
        fields = [
            'id', 'review_type', 'order', 'order_number', 'customer_name',
            'restaurant', 'restaurant_name', 'is_verified', 'overall_rating',
            'food_rating', 'packaging_rating', 'restaurant_comment',
            'delivery_speed_rating', 'driver_rating', 'driver_comment',
            'merchant_reply', 'merchant_replied_at',
            'supervisor_reply', 'supervisor_replied_at',
            'is_hidden', 'hidden_reason', 'replies', 'open_reports_count',
            'created_at',
        ]

    def get_review_type(self, obj):
        return 'order_review'

    def get_customer_name(self, obj):
        return _mask_customer_name(obj.customer)

    def get_overall_rating(self, obj):
        return round((float(obj.food_rating) + float(obj.packaging_rating)) / 2.0, 1)

    def get_is_verified(self, obj):
        return True

    def get_replies(self, obj):
        include_hidden = bool(self.context.get('include_hidden'))
        qs = obj.replies.select_related('author', 'order_review__restaurant', 'product_review__restaurant')
        if not include_hidden:
            qs = qs.filter(is_hidden=False)
        return ReviewReplySerializer(qs, many=True, context=self.context).data

    def get_open_reports_count(self, obj):
        if hasattr(obj, 'annotated_open_reports'):
            return obj.annotated_open_reports
        return obj.reports.filter(status=ReviewReport.Status.OPEN).count()


class ProductReviewSerializer(serializers.ModelSerializer):
    customer_name = serializers.SerializerMethodField()
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    menu_item_name = serializers.SerializerMethodField()
    replies = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()
    open_reports_count = serializers.SerializerMethodField()
    review_type = serializers.SerializerMethodField()

    class Meta:
        model = ProductReview
        fields = [
            'id', 'review_type', 'restaurant', 'restaurant_name',
            'menu_item', 'menu_item_name', 'customer_name',
            'is_verified', 'rating', 'comment', 'helpful_count',
            'is_hidden', 'hidden_reason', 'replies', 'can_delete',
            'open_reports_count', 'created_at',
        ]

    def get_review_type(self, obj):
        return 'product_review' if obj.menu_item_id else 'store_comment'

    def get_customer_name(self, obj):
        return _mask_customer_name(obj.customer)

    def get_menu_item_name(self, obj):
        return obj.menu_item.name if obj.menu_item_id and obj.menu_item else None

    def get_replies(self, obj):
        include_hidden = bool(self.context.get('include_hidden'))
        qs = obj.replies.select_related('author', 'order_review__restaurant', 'product_review__restaurant')
        if not include_hidden:
            qs = qs.filter(is_hidden=False)
        return ReviewReplySerializer(qs, many=True, context=self.context).data

    def get_can_delete(self, obj):
        req = self.context.get('request')
        if not req or not req.user or not req.user.is_authenticated:
            return False
        return str(obj.customer_id) == str(req.user.id)

    def get_open_reports_count(self, obj):
        if hasattr(obj, 'annotated_open_reports'):
            return obj.annotated_open_reports
        return obj.reports.filter(status=ReviewReport.Status.OPEN).count()


class MerchantReplySerializer(serializers.Serializer):
    reply = serializers.CharField(max_length=1000, required=True, allow_blank=False)

    def update(self, instance, validated_data):
        instance.merchant_reply = validated_data['reply'].strip()
        instance.merchant_replied_at = timezone.now()
        instance.save(update_fields=['merchant_reply', 'merchant_replied_at'])
        return instance


def find_unreviewed_order_item(user, menu_item_id):
    """Return a delivered OrderItem belonging to user for menu_item_id with no verified rating yet."""
    if not user or not user.is_authenticated:
        return None
    return (
        OrderItem.objects.filter(
            order__customer=user,
            order__status=Order.Status.DELIVERED,
            menu_item_id=menu_item_id,
        )
        .exclude(product_reviews__is_verified=True, product_reviews__rating__isnull=False)
        .select_related('order')
        .order_by('-order__created_at')
        .first()
    )

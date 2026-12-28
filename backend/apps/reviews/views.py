from django.db.models import Avg, Count, F, Q
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.deliveries.views_ops import (
    IsOpsManagerOrAdmin,
    IsSupervisorOrAbove,
    log_supervisor_action,
)
from apps.menus.models import MenuItem
from apps.restaurants.models import Restaurant
from .models import (
    OrderReview,
    ProductReview,
    ReviewReply,
    ReviewReport,
    recalculate_driver_rating,
    recalculate_item_rating,
    recalculate_restaurant_rating,
)
from .serializers import (
    MerchantReplySerializer,
    OrderReviewCreateSerializer,
    OrderReviewDetailSerializer,
    ProductReviewSerializer,
    ReviewReplySerializer,
    find_unreviewed_order_item,
)


def _histogram_from_ratings(values):
    counts = {str(i): 0 for i in range(1, 6)}
    for v in values:
        try:
            k = str(max(1, min(5, int(round(float(v))))))
            counts[k] += 1
        except Exception:
            continue
    return counts


class CustomerCreateOrderReviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, order_id):
        review = OrderReview.objects.filter(order_id=order_id, customer=request.user).first()
        if not review:
            return Response({'review': None})
        return Response({
            'review': OrderReviewDetailSerializer(review, context={'request': request}).data
        })

    def post(self, request, order_id):
        serializer = OrderReviewCreateSerializer(
            data=request.data,
            context={'request': request, 'order_id': order_id},
        )
        serializer.is_valid(raise_exception=True)
        review = serializer.save()
        return Response({
            'message': 'تم نشر تقييمك بنجاح، شكراً لمشاركتك!',
            'review': OrderReviewDetailSerializer(review, context={'request': request}).data,
        }, status=status.HTTP_201_CREATED)


class RestaurantReviewsListView(APIView):
    """Public summary + histogram + verified OrderReviews + public store comments."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, restaurant_id):
        try:
            restaurant = Restaurant.objects.get(id=restaurant_id)
        except Restaurant.DoesNotExist:
            return Response({'error': 'المتجر غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        filter_mode = (request.query_params.get('filter') or 'all').lower()
        sort_mode = (request.query_params.get('sort') or 'newest').lower()

        verified_qs = (
            OrderReview.objects.filter(restaurant=restaurant, is_hidden=False)
            .select_related('customer', 'restaurant', 'order')
            .prefetch_related('replies__author')
        )
        raw_ratings = list(
            verified_qs.annotate(avg_val=(F('food_rating') + F('packaging_rating')) / 2.0)
            .values_list('avg_val', flat=True)
        )
        histogram = _histogram_from_ratings(raw_ratings)
        verified_count = len(raw_ratings)
        avg_rating = round(sum(float(x) for x in raw_ratings) / verified_count, 2) if verified_count > 0 else 0.0

        comments_qs = (
            ProductReview.objects.filter(
                restaurant=restaurant,
                menu_item__isnull=True,
                is_hidden=False,
            )
            .select_related('customer', 'restaurant')
            .prefetch_related('replies__author')
        )

        # Apply filters
        if filter_mode in ('1', '2', '3', '4', '5'):
            target = int(filter_mode)
            verified_qs = verified_qs.annotate(avg_val=(F('food_rating') + F('packaging_rating')) / 2.0).filter(
                avg_val__gte=target - 0.49, avg_val__lt=target + 0.5
            )
            comments_qs = comments_qs.none()
        elif filter_mode == 'verified':
            comments_qs = comments_qs.none()
        elif filter_mode == 'commented':
            verified_qs = verified_qs.exclude(restaurant_comment='')
        elif filter_mode == 'public':
            verified_qs = verified_qs.none()

        # Sorting
        if sort_mode == 'highest':
            verified_qs = verified_qs.order_by('-food_rating', '-packaging_rating', '-created_at')
        elif sort_mode == 'lowest':
            verified_qs = verified_qs.order_by('food_rating', 'packaging_rating', '-created_at')
        else:
            verified_qs = verified_qs.order_by('-created_at')

        ctx = {'request': request, 'include_hidden': False}
        order_reviews = OrderReviewDetailSerializer(verified_qs[:60], many=True, context=ctx).data
        public_comments = ProductReviewSerializer(comments_qs[:60], many=True, context=ctx).data

        return Response({
            'summary': {
                'rating': avg_rating,
                'rating_count': verified_count,
                'comments_count': ProductReview.objects.filter(
                    restaurant=restaurant, menu_item__isnull=True, is_hidden=False
                ).count(),
                'histogram': histogram,
            },
            'order_reviews': order_reviews,
            'public_comments': public_comments,
        })


class CustomerCreateStoreCommentView(APIView):
    """Public store comment/question (never affects Restaurant.rating)."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, restaurant_id):
        try:
            restaurant = Restaurant.objects.get(id=restaurant_id)
        except Restaurant.DoesNotExist:
            return Response({'error': 'المتجر غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        body = (request.data.get('comment') or '').strip()
        if not body:
            return Response({'error': 'يرجى كتابة نص التعليق أو السؤال.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(body) > 1500:
            return Response({'error': 'الحد الأقصى للتعليق 1500 حرف.'}, status=status.HTTP_400_BAD_REQUEST)

        comment_obj = ProductReview.objects.create(
            restaurant=restaurant,
            menu_item=None,
            customer=request.user,
            is_verified=False,
            rating=None,
            comment=body,
        )
        return Response({
            'message': 'تم نشر تعليقك بنجاح.',
            'review': ProductReviewSerializer(comment_obj, context={'request': request}).data,
        }, status=status.HTTP_201_CREATED)


class ProductReviewsListCreateView(APIView):
    """GET summary/list for a MenuItem; POST verified rating or public comment/question."""

    def get_permissions(self):
        if self.request.method == 'GET':
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def get(self, request, item_id):
        try:
            item = MenuItem.objects.select_related('category__restaurant').get(id=item_id)
        except MenuItem.DoesNotExist:
            return Response({'error': 'المنتج غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        filter_mode = (request.query_params.get('filter') or 'all').lower()
        sort_mode = (request.query_params.get('sort') or 'newest').lower()

        qs = (
            ProductReview.objects.filter(menu_item=item, is_hidden=False)
            .select_related('customer', 'restaurant', 'menu_item')
            .prefetch_related('replies__author')
        )
        verified_ratings = list(
            qs.filter(is_verified=True, rating__isnull=False).values_list('rating', flat=True)
        )
        histogram = _histogram_from_ratings(verified_ratings)
        verified_count = len(verified_ratings)
        avg_rating = round(sum(verified_ratings) / verified_count, 2) if verified_count > 0 else 0.0

        if filter_mode == 'verified':
            qs = qs.filter(is_verified=True)
        elif filter_mode == 'public':
            qs = qs.filter(is_verified=False)
        elif filter_mode == 'commented':
            qs = qs.exclude(comment='')
        elif filter_mode in ('1', '2', '3', '4', '5'):
            qs = qs.filter(is_verified=True, rating=int(filter_mode))

        if sort_mode == 'highest':
            qs = qs.order_by(F('rating').desc(nulls_last=True), '-created_at')
        elif sort_mode == 'lowest':
            qs = qs.order_by(F('rating').asc(nulls_last=True), '-created_at')
        else:
            qs = qs.order_by('-created_at')

        unreviewed_oi = find_unreviewed_order_item(request.user, item.id)

        return Response({
            'summary': {
                'rating': avg_rating,
                'rating_count': verified_count,
                'comments_count': ProductReview.objects.filter(menu_item=item, is_hidden=False).count(),
                'histogram': histogram,
                'can_rate': bool(unreviewed_oi),
            },
            'reviews': ProductReviewSerializer(qs[:80], many=True, context={'request': request}).data,
        })

    def post(self, request, item_id):
        try:
            item = MenuItem.objects.select_related('category__restaurant').get(id=item_id)
        except MenuItem.DoesNotExist:
            return Response({'error': 'المنتج غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        comment = (request.data.get('comment') or '').strip()
        raw_rating = request.data.get('rating', None)
        if len(comment) > 1500:
            return Response({'error': 'الحد الأقصى للتعليق 1500 حرف.'}, status=status.HTTP_400_BAD_REQUEST)

        rating = None
        if raw_rating not in (None, '', 'null'):
            try:
                rating = int(raw_rating)
            except (TypeError, ValueError):
                return Response({'error': 'قيمة التقييم غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
            if not (1 <= rating <= 5):
                return Response({'error': 'التقييم يجب أن يكون بين 1 و 5.'}, status=status.HTTP_400_BAD_REQUEST)

        if rating is None and not comment:
            return Response({'error': 'يرجى إضافة تقييم أو كتابة تعليق.'}, status=status.HTTP_400_BAD_REQUEST)

        unreviewed_oi = find_unreviewed_order_item(request.user, item.id)
        if rating is not None and not unreviewed_oi:
            return Response(
                {'error': 'تقييم النجوم متاح فقط للمشترين الموثّقين بعد استلام الطلب. يمكنك إضافة تعليق أو سؤال عام بدون نجوم.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        is_verified = bool(unreviewed_oi and rating is not None)
        obj = ProductReview.objects.create(
            restaurant=item.category.restaurant,
            menu_item=item,
            customer=request.user,
            order_item=unreviewed_oi if is_verified else None,
            is_verified=is_verified,
            rating=rating if is_verified else None,
            comment=comment,
        )
        return Response({
            'message': 'تم نشر تقييمك الموثّق بنجاح.' if is_verified else 'تم نشر تعليقك العام بنجاح.',
            'review': ProductReviewSerializer(obj, context={'request': request}).data,
        }, status=status.HTTP_201_CREATED)


class CreateReviewReplyView(APIView):
    """Create a threaded reply on OrderReview or ProductReview (role inferred strictly server-side)."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        body = (request.data.get('body') or '').strip()
        if not body:
            return Response({'error': 'يرجى كتابة نص الرد.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(body) > 1500:
            return Response({'error': 'الحد الأقصى للرد 1500 حرف.'}, status=status.HTTP_400_BAD_REQUEST)

        order_review_id = request.data.get('order_review_id')
        product_review_id = request.data.get('product_review_id')
        if bool(order_review_id) == bool(product_review_id):
            return Response({'error': 'حدد تقييماً واحداً للرد عليه.'}, status=status.HTTP_400_BAD_REQUEST)

        order_review = None
        product_review = None
        restaurant = None
        if order_review_id:
            order_review = OrderReview.objects.select_related('restaurant').filter(id=order_review_id).first()
            if not order_review:
                return Response({'error': 'التقييم غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
            restaurant = order_review.restaurant
        else:
            product_review = ProductReview.objects.select_related('restaurant').filter(id=product_review_id).first()
            if not product_review:
                return Response({'error': 'التعليق غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
            restaurant = product_review.restaurant

        user = request.user
        if user.is_superuser or getattr(user, 'role', '') == User.Roles.ADMIN:
            role = ReviewReply.AuthorRole.ADMIN
        elif getattr(user, 'role', '') in (User.Roles.SUPERVISOR, User.Roles.OPS_MANAGER):
            role = ReviewReply.AuthorRole.SUPERVISOR
        elif restaurant and str(restaurant.owner_id) == str(user.id):
            role = ReviewReply.AuthorRole.MERCHANT
        else:
            role = ReviewReply.AuthorRole.CUSTOMER

        reply = ReviewReply.objects.create(
            order_review=order_review,
            product_review=product_review,
            author=user,
            author_role=role,
            body=body,
        )
        return Response({
            'message': 'تم إضافة ردك بنجاح.',
            'reply': ReviewReplySerializer(reply, context={'request': request}).data,
        }, status=status.HTTP_201_CREATED)


class CustomerDeleteOwnCommentView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, review_id):
        obj = ProductReview.objects.filter(id=review_id, customer=request.user).first()
        if not obj:
            return Response({'error': 'التعليق غير موجود أو لا تملك صلاحية حذفه.'}, status=status.HTTP_404_NOT_FOUND)
        obj.delete()
        return Response({'message': 'تم حذف تعليقك بنجاح.'})


class CustomerDeleteOwnReplyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, reply_id):
        obj = ReviewReply.objects.filter(id=reply_id, author=request.user).first()
        if not obj:
            return Response({'error': 'الرد غير موجود أو لا تملك صلاحية حذفه.'}, status=status.HTTP_404_NOT_FOUND)
        obj.delete()
        return Response({'message': 'تم حذف ردك بنجاح.'})


class ReportReviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        reason = request.data.get('reason') or ReviewReport.Reason.SPAM
        if reason not in dict(ReviewReport.Reason.choices):
            reason = ReviewReport.Reason.OTHER
        details = (request.data.get('details') or '').strip()[:500]
        or_id = request.data.get('order_review_id') or None
        pr_id = request.data.get('product_review_id') or None
        rp_id = request.data.get('reply_id') or None
        if sum(bool(x) for x in (or_id, pr_id, rp_id)) != 1:
            return Response({'error': 'يرجى تحديد عنصر واحد للإبلاغ عنه.'}, status=status.HTTP_400_BAD_REQUEST)

        report = ReviewReport.objects.create(
            order_review_id=or_id,
            product_review_id=pr_id,
            reply_id=rp_id,
            reporter=request.user,
            reason=reason,
            details=details,
        )
        return Response({'message': 'تم استلام بلاغك وسيتم مراجعته من فريق ناولني.', 'id': str(report.id)}, status=status.HTTP_201_CREATED)


# ── Merchant (Tager) views: view & reply ONLY — NO delete/hide! ──

class MerchantReplyReviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, id):
        try:
            review = OrderReview.objects.get(id=id, restaurant__owner=request.user)
        except OrderReview.DoesNotExist:
            return Response({'error': 'المراجعة غير موجودة أو لا تخص متجرك.'}, status=status.HTTP_404_NOT_FOUND)

        serializer = MerchantReplySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        review = serializer.update(review, serializer.validated_data)
        return Response({
            'message': 'تم تسجيل ردك على العميل بنجاح.',
            'review': OrderReviewDetailSerializer(review, context={'request': request}).data,
        })


class MerchantReplyPublicReviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, id):
        review = ProductReview.objects.select_related('restaurant').filter(id=id, restaurant__owner=request.user).first()
        if not review:
            return Response({'error': 'التعليق غير موجود أو لا يخص متجرك.'}, status=status.HTTP_404_NOT_FOUND)
        body = (request.data.get('reply') or request.data.get('body') or '').strip()
        if not body:
            return Response({'error': 'يرجى كتابة نص الرد.'}, status=status.HTTP_400_BAD_REQUEST)
        reply = ReviewReply.objects.create(
            product_review=review,
            author=request.user,
            author_role=ReviewReply.AuthorRole.MERCHANT,
            body=body[:1500],
        )
        return Response({
            'message': 'تم إضافة رد المتجر بنجاح.',
            'reply': ReviewReplySerializer(reply, context={'request': request}).data,
        }, status=status.HTTP_201_CREATED)


class MerchantReviewsSummaryView(APIView):
    """Merchant dashboard: view all own store reviews & comments (cannot delete)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        restaurant = Restaurant.objects.filter(owner=request.user).first()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك.'}, status=status.HTTP_404_NOT_FOUND)

        order_reviews_qs = (
            OrderReview.objects.filter(restaurant=restaurant, is_hidden=False)
            .select_related('customer', 'restaurant', 'order')
            .prefetch_related('replies__author')
        )
        public_qs = (
            ProductReview.objects.filter(restaurant=restaurant, is_hidden=False)
            .select_related('customer', 'restaurant', 'menu_item')
            .prefetch_related('replies__author')
        )
        filter_mode = (request.query_params.get('filter') or 'all').lower()
        if filter_mode == 'unreplied':
            order_reviews_qs = order_reviews_qs.filter(merchant_reply='')
            public_qs = public_qs.exclude(replies__author_role=ReviewReply.AuthorRole.MERCHANT)
        elif filter_mode == 'orders':
            public_qs = public_qs.none()
        elif filter_mode == 'products':
            order_reviews_qs = order_reviews_qs.none()
            public_qs = public_qs.filter(menu_item__isnull=False)
        elif filter_mode == 'store_comments':
            order_reviews_qs = order_reviews_qs.none()
            public_qs = public_qs.filter(menu_item__isnull=True)

        all_verified_vals = list(
            OrderReview.objects.filter(restaurant=restaurant, is_hidden=False)
            .annotate(avg_val=(F('food_rating') + F('packaging_rating')) / 2.0)
            .values_list('avg_val', flat=True)
        )
        unreplied_orders = OrderReview.objects.filter(restaurant=restaurant, is_hidden=False, merchant_reply='').count()
        unreplied_public = (
            ProductReview.objects.filter(restaurant=restaurant, is_hidden=False)
            .exclude(replies__author_role=ReviewReply.AuthorRole.MERCHANT)
            .count()
        )
        ctx = {'request': request, 'include_hidden': False}
        return Response({
            'restaurant': {
                'id': str(restaurant.id),
                'name': restaurant.name,
                'rating': float(restaurant.rating or 0.0),
                'rating_count': int(restaurant.rating_count or 0),
                'unreplied_count': unreplied_orders + unreplied_public,
                'histogram': _histogram_from_ratings(all_verified_vals),
            },
            'order_reviews': OrderReviewDetailSerializer(order_reviews_qs[:100], many=True, context=ctx).data,
            'public_reviews': ProductReviewSerializer(public_qs[:100], many=True, context=ctx).data,
        })


# ── Supervisor / Admin moderation views ──

class SupervisorReviewsListView(APIView):
    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        q = (request.query_params.get('q') or '').strip()
        mode = (request.query_params.get('type') or 'all').lower()
        restaurant_id = request.query_params.get('restaurant_id') or None

        or_qs = (
            OrderReview.objects.select_related('customer', 'restaurant', 'order')
            .prefetch_related('replies__author')
            .annotate(annotated_open_reports=Count('reports', filter=Q(reports__status=ReviewReport.Status.OPEN)))
        )
        pr_qs = (
            ProductReview.objects.select_related('customer', 'restaurant', 'menu_item')
            .prefetch_related('replies__author')
            .annotate(annotated_open_reports=Count('reports', filter=Q(reports__status=ReviewReport.Status.OPEN)))
        )
        if restaurant_id:
            or_qs = or_qs.filter(restaurant_id=restaurant_id)
            pr_qs = pr_qs.filter(restaurant_id=restaurant_id)
        if q:
            or_qs = or_qs.filter(
                Q(restaurant__name__icontains=q)
                | Q(customer__first_name__icontains=q)
                | Q(customer__phone_number__icontains=q)
                | Q(restaurant_comment__icontains=q)
                | Q(driver_comment__icontains=q)
                | Q(order__order_number__icontains=q)
            )
            pr_qs = pr_qs.filter(
                Q(restaurant__name__icontains=q)
                | Q(menu_item__name__icontains=q)
                | Q(customer__first_name__icontains=q)
                | Q(customer__phone_number__icontains=q)
                | Q(comment__icontains=q)
            )

        if mode == 'orders':
            pr_qs = pr_qs.none()
        elif mode == 'products':
            or_qs = or_qs.none()
        elif mode == 'hidden':
            or_qs = or_qs.filter(is_hidden=True)
            pr_qs = pr_qs.filter(is_hidden=True)
        elif mode == 'reported':
            or_qs = or_qs.filter(annotated_open_reports__gt=0)
            pr_qs = pr_qs.filter(annotated_open_reports__gt=0)

        reports_qs = ReviewReport.objects.filter(status=ReviewReport.Status.OPEN).select_related(
            'reporter', 'order_review__restaurant', 'product_review__restaurant', 'product_review__menu_item'
        )[:50]
        reports_data = [
            {
                'id': str(rp.id),
                'reason': rp.reason,
                'reason_label': rp.get_reason_display(),
                'details': rp.details,
                'reporter_name': rp.reporter.first_name or rp.reporter.username,
                'target_type': 'order_review' if rp.order_review_id else ('product_review' if rp.product_review_id else 'reply'),
                'target_id': str(rp.order_review_id or rp.product_review_id or rp.reply_id),
                'created_at': rp.created_at,
            }
            for rp in reports_qs
        ]

        ctx = {'request': request, 'include_hidden': True}
        return Response({
            'stats': {
                'order_reviews_total': OrderReview.objects.count(),
                'product_reviews_total': ProductReview.objects.count(),
                'hidden_total': OrderReview.objects.filter(is_hidden=True).count() + ProductReview.objects.filter(is_hidden=True).count(),
                'open_reports_total': ReviewReport.objects.filter(status=ReviewReport.Status.OPEN).count(),
            },
            'can_hard_delete': IsOpsManagerOrAdmin().has_permission(request, self),
            'order_reviews': OrderReviewDetailSerializer(or_qs[:100], many=True, context=ctx).data,
            'product_reviews': ProductReviewSerializer(pr_qs[:100], many=True, context=ctx).data,
            'open_reports': reports_data,
        })


class SupervisorReplyReviewView(APIView):
    permission_classes = [IsSupervisorOrAbove]

    def post(self, request):
        target_type = request.data.get('target_type')
        target_id = request.data.get('target_id')
        body = (request.data.get('reply') or request.data.get('body') or '').strip()
        if not body:
            return Response({'error': 'يرجى كتابة نص الرد الرسمي.'}, status=status.HTTP_400_BAD_REQUEST)

        role = ReviewReply.AuthorRole.ADMIN if (
            request.user.is_superuser or getattr(request.user, 'role', '') == User.Roles.ADMIN
        ) else ReviewReply.AuthorRole.SUPERVISOR

        if target_type == 'order_review':
            review = OrderReview.objects.filter(id=target_id).first()
            if not review:
                return Response({'error': 'التقييم غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
            review.supervisor_reply = body[:1500]
            review.supervisor_replied_at = timezone.now()
            review.supervisor_replied_by = request.user
            review.save(update_fields=['supervisor_reply', 'supervisor_replied_at', 'supervisor_replied_by'])
            log_supervisor_action(request, 'REVIEW_REPLY', 'order_review', str(review.id), review.restaurant.name, {'reply': body[:200]})
            return Response({'message': 'تم نشر رد إدارة ناولني بنجاح.'})
        elif target_type in ('product_review', 'store_comment'):
            review = ProductReview.objects.filter(id=target_id).first()
            if not review:
                return Response({'error': 'التعليق غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
            reply = ReviewReply.objects.create(
                product_review=review,
                author=request.user,
                author_role=role,
                body=body[:1500],
            )
            log_supervisor_action(request, 'REVIEW_REPLY', 'product_review', str(review.id), review.restaurant.name, {'reply': body[:200]})
            return Response({
                'message': 'تم نشر رد إدارة ناولني بنجاح.',
                'reply': ReviewReplySerializer(reply, context={'request': request}).data,
            })
        return Response({'error': 'نوع التقييم غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)


class SupervisorModerateReviewView(APIView):
    """hide/unhide for SUPERVISOR+; hard delete STRICTLY for OPS_MANAGER/ADMIN."""
    permission_classes = [IsSupervisorOrAbove]

    def post(self, request):
        target_type = request.data.get('target_type')
        target_id = request.data.get('target_id')
        action = (request.data.get('action') or '').lower()
        reason = (request.data.get('reason') or '').strip()[:255]

        if action not in ('hide', 'unhide', 'delete'):
            return Response({'error': 'الإجراء غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
        if action == 'delete' and not IsOpsManagerOrAdmin().has_permission(request, self):
            return Response({'error': 'الحذف النهائي متاح لمدير العمليات والأدمن فقط.'}, status=status.HTTP_403_FORBIDDEN)

        model_map = {
            'order_review': OrderReview,
            'product_review': ProductReview,
            'store_comment': ProductReview,
            'reply': ReviewReply,
        }
        Model = model_map.get(target_type)
        if not Model:
            return Response({'error': 'نوع المحتوى غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)

        obj = Model.objects.filter(id=target_id).first()
        if not obj:
            return Response({'error': 'المحتوى غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        if action == 'hide':
            obj.is_hidden = True
            obj.hidden_reason = reason or 'مخالفة سياسات النشر'
            obj.hidden_by = request.user
            obj.hidden_at = timezone.now()
            obj.save(update_fields=['is_hidden', 'hidden_reason', 'hidden_by', 'hidden_at'])
            if target_type == 'order_review':
                recalculate_restaurant_rating(obj.restaurant)
                recalculate_driver_rating(obj.driver)
            elif target_type in ('product_review', 'store_comment') and obj.menu_item_id:
                recalculate_item_rating(obj.menu_item)
            log_supervisor_action(request, 'REVIEW_HIDE', target_type, str(obj.id), '', {'reason': obj.hidden_reason})
            return Response({'message': 'تم إخفاء المحتوى وإعادة حساب متوسط التقييم تلقائياً.'})

        if action == 'unhide':
            obj.is_hidden = False
            obj.hidden_reason = ''
            obj.hidden_by = None
            obj.hidden_at = None
            obj.save(update_fields=['is_hidden', 'hidden_reason', 'hidden_by', 'hidden_at'])
            if target_type == 'order_review':
                recalculate_restaurant_rating(obj.restaurant)
                recalculate_driver_rating(obj.driver)
            elif target_type in ('product_review', 'store_comment') and obj.menu_item_id:
                recalculate_item_rating(obj.menu_item)
            log_supervisor_action(request, 'REVIEW_UNHIDE', target_type, str(obj.id), '', {})
            return Response({'message': 'تم إظهار المحتوى مجدداً وإعادة حساب المتوسط.'})

        # Hard delete (OPS_MANAGER / ADMIN only)
        obj_id = str(obj.id)
        obj.delete()
        log_supervisor_action(request, 'REVIEW_DELETE', target_type, obj_id, '', {'reason': reason})
        return Response({'message': 'تم الحذف النهائي وإعادة حساب متوسط التقييم تلقائياً.'})


class SupervisorResolveReportView(APIView):
    permission_classes = [IsSupervisorOrAbove]

    def post(self, request, report_id):
        report = ReviewReport.objects.filter(id=report_id).first()
        if not report:
            return Response({'error': 'البلاغ غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        new_status = (request.data.get('status') or 'RESOLVED').upper()
        if new_status not in (ReviewReport.Status.RESOLVED, ReviewReport.Status.DISMISSED):
            return Response({'error': 'حالة البلاغ غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
        report.status = new_status
        report.resolved_by = request.user
        report.resolved_at = timezone.now()
        report.save(update_fields=['status', 'resolved_by', 'resolved_at'])
        log_supervisor_action(request, 'REPORT_RESOLVE', 'review_report', str(report.id), '', {'status': new_status})
        return Response({'message': 'تم تحديث حالة البلاغ بنجاح.'})

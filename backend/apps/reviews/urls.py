from django.urls import path
from .views import (
    CustomerCreateOrderReviewView,
    CustomerCreateStoreCommentView,
    CustomerDeleteOwnCommentView,
    CustomerDeleteOwnReplyView,
    CreateReviewReplyView,
    MerchantReplyPublicReviewView,
    MerchantReplyReviewView,
    MerchantReviewsSummaryView,
    ProductReviewsListCreateView,
    ReportReviewView,
    RestaurantReviewsListView,
    SupervisorModerateReviewView,
    SupervisorReplyReviewView,
    SupervisorResolveReportView,
    SupervisorReviewsListView,
)

urlpatterns = [
    # Customer & Public
    path('customer/orders/<uuid:order_id>/review/', CustomerCreateOrderReviewView.as_view(), name='customer-create-review'),
    path('customer/restaurants/<uuid:restaurant_id>/reviews/', RestaurantReviewsListView.as_view(), name='customer-restaurant-reviews'),
    path('customer/restaurants/<uuid:restaurant_id>/comments/', CustomerCreateStoreCommentView.as_view(), name='customer-store-comment'),
    path('customer/items/<uuid:item_id>/reviews/', ProductReviewsListCreateView.as_view(), name='customer-product-reviews'),
    path('customer/public/<uuid:review_id>/', CustomerDeleteOwnCommentView.as_view(), name='customer-delete-public-review'),
    path('customer/replies/<uuid:reply_id>/', CustomerDeleteOwnReplyView.as_view(), name='customer-delete-reply'),
    path('replies/', CreateReviewReplyView.as_view(), name='review-create-reply'),
    path('reports/', ReportReviewView.as_view(), name='review-create-report'),

    # Merchant (Tager) — view & reply only
    path('merchant/summary/', MerchantReviewsSummaryView.as_view(), name='merchant-reviews-summary'),
    path('merchant/reviews/<uuid:id>/reply/', MerchantReplyReviewView.as_view(), name='merchant-reply-review'),
    path('merchant/public/<uuid:id>/reply/', MerchantReplyPublicReviewView.as_view(), name='merchant-reply-public-review'),

    # Supervisor & Admin moderation
    path('supervisor/', SupervisorReviewsListView.as_view(), name='supervisor-reviews-list'),
    path('supervisor/reply/', SupervisorReplyReviewView.as_view(), name='supervisor-reviews-reply'),
    path('supervisor/moderate/', SupervisorModerateReviewView.as_view(), name='supervisor-reviews-moderate'),
    path('supervisor/reports/<uuid:report_id>/resolve/', SupervisorResolveReportView.as_view(), name='supervisor-report-resolve'),
]

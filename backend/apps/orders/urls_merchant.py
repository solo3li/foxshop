from django.urls import path
from .views import (
    MerchantOrderListView,
    MerchantOrderDetailView,
    MerchantUpdateOrderStatusView,
    MerchantConfirmWeightsView,
    MerchantAnalyticsView,
)
from apps.deliveries.views_agencies import (
    MerchantRequestPlatformDriverView,
    MerchantStoreCaptainsView,
    MerchantStoreCaptainDetailView,
    MerchantAssignOwnCaptainView,
    MerchantBatchAssignOwnFleetView,
    MerchantUnassignOwnCaptainView,
)

urlpatterns = [
    path('', MerchantOrderListView.as_view(), name='merchant-order-list'),
    path('live/', MerchantOrderListView.as_view(live_only=True), name='merchant-order-live-list'),
    path('analytics/', MerchantAnalyticsView.as_view(), name='merchant-analytics'),
    path('store-captains/', MerchantStoreCaptainsView.as_view(), name='merchant-store-captains'),
    path('store-captains/<int:profile_id>/', MerchantStoreCaptainDetailView.as_view(), name='merchant-store-captain-detail'),
    path('assign-own-fleet/', MerchantBatchAssignOwnFleetView.as_view(), name='merchant-order-batch-assign-own-fleet'),
    path('<uuid:id>/', MerchantOrderDetailView.as_view(), name='merchant-order-detail'),
    path('<uuid:id>/status/', MerchantUpdateOrderStatusView.as_view(), name='merchant-order-update-status'),
    path('<uuid:id>/confirm-weights/', MerchantConfirmWeightsView.as_view(), name='merchant-order-confirm-weights'),
    path('<uuid:id>/update-weights/', MerchantConfirmWeightsView.as_view(), name='merchant-order-update-weights'),
    path('<uuid:id>/request-platform-driver/', MerchantRequestPlatformDriverView.as_view(), name='merchant-order-request-platform-driver'),
    path('<uuid:id>/assign-own-captain/', MerchantAssignOwnCaptainView.as_view(), name='merchant-order-assign-own-captain'),
    path('<uuid:id>/unassign-own-captain/', MerchantUnassignOwnCaptainView.as_view(), name='merchant-order-unassign-own-captain'),
]

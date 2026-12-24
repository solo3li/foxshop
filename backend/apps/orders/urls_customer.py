from django.urls import path
from .views import (
    CustomerOrderCreateView,
    CustomerOrderListView,
    CustomerOrderDetailView,
    CustomerCancelOrderView,
    CustomerOrderQuoteView,
    CustomerOrderRouteView,
)
from .views_returns import CustomerConfirmReturnHandoverView

urlpatterns = [
    path('quote/', CustomerOrderQuoteView.as_view(), name='customer-order-quote'),
    path('checkout/', CustomerOrderCreateView.as_view(), name='customer-order-create'),
    path('create/', CustomerOrderCreateView.as_view(), name='customer-order-create-alt'),
    path('history/', CustomerOrderListView.as_view(), name='customer-order-list'),
    path('returns/<uuid:return_id>/confirm-handover/', CustomerConfirmReturnHandoverView.as_view(), name='customer-return-confirm-handover'),
    path('<uuid:id>/route/', CustomerOrderRouteView.as_view(), name='customer-order-route'),
    path('<uuid:id>/', CustomerOrderDetailView.as_view(), name='customer-order-detail'),
    path('<uuid:id>/cancel/', CustomerCancelOrderView.as_view(), name='customer-order-cancel'),
]

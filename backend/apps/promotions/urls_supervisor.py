from django.urls import path
from .views_supervisor import (
    SupervisorCouponListCreateView,
    SupervisorCouponDetailView,
    SupervisorCouponToggleView,
)

urlpatterns = [
    path('coupons/', SupervisorCouponListCreateView.as_view(), name='supervisor-coupon-list-create'),
    path('coupons/<uuid:pk>/', SupervisorCouponDetailView.as_view(), name='supervisor-coupon-detail'),
    path('coupons/<uuid:pk>/toggle/', SupervisorCouponToggleView.as_view(), name='supervisor-coupon-toggle'),
]

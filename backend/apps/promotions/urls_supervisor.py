from django.urls import path
from .views_supervisor import (
    SupervisorCouponListCreateView,
    SupervisorCouponDetailView,
    SupervisorCouponToggleView,
    SupervisorOfferListView,
    SupervisorOfferToggleView,
    SupervisorBannerListCreateView,
    SupervisorBannerDetailView,
    SupervisorBannerToggleView,
)

urlpatterns = [
    path('coupons/', SupervisorCouponListCreateView.as_view(), name='supervisor-coupon-list-create'),
    path('coupons/<uuid:pk>/', SupervisorCouponDetailView.as_view(), name='supervisor-coupon-detail'),
    path('coupons/<uuid:pk>/toggle/', SupervisorCouponToggleView.as_view(), name='supervisor-coupon-toggle'),
    path('offers/', SupervisorOfferListView.as_view(), name='supervisor-offers-list'),
    path('offers/toggle/', SupervisorOfferToggleView.as_view(), name='supervisor-offers-toggle'),
    path('banners/', SupervisorBannerListCreateView.as_view(), name='supervisor-banners-list-create'),
    path('banners/<uuid:pk>/', SupervisorBannerDetailView.as_view(), name='supervisor-banners-detail'),
    path('banners/<uuid:pk>/toggle/', SupervisorBannerToggleView.as_view(), name='supervisor-banners-toggle'),
]

from django.urls import path
from apps.deliveries.views_agencies import (
    AgencyPortalDashboardView,
    AgencyPortalCaptainsView,
    AgencyPortalCaptainDetailView,
    AgencyPortalReassignTripView,
    AgencyPortalPayoutSettingsView,
    AgencyPortalRequestSettlementView,
    AgencyPortalSubmitPaymentView,
)

urlpatterns = [
    path('dashboard/', AgencyPortalDashboardView.as_view(), name='agency-portal-dashboard'),
    path('captains/', AgencyPortalCaptainsView.as_view(), name='agency-portal-captains'),
    path('captains/<int:profile_id>/', AgencyPortalCaptainDetailView.as_view(), name='agency-portal-captain-detail'),
    path('trips/<uuid:trip_id>/reassign/', AgencyPortalReassignTripView.as_view(), name='agency-portal-trip-reassign'),
    path('payout-settings/', AgencyPortalPayoutSettingsView.as_view(), name='agency-portal-payout-settings'),
    path('settlements/request/', AgencyPortalRequestSettlementView.as_view(), name='agency-portal-settlement-request'),
    path('settlements/<uuid:settlement_id>/submit-payment/', AgencyPortalSubmitPaymentView.as_view(), name='agency-portal-settlement-submit-payment'),
]

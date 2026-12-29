from django.urls import path
from apps.deliveries.views_agencies import (
    AgencyPortalDashboardView,
    AgencyPortalCaptainsView,
    AgencyPortalCaptainDetailView,
)

urlpatterns = [
    path('dashboard/', AgencyPortalDashboardView.as_view(), name='agency-portal-dashboard'),
    path('captains/', AgencyPortalCaptainsView.as_view(), name='agency-portal-captains'),
    path('captains/<int:profile_id>/', AgencyPortalCaptainDetailView.as_view(), name='agency-portal-captain-detail'),
]

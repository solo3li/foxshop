from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView
from .views import (
    RegisterView, DriverRegisterView, DriverCheckStatusView, DriverResubmitDocumentsView,
    PartnerRegisterView, PartnerCheckStatusView,
    CheckIdentifierView, LoginView, LogoutView, ProfileView, ChangePasswordView, DeleteAccountView, DriverRequestDeletionView,
    AddressViewSet, PublicPlatformConfigView, GeocodeSearchView,
    OsmTileProxyView,
    ReverseGeocodeView,
    MapStyleView,
    MapVendorAssetView,
)
from apps.deliveries.views_agencies import AgencyRegisterView, AgencyCheckStatusView

router = DefaultRouter()
router.register('addresses', AddressViewSet, basename='address')

urlpatterns = [
    path('register/', RegisterView.as_view(), name='auth-register'),
    path('driver/register/', DriverRegisterView.as_view(), name='driver-register'),
    path('driver/check-status/', DriverCheckStatusView.as_view(), name='driver-check-status'),
    path('driver/resubmit/', DriverResubmitDocumentsView.as_view(), name='driver-resubmit'),
    path('partner-register/', PartnerRegisterView.as_view(), name='partner-register'),
    path('partner/check-status/', PartnerCheckStatusView.as_view(), name='partner-check-status'),
    path('agency-register/', AgencyRegisterView.as_view(), name='agency-register'),
    path('agency/check-status/', AgencyCheckStatusView.as_view(), name='agency-check-status'),
    path('check-identifier/', CheckIdentifierView.as_view(), name='auth-check-identifier'),
    path('login/', LoginView.as_view(), name='auth-login'),
    path('logout/', LogoutView.as_view(), name='auth-logout'),
    path('token/refresh/', TokenRefreshView.as_view(), name='token-refresh'),
    path('profile/', ProfileView.as_view(), name='user-profile'),
    path('delete-account/', DeleteAccountView.as_view(), name='delete-account'),
    path('driver/request-deletion/', DriverRequestDeletionView.as_view(), name='driver-request-deletion'),
    path('change-password/', ChangePasswordView.as_view(), name='change-password'),
    path('me/', ProfileView.as_view(), name='user-me'),
    path('config/', PublicPlatformConfigView.as_view(), name='platform-config'),
    path('geocode-search/', GeocodeSearchView.as_view(), name='geocode-search'),
    path('tiles/<int:z>/<int:x>/<int:y>.png', OsmTileProxyView.as_view(), name='osm-tile-proxy'),
    path('map-style/<str:theme>.json', MapStyleView.as_view(), name='map-style'),
    path('map-vendor/<str:filename>', MapVendorAssetView.as_view(), name='map-vendor-asset'),
    path('reverse-geocode/', ReverseGeocodeView.as_view(), name='reverse-geocode'),
    path('', include(router.urls)),
]

from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    CentrifugoTokenView,
    NotificationViewSet,
    RegisterDevicePushTokenView,
    UnregisterDevicePushTokenView,
    FcmWebConfigView,
)

router = DefaultRouter()
router.register('', NotificationViewSet, basename='notification')

urlpatterns = [
    path('token/', CentrifugoTokenView.as_view(), name='realtime-token'),
    path('web-config/', FcmWebConfigView.as_view(), name='fcm-web-config'),
    path('register-device/', RegisterDevicePushTokenView.as_view(), name='register-device-token'),
    path('unregister-device/', UnregisterDevicePushTokenView.as_view(), name='unregister-device-token'),
    path('', include(router.urls)),
]

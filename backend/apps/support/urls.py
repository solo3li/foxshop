from django.urls import path, include
from rest_framework.routers import DefaultRouter
from apps.support.views import SupportTicketViewSet, SupportMediaProxyView

router = DefaultRouter()
router.register(r'tickets', SupportTicketViewSet, basename='support-ticket')

urlpatterns = [
    path('media/<path:key>', SupportMediaProxyView.as_view(), name='support-media-proxy'),
    path('', include(router.urls)),
]

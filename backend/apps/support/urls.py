from django.urls import path, include
from rest_framework.routers import DefaultRouter
from apps.support.views import SupportTicketViewSet, SupportMediaProxyView
from apps.orders.views_returns import SupportCreateReturnView

router = DefaultRouter()
router.register(r'tickets', SupportTicketViewSet, basename='support-ticket')

urlpatterns = [
    path('media/<path:key>', SupportMediaProxyView.as_view(), name='support-media-proxy'),
    path('tickets/<uuid:ticket_id>/create-return/', SupportCreateReturnView.as_view(), name='support-create-return'),
    path('', include(router.urls)),
]

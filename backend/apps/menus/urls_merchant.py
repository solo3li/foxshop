from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    MerchantMenuItemViewSet,
    MerchantToggleItemAvailabilityView,
    MerchantQuickStockUpdateView,
    MerchantMenuCategoryViewSet,
    MerchantMenuItemImageUploadView,
    MerchantModifierGroupViewSet,
    MerchantToggleModifierAvailabilityView,
    MerchantCategoryModifiersView,
    MerchantItemModifiersView,
)

router = DefaultRouter()
router.register('categories', MerchantMenuCategoryViewSet, basename='merchant-menu-category')
router.register('items', MerchantMenuItemViewSet, basename='merchant-menu-item')
router.register('modifier-groups', MerchantModifierGroupViewSet, basename='merchant-modifier-group')

urlpatterns = [
    path('items/upload-image/', MerchantMenuItemImageUploadView.as_view(), name='merchant-upload-menu-item-image'),
    path('items/<uuid:pk>/toggle-availability/', MerchantToggleItemAvailabilityView.as_view(), name='merchant-toggle-item-availability'),
    path('items/<uuid:pk>/stock/', MerchantQuickStockUpdateView.as_view(), name='merchant-item-quick-stock'),
    path('items/<uuid:pk>/modifiers/', MerchantItemModifiersView.as_view(), name='merchant-item-modifiers'),
    path('categories/<uuid:pk>/modifiers/', MerchantCategoryModifiersView.as_view(), name='merchant-category-modifiers'),
    path('modifier-groups/<uuid:pk>/toggle-modifier/<uuid:mod_id>/', MerchantToggleModifierAvailabilityView.as_view(), name='merchant-toggle-modifier-availability'),
    path('', include(router.urls)),
]

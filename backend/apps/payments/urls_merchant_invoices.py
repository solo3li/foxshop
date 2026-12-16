from django.urls import path
from .views_invoices import (
    MerchantInvoiceListView,
    MerchantInvoiceDetailView,
    MerchantInvoiceSubmitPaymentView,
)

urlpatterns = [
    path('', MerchantInvoiceListView.as_view(), name='merchant-invoices-list'),
    path('<uuid:invoice_id>/', MerchantInvoiceDetailView.as_view(), name='merchant-invoice-detail'),
    path('<uuid:invoice_id>/submit-payment/', MerchantInvoiceSubmitPaymentView.as_view(), name='merchant-invoice-submit-payment'),
]

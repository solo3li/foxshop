from django.urls import path
from .views_invoices import (
    SupervisorInvoiceListView,
    SupervisorGenerateInvoicesView,
    SupervisorInvoiceDetailView,
    SupervisorInvoiceAdjustmentView,
    SupervisorInvoiceIssueView,
    SupervisorInvoiceReviewPaymentView,
)

urlpatterns = [
    path('', SupervisorInvoiceListView.as_view(), name='supervisor-invoices-list'),
    path('generate/', SupervisorGenerateInvoicesView.as_view(), name='supervisor-invoices-generate'),
    path('<uuid:invoice_id>/', SupervisorInvoiceDetailView.as_view(), name='supervisor-invoice-detail'),
    path('<uuid:invoice_id>/adjustments/', SupervisorInvoiceAdjustmentView.as_view(), name='supervisor-invoice-adjustments'),
    path('<uuid:invoice_id>/adjustments/<uuid:adj_id>/', SupervisorInvoiceAdjustmentView.as_view(), name='supervisor-invoice-adjustment-delete'),
    path('<uuid:invoice_id>/issue/', SupervisorInvoiceIssueView.as_view(), name='supervisor-invoice-issue'),
    path('<uuid:invoice_id>/review-payment/', SupervisorInvoiceReviewPaymentView.as_view(), name='supervisor-invoice-review-payment'),
]

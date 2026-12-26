from datetime import datetime
from decimal import Decimal, InvalidOperation
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.accounts.models import PlatformSetting
from apps.deliveries.models import SupervisorActionLog
from apps.deliveries.views_ops import _build_receipt_url, log_supervisor_action
from apps.orders.models import Order
from apps.payments.invoice_service import (
    add_invoice_adjustment,
    delete_draft_invoice,
    delete_invoice_adjustment,
    generate_vendor_invoices,
    issue_vendor_invoice,
    review_vendor_invoice_payment,
    submit_invoice_payment_proof,
    update_draft_invoice_rates,
)
from apps.payments.models import VendorInvoice, VendorInvoiceAdjustment
from apps.restaurants.models import Restaurant


def _is_supervisor_or_ops(user):
    if not user or not user.is_authenticated:
        return False
    return bool(
        user.is_superuser
        or user.is_staff
        or getattr(user, 'role', '') in ('SUPERVISOR', 'OPS_MANAGER', 'ADMIN')
    )


def _is_ops_or_admin(user):
    if not user or not user.is_authenticated:
        return False
    return bool(
        user.is_superuser
        or getattr(user, 'role', '') in ('OPS_MANAGER', 'ADMIN')
    )


def _platform_finance_info():
    s = PlatformSetting.get_settings()
    return {
        'platform_commission_percent': float(s.platform_commission_percent or 15.0),
        'commission_vat_percent': float(getattr(s, 'commission_vat_percent', 0) or 0),
        'platform_legal_name': getattr(s, 'platform_legal_name', '') or 'ناولني لخدمات التوصيل',
        'platform_tax_number': getattr(s, 'platform_tax_number', '') or '',
        'platform_bank_name': getattr(s, 'platform_bank_name', '') or '',
        'platform_bank_account': getattr(s, 'platform_bank_account', '') or '',
        'platform_instapay_name': getattr(s, 'platform_instapay_name', '') or '',
        'platform_instapay_phone': getattr(s, 'platform_instapay_phone', '') or '',
        'platform_instapay_address': getattr(s, 'platform_instapay_address', '') or '',
    }


def _serialize_invoice(inv: VendorInvoice, request=None, include_orders: bool = False):
    rest = inv.restaurant
    data = {
        'id': str(inv.id),
        'invoice_number': inv.invoice_number,
        'restaurant_id': str(inv.restaurant_id),
        'restaurant_name': rest.name if rest else '',
        'restaurant_store_type': rest.store_type if rest else '',
        'restaurant_tax_number': getattr(rest, 'tax_number', '') or '',
        'restaurant_commercial_register': getattr(rest, 'commercial_register', '') or '',
        'restaurant_payout_bank_details': getattr(rest, 'payout_bank_details', '') or '',
        'start_date': inv.start_date.isoformat() if inv.start_date else None,
        'end_date': inv.end_date.isoformat() if inv.end_date else None,
        'currency': inv.currency,
        'orders_count': inv.orders_count,
        'cod_orders_count': inv.cod_orders_count,
        'online_orders_count': inv.online_orders_count,
        'cod_gross_sales': float(inv.cod_gross_sales),
        'online_gross_sales': float(inv.online_gross_sales),
        'total_gross_sales': float(inv.total_gross_sales),
        'commission_rate': float(inv.commission_rate),
        'commission_amount': float(inv.commission_amount),
        'already_deducted_commission': float(inv.already_deducted_commission),
        'net_commission': float(inv.net_commission),
        'vat_rate': float(inv.vat_rate),
        'vat_amount': float(inv.vat_amount),
        'returns_deductions': float(inv.returns_deductions),
        'return_logistics_deductions': float(inv.return_logistics_deductions),
        'platform_coupon_credits': float(inv.platform_coupon_credits),
        'adjustments_total': float(inv.adjustments_total),
        'net_amount': float(inv.net_amount),
        'abs_net_amount': float(abs(inv.net_amount)),
        'direction': inv.direction,
        'direction_display': inv.get_direction_display(),
        'status': inv.status,
        'status_display': inv.get_status_display(),
        'is_visible_to_merchant': bool(inv.is_visible_to_merchant),
        'payment_method_used': inv.payment_method_used,
        'payment_method_display': inv.get_payment_method_used_display() if inv.payment_method_used else '',
        'payment_reference': inv.payment_reference,
        'payment_receipt_url': _build_receipt_url(inv.payment_receipt, request=request),
        'merchant_notes': inv.merchant_notes,
        'admin_notes': inv.admin_notes,
        'rejection_reason': inv.rejection_reason,
        'issued_at': inv.issued_at.isoformat() if inv.issued_at else None,
        'submitted_at': inv.submitted_at.isoformat() if inv.submitted_at else None,
        'paid_at': inv.paid_at.isoformat() if inv.paid_at else None,
        'created_at': inv.created_at.isoformat() if inv.created_at else None,
        'adjustments': [
            {
                'id': str(adj.id),
                'title': adj.title,
                'amount': float(adj.amount),
                'created_at': adj.created_at.isoformat() if adj.created_at else None,
            }
            for adj in inv.adjustments.all()
        ],
    }
    if include_orders:
        orders = (
            Order.objects.filter(vendor_invoice=inv)
            .order_by('created_at')
            .values(
                'id',
                'order_number',
                'payment_method',
                'subtotal',
                'delivery_fee',
                'discount_amount',
                'coupon_funded_by',
                'total_amount',
                'is_commission_deducted',
                'created_at',
            )
        )
        data['orders'] = [
            {
                'id': str(o['id']),
                'order_number': o['order_number'],
                'payment_method': o['payment_method'],
                'subtotal': float(o['subtotal'] or 0),
                'delivery_fee': float(o['delivery_fee'] or 0),
                'discount_amount': float(o['discount_amount'] or 0),
                'coupon_funded_by': o['coupon_funded_by'] or '',
                'total_amount': float(o['total_amount'] or 0),
                'is_commission_deducted': bool(o['is_commission_deducted']),
                'created_at': o['created_at'].isoformat() if o['created_at'] else None,
            }
            for o in orders
        ]
    return data


def _parse_date(val):
    if not val:
        return None
    return datetime.strptime(str(val).strip()[:10], '%Y-%m-%d').date()


# =====================================================================
# Merchant (Tager) Invoice Endpoints
# =====================================================================

class MerchantInvoiceListView(APIView):
    """GET /api/v1/merchant/invoices/"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        restaurants = Restaurant.objects.filter(owner=request.user)
        if not restaurants.exists():
            return Response({
                'invoices': [],
                'summary': {
                    'total_due_from_vendor': 0.0,
                    'total_payable_to_vendor': 0.0,
                    'total_paid': 0.0,
                    'pending_count': 0,
                },
                'platform_finance': _platform_finance_info(),
            })

        qs = (
            VendorInvoice.objects.filter(
                restaurant__in=restaurants,
                is_visible_to_merchant=True,
            )
            .exclude(status__in=[VendorInvoice.Status.DRAFT, VendorInvoice.Status.CANCELLED])
            .select_related('restaurant')
            .prefetch_related('adjustments')
            .order_by('-created_at')
        )
        status_filter = request.query_params.get('status')
        if status_filter and status_filter != 'ALL':
            qs = qs.filter(status=status_filter)

        invoices = list(qs[:100])
        total_due_from_vendor = sum(
            (abs(float(i.net_amount)) for i in invoices if i.direction == VendorInvoice.Direction.DUE_FROM_VENDOR and i.status in (VendorInvoice.Status.ISSUED, VendorInvoice.Status.UNDER_REVIEW)),
            0.0,
        )
        total_payable_to_vendor = sum(
            (float(i.net_amount) for i in invoices if i.direction == VendorInvoice.Direction.PAYABLE_TO_VENDOR and i.status == VendorInvoice.Status.ISSUED),
            0.0,
        )
        total_paid = sum(
            (abs(float(i.net_amount)) for i in invoices if i.status == VendorInvoice.Status.PAID),
            0.0,
        )
        pending_count = sum(1 for i in invoices if i.status in (VendorInvoice.Status.ISSUED, VendorInvoice.Status.UNDER_REVIEW))

        return Response({
            'invoices': [_serialize_invoice(inv, request=request) for inv in invoices],
            'summary': {
                'total_due_from_vendor': round(total_due_from_vendor, 2),
                'total_payable_to_vendor': round(total_payable_to_vendor, 2),
                'total_paid': round(total_paid, 2),
                'pending_count': pending_count,
            },
            'platform_finance': _platform_finance_info(),
        })


class MerchantInvoiceDetailView(APIView):
    """GET /api/v1/merchant/invoices/<uuid:invoice_id>/"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, invoice_id):
        inv = get_object_or_404(
            VendorInvoice.objects.select_related('restaurant').prefetch_related('adjustments'),
            id=invoice_id,
            restaurant__owner=request.user,
            is_visible_to_merchant=True,
        )
        if inv.status in (VendorInvoice.Status.DRAFT, VendorInvoice.Status.CANCELLED):
            return Response({'error': 'الفاتورة غير متاحة للعرض.'}, status=status.HTTP_404_NOT_FOUND)
        return Response({
            'invoice': _serialize_invoice(inv, request=request, include_orders=True),
            'platform_finance': _platform_finance_info(),
        })


class MerchantInvoiceSubmitPaymentView(APIView):
    """POST /api/v1/merchant/invoices/<uuid:invoice_id>/submit-payment/"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, invoice_id):
        inv = get_object_or_404(
            VendorInvoice.objects.select_related('restaurant').prefetch_related('adjustments'),
            id=invoice_id,
            restaurant__owner=request.user,
            is_visible_to_merchant=True,
        )
        payment_method = str(request.data.get('payment_method_used') or VendorInvoice.PaymentMethodUsed.BANK_TRANSFER).upper()
        payment_reference = str(request.data.get('payment_reference') or '')
        merchant_notes = str(request.data.get('merchant_notes') or '')
        payment_receipt = request.FILES.get('payment_receipt')

        try:
            updated = submit_invoice_payment_proof(
                invoice=inv,
                actor=request.user,
                payment_method=payment_method,
                payment_reference=payment_reference,
                payment_receipt=payment_receipt,
                merchant_notes=merchant_notes,
            )
            return Response({
                'message': 'تم إرسال بيانات التحويل وإيصال السداد بنجاح للمراجعة.',
                'invoice': _serialize_invoice(updated, request=request, include_orders=True),
            })
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


# =====================================================================
# Supervisor / Ops Finance Invoice Endpoints
# =====================================================================

class SupervisorInvoiceListView(APIView):
    """GET /api/v1/supervisor/invoices/"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)

        qs = (
            VendorInvoice.objects.select_related('restaurant')
            .prefetch_related('adjustments')
            .order_by('-created_at')
        )
        status_filter = request.query_params.get('status')
        if status_filter and status_filter != 'ALL':
            qs = qs.filter(status=status_filter)
        direction_filter = request.query_params.get('direction')
        if direction_filter and direction_filter != 'ALL':
            qs = qs.filter(direction=direction_filter)
        restaurant_id = request.query_params.get('restaurant_id')
        if restaurant_id and restaurant_id != 'ALL':
            qs = qs.filter(restaurant_id=restaurant_id)
        q = (request.query_params.get('q') or '').strip()
        if q:
            qs = qs.filter(Q(invoice_number__icontains=q) | Q(restaurant__name__icontains=q))

        invoices = list(qs[:150])
        all_restaurants = list(
            Restaurant.objects.order_by('name').values('id', 'name', 'commission_rate', 'currency_id', 'is_active')
        )

        draft_count = sum(1 for i in invoices if i.status == VendorInvoice.Status.DRAFT)
        review_count = sum(1 for i in invoices if i.status == VendorInvoice.Status.UNDER_REVIEW)
        due_from_vendors = sum(
            (abs(float(i.net_amount)) for i in invoices if i.direction == VendorInvoice.Direction.DUE_FROM_VENDOR and i.status in (VendorInvoice.Status.ISSUED, VendorInvoice.Status.UNDER_REVIEW)),
            0.0,
        )
        payable_to_vendors = sum(
            (float(i.net_amount) for i in invoices if i.direction == VendorInvoice.Direction.PAYABLE_TO_VENDOR and i.status == VendorInvoice.Status.ISSUED),
            0.0,
        )

        return Response({
            'invoices': [_serialize_invoice(inv, request=request) for inv in invoices],
            'summary': {
                'total_count': len(invoices),
                'draft_count': draft_count,
                'under_review_count': review_count,
                'due_from_vendors_total': round(due_from_vendors, 2),
                'payable_to_vendors_total': round(payable_to_vendors, 2),
            },
            'restaurants': [
                {
                    'id': str(r['id']),
                    'name': r['name'],
                    'commission_rate': float(r['commission_rate']) if r['commission_rate'] is not None else None,
                    'currency': r['currency_id'] or 'EGP',
                    'is_active': bool(r['is_active']),
                }
                for r in all_restaurants
            ],
            'platform_finance': _platform_finance_info(),
        })


class SupervisorGenerateInvoicesView(APIView):
    """POST /api/v1/supervisor/invoices/generate/"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)

        try:
            start_date = _parse_date(request.data.get('start_date'))
            end_date = _parse_date(request.data.get('end_date'))
            if not start_date or not end_date:
                return Response({'error': 'يرجى تحديد تاريخ البداية وتاريخ النهاية'}, status=status.HTTP_400_BAD_REQUEST)
        except ValueError:
            return Response({'error': 'صيغة التاريخ غير صحيحة (YYYY-MM-DD)'}, status=status.HTTP_400_BAD_REQUEST)

        restaurant_id = request.data.get('restaurant_id') or None
        if restaurant_id == 'ALL':
            restaurant_id = None
        comm_override = request.data.get('commission_rate')
        vat_override = request.data.get('vat_rate')
        is_visible = request.data.get('is_visible_to_merchant', True)
        if isinstance(is_visible, str):
            is_visible = is_visible.lower() not in ('false', '0', 'no')
        admin_notes = str(request.data.get('admin_notes') or '')

        try:
            created, skipped = generate_vendor_invoices(
                start_date=start_date,
                end_date=end_date,
                restaurant_id=restaurant_id,
                commission_rate_override=comm_override,
                vat_rate_override=vat_override,
                is_visible_to_merchant=bool(is_visible),
                admin_notes=admin_notes,
                created_by=request.user,
            )
        except (ValueError, InvalidOperation) as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        if created:
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.CASH_SETTLED,
                target_type='VendorInvoice',
                target_id=','.join(inv.invoice_number for inv in created[:5]),
                target_name=f"توليد {len(created)} مسودة فاتورة ({start_date} إلى {end_date})",
                details={'count': len(created), 'start_date': start_date.isoformat(), 'end_date': end_date.isoformat()},
            )

        return Response({
            'message': f'تم توليد {len(created)} مسودة فاتورة بنجاح.' if created else 'لا توجد طلبات مسلمة غير مفوترة في هذه الفترة.',
            'created_count': len(created),
            'skipped_count': len(skipped),
            'invoices': [_serialize_invoice(inv, request=request) for inv in created],
        }, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class SupervisorInvoiceDetailView(APIView):
    """GET / PATCH / DELETE /api/v1/supervisor/invoices/<uuid:invoice_id>/"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, invoice_id):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)
        inv = get_object_or_404(
            VendorInvoice.objects.select_related('restaurant').prefetch_related('adjustments'),
            id=invoice_id,
        )
        return Response({
            'invoice': _serialize_invoice(inv, request=request, include_orders=True),
            'platform_finance': _platform_finance_info(),
        })

    def patch(self, request, invoice_id):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)
        inv = get_object_or_404(VendorInvoice, id=invoice_id)
        try:
            updated = update_draft_invoice_rates(
                invoice=inv,
                commission_rate=request.data.get('commission_rate'),
                vat_rate=request.data.get('vat_rate'),
                is_visible_to_merchant=request.data.get('is_visible_to_merchant'),
                admin_notes=request.data.get('admin_notes'),
            )
            return Response({
                'message': 'تم تحديث بنود وحسابات المسودة بنجاح',
                'invoice': _serialize_invoice(updated, request=request, include_orders=True),
            })
        except (ValueError, InvalidOperation) as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, invoice_id):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)
        inv = get_object_or_404(VendorInvoice, id=invoice_id)
        try:
            delete_draft_invoice(inv)
            return Response({'message': 'تم حذف مسودة الفاتورة وتحرير طلباتها بنجاح'})
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class SupervisorInvoiceAdjustmentView(APIView):
    """POST / DELETE adjustments on a DRAFT invoice."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, invoice_id):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)
        inv = get_object_or_404(VendorInvoice, id=invoice_id)
        title = (request.data.get('title') or '').strip()
        amount = request.data.get('amount')
        if not title or amount is None or str(amount).strip() == '':
            return Response({'error': 'يرجى إدخال البيان والمبلغ'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            updated = add_invoice_adjustment(inv, title=title, amount=amount, created_by=request.user)
            return Response({
                'message': 'تمت إضافة البند وإعادة حساب الفاتورة',
                'invoice': _serialize_invoice(updated, request=request, include_orders=True),
            })
        except (ValueError, InvalidOperation) as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, invoice_id, adj_id):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)
        adj = get_object_or_404(VendorInvoiceAdjustment, id=adj_id, invoice_id=invoice_id)
        try:
            updated = delete_invoice_adjustment(adj)
            return Response({
                'message': 'تم حذف البند وإعادة حساب الفاتورة',
                'invoice': _serialize_invoice(updated, request=request, include_orders=True),
            })
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class SupervisorInvoiceIssueView(APIView):
    """POST /api/v1/supervisor/invoices/<uuid:invoice_id>/issue/"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, invoice_id):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)
        inv = get_object_or_404(VendorInvoice.objects.select_related('restaurant'), id=invoice_id)
        is_visible = request.data.get('is_visible_to_merchant')
        try:
            updated = issue_vendor_invoice(inv, actor=request.user, is_visible_to_merchant=is_visible)
            return Response({
                'message': f'تم إصدار واعتماد الفاتورة #{updated.invoice_number} بنجاح',
                'invoice': _serialize_invoice(updated, request=request, include_orders=True),
            })
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class SupervisorInvoiceReviewPaymentView(APIView):
    """POST /api/v1/supervisor/invoices/<uuid:invoice_id>/review-payment/"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, invoice_id):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)
        inv = get_object_or_404(VendorInvoice.objects.select_related('restaurant'), id=invoice_id)
        action = str(request.data.get('action') or '').lower()
        payment_method = str(request.data.get('payment_method_used') or '')
        payment_reference = str(request.data.get('payment_reference') or '')
        admin_notes = str(request.data.get('admin_notes') or '')
        rejection_reason = str(request.data.get('rejection_reason') or '')
        payment_receipt = request.FILES.get('payment_receipt')

        try:
            updated = review_vendor_invoice_payment(
                invoice=inv,
                actor=request.user,
                action=action,
                payment_method=payment_method,
                payment_reference=payment_reference,
                payment_receipt=payment_receipt,
                admin_notes=admin_notes,
                rejection_reason=rejection_reason,
            )
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.CASH_APPROVED if action == 'approve' else SupervisorActionLog.ActionType.CASH_REJECTED,
                target_type='VendorInvoice',
                target_id=str(updated.id),
                target_name=f"فاتورة {updated.invoice_number} - {updated.restaurant.name}",
                details={'action': action, 'net_amount': str(updated.net_amount)},
            )
            return Response({
                'message': 'تم اعتماد السداد بنجاح' if action == 'approve' else 'تم رفض الإيصال وإعادته للتاجر',
                'invoice': _serialize_invoice(updated, request=request, include_orders=True),
            })
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class SupervisorPaymentSettingsView(APIView):
    """GET/PATCH /api/v1/supervisor/invoices/payment-settings/"""
    permission_classes = [permissions.IsAuthenticated]

    EDITABLE_FIELDS = (
        ('platform_instapay_name', 120),
        ('platform_instapay_phone', 40),
        ('platform_instapay_address', 120),
        ('platform_bank_name', 120),
        ('platform_bank_account', 120),
        ('platform_legal_name', 150),
        ('platform_tax_number', 80),
    )

    def get(self, request):
        if not _is_supervisor_or_ops(request.user):
            return Response({'error': 'صلاحيات غير كافية'}, status=status.HTTP_403_FORBIDDEN)
        return Response({
            'platform_finance': _platform_finance_info(),
            'can_edit': _is_ops_or_admin(request.user),
        })

    def patch(self, request):
        if not _is_ops_or_admin(request.user):
            return Response(
                {'error': 'تعديل بيانات التحصيل و InstaPay متاح فقط لمدير العمليات أو الأدمن.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        settings_obj = PlatformSetting.get_settings()
        update_fields = []
        changes = {}

        for field_name, max_len in self.EDITABLE_FIELDS:
            if field_name not in request.data:
                continue
            val = str(request.data.get(field_name) or '').strip()
            if len(val) > max_len:
                return Response(
                    {'error': f'قيمة الحقل {field_name} تتجاوز الحد الأقصى ({max_len} حرف).'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            old_val = getattr(settings_obj, field_name, '') or ''
            if val != old_val:
                setattr(settings_obj, field_name, val)
                update_fields.append(field_name)
                changes[field_name] = {'from': old_val, 'to': val}

        if update_fields:
            settings_obj.save()
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.FINANCE_SETTINGS_UPDATED,
                target_type='PlatformSetting',
                target_id=str(settings_obj.pk),
                target_name='إعدادات التحصيل و InstaPay للمنصة',
                details={'changes': changes},
            )

        return Response({
            'message': 'تم حفظ بيانات التحصيل و InstaPay بنجاح وتحديثها لدى التجار فوراً.',
            'platform_finance': _platform_finance_info(),
            'can_edit': True,
        })

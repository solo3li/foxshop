from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from apps.accounts.models import PlatformSetting
from apps.notifications.services import (
    publish_centrifugo_event,
    send_fcm_push_notification_async,
    send_fcm_to_supervisors,
)
from apps.orders.models import Order, OrderReturn
from apps.payments.models import VendorInvoice, VendorInvoiceAdjustment
from apps.restaurants.models import Restaurant


def _q2(value) -> Decimal:
    return Decimal(str(value or '0.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def _order_billable_gross(order: Order) -> Decimal:
    """
    For STORE_OWN_FLEET (non-overflow) orders, platform net commission applies on
    total customer bill (subtotal + delivery_fee) and zero delivery cost hits platform.
    For PLATFORM_MANAGED / overflow orders, merchant gross & commission apply on subtotal.
    """
    sub = Decimal(str(order.subtotal or 0))
    rest = getattr(order, 'restaurant', None)
    is_own_fleet_direct = (
        rest is not None
        and getattr(rest, 'delivery_mode', None) == Restaurant.DeliveryMode.STORE_OWN_FLEET
        and not bool(getattr(order, 'is_platform_overflow', False))
    )
    if is_own_fleet_direct:
        return _q2(sub + Decimal(str(order.delivery_fee or 0)))
    return _q2(sub)


def recalculate_vendor_invoice(invoice: VendorInvoice) -> VendorInvoice:
    """Recompute all invoice totals from linked delivered orders, returns, and manual adjustments."""
    orders_qs = Order.objects.filter(vendor_invoice=invoice).select_related('restaurant')
    orders_list = list(orders_qs)

    cod_orders = [o for o in orders_list if o.payment_method == Order.PaymentMethod.COD]
    online_orders = [
        o for o in orders_list if o.payment_method in (Order.PaymentMethod.CARD, Order.PaymentMethod.WALLET)
    ]

    cod_gross = _q2(sum((_order_billable_gross(o) for o in cod_orders), Decimal('0.00')))
    online_gross = _q2(sum((_order_billable_gross(o) for o in online_orders), Decimal('0.00')))
    total_gross = _q2(cod_gross + online_gross)

    comm_rate = Decimal(str(invoice.commission_rate or '0.00'))
    total_comm = _q2(total_gross * (comm_rate / Decimal('100.00')))

    already_deducted = Decimal('0.00')
    for o in orders_list:
        if getattr(o, 'is_commission_deducted', False):
            already_deducted += _q2(_order_billable_gross(o) * (comm_rate / Decimal('100.00')))
    already_deducted = min(total_comm, _q2(already_deducted))

    net_comm = _q2(max(Decimal('0.00'), total_comm - already_deducted))

    vat_rate = Decimal(str(invoice.vat_rate or '0.00'))
    vat_amount = _q2(net_comm * (vat_rate / Decimal('100.00')))

    # Merchant-liable completed/refunded returns for orders in this invoice
    merchant_returns_qs = OrderReturn.objects.filter(
        order__vendor_invoice=invoice,
        liability=OrderReturn.Liability.MERCHANT,
        status__in=[OrderReturn.Status.COMPLETED, OrderReturn.Status.RETURNED_TO_STORE, OrderReturn.Status.APPROVED],
    )
    returns_sum = merchant_returns_qs.aggregate(total=Sum('refund_amount'))['total'] or Decimal('0.00')
    returns_deductions = _q2(returns_sum)

    # Return trip logistics cost billed to merchant when liability == MERCHANT & PHYSICAL_RETURN
    from apps.orders.models import OrderReturnAssistant
    physical_merchant_returns = merchant_returns_qs.filter(return_type=OrderReturn.ReturnType.PHYSICAL_RETURN)
    primary_logistics_sum = physical_merchant_returns.aggregate(total=Sum('driver_earnings'))['total'] or Decimal('0.00')
    assistant_logistics_sum = (
        OrderReturnAssistant.objects.filter(order_return__in=physical_merchant_returns)
        .exclude(status=OrderReturnAssistant.Status.CANCELLED)
        .aggregate(total=Sum('assistant_fee'))['total']
        or Decimal('0.00')
    )
    return_logistics_deductions = _q2(primary_logistics_sum + assistant_logistics_sum)

    # Platform-funded coupons applied on online or COD orders credit the merchant back
    coupon_credits = _q2(
        sum(
            (
                Decimal(str(o.discount_amount or 0))
                for o in orders_list
                if str(getattr(o, 'coupon_funded_by', '') or '').upper() == 'PLATFORM'
            ),
            Decimal('0.00'),
        )
    )

    adj_sum = (
        invoice.adjustments.aggregate(total=Sum('amount'))['total']
        or Decimal('0.00')
    )
    adjustments_total = _q2(adj_sum)

    # Signed Net Balance:
    # + Online sales held by platform + Platform coupon credits + Positive adjustments
    # - Net platform commission - VAT - Merchant returns deductions - Merchant return logistics
    net_amount = _q2(
        online_gross
        + coupon_credits
        + adjustments_total
        - net_comm
        - vat_amount
        - returns_deductions
        - return_logistics_deductions
    )

    if net_amount > Decimal('0.00'):
        direction = VendorInvoice.Direction.PAYABLE_TO_VENDOR
    elif net_amount < Decimal('0.00'):
        direction = VendorInvoice.Direction.DUE_FROM_VENDOR
    else:
        direction = VendorInvoice.Direction.BALANCED

    invoice.orders_count = len(orders_list)
    invoice.cod_orders_count = len(cod_orders)
    invoice.online_orders_count = len(online_orders)
    invoice.cod_gross_sales = cod_gross
    invoice.online_gross_sales = online_gross
    invoice.total_gross_sales = total_gross
    invoice.commission_amount = total_comm
    invoice.already_deducted_commission = already_deducted
    invoice.net_commission = net_comm
    invoice.vat_amount = vat_amount
    invoice.returns_deductions = returns_deductions
    invoice.return_logistics_deductions = return_logistics_deductions
    invoice.platform_coupon_credits = coupon_credits
    invoice.adjustments_total = adjustments_total
    invoice.net_amount = net_amount
    invoice.direction = direction
    invoice.save()
    return invoice


@transaction.atomic
def generate_vendor_invoices(
    start_date: date,
    end_date: date,
    restaurant_id=None,
    commission_rate_override=None,
    vat_rate_override=None,
    is_visible_to_merchant: bool = True,
    admin_notes: str = '',
    created_by=None,
):
    """
    Generate manual DRAFT VendorInvoice rows for unbilled DELIVERED orders in [start_date, end_date].
    Each delivered order is linked via order.vendor_invoice to guarantee zero double-billing.
    """
    if start_date > end_date:
        raise ValueError('تاريخ البداية يجب أن يكون قبل أو مساوياً لتاريخ النهاية.')

    platform_setting = PlatformSetting.get_settings()
    default_comm = Decimal(str(platform_setting.platform_commission_percent or '15.00'))
    default_own_fleet_comm = Decimal(str(getattr(platform_setting, 'own_fleet_commission_percent', None) or '10.00'))
    default_vat = Decimal(str(getattr(platform_setting, 'commission_vat_percent', '0.00') or '0.00'))

    restaurants_qs = Restaurant.objects.all()
    if restaurant_id:
        restaurants_qs = restaurants_qs.filter(id=restaurant_id)
    else:
        restaurants_qs = restaurants_qs.filter(is_active=True)

    created_invoices = []
    skipped_restaurants = []

    for rest in restaurants_qs.select_related('currency', 'owner'):
        unbilled_orders = list(
            Order.objects.select_for_update()
            .filter(
                restaurant=rest,
                status=Order.Status.DELIVERED,
                vendor_invoice__isnull=True,
                created_at__date__gte=start_date,
                created_at__date__lte=end_date,
            )
            .order_by('created_at')
        )
        if not unbilled_orders:
            skipped_restaurants.append({'id': str(rest.id), 'name': rest.name})
            continue

        if commission_rate_override is not None and str(commission_rate_override).strip() != '':
            comm_rate = _q2(commission_rate_override)
        elif rest.commission_rate is not None:
            comm_rate = _q2(rest.commission_rate)
        elif rest.delivery_mode == Restaurant.DeliveryMode.STORE_OWN_FLEET:
            comm_rate = _q2(default_own_fleet_comm)
        else:
            comm_rate = _q2(default_comm)

        if vat_rate_override is not None and str(vat_rate_override).strip() != '':
            vat_rate = _q2(vat_rate_override)
        else:
            vat_rate = _q2(default_vat)

        invoice = VendorInvoice.objects.create(
            restaurant=rest,
            start_date=start_date,
            end_date=end_date,
            currency=rest.currency_id or 'EGP',
            commission_rate=comm_rate,
            vat_rate=vat_rate,
            status=VendorInvoice.Status.DRAFT,
            is_visible_to_merchant=bool(is_visible_to_merchant),
            admin_notes=admin_notes or '',
            created_by=created_by,
        )
        Order.objects.filter(id__in=[o.id for o in unbilled_orders]).update(vendor_invoice=invoice)
        recalculate_vendor_invoice(invoice)
        created_invoices.append(invoice)

    return created_invoices, skipped_restaurants


@transaction.atomic
def update_draft_invoice_rates(
    invoice: VendorInvoice,
    commission_rate=None,
    vat_rate=None,
    is_visible_to_merchant=None,
    admin_notes=None,
) -> VendorInvoice:
    if invoice.status != VendorInvoice.Status.DRAFT:
        raise ValueError('يمكن تعديل نسب وملاحظات المسودة فقط قبل إصدارها.')
    if commission_rate is not None:
        invoice.commission_rate = _q2(commission_rate)
    if vat_rate is not None:
        invoice.vat_rate = _q2(vat_rate)
    if is_visible_to_merchant is not None:
        invoice.is_visible_to_merchant = bool(is_visible_to_merchant)
    if admin_notes is not None:
        invoice.admin_notes = str(admin_notes)
    invoice.save()
    return recalculate_vendor_invoice(invoice)


@transaction.atomic
def add_invoice_adjustment(invoice: VendorInvoice, title: str, amount, created_by=None) -> VendorInvoice:
    if invoice.status != VendorInvoice.Status.DRAFT:
        raise ValueError('لا يمكن إضافة بنود تسوية بعد إصدار الفاتورة.')
    VendorInvoiceAdjustment.objects.create(
        invoice=invoice,
        title=str(title).strip(),
        amount=_q2(amount),
        created_by=created_by,
    )
    return recalculate_vendor_invoice(invoice)


@transaction.atomic
def delete_invoice_adjustment(adjustment: VendorInvoiceAdjustment) -> VendorInvoice:
    invoice = adjustment.invoice
    if invoice.status != VendorInvoice.Status.DRAFT:
        raise ValueError('لا يمكن حذف بنود تسوية بعد إصدار الفاتورة.')
    adjustment.delete()
    return recalculate_vendor_invoice(invoice)


@transaction.atomic
def delete_draft_invoice(invoice: VendorInvoice) -> None:
    if invoice.status != VendorInvoice.Status.DRAFT:
        raise ValueError('يمكن حذف الفواتير في حالة المسودة فقط.')
    Order.objects.filter(vendor_invoice=invoice).update(vendor_invoice=None)
    invoice.delete()


@transaction.atomic
def issue_vendor_invoice(invoice: VendorInvoice, actor=None, is_visible_to_merchant=None) -> VendorInvoice:
    if invoice.status != VendorInvoice.Status.DRAFT:
        raise ValueError('الفاتورة ليست في حالة مسودة.')
    if is_visible_to_merchant is not None:
        invoice.is_visible_to_merchant = bool(is_visible_to_merchant)
    invoice.status = VendorInvoice.Status.ISSUED
    invoice.issued_by = actor
    invoice.issued_at = timezone.now()
    invoice.save()

    owner_id = getattr(invoice.restaurant, 'owner_id', None)
    if invoice.is_visible_to_merchant and owner_id:
        abs_net = abs(invoice.net_amount)
        if invoice.direction == VendorInvoice.Direction.DUE_FROM_VENDOR:
            body = (
                f"فاتورة عمولة المنصة للفترة ({invoice.start_date} → {invoice.end_date}) "
                f"بقيمة مستحقة {abs_net} {invoice.currency}"
            )
        elif invoice.direction == VendorInvoice.Direction.PAYABLE_TO_VENDOR:
            body = (
                f"كشف تسوية مستحقات متجرك للفترة ({invoice.start_date} → {invoice.end_date}) "
                f"بصافي {abs_net} {invoice.currency}"
            )
        else:
            body = f"كشف حساب للفترة ({invoice.start_date} → {invoice.end_date}) متوازن (0 {invoice.currency})"

        publish_centrifugo_event(
            f"orders:merchant_{owner_id}",
            "VENDOR_INVOICE_ISSUED",
            {'invoice_id': str(invoice.id), 'invoice_number': invoice.invoice_number},
        )
        send_fcm_push_notification_async(
            user_id=owner_id,
            title=f"فاتورة جديدة #{invoice.invoice_number} 🧾",
            body=body,
            data={
                'event': 'VENDOR_INVOICE_ISSUED',
                'invoice_id': str(invoice.id),
                'invoice_number': invoice.invoice_number,
                'url': '/',
            },
            priority='high',
        )
    return invoice


@transaction.atomic
def submit_invoice_payment_proof(
    invoice: VendorInvoice,
    actor,
    payment_method: str,
    payment_reference: str,
    payment_receipt=None,
    merchant_notes: str = '',
) -> VendorInvoice:
    if invoice.status != VendorInvoice.Status.ISSUED:
        raise ValueError('لا يمكن رفع إيصال السداد إلا لفاتورة صادرة بانتظار السداد.')
    if invoice.direction != VendorInvoice.Direction.DUE_FROM_VENDOR:
        raise ValueError('هذه الفاتورة مستحقة للمتجر وليست مطلوباً سدادها من التاجر.')
    if not payment_reference and not payment_receipt:
        raise ValueError('يرجى إدخال الرقم المرجعي للتحويل أو إرفاق صورة الإيصال.')

    valid_methods = {c[0] for c in VendorInvoice.PaymentMethodUsed.choices}
    invoice.payment_method_used = payment_method if payment_method in valid_methods else VendorInvoice.PaymentMethodUsed.BANK_TRANSFER
    invoice.payment_reference = (payment_reference or '').strip()
    if payment_receipt is not None:
        invoice.payment_receipt = payment_receipt
    if merchant_notes:
        invoice.merchant_notes = merchant_notes.strip()
    invoice.rejection_reason = ''
    invoice.status = VendorInvoice.Status.UNDER_REVIEW
    invoice.submitted_at = timezone.now()
    invoice.save()

    abs_net = abs(invoice.net_amount)
    publish_centrifugo_event(
        "supervisor:operations",
        "VENDOR_INVOICE_PROOF_SUBMITTED",
        {'invoice_id': str(invoice.id), 'invoice_number': invoice.invoice_number},
    )
    send_fcm_to_supervisors(
        title=f"إيصال سداد فاتورة #{invoice.invoice_number} 🧾",
        body=f"{invoice.restaurant.name} رفع إيصال تحويل بمبلغ {abs_net} {invoice.currency} للمراجعة",
        data={
            'event': 'VENDOR_INVOICE_PROOF_SUBMITTED',
            'invoice_id': str(invoice.id),
            'invoice_number': invoice.invoice_number,
            'url': '/',
        },
        priority='high',
    )
    return invoice


@transaction.atomic
def review_vendor_invoice_payment(
    invoice: VendorInvoice,
    actor,
    action: str,
    payment_method: str = '',
    payment_reference: str = '',
    payment_receipt=None,
    admin_notes: str = '',
    rejection_reason: str = '',
) -> VendorInvoice:
    if action == 'approve':
        if invoice.status not in (VendorInvoice.Status.UNDER_REVIEW, VendorInvoice.Status.ISSUED):
            raise ValueError('يمكن اعتماد السداد فقط للفواتير الصادرة أو قيد المراجعة.')
        valid_methods = {c[0] for c in VendorInvoice.PaymentMethodUsed.choices}
        if payment_method and payment_method in valid_methods:
            invoice.payment_method_used = payment_method
        if payment_reference:
            invoice.payment_reference = payment_reference.strip()
        if payment_receipt is not None:
            invoice.payment_receipt = payment_receipt
        if admin_notes:
            invoice.admin_notes = admin_notes.strip()
        invoice.rejection_reason = ''
        invoice.status = VendorInvoice.Status.PAID
        invoice.reviewed_by = actor
        invoice.paid_at = timezone.now()
        invoice.save()

        owner_id = getattr(invoice.restaurant, 'owner_id', None)
        if invoice.is_visible_to_merchant and owner_id:
            publish_centrifugo_event(
                f"orders:merchant_{owner_id}",
                "VENDOR_INVOICE_PAID",
                {'invoice_id': str(invoice.id), 'invoice_number': invoice.invoice_number},
            )
            send_fcm_push_notification_async(
                user_id=owner_id,
                title=f"تم اعتماد سداد الفاتورة #{invoice.invoice_number} ✅",
                body=f"تمت تسوية الفاتورة ({invoice.start_date} → {invoice.end_date}) بنجاح.",
                data={
                    'event': 'VENDOR_INVOICE_PAID',
                    'invoice_id': str(invoice.id),
                    'invoice_number': invoice.invoice_number,
                    'url': '/',
                },
                priority='high',
            )
        return invoice

    if action == 'reject':
        if invoice.status != VendorInvoice.Status.UNDER_REVIEW:
            raise ValueError('يمكن رفض إيصال السداد فقط إذا كانت الفاتورة قيد المراجعة.')
        invoice.status = VendorInvoice.Status.ISSUED
        invoice.reviewed_by = actor
        invoice.rejection_reason = (rejection_reason or 'تم رفض إيصال التحويل، يرجى مراجعة البيانات وإعادة الرفع.').strip()
        if admin_notes:
            invoice.admin_notes = admin_notes.strip()
        invoice.save()

        owner_id = getattr(invoice.restaurant, 'owner_id', None)
        if invoice.is_visible_to_merchant and owner_id:
            send_fcm_push_notification_async(
                user_id=owner_id,
                title=f"تم رفض إيصال الفاتورة #{invoice.invoice_number} ⚠️",
                body=invoice.rejection_reason,
                data={
                    'event': 'VENDOR_INVOICE_REJECTED',
                    'invoice_id': str(invoice.id),
                    'invoice_number': invoice.invoice_number,
                    'url': '/',
                },
                priority='high',
            )
        return invoice

    raise ValueError('إجراء غير صالح (المتاح: approve أو reject).')

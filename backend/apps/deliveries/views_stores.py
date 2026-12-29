import logging
from datetime import timedelta
from decimal import Decimal
from django.core.cache import cache
from django.db.models import Sum, Q, Count, F
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from core.cache_utils import (
    PreSerializedJSONResponse,
    dumps_json_bytes,
    get_cached_bytes,
    set_cached_bytes,
)
from core.image_utils import build_imgproxy_url
from apps.accounts.models import PlatformSetting
from apps.deliveries.models import SupervisorActionLog
from apps.deliveries.views_ops import (
    IsOpsManagerOrAdmin,
    IsSupervisorOrAbove,
    log_supervisor_action,
)
from apps.menus.models import MenuItem
from apps.orders.models import Order, OrderItem, OrderReturn
from apps.payments.models import VendorInvoice
from apps.restaurants.models import (
    DeliveryZone,
    OperatingHours,
    Restaurant,
    StoreSector,
)
from apps.restaurants.views import invalidate_search_cache

logger = logging.getLogger(__name__)

STORES_CACHE_VERSION_KEY = 'supervisor_stores:version'

LIVE_ORDER_STATUSES = (
    Order.Status.PENDING,
    Order.Status.CONFIRMED,
    Order.Status.PREPARING,
    Order.Status.READY_FOR_PICKUP,
    Order.Status.ON_THE_WAY,
)

OPEN_INVOICE_STATUSES = (
    VendorInvoice.Status.ISSUED,
    VendorInvoice.Status.UNDER_REVIEW,
)


def _get_stores_cache_version() -> int:
    ver = cache.get(STORES_CACHE_VERSION_KEY)
    if ver is None:
        cache.set(STORES_CACHE_VERSION_KEY, 1, None)
        return 1
    return int(ver)


def invalidate_supervisor_stores_cache():
    """O(1) version bump for supervisor store lists, analytics, and details."""
    try:
        cache.incr(STORES_CACHE_VERSION_KEY)
    except Exception:
        curr = cache.get(STORES_CACHE_VERSION_KEY)
        next_ver = (int(curr) + 1) if curr is not None else 2
        cache.set(STORES_CACHE_VERSION_KEY, next_ver, None)
    cache.delete('supervisor_stats:v1')


def _parse_days_param(raw_days: str | None) -> tuple[str, object]:
    """Return normalized period label ('1'|'7'|'30'|'all') and period_start datetime or None."""
    val = str(raw_days or '30').strip().lower()
    if val == 'all':
        return 'all', None
    try:
        days = int(val)
    except (ValueError, TypeError):
        days = 30
    days = max(1, min(days, 365))
    today_start = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    period_start = today_start if days == 1 else today_start - timedelta(days=days - 1)
    return str(days), period_start


def _build_media_url(field, request, width=320, height=320):
    if not field:
        return None
    try:
        url = field.url
    except Exception:
        return None
    if not url:
        return None
    if request and not url.startswith(('http://', 'https://')):
        url = request.build_absolute_uri(url)
    return build_imgproxy_url(url, request=request, width=width, height=height, quality=80) or url


def _is_store_open_now(hours_list, local_dt) -> bool:
    """Evaluate OperatingHours for the current local weekday/time; defaults True if no schedule set."""
    if not hours_list:
        return True
    today_idx = local_dt.weekday()
    now_time = local_dt.time()
    today_slot = next((h for h in hours_list if h.day == today_idx), None)
    if not today_slot:
        return True
    if today_slot.is_closed:
        return False
    if today_slot.opening_time <= today_slot.closing_time:
        return today_slot.opening_time <= now_time <= today_slot.closing_time
    # Overnight shift (e.g. 12:00 -> 02:00)
    return now_time >= today_slot.opening_time or now_time <= today_slot.closing_time


def _collect_store_metrics(store_ids: list, period_start, default_comm_rate: Decimal):
    """
    Aggregate per-store KPIs across Orders, OrderReturns, VendorInvoices, MenuItems, and OperatingHours
    using isolated grouped SQL queries (zero N+1 and zero Cartesian sum inflation).
    """
    if not store_ids:
        return {}

    period_q = Q(created_at__gte=period_start) if period_start is not None else Q()
    delivered_q = period_q & Q(status=Order.Status.DELIVERED)

    order_rows = (
        Order.objects.filter(restaurant_id__in=store_ids)
        .values('restaurant_id')
        .annotate(
            live_orders=Count('id', filter=Q(status__in=LIVE_ORDER_STATUSES)),
            period_orders=Count('id', filter=period_q),
            delivered_orders=Count('id', filter=delivered_q),
            cancelled_orders=Count('id', filter=period_q & Q(status=Order.Status.CANCELLED)),
            gmv_total=Sum('subtotal', filter=delivered_q),
            gmv_cod=Sum('subtotal', filter=delivered_q & Q(payment_method=Order.PaymentMethod.COD)),
            gmv_online=Sum(
                'subtotal',
                filter=delivered_q & Q(payment_method__in=[Order.PaymentMethod.CARD, Order.PaymentMethod.WALLET]),
            ),
            unbilled_orders=Count('id', filter=Q(status=Order.Status.DELIVERED, vendor_invoice__isnull=True)),
            unbilled_sales=Sum('subtotal', filter=Q(status=Order.Status.DELIVERED, vendor_invoice__isnull=True)),
            delivery_subsidy_total=Sum('delivery_subsidy', filter=delivered_q),
            service_fees_total=Sum('service_fee', filter=delivered_q),
            heavy_order_fees_total=Sum('heavy_order_fee', filter=delivered_q),
            customer_delivery_fees_total=Sum('delivery_fee', filter=delivered_q),
            driver_payouts_decoupled=Sum(
                'driver_payout_amount',
                filter=delivered_q & Q(driver_payout_amount__isnull=False),
            ),
            driver_payouts_legacy_fee=Sum(
                'delivery_fee',
                filter=delivered_q & Q(driver_payout_amount__isnull=True),
            ),
            platform_coupons_total=Sum(
                'discount_amount',
                filter=delivered_q & Q(coupon_funded_by='PLATFORM'),
            ),
        )
    )
    order_map = {str(r['restaurant_id']): r for r in order_rows}

    ret_filter = Q(order__restaurant_id__in=store_ids)
    if period_start is not None:
        ret_filter &= Q(created_at__gte=period_start)
    active_phys_return_q = Q(
        return_type=OrderReturn.ReturnType.PHYSICAL_RETURN,
        status__in=[
            OrderReturn.Status.APPROVED,
            OrderReturn.Status.OFFERED,
            OrderReturn.Status.ASSIGNED,
            OrderReturn.Status.PICKED_UP_FROM_CUSTOMER,
            OrderReturn.Status.RETURNED_TO_STORE,
            OrderReturn.Status.COMPLETED,
        ],
    )
    return_rows = (
        OrderReturn.objects.filter(ret_filter)
        .values('order__restaurant_id')
        .annotate(
            returns_count=Count('id'),
            returns_amount=Sum(
                'refund_amount',
                filter=Q(status__in=[
                    OrderReturn.Status.APPROVED,
                    OrderReturn.Status.RETURNED_TO_STORE,
                    OrderReturn.Status.COMPLETED,
                ]),
            ),
            ret_drv_merchant=Sum(
                'driver_earnings',
                filter=active_phys_return_q & Q(liability=OrderReturn.Liability.MERCHANT),
            ),
            ret_drv_platform=Sum(
                'driver_earnings',
                filter=active_phys_return_q & ~Q(liability=OrderReturn.Liability.MERCHANT),
            ),
        )
    )
    return_map = {str(r['order__restaurant_id']): r for r in return_rows}

    # Assistant driver payouts on delivered orders (non-cancelled)
    from apps.deliveries.models import DeliveryTripAssistant
    from apps.orders.models import OrderReturnAssistant
    asst_filter = Q(
        trip__order__restaurant_id__in=store_ids,
        trip__order__status=Order.Status.DELIVERED,
    )
    if period_start is not None:
        asst_filter &= Q(trip__order__created_at__gte=period_start)
    asst_rows = (
        DeliveryTripAssistant.objects.filter(asst_filter)
        .exclude(status=DeliveryTripAssistant.Status.CANCELLED)
        .values('trip__order__restaurant_id')
        .annotate(assistant_payouts_total=Sum('assistant_fee'))
    )
    asst_map = {str(r['trip__order__restaurant_id']): float(r['assistant_payouts_total'] or 0) for r in asst_rows}

    ret_asst_filter = Q(
        order_return__order__restaurant_id__in=store_ids,
        order_return__return_type=OrderReturn.ReturnType.PHYSICAL_RETURN,
        order_return__status__in=[
            OrderReturn.Status.APPROVED,
            OrderReturn.Status.OFFERED,
            OrderReturn.Status.ASSIGNED,
            OrderReturn.Status.PICKED_UP_FROM_CUSTOMER,
            OrderReturn.Status.RETURNED_TO_STORE,
            OrderReturn.Status.COMPLETED,
        ],
    )
    if period_start is not None:
        ret_asst_filter &= Q(order_return__created_at__gte=period_start)
    ret_asst_rows = (
        OrderReturnAssistant.objects.filter(ret_asst_filter)
        .exclude(status=OrderReturnAssistant.Status.CANCELLED)
        .values('order_return__order__restaurant_id')
        .annotate(
            ret_asst_merchant=Sum(
                'assistant_fee',
                filter=Q(order_return__liability=OrderReturn.Liability.MERCHANT),
            ),
            ret_asst_platform=Sum(
                'assistant_fee',
                filter=~Q(order_return__liability=OrderReturn.Liability.MERCHANT),
            ),
        )
    )
    ret_asst_map = {str(r['order_return__order__restaurant_id']): r for r in ret_asst_rows}

    invoice_rows = (
        VendorInvoice.objects.filter(restaurant_id__in=store_ids, status__in=OPEN_INVOICE_STATUSES)
        .values('restaurant_id')
        .annotate(
            open_invoices_count=Count('id'),
            due_from_vendor_total=Sum(
                'net_amount',
                filter=Q(direction=VendorInvoice.Direction.DUE_FROM_VENDOR),
            ),
            payable_to_vendor_total=Sum(
                'net_amount',
                filter=Q(direction=VendorInvoice.Direction.PAYABLE_TO_VENDOR),
            ),
        )
    )
    invoice_map = {str(r['restaurant_id']): r for r in invoice_rows}

    menu_rows = (
        MenuItem.objects.filter(category__restaurant_id__in=store_ids)
        .values('category__restaurant_id')
        .annotate(
            menu_items_count=Count('id'),
            available_items_count=Count('id', filter=Q(is_available=True)),
        )
    )
    menu_map = {str(r['category__restaurant_id']): r for r in menu_rows}

    hours_map = {}
    for oh in OperatingHours.objects.filter(restaurant_id__in=store_ids):
        hours_map.setdefault(str(oh.restaurant_id), []).append(oh)

    from apps.deliveries.models import DriverProfile, FleetAgency
    own_fleet_counts = {
        str(r['own_fleet_restaurant_id']): int(r['cnt'] or 0)
        for r in DriverProfile.objects.filter(own_fleet_restaurant_id__in=store_ids)
        .values('own_fleet_restaurant_id')
        .annotate(cnt=Count('id'))
    }
    assigned_agencies_map: dict[str, list[dict]] = {}
    for ag in FleetAgency.objects.filter(
        assigned_restaurants__id__in=store_ids,
        approval_status=FleetAgency.ApprovalStatus.APPROVED,
    ).prefetch_related('assigned_restaurants').distinct():
        for ar in ag.assigned_restaurants.all():
            if ar.id in store_ids:
                assigned_agencies_map.setdefault(str(ar.id), []).append({
                    'id': str(ag.id),
                    'name': ag.name,
                    'is_active': bool(ag.is_active),
                })

    return {
        'orders': order_map,
        'returns': return_map,
        'assistants': asst_map,
        'return_assistants': ret_asst_map,
        'invoices': invoice_map,
        'menus': menu_map,
        'hours': hours_map,
        'own_fleet_counts': own_fleet_counts,
        'assigned_agencies': assigned_agencies_map,
        'default_comm_rate': default_comm_rate,
    }


def _serialize_store_row(store: Restaurant, metrics: dict, local_dt, request) -> dict:
    sid = str(store.id)
    ord_m = metrics['orders'].get(sid, {})
    ret_m = metrics['returns'].get(sid, {})
    ret_asst_m = metrics.get('return_assistants', {}).get(sid, {})
    assistant_payouts_total = float(metrics.get('assistants', {}).get(sid, 0.0))
    inv_m = metrics['invoices'].get(sid, {})
    menu_m = metrics['menus'].get(sid, {})
    hours_list = metrics['hours'].get(sid, [])
    default_comm_rate = metrics['default_comm_rate']

    period_orders = int(ord_m.get('period_orders') or 0)
    delivered_orders = int(ord_m.get('delivered_orders') or 0)
    cancelled_orders = int(ord_m.get('cancelled_orders') or 0)
    cancellation_rate = round((cancelled_orders / period_orders) * 100, 1) if period_orders > 0 else 0.0

    gmv_total = float(ord_m.get('gmv_total') or 0)
    gmv_cod = float(ord_m.get('gmv_cod') or 0)
    gmv_online = float(ord_m.get('gmv_online') or 0)
    aov = round(gmv_total / delivered_orders, 2) if delivered_orders > 0 else 0.0

    effective_comm = store.commission_rate if store.commission_rate is not None else default_comm_rate
    estimated_commission = round(gmv_total * (float(effective_comm) / 100.0), 2)

    due_raw = float(inv_m.get('due_from_vendor_total') or 0)
    payable_raw = float(inv_m.get('payable_to_vendor_total') or 0)

    owner = store.owner
    owner_name = (owner.get_full_name() or owner.username) if owner else ''
    sector_name = store.sector.name if store.sector else store.get_store_type_display() if hasattr(store, 'get_store_type_display') else store.store_type

    return {
        'id': sid,
        'name': store.name,
        'logo_url': _build_media_url(store.logo, request, width=200, height=200),
        'sector_code': store.sector.code if store.sector else store.store_type,
        'sector_name': sector_name,
        'store_type': store.store_type,
        'owner_id': str(owner.id) if owner else None,
        'owner_name': owner_name,
        'owner_username': owner.username if owner else '',
        'owner_phone': getattr(owner, 'phone_number', '') if owner else '',
        'address_text': store.address_text,
        'latitude': float(store.latitude) if store.latitude is not None else None,
        'longitude': float(store.longitude) if store.longitude is not None else None,
        'delivery_mode': store.delivery_mode,
        'delivery_mode_display': store.get_delivery_mode_display(),
        'pending_delivery_mode': store.pending_delivery_mode or '',
        'delivery_mode_request_note': store.delivery_mode_request_note or '',
        'delivery_mode_requested_at': store.delivery_mode_requested_at.isoformat() if store.delivery_mode_requested_at else None,
        'own_fleet_captains_count': int(metrics.get('own_fleet_counts', {}).get(sid, 0)),
        'assigned_agencies': metrics.get('assigned_agencies', {}).get(sid, []),
        'is_active': store.is_active,
        'is_busy': store.is_busy,
        'is_open_now': _is_store_open_now(hours_list, local_dt),
        'rating': round(float(store.rating or 5.0), 2),
        'rating_count': int(store.rating_count or 0),
        'estimated_prep_time_minutes': int(store.estimated_prep_time_minutes or 25),
        'delivery_fee': float(store.delivery_fee or 0),
        'min_order_amount': float(store.min_order_amount or 0),
        'currency': store.currency_id or 'EGP',
        'commission_rate': float(store.commission_rate) if store.commission_rate is not None else None,
        'effective_commission_rate': float(effective_comm),
        'zones': [{'id': str(z.id), 'name': z.name} for z in store.delivery_zones.all()],
        'menu_items_count': int(menu_m.get('menu_items_count') or 0),
        'available_items_count': int(menu_m.get('available_items_count') or 0),
        'live_orders': int(ord_m.get('live_orders') or 0),
        'period_orders': period_orders,
        'delivered_orders': delivered_orders,
        'cancelled_orders': cancelled_orders,
        'cancellation_rate': cancellation_rate,
        'gmv_total': round(gmv_total, 2),
        'gmv_cod': round(gmv_cod, 2),
        'gmv_online': round(gmv_online, 2),
        'aov': aov,
        'estimated_commission': estimated_commission,
        'returns_count': int(ret_m.get('returns_count') or 0),
        'returns_amount': round(float(ret_m.get('returns_amount') or 0), 2),
        'unbilled_orders_count': int(ord_m.get('unbilled_orders') or 0),
        'unbilled_sales_total': round(float(ord_m.get('unbilled_sales') or 0), 2),
        'open_invoices_count': int(inv_m.get('open_invoices_count') or 0),
        'due_from_vendor_total': round(abs(due_raw), 2),
        'payable_to_vendor_total': round(abs(payable_raw), 2),
        'delivery_subsidy_total': round(float(ord_m.get('delivery_subsidy_total') or 0), 2),
        'service_fees_total': round(float(ord_m.get('service_fees_total') or 0), 2),
        'heavy_order_fees_total': round(float(ord_m.get('heavy_order_fees_total') or 0), 2),
        'customer_delivery_fees_total': round(float(ord_m.get('customer_delivery_fees_total') or 0), 2),
        'driver_payouts_total': round(
            float(ord_m.get('driver_payouts_decoupled') or 0)
            + float(ord_m.get('driver_payouts_legacy_fee') or 0) * 0.80,
            2,
        ),
        'assistant_payouts_total': round(assistant_payouts_total, 2),
        'merchant_billed_return_logistics': round(
            float(ret_m.get('ret_drv_merchant') or 0) + float(ret_asst_m.get('ret_asst_merchant') or 0),
            2,
        ),
        'platform_borne_return_logistics': round(
            float(ret_m.get('ret_drv_platform') or 0) + float(ret_asst_m.get('ret_asst_platform') or 0),
            2,
        ),
        'platform_coupons_total': round(float(ord_m.get('platform_coupons_total') or 0), 2),
        'created_at': store.created_at.isoformat() if store.created_at else None,
    }


class SupervisorStoresListView(APIView):
    """Directory of all stores with live operational status, filters, and period KPIs."""

    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        days_label, period_start = _parse_days_param(request.query_params.get('days'))
        q = str(request.query_params.get('q', '') or '').strip()
        sector = str(request.query_params.get('sector', 'ALL') or 'ALL').strip().upper()
        zone_id = str(request.query_params.get('zone_id', 'ALL') or 'ALL').strip()
        status_filter = str(request.query_params.get('status', 'all') or 'all').strip().lower()
        delivery_mode = str(request.query_params.get('delivery_mode', 'ALL') or 'ALL').strip().upper()
        sort_by = str(request.query_params.get('sort_by', 'gmv') or 'gmv').strip().lower()

        try:
            page = max(1, int(request.query_params.get('page', 1)))
        except (ValueError, TypeError):
            page = 1
        try:
            page_size = max(1, min(100, int(request.query_params.get('page_size', 25))))
        except (ValueError, TypeError):
            page_size = 25

        ver = _get_stores_cache_version()
        cache_key = (
            f"supervisor_stores:list:v{ver}:{days_label}:{sector}:{zone_id}:"
            f"{status_filter}:{delivery_mode}:{sort_by}:{page}:{page_size}:{q}"
        )
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(cached_bytes, headers={'X-Cache': 'HIT'})

        qs = Restaurant.objects.filter(
            approval_status=Restaurant.ApprovalStatus.APPROVED,
        ).select_related('owner', 'sector', 'currency').prefetch_related('delivery_zones')

        global_agg = Restaurant.objects.filter(
            approval_status=Restaurant.ApprovalStatus.APPROVED,
        ).aggregate(
            total_stores=Count('id'),
            active_stores=Count('id', filter=Q(is_active=True)),
            busy_stores=Count('id', filter=Q(is_active=True, is_busy=True)),
            inactive_stores=Count('id', filter=Q(is_active=False)),
        )

        if q:
            qs = qs.filter(
                Q(name__icontains=q)
                | Q(address_text__icontains=q)
                | Q(owner__username__icontains=q)
                | Q(owner__first_name__icontains=q)
                | Q(owner__last_name__icontains=q)
                | Q(owner__phone_number__icontains=q)
            )
        if sector and sector != 'ALL':
            qs = qs.filter(Q(sector__code__iexact=sector) | Q(store_type__iexact=sector))
        if zone_id and zone_id != 'ALL':
            qs = qs.filter(delivery_zones__id=zone_id)
        if status_filter == 'active':
            qs = qs.filter(is_active=True, is_busy=False)
        elif status_filter == 'busy':
            qs = qs.filter(is_active=True, is_busy=True)
        elif status_filter == 'inactive':
            qs = qs.filter(is_active=False)
        if delivery_mode and delivery_mode != 'ALL':
            qs = qs.filter(delivery_mode=delivery_mode)

        stores_list = list(qs.distinct())
        store_ids = [s.id for s in stores_list]

        platform_settings = PlatformSetting.get_settings()
        default_comm = Decimal(str(platform_settings.platform_commission_percent or '15.00'))
        metrics = _collect_store_metrics(store_ids, period_start, default_comm)
        local_dt = timezone.localtime()

        rows = [_serialize_store_row(s, metrics, local_dt, request) for s in stores_list]

        if sort_by == 'orders':
            rows.sort(key=lambda r: (r['delivered_orders'], r['period_orders'], r['gmv_total']), reverse=True)
        elif sort_by == 'cancel_rate':
            rows.sort(key=lambda r: (r['cancellation_rate'], r['cancelled_orders']), reverse=True)
        elif sort_by == 'rating':
            rows.sort(key=lambda r: (r['rating'], r['rating_count']), reverse=True)
        elif sort_by == 'unbilled':
            rows.sort(key=lambda r: (r['unbilled_sales_total'], r['due_from_vendor_total']), reverse=True)
        elif sort_by == 'name':
            rows.sort(key=lambda r: r['name'])
        else:  # 'gmv' default
            rows.sort(key=lambda r: (r['gmv_total'], r['live_orders'], r['delivered_orders']), reverse=True)

        total_count = len(rows)
        start_idx = (page - 1) * page_size
        end_idx = start_idx + page_size
        paginated_rows = rows[start_idx:end_idx]

        sectors_list = [
            {'code': sec.code, 'name': sec.name}
            for sec in StoreSector.objects.filter(is_active=True).order_by('sort_order', 'name')
        ]
        zones_list = [
            {'id': str(z.id), 'name': z.name}
            for z in DeliveryZone.objects.filter(is_active=True).order_by('name')
        ]

        payload = {
            'days': days_label,
            'total_count': total_count,
            'page': page,
            'page_size': page_size,
            'has_next': end_idx < total_count,
            'global_counts': {
                'total_stores': global_agg['total_stores'] or 0,
                'active_stores': global_agg['active_stores'] or 0,
                'busy_stores': global_agg['busy_stores'] or 0,
                'inactive_stores': global_agg['inactive_stores'] or 0,
                'default_commission_rate': float(default_comm),
            },
            'sectors': sectors_list,
            'zones': zones_list,
            'stores': paginated_rows,
        }
        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, timeout=30)
        return PreSerializedJSONResponse(raw_bytes, headers={'X-Cache': 'MISS'})


class SupervisorStoresAnalyticsView(APIView):
    """Comprehensive store rankings, sector breakdown, financial totals, and risk watchlist."""

    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        days_label, period_start = _parse_days_param(request.query_params.get('days'))
        ver = _get_stores_cache_version()
        cache_key = f"supervisor_stores:analytics:v{ver}:{days_label}"
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(cached_bytes, headers={'X-Cache': 'HIT'})

        stores_list = list(
            Restaurant.objects.filter(
                approval_status=Restaurant.ApprovalStatus.APPROVED,
            ).select_related('owner', 'sector', 'currency').prefetch_related('delivery_zones')
        )
        store_ids = [s.id for s in stores_list]
        platform_settings = PlatformSetting.get_settings()
        default_comm = Decimal(str(platform_settings.platform_commission_percent or '15.00'))
        metrics = _collect_store_metrics(store_ids, period_start, default_comm)
        local_dt = timezone.localtime()

        rows = [_serialize_store_row(s, metrics, local_dt, request) for s in stores_list]

        total_stores = len(rows)
        active_stores = sum(1 for r in rows if r['is_active'])
        open_now_stores = sum(1 for r in rows if r['is_active'] and r['is_open_now'])
        busy_stores = sum(1 for r in rows if r['is_active'] and r['is_busy'])
        inactive_stores = sum(1 for r in rows if not r['is_active'])
        platform_fleet_stores = sum(1 for r in rows if r['delivery_mode'] == Restaurant.DeliveryMode.PLATFORM_MANAGED)
        store_own_fleet_stores = sum(1 for r in rows if r['delivery_mode'] == Restaurant.DeliveryMode.STORE_OWN_FLEET)

        period_orders = sum(r['period_orders'] for r in rows)
        delivered_orders = sum(r['delivered_orders'] for r in rows)
        cancelled_orders = sum(r['cancelled_orders'] for r in rows)
        overall_cancel_rate = round((cancelled_orders / period_orders) * 100, 1) if period_orders > 0 else 0.0

        gmv_total = round(sum(r['gmv_total'] for r in rows), 2)
        gmv_cod = round(sum(r['gmv_cod'] for r in rows), 2)
        gmv_online = round(sum(r['gmv_online'] for r in rows), 2)
        aov = round(gmv_total / delivered_orders, 2) if delivered_orders > 0 else 0.0
        total_est_comm = round(sum(r['estimated_commission'] for r in rows), 2)
        total_unbilled_orders = sum(r['unbilled_orders_count'] for r in rows)
        total_unbilled_sales = round(sum(r['unbilled_sales_total'] for r in rows), 2)
        total_open_due = round(sum(r['due_from_vendor_total'] for r in rows), 2)
        total_open_payable = round(sum(r['payable_to_vendor_total'] for r in rows), 2)
        total_returns_count = sum(r['returns_count'] for r in rows)
        total_returns_amount = round(sum(r['returns_amount'] for r in rows), 2)

        total_delivery_subsidy = round(sum(r['delivery_subsidy_total'] for r in rows), 2)
        total_service_fees = round(sum(r['service_fees_total'] for r in rows), 2)
        total_heavy_order_fees = round(sum(r['heavy_order_fees_total'] for r in rows), 2)
        total_customer_delivery_fees = round(sum(r['customer_delivery_fees_total'] for r in rows), 2)
        total_driver_payouts = round(sum(r['driver_payouts_total'] for r in rows), 2)
        total_assistant_payouts = round(sum(r['assistant_payouts_total'] for r in rows), 2)
        merchant_billed_return_logistics = round(sum(r['merchant_billed_return_logistics'] for r in rows), 2)
        platform_borne_return_logistics = round(sum(r['platform_borne_return_logistics'] for r in rows), 2)
        total_return_driver_payouts = round(merchant_billed_return_logistics + platform_borne_return_logistics, 2)
        total_platform_coupons = round(sum(r['platform_coupons_total'] for r in rows), 2)
        net_platform_margin = round(
            total_est_comm
            + total_customer_delivery_fees
            + total_heavy_order_fees
            + total_service_fees
            - total_driver_payouts
            - total_assistant_payouts
            - platform_borne_return_logistics
            - total_platform_coupons,
            2,
        )
        subsidy_to_commission_ratio = (
            round((total_delivery_subsidy / total_est_comm) * 100, 1)
            if total_est_comm > 0
            else 0.0
        )

        # Sector breakdown
        sector_acc = {}
        for r in rows:
            code = r['sector_code'] or 'OTHER'
            bucket = sector_acc.setdefault(code, {
                'sector_code': code,
                'sector_name': r['sector_name'] or code,
                'stores_count': 0,
                'delivered_orders': 0,
                'cancelled_orders': 0,
                'gmv_total': 0.0,
                'estimated_commission': 0.0,
            })
            bucket['stores_count'] += 1
            bucket['delivered_orders'] += r['delivered_orders']
            bucket['cancelled_orders'] += r['cancelled_orders']
            bucket['gmv_total'] += r['gmv_total']
            bucket['estimated_commission'] += r['estimated_commission']

        by_sector = []
        for b in sector_acc.values():
            b['gmv_total'] = round(b['gmv_total'], 2)
            b['estimated_commission'] = round(b['estimated_commission'], 2)
            b['share_percent'] = round((b['gmv_total'] / gmv_total) * 100, 1) if gmv_total > 0 else 0.0
            by_sector.append(b)
        by_sector.sort(key=lambda x: (x['gmv_total'], x['stores_count']), reverse=True)

        # Delivery mode breakdown
        by_delivery_mode = []
        for mode_code, mode_label in Restaurant.DeliveryMode.choices:
            subset = [r for r in rows if r['delivery_mode'] == mode_code]
            mode_gmv = round(sum(r['gmv_total'] for r in subset), 2)
            by_delivery_mode.append({
                'delivery_mode': mode_code,
                'label': mode_label,
                'stores_count': len(subset),
                'delivered_orders': sum(r['delivered_orders'] for r in subset),
                'gmv_total': mode_gmv,
                'share_percent': round((mode_gmv / gmv_total) * 100, 1) if gmv_total > 0 else 0.0,
            })

        # Leaderboards
        top_by_gmv = sorted(rows, key=lambda r: (r['gmv_total'], r['delivered_orders']), reverse=True)[:10]
        top_by_orders = sorted(rows, key=lambda r: (r['delivered_orders'], r['gmv_total']), reverse=True)[:10]
        top_rated = sorted(
            [r for r in rows if r['is_active']],
            key=lambda r: (r['rating'], r['rating_count'], r['delivered_orders']),
            reverse=True,
        )[:10]

        # Quality / Risk Watchlist
        watchlist = []
        for r in rows:
            reasons = []
            severity = 0
            if not r['is_active']:
                reasons.append('متجر معطل')
                severity += 40
            if r['is_busy'] and r['is_active']:
                reasons.append('وضع مشغول')
                severity += 15
            if r['period_orders'] >= 2 and r['cancellation_rate'] >= 15.0:
                reasons.append(f"نسبة إلغاء {r['cancellation_rate']}%")
                severity += 30 + int(r['cancellation_rate'])
            if r['returns_count'] >= 1:
                reasons.append(f"{r['returns_count']} مرتجعات")
                severity += 20 + r['returns_count'] * 5
            if r['rating_count'] >= 1 and r['rating'] < 3.8:
                reasons.append(f"تقييم منخفض ({r['rating']})")
                severity += 25
            if reasons:
                watchlist.append({
                    **r,
                    'watch_reasons': reasons,
                    'severity_score': severity,
                })
        watchlist.sort(key=lambda w: w['severity_score'], reverse=True)

        payload = {
            'days': days_label,
            'summary': {
                'total_stores': total_stores,
                'active_stores': active_stores,
                'open_now_stores': open_now_stores,
                'busy_stores': busy_stores,
                'inactive_stores': inactive_stores,
                'platform_fleet_stores': platform_fleet_stores,
                'store_own_fleet_stores': store_own_fleet_stores,
                'period_orders': period_orders,
                'delivered_orders': delivered_orders,
                'cancelled_orders': cancelled_orders,
                'overall_cancellation_rate': overall_cancel_rate,
                'gmv_total': gmv_total,
                'gmv_cod': gmv_cod,
                'gmv_online': gmv_online,
                'aov': aov,
                'total_estimated_commission': total_est_comm,
                'total_unbilled_orders': total_unbilled_orders,
                'total_unbilled_sales': total_unbilled_sales,
                'total_open_due_from_vendors': total_open_due,
                'total_open_payable_to_vendors': total_open_payable,
                'total_returns_count': total_returns_count,
                'total_returns_amount': total_returns_amount,
            },
            'unit_economics': {
                'total_delivery_subsidy': total_delivery_subsidy,
                'total_service_fees': total_service_fees,
                'total_heavy_order_fees': total_heavy_order_fees,
                'total_customer_delivery_fees': total_customer_delivery_fees,
                'total_driver_payouts': total_driver_payouts,
                'total_assistant_payouts': total_assistant_payouts,
                'total_return_driver_payouts': total_return_driver_payouts,
                'merchant_billed_return_logistics': merchant_billed_return_logistics,
                'platform_borne_return_logistics': platform_borne_return_logistics,
                'total_platform_coupons': total_platform_coupons,
                'net_platform_margin': net_platform_margin,
                'subsidy_to_commission_ratio': subsidy_to_commission_ratio,
            },
            'by_sector': by_sector,
            'by_delivery_mode': by_delivery_mode,
            'top_by_gmv': top_by_gmv,
            'top_by_orders': top_by_orders,
            'top_rated': top_rated,
            'watchlist': watchlist[:20],
        }
        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, timeout=45)
        return PreSerializedJSONResponse(raw_bytes, headers={'X-Cache': 'MISS'})


class SupervisorStoreDetailView(APIView):
    """Detailed store view including top ordered items, recent orders, invoices, and schedule."""

    permission_classes = [IsSupervisorOrAbove]

    def get(self, request, store_id):
        days_label, period_start = _parse_days_param(request.query_params.get('days'))
        try:
            store = (
                Restaurant.objects.select_related('owner', 'sector', 'currency')
                .prefetch_related('delivery_zones')
                .get(id=store_id)
            )
        except Restaurant.DoesNotExist:
            return Response({'error': 'المتجر غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        platform_settings = PlatformSetting.get_settings()
        default_comm = Decimal(str(platform_settings.platform_commission_percent or '15.00'))
        metrics = _collect_store_metrics([store.id], period_start, default_comm)
        local_dt = timezone.localtime()
        store_data = _serialize_store_row(store, metrics, local_dt, request)

        hours_list = metrics['hours'].get(str(store.id), [])
        hours_list_sorted = sorted(hours_list, key=lambda h: h.day)

        store_data.update({
            'description': store.description,
            'cover_image_url': _build_media_url(store.cover_image, request, width=900, height=400),
            'delivery_radius_km': float(store.delivery_radius_km or 10.0),
            'tax_number': store.tax_number,
            'commercial_register': store.commercial_register,
            'payout_bank_details': store.payout_bank_details,
            'operating_hours': [
                {
                    'day': h.day,
                    'day_display': h.get_day_display(),
                    'opening_time': h.opening_time.strftime('%H:%M'),
                    'closing_time': h.closing_time.strftime('%H:%M'),
                    'is_closed': h.is_closed,
                }
                for h in hours_list_sorted
            ],
        })

        item_filter = Q(order__restaurant=store, order__status=Order.Status.DELIVERED)
        if period_start is not None:
            item_filter &= Q(order__created_at__gte=period_start)

        top_items = [
            {
                'item_name': row['item_name'],
                'menu_item_id': str(row['menu_item_id']) if row['menu_item_id'] else None,
                'total_qty': int(row['total_qty'] or 0),
                'total_revenue': round(float(row['total_revenue'] or 0), 2),
                'orders_count': int(row['orders_count'] or 0),
            }
            for row in (
                OrderItem.objects.filter(item_filter)
                .values('menu_item_id', 'item_name')
                .annotate(
                    total_qty=Sum('quantity'),
                    total_revenue=Sum('total_price'),
                    orders_count=Count('order_id', distinct=True),
                )
                .order_by('-total_qty', '-total_revenue')[:10]
            )
        ]

        recent_orders = [
            {
                'id': str(o.id),
                'order_number': o.order_number,
                'status': o.status,
                'status_display': o.get_status_display(),
                'payment_method': o.payment_method,
                'subtotal': float(o.subtotal or 0),
                'delivery_fee': float(o.delivery_fee or 0),
                'total_amount': float(o.total_amount or 0),
                'customer_name': (o.customer.get_full_name() or o.customer.username) if o.customer else 'عميل',
                'driver_name': (
                    (o.delivery_trip.driver.get_full_name() or o.delivery_trip.driver.username)
                    if hasattr(o, 'delivery_trip') and o.delivery_trip and o.delivery_trip.driver
                    else None
                ),
                'created_at': o.created_at.isoformat() if o.created_at else None,
            }
            for o in (
                Order.objects.filter(restaurant=store)
                .select_related('customer', 'delivery_trip__driver')
                .order_by('-created_at')[:12]
            )
        ]

        recent_invoices = [
            {
                'id': str(inv.id),
                'invoice_number': inv.invoice_number,
                'start_date': inv.start_date.isoformat(),
                'end_date': inv.end_date.isoformat(),
                'status': inv.status,
                'status_display': inv.get_status_display(),
                'direction': inv.direction,
                'direction_display': inv.get_direction_display(),
                'orders_count': inv.orders_count,
                'total_gross_sales': float(inv.total_gross_sales or 0),
                'net_amount': float(inv.net_amount or 0),
                'currency': inv.currency,
            }
            for inv in VendorInvoice.objects.filter(restaurant=store).order_by('-created_at')[:10]
        ]

        recent_returns = [
            {
                'id': str(ret.id),
                'order_number': ret.order.order_number if ret.order else '',
                'return_type': ret.return_type,
                'return_type_display': ret.get_return_type_display(),
                'status': ret.status,
                'status_display': ret.get_status_display(),
                'liability': ret.liability,
                'liability_display': ret.get_liability_display(),
                'refund_amount': float(ret.refund_amount or 0),
                'created_at': ret.created_at.isoformat() if ret.created_at else None,
            }
            for ret in (
                OrderReturn.objects.filter(order__restaurant=store)
                .select_related('order')
                .order_by('-created_at')[:8]
            )
        ]

        return Response({
            'days': days_label,
            'store': store_data,
            'top_items': top_items,
            'recent_orders': recent_orders,
            'recent_invoices': recent_invoices,
            'recent_returns': recent_returns,
        })


class SupervisorStoreApplicationsView(APIView):
    """Dedicated endpoint listing pending/rejected Commercial Store and Home-Based Business applications."""

    permission_classes = [IsSupervisorOrAbove]

    def _doc_entry(self, field, label: str, request):
        if not field:
            return None
        try:
            raw_url = field.url
        except Exception:
            return None
        if not raw_url:
            return None
        if request and not raw_url.startswith(('http://', 'https://')):
            raw_url = request.build_absolute_uri(raw_url)
        thumb = build_imgproxy_url(raw_url, request=request, width=480, height=480, quality=78) or raw_url
        full = build_imgproxy_url(raw_url, request=request, width=1600, height=1600, quality=86) or raw_url
        return {'label': label, 'thumb_url': thumb, 'full_url': full}

    def get(self, request):
        status_filter = str(request.query_params.get('status', 'pending') or 'pending').strip().lower()
        business_kind = str(request.query_params.get('business_kind', 'all') or 'all').strip().upper()
        q = str(request.query_params.get('q', '') or '').strip()

        base_qs = (
            Restaurant.objects.filter(
                approval_status__in=[
                    Restaurant.ApprovalStatus.PENDING,
                    Restaurant.ApprovalStatus.REJECTED,
                ]
            )
            .exclude(owner__username__startswith='deleted_')
            .select_related('owner', 'sector', 'currency')
            .prefetch_related('delivery_zones')
            .order_by('-created_at')
        )

        counts = base_qs.aggregate(
            pending_count=Count('id', filter=Q(approval_status=Restaurant.ApprovalStatus.PENDING)),
            rejected_count=Count('id', filter=Q(approval_status=Restaurant.ApprovalStatus.REJECTED)),
            commercial_count=Count('id', filter=Q(business_kind=Restaurant.BusinessKind.COMMERCIAL_STORE)),
            home_based_count=Count('id', filter=Q(business_kind=Restaurant.BusinessKind.HOME_BASED)),
        )

        qs = base_qs
        if status_filter == 'pending':
            qs = qs.filter(approval_status=Restaurant.ApprovalStatus.PENDING)
        elif status_filter == 'rejected':
            qs = qs.filter(approval_status=Restaurant.ApprovalStatus.REJECTED)

        if business_kind in (Restaurant.BusinessKind.COMMERCIAL_STORE, Restaurant.BusinessKind.HOME_BASED):
            qs = qs.filter(business_kind=business_kind)

        if q:
            qs = qs.filter(
                Q(name__icontains=q)
                | Q(address_text__icontains=q)
                | Q(whatsapp_number__icontains=q)
                | Q(owner_national_id__icontains=q)
                | Q(owner__username__icontains=q)
                | Q(owner__first_name__icontains=q)
                | Q(owner__last_name__icontains=q)
                | Q(owner__phone_number__icontains=q)
            )

        platform_settings = PlatformSetting.get_settings()
        default_comm = float(platform_settings.platform_commission_percent or '15.00')

        doc_fields = (
            ('owner_personal_photo', 'صورة شخصية للمالك'),
            ('owner_id_document_front', 'إثبات الهوية (الأمام)'),
            ('owner_id_document_back', 'إثبات الهوية (الخلف)'),
            ('storefront_photo', 'واجهة المحل واللافتة'),
            ('interior_photo', 'داخل المحل / مكان التحضير'),
            ('commercial_register_photo', 'صورة السجل التجاري'),
            ('tax_card_photo', 'صورة البطاقة الضريبية'),
            ('product_sample_photo_1', 'عينة منتجات (1)'),
            ('product_sample_photo_2', 'عينة منتجات (2)'),
        )

        applications = []
        for store in qs:
            owner = store.owner
            docs = {}
            for key, label in doc_fields:
                entry = self._doc_entry(getattr(store, key, None), label, request)
                if entry:
                    docs[key] = entry
            applications.append({
                'id': str(store.id),
                'name': store.name,
                'description': store.description or '',
                'store_type': store.store_type,
                'store_type_display': store.get_store_type_display() if hasattr(store, 'get_store_type_display') else store.store_type,
                'sector_name': store.sector.name if store.sector else store.store_type,
                'business_kind': store.business_kind,
                'business_kind_display': store.get_business_kind_display(),
                'approval_status': store.approval_status,
                'rejection_reason': store.rejection_reason or '',
                'is_active': store.is_active,
                'delivery_mode': store.delivery_mode,
                'delivery_mode_display': store.get_delivery_mode_display(),
                'commission_rate': float(store.commission_rate) if store.commission_rate is not None else None,
                'default_commission_rate': default_comm,
                'address_text': store.address_text,
                'latitude': float(store.latitude) if store.latitude is not None else None,
                'longitude': float(store.longitude) if store.longitude is not None else None,
                'zones': [{'id': str(z.id), 'name': z.name, 'city': z.city} for z in store.delivery_zones.all()],
                'commercial_register': store.commercial_register or '',
                'tax_number': store.tax_number or '',
                'payout_bank_details': store.payout_bank_details or '',
                'whatsapp_number': store.whatsapp_number or (getattr(owner, 'phone_number', '') if owner else ''),
                'owner_national_id': store.owner_national_id or '',
                'owner_id_document_type': store.owner_id_document_type,
                'owner_id_document_type_display': store.get_owner_id_document_type_display(),
                'logo_url': _build_media_url(store.logo, request, width=240, height=240),
                'documents': docs,
                'documents_count': len(docs),
                'owner': {
                    'id': str(owner.id) if owner else None,
                    'username': owner.username if owner else '',
                    'full_name': (owner.get_full_name() or owner.username) if owner else '',
                    'first_name': owner.first_name if owner else '',
                    'last_name': owner.last_name if owner else '',
                    'phone_number': getattr(owner, 'phone_number', '') if owner else '',
                    'email': owner.email if owner else '',
                    'is_active': owner.is_active if owner else False,
                },
                'created_at': store.created_at.isoformat() if store.created_at else None,
                'approved_at': store.approved_at.isoformat() if store.approved_at else None,
            })

        return Response({
            'count': len(applications),
            'pending_count': counts['pending_count'] or 0,
            'rejected_count': counts['rejected_count'] or 0,
            'commercial_count': counts['commercial_count'] or 0,
            'home_based_count': counts['home_based_count'] or 0,
            'default_commission_rate': default_comm,
            'applications': applications,
        })


class SupervisorStoreActionView(APIView):
    """Operational & commercial actions on a store with strict RBAC and audit logging."""

    permission_classes = [IsSupervisorOrAbove]

    def post(self, request, store_id):
        try:
            store = Restaurant.objects.select_related('owner').get(id=store_id)
        except Restaurant.DoesNotExist:
            return Response({'error': 'المتجر غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        action = str(request.data.get('action', '') or '').strip().lower()
        reason = str(request.data.get('reason', '') or '').strip()

        if action == 'approve':
            update_fields = ['is_active', 'approval_status', 'approved_at', 'rejection_reason']
            details = {
                'previous_status': store.approval_status,
                'business_kind': store.business_kind,
                'reason': reason,
            }
            if 'commission_rate' in request.data:
                raw_rate = request.data.get('commission_rate')
                if raw_rate is not None and str(raw_rate).strip() != '':
                    try:
                        parsed_rate = Decimal(str(raw_rate))
                    except Exception:
                        return Response({'error': 'قيمة نسبة العمولة غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)
                    if parsed_rate < Decimal('0') or parsed_rate > Decimal('60'):
                        return Response(
                            {'error': 'نسبة العمولة يجب أن تكون بين 0% و 60%'},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    store.commission_rate = parsed_rate.quantize(Decimal('0.01'))
                    update_fields.append('commission_rate')
                    details['commission_rate'] = str(store.commission_rate)

            store.is_active = True
            store.approval_status = Restaurant.ApprovalStatus.APPROVED
            store.approved_at = timezone.now()
            store.rejection_reason = ''
            store.save(update_fields=update_fields)

            if store.owner and not store.owner.is_active:
                store.owner.is_active = True
                store.owner.save(update_fields=['is_active'])

            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.STORE_APPROVED,
                target_type='Restaurant',
                target_id=store.id,
                target_name=store.name,
                details=details,
            )
            invalidate_supervisor_stores_cache()
            invalidate_search_cache()
            from apps.notifications.services import notify_merchant_approved, publish_centrifugo_event
            notify_merchant_approved(store)
            publish_centrifugo_event('supervisor:operations', 'STORE_APPROVED', {
                'store_id': str(store.id),
                'store_name': store.name,
                'business_kind': store.business_kind,
            })
            return Response({
                'message': f"تم اعتماد وتفعيل متجر «{store.name}» وحساب المالك بنجاح",
                'store_id': str(store.id),
                'is_active': True,
                'owner_is_active': True,
                'approval_status': store.approval_status,
                'commission_rate': float(store.commission_rate) if store.commission_rate is not None else None,
            })

        if action == 'reject':
            if not reason:
                return Response(
                    {'error': 'يرجى كتابة سبب رفض طلب الانضمام.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            prev_status = store.approval_status
            store.is_active = False
            store.approval_status = Restaurant.ApprovalStatus.REJECTED
            store.rejection_reason = reason
            store.save(update_fields=['is_active', 'approval_status', 'rejection_reason'])

            if store.owner and store.owner.is_active:
                store.owner.is_active = False
                store.owner.save(update_fields=['is_active'])

            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.STORE_REJECTED,
                target_type='Restaurant',
                target_id=store.id,
                target_name=store.name,
                details={'previous_status': prev_status, 'reason': reason},
            )
            invalidate_supervisor_stores_cache()
            invalidate_search_cache()
            from apps.notifications.services import notify_merchant_rejected, publish_centrifugo_event
            notify_merchant_rejected(store, reason=reason)
            publish_centrifugo_event('supervisor:operations', 'STORE_REJECTED', {
                'store_id': str(store.id),
                'store_name': store.name,
                'reason': reason,
            })
            return Response({
                'message': f"تم رفض طلب انضمام «{store.name}» وإشعار صاحبه بالسبب",
                'store_id': str(store.id),
                'is_active': False,
                'approval_status': store.approval_status,
                'rejection_reason': reason,
            })

        if action == 'toggle_busy':
            new_busy = (
                bool(request.data['is_busy'])
                if 'is_busy' in request.data and request.data['is_busy'] is not None
                else not store.is_busy
            )
            prev_busy = store.is_busy
            store.is_busy = new_busy
            store.save(update_fields=['is_busy'])
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.STORE_BUSY_TOGGLED,
                target_type='Restaurant',
                target_id=store.id,
                target_name=store.name,
                details={'previous_is_busy': prev_busy, 'is_busy': new_busy, 'reason': reason},
            )
            invalidate_supervisor_stores_cache()
            invalidate_search_cache()
            msg = f"تم تفعيل وضع المشغول لمتجر {store.name}" if new_busy else f"تم إلغاء وضع المشغول لمتجر {store.name}"
            return Response({'message': msg, 'is_busy': store.is_busy, 'is_active': store.is_active})

        if action == 'toggle_active':
            new_active = (
                bool(request.data['is_active'])
                if 'is_active' in request.data and request.data['is_active'] is not None
                else not store.is_active
            )
            if not new_active and not reason:
                return Response(
                    {'error': 'يرجى كتابة سبب تعطيل المتجر قبل تأكيد الإيقاف.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            prev_active = store.is_active
            store.is_active = new_active
            store.save(update_fields=['is_active'])
            if (
                new_active
                and store.approval_status == Restaurant.ApprovalStatus.APPROVED
                and store.owner
                and not store.owner.is_active
                and getattr(store.owner, 'scheduled_deletion_at', None) is None
            ):
                store.owner.is_active = True
                store.owner.save(update_fields=['is_active'])
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.STORE_STATUS_TOGGLED,
                target_type='Restaurant',
                target_id=store.id,
                target_name=store.name,
                details={'previous_is_active': prev_active, 'is_active': new_active, 'reason': reason},
            )
            invalidate_supervisor_stores_cache()
            invalidate_search_cache()
            msg = f"تم تفعيل متجر {store.name} بنجاح" if new_active else f"تم إيقاف متجر {store.name} بنجاح"
            return Response({'message': msg, 'is_active': store.is_active, 'is_busy': store.is_busy})

        if action == 'update_commercial':
            if not IsOpsManagerOrAdmin().has_permission(request, self):
                return Response(
                    {'error': 'تعديل النسب التجارية أو نظام التوصيل متاح فقط لمدير العمليات أو الأدمن.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

            update_fields = []
            changes = {}

            if 'commission_rate' in request.data:
                raw_rate = request.data.get('commission_rate')
                prev_rate = str(store.commission_rate) if store.commission_rate is not None else None
                if raw_rate is None or str(raw_rate).strip() == '':
                    store.commission_rate = None
                    update_fields.append('commission_rate')
                    changes['commission_rate'] = {'from': prev_rate, 'to': None}
                else:
                    try:
                        parsed_rate = Decimal(str(raw_rate))
                    except Exception:
                        return Response({'error': 'قيمة نسبة العمولة غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)
                    if parsed_rate < Decimal('0') or parsed_rate > Decimal('60'):
                        return Response(
                            {'error': 'نسبة العمولة يجب أن تكون بين 0% و 60%'},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    store.commission_rate = parsed_rate.quantize(Decimal('0.01'))
                    update_fields.append('commission_rate')
                    changes['commission_rate'] = {'from': prev_rate, 'to': str(store.commission_rate)}

            if 'delivery_mode' in request.data and request.data.get('delivery_mode'):
                new_mode = str(request.data.get('delivery_mode')).strip().upper()
                valid_modes = {m[0] for m in Restaurant.DeliveryMode.choices}
                if new_mode not in valid_modes:
                    return Response({'error': 'نظام التوصيل المحدد غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
                if new_mode != store.delivery_mode:
                    changes['delivery_mode'] = {'from': store.delivery_mode, 'to': new_mode}
                    store.delivery_mode = new_mode
                    update_fields.append('delivery_mode')

            if not update_fields:
                return Response({'error': 'لم يتم تمرير أي حقول صالحة للتعديل'}, status=status.HTTP_400_BAD_REQUEST)

            store.save(update_fields=update_fields)
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.STORE_SETTINGS_UPDATED,
                target_type='Restaurant',
                target_id=store.id,
                target_name=store.name,
                details={'changes': changes, 'reason': reason},
            )
            invalidate_supervisor_stores_cache()
            invalidate_search_cache()
            return Response({
                'message': f"تم تحديث الإعدادات التجارية لمتجر {store.name}",
                'commission_rate': float(store.commission_rate) if store.commission_rate is not None else None,
                'delivery_mode': store.delivery_mode,
                'delivery_mode_display': store.get_delivery_mode_display(),
            })

        return Response({'error': 'إجراء غير معروف'}, status=status.HTTP_400_BAD_REQUEST)


ZONE_PRICING_DECIMAL_FIELDS = (
    'base_delivery_fee',
    'base_distance_km',
    'per_km_fee',
    'max_delivery_fee',
    'min_order_amount',
    'driver_base_fee',
    'driver_base_distance_km',
    'driver_per_km_fee',
    'driver_min_earnings',
    'driver_max_earnings',
    'subsidy_min_order_subtotal',
    'subsidy_max_commission_share_percent',
    'customer_min_delivery_fee',
    'max_subsidy_amount',
    'service_fee_fixed',
    'service_fee_percent',
    'service_fee_max',
    'driver_assistant_fee',
    'heavy_order_fee_per_assistant',
    'return_trip_payout_percent',
    'return_trip_min_earnings',
    'manual_surge_percent',
    'auto_surge_percent',
    'auto_surge_threshold_ratio',
)

ZONE_PRICING_BOOL_FIELDS = (
    'subsidy_enabled',
    'protect_platform_coupon_margin',
    'is_manual_surge_active',
    'is_auto_surge_enabled',
)


def _validate_polygon_coordinates(raw):
    """Validate [[lat, lng], ...] list; empty list clears polygon, otherwise requires >= 3 valid points."""
    if raw is None or raw == '':
        return [], None
    if not isinstance(raw, list):
        return None, 'إحداثيات المضلع يجب أن تكون قائمة من النقاط [[lat, lng], ...]'
    if len(raw) == 0:
        return [], None
    if len(raw) < 3:
        return None, 'يجب تحديد 3 نقاط على الأقل لتكوين مضلع جغرافي صالح'
    cleaned = []
    for idx, pt in enumerate(raw):
        if not isinstance(pt, (list, tuple)) or len(pt) < 2:
            return None, f'النقطة رقم {idx + 1} غير صالحة'
        try:
            lat = round(float(pt[0]), 6)
            lng = round(float(pt[1]), 6)
        except (TypeError, ValueError):
            return None, f'إحداثيات النقطة رقم {idx + 1} ليست أرقاماً صالحة'
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
            return None, f'إحداثيات النقطة رقم {idx + 1} خارج النطاق الجغرافي المسموح'
        cleaned.append([lat, lng])
    return cleaned, None


def _parse_bool(val):
    if isinstance(val, str):
        return val.strip().lower() in ('1', 'true', 'yes', 'on')
    return bool(val)


def _validate_zone_pricing_fields(data, existing_zone=None):
    """Validate all decimal and boolean pricing/surge fields; returns (pending_dict, error_str)."""
    pending = {}
    for field in ZONE_PRICING_DECIMAL_FIELDS:
        if field in data and data.get(field) is not None and data.get(field) != '':
            try:
                parsed = Decimal(str(data.get(field))).quantize(Decimal('0.01'))
            except Exception:
                return None, f'قيمة رقمية غير صالحة للحقل {field}'
            if parsed < Decimal('0.00'):
                return None, f'لا يمكن أن تكون قيمة {field} سالبة'
            if field in (
                'subsidy_max_commission_share_percent',
                'service_fee_percent',
                'manual_surge_percent',
                'auto_surge_percent',
            ) and parsed > Decimal('100.00'):
                return None, f'النسبة المئوية في {field} يجب أن تكون بين 0 و 100'
            if field == 'return_trip_payout_percent' and parsed > Decimal('200.00'):
                return None, 'نسبة أجر المرتجع يجب أن تكون بين 0 و 200'
            if field == 'auto_surge_threshold_ratio' and parsed < Decimal('0.50'):
                return None, 'معامل عتبة الذروة يجب ألا يقل عن 0.50'
            pending[field] = parsed

    for field in ZONE_PRICING_BOOL_FIELDS:
        if field in data:
            pending[field] = _parse_bool(data.get(field))

    eff_base_fee = pending.get(
        'base_delivery_fee',
        Decimal(str(existing_zone.base_delivery_fee)) if existing_zone else Decimal('15.00'),
    )
    eff_max_fee = pending.get(
        'max_delivery_fee',
        Decimal(str(existing_zone.max_delivery_fee)) if existing_zone else Decimal('35.00'),
    )
    if eff_max_fee < eff_base_fee:
        return None, 'الحد الأقصى لرسوم التوصيل يجب أن يكون أكبر من أو يساوي الرسوم الأساسية'

    eff_drv_min = pending.get(
        'driver_min_earnings',
        Decimal(str(existing_zone.driver_min_earnings)) if existing_zone else Decimal('20.00'),
    )
    eff_drv_max = pending.get(
        'driver_max_earnings',
        Decimal(str(existing_zone.driver_max_earnings)) if existing_zone else Decimal('45.00'),
    )
    if eff_drv_max < eff_drv_min:
        return None, 'الحد الأقصى لأجر الكابتن يجب أن يكون أكبر من أو يساوي الحد الأدنى'

    return pending, None


def _sync_operational_zone(rest_zone: DeliveryZone, supervisor_ids=None):
    """
    Create or update the linked deliveries.DeliveryZone (centroid, radius, polygon, metadata, supervisors).
    """
    import uuid as _uuid
    from django.contrib.auth import get_user_model
    from apps.deliveries.models import DeliveryZone as OpsDeliveryZone
    from apps.restaurants.models import haversine_distance_km

    coords = rest_zone.coordinates_list
    if coords and len(coords) >= 3:
        center_lat = sum(float(pt[0]) for pt in coords) / len(coords)
        center_lng = sum(float(pt[1]) for pt in coords) / len(coords)
        max_dist = max(haversine_distance_km(center_lat, center_lng, float(pt[0]), float(pt[1])) for pt in coords)
        radius_km = max(2.0, min(50.0, round(max_dist * 1.1, 2)))
    else:
        center_lat = 30.12
        center_lng = 31.61
        radius_km = 5.0

    ops_zone = rest_zone.operational_zone
    if ops_zone is None:
        ops_zone = OpsDeliveryZone.objects.filter(restaurant_zone=rest_zone).first()

    if ops_zone is None:
        code = f"ZN-{_uuid.uuid4().hex[:6].upper()}"
        while OpsDeliveryZone.objects.filter(code=code).exists():
            code = f"ZN-{_uuid.uuid4().hex[:6].upper()}"
        ops_zone = OpsDeliveryZone.objects.create(
            name=rest_zone.name,
            code=code,
            city=rest_zone.city,
            center_latitude=Decimal(str(round(center_lat, 6))),
            center_longitude=Decimal(str(round(center_lng, 6))),
            radius_km=radius_km,
            polygon_coordinates=coords,
            is_active=rest_zone.is_active,
            restaurant_zone=rest_zone,
        )
    else:
        ops_zone.name = rest_zone.name
        ops_zone.city = rest_zone.city
        ops_zone.center_latitude = Decimal(str(round(center_lat, 6)))
        ops_zone.center_longitude = Decimal(str(round(center_lng, 6)))
        ops_zone.radius_km = radius_km
        ops_zone.polygon_coordinates = coords
        ops_zone.is_active = rest_zone.is_active
        ops_zone.restaurant_zone = rest_zone
        ops_zone.save(update_fields=[
            'name', 'city', 'center_latitude', 'center_longitude',
            'radius_km', 'polygon_coordinates', 'is_active', 'restaurant_zone',
        ])

    if rest_zone.operational_zone_id != ops_zone.id:
        rest_zone.operational_zone = ops_zone
        rest_zone.save(update_fields=['operational_zone'])

    if supervisor_ids is not None:
        User = get_user_model()
        sups = User.objects.filter(
            id__in=supervisor_ids,
            is_active=True,
            role__in=['SUPERVISOR', 'OPS_MANAGER', 'ADMIN'],
        )
        ops_zone.supervisors.set(sups)

    # Best-effort cache bust for ops analytics overview
    for days_key in ('1', '7', '30', 'all'):
        cache.delete(f"ops_analytics_kpis:{days_key}")
    cache.delete("ops_analytics_kpis")
    return ops_zone


def _auto_assign_stores_inside_zone(zone: DeliveryZone, remove_outside: bool = False):
    """Link approved active stores falling inside zone polygon; optionally unlink stores outside."""
    coords = zone.coordinates_list
    if not coords or len(coords) < 3:
        return [], 0, 0

    stores = list(
        Restaurant.objects.filter(
            approval_status=Restaurant.ApprovalStatus.APPROVED,
            is_active=True,
            latitude__isnull=False,
            longitude__isnull=False,
        ).values_list('id', 'latitude', 'longitude')
    )
    matched_ids = [
        sid for sid, lat, lng in stores
        if zone.contains_point(float(lat), float(lng))
    ]
    existing_ids = set(zone.restaurants.values_list('id', flat=True))
    added_ids = [sid for sid in matched_ids if sid not in existing_ids]
    if added_ids:
        zone.restaurants.add(*added_ids)

    removed_count = 0
    if remove_outside:
        matched_set = set(matched_ids)
        to_remove = [sid for sid in existing_ids if sid not in matched_set]
        if to_remove:
            zone.restaurants.remove(*to_remove)
            removed_count = len(to_remove)

    return [str(sid) for sid in matched_ids], len(added_ids), removed_count


def _serialize_zone_pricing(zone: DeliveryZone, stores_count=None, orders_count=None) -> dict:
    ops = getattr(zone, 'operational_zone', None)
    if ops is not None:
        sup_ids = [str(s.id) for s in ops.supervisors.all()]
        ops_code = ops.code
        ops_id = str(ops.id)
        ops_drivers_count = getattr(ops, 'drivers_count_ann', None)
        if ops_drivers_count is None:
            ops_drivers_count = ops.drivers.count()
    else:
        sup_ids = []
        ops_code = None
        ops_id = None
        ops_drivers_count = 0

    s_count = stores_count if stores_count is not None else getattr(zone, 'stores_count_ann', None)
    if s_count is None:
        s_count = zone.restaurants.count()
    o_count = orders_count if orders_count is not None else getattr(zone, 'orders_count_ann', None)
    if o_count is None:
        o_count = zone.orders.count()

    return {
        'id': str(zone.id),
        'name': zone.name,
        'city': zone.city,
        'currency': getattr(zone, 'currency_id', 'EGP') or 'EGP',
        'is_active': bool(zone.is_active),
        'polygon_coordinates': zone.coordinates_list,
        'stores_count': int(s_count or 0),
        'orders_count': int(o_count or 0),
        'operational_zone_id': ops_id,
        'operational_zone_code': ops_code,
        'operational_zone_drivers_count': int(ops_drivers_count or 0),
        'supervisor_ids': sup_ids,
        'base_delivery_fee': float(zone.base_delivery_fee),
        'base_distance_km': float(zone.base_distance_km),
        'per_km_fee': float(zone.per_km_fee),
        'max_delivery_fee': float(zone.max_delivery_fee),
        'min_order_amount': float(zone.min_order_amount),
        'driver_base_fee': float(zone.driver_base_fee),
        'driver_base_distance_km': float(zone.driver_base_distance_km),
        'driver_per_km_fee': float(zone.driver_per_km_fee),
        'driver_min_earnings': float(zone.driver_min_earnings),
        'driver_max_earnings': float(zone.driver_max_earnings),
        'subsidy_enabled': bool(zone.subsidy_enabled),
        'subsidy_min_order_subtotal': float(zone.subsidy_min_order_subtotal),
        'subsidy_max_commission_share_percent': float(zone.subsidy_max_commission_share_percent),
        'customer_min_delivery_fee': float(zone.customer_min_delivery_fee),
        'max_subsidy_amount': float(getattr(zone, 'max_subsidy_amount', 20.0) or 0.0),
        'protect_platform_coupon_margin': bool(zone.protect_platform_coupon_margin),
        'service_fee_fixed': float(zone.service_fee_fixed),
        'service_fee_percent': float(zone.service_fee_percent),
        'service_fee_max': float(zone.service_fee_max),
        'driver_assistant_fee': float(zone.driver_assistant_fee),
        'heavy_order_fee_per_assistant': float(zone.heavy_order_fee_per_assistant),
        'return_trip_payout_percent': float(zone.return_trip_payout_percent),
        'return_trip_min_earnings': float(zone.return_trip_min_earnings),
        'is_manual_surge_active': bool(zone.is_manual_surge_active),
        'manual_surge_percent': float(zone.manual_surge_percent),
        'is_auto_surge_enabled': bool(zone.is_auto_surge_enabled),
        'auto_surge_percent': float(zone.auto_surge_percent),
        'auto_surge_threshold_ratio': float(zone.auto_surge_threshold_ratio),
    }


def _reload_zone_for_response(zone_id):
    return (
        DeliveryZone.objects.select_related('currency', 'operational_zone')
        .prefetch_related('operational_zone__supervisors')
        .annotate(
            stores_count_ann=Count('restaurants', distinct=True),
            orders_count_ann=Count('orders', distinct=True),
        )
        .filter(id=zone_id)
        .first()
    )


class SupervisorZonePricingView(APIView):
    """
    GET: Read full delivery zones, polygon boundaries, synced operational metadata, currencies, supervisors, and store pins.
    POST: Ops Manager / Admin only — create a new DeliveryZone + synced operational zone.
    PATCH: Ops Manager / Admin only — update metadata, polygon, supervisors, pricing, and surge config.
    """

    def get_permissions(self):
        if self.request.method in ('POST', 'PATCH', 'DELETE'):
            return [IsOpsManagerOrAdmin()]
        return [IsSupervisorOrAbove()]

    def get(self, request):
        from django.contrib.auth import get_user_model
        from apps.payments.models import Currency

        zones = (
            DeliveryZone.objects.select_related('currency', 'operational_zone')
            .prefetch_related('operational_zone__supervisors')
            .annotate(
                stores_count_ann=Count('restaurants', distinct=True),
                orders_count_ann=Count('orders', distinct=True),
            )
            .order_by('city', 'name')
        )
        default_comm = float(PlatformSetting.get_settings().platform_commission_percent or Decimal('15.00'))
        currencies = [
            {'code': c.code, 'name': c.name, 'symbol': c.symbol}
            for c in Currency.objects.all().order_by('code')
        ]
        User = get_user_model()
        supervisors = [
            {
                'id': str(u.id),
                'name': u.get_full_name() or u.username,
                'username': u.username,
                'role': u.role,
                'role_display': u.get_role_display(),
            }
            for u in User.objects.filter(
                is_active=True,
                role__in=['SUPERVISOR', 'OPS_MANAGER', 'ADMIN'],
            ).order_by('first_name', 'username')
        ]
        stores = [
            {
                'id': str(s.id),
                'name': s.name,
                'latitude': float(s.latitude),
                'longitude': float(s.longitude),
                'zone_ids': [str(zid) for zid in s.delivery_zones.values_list('id', flat=True)],
            }
            for s in Restaurant.objects.filter(
                approval_status=Restaurant.ApprovalStatus.APPROVED,
                is_active=True,
                latitude__isnull=False,
                longitude__isnull=False,
            ).prefetch_related('delivery_zones').order_by('name')
        ]

        zones_list = list(zones)
        return Response({
            'default_commission_percent': default_comm,
            'count': len(zones_list),
            'zones': [_serialize_zone_pricing(z) for z in zones_list],
            'currencies': currencies,
            'supervisors': supervisors,
            'stores': stores,
        })

    def post(self, request):
        from apps.payments.models import Currency

        name = str(request.data.get('name') or '').strip()
        city = str(request.data.get('city') or '').strip() or 'القاهرة'
        currency_code = str(request.data.get('currency') or 'EGP').strip().upper()
        if not name:
            return Response({'error': 'اسم المنطقة مطلوب'}, status=status.HTTP_400_BAD_REQUEST)

        currency = Currency.objects.filter(code=currency_code).first()
        if not currency:
            return Response({'error': f'العملة غير صالحة: {currency_code}'}, status=status.HTTP_400_BAD_REQUEST)

        coords, poly_err = _validate_polygon_coordinates(request.data.get('polygon_coordinates'))
        if poly_err:
            return Response({'error': poly_err}, status=status.HTTP_400_BAD_REQUEST)

        pricing_vals, pricing_err = _validate_zone_pricing_fields(request.data, existing_zone=None)
        if pricing_err:
            return Response({'error': pricing_err}, status=status.HTTP_400_BAD_REQUEST)

        is_active = _parse_bool(request.data.get('is_active', True))
        supervisor_ids = request.data.get('supervisor_ids')
        auto_assign = _parse_bool(request.data.get('auto_assign_stores', False))

        zone = DeliveryZone(
            name=name,
            city=city,
            currency=currency,
            is_active=is_active,
            polygon_coordinates=coords,
            **pricing_vals,
        )
        zone.save()

        _sync_operational_zone(zone, supervisor_ids=supervisor_ids if isinstance(supervisor_ids, list) else [])

        linked_stores_count = 0
        if auto_assign and len(coords) >= 3:
            _, linked_stores_count, _ = _auto_assign_stores_inside_zone(zone, remove_outside=False)

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.ZONE_CREATED,
            target_type='DeliveryZone',
            target_id=zone.id,
            target_name=f"{zone.city} - {zone.name}",
            details={
                'currency': currency_code,
                'polygon_points': len(coords),
                'linked_stores_count': linked_stores_count,
                'is_active': is_active,
            },
        )
        invalidate_search_cache()
        invalidate_supervisor_stores_cache()

        reloaded = _reload_zone_for_response(zone.id)
        return Response(
            {
                'message': f"تم إنشاء منطقة التوصيل ({zone.name}) ومزامنة منطقة التشغيل بنجاح",
                'zone': _serialize_zone_pricing(reloaded),
                'linked_stores_count': linked_stores_count,
            },
            status=status.HTTP_201_CREATED,
        )

    def patch(self, request):
        from apps.payments.models import Currency

        zone_id = request.data.get('zone_id')
        if not zone_id:
            return Response({'error': 'zone_id مطلوب'}, status=status.HTTP_400_BAD_REQUEST)

        zone = DeliveryZone.objects.select_related('operational_zone').filter(id=zone_id).first()
        if not zone:
            return Response({'error': 'منطقة التوصيل غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        changes = {}
        update_fields = []
        sync_needed = zone.operational_zone_id is None

        if 'name' in request.data:
            new_name = str(request.data.get('name') or '').strip()
            if not new_name:
                return Response({'error': 'اسم المنطقة لا يمكن أن يكون فارغاً'}, status=status.HTTP_400_BAD_REQUEST)
            if new_name != zone.name:
                changes['name'] = {'from': zone.name, 'to': new_name}
                zone.name = new_name
                update_fields.append('name')
                sync_needed = True

        if 'city' in request.data:
            new_city = str(request.data.get('city') or '').strip()
            if not new_city:
                return Response({'error': 'المدينة لا يمكن أن تكون فارغة'}, status=status.HTTP_400_BAD_REQUEST)
            if new_city != zone.city:
                changes['city'] = {'from': zone.city, 'to': new_city}
                zone.city = new_city
                update_fields.append('city')
                sync_needed = True

        if 'currency' in request.data and request.data.get('currency'):
            curr_code = str(request.data.get('currency')).strip().upper()
            curr_obj = Currency.objects.filter(code=curr_code).first()
            if not curr_obj:
                return Response({'error': f'العملة غير صالحة: {curr_code}'}, status=status.HTTP_400_BAD_REQUEST)
            if curr_obj.code != zone.currency_id:
                changes['currency'] = {'from': zone.currency_id, 'to': curr_obj.code}
                zone.currency = curr_obj
                update_fields.append('currency')

        if 'is_active' in request.data:
            new_active = _parse_bool(request.data.get('is_active'))
            if new_active != zone.is_active:
                changes['is_active'] = {'from': str(zone.is_active), 'to': str(new_active)}
                zone.is_active = new_active
                update_fields.append('is_active')
                sync_needed = True

        if 'polygon_coordinates' in request.data:
            coords, poly_err = _validate_polygon_coordinates(request.data.get('polygon_coordinates'))
            if poly_err:
                return Response({'error': poly_err}, status=status.HTTP_400_BAD_REQUEST)
            if coords != zone.coordinates_list:
                changes['polygon_points'] = {'from': len(zone.coordinates_list), 'to': len(coords)}
                zone.polygon_coordinates = coords
                update_fields.append('polygon_coordinates')
                if len(coords) == 0 and hasattr(zone, 'polygon'):
                    zone.polygon = None
                    update_fields.append('polygon')
                sync_needed = True

        pending_values, pricing_err = _validate_zone_pricing_fields(request.data, existing_zone=zone)
        if pricing_err:
            return Response({'error': pricing_err}, status=status.HTTP_400_BAD_REQUEST)

        for field, new_val in pending_values.items():
            old_val = getattr(zone, field)
            if old_val != new_val:
                changes[field] = {'from': str(old_val), 'to': str(new_val)}
                setattr(zone, field, new_val)
                update_fields.append(field)

        supervisor_ids = request.data.get('supervisor_ids')
        has_sup_update = isinstance(supervisor_ids, list)
        if has_sup_update:
            sync_needed = True

        if update_fields:
            # Always call full save() when polygon_coordinates changed so PostGIS polygon updates too
            if 'polygon_coordinates' in update_fields:
                zone.save()
            else:
                zone.save(update_fields=update_fields)

        if sync_needed:
            _sync_operational_zone(zone, supervisor_ids=supervisor_ids if has_sup_update else None)
            if has_sup_update:
                changes['supervisor_ids_count'] = len(supervisor_ids)

        if not update_fields and not has_sup_update and not sync_needed:
            reloaded = _reload_zone_for_response(zone.id)
            return Response({
                'message': 'لا توجد تغييرات للحفظ',
                'zone': _serialize_zone_pricing(reloaded),
            })

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.ZONE_PRICING_UPDATED,
            target_type='DeliveryZone',
            target_id=zone.id,
            target_name=f"{zone.city} - {zone.name}",
            details={'changes': changes},
        )
        invalidate_search_cache()
        invalidate_supervisor_stores_cache()
        reloaded = _reload_zone_for_response(zone.id)
        return Response({
            'message': f"تم تحديث المنطقة ({zone.name}) بنجاح",
            'zone': _serialize_zone_pricing(reloaded),
        })


class SupervisorZoneDetailActionView(APIView):
    """DELETE /api/v1/supervisor/pricing/zones/<uuid:zone_id>/ — Safe delete (blocks if stores/orders exist)."""
    permission_classes = [IsOpsManagerOrAdmin]

    def delete(self, request, zone_id):
        zone = DeliveryZone.objects.select_related('operational_zone').filter(id=zone_id).first()
        if not zone:
            return Response({'error': 'منطقة التوصيل غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        stores_count = zone.restaurants.count()
        orders_count = zone.orders.count()
        if stores_count > 0 or orders_count > 0:
            return Response(
                {
                    'error': f'لا يمكن حذف هذه المنطقة لارتباطها بـ ({stores_count}) متجر و({orders_count}) طلب. يمكنك تعطيلها مؤقتاً للحفاظ على السجلات التاريخية.',
                    'can_disable': True,
                    'stores_count': stores_count,
                    'orders_count': orders_count,
                },
                status=status.HTTP_409_CONFLICT,
            )

        zone_name = f"{zone.city} - {zone.name}"
        ops_zone = zone.operational_zone
        if ops_zone is not None:
            if ops_zone.drivers.count() == 0:
                zone.operational_zone = None
                zone.save(update_fields=['operational_zone'])
                ops_zone.delete()
            else:
                ops_zone.restaurant_zone = None
                ops_zone.is_active = False
                ops_zone.save(update_fields=['restaurant_zone', 'is_active'])

        zone.delete()
        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.ZONE_DELETED,
            target_type='DeliveryZone',
            target_id=zone_id,
            target_name=zone_name,
            details={'stores_count': 0, 'orders_count': 0},
        )
        invalidate_search_cache()
        invalidate_supervisor_stores_cache()
        return Response({'message': f"تم حذف المنطقة ({zone_name}) بنجاح"})


class SupervisorZoneSyncStoresView(APIView):
    """POST /api/v1/supervisor/pricing/zones/<uuid:zone_id>/sync-stores/ — Auto-link stores inside polygon."""
    permission_classes = [IsOpsManagerOrAdmin]

    def post(self, request, zone_id):
        zone = DeliveryZone.objects.filter(id=zone_id).first()
        if not zone:
            return Response({'error': 'منطقة التوصيل غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
        coords = zone.coordinates_list
        if not coords or len(coords) < 3:
            return Response({'error': 'يجب رسم مضلع جغرافي (3 نقاط على الأقل) وحفظه أولاً'}, status=status.HTTP_400_BAD_REQUEST)

        remove_outside = _parse_bool(request.data.get('remove_outside', False))
        matched_ids, added_count, removed_count = _auto_assign_stores_inside_zone(zone, remove_outside=remove_outside)

        log_supervisor_action(
            request,
            SupervisorActionLog.ActionType.ZONE_PRICING_UPDATED,
            target_type='DeliveryZone',
            target_id=zone.id,
            target_name=f"{zone.city} - {zone.name}",
            details={
                'action': 'sync_stores',
                'matched_count': len(matched_ids),
                'added_count': added_count,
                'removed_count': removed_count,
            },
        )
        invalidate_search_cache()
        invalidate_supervisor_stores_cache()
        return Response({
            'message': f"تم ربط {added_count} متجر جديد (إجمالي المتاجر داخل المضلع: {len(matched_ids)})",
            'matched_count': len(matched_ids),
            'added_count': added_count,
            'removed_count': removed_count,
            'stores_count': zone.restaurants.count(),
            'matched_store_ids': matched_ids,
        })

import logging
from datetime import timedelta
from decimal import Decimal
from django.core.cache import cache
from django.db.models import Sum, Q, Count, F
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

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
        )
    )
    order_map = {str(r['restaurant_id']): r for r in order_rows}

    ret_filter = Q(order__restaurant_id__in=store_ids)
    if period_start is not None:
        ret_filter &= Q(created_at__gte=period_start)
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
        )
    )
    return_map = {str(r['order__restaurant_id']): r for r in return_rows}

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

    return {
        'orders': order_map,
        'returns': return_map,
        'invoices': invoice_map,
        'menus': menu_map,
        'hours': hours_map,
        'default_comm_rate': default_comm_rate,
    }


def _serialize_store_row(store: Restaurant, metrics: dict, local_dt, request) -> dict:
    sid = str(store.id)
    ord_m = metrics['orders'].get(sid, {})
    ret_m = metrics['returns'].get(sid, {})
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
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)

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
        cache.set(cache_key, payload, timeout=30)
        return Response(payload)


class SupervisorStoresAnalyticsView(APIView):
    """Comprehensive store rankings, sector breakdown, financial totals, and risk watchlist."""

    permission_classes = [IsSupervisorOrAbove]

    def get(self, request):
        days_label, period_start = _parse_days_param(request.query_params.get('days'))
        ver = _get_stores_cache_version()
        cache_key = f"supervisor_stores:analytics:v{ver}:{days_label}"
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)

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
            'by_sector': by_sector,
            'by_delivery_mode': by_delivery_mode,
            'top_by_gmv': top_by_gmv,
            'top_by_orders': top_by_orders,
            'top_rated': top_rated,
            'watchlist': watchlist[:20],
        }
        cache.set(cache_key, payload, timeout=45)
        return Response(payload)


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

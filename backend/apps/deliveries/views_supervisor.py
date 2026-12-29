import logging
import math
from decimal import Decimal
from django.core.cache import cache
from django.utils import timezone
from django.db import transaction
from django.db.models import Sum, Q, Count, OuterRef, Subquery
from rest_framework import permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response

from core.cache_utils import (
    PreSerializedJSONResponse,
    dumps_json_bytes,
    get_cached_bytes,
    set_cached_bytes,
)
from core.image_utils import build_imgproxy_url
from apps.accounts.models import User, Address, PlatformSetting
from apps.orders.models import Order
from apps.deliveries.models import (
    DriverProfile,
    DeliveryTrip,
    DeliveryOffer,
    DriverCashSettlement,
    DriverPayoutRequest,
    DeliveryZone,
    SupervisorActionLog,
    DeliveryTripAssistant,
)
from apps.deliveries.serializers import build_restaurant_logo
from apps.payments.models import Wallet, Transaction
from apps.deliveries.dispatch import (
    send_manual_offer_to_drivers,
    broadcast_team_updated,
    DEFAULT_ASSISTANT_FEE,
)
from apps.notifications.services import (
    publish_centrifugo_event,
    notify_driver_approved,
    notify_driver_rejected,
    send_fcm_push_notification_async,
)
from apps.restaurants.models import haversine_distance_km
from apps.deliveries.views_ops import log_supervisor_action, IsOpsManagerOrAdmin, IsSupervisorOrAbove

logger = logging.getLogger(__name__)


def _build_receipt_screenshot_url(receipt_field, request=None):
    """Build an absolute, imgproxy-optimized URL for a settlement receipt image."""
    if not receipt_field:
        return None
    try:
        url = receipt_field.url
    except Exception:
        return None
    if not url:
        return None
    if request and not url.startswith(('http://', 'https://')):
        url = request.build_absolute_uri(url)
    return build_imgproxy_url(url, request=request, width=900, height=900, quality=80) or url


def _build_kyc_image_pair(image_field, request=None) -> tuple[str | None, str | None]:
    """Return (thumb_url, full_url) via imgproxy for crisp fast review + full-res lightbox."""
    if not image_field:
        return None, None
    try:
        raw_url = image_field.url
    except Exception:
        return None, None
    if not raw_url:
        return None, None
    if request and not raw_url.startswith(('http://', 'https://')):
        raw_url = request.build_absolute_uri(raw_url)
    thumb = build_imgproxy_url(raw_url, request=request, width=480, height=480, quality=78) or raw_url
    full = build_imgproxy_url(raw_url, request=request, width=1600, height=1600, quality=86) or raw_url
    return thumb, full


def build_driver_kyc_payload(profile: DriverProfile, request=None) -> dict:
    p_thumb, p_full = _build_kyc_image_pair(getattr(profile, 'personal_photo', None), request=request)
    if not p_thumb and getattr(profile.user, 'avatar', None):
        p_thumb, p_full = _build_kyc_image_pair(profile.user.avatar, request=request)
    f_thumb, f_full = _build_kyc_image_pair(getattr(profile, 'id_document_front', None), request=request)
    b_thumb, b_full = _build_kyc_image_pair(getattr(profile, 'id_document_back', None), request=request)
    v_thumb, v_full = _build_kyc_image_pair(getattr(profile, 'vehicle_photo', None), request=request)
    pl_thumb, pl_full = _build_kyc_image_pair(getattr(profile, 'plate_photo', None), request=request)
    s_thumb, s_full = _build_kyc_image_pair(getattr(profile, 'selfie_with_vehicle_photo', None), request=request)
    return {
        'whatsapp_number': getattr(profile, 'whatsapp_number', '') or profile.user.phone_number or '',
        'national_id': getattr(profile, 'national_id', '') or '',
        'id_document_type': getattr(profile, 'id_document_type', 'NATIONAL_ID') or 'NATIONAL_ID',
        'id_document_type_display': profile.get_id_document_type_display(),
        'personal_photo_url': p_thumb,
        'personal_photo_full_url': p_full,
        'id_document_front_url': f_thumb,
        'id_document_front_full_url': f_full,
        'id_document_back_url': b_thumb,
        'id_document_back_full_url': b_full,
        'vehicle_photo_url': v_thumb,
        'vehicle_photo_full_url': v_full,
        'plate_photo_url': pl_thumb,
        'plate_photo_full_url': pl_full,
        'selfie_with_vehicle_photo_url': s_thumb,
        'selfie_with_vehicle_photo_full_url': s_full,
    }


def _invalidate_supervisor_cash_caches():
    cache.delete_many([
        'supervisor_cash_reconciliation:v1',
        'supervisor_stats:v1',
        'supervisor_settlement_routes:v1',
    ])


class IsSupervisorOrAdmin(permissions.BasePermission):
    """Allows access to authenticated SUPERVISOR, OPS_MANAGER, ADMIN, staff, or superusers."""
    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        return bool(
            user and
            user.is_authenticated and
            (
                user.is_superuser or
                user.is_staff or
                getattr(user, 'role', '') in (
                    User.Roles.SUPERVISOR,
                    User.Roles.OPS_MANAGER,
                    User.Roles.ADMIN,
                )
            )
        )


class SupervisorStatsView(APIView):
    permission_classes = [IsSupervisorOrAdmin]

    def get(self, request):
        cache_key = "supervisor_stats:v1"
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(cached_bytes, headers={'X-Cache': 'HIT'})

        settings = PlatformSetting.get_settings()
        cod_ceiling = float(settings.cod_max_ceiling)

        # Drivers user counts (separate approved roster count vs pending onboarding applications)
        total_drivers = DriverProfile.objects.filter(
            user__role=User.Roles.DRIVER,
            approval_status=DriverProfile.ApprovalStatus.APPROVED,
        ).exclude(user__username__startswith='deleted_').count()
        pending_drivers = DriverProfile.objects.filter(
            user__role=User.Roles.DRIVER,
            user__is_active=False,
            approval_status=DriverProfile.ApprovalStatus.PENDING,
            user__scheduled_deletion_at__isnull=True,
        ).exclude(user__username__startswith='deleted_').count()

        # Active DriverProfile + Cash stats (single conditional aggregate)
        profile_stats = DriverProfile.objects.filter(
            user__is_active=True,
            user__role=User.Roles.DRIVER,
        ).exclude(user__username__startswith='deleted_').aggregate(
            active_total=Count('id'),
            online_drivers=Count('id', filter=Q(is_online=True)),
            busy_drivers=Count('id', filter=Q(is_busy=True)),
            total_cash=Sum('cash_in_hand'),
            over_ceiling_count=Count('id', filter=Q(cash_in_hand__gte=cod_ceiling)),
        )
        deletion_requests = DriverProfile.objects.filter(
            user__role=User.Roles.DRIVER,
            deletion_requested_at__isnull=False,
            user__scheduled_deletion_at__isnull=True,
        ).exclude(user__username__startswith='deleted_').count()
        scheduled_deletions = User.objects.filter(
            role=User.Roles.DRIVER,
            scheduled_deletion_at__isnull=False,
        ).exclude(username__startswith='deleted_').count()
        active_total = profile_stats['active_total'] or 0
        online_drivers = profile_stats['online_drivers'] or 0
        busy_drivers = profile_stats['busy_drivers'] or 0
        offline_drivers = max(0, active_total - online_drivers)
        cash_sum = profile_stats['total_cash'] or Decimal('0.00')
        over_ceiling_count = profile_stats['over_ceiling_count'] or 0

        # Orders stats (single conditional aggregate for platform-managed fleet orders)
        from apps.restaurants.models import Restaurant
        unassigned_q = (
            Q(delivery_trip__isnull=True) |
            Q(delivery_trip__driver__isnull=True) |
            Q(delivery_trip__status__in=[
                DeliveryTrip.Status.DISPATCHING,
                DeliveryTrip.Status.MANUAL_DISPATCH_REQUIRED,
                DeliveryTrip.Status.CANCELLED,
            ])
        )
        order_stats = Order.objects.filter(
            restaurant__delivery_mode=Restaurant.DeliveryMode.PLATFORM_MANAGED,
            status__in=[
                Order.Status.CONFIRMED,
                Order.Status.PREPARING,
                Order.Status.READY_FOR_PICKUP,
                Order.Status.ON_THE_WAY,
            ],
        ).aggregate(
            total_live_orders=Count('id'),
            unassigned_orders=Count('id', filter=unassigned_q),
        )
        total_live_orders = order_stats['total_live_orders'] or 0
        unassigned_orders = order_stats['unassigned_orders'] or 0

        # Delivered today
        today_start = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)
        delivered_today = DeliveryTrip.objects.filter(
            status=DeliveryTrip.Status.COMPLETED,
            completed_at__gte=today_start
        ).count()

        pending_store_applications = Restaurant.objects.filter(
            approval_status=Restaurant.ApprovalStatus.PENDING,
        ).exclude(owner__username__startswith='deleted_').count()

        payload = {
            'fleet': {
                'total_drivers': total_drivers,
                'online_drivers': online_drivers,
                'busy_drivers': busy_drivers,
                'offline_drivers': offline_drivers,
                'pending_approval': pending_drivers,
                'deletion_requests': deletion_requests,
                'scheduled_deletions': scheduled_deletions,
            },
            'stores': {
                'pending_approval': pending_store_applications,
            },
            'orders': {
                'live_orders': total_live_orders,
                'unassigned_orders': unassigned_orders,
                'delivered_today': delivered_today,
            },
            'cash': {
                'total_cash_in_market': float(cash_sum),
                'cod_max_ceiling': cod_ceiling,
                'drivers_over_ceiling': over_ceiling_count,
            }
        }
        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, timeout=10)
        return PreSerializedJSONResponse(raw_bytes, headers={'X-Cache': 'MISS'})


class SupervisorDriverRadarView(APIView):
    """Returns all drivers with current GPS, status, vehicle, and cash for the live map radar."""
    permission_classes = [IsSupervisorOrAdmin]

    def get(self, request):
        settings = PlatformSetting.get_settings()
        cod_ceiling = float(settings.cod_max_ceiling)

        # Default fallback coordinates (Riyadh center)
        DEFAULT_LAT = 24.7136
        DEFAULT_LNG = 46.6753

        profiles = list(
            DriverProfile.objects.select_related('user')
            .filter(user__role=User.Roles.DRIVER)
            .exclude(user__username__startswith='deleted_')
        )

        # Optional filters
        online_only = request.query_params.get('online_only') == 'true'
        if online_only:
            profiles = [p for p in profiles if p.is_online]

        # Read real-time coordinates from Redis in a single mget round-trip
        redis_positions = {}
        try:
            import json
            from .services import get_redis_client
            r = get_redis_client()
            if r and profiles:
                keys = [f"driver:{p.user_id}:pos" for p in profiles]
                raw_vals = r.mget(keys)
                for p, raw in zip(profiles, raw_vals):
                    if raw:
                        try:
                            redis_positions[str(p.user_id)] = json.loads(raw)
                        except Exception:
                            pass
        except Exception:
            pass

        # Bulk-prefetch active trips, returns, and assistant assignments before looping
        driver_ids = [p.user_id for p in profiles]
        active_trips_by_driver = {}
        active_returns_by_driver = {}
        active_assistants_by_driver = {}

        if driver_ids:
            for trip in (
                DeliveryTrip.objects.filter(
                    driver_id__in=driver_ids,
                    status__in=[
                        DeliveryTrip.Status.ACCEPTED,
                        DeliveryTrip.Status.ARRIVED_AT_STORE,
                        DeliveryTrip.Status.PICKED_UP,
                        DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
                    ],
                )
                .select_related('order', 'order__restaurant', 'order__customer', 'order__delivery_address')
                .order_by('-accepted_at', '-offered_at')
            ):
                if trip.driver_id not in active_trips_by_driver:
                    active_trips_by_driver[trip.driver_id] = trip

            from apps.orders.models import OrderReturn
            for ret in (
                OrderReturn.objects.filter(
                    driver_id__in=driver_ids,
                    status__in=[OrderReturn.Status.ASSIGNED, OrderReturn.Status.PICKED_UP_FROM_CUSTOMER],
                )
                .select_related('order', 'order__delivery_address', 'customer', 'restaurant')
                .order_by('-created_at')
            ):
                if ret.driver_id not in active_returns_by_driver:
                    active_returns_by_driver[ret.driver_id] = ret

            for asst in (
                DeliveryTripAssistant.objects.filter(
                    driver_id__in=driver_ids,
                    status__in=[
                        DeliveryTripAssistant.Status.ACCEPTED,
                        DeliveryTripAssistant.Status.ARRIVED_AT_STORE,
                        DeliveryTripAssistant.Status.PICKED_UP,
                    ],
                    trip__status__in=[
                        DeliveryTrip.Status.ACCEPTED,
                        DeliveryTrip.Status.ARRIVED_AT_STORE,
                        DeliveryTrip.Status.PICKED_UP,
                        DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
                    ],
                )
                .select_related('trip', 'trip__order', 'trip__order__restaurant', 'trip__driver')
                .order_by('-accepted_at')
            ):
                if asst.driver_id not in active_assistants_by_driver:
                    active_assistants_by_driver[asst.driver_id] = asst

        from .services import get_cached_driver_settlement_route
        from .osrm_service import get_driving_route, get_active_routing_config
        active_routing_provider, _, _ = get_active_routing_config()

        results = []
        for idx, p in enumerate(profiles):
            user = p.user
            r_pos = redis_positions.get(str(user.id))
            if r_pos and r_pos.get('latitude') is not None and r_pos.get('longitude') is not None:
                lat = float(r_pos['latitude'])
                lng = float(r_pos['longitude'])
                heading = float(r_pos.get('heading', 0.0) or 0.0)
                speed = float(r_pos.get('speed', 0.0) or 0.0)
            else:
                lat = float(p.current_latitude) if p.current_latitude else round(DEFAULT_LAT + (idx * 0.007 % 0.05), 6)
                lng = float(p.current_longitude) if p.current_longitude else round(DEFAULT_LNG + (idx * 0.009 % 0.05), 6)
                heading = 0.0
                speed = 0.0
            cash = float(p.cash_in_hand or 0.0)

            # Active trip lookup (O(1) dict lookup + stage-aware cached road polyline)
            active_trip = None
            trip = active_trips_by_driver.get(user.id) if p.is_busy else None
            if trip and trip.order:
                order = trip.order
                restaurant = order.restaurant
                customer = order.customer
                addr_snap = order.delivery_address_snapshot or {}
                deliv_lat = addr_snap.get('latitude') or (float(order.delivery_address.latitude) if order.delivery_address else None)
                deliv_lng = addr_snap.get('longitude') or (float(order.delivery_address.longitude) if order.delivery_address else None)
                deliv_text = (
                    addr_snap.get('street')
                    or (order.delivery_address.street if order.delivery_address and order.delivery_address.street else '')
                    or (order.delivery_address.title if order.delivery_address and order.delivery_address.title else '')
                    or 'عنوان العميل'
                )
                r_lat_val = float(restaurant.latitude or 24.7136) if restaurant else 24.7136
                r_lng_val = float(restaurant.longitude or 46.6753) if restaurant else 46.6753
                c_lat_val = float(deliv_lat or 24.7150)
                c_lng_val = float(deliv_lng or 46.6780)

                # Current stage road polyline + remaining leg (before pickup: store -> customer)
                route_polyline = ''
                remaining_route_polyline = ''
                route_provider_used = active_routing_provider
                is_heading_to_store = trip.status in (DeliveryTrip.Status.ACCEPTED, DeliveryTrip.Status.ARRIVED_AT_STORE)
                trip_cache_key = f"radar_trip_route:{trip.id}:{trip.status}:{active_routing_provider}"
                cached_trip_route = cache.get(trip_cache_key)
                if isinstance(cached_trip_route, dict):
                    route_polyline = cached_trip_route.get('polyline', '')
                    remaining_route_polyline = cached_trip_route.get('remaining_polyline', '')
                    route_provider_used = cached_trip_route.get('provider', active_routing_provider)
                else:
                    try:
                        if is_heading_to_store:
                            leg1 = get_driving_route(lat, lng, r_lat_val, r_lng_val, overview=True)
                            if leg1:
                                route_polyline = leg1.get('polyline', '')
                                route_provider_used = leg1.get('provider', active_routing_provider)
                            rem_cache_key = f"radar_trip_leg2:{trip.id}:{active_routing_provider}"
                            cached_rem = cache.get(rem_cache_key)
                            if isinstance(cached_rem, str) and cached_rem:
                                remaining_route_polyline = cached_rem
                            else:
                                leg2 = get_driving_route(r_lat_val, r_lng_val, c_lat_val, c_lng_val, overview=True)
                                if leg2 and leg2.get('polyline'):
                                    remaining_route_polyline = leg2['polyline']
                                    cache.set(rem_cache_key, remaining_route_polyline, timeout=300)
                        else:
                            leg = get_driving_route(lat, lng, c_lat_val, c_lng_val, overview=True)
                            if leg:
                                route_polyline = leg.get('polyline', '')
                                route_provider_used = leg.get('provider', active_routing_provider)
                        if route_polyline or remaining_route_polyline:
                            cache.set(
                                trip_cache_key,
                                {
                                    'polyline': route_polyline,
                                    'remaining_polyline': remaining_route_polyline,
                                    'provider': route_provider_used,
                                },
                                timeout=60,
                            )
                    except Exception:
                        pass

                active_trip = {
                    'trip_id': str(trip.id),
                    'order_id': str(order.id),
                    'order_number': order.order_number,
                    'status': trip.status,
                    'status_display': trip.get_status_display(),
                    'restaurant_name': restaurant.name if restaurant else '',
                    'restaurant_store_type': getattr(restaurant, 'store_type', '') if restaurant else '',
                    'restaurant_address': restaurant.address_text if restaurant else '',
                    'restaurant_latitude': r_lat_val,
                    'restaurant_longitude': r_lng_val,
                    'customer_name': (customer.get_full_name() or customer.username) if customer else 'عميل',
                    'customer_phone': customer.phone_number if customer else '',
                    'customer_address': deliv_text,
                    'customer_latitude': c_lat_val,
                    'customer_longitude': c_lng_val,
                    'distance_km': float(trip.distance_km),
                    'driver_earnings': float(trip.driver_earnings),
                    'delivery_otp': trip.delivery_otp,
                    'route_polyline': route_polyline,
                    'remaining_route_polyline': remaining_route_polyline,
                    'route_provider': route_provider_used,
                }

            is_over_limit = cash >= cod_ceiling
            limit_percent = round((cash / cod_ceiling) * 100, 1) if cod_ceiling > 0 else 0

            # Active physical return lookup (O(1) dict lookup + 60s Redis cached road polyline)
            active_return = None
            ret = active_returns_by_driver.get(user.id)
            if ret and ret.order:
                from apps.orders.models import OrderReturn
                r_rest = ret.restaurant
                r_cust = ret.customer
                r_snap = ret.order.delivery_address_snapshot or {}
                c_lat = r_snap.get('latitude') or (float(ret.order.delivery_address.latitude) if ret.order.delivery_address else None)
                c_lng = r_snap.get('longitude') or (float(ret.order.delivery_address.longitude) if ret.order.delivery_address else None)
                c_addr = (
                    r_snap.get('address_text')
                    or r_snap.get('street')
                    or (ret.order.delivery_address.street if ret.order.delivery_address and ret.order.delivery_address.street else '')
                    or (ret.order.delivery_address.title if ret.order.delivery_address and ret.order.delivery_address.title else '')
                    or 'عنوان العميل'
                )
                r_lat = float(r_rest.latitude) if r_rest and r_rest.latitude else None
                r_lng = float(r_rest.longitude) if r_rest and r_rest.longitude else None

                ret_polyline = ''
                ret_cache_key = f"return_route:{ret.id}:{active_routing_provider}"
                cached_ret_route = cache.get(ret_cache_key)
                if isinstance(cached_ret_route, dict) and cached_ret_route.get('status') == ret.status:
                    ret_polyline = cached_ret_route.get('polyline', '')
                else:
                    try:
                        if ret.status == OrderReturn.Status.ASSIGNED and c_lat and c_lng:
                            osrm_res = get_driving_route(lat, lng, float(c_lat), float(c_lng), overview=True)
                            ret_polyline = osrm_res.get('polyline', '') if osrm_res else ''
                        elif ret.status == OrderReturn.Status.PICKED_UP_FROM_CUSTOMER and r_lat and r_lng:
                            osrm_res = get_driving_route(lat, lng, r_lat, r_lng, overview=True)
                            ret_polyline = osrm_res.get('polyline', '') if osrm_res else ''
                        cache.set(ret_cache_key, {'status': ret.status, 'polyline': ret_polyline}, timeout=60)
                    except Exception:
                        pass

                active_return = {
                    'id': str(ret.id),
                    'order_id': str(ret.order_id),
                    'order_number': ret.order.order_number,
                    'status': ret.status,
                    'status_display': ret.get_status_display(),
                    'refund_amount': float(ret.refund_amount or 0),
                    'driver_earnings': float(ret.driver_earnings or 0),
                    'customer_name': (r_cust.get_full_name() or r_cust.username) if r_cust else 'العميل',
                    'customer_phone': getattr(r_cust, 'phone_number', '') if r_cust else '',
                    'customer_address': c_addr,
                    'customer_latitude': float(c_lat) if c_lat is not None else None,
                    'customer_longitude': float(c_lng) if c_lng is not None else None,
                    'restaurant_name': r_rest.name if r_rest else 'المتجر',
                    'restaurant_address': r_rest.address_text if r_rest else '',
                    'restaurant_latitude': r_lat,
                    'restaurant_longitude': r_lng,
                    'route_polyline': ret_polyline,
                }

            # Read cached settlement route from Redis (20s TTL); only fetch OSRM polyline when settling custody
            settlement_route = None
            if p.is_settling_custody or (not active_trip and not active_return and cash > 0):
                s_route = get_cached_driver_settlement_route(
                    user,
                    p,
                    cur_lat=lat,
                    cur_lng=lng,
                    include_polyline=bool(p.is_settling_custody),
                    ttl=20,
                    prefer_cached_polyline=True,
                )
                if s_route['stops_count'] > 0:
                    settlement_route = s_route

            active_role = 'LEADER' if active_trip else None
            assistant_trip_info = None
            if not active_trip:
                asst = active_assistants_by_driver.get(user.id)
                if asst and asst.trip:
                    active_role = 'ASSISTANT'
                    t = asst.trip
                    o = t.order
                    assistant_trip_info = {
                        'assistant_id': str(asst.id),
                        'trip_id': str(t.id),
                        'order_number': o.order_number if o else '',
                        'status': asst.status,
                        'status_display': asst.get_status_display(),
                        'leader_name': (t.driver.get_full_name() or t.driver.username) if t.driver else '',
                        'restaurant_name': o.restaurant.name if o and o.restaurant else '',
                    }

            work_mode = (
                'DELIVERING_ORDER'
                if (active_trip or assistant_trip_info)
                else ('RETURNING_ORDER' if active_return else ('SETTLING_CUSTODY' if p.is_settling_custody else ('AVAILABLE' if p.is_online else 'OFFLINE')))
            )

            results.append({
                'id': str(user.id),
                'profile_id': p.id,
                'name': user.get_full_name() or user.username,
                'username': user.username,
                'phone_number': user.phone_number or '',
                'is_active': user.is_active,
                'is_online': p.is_online,
                'is_busy': p.is_busy,
                'is_settling_custody': bool(p.is_settling_custody),
                'is_shift_locked': p.is_shift_locked,
                'shift_locked_until': p.shift_locked_until.isoformat() if p.shift_locked_until else None,
                'shift_lock_reason': p.shift_lock_reason or '',
                'is_suspended': bool(p.is_suspended) or (not p.user.is_active and p.approval_status == DriverProfile.ApprovalStatus.APPROVED),
                'suspension_type': p.suspension_type if p.suspension_type != DriverProfile.SuspensionType.NONE else ('INDEFINITE' if (not p.user.is_active and p.approval_status == DriverProfile.ApprovalStatus.APPROVED) else 'NONE'),
                'suspended_until': p.suspended_until.isoformat() if p.suspended_until else None,
                'suspension_reason': p.suspension_reason or '',
                'suspended_at': p.suspended_at.isoformat() if p.suspended_at else None,
                'pending_suspension': bool(p.pending_suspension),
                'pending_suspension_type': p.pending_suspension_type or 'NONE',
                'pending_suspension_until': p.pending_suspension_until.isoformat() if p.pending_suspension_until else None,
                'pending_suspension_reason': p.pending_suspension_reason or '',
                'work_mode': work_mode,
                'active_role': active_role,
                'assistant_trip': assistant_trip_info,
                'vehicle_type': p.vehicle_type,
                'vehicle_type_display': p.get_vehicle_type_display(),
                'license_plate': p.license_plate,
                'latitude': lat,
                'longitude': lng,
                'heading': heading,
                'speed': speed,
                'cash_in_hand': cash,
                'cod_max_ceiling': cod_ceiling,
                'is_over_limit': is_over_limit,
                'limit_percent': limit_percent,
                'rating': float(p.rating),
                'total_delivered_orders': p.total_delivered_orders,
                'active_trip': active_trip,
                'active_return': active_return,
                'settlement_route': settlement_route,
            })

        return Response({
            'count': len(results),
            'cod_max_ceiling': cod_ceiling,
            'drivers': results
        })


class SupervisorLiveOrdersDispatchView(APIView):
    """Returns live orders requiring dispatching or monitoring."""
    permission_classes = [IsSupervisorOrAdmin]

    def get(self, request):
        status_filter = request.query_params.get('status')
        unassigned_only = request.query_params.get('unassigned') == 'true'
        store_type = request.query_params.get('store_type')

        base_statuses = [
            Order.Status.CONFIRMED,
            Order.Status.PREPARING,
            Order.Status.READY_FOR_PICKUP,
            Order.Status.ON_THE_WAY
        ]
        from apps.restaurants.models import Restaurant
        base_qs = Order.objects.filter(restaurant__delivery_mode=Restaurant.DeliveryMode.PLATFORM_MANAGED)
        if status_filter and status_filter.upper() != 'ALL':
            qs = base_qs.filter(status=status_filter.upper())
        else:
            qs = base_qs.filter(status__in=base_statuses)

        if store_type and store_type.upper() != 'ALL':
            qs = qs.filter(restaurant__store_type=store_type.upper())

        if unassigned_only:
            qs = qs.filter(
                Q(delivery_trip__isnull=True) |
                Q(delivery_trip__driver__isnull=True) |
                Q(delivery_trip__status__in=[
                    DeliveryTrip.Status.DISPATCHING,
                    DeliveryTrip.Status.MANUAL_DISPATCH_REQUIRED,
                    DeliveryTrip.Status.CANCELLED
                ])
            )

        orders = qs.select_related(
            'customer',
            'restaurant',
            'restaurant__owner',
            'delivery_address',
            'delivery_trip',
            'delivery_trip__driver',
            'delivery_trip__driver__driver_profile',
        ).prefetch_related(
            'items',
            'delivery_offers__driver',
            'delivery_trip__assistants__driver',
        ).order_by('-created_at')[:100]

        now = timezone.now()
        results = []

        for order in orders:
            elapsed_minutes = max(0, int((now - order.created_at).total_seconds() / 60))

            # Delivery Trip info
            trip_data = None
            assigned_driver = None
            has_assigned_driver = False

            trip = getattr(order, 'delivery_trip', None)
            if trip:
                trip_data = {
                    'id': str(trip.id),
                    'status': trip.status,
                    'status_display': trip.get_status_display(),
                    'delivery_otp': trip.delivery_otp,
                    'driver_earnings': float(trip.driver_earnings),
                    'distance_km': float(trip.distance_km),
                }
                if trip.driver:
                    has_assigned_driver = True
                    driver_profile = getattr(trip.driver, 'driver_profile', None)
                    assigned_driver = {
                        'id': str(trip.driver.id),
                        'name': trip.driver.get_full_name() or trip.driver.username,
                        'phone_number': trip.driver.phone_number or '',
                        'vehicle_type': driver_profile.vehicle_type if driver_profile else '',
                        'vehicle_type_display': driver_profile.get_vehicle_type_display() if driver_profile else '',
                    }

            # Pending offers (Python-filtered on prefetched delivery_offers)
            pending_offers = [
                o for o in order.delivery_offers.all()
                if o.status == DeliveryOffer.Status.PENDING and o.expires_at and o.expires_at > now
            ]
            offered_drivers = [
                {
                    'id': str(o.driver.id),
                    'name': o.driver.get_full_name() or o.driver.username,
                    'phone_number': o.driver.phone_number or '',
                    'expires_at': o.expires_at.isoformat(),
                    'batch': o.batch_number
                }
                for o in pending_offers
            ]

            needs_driver = not has_assigned_driver or (trip and trip.status in [
                DeliveryTrip.Status.DISPATCHING,
                DeliveryTrip.Status.MANUAL_DISPATCH_REQUIRED
            ])

            # Address snapshot or direct address
            addr_snapshot = order.delivery_address_snapshot or {}
            deliv_lat = addr_snapshot.get('latitude') or (float(order.delivery_address.latitude) if order.delivery_address else None)
            deliv_lng = addr_snapshot.get('longitude') or (float(order.delivery_address.longitude) if order.delivery_address else None)
            deliv_text = (
                addr_snapshot.get('street')
                or (order.delivery_address.street if order.delivery_address and order.delivery_address.street else '')
                or (order.delivery_address.title if order.delivery_address and order.delivery_address.title else '')
                or 'عنوان العميل'
            )

            # Active assistants (Python-filtered on prefetched trip assistants)
            trip_assistants = [
                {
                    'id': str(a.id),
                    'driver_id': str(a.driver_id),
                    'name': a.driver.get_full_name() or a.driver.username,
                    'phone_number': a.driver.phone_number or '',
                    'status': a.status,
                    'status_display': a.get_status_display(),
                }
                for a in (trip.assistants.all() if trip else [])
                if a.status != DeliveryTripAssistant.Status.CANCELLED
            ]

            results.append({
                'id': str(order.id),
                'order_number': order.order_number,
                'status': order.status,
                'status_display': order.get_status_display(),
                'payment_method': order.payment_method,
                'payment_method_display': order.get_payment_method_display(),
                'total_amount': float(order.total_amount),
                'delivery_fee': float(order.delivery_fee),
                'created_at': order.created_at.isoformat(),
                'elapsed_minutes': elapsed_minutes,
                'prep_time_minutes': order.prep_time_minutes,
                'restaurant': {
                    'id': str(order.restaurant.id),
                    'name': order.restaurant.name,
                    'store_type': order.restaurant.store_type,
                    'phone': getattr(getattr(order.restaurant, 'owner', None), 'phone_number', '') or '',
                    'logo': build_restaurant_logo(order.restaurant, request=request),
                    'address': order.restaurant.address_text or '',
                    'latitude': float(order.restaurant.latitude or 24.7136),
                    'longitude': float(order.restaurant.longitude or 46.6753),
                },
                'customer': {
                    'id': str(order.customer.id) if order.customer else '',
                    'name': (order.customer.get_full_name() or order.customer.username) if order.customer else 'عميل',
                    'phone': order.customer.phone_number if order.customer else '',
                },
                'delivery_address': {
                    'text': deliv_text,
                    'latitude': float(deliv_lat or 24.7150),
                    'longitude': float(deliv_lng or 46.6780),
                },
                'items_count': len(order.items.all()),
                'is_large_order': bool(order.is_large_order),
                'required_assistants': int(order.required_assistants or 0),
                'needs_manual_assistant_dispatch': bool(trip.needs_manual_assistant_dispatch) if trip else False,
                'assistants': trip_assistants,
                'has_assigned_driver': has_assigned_driver,
                'needs_driver': needs_driver,
                'assigned_driver': assigned_driver,
                'trip': trip_data,
                'pending_offers_count': len(offered_drivers),
                'offered_drivers': offered_drivers,
            })

        return Response({
            'count': len(results),
            'orders': results
        })


class SupervisorDispatchSettingsView(APIView):
    """Read & update global Delivery Dispatch Mode & Smart Batching rules (Admin & Supervisor)."""
    permission_classes = [IsSupervisorOrAdmin]

    def get(self, request):
        from apps.deliveries.batching import get_effective_dispatch_settings
        data = get_effective_dispatch_settings()
        return Response(data)

    def patch(self, request):
        from apps.deliveries.batching import get_effective_dispatch_settings
        setting = PlatformSetting.get_settings()
        changes = {}

        if 'dispatch_mode' in request.data:
            val = str(request.data.get('dispatch_mode') or '').strip().upper()
            valid_modes = [c[0] for c in PlatformSetting.DispatchMode.choices]
            if val not in valid_modes:
                return Response({'error': f'نظام التوزيع غير صالح. الخيارات: {valid_modes}'}, status=status.HTTP_400_BAD_REQUEST)
            if setting.dispatch_mode != val:
                changes['dispatch_mode'] = {'from': setting.dispatch_mode, 'to': val}
                setting.dispatch_mode = val

        if 'batch_scope' in request.data:
            val = str(request.data.get('batch_scope') or '').strip().upper()
            valid_scopes = [c[0] for c in PlatformSetting.BatchScope.choices]
            if val not in valid_scopes:
                return Response({'error': f'نطاق الدمج غير صالح. الخيارات: {valid_scopes}'}, status=status.HTTP_400_BAD_REQUEST)
            if setting.batch_scope != val:
                changes['batch_scope'] = {'from': setting.batch_scope, 'to': val}
                setting.batch_scope = val

        int_fields = [
            ('max_orders_per_driver', 1, 5),
            ('max_detour_minutes', 1, 45),
            ('max_prep_gap_minutes', 0, 60),
        ]
        for fname, lo, hi in int_fields:
            if fname in request.data:
                try:
                    val = int(request.data.get(fname))
                except (TypeError, ValueError):
                    return Response({'error': f'قيمة غير صالحة لـ {fname}'}, status=status.HTTP_400_BAD_REQUEST)
                val = max(lo, min(hi, val))
                if getattr(setting, fname) != val:
                    changes[fname] = {'from': getattr(setting, fname), 'to': val}
                    setattr(setting, fname, val)

        float_fields = [
            ('max_pickup_distance_km', 0.1, 10.0),
            ('max_detour_km', 0.2, 15.0),
        ]
        for fname, lo, hi in float_fields:
            if fname in request.data:
                try:
                    val = float(request.data.get(fname))
                except (TypeError, ValueError):
                    return Response({'error': f'قيمة غير صالحة لـ {fname}'}, status=status.HTTP_400_BAD_REQUEST)
                if not math.isfinite(val):
                    return Response({'error': f'قيمة غير صالحة لـ {fname}'}, status=status.HTTP_400_BAD_REQUEST)
                val = round(max(lo, min(hi, val)), 2)
                if getattr(setting, fname) != val:
                    changes[fname] = {'from': getattr(setting, fname), 'to': val}
                    setattr(setting, fname, val)

        if 'extra_drop_bonus' in request.data:
            try:
                val = Decimal(str(request.data.get('extra_drop_bonus')))
                if not val.is_finite() or val < Decimal('0.00') or val > Decimal('500.00'):
                    raise ValueError('out of range')
            except Exception:
                return Response({'error': 'قيمة حافز الطلب الإضافي غير صالحة (0 إلى 500 ج.م)'}, status=status.HTTP_400_BAD_REQUEST)
            if setting.extra_drop_bonus != val:
                changes['extra_drop_bonus'] = {'from': str(setting.extra_drop_bonus), 'to': str(val)}
                setting.extra_drop_bonus = val

        for bfield in ('allow_supervisor_multi_assign', 'auto_batch_on_surge'):
            if bfield in request.data:
                raw = request.data.get(bfield)
                val = raw if isinstance(raw, bool) else str(raw).strip().lower() in ('1', 'true', 'yes', 'on')
                if getattr(setting, bfield) != val:
                    changes[bfield] = {'from': getattr(setting, bfield), 'to': val}
                    setattr(setting, bfield, val)

        setting.dispatch_config_version = int(setting.dispatch_config_version or 1) + 1
        setting.save()
        cache.delete('supervisor_stats:v1')

        payload = get_effective_dispatch_settings(setting)
        publish_centrifugo_event('supervisor:operations', 'DISPATCH_SETTINGS_UPDATED', payload)
        if changes:
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DISPATCH_SETTINGS_UPDATED,
                target_type='PlatformSetting',
                target_id='1',
                target_name='نظام توزيع وتجميع الطلبات',
                details=changes,
            )
        return Response({'message': 'تم حفظ إعدادات نظام التوزيع بنجاح', **payload})


class SupervisorManualDispatchView(APIView):
    """Manual Dispatch: Assign single OR multiple batched orders directly or via offer."""
    permission_classes = [IsSupervisorOrAdmin]

    def post(self, request):
        from apps.deliveries.models import DeliveryBatch, resolve_order_driver_earnings
        from apps.deliveries.batching import (
            build_optimized_stop_sequence,
            calculate_detour_metrics,
            check_cod_ceiling,
            get_driver_active_trips,
            get_effective_dispatch_settings,
            sync_driver_busy_flag,
        )

        raw_order_ids = request.data.get('order_ids')
        order_id = request.data.get('order_id')
        if raw_order_ids and isinstance(raw_order_ids, list):
            order_ids = [str(oid) for oid in raw_order_ids if oid]
        elif order_id:
            order_ids = [str(order_id)]
        else:
            order_ids = []
        # Dedupe preserving order
        order_ids = list(dict.fromkeys(order_ids))

        driver_id = request.data.get('driver_id')
        driver_ids = request.data.get('driver_ids') or ([] if not driver_id else [driver_id])
        mode = request.data.get('mode', 'offer')  # 'offer' or 'direct'
        preview = bool(request.data.get('preview', False))
        timeout_seconds = int(request.data.get('timeout_seconds', 60))

        if not order_ids:
            return Response({'error': 'يرجى تحديد طلب واحد على الأقل (order_id / order_ids)'}, status=status.HTTP_400_BAD_REQUEST)

        orders = list(
            Order.objects.select_related('restaurant', 'delivery_address', 'customer')
            .filter(id__in=order_ids)
        )
        if not orders:
            return Response({'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        # Keep caller order
        order_map = {str(o.id): o for o in orders}
        orders = [order_map[oid] for oid in order_ids if oid in order_map]

        eff = get_effective_dispatch_settings()
        is_multi = len(orders) > 1

        if preview:
            seq = build_optimized_stop_sequence(orders)
            detour_km = 0.0
            detour_min = 0.0
            if len(orders) > 1:
                _, detour_km, detour_min = calculate_detour_metrics(orders[:1], orders[1])
            cod_warning = None
            projected_cod = None
            ceiling = eff['cod_max_ceiling']
            if driver_ids:
                drv = User.objects.filter(id=driver_ids[0], role=User.Roles.DRIVER).select_related('driver_profile').first()
                if drv and hasattr(drv, 'driver_profile'):
                    ok_cod, proj, ceil = check_cod_ceiling(drv.driver_profile, orders)
                    projected_cod = str(proj)
                    ceiling = str(ceil)
                    if not ok_cod:
                        cod_warning = f'تنبيه: إجمالي الكاش المتوقع ({proj} ج.م) يتجاوز سقف الكابتن ({ceil} ج.م)'
            extra_bonus = Decimal(str(eff['extra_drop_bonus']))
            total_earnings = resolve_order_driver_earnings(orders[0]) + (extra_bonus * max(0, len(orders) - 1))
            return Response({
                'preview': True,
                'orders_count': len(orders),
                'detour_km': detour_km,
                'detour_minutes': detour_min,
                'estimated_driver_earnings': str(total_earnings),
                'extra_drop_bonus': str(extra_bonus),
                'projected_cod': projected_cod,
                'cod_max_ceiling': ceiling,
                'cod_warning': cod_warning,
                'stops': [
                    {
                        'order_id': str(s['order'].id),
                        'order_number': s['order'].order_number,
                        'restaurant_name': s['order'].restaurant.name if s['order'].restaurant else '',
                        'pickup_sequence': s['pickup_sequence'],
                        'delivery_sequence': s['delivery_sequence'],
                    }
                    for s in seq
                ],
            })

        if not driver_ids:
            return Response({'error': 'يرجى تحديد كابتن واحد على الأقل'}, status=status.HTTP_400_BAD_REQUEST)

        if is_multi and eff['effective_mode'] == PlatformSetting.DispatchMode.SINGLE and not eff['allow_supervisor_multi_assign']:
            return Response(
                {'error': 'الإسناد المتعدد معطّل حالياً في وضع الأوردر الواحد. فعّله من إعدادات التوزيع أولاً.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        drivers = User.objects.filter(id__in=driver_ids, role=User.Roles.DRIVER)
        if not drivers.exists():
            return Response({'error': 'لم يتم العثور على الكباتن المحددين'}, status=status.HTTP_404_NOT_FOUND)

        order = orders[0]

        # Mode 1: Send Offer (single OR multi-order batch offer)
        if mode == 'offer':
            if is_multi:
                from apps.deliveries.dispatch import broadcast_delivery_offers
                restaurant = order.restaurant
                rest_lat = float(restaurant.latitude)
                rest_lng = float(restaurant.longitude)
                cands = []
                for d in drivers:
                    dist = 0.0
                    if hasattr(d, 'driver_profile') and d.driver_profile.current_latitude:
                        dist = round(haversine_distance_km(
                            rest_lat, rest_lng,
                            float(d.driver_profile.current_latitude), float(d.driver_profile.current_longitude)
                        ), 2)
                    cands.append((d, dist))
                next_batch = (order.delivery_offers.count() or 0) + 1
                offers = broadcast_delivery_offers(
                    order=order,
                    candidate_drivers_with_dist=cands,
                    batch_number=next_batch,
                    timeout_seconds=timeout_seconds,
                    is_manual=True,
                    batch_order_ids=[str(o.id) for o in orders],
                )
            else:
                offers = send_manual_offer_to_drivers(order=order, drivers=drivers, timeout_seconds=timeout_seconds)

            driver_names = ", ".join([d.get_full_name() or d.username for d in drivers])
            publish_centrifugo_event(
                channel="supervisor:operations",
                event_type="MANUAL_DISPATCH",
                data={
                    'order_id': str(order.id),
                    'order_number': order.order_number,
                    'order_ids': [str(o.id) for o in orders],
                    'orders_count': len(orders),
                    'mode': 'offer',
                    'offers_sent': len(offers),
                    'timestamp': timezone.now().isoformat()
                }
            )
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.MANUAL_DISPATCH,
                target_type='Order',
                target_id=order.id,
                target_name=f"عرض {'دفعة ' + str(len(orders)) + ' طلبات' if is_multi else 'طلب #' + order.order_number}",
                details={'mode': 'offer', 'order_ids': [str(o.id) for o in orders], 'drivers': driver_names, 'offers_sent': len(offers)}
            )
            return Response({
                'message': (
                    f"تم إرسال عرض دفعة ({len(orders)} طلبات) إلى ({driver_names}) بنجاح"
                    if is_multi
                    else f"تم إرسال عرض التوصيل للطلب #{order.order_number} إلى ({driver_names}) بنجاح"
                ),
                'mode': 'offer',
                'offers_sent': len(offers),
                'order_number': order.order_number,
                'orders_count': len(orders),
                'timeout_seconds': timeout_seconds
            })

        # Mode 2: Direct Assignment (single OR multi-order batch assigned straight to driver)
        driver = drivers.first()
        with transaction.atomic():
            now = timezone.now()
            extra_bonus = Decimal(str(eff['extra_drop_bonus']))
            existing_active = list(get_driver_active_trips(driver))

            batch_obj = None
            detour_km = 0.0
            if len(orders) > 1 or existing_active:
                if existing_active and existing_active[0].batch_id:
                    batch_obj = existing_active[0].batch
                else:
                    if len(orders) > 1:
                        _, detour_km, _ = calculate_detour_metrics(orders[:1], orders[1])
                    batch_obj = DeliveryBatch.objects.create(
                        driver=driver,
                        created_by=request.user,
                        is_manual=True,
                        total_detour_km=detour_km,
                    )
                    for et in existing_active:
                        et.batch = batch_obj
                        et.save(update_fields=['batch'])

            assigned_trips = []
            for idx, o in enumerate(orders):
                is_extra = bool(existing_active or idx > 0)
                earn = extra_bonus if is_extra else resolve_order_driver_earnings(o)
                trip, created = DeliveryTrip.objects.get_or_create(
                    order=o,
                    defaults={
                        'driver': driver,
                        'status': DeliveryTrip.Status.ACCEPTED,
                        'distance_km': float(o.delivery_distance_km or 3.5),
                        'driver_earnings': earn,
                        'accepted_at': now,
                        'batch': batch_obj,
                        'is_addon_offer': is_extra,
                        'extra_drop_bonus': extra_bonus if is_extra else Decimal('0.00'),
                    }
                )
                if not created:
                    trip.driver = driver
                    trip.status = DeliveryTrip.Status.ACCEPTED
                    trip.accepted_at = now
                    trip.batch = batch_obj
                    trip.is_addon_offer = is_extra
                    trip.extra_drop_bonus = extra_bonus if is_extra else Decimal('0.00')
                    trip.driver_earnings = earn
                    trip.save(update_fields=['driver', 'status', 'accepted_at', 'batch', 'is_addon_offer', 'extra_drop_bonus', 'driver_earnings'])
                assigned_trips.append(trip)

                DeliveryOffer.objects.filter(
                    order=o,
                    status=DeliveryOffer.Status.PENDING
                ).update(status=DeliveryOffer.Status.EXPIRED)

            # Optimize pickup & delivery sequences across entire batch
            if batch_obj is not None:
                all_batch_trips = list(
                    DeliveryTrip.objects.filter(batch=batch_obj)
                    .exclude(status__in=[DeliveryTrip.Status.COMPLETED, DeliveryTrip.Status.CANCELLED])
                    .select_related('order', 'order__restaurant', 'order__delivery_address')
                )
                seq = build_optimized_stop_sequence([t.order for t in all_batch_trips])
                seq_map = {str(item['order'].id): item for item in seq}
                for bt in all_batch_trips:
                    info = seq_map.get(str(bt.order_id))
                    if info:
                        bt.pickup_sequence = info['pickup_sequence']
                        bt.delivery_sequence = info['delivery_sequence']
                        bt.save(update_fields=['pickup_sequence', 'delivery_sequence'])

            sync_driver_busy_flag(driver)

            driver_name = driver.get_full_name() or driver.username
            for trip in assigned_trips:
                trip.refresh_from_db(fields=['delivery_sequence', 'pickup_sequence'])
                publish_centrifugo_event(
                    channel=f"orders:order_{trip.order_id}",
                    event_type="DRIVER_ASSIGNED",
                    data={
                        'driver_name': driver_name,
                        'driver_phone': driver.phone_number or '',
                        'trip_id': str(trip.id),
                        'is_manual_assignment': True,
                        'stops_ahead': max(0, int(trip.delivery_sequence or 1) - 1),
                    }
                )
                trip_data = {
                    'id': str(trip.id),
                    'order_id': str(trip.order_id),
                    'order_number': trip.order.order_number,
                    'restaurant_name': trip.order.restaurant.name if trip.order.restaurant else '',
                    'restaurant_address': trip.order.restaurant.address_text if trip.order.restaurant else '',
                    'status': 'ACCEPTED',
                    'driver_earnings': str(trip.driver_earnings),
                    'batch_id': str(batch_obj.id) if batch_obj else None,
                    'delivery_sequence': trip.delivery_sequence,
                }
                publish_centrifugo_event(f"orders:driver_{driver.id}", "NEW_ASSIGNED_TRIP", {'trip': trip_data, **trip_data})
                publish_centrifugo_event(f"driver_{driver.id}", "assigned_trip", trip_data)

            from apps.notifications.services import send_fcm_push_notification_async
            if len(assigned_trips) > 1:
                total_earn = sum((Decimal(str(t.driver_earnings)) for t in assigned_trips), Decimal('0.00'))
                send_fcm_push_notification_async(
                    user_id=driver.id,
                    title=f"تم إسناد دفعة ({len(assigned_trips)} طلبات) لك 🛵",
                    body=f"إجمالي أرباحك {total_earn} ج.م — افتح التطبيق لرؤية ترتيب المحطات",
                    data={'event': 'NEW_ASSIGNED_TRIP', 'batch_id': str(batch_obj.id) if batch_obj else '', 'trip_id': str(assigned_trips[0].id)},
                    channel_id='offers_urgent_v2',
                    priority='high',
                )
            else:
                t0 = assigned_trips[0]
                send_fcm_push_notification_async(
                    user_id=driver.id,
                    title=f"تم إسناد طلب #{t0.order.order_number} لك 🛵",
                    body=f"{t0.order.restaurant.name if t0.order.restaurant else 'المتجر'} • أرباحك {t0.driver_earnings} ج.م",
                    data={'event': 'NEW_ASSIGNED_TRIP', 'trip_id': str(t0.id), 'order_id': str(t0.order_id), 'order_number': t0.order.order_number},
                    channel_id='offers_urgent_v2',
                    priority='high',
                )

            publish_centrifugo_event(
                channel="supervisor:operations",
                event_type="MANUAL_DISPATCH",
                data={
                    'order_id': str(order.id),
                    'order_number': order.order_number,
                    'order_ids': [str(o.id) for o in orders],
                    'orders_count': len(orders),
                    'batch_id': str(batch_obj.id) if batch_obj else None,
                    'driver_id': str(driver.id),
                    'driver_name': driver_name,
                    'trip_id': str(assigned_trips[0].id),
                    'mode': 'direct',
                    'timestamp': now.isoformat()
                }
            )
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.MANUAL_DISPATCH,
                target_type='Order',
                target_id=order.id,
                target_name=f"إسناد مباشر {'لدفعة ' + str(len(orders)) + ' طلبات' if is_multi else 'للطلب #' + order.order_number}",
                details={'mode': 'direct', 'order_ids': [str(o.id) for o in orders], 'batch_id': str(batch_obj.id) if batch_obj else None, 'driver_id': str(driver.id), 'driver_name': driver_name}
            )
            cache.delete('supervisor_stats:v1')
            return Response({
                'message': (
                    f"تم تعيين ({len(assigned_trips)} طلبات) مباشرة للكابتن ({driver_name}) كدفعة مرتّبة"
                    if len(assigned_trips) > 1
                    else f"تم تعيين الطلب #{assigned_trips[0].order.order_number} مباشرة للكابتن ({driver_name}) بنجاح"
                ),
                'mode': 'direct',
                'order_number': assigned_trips[0].order.order_number,
                'orders_count': len(assigned_trips),
                'batch_id': str(batch_obj.id) if batch_obj else None,
                'driver_name': driver_name,
                'trip_id': str(assigned_trips[0].id),
                'status': assigned_trips[0].status,
            })


class SupervisorCashReconciliationView(APIView):
    """View fleet cash debt, drivers over ceiling, and recent settlements."""
    permission_classes = [IsSupervisorOrAdmin]

    def get(self, request):
        cache_key = "supervisor_cash_reconciliation:v1"
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(cached_bytes, headers={'X-Cache': 'HIT'})

        settings = PlatformSetting.get_settings()
        cod_ceiling = float(settings.cod_max_ceiling)

        latest_approved_qs = DriverCashSettlement.objects.filter(
            driver_id=OuterRef('user_id'),
            status=DriverCashSettlement.Status.APPROVED,
        ).order_by('-created_at')

        profiles = list(
            DriverProfile.objects.select_related('user')
            .filter(user__role=User.Roles.DRIVER)
            .annotate(
                last_settlement_amount=Subquery(latest_approved_qs.values('amount')[:1]),
                last_settlement_date=Subquery(latest_approved_qs.values('created_at')[:1]),
            )
            .order_by('-cash_in_hand')
        )

        driver_users = [p.user for p in profiles]
        wallets_map = {
            w.user_id: float(w.balance or 0.0)
            for w in Wallet.objects.filter(user__in=driver_users)
        }
        pending_deposits_by_driver = dict(
            DriverCashSettlement.objects.filter(
                driver__in=driver_users,
                status=DriverCashSettlement.Status.PENDING_APPROVAL
            ).values('driver_id').annotate(cnt=Count('id')).values_list('driver_id', 'cnt')
        )
        pending_payouts_by_driver = dict(
            DriverPayoutRequest.objects.filter(
                driver__in=driver_users,
                status=DriverPayoutRequest.Status.PENDING
            ).values('driver_id').annotate(cnt=Count('id')).values_list('driver_id', 'cnt')
        )

        drivers_list = []
        total_market_cash = 0.0
        total_wallet_balances = 0.0
        over_limit_count = 0

        for p in profiles:
            cash = float(p.cash_in_hand or 0.0)
            wallet_bal = wallets_map.get(p.user_id, 0.0)
            total_market_cash += cash
            total_wallet_balances += wallet_bal
            is_over = cash >= cod_ceiling
            if is_over:
                over_limit_count += 1

            pct = round((cash / cod_ceiling) * 100, 1) if cod_ceiling > 0 else 0

            drivers_list.append({
                'id': str(p.user.id),
                'profile_id': p.id,
                'name': p.user.get_full_name() or p.user.username,
                'username': p.user.username,
                'phone_number': p.user.phone_number or '',
                'is_active': p.user.is_active,
                'approval_status': p.approval_status,
                'rejection_reason': p.rejection_reason or '',
                'approved_at': p.approved_at.isoformat() if p.approved_at else None,
                'is_online': p.is_online,
                'is_busy': p.is_busy,
                'vehicle_type': p.get_vehicle_type_display(),
                'cash_in_hand': cash,
                'wallet_balance': round(wallet_bal, 2),
                'pending_deposits_count': pending_deposits_by_driver.get(p.user_id, 0),
                'pending_payouts_count': pending_payouts_by_driver.get(p.user_id, 0),
                'cod_max_ceiling': cod_ceiling,
                'is_over_limit': is_over,
                'limit_percent': pct,
                'total_delivered_orders': p.total_delivered_orders,
                'last_settlement': {
                    'amount': float(p.last_settlement_amount),
                    'date': p.last_settlement_date.strftime('%Y-%m-%d %H:%M')
                } if p.last_settlement_date is not None else None
            })

        # Recent settlements
        settlements_qs = DriverCashSettlement.objects.select_related('driver', 'supervisor', 'approved_by')[:50]
        recent_settlements = [
            {
                'id': str(s.id),
                'driver_id': str(s.driver_id),
                'driver_name': s.driver.get_full_name() or s.driver.username,
                'driver_phone': s.driver.phone_number or '',
                'supervisor_name': (s.supervisor.get_full_name() or s.supervisor.username) if s.supervisor else 'توريد من الكابتن',
                'approved_by_name': (s.approved_by.get_full_name() or s.approved_by.username) if s.approved_by else None,
                'approved_at': s.approved_at.strftime('%Y-%m-%d %H:%M') if s.approved_at else None,
                'amount': float(s.amount),
                'balance_before': float(s.balance_before),
                'balance_after': float(s.balance_after),
                'status': s.status,
                'status_display': s.get_status_display(),
                'reference_number': s.reference_number or '',
                'receipt_screenshot_url': _build_receipt_screenshot_url(s.receipt_screenshot, request),
                'rejection_reason': s.rejection_reason or '',
                'notes': s.notes or '',
                'created_at': s.created_at.strftime('%Y-%m-%d %H:%M'),
            }
            for s in settlements_qs
        ]

        # Payout requests
        payout_qs = DriverPayoutRequest.objects.select_related('driver', 'reviewed_by')[:50]
        payout_requests = [
            {
                'id': str(pr.id),
                'driver_id': str(pr.driver_id),
                'driver_name': pr.driver.get_full_name() or pr.driver.username,
                'driver_phone': pr.driver.phone_number or '',
                'amount': float(pr.amount),
                'balance_before': float(pr.balance_before),
                'balance_after': float(pr.balance_after),
                'status': pr.status,
                'status_display': pr.get_status_display(),
                'reference_number': pr.reference_number or '',
                'notes': pr.notes or '',
                'rejection_reason': pr.rejection_reason or '',
                'reviewed_by_name': (pr.reviewed_by.get_full_name() or pr.reviewed_by.username) if pr.reviewed_by else None,
                'reviewed_at': pr.reviewed_at.strftime('%Y-%m-%d %H:%M') if pr.reviewed_at else None,
                'created_at': pr.created_at.strftime('%Y-%m-%d %H:%M'),
            }
            for pr in payout_qs
        ]

        pending_count = DriverCashSettlement.objects.filter(status=DriverCashSettlement.Status.PENDING_APPROVAL).count()
        pending_payouts_agg = DriverPayoutRequest.objects.filter(status=DriverPayoutRequest.Status.PENDING).aggregate(
            cnt=Count('id'),
            total=Sum('amount')
        )

        payload = {
            'cod_max_ceiling': cod_ceiling,
            'supervisor_max_settlement_limit': float(getattr(settings, 'supervisor_max_settlement_limit', 500.00)),
            'pending_approvals_count': pending_count,
            'pending_payouts_count': pending_payouts_agg['cnt'] or 0,
            'pending_payouts_amount': float(pending_payouts_agg['total'] or 0.0),
            'total_market_cash': round(total_market_cash, 2),
            'total_wallet_balances': round(total_wallet_balances, 2),
            'over_limit_count': over_limit_count,
            'total_drivers_count': len(drivers_list),
            'drivers': drivers_list,
            'recent_settlements': recent_settlements,
            'payout_requests': payout_requests,
        }
        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, timeout=10)
        return PreSerializedJSONResponse(raw_bytes, headers={'X-Cache': 'MISS'})


class SupervisorPayoutActionView(APIView):
    """
    POST /api/v1/supervisor/cash/payouts/<uuid:payout_id>/action/
    Approve or reject a driver payout request. On reject, refunds wallet balance.
    """
    permission_classes = [IsSupervisorOrAdmin]

    def post(self, request, payout_id):
        action = str(request.data.get('action', '')).lower().strip()
        reason = str(request.data.get('reason', '') or request.data.get('notes', '')).strip()

        if action not in ['approve', 'reject']:
            return Response({'error': 'الإجراء المطلوب يجب أن يكون approve أو reject'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            payout = (
                DriverPayoutRequest.objects.select_for_update()
                .filter(id=payout_id)
                .select_related('driver')
                .first()
            )
            if not payout:
                return Response({'error': 'طلب السحب غير موجود'}, status=status.HTTP_404_NOT_FOUND)

            if payout.status != DriverPayoutRequest.Status.PENDING:
                return Response(
                    {'error': f'تمت معالجة طلب السحب مسبقاً ({payout.get_status_display()})'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            payout.reviewed_by = request.user
            payout.reviewed_at = timezone.now()

            if action == 'approve':
                payout.status = DriverPayoutRequest.Status.APPROVED
                if reason:
                    payout.notes = f"{payout.notes} | {reason}".strip(' |')
                payout.save()

                publish_centrifugo_event(
                    f"orders:driver_{payout.driver_id}",
                    "PAYOUT_APPROVED",
                    {
                        'amount': float(payout.amount),
                        'reference_number': payout.reference_number,
                        'message': f"تمت الموافقة وتحويل مبلغ {payout.amount} ج.م بنجاح"
                    }
                )
                _invalidate_supervisor_cash_caches()
                return Response({
                    'message': f'تم اعتماد طلب السحب بمبلغ {payout.amount} ج.م بنجاح',
                    'payout_id': str(payout.id),
                    'status': payout.status,
                })

            # reject -> refund wallet balance
            payout.status = DriverPayoutRequest.Status.REJECTED
            payout.rejection_reason = reason or 'تم الرفض من المشرف'
            payout.save()

            wallet, _ = Wallet.objects.select_for_update().get_or_create(
                user=payout.driver,
                defaults={'currency': 'EGP', 'balance': Decimal('0.00')}
            )
            wallet.balance = Decimal(str(wallet.balance)) + Decimal(str(payout.amount))
            wallet.save(update_fields=['balance', 'updated_at'])

            Transaction.objects.create(
                wallet=wallet,
                amount=payout.amount,
                transaction_type=Transaction.Types.REFUND,
                reference_id=f"REFUND-{payout.reference_number or payout.id}",
                description=f"استرداد مبلغ طلب سحب مرفوض ({payout.rejection_reason})"
            )

            publish_centrifugo_event(
                f"orders:driver_{payout.driver_id}",
                "PAYOUT_REJECTED",
                {
                    'amount': float(payout.amount),
                    'new_balance': float(wallet.balance),
                    'reason': payout.rejection_reason,
                    'message': f"تم رفض طلب السحب ({payout.rejection_reason}) ورد {payout.amount} ج.م لمحفظتك"
                }
            )
            _invalidate_supervisor_cash_caches()

            return Response({
                'message': f'تم رفض طلب السحب ورد مبلغ {payout.amount} ج.م إلى محفظة الكابتن',
                'payout_id': str(payout.id),
                'status': payout.status,
                'wallet_balance': float(wallet.balance),
            })


class SupervisorRecordSettlementView(APIView):
    """Record a cash collection/settlement from a driver (with graduated limit check)."""
    permission_classes = [IsSupervisorOrAdmin]

    def post(self, request):
        driver_id = request.data.get('driver_id')
        raw_amount = request.data.get('amount')
        notes = request.data.get('notes', '').strip()

        if not driver_id:
            return Response({'error': 'يرجى تحديد الكابتن (driver_id)'}, status=status.HTTP_400_BAD_REQUEST)

        # Support querying by user_id (UUID) or driver profile id (int)
        profile = None
        if str(driver_id).isdigit():
            profile = DriverProfile.objects.select_related('user').filter(id=int(driver_id)).first()
        if not profile:
            profile = DriverProfile.objects.select_related('user').filter(user_id=driver_id).first()

        if not profile:
            return Response({'error': 'الكابتن غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        settings = PlatformSetting.get_settings()
        supervisor_limit = Decimal(str(getattr(settings, 'supervisor_max_settlement_limit', 500.00)))
        is_manager = bool(
            request.user.is_superuser or
            getattr(request.user, 'role', '') in [User.Roles.ADMIN, User.Roles.OPS_MANAGER]
        )

        with transaction.atomic():
            User.objects.select_for_update().get(id=request.user.id)
            profile = DriverProfile.objects.select_for_update().get(id=profile.id)
            balance_before = profile.cash_in_hand

            if raw_amount is None or str(raw_amount).strip().lower() in ['', 'all']:
                settle_amount = balance_before
            else:
                try:
                    settle_amount = Decimal(str(raw_amount))
                except Exception:
                    return Response({'error': 'قيمة المبلغ غير صحيحة'}, status=status.HTTP_400_BAD_REQUEST)

            if not settle_amount.is_finite():
                return Response({'error': 'قيمة المبلغ غير صحيحة'}, status=status.HTTP_400_BAD_REQUEST)

            if settle_amount <= Decimal('0.00'):
                return Response({'error': 'المبلغ يجب أن يكون أكبر من صفر'}, status=status.HTTP_400_BAD_REQUEST)

            driver_name = profile.user.get_full_name() or profile.user.username

            # F10: Enforce cumulative daily settlement cap per supervisor
            today = timezone.now().date()
            daily_settled = DriverCashSettlement.objects.filter(
                supervisor=request.user,
                status=DriverCashSettlement.Status.APPROVED,
                created_at__date=today
            ).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

            # If cumulative daily settlements + current amount exceed supervisor limit and user is NOT manager, require approval
            if (Decimal(str(daily_settled)) + settle_amount > supervisor_limit) and not is_manager:
                settlement = DriverCashSettlement.objects.create(
                    driver=profile.user,
                    supervisor=request.user if request.user.is_authenticated else None,
                    amount=settle_amount,
                    balance_before=balance_before,
                    balance_after=max(Decimal('0.00'), balance_before - settle_amount),
                    status=DriverCashSettlement.Status.PENDING_APPROVAL,
                    notes=notes or f"توريد كاش بقيمة {settle_amount} ج.م بانتظار موافقة مدير العمليات (تجاوز السقف اليومي التراكمي {supervisor_limit} ج.م)"
                )

                log_supervisor_action(
                    request,
                    SupervisorActionLog.ActionType.CASH_APPROVAL_REQUESTED,
                    target_type='DriverCashSettlement',
                    target_id=settlement.id,
                    target_name=f"طلب توريد كاش {settle_amount} ج.م للكابتن {driver_name}",
                    details={
                        'amount': float(settle_amount),
                        'daily_settled_before': float(daily_settled),
                        'supervisor_limit': float(supervisor_limit),
                        'driver_id': str(profile.user.id),
                        'driver_name': driver_name,
                    }
                )

                publish_centrifugo_event(
                    "supervisor:alerts",
                    "PENDING_CASH_APPROVAL",
                    {
                        'settlement_id': str(settlement.id),
                        'amount': float(settle_amount),
                        'driver_name': driver_name,
                        'supervisor_name': request.user.username,
                        'message': f"طلب توريد كاش بمبلغ {settle_amount} ج.م يتجاوز الحد اليومي التراكمي ويتطلب اعتماد مدير العمليات"
                    }
                )

                _invalidate_supervisor_cash_caches()

                return Response({
                    'pending_approval': True,
                    'message': f"المبلغ التراكمي اليومي ({Decimal(str(daily_settled)) + settle_amount} ج.م) يتجاوز سقف المشرف ({supervisor_limit} ج.م). تم رفع السند لمدير العمليات للاعتماد",
                    'settlement_id': str(settlement.id),
                    'amount': float(settle_amount),
                    'balance_before': float(balance_before),
                    'balance_after': float(balance_before),
                    'driver_id': str(profile.user.id),
                    'driver_name': driver_name,
                    'status': 'PENDING_APPROVAL',
                    'created_at': settlement.created_at.strftime('%Y-%m-%d %H:%M')
                })

            # Normal or Manager-Approved flow (auto-settles FIFO ShiftSettlements & credits surplus to Wallet)
            from apps.deliveries.services import apply_general_cash_settlement
            balance_before, balance_after, _surplus = apply_general_cash_settlement(
                driver_user=profile.user,
                profile=profile,
                amount=settle_amount,
            )

            settlement = DriverCashSettlement.objects.create(
                driver=profile.user,
                supervisor=request.user if request.user.is_authenticated else None,
                amount=settle_amount,
                balance_before=balance_before,
                balance_after=balance_after,
                status=DriverCashSettlement.Status.APPROVED,
                approved_by=request.user if is_manager else None,
                approved_at=timezone.now() if is_manager else None,
                notes=notes or f"توريد كاش نقدي للمشرف {request.user.username}"
            )

            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.CASH_SETTLED,
                target_type='DriverCashSettlement',
                target_id=settlement.id,
                target_name=f"توريد كاش {settle_amount} ج.م للكابتن {driver_name}",
                details={'amount': float(settle_amount), 'driver_id': str(profile.user.id)}
            )

            # Centrifugo notify driver
            publish_centrifugo_event(
                f"orders:driver_{profile.user.id}",
                "CASH_SETTLED",
                {
                    'amount': float(settle_amount),
                    'new_balance': float(balance_after),
                    'message': f"تم توريد مبلغ {settle_amount} ج.م بنجاح. رصيد مديونيتك الحالي {balance_after} ج.م"
                }
            )

            # Centrifugo notify supervisor operations
            publish_centrifugo_event(
                channel="supervisor:operations",
                event_type="CASH_SETTLED",
                data={
                    'settlement_id': str(settlement.id),
                    'driver_id': str(profile.user.id),
                    'driver_name': driver_name,
                    'amount': float(settle_amount),
                    'balance_after': float(balance_after),
                    'timestamp': timezone.now().isoformat()
                }
            )

            _invalidate_supervisor_cash_caches()

            return Response({
                'pending_approval': False,
                'message': f"تم تسجيل توريد مبلغ {settle_amount} ج.م من الكابتن ({driver_name}) بنجاح",
                'settlement_id': str(settlement.id),
                'amount': float(settle_amount),
                'balance_before': float(balance_before),
                'balance_after': float(balance_after),
                'driver_id': str(profile.user.id),
                'driver_name': driver_name,
                'status': 'APPROVED',
                'created_at': settlement.created_at.strftime('%Y-%m-%d %H:%M')
            })


class SupervisorDriversRosterView(APIView):
    """List drivers with search and status filters (all, online, busy, offline, pending)."""
    permission_classes = [IsSupervisorOrAdmin]

    def get(self, request):
        status_filter = request.query_params.get('status', 'all').lower()
        search_query = request.query_params.get('search', '').strip()

        qs = (
            DriverProfile.objects.select_related('user', 'zone')
            .filter(user__role=User.Roles.DRIVER)
            .exclude(user__username__startswith='deleted_')
        )

        if search_query:
            qs = qs.filter(
                Q(user__username__icontains=search_query) |
                Q(user__first_name__icontains=search_query) |
                Q(user__last_name__icontains=search_query) |
                Q(user__phone_number__icontains=search_query) |
                Q(whatsapp_number__icontains=search_query) |
                Q(national_id__icontains=search_query) |
                Q(license_plate__icontains=search_query)
            )

        if status_filter == 'online':
            qs = qs.filter(is_online=True, user__is_active=True, approval_status=DriverProfile.ApprovalStatus.APPROVED)
        elif status_filter == 'busy':
            qs = qs.filter(is_busy=True, user__is_active=True, approval_status=DriverProfile.ApprovalStatus.APPROVED)
        elif status_filter == 'settling':
            qs = qs.filter(is_settling_custody=True, user__is_active=True, approval_status=DriverProfile.ApprovalStatus.APPROVED)
        elif status_filter == 'offline':
            qs = qs.filter(is_online=False, user__is_active=True, approval_status=DriverProfile.ApprovalStatus.APPROVED)
        elif status_filter == 'pending':
            qs = qs.filter(
                user__is_active=False,
                approval_status=DriverProfile.ApprovalStatus.PENDING,
                user__scheduled_deletion_at__isnull=True,
            )
        elif status_filter == 'rejected':
            qs = qs.filter(
                user__is_active=False,
                approval_status=DriverProfile.ApprovalStatus.REJECTED,
                user__scheduled_deletion_at__isnull=True,
            )
        elif status_filter == 'deletion_requested':
            qs = qs.filter(
                approval_status=DriverProfile.ApprovalStatus.APPROVED,
                deletion_requested_at__isnull=False,
                user__scheduled_deletion_at__isnull=True,
            )
        elif status_filter == 'scheduled_deletion':
            qs = qs.filter(
                approval_status=DriverProfile.ApprovalStatus.APPROVED,
                user__scheduled_deletion_at__isnull=False,
            )
        elif status_filter == 'suspended':
            qs = qs.filter(
                approval_status=DriverProfile.ApprovalStatus.APPROVED,
                user__scheduled_deletion_at__isnull=True,
            ).filter(
                Q(user__is_active=False)
                | ~Q(suspension_type=DriverProfile.SuspensionType.NONE)
                | Q(pending_suspension=True)
            )
        else:
            # 'all' or 'returning': Driver Roster shows approved drivers only; onboarding lives in Applications section
            qs = qs.filter(approval_status=DriverProfile.ApprovalStatus.APPROVED)

        if status_filter in ('pending', 'rejected'):
            qs = qs.order_by('-created_at')
        else:
            qs = qs.order_by('-user__is_active', '-is_online', '-created_at')

        settings = PlatformSetting.get_settings()
        cod_ceiling = float(settings.cod_max_ceiling)

        from apps.orders.models import OrderReturn
        active_returns_by_driver = {}
        for r in OrderReturn.objects.filter(
            driver__isnull=False,
            status__in=[OrderReturn.Status.ASSIGNED, OrderReturn.Status.PICKED_UP_FROM_CUSTOMER],
        ).select_related('order'):
            if r.driver_id not in active_returns_by_driver:
                active_returns_by_driver[r.driver_id] = r

        active_trips_driver_ids = set(
            DeliveryTrip.objects.filter(
                driver__isnull=False,
                status__in=[
                    DeliveryTrip.Status.ACCEPTED,
                    DeliveryTrip.Status.ARRIVED_AT_STORE,
                    DeliveryTrip.Status.PICKED_UP,
                    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
                ],
            ).values_list('driver_id', flat=True)
        )

        driver_profiles = list(qs)
        user_ids = [p.user_id for p in driver_profiles]
        default_address_by_user = {}
        if user_ids:
            for addr in (
                Address.objects.filter(user_id__in=user_ids)
                .order_by('-is_default', '-created_at')
            ):
                if addr.user_id not in default_address_by_user:
                    title = (addr.title or '').strip()
                    street = (addr.street or '').strip()
                    if title and street:
                        formatted = f"{title} - {street}"
                    else:
                        formatted = street or title
                    if formatted:
                        default_address_by_user[addr.user_id] = formatted

        from apps.deliveries.suspension_service import auto_lift_expired_suspension

        results = []
        for p in driver_profiles:
            if (
                p.suspension_type == DriverProfile.SuspensionType.TEMPORARY
                and p.suspended_until
                and p.suspended_until <= timezone.now()
            ):
                if auto_lift_expired_suspension(p):
                    p.refresh_from_db()
                    p.user.refresh_from_db()
            cash = float(p.cash_in_hand or 0.0)
            ret = active_returns_by_driver.get(p.user_id)
            has_trip = p.user_id in active_trips_driver_ids

            if ret:
                work_mode = 'RETURNING_ORDER'
            elif p.is_settling_custody:
                work_mode = 'SETTLING_CUSTODY'
            elif has_trip or p.is_busy:
                work_mode = 'DELIVERING_ORDER'
            elif p.is_online:
                work_mode = 'AVAILABLE'
            else:
                work_mode = 'OFFLINE'

            if status_filter == 'returning' and work_mode != 'RETURNING_ORDER':
                continue

            sched_at = getattr(p.user, 'scheduled_deletion_at', None)
            days_until_deletion = None
            if sched_at is not None:
                rem_sec = max(0.0, (sched_at - timezone.now()).total_seconds())
                days_until_deletion = max(0, int((rem_sec + 86399) // 86400))

            results.append({
                'id': str(p.user.id),
                'profile_id': p.id,
                'name': p.user.get_full_name() or p.user.username,
                'first_name': p.user.first_name or '',
                'last_name': p.user.last_name or '',
                'username': p.user.username,
                'email': p.user.email or '',
                'phone_number': p.user.phone_number or '',
                'zone_name': p.zone.name if p.zone else '',
                'zone_city': p.zone.city if p.zone else '',
                'address': default_address_by_user.get(p.user_id, ''),
                'is_active': p.user.is_active,
                'approval_status': p.approval_status,
                'rejection_reason': p.rejection_reason or '',
                'approved_at': p.approved_at.isoformat() if p.approved_at else None,
                'is_online': p.is_online,
                'is_busy': p.is_busy,
                'is_settling_custody': bool(p.is_settling_custody),
                'is_shift_locked': p.is_shift_locked,
                'shift_locked_until': p.shift_locked_until.isoformat() if p.shift_locked_until else None,
                'shift_lock_reason': p.shift_lock_reason or '',
                'is_suspended': bool(p.is_suspended) or (not p.user.is_active and p.approval_status == DriverProfile.ApprovalStatus.APPROVED),
                'suspension_type': p.suspension_type if p.suspension_type != DriverProfile.SuspensionType.NONE else ('INDEFINITE' if (not p.user.is_active and p.approval_status == DriverProfile.ApprovalStatus.APPROVED) else 'NONE'),
                'suspended_until': p.suspended_until.isoformat() if p.suspended_until else None,
                'suspension_reason': p.suspension_reason or '',
                'suspended_at': p.suspended_at.isoformat() if p.suspended_at else None,
                'pending_suspension': bool(p.pending_suspension),
                'pending_suspension_type': p.pending_suspension_type or 'NONE',
                'pending_suspension_until': p.pending_suspension_until.isoformat() if p.pending_suspension_until else None,
                'pending_suspension_reason': p.pending_suspension_reason or '',
                'work_mode': work_mode,
                'active_return_order_number': ret.order.order_number if (ret and ret.order) else None,
                'vehicle_type': p.vehicle_type,
                'vehicle_type_display': p.get_vehicle_type_display(),
                'license_plate': p.license_plate,
                'cash_in_hand': cash,
                'is_over_limit': cash >= cod_ceiling,
                'rating': float(p.rating),
                'total_delivered_orders': p.total_delivered_orders,
                'deletion_requested': bool(p.deletion_requested_at and sched_at is None),
                'deletion_requested_at': p.deletion_requested_at.isoformat() if p.deletion_requested_at else None,
                'deletion_reason': p.deletion_reason or '',
                'scheduled_deletion': bool(sched_at),
                'scheduled_deletion_at': sched_at.isoformat() if sched_at else None,
                'days_until_deletion': days_until_deletion,
                'created_at': p.created_at.strftime('%Y-%m-%d'),
                'created_at_full': timezone.localtime(p.created_at).strftime('%Y-%m-%d %H:%M'),
                **build_driver_kyc_payload(p, request=request),
            })

        return Response({
            'count': len(results),
            'drivers': results
        })


class SupervisorDriverActionView(APIView):
    """Toggle driver approval, suspension, or online status."""
    permission_classes = [IsSupervisorOrAdmin]

    def post(self, request, driver_id):
        action_type = request.data.get('action', 'toggle_approve')

        # Support querying by user_id (UUID) or driver profile id (int)
        profile = None
        if str(driver_id).isdigit():
            profile = DriverProfile.objects.select_related('user').filter(id=int(driver_id)).first()
        if not profile:
            profile = DriverProfile.objects.select_related('user').filter(user_id=driver_id).first()

        if not profile:
            return Response({'error': 'الكابتن غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        user = profile.user
        driver_name = user.get_full_name() or user.username

        if action_type == 'suspend':
            from datetime import timedelta
            from zoneinfo import ZoneInfo
            from django.utils.dateparse import parse_datetime
            from apps.deliveries.suspension_service import schedule_or_apply_suspension

            susp_type = str(request.data.get('suspension_type') or 'INDEFINITE').strip().upper()
            if susp_type not in ('TEMPORARY', 'INDEFINITE', 'PERMANENT'):
                return Response({'error': 'نوع الإيقاف غير صالح (TEMPORARY / INDEFINITE / PERMANENT)'}, status=status.HTTP_400_BAD_REQUEST)

            is_admin_or_ops = bool(
                request.user.is_superuser
                or request.user.is_staff
                or getattr(request.user, 'role', '') in ('ADMIN', 'OPS_MANAGER')
            )
            if susp_type == 'PERMANENT' and not is_admin_or_ops:
                return Response(
                    {'error': 'التعطيل النهائي (الحظر الدائم) متاح للأدمن ومدير العمليات فقط؛ يمكنك تنفيذ إيقاف مؤقت أو مفتوح.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

            reason = str(request.data.get('reason') or '').strip()[:255]
            if not reason:
                return Response({'error': 'يرجى كتابة أو اختيار سبب الإيقاف.'}, status=status.HTTP_400_BAD_REQUEST)

            until_dt = None
            if susp_type == 'TEMPORARY':
                preset = str(request.data.get('duration_preset') or '').strip().upper()
                raw_until = str(request.data.get('suspended_until') or '').strip()
                raw_hours = request.data.get('duration_hours')
                now_utc = timezone.now()

                if preset == 'REST_OF_TODAY':
                    cairo_tz = ZoneInfo('Africa/Cairo')
                    now_cairo = timezone.localtime(now_utc, cairo_tz)
                    until_dt = now_cairo.replace(hour=23, minute=59, second=59, microsecond=0).astimezone(ZoneInfo('UTC'))
                elif preset == '12H':
                    until_dt = now_utc + timedelta(hours=12)
                elif preset == '24H':
                    until_dt = now_utc + timedelta(hours=24)
                elif preset == '3D':
                    until_dt = now_utc + timedelta(days=3)
                elif preset == '7D':
                    until_dt = now_utc + timedelta(days=7)
                elif preset == '30D':
                    until_dt = now_utc + timedelta(days=30)
                elif raw_until:
                    parsed = parse_datetime(raw_until)
                    if parsed is None:
                        return Response({'error': 'صيغة تاريخ انتهاء الإيقاف غير صالحة.'}, status=status.HTTP_400_BAD_REQUEST)
                    if timezone.is_naive(parsed):
                        parsed = timezone.make_aware(parsed, ZoneInfo('Africa/Cairo'))
                    until_dt = parsed.astimezone(ZoneInfo('UTC'))
                elif raw_hours is not None:
                    try:
                        hrs = float(raw_hours)
                        if hrs <= 0 or hrs > 8760:
                            raise ValueError()
                        until_dt = now_utc + timedelta(hours=hrs)
                    except (TypeError, ValueError):
                        return Response({'error': 'عدد الساعات غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)
                else:
                    return Response({'error': 'يرجى تحديد مدة أو تاريخ انتهاء الإيقاف المؤقت.'}, status=status.HTTP_400_BAD_REQUEST)

                if until_dt <= now_utc:
                    return Response({'error': 'تاريخ انتهاء الإيقاف يجب أن يكون في المستقبل.'}, status=status.HTTP_400_BAD_REQUEST)

            res = schedule_or_apply_suspension(
                profile,
                suspension_type=susp_type,
                reason=reason,
                until=until_dt,
                actor=request.user,
            )
            log_action = (
                SupervisorActionLog.ActionType.DRIVER_BANNED
                if susp_type == 'PERMANENT'
                else SupervisorActionLog.ActionType.DRIVER_SUSPENDED
            )
            log_supervisor_action(
                request,
                log_action,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
                details={
                    'suspension_type': susp_type,
                    'suspended_until': res['suspended_until'],
                    'reason': reason,
                    'deferred': res['deferred'],
                },
            )
            if res['deferred']:
                msg = f"الكابتن ({driver_name}) في رحلة نشطة حالياً — تم جدولة الإيقاف ليُطبَّق تلقائياً فور تسليم الطلب الحالي."
            elif susp_type == 'PERMANENT':
                msg = f"تم تعطيل حساب الكابتن ({driver_name}) نهائياً."
            elif susp_type == 'TEMPORARY':
                msg = f"تم إيقاف حساب الكابتن ({driver_name}) مؤقتاً عن العمل."
            else:
                msg = f"تم إيقاف حساب الكابتن ({driver_name}) عن العمل لحين المراجعة."

            return Response({
                'message': msg,
                'driver_id': str(user.id),
                'is_active': user.is_active,
                'deferred': res['deferred'],
                'is_suspended': not res['deferred'],
                'pending_suspension': res['deferred'],
                'suspension_type': susp_type,
                'suspended_until': res['suspended_until'],
                'suspension_reason': reason,
            })

        if action_type == 'unsuspend':
            from apps.deliveries.suspension_service import lift_suspension

            is_admin_or_ops = bool(
                request.user.is_superuser
                or request.user.is_staff
                or getattr(request.user, 'role', '') in ('ADMIN', 'OPS_MANAGER')
            )
            is_perm_ban = (
                profile.suspension_type == DriverProfile.SuspensionType.PERMANENT
                or profile.pending_suspension_type == DriverProfile.SuspensionType.PERMANENT
            )
            if is_perm_ban and not is_admin_or_ops:
                return Response(
                    {'error': 'فك التعطيل النهائي (الحظر الدائم) متاح للأدمن ومدير العمليات فقط.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

            lift_suspension(profile, actor=request.user)
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_UNSUSPENDED,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
            )
            return Response({
                'message': f"تم رفع الإيقاف وإعادة تفعيل حساب الكابتن ({driver_name}) بنجاح.",
                'driver_id': str(user.id),
                'is_active': True,
                'is_suspended': False,
                'pending_suspension': False,
                'suspension_type': 'NONE',
                'suspended_until': None,
            })

        if action_type in ['approve', 'toggle_approve', 'deactivate']:
            if action_type == 'deactivate':
                from apps.deliveries.suspension_service import schedule_or_apply_suspension
                reason = str(request.data.get('reason') or 'تم إيقاف الحساب من قِبل الإدارة').strip()[:255]
                res = schedule_or_apply_suspension(profile, 'INDEFINITE', reason=reason, actor=request.user)
                log_supervisor_action(
                    request,
                    SupervisorActionLog.ActionType.DRIVER_DEACTIVATED,
                    target_type='DriverProfile',
                    target_id=profile.id,
                    target_name=driver_name,
                    details={'deferred': res['deferred'], 'reason': reason},
                )
                msg = (
                    f"تم جدولة إيقاف الكابتن ({driver_name}) فور انتهاء رحلته الحالية."
                    if res['deferred']
                    else f"تم إيقاف حساب الكابتن ({driver_name}) عن العمل"
                )
                return Response({
                    'message': msg,
                    'driver_id': str(user.id),
                    'is_active': user.is_active,
                    'approval_status': profile.approval_status,
                    'deferred': res['deferred'],
                    'is_suspended': not res['deferred'],
                    'pending_suspension': res['deferred'],
                    'suspension_type': 'INDEFINITE',
                })

            if action_type == 'toggle_approve':
                user.is_active = not user.is_active
            else:
                user.is_active = True
            user.save(update_fields=['is_active'])

            if user.is_active:
                profile.approval_status = DriverProfile.ApprovalStatus.APPROVED
                profile.rejection_reason = ''
                profile.suspension_type = DriverProfile.SuspensionType.NONE
                profile.suspended_until = None
                profile.suspension_reason = ''
                profile.suspended_at = None
                profile.suspended_by = None
                profile.pending_suspension = False
                profile.pending_suspension_type = DriverProfile.SuspensionType.NONE
                profile.pending_suspension_until = None
                profile.pending_suspension_reason = ''
                profile.pending_suspension_by = None
                if profile.approved_at is None:
                    profile.approved_at = timezone.now()
                profile.save(update_fields=[
                    'approval_status', 'rejection_reason', 'approved_at',
                    'suspension_type', 'suspended_until', 'suspension_reason', 'suspended_at', 'suspended_by',
                    'pending_suspension', 'pending_suspension_type', 'pending_suspension_until', 'pending_suspension_reason', 'pending_suspension_by',
                ])
                notify_driver_approved(user)
                publish_centrifugo_event('supervisor:operations', 'DRIVER_APPROVED', {
                    'driver_id': str(user.id),
                    'driver_name': driver_name,
                })
                log_supervisor_action(
                    request,
                    SupervisorActionLog.ActionType.DRIVER_APPROVED,
                    target_type='DriverProfile',
                    target_id=profile.id,
                    target_name=driver_name
                )
                msg = f"تم اعتماد وتفعيل حساب الكابتن ({driver_name}) بنجاح"
            else:
                if profile.is_online:
                    profile.is_online = False
                    profile.save(update_fields=['is_online'])
                from apps.accounts.account_lifecycle import revoke_user_jwt_sessions
                revoke_user_jwt_sessions(user, revoke_all=True)
                cache.delete(f"driver_analytics:{user.id}")
                log_supervisor_action(
                    request,
                    SupervisorActionLog.ActionType.DRIVER_DEACTIVATED,
                    target_type='DriverProfile',
                    target_id=profile.id,
                    target_name=driver_name
                )
                msg = f"تم تعطيل / إيقاف حساب الكابتن ({driver_name})"

            cache.delete('supervisor_stats:v1')
            return Response({
                'message': msg,
                'driver_id': str(user.id),
                'is_active': user.is_active,
                'approval_status': profile.approval_status,
            })

        elif action_type == 'reject':
            reason = str(request.data.get('reason') or '').strip()[:255]
            user.is_active = False
            user.save(update_fields=['is_active'])
            profile.approval_status = DriverProfile.ApprovalStatus.REJECTED
            profile.rejection_reason = reason
            if profile.is_online:
                profile.is_online = False
                profile.save(update_fields=['approval_status', 'rejection_reason', 'is_online'])
            else:
                profile.save(update_fields=['approval_status', 'rejection_reason'])

            from apps.accounts.account_lifecycle import revoke_user_jwt_sessions
            revoke_user_jwt_sessions(user, revoke_all=True)
            cache.delete(f"driver_analytics:{user.id}")
            cache.delete('supervisor_stats:v1')

            notify_driver_rejected(user, reason=reason)
            publish_centrifugo_event('supervisor:operations', 'DRIVER_REJECTED', {
                'driver_id': str(user.id),
                'driver_name': driver_name,
                'reason': reason,
            })
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_REJECTED,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
                details={'reason': reason} if reason else {},
            )
            return Response({
                'message': f"تم رفض طلب انضمام الكابتن ({driver_name})",
                'driver_id': str(user.id),
                'is_active': False,
                'approval_status': profile.approval_status,
                'rejection_reason': reason,
            })

        elif action_type in ['delete_account', 'schedule_delete', 'anonymize_delete']:
            from apps.accounts.account_lifecycle import (
                ACCOUNT_DELETION_GRACE_DAYS,
                get_driver_deletion_blockers,
                schedule_user_deletion,
            )

            if user.username.startswith('deleted_'):
                return Response({'error': 'تم حذف حساب الكابتن مسبقاً.'}, status=status.HTTP_400_BAD_REQUEST)

            if getattr(user, 'scheduled_deletion_at', None):
                dt_str = timezone.localtime(user.scheduled_deletion_at).strftime('%Y-%m-%d')
                return Response(
                    {'error': f"حساب الكابتن مجدول بالفعل للحذف النهائي بتاريخ {dt_str}."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            blockers = get_driver_deletion_blockers(user, profile=profile)
            if blockers:
                msg = blockers[0]
                return Response({'error': msg, 'blockers': blockers}, status=status.HTTP_400_BAD_REQUEST)

            reason = str(request.data.get('reason') or profile.deletion_reason or 'اعتماد حذف الحساب من مشرف التشغيل').strip()
            sched = schedule_user_deletion(
                user,
                reason=reason,
                actor=request.user,
                grace_days=ACCOUNT_DELETION_GRACE_DAYS,
            )
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_DELETION_SCHEDULED,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
                details={
                    'grace_days': sched['grace_days'],
                    'scheduled_deletion_at': sched['scheduled_deletion_at'].isoformat(),
                    'reason': reason,
                },
            )
            return Response({
                'message': (
                    f"تم تعطيل حساب الكابتن ({driver_name}) وجدولة حذفه النهائي بعد {sched['grace_days']} يوماً "
                    f"(بتاريخ {sched['scheduled_date_str']})"
                ),
                'driver_id': str(user.id),
                'scheduled': True,
                'grace_days': sched['grace_days'],
                'scheduled_deletion_at': sched['scheduled_deletion_at'].isoformat(),
            })

        elif action_type == 'cancel_delete':
            from apps.accounts.account_lifecycle import restore_scheduled_deletion

            if user.username.startswith('deleted_'):
                return Response({'error': 'تم حذف هذا الحساب نهائياً بالفعل ولا يمكن استعادته.'}, status=status.HTTP_400_BAD_REQUEST)

            if not getattr(user, 'scheduled_deletion_at', None) and not profile.deletion_requested_at:
                return Response({'error': 'لا يوجد طلب أو جدولة حذف لهذا الحساب.'}, status=status.HTTP_400_BAD_REQUEST)

            restore_scheduled_deletion(user, actor=request.user, reactivate=True)
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_DELETION_CANCELLED,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
            )
            return Response({
                'message': f"تم إلغاء جدولة الحذف وإعادة تفعيل حساب الكابتن ({driver_name}) بنجاح",
                'driver_id': str(user.id),
                'is_active': True,
                'scheduled': False,
            })

        elif action_type == 'toggle_online':
            if not profile.is_online and profile.is_shift_locked:
                return Response(
                    {'error': 'الشفت مقفول لباقي اليوم — استخدم زر «فك قفل الشفت» أولاً.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            profile.is_online = not profile.is_online
            profile.save(update_fields=['is_online'])
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_STATUS_CHANGE,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
                details={'action': 'toggle_online', 'is_online': profile.is_online}
            )
            cache.delete('supervisor_stats:v1')
            cache.delete(f'driver_analytics:{user.id}')
            return Response({
                'message': f"الكابتن الآن {'متصل' if profile.is_online else 'غير متصل'}",
                'driver_id': str(user.id),
                'is_online': profile.is_online
            })

        elif action_type == 'lock_shift_today':
            from datetime import datetime, time, timedelta
            from zoneinfo import ZoneInfo
            lock_reason = str(request.data.get('reason') or '').strip()
            if not lock_reason:
                return Response({'error': 'يجب إدخال سبب قفل الشفت لباقي اليوم.'}, status=status.HTTP_400_BAD_REQUEST)

            cairo_tz = ZoneInfo('Africa/Cairo')
            now_cairo = timezone.now().astimezone(cairo_tz)
            next_midnight_cairo = datetime.combine(now_cairo.date() + timedelta(days=1), time.min, tzinfo=cairo_tz)
            locked_until_utc = next_midnight_cairo.astimezone(ZoneInfo('UTC'))

            profile.is_online = False
            profile.shift_locked_until = locked_until_utc
            profile.shift_lock_reason = lock_reason[:255]
            profile.shift_locked_by = request.user
            profile.save(update_fields=['is_online', 'shift_locked_until', 'shift_lock_reason', 'shift_locked_by'])

            has_active_trip = DeliveryTrip.objects.filter(
                driver=user,
                status__in=[
                    DeliveryTrip.Status.ACCEPTED,
                    DeliveryTrip.Status.ARRIVED_AT_STORE,
                    DeliveryTrip.Status.PICKED_UP,
                    DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
                ],
            ).exists()

            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_STATUS_CHANGE,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
                details={
                    'action': 'lock_shift_today',
                    'reason': profile.shift_lock_reason,
                    'shift_locked_until': locked_until_utc.isoformat(),
                    'had_active_trip': has_active_trip,
                },
            )
            cache.delete('supervisor_stats:v1')
            cache.delete('fleet:online_drivers_count')
            cache.delete(f'driver_analytics:{user.id}')

            unlock_label = next_midnight_cairo.strftime('%Y-%m-%d %H:%M')
            publish_centrifugo_event(
                channel=f'driver_{user.id}',
                event_type='SHIFT_LOCKED',
                data={
                    'is_online': False,
                    'is_shift_locked': True,
                    'shift_locked_until': locked_until_utc.isoformat(),
                    'shift_lock_reason': profile.shift_lock_reason,
                },
            )
            publish_centrifugo_event(
                channel='supervisor:operations',
                event_type='DRIVER_SHIFT_LOCKED',
                data={
                    'driver_id': str(user.id),
                    'driver_name': driver_name,
                    'is_shift_locked': True,
                    'shift_locked_until': locked_until_utc.isoformat(),
                    'shift_lock_reason': profile.shift_lock_reason,
                },
            )
            try:
                note = ' يمكنك إتمام طلبك الحالي ولن تصلك طلبات جديدة.' if has_active_trip else ''
                send_fcm_push_notification_async(
                    user_id=user.id,
                    title='تم إيقاف ورديتك لباقي اليوم',
                    body=f'السبب: {profile.shift_lock_reason}. يُعاد الفتح تلقائياً الساعة {unlock_label}.{note}',
                    data={'type': 'SHIFT_LOCKED', 'reason': profile.shift_lock_reason, 'shift_locked_until': locked_until_utc.isoformat()},
                )
            except Exception:
                pass

            return Response({
                'message': f"تم قفل شفت ({driver_name}) لباقي اليوم حتى {unlock_label}" + (' — سيُكمل الطلب الحالي ولن يستقبل طلبات جديدة' if has_active_trip else ''),
                'driver_id': str(user.id),
                'is_online': False,
                'is_shift_locked': True,
                'shift_locked_until': locked_until_utc.isoformat(),
                'shift_lock_reason': profile.shift_lock_reason,
            })

        elif action_type == 'unlock_shift':
            profile.shift_locked_until = None
            profile.shift_lock_reason = ''
            profile.shift_locked_by = None
            profile.save(update_fields=['shift_locked_until', 'shift_lock_reason', 'shift_locked_by'])

            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_STATUS_CHANGE,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
                details={'action': 'unlock_shift'},
            )
            cache.delete('supervisor_stats:v1')
            cache.delete(f'driver_analytics:{user.id}')

            publish_centrifugo_event(
                channel=f'driver_{user.id}',
                event_type='SHIFT_UNLOCKED',
                data={
                    'is_shift_locked': False,
                    'shift_locked_until': None,
                    'shift_lock_reason': '',
                },
            )
            publish_centrifugo_event(
                channel='supervisor:operations',
                event_type='DRIVER_SHIFT_UNLOCKED',
                data={
                    'driver_id': str(user.id),
                    'driver_name': driver_name,
                    'is_shift_locked': False,
                },
            )
            try:
                send_fcm_push_notification_async(
                    user_id=user.id,
                    title='تم فك قفل ورديتك',
                    body='يمكنك الآن تفعيل حالة متصل واستقبال الطلبات مجدداً.',
                    data={'type': 'SHIFT_UNLOCKED'},
                )
            except Exception:
                pass

            return Response({
                'message': f"تم فك قفل شفت الكابتن ({driver_name}) بنجاح",
                'driver_id': str(user.id),
                'is_shift_locked': False,
                'shift_locked_until': None,
                'shift_lock_reason': '',
            })

        elif action_type == 'toggle_busy':
            profile.is_busy = not profile.is_busy
            profile.save(update_fields=['is_busy'])
            log_supervisor_action(
                request,
                SupervisorActionLog.ActionType.DRIVER_STATUS_CHANGE,
                target_type='DriverProfile',
                target_id=profile.id,
                target_name=driver_name,
                details={'action': 'toggle_busy', 'is_busy': profile.is_busy}
            )
            cache.delete('supervisor_stats:v1')
            return Response({
                'message': f"حالة انشغال الكابتن تغيرت إلى: {'مشغول في رحلة' if profile.is_busy else 'متاح للعمل'}",
                'driver_id': str(user.id),
                'is_busy': profile.is_busy
            })

        return Response({'error': f"إجراء غير معروف: {action_type}"}, status=status.HTTP_400_BAD_REQUEST)


class SupervisorSettlementRoutesView(APIView):
    """
    GET /api/v1/supervisor/settlement-routes/
    Lists all drivers currently in custody settlement mode or holding unsettled store cash,
    along with recent ShiftSettlement history.
    """
    permission_classes = [IsSupervisorOrAdmin]

    def get(self, request):
        cache_key = "supervisor_settlement_routes:v1"
        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            return PreSerializedJSONResponse(cached_bytes, headers={'X-Cache': 'HIT'})

        from .models import ShiftSettlement
        from .services import get_cached_driver_settlement_route

        profiles = list(
            DriverProfile.objects.select_related('user')
            .filter(user__role=User.Roles.DRIVER)
            .filter(Q(is_settling_custody=True) | Q(cash_in_hand__gt=0))
            .order_by('-is_settling_custody', '-cash_in_hand')
        )

        # Read live Redis positions in a single mget so cache keys align with Radar & Driver App
        redis_positions = {}
        try:
            import json
            from .services import get_redis_client
            r = get_redis_client()
            if r and profiles:
                keys = [f"driver:{p.user_id}:pos" for p in profiles]
                raw_vals = r.mget(keys)
                for p, raw in zip(profiles, raw_vals):
                    if raw:
                        try:
                            redis_positions[str(p.user_id)] = json.loads(raw)
                        except Exception:
                            pass
        except Exception:
            pass

        active_routes = []
        for p in profiles:
            cash = float(p.cash_in_hand or 0.0)
            r_pos = redis_positions.get(str(p.user_id))
            cur_lat = float(r_pos['latitude']) if r_pos and r_pos.get('latitude') is not None else None
            cur_lng = float(r_pos['longitude']) if r_pos and r_pos.get('longitude') is not None else None
            route_data = get_cached_driver_settlement_route(
                p.user,
                p,
                cur_lat=cur_lat,
                cur_lng=cur_lng,
                include_polyline=True,
                ttl=20,
            )
            if not p.is_settling_custody and route_data['stops_count'] == 0:
                continue
            active_routes.append({
                'driver_id': str(p.user_id),
                'driver_name': p.user.get_full_name() or p.user.username,
                'driver_phone': p.user.phone_number or '',
                'is_settling_custody': bool(p.is_settling_custody),
                'is_online': bool(p.is_online),
                'cash_in_hand': cash,
                **route_data,
            })

        recent = ShiftSettlement.objects.select_related('restaurant', 'driver').order_by('-created_at')[:50]
        recent_list = [
            {
                'id': str(s.id),
                'restaurant_name': s.restaurant.name,
                'driver_name': s.driver.get_full_name() or s.driver.username,
                'orders_count': s.orders_count,
                'total_goods_amount': float(s.total_goods_amount),
                'platform_commission_amount': float(s.platform_commission_amount),
                'status': s.status,
                'status_display': s.get_status_display(),
                'settled_at': s.settled_at.isoformat() if s.settled_at else None,
                'created_at': s.created_at.isoformat(),
            }
            for s in recent
        ]
        payload = {
            'active_routes': active_routes,
            'recent_settlements': recent_list,
        }
        raw_bytes = dumps_json_bytes(payload)
        set_cached_bytes(cache_key, raw_bytes, timeout=10)
        return PreSerializedJSONResponse(raw_bytes, headers={'X-Cache': 'MISS'})


class SupervisorToggleLargeOrderView(APIView):
    """Supervisor marks/unmarks an order as large and sets required_assistants."""
    permission_classes = [IsSupervisorOrAdmin]

    def post(self, request, order_id):
        try:
            order = Order.objects.get(id=order_id)
        except Order.DoesNotExist:
            return Response({'error': 'الطلب غير موجود'}, status=status.HTTP_404_NOT_FOUND)

        is_large = bool(request.data.get('is_large_order', not order.is_large_order))
        req_assistants = int(request.data.get('required_assistants', 1 if is_large else 0) or 0)
        order.is_large_order = is_large
        order.required_assistants = max(0, req_assistants) if is_large else 0
        order.save(update_fields=['is_large_order', 'required_assistants', 'updated_at'])

        trip = getattr(order, 'delivery_trip', None)
        if trip:
            broadcast_team_updated(trip)
        return Response({
            'order_id': str(order.id),
            'is_large_order': order.is_large_order,
            'required_assistants': order.required_assistants,
        })


class SupervisorAssignTeamView(APIView):
    """Supervisor assigns/updates Leader and Assistants for a trip."""
    permission_classes = [IsSupervisorOrAdmin]

    def post(self, request, trip_id):
        try:
            trip = DeliveryTrip.objects.select_related('order', 'driver').get(id=trip_id)
        except DeliveryTrip.DoesNotExist:
            return Response({'error': 'الرحلة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)

        leader_id = request.data.get('leader_id')
        add_assistant_ids = request.data.get('assistant_ids') or []
        remove_assistant_id = request.data.get('remove_assistant_id')

        with transaction.atomic():
            if leader_id and str(leader_id) != str(trip.driver_id or ''):
                try:
                    new_leader = User.objects.get(id=leader_id, role=User.Roles.DRIVER)
                except User.DoesNotExist:
                    return Response({'error': 'القائد المحدد غير موجود'}, status=status.HTTP_404_NOT_FOUND)
                if trip.driver and hasattr(trip.driver, 'driver_profile'):
                    old_prof = trip.driver.driver_profile
                    old_prof.is_busy = False
                    old_prof.save(update_fields=['is_busy'])
                trip.driver = new_leader
                trip.save(update_fields=['driver'])
                if hasattr(new_leader, 'driver_profile'):
                    np = new_leader.driver_profile
                    np.is_busy = True
                    np.save(update_fields=['is_busy'])

            if remove_assistant_id:
                asst = DeliveryTripAssistant.objects.filter(trip=trip, driver_id=remove_assistant_id).first()
                if asst:
                    asst.status = DeliveryTripAssistant.Status.CANCELLED
                    asst.save(update_fields=['status'])
                    if hasattr(asst.driver, 'driver_profile'):
                        ap = asst.driver.driver_profile
                        ap.is_busy = False
                        ap.save(update_fields=['is_busy'])

            for a_id in add_assistant_ids:
                if str(a_id) == str(trip.driver_id or ''):
                    continue
                try:
                    a_user = User.objects.get(id=a_id, role=User.Roles.DRIVER)
                except User.DoesNotExist:
                    continue
                from .models import resolve_zone_assistant_fee
                asst, created = DeliveryTripAssistant.objects.get_or_create(
                    trip=trip,
                    driver=a_user,
                    defaults={'status': DeliveryTripAssistant.Status.ACCEPTED, 'assistant_fee': resolve_zone_assistant_fee(trip.order)},
                )
                if not created and asst.status == DeliveryTripAssistant.Status.CANCELLED:
                    asst.status = DeliveryTripAssistant.Status.ACCEPTED
                    asst.save(update_fields=['status'])
                if hasattr(a_user, 'driver_profile'):
                    ap = a_user.driver_profile
                    ap.is_busy = True
                    ap.save(update_fields=['is_busy'])

            if add_assistant_ids:
                trip.order.is_large_order = True
                trip.order.required_assistants = max(
                    int(trip.order.required_assistants or 0),
                    trip.assistants.exclude(status=DeliveryTripAssistant.Status.CANCELLED).count(),
                )
                trip.order.save(update_fields=['is_large_order', 'required_assistants', 'updated_at'])
                if trip.needs_manual_assistant_dispatch:
                    trip.needs_manual_assistant_dispatch = False
                    trip.save(update_fields=['needs_manual_assistant_dispatch'])

        broadcast_team_updated(trip)
        return Response({'message': 'تم تحديث فريق التوصيل بنجاح'})


class SupervisorReviewAssistanceRequestView(APIView):
    """Supervisor approves (with adjustable count) or rejects a driver's AssistanceRequest."""
    permission_classes = [IsSupervisorOrAdmin]

    def post(self, request, req_id):
        from apps.deliveries.models import AssistanceRequest
        from apps.deliveries.dispatch import request_trip_assistance, DEFAULT_ASSISTANT_FEE
        from apps.orders.models import OrderReturnAssistant
        from apps.support.models import TicketMessage

        ar = AssistanceRequest.objects.select_related(
            'trip', 'trip__order', 'trip__order__restaurant',
            'order_return', 'order_return__order', 'order_return__order__restaurant',
            'ticket', 'driver'
        ).filter(id=req_id).first()
        if not ar:
            return Response({'error': 'طلب المساعدة غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        if ar.status != AssistanceRequest.Status.PENDING:
            return Response({'error': 'تمت مراجعة هذا الطلب مسبقاً'}, status=status.HTTP_400_BAD_REQUEST)

        action_val = str(request.data.get('action') or 'APPROVE').upper().strip()
        review_note = str(request.data.get('review_note') or '').strip()

        if action_val == 'REJECT':
            ar.status = AssistanceRequest.Status.REJECTED
            ar.reviewed_by = request.user
            ar.review_note = review_note or 'تم رفض طلب المساعدة من المشرف'
            ar.reviewed_at = timezone.now()
            ar.save(update_fields=['status', 'reviewed_by', 'review_note', 'reviewed_at'])
            if ar.ticket:
                TicketMessage.objects.create(
                    ticket=ar.ticket,
                    sender=request.user,
                    message_text=f"تم رفض طلب المساعدة. {ar.review_note}",
                )
            if ar.trip:
                broadcast_team_updated(ar.trip)
            elif ar.order_return and ar.order_return.driver_id:
                publish_centrifugo_event(f"driver_{ar.order_return.driver_id}", "RETURN_UPDATED", {'return_id': str(ar.order_return_id)})
            return Response({'message': 'تم رفض طلب المساعدة', 'status': ar.status})

        # APPROVE
        approved_count = int(request.data.get('approved_count') or ar.requested_count or 1)
        approved_count = max(1, min(3, approved_count))
        ar.status = AssistanceRequest.Status.APPROVED
        ar.approved_count = approved_count
        ar.reviewed_by = request.user
        ar.review_note = review_note
        ar.reviewed_at = timezone.now()
        ar.save(update_fields=['status', 'approved_count', 'reviewed_by', 'review_note', 'reviewed_at'])

        offers_sent = 0
        assigned_count = 0

        if ar.trip:
            order = ar.trip.order
            order.is_large_order = True
            order.required_assistants = max(
                int(order.required_assistants or 0),
                ar.trip.assistants.exclude(status=DeliveryTripAssistant.Status.CANCELLED).count() + approved_count,
            )
            order.save(update_fields=['is_large_order', 'required_assistants', 'updated_at'])
            offers = request_trip_assistance(ar.trip, count=approved_count)
            offers_sent = len(offers)
            broadcast_team_updated(ar.trip)
        elif ar.order_return:
            ret = ar.order_return
            ret.order.is_large_order = True
            ret.order.save(update_fields=['is_large_order', 'updated_at'])
            exclude_ids = [ret.driver_id] if ret.driver_id else []
            exclude_ids.extend(list(ret.assistants.values_list('driver_id', flat=True)))
            rest = ret.order.restaurant
            rest_lat = float(rest.latitude or 0) if rest else 0.0
            rest_lng = float(rest.longitude or 0) if rest else 0.0
            profiles = DriverProfile.objects.filter(is_online=True, is_busy=False).exclude(user_id__in=exclude_ids).select_related('user')
            cands = []
            for p in profiles:
                if p.current_latitude is not None and p.current_longitude is not None:
                    d = haversine_distance_km(rest_lat, rest_lng, float(p.current_latitude), float(p.current_longitude))
                    if d <= 15.0:
                        cands.append((p.user, d))
            cands.sort(key=lambda x: x[1])
            for asst_user, _ in cands[:approved_count]:
                from .models import resolve_zone_assistant_fee
                OrderReturnAssistant.objects.get_or_create(
                    order_return=ret,
                    driver=asst_user,
                    defaults={'status': OrderReturnAssistant.Status.ACCEPTED, 'assistant_fee': resolve_zone_assistant_fee(ret.order)},
                )
                DriverProfile.objects.filter(user=asst_user).update(is_busy=True, is_online=True)
                publish_centrifugo_event(f"driver_{asst_user.id}", "RETURN_UPDATED", {'return_id': str(ret.id)})
                assigned_count += 1
            if ret.driver_id:
                publish_centrifugo_event(f"driver_{ret.driver_id}", "RETURN_UPDATED", {'return_id': str(ret.id)})

        if ar.ticket:
            TicketMessage.objects.create(
                ticket=ar.ticket,
                sender=request.user,
                message_text=f"تمت الموافقة على طلب المساعدة لعدد ({approved_count}) كابتن. {review_note}".strip(),
            )
            publish_centrifugo_event(f"ticket_{ar.ticket_id}", "NEW_MESSAGE", {'ticket_id': str(ar.ticket_id)})

        return Response({
            'message': f'تمت الموافقة على طلب المساعدة ({approved_count} كابتن)',
            'status': ar.status,
            'approved_count': approved_count,
            'offers_sent': offers_sent,
            'assigned_count': assigned_count,
        })

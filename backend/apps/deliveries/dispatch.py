import logging
from decimal import Decimal
import datetime
from django.utils import timezone
from django.db import transaction
from django.core.cache import cache
from apps.deliveries.models import DriverProfile, DeliveryTrip, DeliveryOffer, DeliveryTripAssistant
from apps.accounts.models import PlatformSetting, User
from apps.orders.models import Order
from apps.restaurants.models import haversine_distance_km
from apps.notifications.services import publish_centrifugo_event

logger = logging.getLogger(__name__)

DISPATCH_TIMEOUT_SECONDS = 45
MAX_DISPATCH_ATTEMPTS = 5
DEFAULT_ASSISTANT_FEE = Decimal('15.00')


def get_rejected_drivers_cache_key(order_id):
    return f"order:{order_id}:rejected_drivers"


def find_candidate_drivers(order, radius_km=5.0, limit=3, exclude_user_ids=None):
    """Finds up to `limit` active, online, non-busy drivers near the order's restaurant."""
    restaurant = order.restaurant
    rest_lat = float(restaurant.latitude)
    rest_lng = float(restaurant.longitude)

    settings = PlatformSetting.get_settings()
    max_cod = float(settings.cod_max_ceiling)

    raw_rejected = cache.get(get_rejected_drivers_cache_key(order.id)) or []
    rejected_ids = [uid for uid in raw_rejected if uid and str(uid) != 'None']
    if exclude_user_ids:
        rejected_ids.extend([str(uid) for uid in exclude_user_ids])

    # F14: Exclude drivers who already received an offer for this order (timed out, rejected, or pending)
    prior_offered_ids = list(DeliveryOffer.objects.filter(order=order).values_list('driver_id', flat=True))
    if prior_offered_ids:
        rejected_ids.extend([str(uid) for uid in prior_offered_ids])

    # F23: Leverage Redis GEOSEARCH for driver proximity lookup
    from apps.deliveries.services import get_redis_client
    r = get_redis_client()
    if r:
        try:
            r.geosearch(
                "drivers:active",
                longitude=rest_lng,
                latitude=rest_lat,
                radius=radius_km,
                unit='km'
            )
        except Exception as e:
            logger.warning(f"Redis geosearch query warning: {e}")

    # Query active, online, non-busy, non-shift-locked drivers
    from django.db.models import Q
    from django.utils import timezone
    now = timezone.now()
    candidates = DriverProfile.objects.filter(
        is_online=True,
        is_busy=False,
        cash_in_hand__lte=max_cod
    ).filter(
        Q(shift_locked_until__isnull=True) | Q(shift_locked_until__lte=now)
    )
    if rejected_ids:
        candidates = candidates.exclude(user_id__in=rejected_ids)
    candidates = candidates.select_related('user')

    driver_distances = []
    for profile in candidates:
        if profile.current_latitude and profile.current_longitude:
            dist = haversine_distance_km(
                rest_lat, rest_lng,
                float(profile.current_latitude), float(profile.current_longitude)
            )
            if dist <= radius_km:
                driver_distances.append((profile.user, round(dist, 2)))

    # Sort by closest distance first
    driver_distances.sort(key=lambda x: x[1])
    return driver_distances[:limit]


def broadcast_delivery_offers(order, candidate_drivers_with_dist, batch_number=1, timeout_seconds=DISPATCH_TIMEOUT_SECONDS, is_manual=False):
    """
    Broadcasts DeliveryOffer records to a batch of candidate drivers in parallel.
    Returns list of created DeliveryOffer objects.
    """
    now = timezone.now()
    expires_at = now + datetime.timedelta(seconds=timeout_seconds)
    from .models import resolve_order_driver_earnings
    driver_earnings = resolve_order_driver_earnings(order)
    created_offers = []

    for driver, dist in candidate_drivers_with_dist:
        offer = DeliveryOffer.objects.create(
            order=order,
            driver=driver,
            batch_number=batch_number,
            status=DeliveryOffer.Status.PENDING,
            driver_earnings=driver_earnings,
            estimated_distance_km=dist,
            is_manual=is_manual,
            expires_at=expires_at
        )
        created_offers.append(offer)

        # Real-time WebSocket event directly to driver's private channel
        trip_data = {
            'id': str(offer.id),
            'order_id': str(order.id),
            'order_number': order.order_number,
            'restaurant': {
                'id': str(order.restaurant.id),
                'name': order.restaurant.name,
                'address_text': order.restaurant.address_text or '',
                'latitude': float(order.restaurant.latitude or 0),
                'longitude': float(order.restaurant.longitude or 0),
            },
            'restaurant_name': order.restaurant.name,
            'restaurant_address': order.restaurant.address_text or '',
            'estimated_distance_km': dist,
            'distance_km': dist,
            'driver_earnings': str(driver_earnings),
            'timeout_seconds': timeout_seconds,
            'expires_at': expires_at.isoformat(),
            'is_manual': is_manual,
            'status': 'OFFERED',
        }
        # Publish to standard driver channel listened to by the mobile app
        publish_centrifugo_event(f"orders:driver_{driver.id}", "NEW_DELIVERY_OFFER", {'trip': trip_data, **trip_data})
        # Publish to direct driver channel
        publish_centrifugo_event(f"driver_{driver.id}", "dispatch_offer", trip_data)
        from apps.notifications.services import send_fcm_push_notification_async
        send_fcm_push_notification_async(
            user_id=driver.id,
            title=f"طلب توصيل جديد #{order.order_number} 🚀",
            body=f"{order.restaurant.name if order.restaurant else 'المتجر'} • أرباحك {driver_earnings} ج.م ({dist} كم)",
            data={
                'event': 'NEW_DELIVERY_OFFER',
                'offer_kind': 'delivery',
                'offer_id': str(offer.id),
                'trip_id': str(offer.id),
                'order_number': order.order_number,
            },
            category_id='OFFER_ACTIONS',
            channel_id='offers_urgent_v2',
            priority='high',
            data_only=True,
            ttl_seconds=timeout_seconds,
        )
        logger.info(f"Broadcasted offer {offer.id} to driver {driver.username} (Batch {batch_number}, Dist: {dist}km, Manual: {is_manual})")

    return created_offers


def serialize_trip_team(trip):
    """Returns serialized leader + assistants summary for Centrifugo/API payloads."""
    leader = trip.driver
    leader_prof = getattr(leader, 'driver_profile', None) if leader else None
    assistants_data = []
    for asst in trip.assistants.exclude(status=DeliveryTripAssistant.Status.CANCELLED).select_related('driver', 'driver__driver_profile'):
        prof = getattr(asst.driver, 'driver_profile', None)
        assistants_data.append({
            'id': str(asst.id),
            'driver_id': str(asst.driver_id),
            'name': asst.driver.get_full_name() or asst.driver.username,
            'phone_number': getattr(asst.driver, 'phone_number', '') or '',
            'vehicle_type': prof.vehicle_type if prof else 'MOTORCYCLE',
            'status': asst.status,
            'status_display': asst.get_status_display(),
            'assistant_fee': str(asst.assistant_fee),
            'latitude': float(prof.current_latitude) if prof and prof.current_latitude is not None else None,
            'longitude': float(prof.current_longitude) if prof and prof.current_longitude is not None else None,
        })
    return {
        'trip_id': str(trip.id),
        'order_id': str(trip.order_id),
        'order_number': trip.order.order_number,
        'is_large_order': bool(trip.order.is_large_order),
        'required_assistants': int(trip.order.required_assistants or 0),
        'needs_manual_assistant_dispatch': bool(trip.needs_manual_assistant_dispatch),
        'leader': {
            'id': str(leader.id),
            'name': leader.get_full_name() or leader.username,
            'phone_number': getattr(leader, 'phone_number', '') or '',
            'latitude': float(leader_prof.current_latitude) if leader_prof and leader_prof.current_latitude is not None else None,
            'longitude': float(leader_prof.current_longitude) if leader_prof and leader_prof.current_longitude is not None else None,
        } if leader else None,
        'assistants': assistants_data,
    }


def broadcast_team_updated(trip):
    """Publishes TEAM_UPDATED to leader, active assistants, customer order channel, and supervisor."""
    payload = serialize_trip_team(trip)
    if trip.driver_id:
        publish_centrifugo_event(f"orders:driver_{trip.driver_id}", "TEAM_UPDATED", payload)
    for asst in payload['assistants']:
        publish_centrifugo_event(f"orders:driver_{asst['driver_id']}", "TEAM_UPDATED", payload)
    publish_centrifugo_event(f"orders:order_{trip.order_id}", "TEAM_UPDATED", payload)
    publish_centrifugo_event("supervisor:operations", "TEAM_UPDATED", payload)


def broadcast_assistant_offers(trip, candidate_drivers_with_dist, batch_number=1, timeout_seconds=DISPATCH_TIMEOUT_SECONDS, is_manual=False):
    """Broadcasts assistant DeliveryOffer records to candidate drivers for a large order / help request."""
    order = trip.order
    now = timezone.now()
    expires_at = now + datetime.timedelta(seconds=timeout_seconds)
    from .models import resolve_zone_assistant_fee
    assistant_fee = resolve_zone_assistant_fee(order)
    leader_name = (trip.driver.get_full_name() or trip.driver.username) if trip.driver else 'القائد'
    created_offers = []

    for driver, dist in candidate_drivers_with_dist:
        offer = DeliveryOffer.objects.create(
            order=order,
            trip=trip,
            driver=driver,
            offer_role=DeliveryOffer.OfferRole.ASSISTANT,
            batch_number=batch_number,
            status=DeliveryOffer.Status.PENDING,
            driver_earnings=assistant_fee,
            estimated_distance_km=dist,
            is_manual=is_manual,
            expires_at=expires_at,
        )
        created_offers.append(offer)
        trip_data = {
            'id': str(offer.id),
            'trip_id': str(trip.id),
            'order_id': str(order.id),
            'order_number': order.order_number,
            'offer_role': DeliveryOffer.OfferRole.ASSISTANT,
            'is_large_order': True,
            'leader_name': leader_name,
            'restaurant': {
                'id': str(order.restaurant.id),
                'name': order.restaurant.name,
                'address_text': order.restaurant.address_text or '',
                'latitude': float(order.restaurant.latitude or 0),
                'longitude': float(order.restaurant.longitude or 0),
            },
            'restaurant_name': order.restaurant.name,
            'restaurant_address': order.restaurant.address_text or '',
            'estimated_distance_km': dist,
            'distance_km': dist,
            'driver_earnings': str(assistant_fee),
            'timeout_seconds': timeout_seconds,
            'expires_at': expires_at.isoformat(),
            'is_manual': is_manual,
            'status': 'OFFERED',
        }
        publish_centrifugo_event(f"orders:driver_{driver.id}", "NEW_DELIVERY_OFFER", {'trip': trip_data, **trip_data})
        publish_centrifugo_event(f"driver_{driver.id}", "dispatch_offer", trip_data)
        from apps.notifications.services import send_fcm_push_notification_async
        send_fcm_push_notification_async(
            user_id=driver.id,
            title=f"طلب مساعدة كابتن #{order.order_number} 🤝",
            body=f"مساعدة القائد {leader_name} في {order.restaurant.name} • أرباحك {assistant_fee} ج.م",
            data={
                'event': 'NEW_DELIVERY_OFFER',
                'offer_kind': 'assistant',
                'offer_role': 'ASSISTANT',
                'offer_id': str(offer.id),
                'trip_id': str(trip.id),
                'order_number': order.order_number,
            },
            category_id='OFFER_ACTIONS',
            channel_id='offers_urgent_v2',
            priority='high',
            data_only=True,
            ttl_seconds=timeout_seconds,
        )
    return created_offers


def request_trip_assistance(trip, count=1):
    """Finds nearby drivers and dispatches assistant offers; alerts supervisor if none found."""
    exclude_ids = [trip.driver_id] if trip.driver_id else []
    exclude_ids.extend(list(trip.assistants.values_list('driver_id', flat=True)))
    candidates = find_candidate_drivers(trip.order, radius_km=8.0, limit=max(3, count * 2), exclude_user_ids=exclude_ids)
    if not candidates:
        trip.needs_manual_assistant_dispatch = True
        trip.save(update_fields=['needs_manual_assistant_dispatch'])
        publish_centrifugo_event("supervisor:operations", "ASSISTANT_DISPATCH_REQUIRED", {
            'trip_id': str(trip.id),
            'order_id': str(trip.order_id),
            'order_number': trip.order.order_number,
            'restaurant_name': trip.order.restaurant.name if trip.order.restaurant else '',
            'message': f"الطلب #{trip.order.order_number} يحتاج إلى كابتن مساعد ولا يوجد كباتن متاحون حالياً.",
        })
        from apps.notifications.services import send_fcm_to_supervisors
        send_fcm_to_supervisors(
            title=f"مطلوب كابتن مساعد للطلب #{trip.order.order_number} ⚠️",
            body=f"{trip.order.restaurant.name if trip.order.restaurant else 'المتجر'} • لا يوجد كباتن متاحون للتعيين الآلي.",
            data={
                'event': 'ASSISTANT_DISPATCH_REQUIRED',
                'trip_id': str(trip.id),
                'order_id': str(trip.order_id),
                'order_number': trip.order.order_number,
                'url': '/',
            },
            priority='high',
        )
        broadcast_team_updated(trip)
        return []

    next_batch = (trip.order.delivery_offers.count() or 0) + 1
    offers = broadcast_assistant_offers(trip, candidates, batch_number=next_batch)
    broadcast_team_updated(trip)
    return offers


def send_manual_offer_to_drivers(order, drivers, timeout_seconds=60):
    """Admin Manual Dispatch: Sends immediate DeliveryOffer to specifically chosen driver(s)."""
    restaurant = order.restaurant
    rest_lat = float(restaurant.latitude)
    rest_lng = float(restaurant.longitude)

    candidates_with_dist = []
    for driver in drivers:
        dist = 0.0
        if hasattr(driver, 'driver_profile') and driver.driver_profile.current_latitude:
            dist = round(haversine_distance_km(
                rest_lat, rest_lng,
                float(driver.driver_profile.current_latitude), float(driver.driver_profile.current_longitude)
            ), 2)
        candidates_with_dist.append((driver, dist))

    next_batch = (order.delivery_offers.count() or 0) + 1
    offers = broadcast_delivery_offers(
        order=order,
        candidate_drivers_with_dist=candidates_with_dist,
        batch_number=next_batch,
        timeout_seconds=timeout_seconds,
        is_manual=True
    )
    return offers


def accept_delivery_offer(offer_id, driver_user):
    """
    Thread-safe atomic acceptance of an offer:
    Ensures that only ONE driver wins the trip.
    Creates DeliveryTrip only at this moment.
    Marks competing offers as EXPIRED.
    """
    with transaction.atomic():
        try:
            offer_pre = DeliveryOffer.objects.only('id', 'order_id', 'driver_id').get(id=offer_id, driver=driver_user)
        except DeliveryOffer.DoesNotExist:
            return False, "عرض التوصيل غير موجود أو لا ينتمي لهذا الحساب"

        # Lock parent Order FIRST to eliminate deadlocks across concurrent driver acceptances
        order = Order.objects.select_for_update().get(id=offer_pre.order_id)
        offer = DeliveryOffer.objects.select_for_update().get(id=offer_id, driver=driver_user)

        now = timezone.now()
        if offer.status != DeliveryOffer.Status.PENDING:
            return False, f"العرض غير متاح حالياً (حالته: {offer.get_status_display()})"

        if offer.expires_at < now:
            offer.status = DeliveryOffer.Status.TIMED_OUT
            offer.save(update_fields=['status'])
            return False, "عذراً، انتهت مهلة قبول هذا العرض"

        # Verify order hasn't already been cancelled or delivered
        if order.status in (Order.Status.CANCELLED, Order.Status.DELIVERED):
            offer.status = DeliveryOffer.Status.EXPIRED
            offer.save(update_fields=['status'])
            return False, f"عذراً! الطلب بحالة {order.get_status_display()} ولا يمكن قبوله"

        # Branch A: ASSISTANT offer acceptance
        if offer.offer_role == DeliveryOffer.OfferRole.ASSISTANT:
            trip = offer.trip or getattr(order, 'delivery_trip', None)
            if not trip or trip.status in (DeliveryTrip.Status.COMPLETED, DeliveryTrip.Status.CANCELLED):
                offer.status = DeliveryOffer.Status.EXPIRED
                offer.save(update_fields=['status'])
                return False, "عذراً، الرحلة لم تعد نشطة"
            if trip.driver_id == driver_user.id or DeliveryTripAssistant.objects.filter(trip=trip, driver=driver_user).exclude(status=DeliveryTripAssistant.Status.CANCELLED).exists():
                offer.status = DeliveryOffer.Status.EXPIRED
                offer.save(update_fields=['status'])
                return False, "أنت مسجل بالفعل في فريق هذه الرحلة"

            offer.status = DeliveryOffer.Status.ACCEPTED
            offer.responded_at = now
            offer.response_time_seconds = round((now - offer.offered_at).total_seconds(), 1)
            offer.save(update_fields=['status', 'responded_at', 'response_time_seconds'])

            from .models import resolve_zone_assistant_fee
            assistant = DeliveryTripAssistant.objects.create(
                trip=trip,
                driver=driver_user,
                status=DeliveryTripAssistant.Status.ACCEPTED,
                assistant_fee=offer.driver_earnings or resolve_zone_assistant_fee(order),
            )
            if hasattr(driver_user, 'driver_profile'):
                profile = driver_user.driver_profile
                profile.is_busy = True
                profile.save(update_fields=['is_busy'])

            needed = max(1, int(order.required_assistants or 1))
            active_count = trip.assistants.exclude(status=DeliveryTripAssistant.Status.CANCELLED).count()
            if active_count >= needed:
                DeliveryOffer.objects.filter(
                    order=order,
                    offer_role=DeliveryOffer.OfferRole.ASSISTANT,
                    status=DeliveryOffer.Status.PENDING,
                ).exclude(id=offer.id).update(status=DeliveryOffer.Status.EXPIRED)
                if trip.needs_manual_assistant_dispatch:
                    trip.needs_manual_assistant_dispatch = False
                    trip.save(update_fields=['needs_manual_assistant_dispatch'])

            broadcast_team_updated(trip)
            return True, assistant

        # Branch B: PRIMARY (Leader) offer acceptance
        if (hasattr(order, 'delivery_trip') and order.delivery_trip is not None) or DeliveryTrip.objects.filter(order=order).exists():
            offer.status = DeliveryOffer.Status.EXPIRED
            offer.save(update_fields=['status'])
            return False, "عذراً! تم حجز الطلب بواسطة كابتن آخر بأسبقية القبول 💨"

        # Winner driver accepted!
        offer.status = DeliveryOffer.Status.ACCEPTED
        offer.responded_at = now
        offer.response_time_seconds = round((now - offer.offered_at).total_seconds(), 1)
        offer.save(update_fields=['status', 'responded_at', 'response_time_seconds'])

        # Create DeliveryTrip now!
        trip = DeliveryTrip.objects.create(
            order=order,
            driver=driver_user,
            status=DeliveryTrip.Status.ACCEPTED,
            distance_km=offer.estimated_distance_km,
            driver_earnings=offer.driver_earnings,
            accepted_at=now
        )

        # Mark other competing pending offers for this order as EXPIRED
        competing_offers = DeliveryOffer.objects.filter(
            order=order,
            status=DeliveryOffer.Status.PENDING
        ).exclude(id=offer.id)

        competing_driver_ids = list(competing_offers.values_list('driver_id', flat=True))
        competing_offers.update(status=DeliveryOffer.Status.EXPIRED)

        # Notify other drivers that the offer expired / was claimed
        for other_driver_id in competing_driver_ids:
            publish_centrifugo_event(
                f"driver_{other_driver_id}",
                "offer_expired",
                {'order_number': order.order_number, 'message': 'تم حجز الطلب بواسطة كابتن آخر'}
            )

        # Set driver profile to busy
        if hasattr(driver_user, 'driver_profile'):
            profile = driver_user.driver_profile
            profile.is_busy = True
            profile.save(update_fields=['is_busy'])

        # Notify customer and restaurant
        publish_centrifugo_event(
            channel=f"orders:order_{order.id}",
            event_type="DRIVER_ASSIGNED",
            data={
                'driver_name': driver_user.get_full_name() or driver_user.username,
                'driver_phone': driver_user.phone_number,
                'trip_id': str(trip.id)
            }
        )

        logger.info(f"Offer {offer.id} accepted by {driver_user.username}. Trip {trip.id} created!")
        # Auto-dispatch assistants if order is marked as large
        if order.is_large_order and (order.required_assistants or 0) > 0:
            transaction.on_commit(lambda: request_trip_assistance(trip, count=order.required_assistants))
        return True, trip


def reject_delivery_offer(offer_id, driver_user):
    """Driver explicitly rejects the offer."""
    try:
        offer = DeliveryOffer.objects.get(id=offer_id, driver=driver_user)
    except DeliveryOffer.DoesNotExist:
        return False, "العرض غير موجود"

    if offer.status == DeliveryOffer.Status.PENDING:
        offer.status = DeliveryOffer.Status.REJECTED
        offer.responded_at = timezone.now()
        offer.response_time_seconds = round((offer.responded_at - offer.offered_at).total_seconds(), 1)
        offer.save(update_fields=['status', 'responded_at', 'response_time_seconds'])

        # Add to rejected cache
        rejected_key = get_rejected_drivers_cache_key(offer.order_id)
        rejected_ids = cache.get(rejected_key) or []
        if str(driver_user.id) not in rejected_ids:
            rejected_ids.append(str(driver_user.id))
            cache.set(rejected_key, rejected_ids, timeout=3600)

        return True, "تم رفض العرض"
    return False, "العرض لم يعد نشطاً"


# Backward compatibility aliases
def find_candidate_driver(trip, radius_km=5.0):
    candidates = find_candidate_drivers(trip.order, radius_km=radius_km, limit=1)
    if candidates:
        return candidates[0][0], candidates[0][1]
    return None, float('inf')

def offer_trip_to_driver(trip, driver, attempt_number):
    trip.status = DeliveryTrip.Status.OFFERED
    trip.last_offered_to = driver
    trip.dispatch_attempts = attempt_number
    trip.save(update_fields=['status', 'last_offered_to', 'dispatch_attempts'])
    created = broadcast_delivery_offers(trip.order, [(driver, trip.distance_km)], batch_number=attempt_number)
    return len(created) > 0

def handle_driver_timeout_or_rejection(trip_id, driver_id):
    try:
        trip = DeliveryTrip.objects.get(id=trip_id)
    except DeliveryTrip.DoesNotExist:
        return

    # If trip was already accepted, do nothing
    if trip.status == DeliveryTrip.Status.ACCEPTED or trip.driver is not None:
        return

    # Add this driver to the rejected list for this trip
    if driver_id and str(driver_id) != 'None':
        rejected_key = f"trip:{trip_id}:rejected_drivers"
        rejected_ids = cache.get(rejected_key) or []
        if str(driver_id) not in rejected_ids:
            rejected_ids.append(str(driver_id))
            cache.set(rejected_key, rejected_ids, timeout=3600)

    # Check attempt limit
    next_attempt = trip.dispatch_attempts + 1
    if next_attempt <= MAX_DISPATCH_ATTEMPTS:
        candidate, dist = find_candidate_driver(trip)
        if candidate:
            offer_trip_to_driver(trip, candidate, next_attempt)
            try:
                from apps.deliveries.tasks import task_check_driver_timeout
                task_check_driver_timeout.apply_async((str(trip.id), str(candidate.id)), countdown=DISPATCH_TIMEOUT_SECONDS)
            except Exception:
                pass
            return
        else:
            logger.warning(f"No candidate driver found for trip {trip.id} on attempt {next_attempt}")

    # Fallback: Alert Operations Admin
    trip.status = DeliveryTrip.Status.MANUAL_DISPATCH_REQUIRED
    trip.save(update_fields=['status'])
    
    alert_payload = {
        'type': 'DISPATCH_FAILED_ALERT',
        'trip_id': str(trip.id),
        'order_number': trip.order.order_number,
        'restaurant_name': trip.order.restaurant.name,
        'message': f"فشل التعيين الآلي بعد {trip.dispatch_attempts} محاولات. يرجى التعيين اليدوي فوراً.",
        'timestamp': timezone.now().isoformat()
    }
    publish_centrifugo_event("supervisor:operations", "DISPATCH_FAILED_ALERT", alert_payload)
    publish_centrifugo_event("admin:alerts", "dispatch_alert", alert_payload)
    from apps.notifications.services import send_fcm_to_supervisors
    send_fcm_to_supervisors(
        title=f"فشل التعيين الآلي للطلب #{trip.order.order_number} 🚨",
        body=alert_payload['message'],
        data={
            'event': 'DISPATCH_FAILED_ALERT',
            'trip_id': str(trip.id),
            'order_id': str(trip.order_id),
            'order_number': trip.order.order_number,
            'url': '/',
        },
        priority='high',
    )
    logger.critical(f"Trip {trip.id} requires MANUAL dispatch after {trip.dispatch_attempts} failed attempts.")



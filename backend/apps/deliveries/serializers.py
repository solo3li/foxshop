from rest_framework import serializers
from core.image_utils import build_imgproxy_url
from .models import DriverProfile, DeliveryTrip, DeliveryOffer, ShiftSettlement, DeliveryTripAssistant


def _user_hides_payout(user) -> bool:
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    dp = getattr(user, 'driver_profile', None)
    if not dp:
        return False
    return bool(dp.agency_id and dp.agency and dp.agency.hide_payout_from_driver)


def build_restaurant_logo(restaurant, request=None):
    if not restaurant:
        return None
    img = restaurant.logo or restaurant.cover_image
    if not img:
        return None
    try:
        url = img.url
    except Exception:
        return None
    if request and url and not url.startswith(('http://', 'https://')):
        url = request.build_absolute_uri(url)
    return build_imgproxy_url(url, request=request, width=160, height=160, quality=75)

class DriverProfileSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)
    phone_number = serializers.CharField(source='user.phone_number', read_only=True)

    class Meta:
        model = DriverProfile
        fields = [
            'id', 'username', 'phone_number', 'vehicle_type', 'license_plate',
            'is_online', 'is_busy', 'current_latitude', 'current_longitude',
            'total_delivered_orders', 'rating', 'cash_in_hand'
        ]
        read_only_fields = ['id', 'total_delivered_orders', 'rating', 'cash_in_hand']


class DeliveryTripListSerializer(serializers.ModelSerializer):
    order_id = serializers.UUIDField(source='order.id', read_only=True)
    order_number = serializers.CharField(source='order.order_number', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    restaurant = serializers.SerializerMethodField()
    customer = serializers.SerializerMethodField()
    delivery_address = serializers.SerializerMethodField()
    payment_method = serializers.CharField(source='order.payment_method', read_only=True)
    total_amount = serializers.DecimalField(source='order.total_amount', max_digits=10, decimal_places=2, read_only=True)
    role = serializers.SerializerMethodField()
    hide_payout = serializers.SerializerMethodField()

    class Meta:
        model = DeliveryTrip
        fields = [
            'id', 'order_id', 'order_number', 'status', 'status_display',
            'driver_earnings', 'hide_payout', 'distance_km',
            'offered_at', 'accepted_at', 'picked_up_at', 'completed_at',
            'restaurant', 'customer', 'delivery_address',
            'payment_method', 'total_amount', 'role',
        ]

    def get_hide_payout(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) or obj.driver
        if obj.agency_id and obj.agency and obj.agency.hide_payout_from_driver:
            return True
        return _user_hides_payout(user)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if data.get('hide_payout'):
            data['driver_earnings'] = '0.00'
        return data

    def get_restaurant(self, obj):
        if not obj.order or not obj.order.restaurant:
            return None
        r = obj.order.restaurant
        addr_text = getattr(r, 'address_text', '') or ''
        return {
            'id': str(r.id),
            'name': r.name,
            'address': addr_text,
            'address_text': addr_text,
            'logo': build_restaurant_logo(r, request=self.context.get('request')),
        }

    def get_customer(self, obj):
        if not obj.order or not obj.order.customer:
            return None
        c = obj.order.customer
        return {
            'first_name': c.first_name or '',
            'last_name': c.last_name or '',
        }

    def get_delivery_address(self, obj):
        if not obj.order:
            return None
        snap = dict(obj.order.delivery_address_snapshot or {})
        if (not snap.get('street') or not snap.get('latitude')) and obj.order.delivery_address:
            addr = obj.order.delivery_address
            if addr.latitude and not snap.get('latitude'):
                snap['latitude'] = float(addr.latitude)
            if addr.longitude and not snap.get('longitude'):
                snap['longitude'] = float(addr.longitude)
            if not snap.get('street') and addr.street:
                snap['street'] = addr.street
            if not snap.get('building_number') and addr.building_number:
                snap['building_number'] = addr.building_number
            if not snap.get('floor') and addr.floor:
                snap['floor'] = addr.floor
            if not snap.get('apartment_number') and addr.apartment_number:
                snap['apartment_number'] = addr.apartment_number
        return snap

    def get_role(self, obj):
        request = self.context.get('request')
        if request and getattr(request, 'user', None) and obj.driver_id and obj.driver_id != request.user.id:
            return 'ASSISTANT'
        return 'LEADER'


class DeliveryTripDetailSerializer(serializers.ModelSerializer):
    ACTIVE_CUSTODY_STATUSES = (
        DeliveryTrip.Status.OFFERED,
        DeliveryTrip.Status.ACCEPTED,
        DeliveryTrip.Status.ARRIVED_AT_STORE,
        DeliveryTrip.Status.PICKED_UP,
        DeliveryTrip.Status.ARRIVED_AT_CUSTOMER,
    )

    order_id = serializers.UUIDField(source='order.id', read_only=True)
    order_number = serializers.CharField(source='order.order_number', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    # Nested objects matching frontend DeliveryTrip TypeScript interface
    restaurant = serializers.SerializerMethodField()
    customer = serializers.SerializerMethodField()
    delivery_address = serializers.SerializerMethodField()
    customer_notes = serializers.CharField(source='order.customer_notes', read_only=True, default='')
    total_amount = serializers.DecimalField(source='order.total_amount', max_digits=10, decimal_places=2, read_only=True)
    cash_to_collect = serializers.DecimalField(source='order.total_amount', max_digits=10, decimal_places=2, read_only=True)
    payment_method = serializers.CharField(source='order.payment_method', read_only=True)
    delivery_otp = serializers.CharField(read_only=True)
    pickup_photo_url = serializers.SerializerMethodField()
    pod_photo_url = serializers.SerializerMethodField()
    pending_store_custody = serializers.SerializerMethodField()
    items = serializers.SerializerMethodField()
    is_large_order = serializers.BooleanField(source='order.is_large_order', read_only=True)
    required_assistants = serializers.IntegerField(source='order.required_assistants', read_only=True)
    team_role = serializers.SerializerMethodField()
    leader = serializers.SerializerMethodField()
    assistants = serializers.SerializerMethodField()
    assistant_assignment = serializers.SerializerMethodField()
    latest_assistance_request = serializers.SerializerMethodField()
    hide_payout = serializers.SerializerMethodField()

    class Meta:
        model = DeliveryTrip
        fields = [
            'id', 'order_id', 'order_number', 'status', 'status_display', 'distance_km', 'driver_earnings', 'hide_payout',
            'restaurant', 'customer', 'delivery_address',
            'customer_notes', 'total_amount', 'cash_to_collect', 'payment_method',
            'delivery_otp', 'pickup_photo_url', 'pod_photo_url', 'pending_store_custody', 'items',
            'is_large_order', 'required_assistants', 'needs_manual_assistant_dispatch',
            'team_role', 'leader', 'assistants', 'assistant_assignment', 'latest_assistance_request',
            'offered_at', 'accepted_at', 'picked_up_at', 'completed_at'
        ]

    def get_hide_payout(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) or obj.driver
        if obj.agency_id and obj.agency and obj.agency.hide_payout_from_driver:
            return True
        return _user_hides_payout(user)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if data.get('hide_payout'):
            data['driver_earnings'] = '0.00'
        return data

    def get_pending_store_custody(self, obj):
        if obj.status not in self.ACTIVE_CUSTODY_STATUSES:
            return None
        if not obj.driver or not obj.order or not obj.order.restaurant:
            return None
        from .services import get_driver_store_pending_custody
        return get_driver_store_pending_custody(obj.driver, obj.order.restaurant)

    def get_pickup_photo_url(self, obj):
        if not obj.pickup_photo:
            return None
        from apps.support.services import build_support_attachment_url
        return build_support_attachment_url(obj.pickup_photo, request=self.context.get('request'))

    def get_pod_photo_url(self, obj):
        if not obj.pod_photo:
            return None
        from apps.support.services import build_support_attachment_url
        return build_support_attachment_url(obj.pod_photo, request=self.context.get('request'))

    def get_restaurant(self, obj):
        if not obj.order or not obj.order.restaurant:
            return None
        r = obj.order.restaurant
        return {
            'id': str(r.id),
            'name': r.name,
            'phone_number': getattr(getattr(r, 'owner', None), 'phone_number', '') or '',
            'address_text': getattr(r, 'address_text', '') or '',
            'logo': build_restaurant_logo(r, request=self.context.get('request')),
            'latitude': float(r.latitude) if r.latitude else None,
            'longitude': float(r.longitude) if r.longitude else None,
        }

    def get_customer(self, obj):
        if not obj.order or not obj.order.customer:
            return None
        c = obj.order.customer
        return {
            'first_name': c.first_name or '',
            'last_name': c.last_name or '',
            'phone_number': getattr(c, 'phone_number', '') or '',
        }

    def get_delivery_address(self, obj):
        if not obj.order:
            return None
        snap = dict(obj.order.delivery_address_snapshot or {})
        if (not snap.get('latitude') or not snap.get('longitude')) and obj.order.delivery_address:
            addr = obj.order.delivery_address
            if addr.latitude and not snap.get('latitude'):
                snap['latitude'] = float(addr.latitude)
            if addr.longitude and not snap.get('longitude'):
                snap['longitude'] = float(addr.longitude)
            if not snap.get('street') and addr.street:
                snap['street'] = addr.street
            if not snap.get('building_number') and addr.building_number:
                snap['building_number'] = addr.building_number
            if not snap.get('floor') and addr.floor:
                snap['floor'] = addr.floor
            if not snap.get('apartment_number') and addr.apartment_number:
                snap['apartment_number'] = addr.apartment_number
        return snap

    def get_items(self, obj):
        if not obj.order:
            return []
        return [
            {
                'id': str(item.id),
                'name': item.item_name,
                'quantity': item.quantity,
                'unit_price': str(item.unit_price),
                'total_price': str(item.total_price),
                'modifiers': [{'name': m.modifier_name} for m in item.modifiers.all()]
            }
            for item in obj.order.items.all()
        ]

    def get_team_role(self, obj):
        if self.context.get('assistant_assignment'):
            return 'ASSISTANT'
        return 'LEADER'

    def _resolve_live_geo(self, driver_user):
        prof = getattr(driver_user, 'driver_profile', None)
        lat = float(prof.current_latitude) if prof and prof.current_latitude is not None else None
        lng = float(prof.current_longitude) if prof and prof.current_longitude is not None else None
        heading = 0.0
        speed = 0.0
        try:
            import json
            from .services import get_redis_client
            r = get_redis_client()
            if r:
                raw = r.get(f"driver:{driver_user.id}:pos")
                if raw:
                    pos = json.loads(raw)
                    if pos.get('latitude') is not None and pos.get('longitude') is not None:
                        lat = float(pos['latitude'])
                        lng = float(pos['longitude'])
                    heading = float(pos.get('heading') or 0.0)
                    speed = float(pos.get('speed') or 0.0)
        except Exception:
            pass
        return lat, lng, heading, speed

    def get_leader(self, obj):
        if not obj.driver:
            return None
        d = obj.driver
        lat, lng, heading, speed = self._resolve_live_geo(d)
        return {
            'id': str(d.id),
            'name': d.get_full_name() or d.username,
            'phone_number': getattr(d, 'phone_number', '') or '',
            'latitude': lat,
            'longitude': lng,
            'heading': heading,
            'speed': speed,
        }

    def get_assistants(self, obj):
        res = []
        if hasattr(obj, '_prefetched_objects_cache') and 'assistants' in obj._prefetched_objects_cache:
            assistants_iter = [
                a for a in obj.assistants.all()
                if a.status != DeliveryTripAssistant.Status.CANCELLED
            ]
        else:
            assistants_iter = obj.assistants.exclude(
                status=DeliveryTripAssistant.Status.CANCELLED
            ).select_related('driver', 'driver__driver_profile')
        for asst in assistants_iter:
            prof = getattr(asst.driver, 'driver_profile', None)
            lat, lng, heading, speed = self._resolve_live_geo(asst.driver)
            res.append({
                'id': str(asst.id),
                'driver_id': str(asst.driver_id),
                'name': asst.driver.get_full_name() or asst.driver.username,
                'phone_number': getattr(asst.driver, 'phone_number', '') or '',
                'vehicle_type': prof.vehicle_type if prof else 'MOTORCYCLE',
                'status': asst.status,
                'status_display': asst.get_status_display(),
                'assistant_fee': str(asst.assistant_fee),
                'latitude': lat,
                'longitude': lng,
                'heading': heading,
                'speed': speed,
            })
        return res

    def get_assistant_assignment(self, obj):
        asst = self.context.get('assistant_assignment')
        if not asst:
            return None
        return {
            'id': str(asst.id),
            'status': asst.status,
            'status_display': asst.get_status_display(),
            'assistant_fee': str(asst.assistant_fee),
            'accepted_at': asst.accepted_at.isoformat() if asst.accepted_at else None,
            'picked_up_at': asst.picked_up_at.isoformat() if asst.picked_up_at else None,
            'delivered_at': asst.delivered_at.isoformat() if asst.delivered_at else None,
        }

    def get_latest_assistance_request(self, obj):
        if hasattr(obj, '_prefetched_objects_cache') and 'assistance_requests' in obj._prefetched_objects_cache:
            reqs = list(obj.assistance_requests.all())
            ar = reqs[0] if reqs else None
        else:
            ar = obj.assistance_requests.order_by('-created_at').first()
        if not ar:
            return None
        return {
            'id': str(ar.id),
            'status': ar.status,
            'status_display': ar.get_status_display(),
            'requested_count': ar.requested_count,
            'approved_count': ar.approved_count,
            'reason': ar.reason,
            'ticket_id': str(ar.ticket_id) if ar.ticket_id else None,
            'review_note': ar.review_note,
        }


class UpdateGPSInputSerializer(serializers.Serializer):
    latitude = serializers.FloatField(min_value=-90.0, max_value=90.0)
    longitude = serializers.FloatField(min_value=-180.0, max_value=180.0)
    heading = serializers.FloatField(required=False, allow_null=True, default=0.0)
    speed = serializers.FloatField(required=False, allow_null=True, default=0.0, min_value=0.0, max_value=100.0)
    accuracy = serializers.FloatField(required=False, allow_null=True, min_value=0.0)

    def validate_latitude(self, value):
        return round(float(value), 6)

    def validate_longitude(self, value):
        return round(float(value), 6)


class VerifyOTPInputSerializer(serializers.Serializer):
    otp = serializers.CharField(max_length=6)


class DeliveryOfferDetailSerializer(serializers.ModelSerializer):
    order_id = serializers.UUIDField(source='order.id', read_only=True)
    order_number = serializers.CharField(source='order.order_number', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    customer_notes = serializers.CharField(source='order.customer_notes', read_only=True, default='')
    total_amount = serializers.DecimalField(source='order.total_amount', max_digits=10, decimal_places=2, read_only=True)
    payment_method = serializers.CharField(source='order.payment_method', read_only=True)
    restaurant = serializers.SerializerMethodField()
    customer = serializers.SerializerMethodField()
    delivery_address = serializers.SerializerMethodField()
    items_count = serializers.SerializerMethodField()
    is_large_order = serializers.BooleanField(source='order.is_large_order', read_only=True)
    leader_name = serializers.SerializerMethodField()
    hide_payout = serializers.SerializerMethodField()

    class Meta:
        model = DeliveryOffer
        fields = [
            'id', 'order_id', 'order_number', 'trip_id', 'offer_role', 'is_large_order', 'leader_name',
            'batch_number', 'status', 'status_display',
            'driver_earnings', 'hide_payout', 'estimated_distance_km', 'is_manual',
            'restaurant', 'customer', 'delivery_address', 'customer_notes',
            'total_amount', 'payment_method', 'items_count',
            'offered_at', 'expires_at', 'responded_at'
        ]

    def get_hide_payout(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) or obj.driver
        return _user_hides_payout(user)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if data.get('hide_payout'):
            data['driver_earnings'] = '0.00'
        return data

    def get_restaurant(self, obj):
        r = obj.order.restaurant if obj.order else None
        if not r:
            return None
        return {
            'id': str(r.id),
            'name': r.name,
            'phone_number': getattr(getattr(r, 'owner', None), 'phone_number', '') or '',
            'address_text': getattr(r, 'address_text', '') or '',
            'logo': build_restaurant_logo(r, request=self.context.get('request')),
            'latitude': float(r.latitude) if r.latitude else None,
            'longitude': float(r.longitude) if r.longitude else None,
        }

    def get_customer(self, obj):
        c = obj.order.customer
        if not c:
            return None
        return {
            'first_name': c.first_name or '',
            'last_name': c.last_name or '',
            'phone_number': c.phone_number or '',
        }

    def get_delivery_address(self, obj):
        return obj.order.delivery_address_snapshot or {}

    def get_items_count(self, obj):
        annotated = getattr(obj, 'items_count', None)
        if annotated is not None:
            return annotated
        return obj.order.items.count()

    def get_leader_name(self, obj):
        if obj.trip and obj.trip.driver:
            return obj.trip.driver.get_full_name() or obj.trip.driver.username
        return None


class ShiftSettlementSerializer(serializers.ModelSerializer):
    restaurant_id = serializers.UUIDField(source='restaurant.id', read_only=True)
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    restaurant_address = serializers.CharField(source='restaurant.address_text', read_only=True)
    driver_id = serializers.UUIDField(source='driver.id', read_only=True)
    driver_name = serializers.SerializerMethodField()
    driver_phone = serializers.CharField(source='driver.phone_number', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    is_expired = serializers.BooleanField(read_only=True)
    orders_list = serializers.SerializerMethodField()

    class Meta:
        model = ShiftSettlement
        fields = [
            'id', 'restaurant', 'restaurant_id', 'restaurant_name', 'restaurant_address',
            'driver', 'driver_id', 'driver_name', 'driver_phone',
            'orders_count', 'total_goods_amount', 'platform_commission_amount',
            'otp_code', 'status', 'status_display', 'is_expired',
            'orders_list', 'settled_at', 'notes', 'created_at'
        ]
        read_only_fields = ['id', 'otp_code', 'status', 'settled_at', 'created_at']

    def get_driver_name(self, obj):
        if obj.driver:
            return f"{obj.driver.first_name or ''} {obj.driver.last_name or ''}".strip() or obj.driver.username
        return ""

    def get_orders_list(self, obj):
        return [
            {
                'id': str(o.id),
                'order_number': o.order_number,
                'subtotal': float(o.subtotal),
                'total_amount': float(o.total_amount),
                'created_at': o.created_at.isoformat()
            }
            for o in obj.orders.all()
        ]


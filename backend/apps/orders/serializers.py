from rest_framework import serializers
from decimal import Decimal
from django.db import transaction
from django.db.models import F, Q
from core.image_utils import build_imgproxy_url
from .models import Order, OrderItem, OrderItemModifier, OrderStatusHistory, OrderReturn
from apps.restaurants.models import Restaurant
from apps.accounts.models import Address
from apps.menus.models import MenuItem, Modifier
from apps.accounts.serializers import AddressSerializer

class OrderItemModifierSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source='modifier_name', read_only=True)

    class Meta:
        model = OrderItemModifier
        fields = ['id', 'name', 'modifier_name', 'price_delta']


class OrderItemSerializer(serializers.ModelSerializer):
    modifiers = OrderItemModifierSerializer(many=True, read_only=True)
    menu_item_name = serializers.CharField(source='item_name', read_only=True)
    pricing_unit = serializers.SerializerMethodField()
    has_discount = serializers.SerializerMethodField()

    class Meta:
        model = OrderItem
        fields = [
            'id', 'menu_item', 'item_name', 'menu_item_name', 'unit_price',
            'original_unit_price', 'has_discount', 'quantity',
            'requested_weight', 'actual_weight', 'is_weighted', 'pricing_unit',
            'total_price', 'modifiers'
        ]

    def get_has_discount(self, obj):
        return bool(
            obj.original_unit_price is not None
            and obj.original_unit_price > obj.unit_price
        )

    def get_pricing_unit(self, obj):
        if obj.menu_item:
            return obj.menu_item.pricing_unit
        return 'KG' if obj.is_weighted else 'PIECE'


class OrderStatusHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderStatusHistory
        fields = ['id', 'status', 'note', 'created_at']


class OrderReturnSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source='order.order_number', read_only=True)
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    restaurant_address = serializers.CharField(source='restaurant.address_text', read_only=True, default='')
    restaurant_phone = serializers.CharField(source='restaurant.owner.phone_number', read_only=True, default='')
    restaurant_latitude = serializers.SerializerMethodField()
    restaurant_longitude = serializers.SerializerMethodField()
    customer_name = serializers.SerializerMethodField()
    customer_phone = serializers.CharField(source='customer.phone_number', read_only=True, default='')
    customer_address = serializers.SerializerMethodField()
    customer_latitude = serializers.SerializerMethodField()
    customer_longitude = serializers.SerializerMethodField()
    items = serializers.SerializerMethodField()
    driver_name = serializers.SerializerMethodField()
    driver_phone = serializers.CharField(source='driver.phone_number', read_only=True, default='')
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    return_type_display = serializers.CharField(source='get_return_type_display', read_only=True)
    liability_display = serializers.CharField(source='get_liability_display', read_only=True)
    return_pickup_otp = serializers.SerializerMethodField()
    return_store_otp = serializers.SerializerMethodField()
    pickup_photo_url = serializers.SerializerMethodField()
    store_dropoff_photo_url = serializers.SerializerMethodField()
    is_large_order = serializers.BooleanField(source='order.is_large_order', read_only=True)
    team_role = serializers.SerializerMethodField()
    leader = serializers.SerializerMethodField()
    assistants = serializers.SerializerMethodField()
    assistant_assignment = serializers.SerializerMethodField()
    latest_assistance_request = serializers.SerializerMethodField()

    class Meta:
        model = OrderReturn
        fields = [
            'id', 'order', 'order_number', 'ticket', 'is_large_order',
            'restaurant', 'restaurant_name', 'restaurant_address', 'restaurant_phone',
            'restaurant_latitude', 'restaurant_longitude',
            'customer', 'customer_name', 'customer_phone', 'customer_address',
            'customer_latitude', 'customer_longitude',
            'driver', 'driver_name', 'driver_phone',
            'team_role', 'leader', 'assistants', 'assistant_assignment', 'latest_assistance_request',
            'return_type', 'return_type_display',
            'liability', 'liability_display',
            'status', 'status_display',
            'refund_amount', 'driver_earnings', 'offered_at', 'reason',
            'items',
            'return_pickup_otp', 'return_store_otp',
            'pickup_photo_url', 'store_dropoff_photo_url',
            'is_refund_executed', 'approved_at', 'picked_up_at', 'completed_at', 'created_at',
        ]

    def get_customer_name(self, obj):
        return obj.customer.get_full_name() or obj.customer.username if obj.customer else ''

    def get_driver_name(self, obj):
        return obj.driver.get_full_name() or obj.driver.username if obj.driver else None

    def get_team_role(self, obj):
        if self.context.get('assistant_assignment'):
            return 'ASSISTANT'
        return 'LEADER'

    def get_leader(self, obj):
        if not obj.driver:
            return None
        return {
            'id': str(obj.driver.id),
            'name': obj.driver.get_full_name() or obj.driver.username,
            'phone_number': getattr(obj.driver, 'phone_number', '') or '',
        }

    def get_assistants(self, obj):
        from apps.orders.models import OrderReturnAssistant
        prefetched = getattr(obj, '_prefetched_objects_cache', None)
        if prefetched and 'assistants' in prefetched:
            assts = [a for a in obj.assistants.all() if a.status != OrderReturnAssistant.Status.CANCELLED]
        else:
            assts = obj.assistants.exclude(status=OrderReturnAssistant.Status.CANCELLED).select_related('driver')
        return [
            {
                'id': str(a.id),
                'driver_id': str(a.driver_id),
                'name': a.driver.get_full_name() or a.driver.username,
                'phone_number': getattr(a.driver, 'phone_number', '') or '',
                'status': a.status,
                'status_display': a.get_status_display(),
                'assistant_fee': str(a.assistant_fee),
            }
            for a in assts
        ]

    def get_assistant_assignment(self, obj):
        asst = self.context.get('assistant_assignment')
        if not asst:
            return None
        return {
            'id': str(asst.id),
            'status': asst.status,
            'status_display': asst.get_status_display(),
            'assistant_fee': str(asst.assistant_fee),
        }

    def get_latest_assistance_request(self, obj):
        prefetched = getattr(obj, '_prefetched_objects_cache', None)
        if prefetched and 'assistance_requests' in prefetched:
            ars = list(obj.assistance_requests.all())
            ar = ars[0] if ars else None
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

    def get_return_pickup_otp(self, obj):
        req = self.context.get('request')
        user = getattr(req, 'user', None)
        if not user or not user.is_authenticated:
            return None
        is_staff = user.is_superuser or user.is_staff or getattr(user, 'role', '') in ['ADMIN', 'SUPERVISOR', 'OPS_MANAGER']
        if is_staff or obj.driver_id == user.id:
            return obj.return_pickup_otp
        return None

    def get_return_store_otp(self, obj):
        req = self.context.get('request')
        user = getattr(req, 'user', None)
        if not user or not user.is_authenticated:
            return None
        is_staff = user.is_superuser or user.is_staff or getattr(user, 'role', '') in ['ADMIN', 'SUPERVISOR', 'OPS_MANAGER']
        if is_staff or (obj.restaurant and obj.restaurant.owner_id == user.id):
            return obj.return_store_otp
        return None

    def get_pickup_photo_url(self, obj):
        if not obj.pickup_photo:
            return None
        from apps.support.services import build_support_attachment_url
        return build_support_attachment_url(obj.pickup_photo, request=self.context.get('request'))

    def get_store_dropoff_photo_url(self, obj):
        if not obj.store_dropoff_photo:
            return None
        from apps.support.services import build_support_attachment_url
        return build_support_attachment_url(obj.store_dropoff_photo, request=self.context.get('request'))

    def get_restaurant_latitude(self, obj):
        return float(obj.restaurant.latitude) if obj.restaurant and obj.restaurant.latitude is not None else None

    def get_restaurant_longitude(self, obj):
        return float(obj.restaurant.longitude) if obj.restaurant and obj.restaurant.longitude is not None else None

    def _get_customer_addr(self, obj):
        snap = dict(getattr(obj.order, 'delivery_address_snapshot', None) or {})
        lat = snap.get('latitude')
        lng = snap.get('longitude')
        text = snap.get('address_text') or snap.get('street') or snap.get('title') or snap.get('street_address') or snap.get('label') or ''
        if obj.order and obj.order.delivery_address:
            addr = obj.order.delivery_address
            if lat is None or lng is None:
                lat = addr.latitude
                lng = addr.longitude
            if not text:
                text = getattr(addr, 'street', '') or getattr(addr, 'title', '') or ''
        return lat, lng, text

    def get_customer_latitude(self, obj):
        lat, _, _ = self._get_customer_addr(obj)
        return float(lat) if lat is not None else None

    def get_customer_longitude(self, obj):
        _, lng, _ = self._get_customer_addr(obj)
        return float(lng) if lng is not None else None

    def get_customer_address(self, obj):
        _, _, text = self._get_customer_addr(obj)
        return text

    def get_items(self, obj):
        if not obj.order:
            return []
        order_prefetched = getattr(obj.order, '_prefetched_objects_cache', None)
        if order_prefetched and 'items' in order_prefetched:
            order_items = obj.order.items.all()
        else:
            order_items = obj.order.items.select_related('menu_item').all()
        return [
            {
                'id': str(it.id),
                'name': it.menu_item.name if it.menu_item else (getattr(it, 'item_name', '') or 'صنف'),
                'quantity': it.quantity,
                'unit_price': str(it.unit_price),
                'total_price': str(getattr(it, 'total_price', it.unit_price * it.quantity)),
                'special_instructions': getattr(it, 'special_instructions', None) or getattr(it, 'notes', '') or '',
            }
            for it in order_items
        ]


class OrderDetailSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    status_history = OrderStatusHistorySerializer(many=True, read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    restaurant_logo = serializers.ImageField(source='restaurant.logo', read_only=True)
    restaurant_phone = serializers.CharField(source='restaurant.owner.phone_number', read_only=True, default='')
    restaurant_latitude = serializers.DecimalField(source='restaurant.latitude', max_digits=9, decimal_places=6, read_only=True)
    restaurant_longitude = serializers.DecimalField(source='restaurant.longitude', max_digits=9, decimal_places=6, read_only=True)
    restaurant_address = serializers.CharField(source='restaurant.address_text', read_only=True, default='')
    restaurant_delivery_mode = serializers.CharField(source='restaurant.delivery_mode', read_only=True)
    restaurant_store_type = serializers.CharField(source='restaurant.store_type', read_only=True)
    customer_name = serializers.SerializerMethodField()
    customer_phone = serializers.CharField(source='customer.phone_number', read_only=True, default='')
    delivery_info = serializers.SerializerMethodField()
    active_return = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            'id', 'order_number', 'restaurant', 'restaurant_name', 'restaurant_logo',
            'restaurant_phone', 'restaurant_latitude', 'restaurant_longitude', 'restaurant_address',
            'restaurant_delivery_mode', 'restaurant_store_type',
            'status', 'status_display', 'payment_method', 'payment_status', 'currency',
            'subtotal', 'delivery_fee', 'original_delivery_fee', 'service_fee',
            'heavy_order_fee', 'is_large_order', 'required_assistants',
            'delivery_distance_km', 'is_surge_applied', 'surge_percent',
            'discount_amount', 'coupon_code', 'coupon_funded_by', 'preauth_hold_amount', 'total_amount',
            'is_weight_confirmed', 'is_settled_with_merchant',
            'prep_time_minutes', 'customer_notes', 'delivery_address_snapshot',
            'customer_name', 'customer_phone', 'delivery_info', 'active_return',
            'items', 'status_history', 'created_at'
        ]

    def _get_returns_list(self, obj):
        prefetched = getattr(obj, '_prefetched_objects_cache', None)
        if prefetched and 'returns' in prefetched:
            return list(obj.returns.all())
        return list(
            obj.returns.select_related(
                'driver', 'driver__driver_profile', 'customer', 'restaurant', 'restaurant__owner'
            ).all()
        )

    def get_active_return(self, obj):
        returns = self._get_returns_list(obj)
        if not returns:
            return None
        return OrderReturnSerializer(returns[0], context=self.context).data

    def get_customer_name(self, obj):
        if obj.customer:
            name = f"{obj.customer.first_name or ''} {obj.customer.last_name or ''}".strip()
            return name or obj.customer.username
        return "عميل"

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        ret['restaurant_logo'] = build_imgproxy_url(
            ret.get('restaurant_logo'),
            request=self.context.get('request'),
            width=200,
            height=200,
            quality=75,
        )
        return ret

    def _resolve_driver_geo(self, driver):
        import json
        from apps.deliveries.services import get_redis_client
        driver_name = None
        driver_phone = None
        driver_lat = None
        driver_lng = None
        driver_heading = 0.0
        driver_speed = 0.0

        if driver:
            driver_name = f"{driver.first_name or ''} {driver.last_name or ''}".strip() or driver.username
            driver_phone = getattr(driver, 'phone_number', None)
            try:
                r = get_redis_client()
                if r:
                    pos_raw = r.get(f"driver:{driver.id}:pos")
                    if pos_raw:
                        pos = json.loads(pos_raw)
                        driver_lat = pos.get('latitude')
                        driver_lng = pos.get('longitude')
                        driver_heading = pos.get('heading', 0.0)
                        driver_speed = pos.get('speed', 0.0)
            except Exception:
                pass

            if driver_lat is None and hasattr(driver, 'driver_profile'):
                profile = driver.driver_profile
                driver_lat = profile.current_latitude
                driver_lng = profile.current_longitude

        return driver_name, driver_phone, driver_lat, driver_lng, driver_heading, driver_speed

    def get_delivery_info(self, obj):
        returns = self._get_returns_list(obj)
        active_ret = next(
            (
                r for r in returns
                if r.status in ('OFFERED', 'ASSIGNED', 'PICKED_UP_FROM_CUSTOMER') and r.driver_id is not None
            ),
            None,
        )

        if active_ret and active_ret.driver:
            driver = active_ret.driver
            driver_name, driver_phone, driver_lat, driver_lng, driver_heading, driver_speed = self._resolve_driver_geo(driver)
            route_polyline = ''
            try:
                from django.core.cache import cache as dj_cache
                from apps.deliveries.osrm_service import get_driving_route

                route_cache_key = f"return_order_route:{active_ret.id}:{active_ret.status}"
                route_polyline = dj_cache.get(route_cache_key) or ''
                if not route_polyline:
                    rest_lat = getattr(obj.restaurant, 'latitude', None)
                    rest_lng = getattr(obj.restaurant, 'longitude', None)
                    addr = getattr(obj, 'delivery_address_snapshot', None) or {}
                    cust_lat = addr.get('latitude') if isinstance(addr, dict) else None
                    cust_lng = addr.get('longitude') if isinstance(addr, dict) else None
                    if (cust_lat is None or cust_lng is None) and obj.delivery_address:
                        cust_lat = obj.delivery_address.latitude
                        cust_lng = obj.delivery_address.longitude

                    orig_lat, orig_lng, dst_lat, dst_lng = None, None, None, None
                    if active_ret.status in ('OFFERED', 'ASSIGNED') and driver_lat and driver_lng and cust_lat and cust_lng:
                        orig_lat, orig_lng, dst_lat, dst_lng = float(driver_lat), float(driver_lng), float(cust_lat), float(cust_lng)
                    elif active_ret.status == 'PICKED_UP_FROM_CUSTOMER' and driver_lat and driver_lng and rest_lat and rest_lng:
                        orig_lat, orig_lng, dst_lat, dst_lng = float(driver_lat), float(driver_lng), float(rest_lat), float(rest_lng)

                    if orig_lat is not None and dst_lat is not None:
                        osrm_res = get_driving_route(orig_lat, orig_lng, dst_lat, dst_lng, overview=True)
                        if osrm_res and osrm_res.get('polyline'):
                            route_polyline = osrm_res['polyline']
                            dj_cache.set(route_cache_key, route_polyline, timeout=60)
            except Exception:
                pass

            return {
                'id': str(active_ret.id),
                'status': active_ret.status,
                'status_display': active_ret.get_status_display(),
                'driver_id': str(driver.id),
                'driver_name': driver_name,
                'driver_phone': driver_phone,
                'driver_latitude': driver_lat,
                'driver_longitude': driver_lng,
                'driver_heading': driver_heading,
                'driver_speed': driver_speed,
                'route_polyline': route_polyline,
                'delivery_otp': None,
                'picked_up_at': active_ret.picked_up_at.isoformat() if active_ret.picked_up_at else None,
                'completed_at': active_ret.completed_at.isoformat() if active_ret.completed_at else None,
                'is_return': True,
            }

        if hasattr(obj, 'delivery_trip') and obj.delivery_trip:
            trip = obj.delivery_trip
            driver = trip.driver

            # Skip live Redis / OSRM / assistants lookups for terminal orders
            if obj.status in (Order.Status.DELIVERED, Order.Status.CANCELLED):
                driver_name = (
                    f"{driver.first_name or ''} {driver.last_name or ''}".strip() or driver.username
                ) if driver else None
                driver_phone = getattr(driver, 'phone_number', None) if driver else None
                return {
                    'id': str(trip.id),
                    'status': trip.status,
                    'status_display': trip.get_status_display(),
                    'is_large_order': bool(obj.is_large_order),
                    'driver_id': str(driver.id) if driver else None,
                    'driver_name': driver_name,
                    'driver_phone': driver_phone,
                    'driver_latitude': None,
                    'driver_longitude': None,
                    'driver_heading': 0.0,
                    'driver_speed': 0.0,
                    'assistants': [],
                    'route_polyline': '',
                    'delivery_otp': trip.delivery_otp,
                    'picked_up_at': trip.picked_up_at.isoformat() if trip.picked_up_at else None,
                    'completed_at': trip.completed_at.isoformat() if trip.completed_at else None,
                }

            driver_name, driver_phone, driver_lat, driver_lng, driver_heading, driver_speed = self._resolve_driver_geo(driver)

            route_polyline = ''
            try:
                from django.core.cache import cache as dj_cache
                from apps.deliveries.osrm_service import get_driving_route

                route_cache_key = f"order_route:{trip.id}:{trip.status}"
                route_polyline = dj_cache.get(route_cache_key) or ''
                if not route_polyline:
                    rest_lat = getattr(obj.restaurant, 'latitude', None)
                    rest_lng = getattr(obj.restaurant, 'longitude', None)
                    addr = getattr(obj, 'delivery_address_snapshot', None) or {}
                    cust_lat = addr.get('latitude') if isinstance(addr, dict) else None
                    cust_lng = addr.get('longitude') if isinstance(addr, dict) else None

                    orig_lat, orig_lng, dst_lat, dst_lng = None, None, None, None
                    if trip.status in ('ACCEPTED', 'ARRIVED_AT_STORE') and driver_lat and driver_lng and rest_lat and rest_lng:
                        orig_lat, orig_lng, dst_lat, dst_lng = float(driver_lat), float(driver_lng), float(rest_lat), float(rest_lng)
                    elif rest_lat and rest_lng and cust_lat and cust_lng:
                        orig_lat, orig_lng, dst_lat, dst_lng = float(rest_lat), float(rest_lng), float(cust_lat), float(cust_lng)

                    if orig_lat is not None and dst_lat is not None:
                        osrm_res = get_driving_route(orig_lat, orig_lng, dst_lat, dst_lng, overview=True)
                        if osrm_res and osrm_res.get('polyline'):
                            route_polyline = osrm_res['polyline']
                            dj_cache.set(route_cache_key, route_polyline, timeout=60)
            except Exception:
                pass

            assistants_data = []
            from apps.deliveries.models import DeliveryTripAssistant
            trip_prefetched = getattr(trip, '_prefetched_objects_cache', None)
            if trip_prefetched and 'assistants' in trip_prefetched:
                active_assts = [a for a in trip.assistants.all() if a.status != DeliveryTripAssistant.Status.CANCELLED]
            else:
                active_assts = trip.assistants.exclude(status=DeliveryTripAssistant.Status.CANCELLED).select_related('driver')
            for asst in active_assts:
                a_name, a_phone, a_lat, a_lng, a_heading, a_speed = self._resolve_driver_geo(asst.driver)
                assistants_data.append({
                    'id': str(asst.id),
                    'driver_id': str(asst.driver_id),
                    'driver_name': a_name,
                    'driver_phone': a_phone,
                    'status': asst.status,
                    'status_display': asst.get_status_display(),
                    'driver_latitude': a_lat,
                    'driver_longitude': a_lng,
                    'driver_heading': a_heading,
                    'driver_speed': a_speed,
                })

            return {
                'id': str(trip.id),
                'status': trip.status,
                'status_display': trip.get_status_display(),
                'is_large_order': bool(obj.is_large_order),
                'driver_id': str(driver.id) if driver else None,
                'driver_name': driver_name,
                'driver_phone': driver_phone,
                'driver_latitude': driver_lat,
                'driver_longitude': driver_lng,
                'driver_heading': driver_heading,
                'driver_speed': driver_speed,
                'assistants': assistants_data,
                'route_polyline': route_polyline,
                'delivery_otp': trip.delivery_otp,
                'picked_up_at': trip.picked_up_at.isoformat() if trip.picked_up_at else None,
                'completed_at': trip.completed_at.isoformat() if trip.completed_at else None,
            }
        return None


class CreateOrderItemInputSerializer(serializers.Serializer):
    menu_item_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1)
    requested_weight = serializers.DecimalField(
        max_digits=8,
        decimal_places=3,
        min_value=Decimal('0.001'),
        required=False,
        allow_null=True,
        default=None,
    )
    modifier_ids = serializers.ListField(child=serializers.UUIDField(), required=False, default=list)


class OrderCreateSerializer(serializers.Serializer):
    restaurant_id = serializers.UUIDField()
    delivery_address_id = serializers.UUIDField()
    payment_method = serializers.ChoiceField(choices=Order.PaymentMethod.choices, default=Order.PaymentMethod.COD)
    customer_notes = serializers.CharField(required=False, allow_blank=True, default="")
    coupon_code = serializers.CharField(required=False, allow_blank=True, default="")
    items = CreateOrderItemInputSerializer(many=True)

    def validate(self, data):
        if data.get('payment_method') == Order.PaymentMethod.CARD:
            raise serializers.ValidationError({
                'payment_method': 'الدفع بالبطاقة الإلكترونية غير مفعل حالياً؛ يمكنك الدفع نقداً عند الاستلام أو باستخدام رصيد المحفظة المسترد.'
            })

        # 1. Verify restaurant
        try:
            restaurant = Restaurant.objects.get(pk=data['restaurant_id'], is_active=True)
        except Restaurant.DoesNotExist:
            raise serializers.ValidationError("المطعم المحدد غير متاح حالياً للطلب")

        # 2. Verify address & delivery distance
        user = self.context['request'].user
        try:
            address = Address.objects.get(pk=data['delivery_address_id'], user=user)
        except Address.DoesNotExist:
            raise serializers.ValidationError("عنوان التوصيل غير موجود أو لا ينتمي لهذا الحساب")

        in_range, dist = restaurant.is_within_delivery_range(address.latitude, address.longitude)
        if not in_range:
            active_zones = restaurant.delivery_zones.filter(is_active=True)
            if active_zones.exists():
                raise serializers.ValidationError(f"عنوان التوصيل يقع خارج مناطق التوصيل المعتمدة لهذا المتجر ({restaurant.name})")
            else:
                raise serializers.ValidationError(f"عنوان التوصيل خارج نطاق تغطية المطعم ({round(dist, 1)} كم، الحد الأقصى: {restaurant.delivery_radius_km} كم)")

        # 3. Single-Vendor Cart & Item validation
        from decimal import Decimal
        subtotal = Decimal('0.00')
        eligible_coupon_subtotal = Decimal('0.00')
        validated_items = []
        stock_demands = {}
        for it in data['items']:
            try:
                menu_item = (
                    MenuItem.objects.select_related('category')
                    .prefetch_related('modifier_groups', 'shared_modifier_groups', 'category__modifier_groups')
                    .get(pk=it['menu_item_id'])
                )
            except MenuItem.DoesNotExist:
                raise serializers.ValidationError(f"الصنف ذو المعرف {it['menu_item_id']} غير موجود")

            if menu_item.category.restaurant_id != restaurant.id:
                raise serializers.ValidationError(f"لا يمكن طلب وجبات من مطاعم مختلفة في نفس السلة! الصنف '{menu_item.name}' يتبع مطعم آخر.")

            if not menu_item.is_available:
                raise serializers.ValidationError(f"عذراً، الصنف '{menu_item.name}' غير متوفر للطلب حالياً (نفدت الكمية)")

            pricing = menu_item.get_pricing_info()
            effective_unit_price = pricing['effective_price']
            original_unit_price = pricing['original_price'] if pricing['has_discount'] else None

            # Check variable weight / pricing unit
            is_weighted = (menu_item.pricing_unit in [MenuItem.PricingUnit.KG, MenuItem.PricingUnit.GRAM, MenuItem.PricingUnit.LITER]) or (it.get('requested_weight') is not None)
            req_weight = None

            if is_weighted:
                raw_req_weight = it.get('requested_weight')
                req_weight = Decimal(str(raw_req_weight)) if raw_req_weight is not None else Decimal(str(it['quantity']))
                if not req_weight.is_finite() or req_weight <= Decimal('0.000'):
                    raise serializers.ValidationError("يجب أن يكون الوزن المطلوب أكبر من صفر")
                if menu_item.pricing_unit == MenuItem.PricingUnit.GRAM:
                    item_total = round((effective_unit_price / Decimal('1000')) * req_weight, 2)
                else:
                    item_total = round(effective_unit_price * req_weight, 2)
                units_needed = req_weight
            else:
                item_total = round(effective_unit_price * it['quantity'], 2)
                units_needed = Decimal(str(it['quantity']))

            if menu_item.is_stock_tracked:
                total_demand = stock_demands.get(menu_item.id, Decimal('0.00')) + units_needed
                if Decimal(str(menu_item.stock_quantity or '0')) < total_demand:
                    avail = Decimal(str(menu_item.stock_quantity or '0')).normalize()
                    raise serializers.ValidationError(
                        f"الكمية المتاحة من '{menu_item.name}' هي {avail:f}".rstrip('0').rstrip('.') + " فقط"
                    )
                stock_demands[menu_item.id] = total_demand

            modifiers_list = []
            allowed_group_filter = (
                Q(group__menu_item=menu_item)
                | Q(group__items=menu_item)
                | Q(group__categories=menu_item.category)
            )
            mod_counts_by_group = {}
            for mod_id in it.get('modifier_ids', []):
                modifier = (
                    Modifier.objects.filter(pk=mod_id, is_available=True)
                    .filter(allowed_group_filter)
                    .select_related('group')
                    .distinct()
                    .first()
                )
                if not modifier:
                    raise serializers.ValidationError(f"الخيار المضاف للصنف '{menu_item.name}' غير متوفر")
                modifiers_list.append(modifier)
                mod_counts_by_group[modifier.group_id] = mod_counts_by_group.get(modifier.group_id, 0) + 1
                item_total += modifier.price_delta * (it['quantity'] if not is_weighted else 1)

            for grp in menu_item.get_all_modifier_groups():
                cnt = mod_counts_by_group.get(grp.id, 0)
                if grp.max_selections > 0 and cnt > grp.max_selections:
                    raise serializers.ValidationError(
                        f"الحد الأقصى للاختيارات في ({grp.name}) للصنف '{menu_item.name}' هو {grp.max_selections}"
                    )

            if item_total < Decimal('0.00'):
                raise serializers.ValidationError(f"لا يمكن أن يكون إجمالي الصنف '{menu_item.name}' سالباً")

            subtotal += item_total
            if not pricing['has_discount']:
                eligible_coupon_subtotal += item_total

            validated_items.append({
                'menu_item': menu_item,
                'quantity': it['quantity'],
                'requested_weight': req_weight,
                'is_weighted': is_weighted,
                'units_needed': units_needed,
                'unit_price': effective_unit_price,
                'original_unit_price': original_unit_price,
                'total_price': item_total,
                'modifiers': modifiers_list
            })

        if subtotal < restaurant.min_order_amount:
            raise serializers.ValidationError(f"الحد الأدنى للطلب من هذا المطعم هو {restaurant.min_order_amount} {restaurant.currency}")

        # Calculate decoupled dynamic pricing (including multi-driver heavy order estimation)
        from apps.restaurants.models import calculate_order_pricing
        total_weight_kg = Decimal('0.000')
        total_items_count = 0
        for item in validated_items:
            qty = int(item.get('quantity') or 1)
            total_items_count += qty
            if item.get('is_weighted') and item.get('requested_weight') is not None:
                mi = item['menu_item']
                w = Decimal(str(item['requested_weight']))
                if getattr(mi, 'pricing_unit', None) == MenuItem.PricingUnit.GRAM:
                    w = w / Decimal('1000')
                total_weight_kg += w * qty

        fee_info = calculate_order_pricing(
            restaurant,
            address.latitude,
            address.longitude,
            subtotal=subtotal,
            total_weight_kg=total_weight_kg,
            total_items_count=total_items_count,
        )
        delivery_fee = fee_info['delivery_fee']
        service_fee = fee_info['service_fee']
        heavy_order_fee = fee_info['heavy_order_fee']
        req_assistants = int(fee_info.get('required_assistants') or 0)

        # InstaShop Pre-authorization hold logic for variable weighted items:
        # +15% pre-auth hold on weighted items for card payments ONLY
        weighted_subtotal = sum(item['total_price'] for item in validated_items if item.get('is_weighted'))
        preauth_hold_amount = Decimal('0.00')
        if weighted_subtotal > 0 and data.get('payment_method') == Order.PaymentMethod.CARD:
            preauth_hold_amount = round(Decimal(str(weighted_subtotal)) * Decimal('0.15'), 2)

        # Coupon / Promotions Validation
        coupon_code = data.get('coupon_code', '').strip().upper()
        coupon_obj = None
        discount_amount = Decimal('0.00')
        if coupon_code:
            from apps.promotions.models import Coupon
            from apps.promotions.services import validate_coupon_eligibility

            coupon_obj = Coupon.objects.select_related('restaurant').filter(code=coupon_code).first()
            if not coupon_obj:
                raise serializers.ValidationError({"coupon_code": "كوبون الخصم غير صالح أو منتهي الصلاحية"})

            discount_amount, _ = validate_coupon_eligibility(
                coupon=coupon_obj,
                user=user,
                subtotal=subtotal,
                delivery_fee=delivery_fee,
                restaurant_id=restaurant.id,
                preview_mode=False,
                eligible_subtotal=eligible_coupon_subtotal,
            )

            # Re-evaluate pricing to deduct PLATFORM-funded coupon discount from subsidy pool
            if (
                coupon_obj.funded_by == 'PLATFORM'
                and coupon_obj.discount_type != 'FREE_DELIVERY'
                and discount_amount > Decimal('0.00')
            ):
                fee_info = calculate_order_pricing(
                    restaurant,
                    address.latitude,
                    address.longitude,
                    subtotal=subtotal,
                    platform_coupon_discount=discount_amount,
                    total_weight_kg=total_weight_kg,
                    total_items_count=total_items_count,
                )
                delivery_fee = fee_info['delivery_fee']
                service_fee = fee_info['service_fee']
                heavy_order_fee = fee_info['heavy_order_fee']
                req_assistants = int(fee_info.get('required_assistants') or 0)

        # Compute total after discount
        base_total = max(Decimal('0.00'), subtotal + delivery_fee + service_fee + heavy_order_fee - discount_amount)
        if data.get('payment_method') == Order.PaymentMethod.CARD:
            total_amount = base_total + preauth_hold_amount
        else:
            total_amount = base_total

        # F4: Enforce wallet balance check before order creation
        if data.get('payment_method') == Order.PaymentMethod.WALLET:
            from apps.payments.models import Wallet
            wallet = Wallet.objects.filter(user=user).first()
            if (
                wallet is None
                or Decimal(str(wallet.balance)) < Decimal('0.00')
                or Decimal(str(wallet.balance)) < total_amount
            ):
                raise serializers.ValidationError({"payment_method": "رصيد المحفظة غير كافٍ لإتمام الطلب"})

        data['restaurant_obj'] = restaurant
        data['address_obj'] = address
        data['subtotal'] = subtotal
        data['eligible_coupon_subtotal'] = eligible_coupon_subtotal
        data['delivery_fee'] = delivery_fee
        data['service_fee'] = service_fee
        data['heavy_order_fee'] = heavy_order_fee
        data['required_assistants'] = req_assistants
        data['total_weight_kg'] = total_weight_kg
        data['total_items_count'] = total_items_count
        data['discount_amount'] = discount_amount
        data['coupon_obj'] = coupon_obj
        data['preauth_hold_amount'] = preauth_hold_amount
        data['total_amount'] = total_amount
        data['fee_info'] = fee_info
        data['validated_items_data'] = validated_items
        data['stock_demands'] = stock_demands
        return data

    @transaction.atomic
    def create(self, validated_data):
        user = self.context['request'].user
        restaurant = validated_data['restaurant_obj']
        address = validated_data['address_obj']
        fee_info = validated_data.get('fee_info', {})
        coupon = validated_data.get('coupon_obj')
        payment_method = validated_data['payment_method']
        total_amount = validated_data['total_amount']
        service_fee = validated_data.get('service_fee', Decimal('0.00'))
        heavy_order_fee = validated_data.get('heavy_order_fee', Decimal('0.00'))
        req_assistants = int(validated_data.get('required_assistants') or 0)
        total_weight_kg = validated_data.get('total_weight_kg', Decimal('0.000'))
        total_items_count = int(validated_data.get('total_items_count') or 0)
        stock_demands = validated_data.get('stock_demands') or {}

        # Atomic row-level lock for coupon limits & first-order check against race conditions
        discount_amount = validated_data.get('discount_amount', Decimal('0.00'))
        if coupon is not None:
            from apps.accounts.models import User as AccountUser
            from apps.promotions.models import Coupon
            from apps.promotions.services import validate_coupon_eligibility
            from apps.restaurants.models import calculate_order_pricing

            AccountUser.objects.select_for_update().get(pk=user.pk)
            coupon = Coupon.objects.select_for_update().get(pk=coupon.pk)
            initial_fee_info = calculate_order_pricing(
                restaurant,
                address.latitude,
                address.longitude,
                subtotal=validated_data['subtotal'],
                total_weight_kg=total_weight_kg,
                total_items_count=total_items_count,
            )
            fee_info = initial_fee_info
            discount_amount, _ = validate_coupon_eligibility(
                coupon=coupon,
                user=user,
                subtotal=validated_data['subtotal'],
                delivery_fee=initial_fee_info['delivery_fee'],
                restaurant_id=restaurant.id,
                preview_mode=False,
                eligible_subtotal=validated_data.get('eligible_coupon_subtotal'),
            )
            if (
                coupon.funded_by == 'PLATFORM'
                and coupon.discount_type != 'FREE_DELIVERY'
                and discount_amount > Decimal('0.00')
            ):
                fee_info = calculate_order_pricing(
                    restaurant,
                    address.latitude,
                    address.longitude,
                    subtotal=validated_data['subtotal'],
                    platform_coupon_discount=discount_amount,
                    total_weight_kg=total_weight_kg,
                    total_items_count=total_items_count,
                )
            validated_data['delivery_fee'] = fee_info['delivery_fee']
            service_fee = fee_info['service_fee']
            heavy_order_fee = fee_info['heavy_order_fee']
            req_assistants = int(fee_info.get('required_assistants') or 0)
            validated_data['service_fee'] = service_fee
            base_total = max(
                Decimal('0.00'),
                validated_data['subtotal'] + validated_data['delivery_fee'] + service_fee + heavy_order_fee - discount_amount,
            )
            total_amount = base_total + validated_data.get('preauth_hold_amount', Decimal('0.00')) if payment_method == Order.PaymentMethod.CARD else base_total
            validated_data['discount_amount'] = discount_amount

        # Atomic inventory lock & deduction for stock-tracked items
        has_tracked_stock = False
        if stock_demands:
            locked_items = {
                m.id: m
                for m in MenuItem.objects.select_for_update().filter(pk__in=list(stock_demands.keys()))
            }
            for item_id, demand in stock_demands.items():
                mi = locked_items.get(item_id)
                if not mi or not mi.is_available:
                    raise serializers.ValidationError(f"الصنف '{mi.name if mi else ''}' لم يعد متوفراً")
                if mi.is_stock_tracked:
                    if Decimal(str(mi.stock_quantity or '0')) < demand:
                        raise serializers.ValidationError(
                            f"الكمية المتاحة من '{mi.name}' غير كافية (المتبقي: {mi.stock_quantity})"
                        )
                    MenuItem.objects.filter(pk=item_id).update(stock_quantity=F('stock_quantity') - demand)
                    has_tracked_stock = True

        payment_status = Order.PaymentStatus.PENDING
        locked_wallet = None

        # F5: Atomic wallet debit with row-level lock
        if payment_method == Order.PaymentMethod.WALLET:
            from apps.payments.models import Wallet, Transaction
            locked_wallet = Wallet.objects.select_for_update().filter(user=user).first()
            if (
                locked_wallet is None
                or Decimal(str(locked_wallet.balance)) < Decimal('0.00')
                or Decimal(str(locked_wallet.balance)) < total_amount
            ):
                raise serializers.ValidationError({"payment_method": "رصيد المحفظة غير كافٍ لإتمام الطلب"})
            if total_amount > Decimal('0.00'):
                locked_wallet.balance = Decimal(str(locked_wallet.balance)) - total_amount
                locked_wallet.save(update_fields=['balance', 'updated_at'])
            payment_status = Order.PaymentStatus.PAID

        address_snapshot = {
            'title': address.title,
            'street': address.street,
            'building_number': address.building_number,
            'floor': address.floor,
            'apartment_number': address.apartment_number,
            'delivery_instructions': address.delivery_instructions,
            'latitude': str(address.latitude),
            'longitude': str(address.longitude),
        }

        order = Order.objects.create(
            customer=user,
            restaurant=restaurant,
            delivery_address=address,
            delivery_address_snapshot=address_snapshot,
            payment_method=payment_method,
            payment_status=payment_status,
            currency=restaurant.currency_id,
            subtotal=validated_data['subtotal'],
            delivery_fee=validated_data['delivery_fee'],
            original_delivery_fee=fee_info.get('original_delivery_fee', validated_data['delivery_fee']),
            service_fee=service_fee,
            heavy_order_fee=heavy_order_fee,
            is_large_order=(req_assistants > 0),
            required_assistants=req_assistants,
            driver_payout_amount=fee_info.get('driver_payout'),
            delivery_subsidy=fee_info.get('delivery_subsidy', Decimal('0.00')),
            platform_commission_amount=fee_info.get('estimated_commission', Decimal('0.00')),
            discount_amount=validated_data.get('discount_amount', Decimal('0.00')),
            coupon=coupon,
            coupon_code=coupon.code if coupon else '',
            coupon_funded_by=coupon.funded_by if coupon else '',
            preauth_hold_amount=validated_data.get('preauth_hold_amount', Decimal('0.00')),
            total_amount=total_amount,
            delivery_zone=fee_info.get('zone'),
            delivery_distance_km=fee_info.get('driving_distance_km', 0.00),
            is_surge_applied=fee_info.get('is_surge_applied', False),
            surge_percent=fee_info.get('surge_percent', 0.00),
            prep_time_minutes=restaurant.estimated_prep_time_minutes,
            is_stock_deducted=has_tracked_stock,
            customer_notes=validated_data.get('customer_notes', '')
        )

        # F5: Create Transaction ledger record for WALLET payment
        if payment_method == Order.PaymentMethod.WALLET and locked_wallet is not None and total_amount > Decimal('0.00'):
            from apps.payments.models import Transaction
            Transaction.objects.create(
                wallet=locked_wallet,
                amount=-order.total_amount,
                transaction_type=Transaction.Types.ORDER_PAYMENT,
                reference_id=f"ORD-{order.order_number}",
                description=f"دفع قيمة الطلب #{order.order_number}"
            )

        # Record CouponUsage if coupon was applied
        if coupon:
            from apps.promotions.models import CouponUsage
            CouponUsage.objects.create(
                coupon=coupon,
                user=user,
                order=order,
                discount_applied=validated_data.get('discount_amount', Decimal('0.00'))
            )

        # Create Items and Modifiers
        for item_data in validated_data['validated_items_data']:
            order_item = OrderItem.objects.create(
                order=order,
                menu_item=item_data['menu_item'],
                item_name=item_data['menu_item'].name,
                unit_price=item_data['unit_price'],
                original_unit_price=item_data.get('original_unit_price'),
                quantity=item_data['quantity'],
                requested_weight=item_data.get('requested_weight'),
                actual_weight=item_data.get('requested_weight'),
                is_weighted=item_data.get('is_weighted', False),
                total_price=item_data['total_price']
            )
            for mod in item_data['modifiers']:
                OrderItemModifier.objects.create(
                    order_item=order_item,
                    modifier=mod,
                    modifier_name=mod.name,
                    price_delta=mod.price_delta
                )

        # Initial Status History
        OrderStatusHistory.objects.create(
            order=order,
            status=Order.Status.PENDING,
            note="تم إنشاء الطلب بنجاح وهو بانتظار موافقة المتجر"
        )

        if has_tracked_stock:
            try:
                from apps.restaurants.views import invalidate_search_cache
                invalidate_search_cache()
            except Exception:
                pass

        return order

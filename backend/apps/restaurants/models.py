from django.db import models
from django.conf import settings
from django.utils.text import slugify
from decimal import Decimal, ROUND_HALF_UP
import math
import uuid

def haversine_distance_km(lat1, lon1, lat2, lon2):
    """Calculates geographical distance between two GPS points in kilometers"""
    R = 6371.0 # Earth radius in km
    dlat = math.radians(float(lat2) - float(lat1))
    dlon = math.radians(float(lon2) - float(lon1))
    a = math.sin(dlat / 2)**2 + math.cos(math.radians(float(lat1))) * math.cos(math.radians(float(lat2))) * math.sin(dlon / 2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return R * c


try:
    from django.contrib.gis.db import models as gis_models
    GIS_AVAILABLE = True
except Exception:
    GIS_AVAILABLE = False


class DeliveryZone(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100, verbose_name="اسم المنطقة / النطاق")
    city = models.CharField(max_length=100, default='الرياض', verbose_name="المدينة")
    currency = models.ForeignKey(
        'payments.Currency',
        on_delete=models.PROTECT,
        related_name='delivery_zones',
        default='EGP',
        verbose_name="العملة المعتمدة للمنطقة",
        help_text="اختر العملة المعتمدة لهذه المنطقة من قائمة عملات المنصة"
    )
    base_delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=15.00, verbose_name="رسوم التوصيل الأساسية للمنطقة")
    base_distance_km = models.DecimalField(max_digits=5, decimal_places=2, default=3.00, verbose_name="المسافة الأساسية المشمولة (كم)", help_text="المسافة المشمولة ضمن الرسوم الأساسية (مثلاً أول 3 كم)")
    per_km_fee = models.DecimalField(max_digits=5, decimal_places=2, default=1.50, verbose_name="سعر الكيلومتر الإضافي", help_text="الرسوم المضافة لكل كيلومتر بعد المسافة الأساسية")
    max_delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=35.00, verbose_name="الحد الأقصى لرسوم التوصيل", help_text="سقف أقصى لرسوم التوصيل لمنع المبالغة في الأسعار")
    min_order_amount = models.DecimalField(max_digits=10, decimal_places=2, default=150.00, verbose_name="الحد الأدنى لقيمة السلة للطلب", help_text="يمنع إتمام الطلب إذا كان مجموع المنتجات أقل من هذه القيمة (0 = بدون حد أدنى)")

    # Independent Driver Payout Settings (Decoupled from Customer Delivery Fee)
    driver_base_fee = models.DecimalField(max_digits=10, decimal_places=2, default=20.00, verbose_name="أجر الكابتن الأساسي")
    driver_base_distance_km = models.DecimalField(max_digits=5, decimal_places=2, default=3.00, verbose_name="المسافة الأساسية لأجر الكابتن (كم)")
    driver_per_km_fee = models.DecimalField(max_digits=5, decimal_places=2, default=2.50, verbose_name="سعر الكم الإضافي للكابتن")
    driver_min_earnings = models.DecimalField(max_digits=10, decimal_places=2, default=20.00, verbose_name="الحد الأدنى لأجر الكابتن")
    driver_max_earnings = models.DecimalField(max_digits=10, decimal_places=2, default=45.00, verbose_name="الحد الأقصى لأجر الكابتن")

    # Self-Funding Delivery Subsidy & Margin Guardrails
    subsidy_enabled = models.BooleanField(default=True, verbose_name="تفعيل دعم التوصيل الممول ذاتياً من العمولة")
    subsidy_min_order_subtotal = models.DecimalField(max_digits=10, decimal_places=2, default=100.00, verbose_name="الحد الأدنى لقيمة السلة لبدء دعم التوصيل")
    subsidy_max_commission_share_percent = models.DecimalField(max_digits=5, decimal_places=2, default=40.00, verbose_name="أقصى نسبة دعم للتوصيل من صافي عمولة المنصة %")
    customer_min_delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="أدنى رسوم توصيل للعميل (0 = توصيل مجاني)")
    max_subsidy_amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=20.00,
        verbose_name="أقصى دعم توصيل بالجنيه للأوردر (0 = بلا سقف)",
        help_text="صمام أمان يحد أقصى مبلغ تدعمه المنصة في رسوم التوصيل لكل أوردر مهما كبرت الفاتورة"
    )
    protect_platform_coupon_margin = models.BooleanField(default=True, verbose_name="خصم كوبونات المنصة من وعاء دعم التوصيل لحماية الهامش")

    # Configurable Service Fee (defaults to 0.00 — hidden in Customer UI when 0)
    service_fee_fixed = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="رسوم خدمة ثابتة على العميل")
    service_fee_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0.00, verbose_name="نسبة رسوم الخدمة على السلة %")
    service_fee_max = models.DecimalField(max_digits=10, decimal_places=2, default=15.00, verbose_name="الحد الأقصى لرسوم الخدمة")

    # Multi-Driver Heavy Order & Return Trip Settings
    driver_assistant_fee = models.DecimalField(max_digits=10, decimal_places=2, default=15.00, verbose_name="أجر الكابتن المساعد للطلب الكبير / المرتجع")
    heavy_order_fee_per_assistant = models.DecimalField(max_digits=10, decimal_places=2, default=15.00, verbose_name="رسوم الحمولة الثقيلة على العميل لكل مساعد")
    return_trip_payout_percent = models.DecimalField(max_digits=5, decimal_places=2, default=100.00, verbose_name="نسبة أجر كابتن المرتجع من أجر التوصيل %")
    return_trip_min_earnings = models.DecimalField(max_digits=10, decimal_places=2, default=15.00, verbose_name="الحد الأدنى لأجر كابتن المرتجع")

    # Surge Pricing Settings
    is_manual_surge_active = models.BooleanField(default=False, verbose_name="تفعيل ذروة الطوارئ/الطقس يدوياً", help_text="تفعيل فوري لرسوم إضافية للمنطقة بسبب الأمطار أو سوء الأحوال الجوية")
    manual_surge_percent = models.DecimalField(max_digits=5, decimal_places=2, default=20.00, verbose_name="نسبة زيادة ذروة الطقس %")
    is_auto_surge_enabled = models.BooleanField(default=True, verbose_name="تفعيل الذروة التلقائية حسب العرض والطلب")
    auto_surge_percent = models.DecimalField(max_digits=5, decimal_places=2, default=25.00, verbose_name="نسبة زيادة الذروة التلقائية %")
    auto_surge_threshold_ratio = models.DecimalField(max_digits=4, decimal_places=2, default=2.00, verbose_name="معامل عتبة الذروة (الطلبات / الكباتن)", help_text="تتفعل الذروة إذا كان عدد الطلبات الجارية >= ضعف عدد الكباتن المتاحين")
    
    if GIS_AVAILABLE:
        polygon = gis_models.PolygonField(
            srid=4326,
            null=True,
            blank=True,
            verbose_name="مضلع النطاق على الخريطة",
            help_text="انقر على الخريطة لرسم حدود المنطقة، وانقر مرتين لإغلاق المضلع."
        )

    polygon_coordinates = models.JSONField(
        default=list,
        blank=True,
        verbose_name="إحداثيات المضلع (GeoJSON)",
        help_text="يتم توليدها وتحديثها تلقائياً من الخريطة بصيغة [[lat, lng], ...]"
    )
    is_active = models.BooleanField(default=True, verbose_name="مفعلة للتوصيل")
    # F18: Relational reconciliation with deliveries.DeliveryZone
    operational_zone = models.ForeignKey(
        'deliveries.DeliveryZone',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='restaurant_zones',
        verbose_name="نطاق العمليات التشغيلي المرتبط"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "منطقة توصيل"
        verbose_name_plural = "مناطق التوصيل"
        ordering = ['city', 'name']

    def save(self, *args, **kwargs):
        if GIS_AVAILABLE and self.polygon_coordinates and len(self.polygon_coordinates) >= 3:
            try:
                from django.contrib.gis.geos import Polygon
                ring = [(float(pt[1]), float(pt[0])) for pt in self.polygon_coordinates]
                if ring[0] != ring[-1]:
                    ring.append(ring[0])
                self.polygon = Polygon(ring, srid=4326)
            except Exception:
                pass
        elif GIS_AVAILABLE and hasattr(self, 'polygon') and self.polygon:
            try:
                if hasattr(self.polygon, 'coords') and self.polygon.coords:
                    self.polygon_coordinates = [[float(lat), float(lng)] for lng, lat in self.polygon.coords[0]]
            except Exception:
                pass
        super().save(*args, **kwargs)

    @property
    def coordinates_list(self):
        if self.polygon_coordinates:
            return self.polygon_coordinates
        if GIS_AVAILABLE and hasattr(self, 'polygon') and self.polygon:
            try:
                if hasattr(self.polygon, 'coords') and self.polygon.coords:
                    return [[float(lat), float(lng)] for lng, lat in self.polygon.coords[0]]
            except Exception:
                pass
        return []

    def contains_point(self, lat, lng):
        """Checks if a GPS coordinate (lat, lng) falls within this delivery zone."""
        lat = float(lat)
        lng = float(lng)

        # 1. Try PostGIS spatial polygon check if available
        if GIS_AVAILABLE and hasattr(self, 'polygon') and self.polygon:
            try:
                from django.contrib.gis.geos import Point
                point = Point(lng, lat, srid=4326)
                if self.polygon.contains(point):
                    return True
            except Exception:
                pass

        # 2. Fallback to Ray-Casting algorithm on polygon_coordinates GeoJSON list
        coords = self.coordinates_list
        if not coords or len(coords) < 3:
            return False

        n = len(coords)
        inside = False
        p1_lat, p1_lng = coords[0]
        for i in range(1, n + 1):
            p2_lat, p2_lng = coords[i % n]
            if min(p1_lat, p2_lat) < lat <= max(p1_lat, p2_lat):
                if lng <= max(p1_lng, p2_lng):
                    if p1_lat != p2_lat:
                        xinters = (lat - p1_lat) * (p2_lng - p1_lng) / (p2_lat - p1_lat) + p1_lng
                    else:
                        xinters = p1_lng
                    if p1_lng == p2_lng or lng <= xinters:
                        inside = not inside
            p1_lat, p1_lng = p2_lat, p2_lng

        return inside

    def __str__(self):
        curr_code = getattr(self.currency, 'code', str(self.currency))
        return f"{self.city} - {self.name} ({curr_code})"


def get_surge_context(zones=None) -> dict:
    """
    Preload online driver count and active trips per zone in a single batch per request
    (with 30s Redis TTL) so dynamic fee calculation never hits Redis/DB per restaurant.
    """
    from django.core.cache import cache
    from django.db.models import Count
    from apps.deliveries.models import DriverProfile, DeliveryTrip

    online_drivers_count = cache.get("fleet:online_drivers_count")
    if online_drivers_count is None:
        online_drivers_count = DriverProfile.objects.filter(
            is_online=True,
            is_busy=False,
        ).count()
        cache.set("fleet:online_drivers_count", online_drivers_count, 30)

    zone_trips = {}
    if zones:
        zone_ids = list({z.id for z in zones if z is not None})
        missing_ids = []
        for zid in zone_ids:
            val = cache.get(f"zone:{zid}:trips_count")
            if val is None:
                missing_ids.append(zid)
            else:
                zone_trips[zid] = val
        if missing_ids:
            rows = (
                DeliveryTrip.objects.filter(
                    order__delivery_zone_id__in=missing_ids,
                    status__in=[
                        DeliveryTrip.Status.DISPATCHING,
                        DeliveryTrip.Status.OFFERED,
                        DeliveryTrip.Status.ACCEPTED,
                        DeliveryTrip.Status.ARRIVED_AT_STORE,
                    ],
                )
                .values('order__delivery_zone_id')
                .annotate(cnt=Count('id'))
            )
            counts = {r['order__delivery_zone_id']: r['cnt'] for r in rows}
            for zid in missing_ids:
                cnt = counts.get(zid, 0)
                zone_trips[zid] = cnt
                cache.set(f"zone:{zid}:trips_count", cnt, 30)

    return {
        'online_drivers_count': online_drivers_count,
        'zone_trips': zone_trips,
        'h3_cache': {},
    }


def calculate_dynamic_delivery_fee(
    restaurant,
    customer_lat,
    customer_lng,
    *,
    matched_zone=None,
    zone_resolved: bool = False,
    straight_dist=None,
    surge_context: dict | None = None,
):
    """
    Calculates dynamic delivery fee based on:
    - Tiered distance formula: Base Fee + max(0, Driving Distance - Base Km) * Rate/Km
    - Driving Distance = Straight Line (Haversine) * 1.25 (Road Curvature Factor)
    - Matched DeliveryZone based on customer GPS
    - Surge Multiplier (Manual Weather Surge + Automated Demand/Supply Surge)
    - Upper Cap (max_delivery_fee)
    """
    c_lat = float(customer_lat)
    c_lng = float(customer_lng)

    # 1. Calculate distance (fast haversine straight line + road curvature factor, zero sync OSRM)
    if straight_dist is None:
        straight_dist = haversine_distance_km(restaurant.latitude, restaurant.longitude, c_lat, c_lng)
    driving_dist = Decimal(str(round(float(straight_dist) * 1.25, 2)))

    # 2. Resolve DeliveryZone (utilize precomputed match or prefetched cache to prevent N+1 queries)
    if not zone_resolved:
        matched_zone = None
        if hasattr(restaurant, '_prefetched_objects_cache') and 'delivery_zones' in restaurant._prefetched_objects_cache:
            restaurant_zones = [z for z in restaurant.delivery_zones.all() if z.is_active]
        else:
            restaurant_zones = list(restaurant.delivery_zones.filter(is_active=True))

        for zone in restaurant_zones:
            if zone.contains_point(c_lat, c_lng):
                matched_zone = zone
                break

        # Fallback to first active restaurant zone if none matches polygon directly
        if not matched_zone and restaurant_zones:
            matched_zone = restaurant_zones[0]

    base_fee = Decimal(str(matched_zone.base_delivery_fee if matched_zone else restaurant.delivery_fee))
    base_km = Decimal(str(matched_zone.base_distance_km if matched_zone else Decimal('3.00')))
    per_km_fee = Decimal(str(matched_zone.per_km_fee if matched_zone else Decimal('1.50')))
    max_fee = Decimal(str(matched_zone.max_delivery_fee if matched_zone else Decimal('35.00')))

    # 3. Distance-based Tiered Fee
    driving_dist = Decimal(str(driving_dist))
    extra_km = max(Decimal('0.00'), driving_dist - base_km)
    distance_fee = base_fee + (extra_km * per_km_fee)

    # 4. Surge Pricing Evaluation
    surge_percent = Decimal('0.00')
    is_surge = False

    if matched_zone:
        # A. Manual Surge (Weather/Emergency)
        if matched_zone.is_manual_surge_active:
            surge_percent += matched_zone.manual_surge_percent
            is_surge = True

        # B. Automatic Surge (Demand / Supply Imbalance)
        if matched_zone.is_auto_surge_enabled:
            if surge_context is not None:
                active_trips_count = surge_context['zone_trips'].get(matched_zone.id)
                online_drivers_count = surge_context['online_drivers_count']
            else:
                active_trips_count = None
                online_drivers_count = None

            if active_trips_count is None or online_drivers_count is None:
                from django.core.cache import cache
                from apps.deliveries.models import DriverProfile, DeliveryTrip

                if active_trips_count is None:
                    cache_key_ztrips = f"zone:{matched_zone.id}:trips_count"
                    active_trips_count = cache.get(cache_key_ztrips)
                    if active_trips_count is None:
                        active_trips_count = DeliveryTrip.objects.filter(
                            order__delivery_zone=matched_zone,
                            status__in=[
                                DeliveryTrip.Status.DISPATCHING,
                                DeliveryTrip.Status.OFFERED,
                                DeliveryTrip.Status.ACCEPTED,
                                DeliveryTrip.Status.ARRIVED_AT_STORE
                            ]
                        ).count()
                        cache.set(cache_key_ztrips, active_trips_count, 30)
                    if surge_context is not None:
                        surge_context['zone_trips'][matched_zone.id] = active_trips_count

                if online_drivers_count is None:
                    cache_key_odrivers = "fleet:online_drivers_count"
                    online_drivers_count = cache.get(cache_key_odrivers)
                    if online_drivers_count is None:
                        online_drivers_count = DriverProfile.objects.filter(
                            is_online=True,
                            is_busy=False
                        ).count()
                        cache.set(cache_key_odrivers, online_drivers_count, 30)

            threshold = float(matched_zone.auto_surge_threshold_ratio)
            if active_trips_count >= (max(1, online_drivers_count) * threshold):
                surge_percent += matched_zone.auto_surge_percent
                is_surge = True

    # C. Uber H3 Hexagonal Cell Demand Clustering (memoized per request grid)
    try:
        h3_key = (round(c_lat, 3), round(c_lng, 3))
        if surge_context is not None and h3_key in surge_context['h3_cache']:
            h3_res = surge_context['h3_cache'][h3_key]
        else:
            from apps.deliveries.h3_service import evaluate_h3_demand_surge
            h3_res = evaluate_h3_demand_surge(c_lat, c_lng)
            if surge_context is not None:
                surge_context['h3_cache'][h3_key] = h3_res
        if h3_res.get('is_surge') and not is_surge:
            surge_percent += Decimal(str(h3_res.get('surge_percent', 25.0)))
            is_surge = True
    except Exception:
        pass

    # Limit maximum total surge to 100% (+100% max increase)
    surge_percent = min(Decimal('100.00'), surge_percent)
    surge_multiplier = Decimal('1.00') + (surge_percent / Decimal('100.00'))
    
    fee_before_cap = distance_fee * surge_multiplier
    final_fee = min(fee_before_cap, max_fee)
    final_fee = Decimal(str(round(final_fee)))

    return {
        'delivery_fee': final_fee,
        'driving_distance_km': driving_dist,
        'straight_distance_km': Decimal(str(round(straight_dist, 2))),
        'base_fee': base_fee,
        'extra_km_fee': round(extra_km * per_km_fee, 2),
        'surge_percent': surge_percent,
        'is_surge_applied': is_surge,
        'zone': matched_zone
    }


def estimate_required_assistants(total_weight_kg=Decimal('0.000'), total_items_count=0):
    """Estimate number of assistant drivers needed based on Order.evaluate_large_order thresholds."""
    try:
        w = Decimal(str(total_weight_kg or '0.000'))
    except Exception:
        w = Decimal('0.000')
    try:
        cnt = int(total_items_count or 0)
    except Exception:
        cnt = 0
    if w >= Decimal('30.0') or cnt >= 20:
        return 2
    if w >= Decimal('15.0') or cnt >= 10:
        return 1
    return 0


def calculate_order_pricing(
    restaurant,
    customer_lat,
    customer_lng,
    subtotal=Decimal('0.00'),
    platform_coupon_discount=Decimal('0.00'),
    total_weight_kg=Decimal('0.000'),
    total_items_count=0,
    required_assistants=None,
):
    """
    Decoupled pricing engine that computes:
    - Customer delivery fee (with self-funding subsidy & zero-loss guardrail)
    - Multi-driver heavy order fee & expected assistant payout
    - Independent driver payout (never exposed to customers)
    - Platform commission & delivery subsidy (internal economics only)
    - Optional configurable service fee
    - Customer-safe AOV booster subsidy hint
    """
    subtotal = max(Decimal('0.00'), Decimal(str(subtotal or '0.00')))
    platform_coupon_discount = max(Decimal('0.00'), Decimal(str(platform_coupon_discount or '0.00')))
    if required_assistants is not None:
        try:
            req_assistants = max(0, min(3, int(required_assistants)))
        except Exception:
            req_assistants = 0
    else:
        req_assistants = estimate_required_assistants(total_weight_kg, total_items_count)

    fee_info = calculate_dynamic_delivery_fee(restaurant, customer_lat, customer_lng)
    raw_customer_fee = Decimal(str(fee_info['delivery_fee'])).quantize(Decimal('0.01'))
    driving_dist = Decimal(str(fee_info['driving_distance_km']))
    surge_percent = Decimal(str(fee_info['surge_percent']))
    surge_multiplier = Decimal('1.00') + (surge_percent / Decimal('100.00'))
    matched_zone = fee_info['zone']

    # Resolve effective commission rate (store override > own-fleet default > platform default)
    if getattr(restaurant, 'commission_rate', None) is not None:
        comm_rate = Decimal(str(restaurant.commission_rate))
    else:
        from apps.accounts.models import PlatformSetting
        ps = PlatformSetting.get_settings()
        if getattr(restaurant, 'delivery_mode', None) == Restaurant.DeliveryMode.STORE_OWN_FLEET:
            comm_rate = Decimal(str(getattr(ps, 'own_fleet_commission_percent', None) or Decimal('10.00')))
        else:
            comm_rate = Decimal(str(ps.platform_commission_percent or Decimal('15.00')))
    comm_rate = max(Decimal('0.00'), comm_rate)
    estimated_commission = (subtotal * comm_rate / Decimal('100.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

    # Configurable service fee (auto-hidden on client when 0.00)
    svc_fixed = Decimal(str(matched_zone.service_fee_fixed)) if matched_zone else Decimal('0.00')
    svc_pct = Decimal(str(matched_zone.service_fee_percent)) if matched_zone else Decimal('0.00')
    svc_max = Decimal(str(matched_zone.service_fee_max)) if matched_zone else Decimal('15.00')
    raw_service_fee = svc_fixed + (subtotal * svc_pct / Decimal('100.00'))
    if svc_max > Decimal('0.00'):
        service_fee = min(raw_service_fee, svc_max)
    else:
        service_fee = raw_service_fee
    service_fee = service_fee.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

    # Store-managed fleet: zero platform delivery cost/subsidy; commission applies on total bill (subtotal + delivery_fee)
    zone_min_order = Decimal(str(matched_zone.min_order_amount)) if matched_zone else Decimal('0.00')
    zone_min_order = max(Decimal('0.00'), zone_min_order).quantize(Decimal('0.01'))
    store_min_order = Decimal(str(getattr(restaurant, 'min_order_amount', None) or '0.00'))
    effective_min_order = max(zone_min_order, store_min_order).quantize(Decimal('0.01'))
    min_order_remaining = max(Decimal('0.00'), effective_min_order - subtotal).quantize(Decimal('0.01'))
    below_min_order = bool(effective_min_order > Decimal('0.00') and subtotal < effective_min_order)

    if getattr(restaurant, 'delivery_mode', None) == Restaurant.DeliveryMode.STORE_OWN_FLEET:
        min_cust_fee = Decimal(str(matched_zone.customer_min_delivery_fee)) if matched_zone else Decimal('0.00')
        cust_pricing_mode = getattr(restaurant, 'own_fleet_customer_pricing_mode', 'PLATFORM_FORMULA') or 'PLATFORM_FORMULA'
        if cust_pricing_mode == Restaurant.OwnFleetCustomerPricingMode.FIXED:
            store_fixed_fee = Decimal(str(restaurant.delivery_fee or '0.00')).quantize(Decimal('0.01'))
            own_customer_fee = max(min_cust_fee, store_fixed_fee).quantize(Decimal('0.01'))
        else:
            # Platform formula without subsidy, floored at customer_min_delivery_fee
            own_customer_fee = max(min_cust_fee, raw_customer_fee).quantize(Decimal('0.01'))

        # Net platform commission applies on total customer bill (subtotal + delivery_fee)
        commission_base = subtotal + own_customer_fee
        own_commission = (commission_base * comm_rate / Decimal('100.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

        return {
            **fee_info,
            'delivery_fee': own_customer_fee,
            'original_delivery_fee': own_customer_fee,
            'delivery_savings': Decimal('0.00'),
            'service_fee': service_fee,
            'heavy_order_fee': Decimal('0.00'),
            'required_assistants': 0,
            'expected_assistant_payout': Decimal('0.00'),
            'driver_payout': Decimal('0.00'),
            'delivery_subsidy': Decimal('0.00'),
            'estimated_commission': own_commission,
            'commission_rate': comm_rate,
            'platform_coupon_discount': platform_coupon_discount,
            'min_order_amount': effective_min_order,
            'min_order_remaining': min_order_remaining,
            'below_min_order': below_min_order,
            'zone_name': matched_zone.name if matched_zone else '',
            'subsidy_hint': None,
        }

    # Independent driver payout formula
    drv_base = Decimal(str(matched_zone.driver_base_fee)) if matched_zone else Decimal('20.00')
    drv_base_km = Decimal(str(matched_zone.driver_base_distance_km)) if matched_zone else Decimal('3.00')
    drv_per_km = Decimal(str(matched_zone.driver_per_km_fee)) if matched_zone else Decimal('2.50')
    drv_min = Decimal(str(matched_zone.driver_min_earnings)) if matched_zone else Decimal('20.00')
    drv_max = Decimal(str(matched_zone.driver_max_earnings)) if matched_zone else Decimal('45.00')

    drv_extra_km = max(Decimal('0.00'), driving_dist - drv_base_km)
    drv_raw = (drv_base + (drv_extra_km * drv_per_km)) * surge_multiplier
    drv_clamped = max(drv_min, drv_raw)
    if drv_max >= drv_min:
        drv_clamped = min(drv_clamped, drv_max)
    driver_payout = drv_clamped.quantize(Decimal('1'), rounding=ROUND_HALF_UP).quantize(Decimal('0.01'))

    # Multi-driver heavy order fee & expected assistant payout
    assistant_unit = Decimal(str(matched_zone.driver_assistant_fee)) if matched_zone else Decimal('15.00')
    heavy_unit = Decimal(str(matched_zone.heavy_order_fee_per_assistant)) if matched_zone else Decimal('15.00')
    heavy_order_fee = (heavy_unit * Decimal(req_assistants)).quantize(Decimal('0.01'))
    expected_assistant_payout = (assistant_unit * Decimal(req_assistants)).quantize(Decimal('0.01'))
    total_fleet_payout = driver_payout + expected_assistant_payout
    net_fleet_gap = max(Decimal('0.00'), total_fleet_payout - heavy_order_fee)

    # Subsidy & zero-loss guardrail settings (accounts for full fleet payout)
    subsidy_enabled = bool(matched_zone.subsidy_enabled) if matched_zone else True
    subsidy_min_subtotal = Decimal(str(matched_zone.subsidy_min_order_subtotal)) if matched_zone else Decimal('100.00')
    subsidy_share_pct = Decimal(str(matched_zone.subsidy_max_commission_share_percent)) if matched_zone else Decimal('40.00')
    min_cust_fee = Decimal(str(matched_zone.customer_min_delivery_fee)) if matched_zone else Decimal('0.00')
    max_subsidy_cap = Decimal(str(getattr(matched_zone, 'max_subsidy_amount', Decimal('0.00')) or Decimal('0.00'))) if matched_zone else Decimal('0.00')
    protect_coupon = bool(matched_zone.protect_platform_coupon_margin) if matched_zone else True

    # Lowest delivery fee reachable after respecting both customer floor & optional EGP subsidy cap
    effective_min_fee = max(min_cust_fee, net_fleet_gap - max_subsidy_cap) if max_subsidy_cap > Decimal('0.00') else min_cust_fee

    if subsidy_enabled and subtotal >= subsidy_min_subtotal and subtotal > Decimal('0.00'):
        coupon_deduction = platform_coupon_discount if protect_coupon else Decimal('0.00')
        comm_pool = max(Decimal('0.00'), estimated_commission - coupon_deduction)
        raw_max_subsidy = (comm_pool * subsidy_share_pct / Decimal('100.00')).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
        max_subsidy = min(raw_max_subsidy, max_subsidy_cap) if max_subsidy_cap > Decimal('0.00') else raw_max_subsidy
        # Subsidy applies strictly on the gap above customer_min_delivery_fee
        subsidized_fee = max(min_cust_fee, net_fleet_gap - max_subsidy)
        # Never jump above raw_customer_fee on normal orders, unless raw_customer_fee would create a net loss
        raw_covers_fleet = (estimated_commission + raw_customer_fee + service_fee - coupon_deduction) >= net_fleet_gap
        if raw_covers_fleet:
            final_customer_fee = max(effective_min_fee, min(raw_customer_fee, subsidized_fee))
        else:
            final_customer_fee = max(effective_min_fee, subsidized_fee)
    else:
        final_customer_fee = max(min_cust_fee, raw_customer_fee)
        if subtotal > Decimal('0.00') or platform_coupon_discount > Decimal('0.00'):
            net_before_guard = estimated_commission + final_customer_fee + service_fee + heavy_order_fee - platform_coupon_discount
            if net_before_guard < total_fleet_payout:
                net_non_delivery = max(Decimal('0.00'), estimated_commission + service_fee - platform_coupon_discount)
                needed_fee = (net_fleet_gap - net_non_delivery).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
                final_customer_fee = max(min_cust_fee, min(net_fleet_gap, max(final_customer_fee, needed_fee)))

    final_customer_fee = final_customer_fee.quantize(Decimal('0.01'))
    delivery_subsidy = max(Decimal('0.00'), total_fleet_payout - final_customer_fee - heavy_order_fee).quantize(Decimal('0.01'))

    # Customer-safe original fee & savings (never leak driver_payout above customer's fee)
    original_delivery_fee = max(raw_customer_fee, final_customer_fee).quantize(Decimal('0.01'))
    delivery_savings = max(Decimal('0.00'), original_delivery_fee - final_customer_fee).quantize(Decimal('0.01'))

    # Customer-safe AOV booster hint with truthful monotonic thresholds (respects max_subsidy_amount cap)
    subsidy_hint = None
    if subsidy_enabled and subsidy_share_pct > Decimal('0.00') and comm_rate > Decimal('0.00'):
        share_ratio = subsidy_share_pct / Decimal('100.00')
        rate_ratio = comm_rate / Decimal('100.00')
        coupon_drag = platform_coupon_discount if protect_coupon else Decimal('0.00')
        target_floor_fee = effective_min_fee
        needed_subsidy_for_min = max(Decimal('0.00'), net_fleet_gap - target_floor_fee)
        needed_comm_for_min = (needed_subsidy_for_min / share_ratio) + coupon_drag
        free_threshold = max(
            subsidy_min_subtotal,
            Decimal(str(math.ceil(float(needed_comm_for_min / rate_ratio)))),
        ).quantize(Decimal('0.01'))

        # Truthful threshold where subsidized fee actually drops strictly below raw_customer_fee
        needed_subsidy_for_drop = max(Decimal('0.00'), net_fleet_gap - max(target_floor_fee, raw_customer_fee - Decimal('1.00')))
        needed_comm_for_drop = (needed_subsidy_for_drop / share_ratio) + coupon_drag
        discount_start_threshold = max(
            subsidy_min_subtotal,
            Decimal(str(math.ceil(float(needed_comm_for_drop / rate_ratio)))),
        ).quantize(Decimal('0.01'))

        if final_customer_fee <= target_floor_fee:
            label = "حصلت على توصيل مجاني لطلبك" if target_floor_fee == Decimal('0.00') else f"وصلت لأقل رسوم توصيل ({target_floor_fee:.0f} ج.م)"
            subsidy_hint = {
                'unlocked_min_fee': True,
                'is_free_delivery': target_floor_fee == Decimal('0.00'),
                'stage': 'MAX_DISCOUNT',
                'target_subtotal': free_threshold,
                'remaining_amount': Decimal('0.00'),
                'progress_percent': 100,
                'message': label,
            }
        elif final_customer_fee >= raw_customer_fee and subtotal < discount_start_threshold:
            remaining = max(Decimal('0.00'), (discount_start_threshold - subtotal).quantize(Decimal('0.01')))
            progress = int(min(99, max(0, round(float((subtotal / max(Decimal('1.00'), discount_start_threshold)) * Decimal('100'))))))
            subsidy_hint = {
                'unlocked_min_fee': False,
                'is_free_delivery': False,
                'stage': 'UNLOCK_SUBSIDY',
                'target_subtotal': discount_start_threshold,
                'remaining_amount': remaining,
                'progress_percent': progress,
                'message': f"أضف {remaining:.0f} ج.م لبدء تخفيض رسوم التوصيل",
            }
        else:
            remaining = max(Decimal('0.00'), (free_threshold - subtotal).quantize(Decimal('0.01')))
            span = max(Decimal('1.00'), free_threshold - discount_start_threshold)
            progress = int(min(99, max(5, round(float(((subtotal - discount_start_threshold) / span) * Decimal('100'))))))
            target_label = "توصيل مجاني" if target_floor_fee == Decimal('0.00') else f"توصيل بـ {target_floor_fee:.0f} ج.م"
            subsidy_hint = {
                'unlocked_min_fee': False,
                'is_free_delivery': False,
                'stage': 'UNLOCK_FREE',
                'target_subtotal': free_threshold,
                'remaining_amount': remaining,
                'progress_percent': progress,
                'message': f"أضف {remaining:.0f} ج.م للحصول على {target_label}",
            }

    return {
        **fee_info,
        'delivery_fee': final_customer_fee,
        'original_delivery_fee': original_delivery_fee,
        'delivery_savings': delivery_savings,
        'service_fee': service_fee,
        'heavy_order_fee': heavy_order_fee,
        'required_assistants': req_assistants,
        'expected_assistant_payout': expected_assistant_payout,
        'driver_payout': driver_payout,
        'delivery_subsidy': delivery_subsidy,
        'estimated_commission': estimated_commission,
        'commission_rate': comm_rate,
        'platform_coupon_discount': platform_coupon_discount,
        'min_order_amount': zone_min_order,
        'min_order_remaining': min_order_remaining,
        'below_min_order': below_min_order,
        'zone_name': matched_zone.name if matched_zone else '',
        'subsidy_hint': subsidy_hint,
    }



class StoreSector(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(
        max_length=50,
        unique=True,
        verbose_name="كود القسم (Code)",
        help_text="معرّف إنجليزي فريد بحروف كبيرة مثل: RESTAURANT أو PHARMACY"
    )
    name = models.CharField(max_length=100, verbose_name="اسم القسم")
    short_title = models.CharField(max_length=60, blank=True, verbose_name="الاسم المختصر")
    search_placeholder = models.CharField(
        max_length=180,
        blank=True,
        verbose_name="نص البحث التوضيحي",
        help_text="النص الظاهر داخل شريط البحث عند اختيار هذا القسم"
    )
    icon_name = models.CharField(
        max_length=120,
        blank=True,
        default='Store',
        verbose_name="معرّف الأيقونة",
        help_text="يتحدث تلقائياً من منتقي Iconify (مثل solar:shop-bold-duotone) أو اسم أيقونة Lucide"
    )
    icon_svg = models.TextField(
        blank=True,
        default='',
        verbose_name="أيقونة SVG احترافية (Iconify)",
        help_text="اختر أيقونة من مكتبة Iconify أو الصق كود SVG مخصص ليظهر في التطبيق فوراً"
    )
    image_url = models.URLField(max_length=500, blank=True, verbose_name="رابط صورة القسم")
    image = models.ImageField(upload_to='sectors/', null=True, blank=True, verbose_name="صورة القسم (رفع)")
    image_blurhash = models.CharField(max_length=64, blank=True, default='', verbose_name="BlurHash للصورة")
    sort_order = models.PositiveIntegerField(default=0, verbose_name="ترتيب الظهور")
    is_active = models.BooleanField(default=True, verbose_name="مفعل")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "قسم / قطاع"
        verbose_name_plural = "الأقسام والقطاعات"
        ordering = ['sort_order', 'name']

    def save(self, *args, **kwargs):
        if self.code:
            self.code = self.code.strip().upper().replace(' ', '_')
        if not self.short_title:
            self.short_title = self.name
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.code})"


class Restaurant(models.Model):
    class StoreType(models.TextChoices):
        RESTAURANT = 'RESTAURANT', 'مطعم'
        SUPERMARKET = 'SUPERMARKET', 'سوبرماركت / بقالة'
        PHARMACY = 'PHARMACY', 'صيدلية'
        BUTCHERY_VEG = 'BUTCHERY_VEG', 'ملحمة وخضار'
        FLOWERS_GIFTS = 'FLOWERS_GIFTS', 'زهور وهدايا'
        GENERAL_RETAIL = 'GENERAL_RETAIL', 'متاجر تجزئة عامة'

    class DeliveryMode(models.TextChoices):
        PLATFORM_MANAGED = 'PLATFORM_MANAGED', 'أسطول المنصة'
        STORE_OWN_FLEET = 'STORE_OWN_FLEET', 'أسطول المتجر الخاص'

    class OwnFleetCustomerPricingMode(models.TextChoices):
        PLATFORM_FORMULA = 'PLATFORM_FORMULA', 'معادلة المنصة (بدون دعم)'
        FIXED = 'FIXED', 'سعر توصيل ثابت للمتجر'

    class OwnFleetDriverPayoutMode(models.TextChoices):
        SAME_AS_CUSTOMER = 'SAME_AS_CUSTOMER', 'نفس رسوم التوصيل للعميل'
        FIXED = 'FIXED', 'مبلغ ثابت للكابتن'
        PLATFORM_FORMULA = 'PLATFORM_FORMULA', 'معادلة أجر الطيارين بالمنصة'

    class BusinessKind(models.TextChoices):
        COMMERCIAL_STORE = 'COMMERCIAL_STORE', 'محل / متجر تجاري'
        HOME_BASED = 'HOME_BASED', 'مشروع منزلي (عمل من البيت)'

    class ApprovalStatus(models.TextChoices):
        PENDING = 'PENDING', 'بانتظار المراجعة'
        APPROVED = 'APPROVED', 'معتمد ومفعّل'
        REJECTED = 'REJECTED', 'مرفوض'

    class OwnerIdDocumentType(models.TextChoices):
        NATIONAL_ID = 'NATIONAL_ID', 'بطاقة الرقم القومي'
        PASSPORT = 'PASSPORT', 'جواز سفر'
        BIRTH_CERTIFICATE = 'BIRTH_CERTIFICATE', 'شهادة ميلاد'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='owned_restaurants')
    name = models.CharField(max_length=255, verbose_name="اسم المتجر")
    business_kind = models.CharField(
        max_length=25,
        choices=BusinessKind.choices,
        default=BusinessKind.COMMERCIAL_STORE,
        db_index=True,
        verbose_name="نوع النشاط",
    )
    approval_status = models.CharField(
        max_length=20,
        choices=ApprovalStatus.choices,
        default=ApprovalStatus.APPROVED,
        db_index=True,
        verbose_name="حالة الاعتماد",
    )
    rejection_reason = models.TextField(blank=True, default='', verbose_name="سبب الرفض")
    approved_at = models.DateTimeField(null=True, blank=True, verbose_name="تاريخ الاعتماد")
    whatsapp_number = models.CharField(max_length=25, blank=True, default='', verbose_name="رقم الواتساب")
    owner_national_id = models.CharField(max_length=32, blank=True, default='', verbose_name="الرقم القومي / رقم جواز السفر")
    owner_id_document_type = models.CharField(
        max_length=24,
        choices=OwnerIdDocumentType.choices,
        default=OwnerIdDocumentType.NATIONAL_ID,
        verbose_name="نوع إثبات الهوية",
    )
    owner_personal_photo = models.ImageField(
        upload_to='stores/kyc/owner/',
        null=True,
        blank=True,
        verbose_name="صورة شخصية لصاحب النشاط",
    )
    owner_id_document_front = models.ImageField(
        upload_to='stores/kyc/id/',
        null=True,
        blank=True,
        verbose_name="صورة إثبات الهوية (الوجه الأمامي)",
    )
    owner_id_document_back = models.ImageField(
        upload_to='stores/kyc/id/',
        null=True,
        blank=True,
        verbose_name="صورة إثبات الهوية (الوجه الخلفي)",
    )
    storefront_photo = models.ImageField(
        upload_to='stores/kyc/storefront/',
        null=True,
        blank=True,
        verbose_name="صورة واجهة المحل واللافتة",
    )
    interior_photo = models.ImageField(
        upload_to='stores/kyc/interior/',
        null=True,
        blank=True,
        verbose_name="صورة المحل من الداخل / مكان العمل",
    )
    commercial_register_photo = models.ImageField(
        upload_to='stores/kyc/commercial/',
        null=True,
        blank=True,
        verbose_name="صورة السجل التجاري",
    )
    tax_card_photo = models.ImageField(
        upload_to='stores/kyc/tax/',
        null=True,
        blank=True,
        verbose_name="صورة البطاقة الضريبية",
    )
    product_sample_photo_1 = models.ImageField(
        upload_to='stores/kyc/samples/',
        null=True,
        blank=True,
        verbose_name="صورة عينة منتجات (1)",
    )
    product_sample_photo_2 = models.ImageField(
        upload_to='stores/kyc/samples/',
        null=True,
        blank=True,
        verbose_name="صورة عينة منتجات (2)",
    )
    sector = models.ForeignKey(
        StoreSector,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='restaurants',
        verbose_name="القسم / التصنيف (من إدارة الأقسام)"
    )
    store_type = models.CharField(
        max_length=50,
        default=StoreType.RESTAURANT,
        verbose_name="كود نوع المتجر"
    )
    delivery_mode = models.CharField(
        max_length=50,
        choices=DeliveryMode.choices,
        default=DeliveryMode.PLATFORM_MANAGED,
        verbose_name="نظام التوصيل"
    )
    pending_delivery_mode = models.CharField(
        max_length=50,
        choices=DeliveryMode.choices,
        blank=True,
        default='',
        verbose_name="طلب تبديل نظام التوصيل المعلق",
    )
    delivery_mode_request_note = models.CharField(
        max_length=255,
        blank=True,
        default='',
        verbose_name="ملاحظة طلب تبديل نظام التوصيل",
    )
    delivery_mode_requested_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="تاريخ طلب تبديل نظام التوصيل",
    )
    delivery_mode_rejection_reason = models.CharField(
        max_length=255,
        blank=True,
        default='',
        verbose_name="سبب رفض طلب تبديل الأسطول",
    )
    own_fleet_customer_pricing_mode = models.CharField(
        max_length=30,
        choices=OwnFleetCustomerPricingMode.choices,
        default=OwnFleetCustomerPricingMode.PLATFORM_FORMULA,
        verbose_name="تسعير التوصيل للعميل (للأسطول الخاص)",
    )
    own_fleet_driver_payout_mode = models.CharField(
        max_length=30,
        choices=OwnFleetDriverPayoutMode.choices,
        default=OwnFleetDriverPayoutMode.SAME_AS_CUSTOMER,
        verbose_name="تسعير أجر كابتن المتجر الداخلي",
    )
    own_fleet_driver_fixed_payout = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('20.00'),
        verbose_name="أجر كابتن المتجر الثابت (ج.م)",
    )
    slug = models.SlugField(max_length=255, unique=True, blank=True)
    description = models.TextField(blank=True, verbose_name="وصف المتجر")
    logo = models.ImageField(upload_to='restaurants/logos/', null=True, blank=True)
    logo_blurhash = models.CharField(max_length=64, blank=True, default='', verbose_name="BlurHash للشعار")
    cover_image = models.ImageField(upload_to='restaurants/covers/', null=True, blank=True)
    cover_blurhash = models.CharField(max_length=64, blank=True, default='', verbose_name="BlurHash للغلاف")
    
    address_text = models.CharField(max_length=255, verbose_name="العنوان النصي")
    latitude = models.DecimalField(max_digits=9, decimal_places=6)
    longitude = models.DecimalField(max_digits=9, decimal_places=6)
    
    delivery_radius_km = models.FloatField(default=10.0, verbose_name="نصف قطر التوصيل بالكيلومتر")
    currency = models.ForeignKey(
        'payments.Currency',
        on_delete=models.PROTECT,
        related_name='restaurants',
        default='EGP',
        verbose_name="عملة المتجر",
        help_text="العملة المعتمدة لأسعار المتجر"
    )
    min_order_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="الحد الأدنى للطلب")
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=15.00, verbose_name="رسوم التوصيل الأساسية")
    estimated_prep_time_minutes = models.PositiveIntegerField(default=25, verbose_name="متوسط وقت التجهيز والتحضير بالدقائق")
    commission_rate = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name="نسبة عمولة المنصة الخاصة %",
        help_text="اتركه فارغاً لتطبيق النسبة الافتراضية من إعدادات المنصة"
    )
    tax_number = models.CharField(max_length=80, blank=True, default='', verbose_name="الرقم الضريبي للمتجر")
    commercial_register = models.CharField(max_length=80, blank=True, default='', verbose_name="السجل التجاري")
    payout_bank_details = models.CharField(max_length=255, blank=True, default='', verbose_name="بيانات التحويل البنكي / InstaPay للمتجر")
    
    delivery_zones = models.ManyToManyField(
        DeliveryZone,
        related_name='restaurants',
        blank=True,
        verbose_name="مناطق التوصيل المغطاة"
    )

    rating = models.FloatField(default=0.0)
    rating_count = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True, verbose_name="متاح ومفعل")
    is_busy = models.BooleanField(default=False, verbose_name="وضع الذروة / المشغول")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "متجر / شريك"
        verbose_name_plural = "المتاجر والشركاء"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._orig_sector_id = self.sector_id
        self._orig_store_type = self.store_type

    def save(self, *args, **kwargs):
        from core.image_utils import compress_model_images
        sector_changed = self.sector_id != getattr(self, '_orig_sector_id', None)
        store_type_changed = self.store_type != getattr(self, '_orig_store_type', None)

        if self._state.adding:
            if self.sector_id and self.sector:
                self.store_type = self.sector.code
            elif self.store_type:
                matched_sector = StoreSector.objects.filter(code__iexact=self.store_type).first()
                if matched_sector:
                    self.sector = matched_sector
                    self.store_type = matched_sector.code
        else:
            if sector_changed and self.sector_id and self.sector:
                self.store_type = self.sector.code
            elif store_type_changed and self.store_type:
                matched_sector = StoreSector.objects.filter(code__iexact=self.store_type).first()
                if matched_sector:
                    self.sector = matched_sector
                    self.store_type = matched_sector.code
                else:
                    self.sector = None
            elif not self.sector_id and self.store_type:
                matched_sector = StoreSector.objects.filter(code__iexact=self.store_type).first()
                if matched_sector:
                    self.sector = matched_sector

        if not self.slug:
            base_slug = slugify(self.name, allow_unicode=True) or f"restaurant-{uuid.uuid4().hex[:6]}"
            slug = base_slug
            counter = 1
            while Restaurant.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug = f"{base_slug}-{counter}"
                counter += 1
            self.slug = slug
        compress_model_images(
            self,
            [
                ('logo', (400, 400), 78),
                ('cover_image', (1200, 600), 78),
                ('owner_personal_photo', (1200, 1200), 80),
                ('owner_id_document_front', (1400, 1400), 82),
                ('owner_id_document_back', (1400, 1400), 82),
                ('storefront_photo', (1200, 1200), 80),
                ('interior_photo', (1200, 1200), 80),
                ('commercial_register_photo', (1400, 1400), 82),
                ('tax_card_photo', (1400, 1400), 82),
                ('product_sample_photo_1', (1200, 1200), 80),
                ('product_sample_photo_2', (1200, 1200), 80),
            ],
        )
        super().save(*args, **kwargs)
        self._orig_sector_id = self.sector_id
        self._orig_store_type = self.store_type

    def is_within_delivery_range(self, customer_lat, customer_lon):
        dist = haversine_distance_km(self.latitude, self.longitude, customer_lat, customer_lon)
        if hasattr(self, '_prefetched_objects_cache') and 'delivery_zones' in self._prefetched_objects_cache:
            active_zones = [z for z in self.delivery_zones.all() if z.is_active]
        else:
            active_zones = list(self.delivery_zones.filter(is_active=True))

        if active_zones:
            in_zone = any(zone.contains_point(customer_lat, customer_lon) for zone in active_zones)
            return in_zone, dist
        return dist <= self.delivery_radius_km, dist

    @property
    def has_active_delivery_zones(self):
        return self.delivery_zones.filter(is_active=True).exists()

    def is_in_delivery_zones(self, customer_lat, customer_lon):
        active_zones = self.delivery_zones.filter(is_active=True)
        if not active_zones.exists():
            return True
        return any(zone.contains_point(customer_lat, customer_lon) for zone in active_zones)

    def __str__(self):
        curr_code = getattr(self.currency, 'code', str(self.currency))
        return f"{self.name} ({curr_code})"


class OperatingHours(models.Model):
    class Days(models.IntegerChoices):
        MONDAY = 0, 'الإثنين'
        TUESDAY = 1, 'الثلاثاء'
        WEDNESDAY = 2, 'الأربعاء'
        THURSDAY = 3, 'الخميس'
        FRIDAY = 4, 'الجمعة'
        SATURDAY = 5, 'السبت'
        SUNDAY = 6, 'الأحد'

    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name='operating_hours')
    day = models.IntegerField(choices=Days.choices)
    opening_time = models.TimeField()
    closing_time = models.TimeField()
    is_closed = models.BooleanField(default=False)

    class Meta:
        unique_together = ('restaurant', 'day')

    def __str__(self):
        return f"{self.restaurant.name} - {self.get_day_display()}"


class PendingPartnerStore(Restaurant):
    class Meta:
        proxy = True
        verbose_name = 'طلب انضمام متجر / مشروع منزلي'
        verbose_name_plural = 'طلبات انضمام المتاجر والمشاريع'

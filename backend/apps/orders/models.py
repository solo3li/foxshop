from decimal import Decimal
from django.db import models
from django.conf import settings
from apps.restaurants.models import Restaurant
from apps.accounts.models import Address
from apps.menus.models import MenuItem, Modifier
import random
import uuid

class Order(models.Model):
    class Status(models.TextChoices):
        PENDING = 'PENDING', 'بانتظار موافقة المتجر'
        CONFIRMED = 'CONFIRMED', 'تم تأكيد الطلب'
        PREPARING = 'PREPARING', 'قيد التحضير'
        READY_FOR_PICKUP = 'READY_FOR_PICKUP', 'جاهز للاستلام'
        ON_THE_WAY = 'ON_THE_WAY', 'في الطريق مع الكابتن'
        DELIVERED = 'DELIVERED', 'تم التسليم بنجاح'
        CANCELLED = 'CANCELLED', 'تم الإلغاء'

    class PaymentMethod(models.TextChoices):
        COD = 'COD', 'الدفع عند الاستلام (كاش)'
        CARD = 'CARD', 'بطاقة إلكترونية'
        WALLET = 'WALLET', 'المحفظة الإلكترونية'

    class PaymentStatus(models.TextChoices):
        PENDING = 'PENDING', 'معلق'
        PAID = 'PAID', 'مدفوع'
        FAILED = 'FAILED', 'فشل'
        REFUNDED = 'REFUNDED', 'مسترجع'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_number = models.CharField(max_length=20, unique=True, editable=False)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='orders')
    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name='orders')
    delivery_address = models.ForeignKey(Address, on_delete=models.SET_NULL, null=True)
    delivery_address_snapshot = models.JSONField(default=dict, help_text="نسخة محفوظة من العنوان وقت الطلب")
    
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    payment_method = models.CharField(max_length=20, choices=PaymentMethod.choices, default=PaymentMethod.COD)
    payment_status = models.CharField(max_length=20, choices=PaymentStatus.choices, default=PaymentStatus.PENDING)
    
    currency = models.CharField(max_length=10, default='EGP')
    subtotal = models.DecimalField(max_digits=10, decimal_places=2)
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2)
    original_delivery_fee = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        verbose_name="رسوم التوصيل قبل الدعم"
    )
    service_fee = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal('0.00'),
        verbose_name="رسوم الخدمة"
    )
    heavy_order_fee = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal('0.00'),
        verbose_name="رسوم الطلب الكبير / الحمولة الثقيلة"
    )
    driver_payout_amount = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        verbose_name="أجر الكابتن المستقل (داخلي)"
    )
    delivery_subsidy = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal('0.00'),
        verbose_name="دعم التوصيل الممول من المنصة (داخلي)"
    )
    platform_commission_amount = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal('0.00'),
        verbose_name="عمولة المنصة التقديرية على الطلب (داخلي)"
    )
    discount_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    preauth_hold_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="مبلغ الحجز المسبق للوزن المتغير +15%")
    is_weight_confirmed = models.BooleanField(default=False, verbose_name="تم اعتماد الأوزان الفعلية")
    is_settled_with_merchant = models.BooleanField(default=False, verbose_name="تمت تسوية الكاش مع التاجر")
    is_commission_deducted = models.BooleanField(default=False, verbose_name="تم خصم عمولة المنصة")
    vendor_invoice = models.ForeignKey(
        'payments.VendorInvoice',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='orders',
        verbose_name="الفاتورة المحاسبية المرتبطة",
    )

    # Coupon & Promotions Tracking
    coupon = models.ForeignKey(
        'promotions.Coupon',
        null=True, blank=True,
        on_delete=models.SET_NULL,
        related_name='orders',
        verbose_name="كوبون الخصم المستخدم"
    )
    coupon_code = models.CharField(max_length=50, blank=True, verbose_name="كود الكوبون")
    coupon_funded_by = models.CharField(max_length=20, blank=True, verbose_name="الجهة الممولة للخصم")

    # Dynamic Pricing & Zone Audit Fields
    delivery_zone = models.ForeignKey(
        'restaurants.DeliveryZone',
        null=True, blank=True,
        on_delete=models.SET_NULL,
        related_name='orders',
        verbose_name="منطقة التوصيل"
    )
    delivery_distance_km = models.DecimalField(
        max_digits=6, decimal_places=2, default=0.00,
        verbose_name="مسافة التوصيل المقدرة بالكم"
    )
    is_surge_applied = models.BooleanField(
        default=False,
        verbose_name="تم تطبيق رسوم ذروة"
    )
    surge_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=0.00,
        verbose_name="نسبة الذروة المطبقة %"
    )
    
    prep_time_minutes = models.PositiveIntegerField(default=25)
    is_stock_deducted = models.BooleanField(default=False, verbose_name="تم خصم المخزون")
    is_large_order = models.BooleanField(default=False, verbose_name="أوردر كبير (يحتاج فريق توصيل)")
    required_assistants = models.PositiveSmallIntegerField(default=0, verbose_name="عدد المساعدين المطلوب")
    is_platform_overflow = models.BooleanField(default=False, verbose_name="تم تحويله لأسطول ناولني (Hybrid Overflow)")
    store_delivery_otp = models.CharField(max_length=6, blank=True, default='', verbose_name="كود OTP لتسليم أسطول المتجر الخاص")
    customer_notes = models.TextField(blank=True, verbose_name="ملاحظات العميل للمتجر")
    cancellation_reason = models.CharField(max_length=255, blank=True)
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = "طلب"
        verbose_name_plural = "إدارة الطلبات"
        indexes = [
            models.Index(fields=['restaurant', '-created_at']),
            models.Index(fields=['restaurant', 'status', '-created_at']),
            models.Index(fields=['restaurant', 'status', 'payment_method', 'is_settled_with_merchant']),
            models.Index(fields=['status', '-created_at']),
            models.Index(fields=['customer', '-created_at'], name='order_cust_created_idx'),
            models.Index(fields=['customer', 'status', '-created_at'], name='order_cust_stat_crt_idx'),
        ]

    def save(self, *args, **kwargs):
        if not self.order_number:
            self.order_number = f"NWL-{uuid.uuid4().hex[:14].upper()}"
        if not self.store_delivery_otp:
            import secrets as _sec
            self.store_delivery_otp = f"{_sec.randbelow(9000) + 1000}"
        super().save(*args, **kwargs)

    def evaluate_large_order(self, weight_threshold_kg=Decimal('15.0'), items_threshold=10):
        """Auto-classifies order as large if total weight >= 15kg or total item quantity >= 10."""
        total_weight = Decimal('0.0')
        total_qty = 0
        for item in self.items.all():
            qty = int(item.quantity or 1)
            total_qty += qty
            w = item.actual_weight if item.actual_weight is not None else item.requested_weight
            if w is not None:
                total_weight += Decimal(str(w)) * qty
        if total_weight >= weight_threshold_kg or total_qty >= items_threshold:
            suggested = 2 if (total_weight >= Decimal('30.0') or total_qty >= 20) else 1
            if not self.is_large_order or self.required_assistants < suggested:
                self.is_large_order = True
                self.required_assistants = max(self.required_assistants or 0, suggested)
                self.save(update_fields=['is_large_order', 'required_assistants', 'updated_at'])
        return self.is_large_order

    def restore_tracked_stock(self):
        """Atomically and idempotently restore MenuItem stock_quantity when a stock-deducted order is cancelled."""
        if not self.is_stock_deducted:
            return
        from django.db import transaction
        from django.db.models import F

        restored_any = False
        with transaction.atomic():
            locked = Order.objects.select_for_update().get(pk=self.pk)
            if not locked.is_stock_deducted:
                return
            for oi in locked.items.select_related('menu_item'):
                if oi.menu_item_id and oi.menu_item and oi.menu_item.is_stock_tracked:
                    units_used = (
                        Decimal(str(oi.requested_weight))
                        if (oi.is_weighted and oi.requested_weight is not None)
                        else Decimal(str(oi.quantity or 1))
                    )
                    MenuItem.objects.filter(pk=oi.menu_item_id).update(
                        stock_quantity=F('stock_quantity') + units_used
                    )
                    restored_any = True
            Order.objects.filter(pk=self.pk).update(is_stock_deducted=False)
            self.is_stock_deducted = False

        if restored_any:
            try:
                from apps.restaurants.views import invalidate_search_cache
                invalidate_search_cache()
            except Exception:
                pass

    def transition_to(self, new_status, note=""):
        if new_status == self.Status.READY_FOR_PICKUP:
            self.evaluate_large_order()
        old_status = self.status
        self.status = new_status
        self.save(update_fields=['status', 'updated_at'])
        OrderStatusHistory.objects.create(
            order=self,
            status=new_status,
            note=note or f"تغيرت الحالة من {old_status} إلى {new_status}"
        )
        if new_status == self.Status.CANCELLED and old_status != self.Status.CANCELLED:
            self.restore_tracked_stock()
        if new_status == self.Status.DELIVERED:
            try:
                from apps.accounts.verified_archive import record_verified_delivery
                record_verified_delivery(self)
            except Exception:
                pass
        try:
            from apps.notifications.services import publish_centrifugo_event
            payload = {
                'order_id': str(self.id),
                'order_number': self.order_number,
                'status': self.status,
                'status_display': self.get_status_display(),
            }
            publish_centrifugo_event(f"orders:order_{self.id}", "STATUS_CHANGED", payload)
            if self.customer_id:
                publish_centrifugo_event(f"orders:user_{self.customer_id}", "STATUS_CHANGED", payload)
            if self.restaurant_id and getattr(self.restaurant, 'owner_id', None):
                publish_centrifugo_event(f"orders:merchant_{self.restaurant.owner_id}", "STATUS_CHANGED", payload)
            publish_centrifugo_event("supervisor:operations", "ORDER_STATUS_CHANGED", payload)
        except Exception:
            pass

    def __str__(self):
        return f"{self.order_number} ({self.get_status_display()}) - {self.total_amount} {self.currency}"


class OrderItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='items')
    menu_item = models.ForeignKey(MenuItem, on_delete=models.SET_NULL, null=True)
    item_name = models.CharField(max_length=200)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    original_unit_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name="سعر الوحدة قبل الخصم",
    )
    quantity = models.PositiveIntegerField(default=1)
    requested_weight = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True, verbose_name="الوزن المطلوب")
    actual_weight = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True, verbose_name="الوزن الفعلي")
    is_weighted = models.BooleanField(default=False, verbose_name="صنف بالوزن المتغير")
    total_price = models.DecimalField(max_digits=10, decimal_places=2)

    def __str__(self):
        return f"{self.quantity}x {self.item_name}"


class OrderItemModifier(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_item = models.ForeignKey(OrderItem, on_delete=models.CASCADE, related_name='modifiers')
    modifier = models.ForeignKey(Modifier, on_delete=models.SET_NULL, null=True)
    modifier_name = models.CharField(max_length=100)
    price_delta = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)

    def __str__(self):
        return f"+ {self.modifier_name} ({self.price_delta})"


class OrderStatusHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='status_history')
    status = models.CharField(max_length=30, choices=Order.Status.choices, default=Order.Status.PENDING)
    note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"{self.order.order_number} -> {self.status} at {self.created_at}"


class OrderReturn(models.Model):
    class ReturnType(models.TextChoices):
        REFUND_ONLY = 'REFUND_ONLY', 'استرداد مالي بدون إرجاع بضاعة'
        PHYSICAL_RETURN = 'PHYSICAL_RETURN', 'إرجاع فعلي عبر كابتن'

    class Liability(models.TextChoices):
        MERCHANT = 'MERCHANT', 'على حساب المتجر'
        DRIVER = 'DRIVER', 'على حساب الكابتن'
        PLATFORM = 'PLATFORM', 'على حساب المنصة'

    class Status(models.TextChoices):
        PENDING_APPROVAL = 'PENDING_APPROVAL', 'بانتظار اعتماد المشرف'
        APPROVED = 'APPROVED', 'معتمد - بانتظار تعيين كابتن'
        OFFERED = 'OFFERED', 'عرض متاح للكابتن'
        ASSIGNED = 'ASSIGNED', 'تم تعيين كابتن للاستلام'
        PICKED_UP_FROM_CUSTOMER = 'PICKED_UP_FROM_CUSTOMER', 'تم تسليم المرتجع للكابتن'
        RETURNED_TO_STORE = 'RETURNED_TO_STORE', 'تم تسليم المرتجع للمتجر'
        COMPLETED = 'COMPLETED', 'مكتمل وتم رد المبلغ'
        REJECTED = 'REJECTED', 'مرفوض'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='returns')
    ticket = models.ForeignKey(
        'support.SupportTicket',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='return_requests',
    )
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='order_returns',
    )
    restaurant = models.ForeignKey(
        Restaurant,
        on_delete=models.CASCADE,
        related_name='order_returns',
    )
    driver = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='assigned_returns',
    )
    return_type = models.CharField(
        max_length=25,
        choices=ReturnType.choices,
        default=ReturnType.REFUND_ONLY,
    )
    liability = models.CharField(
        max_length=20,
        choices=Liability.choices,
        default=Liability.PLATFORM,
    )
    status = models.CharField(
        max_length=30,
        choices=Status.choices,
        default=Status.PENDING_APPROVAL,
    )
    refund_amount = models.DecimalField(max_digits=10, decimal_places=2)
    driver_earnings = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    offered_at = models.DateTimeField(null=True, blank=True)
    reason = models.TextField(blank=True)

    # OTP shown to the Driver; Customer enters it in Customer App to confirm handover
    return_pickup_otp = models.CharField(max_length=6, blank=True)
    # OTP shown to the Merchant; Driver enters it when returning items to the store
    return_store_otp = models.CharField(max_length=6, blank=True)

    pickup_photo = models.ImageField(upload_to='orders/return_pickups/', null=True, blank=True)
    store_dropoff_photo = models.ImageField(upload_to='orders/return_dropoffs/', null=True, blank=True)

    is_refund_executed = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='created_returns',
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='approved_returns',
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    picked_up_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['driver', 'status']),
            models.Index(fields=['order', 'status']),
            models.Index(fields=['-created_at']),
        ]

    def save(self, *args, **kwargs):
        import random
        from core.image_utils import compress_model_images
        if not self.return_pickup_otp:
            self.return_pickup_otp = str(random.randint(1000, 9999))
        if not self.return_store_otp:
            self.return_store_otp = str(random.randint(1000, 9999))
        compress_model_images(self, [('pickup_photo', (1000, 1000), 75), ('store_dropoff_photo', (1000, 1000), 75)])
        super().save(*args, **kwargs)

    def execute_refund(self):
        """
        Idempotently credit refund_amount to customer's Wallet and deduct from liable party.
        Must be called inside transaction.atomic().
        """
        from decimal import Decimal
        from django.utils import timezone
        from apps.payments.models import Wallet, Transaction

        if self.is_refund_executed:
            return False

        amt = Decimal(str(self.refund_amount or '0.00'))
        if amt <= Decimal('0.00'):
            self.is_refund_executed = True
            self.save(update_fields=['is_refund_executed'])
            return True

        currency = getattr(self.order, 'currency', None) or 'EGP'
        cust_wallet, _ = Wallet.objects.select_for_update().get_or_create(
            user=self.customer,
            defaults={'currency': currency, 'balance': Decimal('0.00')},
        )
        cust_wallet.balance = Decimal(str(cust_wallet.balance)) + amt
        cust_wallet.save(update_fields=['balance', 'updated_at'])
        Transaction.objects.create(
            wallet=cust_wallet,
            amount=amt,
            transaction_type=Transaction.Types.REFUND,
            reference_id=f"RET-{str(self.id)[:8].upper()}",
            description=f"استرداد مرتجع للطلب #{self.order.order_number}",
        )

        # Deduct from liable party if MERCHANT or DRIVER
        liable_user = None
        if self.liability == self.Liability.MERCHANT and self.restaurant and self.restaurant.owner_id:
            liable_user = self.restaurant.owner
        elif self.liability == self.Liability.DRIVER:
            liable_user = self.driver or (getattr(getattr(self.order, 'delivery_trip', None), 'driver', None))

        if liable_user is not None:
            liable_wallet, _ = Wallet.objects.select_for_update().get_or_create(
                user=liable_user,
                defaults={'currency': currency, 'balance': Decimal('0.00')},
            )
            liable_wallet.balance = Decimal(str(liable_wallet.balance)) - amt
            liable_wallet.save(update_fields=['balance', 'updated_at'])
            Transaction.objects.create(
                wallet=liable_wallet,
                amount=-amt,
                transaction_type=Transaction.Types.PAYOUT,
                reference_id=f"RETLIAB-{str(self.id)[:8].upper()}",
                description=f"خصم تسوية مرتجع الطلب #{self.order.order_number}",
            )

        self.is_refund_executed = True
        if not self.completed_at:
            self.completed_at = timezone.now()
        self.save(update_fields=['is_refund_executed', 'completed_at'])
        return True

    def __str__(self):
        return f"Return {self.order.order_number} ({self.get_status_display()})"


class OrderReturnAssistant(models.Model):
    class Status(models.TextChoices):
        ACCEPTED = 'ACCEPTED', 'قبل المساعدة ومتجه للعميل'
        ARRIVED_AT_CUSTOMER = 'ARRIVED_AT_CUSTOMER', 'وصل إلى العميل'
        PICKED_UP_FROM_CUSTOMER = 'PICKED_UP_FROM_CUSTOMER', 'استلم جزئه من العميل ومتجه للمتجر'
        COMPLETED = 'COMPLETED', 'تم تسليم جزئه للمتجر'
        CANCELLED = 'CANCELLED', 'ملغي'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_return = models.ForeignKey(OrderReturn, on_delete=models.CASCADE, related_name='assistants', verbose_name="طلب الإرجاع")
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='return_assistant_assignments', verbose_name="الكابتن المساعد")
    status = models.CharField(max_length=30, choices=Status.choices, default=Status.ACCEPTED, verbose_name="حالة المساعد")
    assistant_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, verbose_name="أجر المساعد")
    accepted_at = models.DateTimeField(auto_now_add=True)
    picked_up_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ('order_return', 'driver')
        ordering = ['accepted_at']
        verbose_name = "مساعد رحلة إرجاع"
        verbose_name_plural = "مساعدو رحلات الإرجاع"

    def mark_completed(self):
        from decimal import Decimal
        from django.utils import timezone
        if self.status == self.Status.COMPLETED:
            return
        self.status = self.Status.COMPLETED
        self.completed_at = timezone.now()
        self.save(update_fields=['status', 'completed_at'])

        if self.driver and hasattr(self.driver, 'driver_profile'):
            profile = self.driver.driver_profile
            profile.is_busy = False
            profile.total_delivered_orders += 1
            profile.save(update_fields=['is_busy', 'total_delivered_orders'])

        from apps.deliveries.models import resolve_zone_assistant_fee
        fee = Decimal(str(self.assistant_fee or '0.00'))
        if fee <= Decimal('0.00'):
            fee = resolve_zone_assistant_fee(self.order_return.order)
        if self.driver and fee > Decimal('0.00'):
            from apps.payments.models import Wallet, Transaction
            ref_id = f"RETASST-{str(self.id)[:8].upper()}"
            if not Transaction.objects.filter(reference_id=ref_id).exists():
                wallet, _ = Wallet.objects.select_for_update().get_or_create(
                    user=self.driver,
                    defaults={'currency': getattr(self.order_return.order, 'currency', 'EGP') or 'EGP', 'balance': Decimal('0.00')},
                )
                wallet.balance = Decimal(str(wallet.balance)) + fee
                wallet.save(update_fields=['balance', 'updated_at'])
                Transaction.objects.create(
                    wallet=wallet,
                    amount=fee,
                    transaction_type=Transaction.Types.TOPUP,
                    reference_id=ref_id,
                    description=f"أجر مساعدة إرجاع الطلب #{self.order_return.order.order_number}",
                )

    def __str__(self):
        return f"مساعد إرجاع {self.driver.username} على {self.order_return.order.order_number}"

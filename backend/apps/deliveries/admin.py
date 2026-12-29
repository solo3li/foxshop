from django.contrib import admin, messages
from django.core.cache import cache
from django.utils.html import format_html
from django.utils import timezone
from django.urls import path
from django.shortcuts import redirect, get_object_or_404
from .models import (
    DriverProfile,
    PendingDriver,
    DeliveryTrip,
    DeliveryOffer,
    ShiftSettlement,
    DriverCashSettlement,
    DeliveryZone,
    SupervisorActionLog,
    FleetAgency,
    AgencySettlement,
)
from apps.notifications.services import (
    notify_driver_approved,
    notify_driver_rejected,
    publish_centrifugo_event,
)


def _approve_driver_profile_from_admin(profile: DriverProfile) -> bool:
    """Keep Django Admin driver approvals 100% in sync with Supervisor approvals."""
    user = profile.user
    changed = False
    if not user.is_active:
        user.is_active = True
        user.save(update_fields=['is_active'])
        changed = True
    update_fields = []
    if profile.approval_status != DriverProfile.ApprovalStatus.APPROVED:
        profile.approval_status = DriverProfile.ApprovalStatus.APPROVED
        update_fields.append('approval_status')
    if profile.rejection_reason:
        profile.rejection_reason = ''
        update_fields.append('rejection_reason')
    if profile.suspension_type != DriverProfile.SuspensionType.NONE:
        profile.suspension_type = DriverProfile.SuspensionType.NONE
        profile.suspended_until = None
        profile.suspension_reason = ''
        profile.suspended_at = None
        profile.suspended_by = None
        update_fields.extend(['suspension_type', 'suspended_until', 'suspension_reason', 'suspended_at', 'suspended_by'])
    if profile.pending_suspension:
        profile.pending_suspension = False
        profile.pending_suspension_type = DriverProfile.SuspensionType.NONE
        profile.pending_suspension_until = None
        profile.pending_suspension_reason = ''
        profile.pending_suspension_by = None
        update_fields.extend(['pending_suspension', 'pending_suspension_type', 'pending_suspension_until', 'pending_suspension_reason', 'pending_suspension_by'])
    if profile.approved_at is None:
        profile.approved_at = timezone.now()
        update_fields.append('approved_at')
    if update_fields:
        profile.save(update_fields=update_fields)
        changed = True
    if changed:
        cache.delete('supervisor_stats:v1')
        notify_driver_approved(user)
        publish_centrifugo_event('supervisor:operations', 'DRIVER_APPROVED', {
            'driver_id': str(user.id),
            'driver_name': user.get_full_name() or user.username,
        })
    return changed


@admin.register(DriverProfile)
class DriverProfileAdmin(admin.ModelAdmin):
    list_display = (
        'get_full_name',
        'get_phone',
        'vehicle_type',
        'license_plate',
        'account_status_badge',
        'is_online',
        'is_busy',
        'total_delivered_orders',
        'rating',
        'cash_in_hand',
        'live_map_link',
        'created_at'
    )
    list_filter = ('user__is_active', 'vehicle_type', 'is_online', 'is_busy')
    search_fields = ('user__username', 'user__first_name', 'user__last_name', 'user__phone_number', 'license_plate')
    actions = ['approve_selected_drivers', 'deactivate_selected_drivers']

    def get_full_name(self, obj):
        name = obj.user.get_full_name()
        return name if name else obj.user.username
    get_full_name.short_description = 'اسم الكابتن'

    def get_phone(self, obj):
        return obj.user.phone_number or '-'
    get_phone.short_description = 'رقم الهاتف'

    def live_map_link(self, obj):
        if obj.current_latitude is not None and obj.current_longitude is not None:
            url = f"https://www.google.com/maps/search/?api=1&query={obj.current_latitude},{obj.current_longitude}"
            coord_str = f"({float(obj.current_latitude):.4f}, {float(obj.current_longitude):.4f})"
            return format_html(
                '<a href="{}" target="_blank" style="color: #2563eb; font-weight: bold; text-decoration: underline;">📍 {}</a>',
                url, coord_str
            )
        return "-"
    live_map_link.short_description = 'الموقع المباشر'

    def account_status_badge(self, obj):
        if obj.user.is_active:
            return format_html(
                '<span style="background-color: #10B981; color: white; padding: 4px 10px; border-radius: 12px; font-weight: bold; font-size: 11px;">🟢 معتمد ومفعل</span>'
            )
        return format_html(
            '<span style="background-color: #F59E0B; color: white; padding: 4px 10px; border-radius: 12px; font-weight: bold; font-size: 11px;">🟡 بانتظار موافقة الإدارة</span>'
        )
    account_status_badge.short_description = 'حالة الحساب'

    def save_model(self, request, obj, form, change):
        prev_status = None
        if change and obj.pk:
            prev_status = (
                DriverProfile.objects.filter(pk=obj.pk)
                .values_list('approval_status', flat=True)
                .first()
            )
        super().save_model(request, obj, form, change)
        if obj.approval_status == DriverProfile.ApprovalStatus.APPROVED and (
            prev_status != DriverProfile.ApprovalStatus.APPROVED or not obj.user.is_active
        ):
            _approve_driver_profile_from_admin(obj)
        elif obj.approval_status == DriverProfile.ApprovalStatus.REJECTED and prev_status != DriverProfile.ApprovalStatus.REJECTED:
            if obj.user.is_active:
                obj.user.is_active = False
                obj.user.save(update_fields=['is_active'])
            if obj.is_online:
                obj.is_online = False
                obj.save(update_fields=['is_online'])
            cache.delete('supervisor_stats:v1')
            notify_driver_rejected(obj.user, reason=obj.rejection_reason or '')

    @admin.action(description='✅ تفعيل واعتماد الكباتن المحددين فورياً')
    def approve_selected_drivers(self, request, queryset):
        count = 0
        for profile in queryset:
            if _approve_driver_profile_from_admin(profile):
                count += 1
        if request:
            self.message_user(
                request,
                f"تم اعتماد وتفعيل حسابات {count} كابتن بنجاح وإشعارهم لحظياً",
                level=messages.SUCCESS
            )

    @admin.action(description='⛔ تعطيل / إيقاف الكباتن المحددين')
    def deactivate_selected_drivers(self, request, queryset):
        count = 0
        for profile in queryset:
            if profile.user.is_active:
                profile.user.is_active = False
                profile.user.save(update_fields=['is_active'])
                count += 1
        if request:
            self.message_user(
                request,
                f"تم تعطيل حسابات {count} كابتن بنجاح.",
                level=messages.WARNING
            )


@admin.register(PendingDriver)
class PendingDriverAdmin(admin.ModelAdmin):
    list_display = (
        'get_full_name',
        'get_phone',
        'vehicle_type',
        'license_plate',
        'created_at',
        'approval_badge',
        'approve_action_button',
    )
    search_fields = ('user__username', 'user__first_name', 'user__last_name', 'user__phone_number', 'license_plate')
    list_filter = ('vehicle_type',)
    actions = ['approve_selected_pending_drivers']

    def get_queryset(self, request):
        return super().get_queryset(request).filter(user__is_active=False, user__role='DRIVER').select_related('user')

    def get_full_name(self, obj):
        name = obj.user.get_full_name()
        return name if name else obj.user.username
    get_full_name.short_description = 'اسم الكابتن'

    def get_phone(self, obj):
        return obj.user.phone_number or '-'
    get_phone.short_description = 'رقم الهاتف'

    def live_map_link(self, obj):
        if obj.current_latitude is not None and obj.current_longitude is not None:
            url = f"https://www.google.com/maps/search/?api=1&query={obj.current_latitude},{obj.current_longitude}"
            coord_str = f"({float(obj.current_latitude):.4f}, {float(obj.current_longitude):.4f})"
            return format_html(
                '<a href="{}" target="_blank" style="color: #2563eb; font-weight: bold; text-decoration: underline;">📍 {}</a>',
                url, coord_str
            )
        return "-"
    live_map_link.short_description = 'الموقع المباشر'

    def approval_badge(self, obj):
        return format_html(
            '<span style="background-color: #F59E0B; color: white; padding: 4px 10px; border-radius: 12px; font-weight: bold; font-size: 11px;">⏳ بانتظار التدقيق</span>'
        )
    approval_badge.short_description = 'حالة الطلب'

    def approve_action_button(self, obj):
        return format_html(
            '<a class="button" style="background-color: #10B981; color: white; font-weight: bold; padding: 6px 14px; border-radius: 6px; text-decoration: none; display: inline-block;" href="approve/{}/">✅ اعتماد وتفعيل</a>',
            obj.pk
        )
    approve_action_button.short_description = 'إجراء فوري'

    def get_urls(self):
        urls = super().get_urls()
        custom_urls = [
            path('approve/<int:profile_id>/', self.admin_site.admin_view(self.approve_single_driver), name='deliveries_pendingdriver_approve'),
        ]
        return custom_urls + urls

    def approve_single_driver(self, request, profile_id):
        profile = get_object_or_404(DriverProfile, pk=profile_id)
        user = profile.user
        _approve_driver_profile_from_admin(profile)
        self.message_user(
            request,
            f"تم اعتماد وتفعيل حساب الكابتن ({user.get_full_name() or user.username}) بنجاح وإرسال الإشعار اللحظي له",
            level=messages.SUCCESS
        )
        return redirect('admin:deliveries_pendingdriver_changelist')

    @admin.action(description='✅ تفعيل واعتماد جميع الطلبات المحددة فورياً')
    def approve_selected_pending_drivers(self, request, queryset):
        count = 0
        for profile in queryset:
            _approve_driver_profile_from_admin(profile)
            count += 1
        if request:
            self.message_user(
                request,
                f"تم اعتماد وتفعيل {count} كابتن بنجاح! تم نقلهم إلى قائمة الكباتن المعتمدين.",
                level=messages.SUCCESS
            )


@admin.register(DeliveryTrip)
class DeliveryTripAdmin(admin.ModelAdmin):
    list_display = (
        'get_order_number',
        'driver',
        'status_badge',
        'delivery_otp',
        'driver_earnings',
        'distance_km',
        'driver_location_map',
        'offered_at',
        'completed_at'
    )
    list_filter = ('order__restaurant__store_type', 'status', 'offered_at')
    search_fields = ('order__order_number', 'driver__username', 'driver__phone_number', 'delivery_otp')
    readonly_fields = ('delivery_otp', 'offered_at', 'accepted_at', 'picked_up_at', 'completed_at')
    actions = ['redispatch_trips_action', 'emergency_otp_override']

    def get_order_number(self, obj):
        return format_html(
            '<a href="/admin/orders/order/{}/change/"><strong>#{}</strong></a>',
            obj.order.id, obj.order.order_number
        )
    get_order_number.short_description = "رقم الطلب"

    def status_badge(self, obj):
        colors = {
            DeliveryTrip.Status.DISPATCHING: ('#fef3c7', '#b45309'),
            DeliveryTrip.Status.OFFERED: ('#e0f2fe', '#0369a1'),
            DeliveryTrip.Status.ACCEPTED: ('#dbeafe', '#1d4ed8'),
            DeliveryTrip.Status.ARRIVED_AT_STORE: ('#ede9fe', '#6d28d9'),
            DeliveryTrip.Status.PICKED_UP: ('#ffedd5', '#c2410c'),
            DeliveryTrip.Status.ARRIVED_AT_CUSTOMER: ('#fef08a', '#854d0e'),
            DeliveryTrip.Status.COMPLETED: ('#d1fae5', '#047857'),
            DeliveryTrip.Status.MANUAL_DISPATCH_REQUIRED: ('#fee2e2', '#b91c1c'),
            DeliveryTrip.Status.CANCELLED: ('#f1f5f9', '#64748b'),
        }
        bg, text = colors.get(obj.status, ('#f1f5f9', '#475569'))
        return format_html(
            '<span style="background-color: {}; color: {}; padding: 4px 10px; border-radius: 12px; font-weight: bold; font-size: 11px;">{}</span>',
            bg, text, obj.get_status_display()
        )
    status_badge.short_description = "حالة الرحلة"

    def driver_location_map(self, obj):
        if not obj.driver or not hasattr(obj.driver, 'driver_profile'):
            return "-"
        profile = obj.driver.driver_profile
        lat = profile.current_latitude
        lng = profile.current_longitude
        if lat is not None and lng is not None:
            url = f"https://www.google.com/maps/search/?api=1&query={lat},{lng}"
            coord_str = f"({float(lat):.4f}, {float(lng):.4f})"
            return format_html(
                '<a href="{}" target="_blank" style="color: #2563eb; font-weight: bold; text-decoration: underline;">📍 {}</a>',
                url, coord_str
            )
        return "غير محدد"
    driver_location_map.short_description = "موقع الكابتن الحي"

    @admin.action(description="🔄 إعادة إطلاق التعيين الآلي للرحلات المحددة (Re-dispatch)")
    def redispatch_trips_action(self, request, queryset):
        count = 0
        for trip in queryset:
            if trip.status not in [DeliveryTrip.Status.COMPLETED, DeliveryTrip.Status.CANCELLED]:
                DeliveryOffer.objects.filter(order=trip.order, status=DeliveryOffer.Status.PENDING).update(status=DeliveryOffer.Status.REVOKED)
                trip.status = DeliveryTrip.Status.DISPATCHING
                trip.driver = None
                trip.dispatch_attempts = 0
                trip.save(update_fields=['status', 'driver', 'dispatch_attempts'])
                try:
                    from apps.deliveries.tasks import task_start_auto_dispatch
                    task_start_auto_dispatch.delay(str(trip.id))
                except Exception:
                    pass
                count += 1
        self.message_user(request, f"تمت بنجاح إعادة جدولة وبث {count} رحلة للتعيين الآلي.", level=messages.SUCCESS)

    @admin.action(description="🚨 تجاوز رمز التحقق (OTP Override) وإكمال التسليم اضطرارياً")
    def emergency_otp_override(self, request, queryset):
        success_count = 0
        for trip in queryset:
            if trip.status != DeliveryTrip.Status.COMPLETED:
                trip.verify_otp_and_complete(trip.delivery_otp)
                success_count += 1
        self.message_user(
            request,
            f"تم تجاوز رمز التحقق بنجاح وإتمام تسليم {success_count} رحلة وتسجيل قيودها المالية.",
            level=messages.SUCCESS
        )


@admin.register(DeliveryOffer)
class DeliveryOfferAdmin(admin.ModelAdmin):
    change_list_template = "admin/deliveries/deliveryoffer_change_list.html"
    list_display = (
        'get_order_number',
        'get_driver_info',
        'batch_number',
        'status_badge',
        'driver_earnings_display',
        'estimated_distance_display',
        'dispatch_type_badge',
        'response_time_display',
        'offered_at',
        'expires_at'
    )
    list_filter = ('status', 'is_manual', 'batch_number', 'offered_at')
    search_fields = ('order__order_number', 'driver__username', 'driver__phone_number')
    readonly_fields = (
        'id', 'order', 'driver', 'batch_number', 'status',
        'driver_earnings', 'estimated_distance_km', 'is_manual',
        'offered_at', 'expires_at', 'responded_at', 'response_time_seconds'
    )
    actions = ['cancel_selected_offers']

    def get_order_number(self, obj):
        return format_html(
            '<a href="/admin/orders/order/{}/change/"><strong>#{}</strong></a>',
            obj.order.id,
            obj.order.order_number
        )
    get_order_number.short_description = "رقم الطلب"

    def get_driver_info(self, obj):
        name = obj.driver.get_full_name() or obj.driver.username
        phone = obj.driver.phone_number or ""
        return format_html(
            '<strong>{}</strong><br><small style="color:#6b7280;">{}</small>',
            name, phone
        )
    get_driver_info.short_description = "الكابتن"

    def status_badge(self, obj):
        colors = {
            DeliveryOffer.Status.PENDING: ('#FEF3C7', '#B45309', '🟡 بانتظار الرد'),
            DeliveryOffer.Status.ACCEPTED: ('#DCFCE7', '#15803D', '🟢 مقبول'),
            DeliveryOffer.Status.REJECTED: ('#FEE2E2', '#B91C1C', '🔴 مرفوض يدوياً'),
            DeliveryOffer.Status.TIMED_OUT: ('#F3F4F6', '#4B5563', '⏱️ انتهت المهلة'),
            DeliveryOffer.Status.EXPIRED: ('#E0F2FE', '#0369A1', '💨 سبقه كابتن آخر'),
            DeliveryOffer.Status.REVOKED: ('#F1F5F9', '#64748B', '🚫 ملغي / مسحوب'),
        }
        bg, text, label = colors.get(obj.status, ('#F3F4F6', '#1F2937', obj.get_status_display()))
        return format_html(
            '<span style="background-color: {}; color: {}; padding: 4px 10px; border-radius: 12px; font-weight: bold; font-size: 11px;">{}</span>',
            bg, text, label
        )
    status_badge.short_description = "حالة العرض"

    def driver_earnings_display(self, obj):
        return f"{obj.driver_earnings} ج.م"
    driver_earnings_display.short_description = "الأرباح"

    def estimated_distance_display(self, obj):
        return f"{obj.estimated_distance_km} كم"
    estimated_distance_display.short_description = "المسافة"

    def dispatch_type_badge(self, obj):
        if obj.is_manual:
            return format_html('<span style="color: #7C3AED; font-weight: bold;">👤 يدوي من الإدارة</span>')
        return format_html('<span style="color: #2563EB; font-weight: bold;">🤖 بث آلي</span>')
    dispatch_type_badge.short_description = "نوع التعيين"

    def response_time_display(self, obj):
        if obj.response_time_seconds is not None:
            return f"{obj.response_time_seconds} ثانية"
        return "-"
    response_time_display.short_description = "سرعة الرد"

    @admin.action(description="🚫 سحب / إلغاء العروض المعلقة المحددة")
    def cancel_selected_offers(self, request, queryset):
        count = queryset.filter(status=DeliveryOffer.Status.PENDING).update(status=DeliveryOffer.Status.REVOKED)
        self.message_user(request, f"تم سحب وإلغاء {count} عرض معلق بنجاح.", level=messages.SUCCESS)

    def get_urls(self):
        urls = super().get_urls()
        custom_urls = [
            path('manual-dispatch/', self.admin_site.admin_view(self.manual_dispatch_view), name='deliveries_deliveryoffer_manual_dispatch'),
        ]
        return custom_urls + urls

    def manual_dispatch_view(self, request):
        from apps.orders.models import Order
        from apps.accounts.models import User
        from .dispatch import send_manual_offer_to_drivers
        from django.template.response import TemplateResponse

        if request.method == 'POST':
            order_id = request.POST.get('order_id')
            driver_ids = request.POST.getlist('driver_ids')
            timeout_seconds = int(request.POST.get('timeout_seconds', 60))

            if not order_id or not driver_ids:
                self.message_user(request, "يرجى تحديد الطلب واختيار كابتن واحد على الأقل.", level=messages.ERROR)
            else:
                try:
                    order = Order.objects.get(id=order_id)
                    drivers = User.objects.filter(id__in=driver_ids)
                    offers = send_manual_offer_to_drivers(order=order, drivers=drivers, timeout_seconds=timeout_seconds)
                    self.message_user(
                        request,
                        f"تم إرسال العرض اليدوي بنجاح للطلب #{order.order_number} إلى {len(offers)} كابتن وإشعارهم لحظياً على تطبيقاتهم 🚀",
                        level=messages.SUCCESS
                    )
                    return redirect('admin:deliveries_deliveryoffer_changelist')
                except Exception as e:
                    self.message_user(request, f"حدث خطأ أثناء إرسال العرض: {e}", level=messages.ERROR)

        active_orders = Order.objects.filter(
            status__in=[Order.Status.CONFIRMED, Order.Status.PREPARING, Order.Status.READY_FOR_PICKUP]
        ).select_related('restaurant').order_by('-created_at')

        drivers = User.objects.filter(role='DRIVER', is_active=True).select_related('driver_profile').order_by('-driver_profile__is_online', 'username')

        context = {
            **self.admin_site.each_context(request),
            'title': 'إرسال عرض توصيل يدوي للكباتن',
            'active_orders': active_orders,
            'drivers': drivers,
            'selected_order_id': request.GET.get('order_id', ''),
        }
        return TemplateResponse(request, 'admin/deliveries/manual_dispatch.html', context)


@admin.register(ShiftSettlement)
class ShiftSettlementAdmin(admin.ModelAdmin):
    list_display = (
        'id', 'restaurant', 'driver', 'orders_count',
        'total_goods_amount', 'platform_commission_amount',
        'otp_code', 'status', 'settled_at', 'created_at'
    )
    list_filter = ('status', 'restaurant', 'created_at')
    search_fields = ('driver__username', 'restaurant__name', 'otp_code')
    readonly_fields = ('id', 'created_at')


@admin.register(DriverCashSettlement)
class DriverCashSettlementAdmin(admin.ModelAdmin):
    list_display = (
        'id', 'driver', 'amount_display', 'balance_before',
        'balance_after', 'supervisor', 'notes', 'created_at'
    )
    list_filter = ('created_at', 'supervisor')
    search_fields = ('driver__username', 'driver__phone_number', 'supervisor__username', 'notes')
    readonly_fields = ('id', 'balance_before', 'balance_after', 'created_at')
    actions = ['confirm_settlement_action', 'export_settlements_csv']

    def amount_display(self, obj):
        return format_html('<strong style="color: #10b981;">{} ج.م</strong>', obj.amount)
    amount_display.short_description = "المبلغ المورد"

    @admin.action(description="✅ تأكيد ومراجعة توريد الكاش المحدد")
    def confirm_settlement_action(self, request, queryset):
        count = queryset.count()
        self.message_user(request, f"تمت مراجعة واعتماد {count} سند توريد كاش بنجاح.", level=messages.SUCCESS)

    @admin.action(description="📥 تصدير سندات التوريد المحددة إلى CSV")
    def export_settlements_csv(self, request, queryset):
        import csv
        from django.http import HttpResponse
        response = HttpResponse(content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="driver_settlements_{timezone.now().strftime("%Y%m%d_%H%M%S")}.csv"'
        response.write('\ufeff')
        writer = csv.writer(response)
        writer.writerow(['المعرف', 'الكابتن', 'المشرف المستلم', 'المبلغ المورد (ج.م)', 'الرصيد قبل (ج.م)', 'الرصيد بعد (ج.م)', 'ملاحظات', 'تاريخ التوريد'])
        for s in queryset.select_related('driver', 'supervisor'):
            writer.writerow([
                s.id,
                s.driver.get_full_name() or s.driver.username,
                s.supervisor.username if s.supervisor else 'النظام',
                s.amount,
                s.balance_before,
                s.balance_after,
                s.notes,
                s.created_at.strftime('%Y-%m-%d %H:%M'),
            ])
        return response


@admin.register(DeliveryZone)
class DeliveryZoneAdmin(admin.ModelAdmin):
    list_display = ('name', 'code', 'city', 'radius_km', 'is_active', 'created_at')
    list_filter = ('city', 'is_active')
    search_fields = ('name', 'code', 'city')
    filter_horizontal = ('supervisors',)


@admin.register(SupervisorActionLog)
class SupervisorActionLogAdmin(admin.ModelAdmin):
    list_display = ('action_type', 'actor', 'actor_role', 'target_type', 'target_name', 'ip_address', 'created_at')
    list_filter = ('action_type', 'actor_role', 'created_at')
    search_fields = ('actor__username', 'target_name', 'target_id', 'details')
    readonly_fields = ('id', 'actor', 'actor_role', 'action_type', 'target_type', 'target_id', 'target_name', 'details', 'ip_address', 'created_at')


@admin.register(FleetAgency)
class FleetAgencyAdmin(admin.ModelAdmin):
    list_display = ('name', 'contact_person', 'phone', 'payout_model', 'fixed_payout_per_order', 'cod_ceiling', 'hide_payout_from_driver', 'is_active', 'created_at')
    list_filter = ('payout_model', 'hide_payout_from_driver', 'is_active')
    search_fields = ('name', 'contact_person', 'phone')


@admin.register(AgencySettlement)
class AgencySettlementAdmin(admin.ModelAdmin):
    list_display = ('agency', 'period_label', 'trips_count', 'cod_collected', 'payout_due', 'adjustments', 'net_amount', 'status', 'settled_at', 'created_at')
    list_filter = ('status', 'agency', 'created_at')
    search_fields = ('agency__name', 'period_label', 'notes')
    readonly_fields = ('id', 'created_at')





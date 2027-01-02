import requests
from django.core.cache import cache

_GEO_SESSION = requests.Session()
_GEO_SESSION.headers.update({'User-Agent': 'NawlnyApp/1.0'})
from django.utils import timezone
from rest_framework import generics, viewsets, status, permissions, parsers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from .models import User, Address, PlatformSetting
from .account_lifecycle import (
    ACCOUNT_DELETION_GRACE_DAYS,
    get_customer_deletion_blockers,
    get_driver_deletion_blockers,
    revoke_user_jwt_sessions,
    schedule_user_deletion,
)
from .serializers import (
    UserSerializer, RegisterSerializer, DriverRegisterSerializer, LoginSerializer,
    PendingAccountDeletionError, AddressSerializer, PlatformSettingPublicSerializer, PartnerRegisterSerializer,
)

class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        refresh = RefreshToken.for_user(user)
        access_token = str(refresh.access_token)
        refresh_token = str(refresh)
        return Response({
            'user': UserSerializer(user, context={'request': request}).data,
            'access': access_token,
            'refresh': refresh_token,
            'tokens': {
                'access': access_token,
                'refresh': refresh_token,
            },
        }, status=status.HTTP_201_CREATED)


class DriverRegisterView(generics.CreateAPIView):
    serializer_class = DriverRegisterSerializer
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()

        # Bind push token immediately if supplied during registration
        push_token = str(request.data.get('push_token') or '').strip()
        if push_token:
            from apps.notifications.models import DevicePushToken
            platform = str(request.data.get('platform') or 'android').lower().strip()
            if platform not in ('android', 'ios', 'web'):
                platform = 'android'
            device_name = str(request.data.get('device_name') or '').strip()[:120]
            DevicePushToken.objects.update_or_create(
                token=push_token,
                defaults={
                    'user': user,
                    'platform': platform,
                    'device_name': device_name,
                    'is_active': True,
                },
            )

        from .pending_tokens import make_driver_pending_token, serialize_pending_driver_profile
        from apps.notifications.services import notify_supervisors_new_driver_application

        profile = getattr(user, 'driver_profile', None)
        notify_supervisors_new_driver_application(user, profile=profile)
        pending_token = make_driver_pending_token(user.id)

        return Response({
            'message': 'تم تسجيل طلب انضمام الكابتن بنجاح، وحسابك الآن قيد مراجعة وتدقيق الإدارة',
            'user': UserSerializer(user, context={'request': request}).data,
            'driver_profile': serialize_pending_driver_profile(profile, request=request),
            'pending_token': pending_token,
            'approval_status': getattr(profile, 'approval_status', 'PENDING'),
            'is_pending_approval': True,
        }, status=status.HTTP_201_CREATED)


class PartnerRegisterView(generics.CreateAPIView):
    serializer_class = PartnerRegisterSerializer
    permission_classes = [permissions.AllowAny]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = serializer.save()
        user = result['user']
        zone = result.get('zone')
        restaurant = result['restaurant']

        # Bind push token immediately if supplied during registration
        push_token = str(request.data.get('push_token') or '').strip()
        if push_token:
            from apps.notifications.models import DevicePushToken
            platform = str(request.data.get('platform') or 'web').lower().strip()
            if platform not in ('android', 'ios', 'web'):
                platform = 'web'
            device_name = str(request.data.get('device_name') or '').strip()[:120]
            DevicePushToken.objects.update_or_create(
                token=push_token,
                defaults={
                    'user': user,
                    'platform': platform,
                    'device_name': device_name,
                    'is_active': True,
                },
            )

        from .pending_tokens import make_merchant_pending_token
        from apps.notifications.services import notify_supervisors_new_store_application

        notify_supervisors_new_store_application(restaurant, user)
        pending_token = make_merchant_pending_token(user.id)

        return Response({
            'message': 'تم استلام طلب انضمام المتجر بنجاح! سيقوم فريق الإدارة بمراجعة المستندات وتفعيله قريباً.',
            'user': UserSerializer(user, context={'request': request}).data,
            'user_id': str(user.id),
            'store_id': str(restaurant.id),
            'restaurant_id': str(restaurant.id),
            'store_name': restaurant.name,
            'business_kind': restaurant.business_kind,
            'approval_status': restaurant.approval_status,
            'pending_token': pending_token,
            'detected_zone': {
                'id': str(zone.id),
                'name': zone.name,
                'city': zone.city,
            } if zone else None,
            'is_pending_approval': True,
        }, status=status.HTTP_201_CREATED)


class PartnerCheckStatusView(APIView):
    """Checks onboarding approval status for a Merchant/Store and issues JWT upon approval."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        import re
        from django.core.cache import cache
        from django.db.models import Q
        from .pending_tokens import extract_pending_token_from_request, verify_merchant_pending_token
        from .serializers import normalize_digits, normalize_egyptian_phone
        from apps.restaurants.models import Restaurant

        pending_token = extract_pending_token_from_request(request)
        token_user = verify_merchant_pending_token(pending_token) if pending_token else None
        verified_by_token = bool(token_user)

        if not token_user and getattr(request, 'user', None) and request.user.is_authenticated:
            token_user = request.user

        if not token_user:
            q_username = normalize_digits(str(request.query_params.get('username') or '')).strip()
            q_phone = normalize_digits(str(request.query_params.get('phone') or '')).strip()
            if q_username or q_phone:
                ip = (request.META.get('HTTP_X_FORWARDED_FOR') or '').split(',')[0].strip() or request.META.get('REMOTE_ADDR') or 'anon'
                rl_key = f"partner_status_rl:{ip}"
                cnt = cache.get(rl_key, 0)
                if cnt >= 25:
                    return Response({'error': 'محاولات كثيرة جداً، يرجى المحاولة بعد دقيقة.'}, status=status.HTTP_429_TOO_MANY_REQUESTS)
                cache.set(rl_key, cnt + 1, timeout=60)

                if q_username:
                    token_user = User.objects.filter(username__iexact=q_username).first()
                if not token_user and q_phone:
                    digits = re.sub(r'\D', '', q_phone)
                    norm = normalize_egyptian_phone(q_phone)
                    pq = Q(phone_number=q_phone) | Q(phone_number=norm)
                    if len(digits) >= 7:
                        pq |= Q(phone_number__endswith=digits[-10:] if len(digits) >= 10 else digits)
                    token_user = User.objects.filter(pq).first()
                    if not token_user and len(digits) >= 7:
                        r_by_wa = Restaurant.objects.filter(
                            Q(whatsapp_number=norm) | Q(whatsapp_number__endswith=digits[-10:] if len(digits) >= 10 else digits)
                        ).select_related('owner').order_by('-created_at').first()
                        if r_by_wa:
                            token_user = r_by_wa.owner

        if not token_user:
            return Response(
                {'error': 'لم يتم العثور على طلب متجر بهذه البيانات.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        restaurant = Restaurant.objects.filter(owner=token_user).order_by('-created_at').first()
        if not restaurant:
            return Response(
                {'error': 'لم يتم العثور على طلب متجر مرتبط بهذا الحساب'},
                status=status.HTTP_404_NOT_FOUND,
            )

        approval_status = getattr(restaurant, 'approval_status', 'APPROVED' if restaurant.is_active else 'PENDING')
        rejection_reason = (getattr(restaurant, 'rejection_reason', '') or '').strip()

        if token_user.is_active and restaurant.is_active and approval_status == Restaurant.ApprovalStatus.APPROVED:
            msg = 'تم اعتماد وتفعيل متجرك بنجاح!'
            status_label = 'ACTIVE'
        elif approval_status == Restaurant.ApprovalStatus.REJECTED:
            msg = (
                f"تم رفض طلب انضمام المتجر: {rejection_reason}"
                if rejection_reason
                else 'تم رفض طلب انضمام المتجر من الإدارة'
            )
            status_label = 'REJECTED'
        elif approval_status == Restaurant.ApprovalStatus.APPROVED:
            msg = 'تم تعطيل حساب المتجر مؤقتاً من الإدارة'
            status_label = 'SUSPENDED'
        else:
            msg = 'طلب انضمام متجرك لا يزال قيد المراجعة والتدقيق'
            status_label = 'PENDING'

        payload = {
            'user_id': str(token_user.id),
            'store_id': str(restaurant.id),
            'store_name': restaurant.name,
            'business_kind': restaurant.business_kind,
            'is_active': bool(token_user.is_active and restaurant.is_active),
            'approval_status': approval_status,
            'rejection_reason': rejection_reason,
            'status': status_label,
            'message': msg,
        }

        if (
            verified_by_token
            and token_user.is_active
            and restaurant.is_active
            and approval_status == Restaurant.ApprovalStatus.APPROVED
            and getattr(token_user, 'scheduled_deletion_at', None) is None
        ):
            refresh = RefreshToken.for_user(token_user)
            payload['access'] = str(refresh.access_token)
            payload['refresh'] = str(refresh)
            payload['user'] = UserSerializer(token_user, context={'request': request}).data

        return Response(payload)


class CheckIdentifierView(APIView):
    """Rate-limited identifier check for unified step-by-step auth (Uber/Talabat flow)."""
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        import re
        from django.core.cache import cache
        from django.db.models import Q
        from .serializers import normalize_digits, normalize_egyptian_phone

        ip = (request.META.get('HTTP_X_FORWARDED_FOR') or '').split(',')[0].strip() or request.META.get('REMOTE_ADDR') or 'anon'
        rl_key = f"auth_check_id_rl:{ip}"
        count = cache.get(rl_key, 0)
        if count >= 60:
            return Response(
                {'error': 'محاولات كثيرة جداً، يرجى المحاولة بعد دقيقة.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        cache.set(rl_key, count + 1, timeout=60)

        raw = str(request.data.get('identifier') or request.data.get('username') or '')
        login_input = normalize_digits(raw).strip()
        if not login_input or len(login_input) < 3:
            return Response({'error': 'يرجى إدخال رقم الموبايل أو اسم المستخدم.'}, status=status.HTTP_400_BAD_REQUEST)

        field = str(request.data.get('field') or 'any').lower().strip()
        role_filter = str(request.data.get('role') or '').upper().strip()
        qs = User.objects.exclude(username__startswith='deleted_')
        if role_filter in ('DRIVER', 'CUSTOMER', 'MERCHANT'):
            qs = qs.filter(role=role_filter)

        digits = re.sub(r'\D', '', login_input)
        is_phone = len(digits) >= 9 and not any(ch.isalpha() for ch in login_input)

        user = None
        if field in ('any', 'username'):
            user = qs.filter(username__iexact=login_input).first()
        if not user and field == 'any' and '@' in login_input:
            user = qs.filter(email__iexact=login_input).first()
        if not user and field in ('any', 'phone') and len(digits) >= 7:
            normalized_eg = normalize_egyptian_phone(login_input)
            phone_q = Q(phone_number=login_input)
            if normalized_eg:
                phone_q |= Q(phone_number=normalized_eg)
            phone_q |= Q(phone_number__endswith=digits[-10:] if len(digits) >= 10 else digits)
            user = qs.filter(phone_q).first()

        if user:
            return Response({
                'exists': True,
                'display_hint': (user.first_name or '').strip(),
                'is_phone': is_phone,
                'normalized_phone': normalize_egyptian_phone(login_input) if is_phone else '',
            }, status=status.HTTP_200_OK)

        return Response({
            'exists': False,
            'display_hint': '',
            'is_phone': is_phone,
            'normalized_phone': normalize_egyptian_phone(login_input) if is_phone else '',
        }, status=status.HTTP_200_OK)


class LoginView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={'request': request})
        try:
            serializer.is_valid(raise_exception=True)
        except PendingAccountDeletionError as exc:
            return Response(exc.payload, status=status.HTTP_403_FORBIDDEN)
        data = serializer.validated_data
        if request.data.get('portal') == 'supervisor':
            auth_user = getattr(serializer, 'user', None)
            user_role = getattr(auth_user, 'role', None) or (data.get('user') or {}).get('role')
            is_allowed = (
                user_role in ('SUPERVISOR', 'OPS_MANAGER', 'ADMIN')
                or bool(getattr(auth_user, 'is_superuser', False))
                or bool(getattr(auth_user, 'is_staff', False))
            )
            if not is_allowed:
                msg = 'غير مصرح بالدخول. هذه اللوحة مخصصة لحسابات السوبرفايزر وإدارة العمليات فقط.'
                return Response({'detail': msg, 'error': msg}, status=status.HTTP_403_FORBIDDEN)
        return Response(data, status=status.HTTP_200_OK)


class ProfileView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = UserSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def get_object(self):
        return self.request.user

    def destroy(self, request, *args, **kwargs):
        return _execute_user_self_deletion(request)

    def update(self, request, *args, **kwargs):
        response = super().update(request, *args, **kwargs)
        user = self.get_object()
        vehicle_type = request.data.get('vehicle_type')
        license_plate = request.data.get('license_plate')
        if (vehicle_type is not None or license_plate is not None) and hasattr(user, 'driver_profile'):
            profile = user.driver_profile
            updated_fields = []
            if vehicle_type in ('MOTORCYCLE', 'CAR', 'BICYCLE'):
                profile.vehicle_type = vehicle_type
                updated_fields.append('vehicle_type')
            if license_plate is not None:
                profile.license_plate = str(license_plate).strip()
                updated_fields.append('license_plate')
            if updated_fields:
                profile.save(update_fields=updated_fields)
        cache.delete(f"driver_analytics:{user.id}")
        return response


class ChangePasswordView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        old_password = request.data.get('old_password') or ''
        new_password = request.data.get('new_password') or ''
        confirm_password = request.data.get('confirm_password')

        if not old_password or not new_password:
            msg = 'يرجى إدخال كلمة المرور الحالية والجديدة'
            return Response(
                {'error': msg, 'detail': msg},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not request.user.check_password(old_password):
            msg = 'كلمة المرور الحالية غير صحيحة'
            return Response(
                {'error': msg, 'detail': msg},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if len(new_password) < 6:
            msg = 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل'
            return Response(
                {'error': msg, 'detail': msg},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if confirm_password is not None and new_password != confirm_password:
            msg = 'كلمة المرور الجديدة وتأكيدها غير متطابقتين'
            return Response(
                {'error': msg, 'detail': msg},
                status=status.HTTP_400_BAD_REQUEST,
            )

        request.user.set_password(new_password)
        request.user.save(update_fields=['password'])
        return Response(
            {'message': 'تم تغيير كلمة المرور بنجاح', 'detail': 'تم تغيير كلمة المرور بنجاح.'},
            status=status.HTTP_200_OK,
        )


class LogoutView(APIView):
    """
    Server-side logout:
    - Blacklists submitted refresh token
    - Revokes current access token JTI immediately via Redis
    - Deactivates device push token if supplied
    - Automatically switches DriverProfile offline if role == DRIVER
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        user = request.user
        refresh_token_str = str(request.data.get('refresh') or '').strip() or None
        push_token_str = str(request.data.get('push_token') or '').strip() or None

        revoke_user_jwt_sessions(
            user=user,
            access_token=getattr(request, 'auth', None),
            refresh_token_str=refresh_token_str,
            revoke_all=False,
        )

        if push_token_str:
            try:
                from apps.notifications.models import DevicePushToken
                DevicePushToken.objects.filter(user=user, token=push_token_str).update(is_active=False)
            except Exception:
                pass

        if getattr(user, 'role', '') == User.Roles.DRIVER:
            try:
                from apps.deliveries.models import DriverProfile
                profile = DriverProfile.objects.filter(user=user).first()
                if profile is not None and profile.is_online:
                    profile.is_online = False
                    profile.save(update_fields=['is_online'])
                    cache.delete(f"driver_analytics:{user.id}")
                    cache.delete('supervisor_stats:v1')
            except Exception:
                pass

        return Response(
            {'message': 'تم تسجيل الخروج بنجاح', 'logged_out': True},
            status=status.HTTP_200_OK,
        )


def _execute_user_self_deletion(request):
    user = request.user
    role = getattr(user, 'role', User.Roles.CUSTOMER)

    if role in (User.Roles.SUPERVISOR, User.Roles.OPS_MANAGER, User.Roles.ADMIN) or user.is_staff or user.is_superuser:
        msg = 'لا يمكن حذف حسابات المشرفين أو الإدارة ذاتياً؛ يرجى مراجعة مدير النظام.'
        return Response({'error': msg, 'detail': msg}, status=status.HTTP_403_FORBIDDEN)

    if role == User.Roles.DRIVER:
        msg = 'حذف حساب الكابتن يتم بعد مراجعة المشرف وتسوية العهد المالية. يرجى استخدام خيار «طلب حذف الحساب».'
        return Response({'error': msg, 'detail': msg, 'requires_supervisor_review': True}, status=status.HTTP_403_FORBIDDEN)

    if role == User.Roles.MERCHANT:
        msg = 'حذف حسابات المتاجر الشريكة يتم عبر التواصل مع إدارة المنصة لتصفية الفواتير والعقود.'
        return Response({'error': msg, 'detail': msg}, status=status.HTTP_403_FORBIDDEN)

    password = request.data.get('password')
    if password and not user.check_password(str(password)):
        msg = 'كلمة المرور غير صحيحة.'
        return Response({'error': msg, 'detail': msg}, status=status.HTTP_400_BAD_REQUEST)

    blockers = get_customer_deletion_blockers(user)
    if blockers:
        msg = blockers[0]
        return Response({'error': msg, 'detail': msg, 'blockers': blockers}, status=status.HTTP_400_BAD_REQUEST)

    reason = str(request.data.get('reason') or '').strip()
    sched = schedule_user_deletion(
        user,
        reason=reason or 'طلب حذف من تطبيق العميل',
        actor=user,
        grace_days=ACCOUNT_DELETION_GRACE_DAYS,
    )
    return Response(
        {
            'message': (
                f"تم تعطيل حسابك مؤقتاً وجدولة الحذف النهائي بعد {sched['grace_days']} يوماً "
                f"(بتاريخ {sched['scheduled_date_str']}). يمكنك استعادة حسابك بتسجيل الدخول مرة أخرى قبل هذا الموعد."
            ),
            'scheduled': True,
            'deleted': True,
            'grace_days': sched['grace_days'],
            'scheduled_deletion_at': sched['scheduled_deletion_at'].isoformat(),
            'scheduled_date_str': sched['scheduled_date_str'],
        },
        status=status.HTTP_200_OK,
    )


class DeleteAccountView(APIView):
    """Real self-service account deletion (Soft-delete + PII anonymization) for customers."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        return _execute_user_self_deletion(request)

    def delete(self, request):
        return _execute_user_self_deletion(request)


class DriverRequestDeletionView(APIView):
    """
    Driver submits an account deletion request for Supervisor manual review & custody clearance.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        user = request.user
        if getattr(user, 'role', '') != User.Roles.DRIVER:
            msg = 'هذا المسار مخصص لحسابات الكباتن فقط.'
            return Response({'error': msg, 'detail': msg}, status=status.HTTP_403_FORBIDDEN)

        from apps.deliveries.models import DriverProfile
        from apps.support.models import SupportTicket, TicketMessage

        profile, _ = DriverProfile.objects.get_or_create(user=user)
        blockers = get_driver_deletion_blockers(user, profile=profile)
        if blockers:
            msg = blockers[0]
            return Response({'error': msg, 'detail': msg, 'blockers': blockers}, status=status.HTTP_400_BAD_REQUEST)

        now = timezone.now()
        reason = str(request.data.get('reason') or '').strip()
        if not user.deletion_requested_at:
            user.deletion_requested_at = now
        if reason:
            user.deletion_reason = reason[:250]
        user.save(update_fields=['deletion_requested_at', 'deletion_reason'])

        if not profile.deletion_requested_at:
            profile.deletion_requested_at = user.deletion_requested_at
        if reason:
            profile.deletion_reason = reason[:250]
        profile.save(update_fields=['deletion_requested_at', 'deletion_reason'])

        driver_name = user.get_full_name() or user.username
        subject = f"طلب حذف حساب كابتن: {driver_name}"
        existing_ticket = SupportTicket.objects.filter(
            user=user,
            subject__startswith='طلب حذف حساب',
            status__in=[
                SupportTicket.Status.OPEN,
                SupportTicket.Status.IN_PROGRESS,
                SupportTicket.Status.WAITING_USER,
            ],
        ).first()
        if not existing_ticket:
            ticket = SupportTicket.objects.create(
                user=user,
                user_role=user.role,
                category=SupportTicket.Category.DRIVER_ISSUE,
                priority=SupportTicket.Priority.HIGH,
                subject=subject[:195],
            )
            TicketMessage.objects.create(
                ticket=ticket,
                sender=user,
                message_text=(
                    f"تقدم الكابتن ({driver_name}) بطلب حذف حسابه نهائياً."
                    + (f"\nالسبب المذكور: {reason}" if reason else '')
                ),
            )

        cache.delete('supervisor_stats:v1')
        cache.delete(f"driver_analytics:{user.id}")

        return Response(
            {
                'message': 'تم استلام طلب حذف حسابك بنجاح، وعند اعتماد المشرف وتصفية العهد سيتم تعطيل الحساب وجدولة الحذف النهائي بعد 30 يوماً.',
                'deletion_requested_at': profile.deletion_requested_at.isoformat() if profile.deletion_requested_at else None,
            },
            status=status.HTTP_200_OK,
        )


class AddressViewSet(viewsets.ModelViewSet):
    serializer_class = AddressSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Address.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=['post'], url_path='set_default')
    def set_default(self, request, pk=None):
        address = self.get_object()
        Address.objects.filter(user=request.user, is_default=True).exclude(pk=address.pk).update(is_default=False)
        address.is_default = True
        address.save(update_fields=['is_default'])
        return Response(self.get_serializer(address).data)


class PublicPlatformConfigView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        setting = PlatformSetting.get_settings()
        serializer = PlatformSettingPublicSerializer(setting)
        return Response(serializer.data)


class GeocodeSearchView(APIView):
    """
    Hybrid Address Search:
    - Respects PlatformSetting.geocoding_provider ('GOOGLE' vs 'NOMINATIM')
    - When 'GOOGLE' and server key configured: queries Google Geocoding API (cached 24h)
    - Automatically falls back to local Meilisearch/PostGIS + Photon/Nominatim on missing key or error
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        import hashlib
        from django.core.cache import cache

        q = (request.query_params.get('q') or '').strip()
        if len(q) < 2:
            return Response({'results': []})

        lat_param = request.query_params.get('lat')
        lng_param = request.query_params.get('lng')
        customer_coords = None
        if lat_param is not None and lng_param is not None:
            try:
                customer_coords = (float(lat_param), float(lng_param))
            except (ValueError, TypeError):
                customer_coords = None

        setting = PlatformSetting.get_settings()
        geo_provider = getattr(setting, 'geocoding_provider', 'NOMINATIM') or 'NOMINATIM'
        g_server_key = (getattr(setting, 'google_maps_server_key', '') or '').strip()
        allow_fallback = bool(getattr(setting, 'map_auto_fallback_to_osm', True))

        from .meili_places import search_places_meilisearch
        from .place_search import ensure_places_seeded, search_places_redis, index_places_batch

        coord_suffix = f"{round(customer_coords[0], 2)}:{round(customer_coords[1], 2)}" if customer_coords else "eg"
        q_hash = hashlib.md5(q.lower().encode('utf-8')).hexdigest()
        cache_key = f"geocode_search:eg_v3:{coord_suffix}:{q_hash}"

        raw_results = []
        is_cached = False
        used_provider = 'NOMINATIM'

        if geo_provider == 'GOOGLE' and g_server_key:
            g_cache_key = f"geocode_search:google_v1:{coord_suffix}:{q_hash}"
            cached_g = cache.get(g_cache_key)
            if isinstance(cached_g, list) and cached_g:
                raw_results = cached_g
                is_cached = True
                used_provider = 'GOOGLE'
            else:
                try:
                    g_params = {
                        'address': q,
                        'key': g_server_key,
                        'language': 'ar',
                        'region': 'eg',
                    }
                    if customer_coords:
                        c_lat, c_lng = customer_coords
                        g_params['bounds'] = f"{c_lat - 0.35},{c_lng - 0.35}|{c_lat + 0.35},{c_lng + 0.35}"
                    g_resp = _GEO_SESSION.get(
                        'https://maps.googleapis.com/maps/api/geocode/json',
                        params=g_params,
                        timeout=4,
                    )
                    if g_resp.status_code == 200:
                        g_data = g_resp.json() or {}
                        if g_data.get('status') == 'OK':
                            for item in (g_data.get('results') or [])[:8]:
                                loc = (item.get('geometry') or {}).get('location') or {}
                                if 'lat' not in loc or 'lng' not in loc:
                                    continue
                                raw_results.append({
                                    'display_name': item.get('formatted_address') or q,
                                    'lat': float(loc['lat']),
                                    'lng': float(loc['lng']),
                                    'source': 'google',
                                })
                            if raw_results:
                                cache.set(g_cache_key, raw_results, timeout=86400)
                                index_places_batch(raw_results, default_score=20.0)
                                used_provider = 'GOOGLE'
                except Exception:
                    pass

            if not raw_results and not allow_fallback:
                return Response({'results': [], 'cached': False, 'provider': 'GOOGLE'})

        if not raw_results:
            meili_results = search_places_meilisearch(
                q,
                lat=customer_coords[0] if customer_coords else None,
                lng=customer_coords[1] if customer_coords else None,
                limit=8,
                matching_strategy='all',
            )
            raw_results = list(meili_results)
            is_cached = len(meili_results) >= 2

        if len(raw_results) < 4:
            ensure_places_seeded()
            redis_results = search_places_redis(q, limit=8)
            seen_labels = {r['display_name'] for r in raw_results}
            for item in redis_results:
                if item.get('display_name') not in seen_labels:
                    raw_results.append(item)
                    seen_labels.add(item.get('display_name'))
                    if len(raw_results) >= 8:
                        break
            if len(raw_results) >= 4:
                is_cached = True

        # Only skip external OSM lookup when strict all-word local matching already found solid hits
        if len(raw_results) < 2:
            ext_results = cache.get(cache_key)
            if ext_results is None:
                ext_results = []
                # Use Photon (fast OSM autocomplete with lat/lon bias) then Nominatim restricted to Egypt
                try:
                    photon_params = {'q': q, 'limit': 10}
                    if customer_coords:
                        photon_params['lat'] = customer_coords[0]
                        photon_params['lon'] = customer_coords[1]
                    p_resp = _GEO_SESSION.get(
                        'https://photon.komoot.io/api/',
                        params=photon_params,
                        timeout=4,
                    )
                    if p_resp.status_code == 200:
                        for feat in (p_resp.json().get('features') or []):
                            props = feat.get('properties') or {}
                            coords = (feat.get('geometry') or {}).get('coordinates') or []
                            if len(coords) < 2:
                                continue
                            country_code = str(props.get('countrycode') or '').upper()
                            if country_code and country_code != 'EG':
                                continue
                            parts = [p for p in [props.get('name'), props.get('street'), props.get('district'), props.get('city'), props.get('state')] if p]
                            label = '، '.join(dict.fromkeys(parts)) or q
                            ext_results.append({
                                'display_name': label,
                                'lat': float(coords[1]),
                                'lng': float(coords[0]),
                                'source': 'photon',
                            })
                            if len(ext_results) >= 8:
                                break
                except Exception:
                    pass

                if not ext_results:
                    try:
                        nom_params = {
                            'format': 'json',
                            'q': q,
                            'countrycodes': 'eg',
                            'accept-language': 'ar',
                            'limit': 8,
                        }
                        if customer_coords:
                            c_lat, c_lng = customer_coords
                            nom_params['viewbox'] = f"{c_lng - 0.35},{c_lat + 0.35},{c_lng + 0.35},{c_lat - 0.35}"
                        resp = _GEO_SESSION.get(
                            'https://nominatim.openstreetmap.org/search',
                            params=nom_params,
                            timeout=5,
                        )
                        for item in resp.json()[:8]:
                            ext_results.append({
                                'display_name': item.get('display_name', q),
                                'lat': float(item['lat']),
                                'lng': float(item['lon']),
                                'source': 'osm',
                            })
                    except Exception:
                        pass

                if ext_results:
                    cache.set(cache_key, ext_results, timeout=86400)
                    index_places_batch(ext_results, default_score=15.0)
            else:
                is_cached = True

            seen_labels = {r['display_name'] for r in raw_results}
            for item in (ext_results or []):
                if item.get('display_name') not in seen_labels:
                    raw_results.append(item)
                    seen_labels.add(item.get('display_name'))
                    if len(raw_results) >= 8:
                        break

        # Final graceful fallback to relaxed multi-word matching only when strict + external yielded nothing
        if not raw_results:
            raw_results = search_places_meilisearch(
                q,
                lat=customer_coords[0] if customer_coords else None,
                lng=customer_coords[1] if customer_coords else None,
                limit=6,
                matching_strategy='last',
            )

        # Evaluate against active DeliveryZone polygons and prioritize customer's current polygon
        from apps.restaurants.models import DeliveryZone
        all_active_zones = list(DeliveryZone.objects.filter(is_active=True))
        active_zones = [
            z for z in all_active_zones
            if len(z.coordinates_list) >= 3
        ]

        customer_zone_id = None
        if customer_coords and active_zones:
            for z in active_zones:
                if z.contains_point(customer_coords[0], customer_coords[1]):
                    customer_zone_id = str(z.id)
                    break

        enriched = []
        for item in raw_results:
            matched_z = None
            if all_active_zones:
                for z in active_zones:
                    if z.contains_point(item['lat'], item['lng']):
                        matched_z = z
                        break
                is_in_zone = matched_z is not None
            else:
                is_in_zone = True

            is_current_zone = bool(
                customer_zone_id and matched_z and str(matched_z.id) == customer_zone_id
            )
            enriched.append({
                **item,
                'is_in_zone': is_in_zone,
                'is_current_zone': is_current_zone,
                'zone_id': str(matched_z.id) if matched_z else None,
                'zone_name': matched_z.name if matched_z else None,
            })

        def _normalize_ar(text: str) -> str:
            t = (text or '').strip().lower()
            for a, b in (('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا'), ('ى', 'ي'), ('ة', 'ه')):
                t = t.replace(a, b)
            return t

        q_norm = _normalize_ar(q)
        commercial_prefixes = (
            'مطعم ', 'كافيه ', 'صيدليه ', 'عياده ', 'مستشفي ', 'نادي ', 'مخبز ', 'سوبر ماركت ',
            'محل ', 'مكتب ', 'شركه ', 'مدرسه ', 'حضانه ', 'بنك ', 'جيم ', 'صالون ',
        )

        def _rank_place(item: dict):
            label = _normalize_ar(item.get('display_name', ''))
            first_part = label.split('،')[0].split(',')[0].strip()
            src = str(item.get('source') or '').lower()
            is_verified = src == 'verified_delivery'
            is_exact_area = (first_part == q_norm) or (first_part == f"ال{q_norm}") or (q_norm == f"ال{first_part}")
            is_prefix_area = first_part.startswith(q_norm)
            is_commercial_poi = any(first_part.startswith(p) for p in commercial_prefixes)
            is_admin_or_osm = src in ('egypt_osm', 'osm', 'zone', 'google')
            # 1) Verified delivery or exact/prefix district/city name beats unrelated commercial POIs in other cities
            # 2) Within the same relevance tier, prefer customer's current zone -> other active zones -> out-of-zone
            if is_verified:
                tier = 0
            elif is_exact_area:
                tier = 1
            elif is_prefix_area and not is_commercial_poi:
                tier = 2
            elif is_admin_or_osm and not is_commercial_poi:
                tier = 3
            elif not is_commercial_poi:
                tier = 4
            else:
                tier = 5
            return (tier, not item['is_current_zone'], not item['is_in_zone'])

        enriched.sort(key=_rank_place)

        return Response({'results': enriched, 'cached': is_cached, 'provider': used_provider})


class DriverCheckStatusView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        import re
        import uuid
        from django.db.models import Q
        from .pending_tokens import extract_pending_token_from_request, verify_driver_pending_token
        from .serializers import normalize_digits, normalize_egyptian_phone
        from rest_framework_simplejwt.tokens import RefreshToken

        pending_token = extract_pending_token_from_request(request)
        token_user = verify_driver_pending_token(pending_token) if pending_token else None

        user_id = request.query_params.get('user_id')
        username = normalize_digits(str(request.query_params.get('username') or '')).strip()
        phone = normalize_digits(str(request.query_params.get('phone') or '')).strip()

        user = token_user
        if not user and (user_id or username or phone):
            ip = (request.META.get('HTTP_X_FORWARDED_FOR') or '').split(',')[0].strip() or request.META.get('REMOTE_ADDR') or 'anon'
            rl_key = f"driver_status_rl:{ip}"
            cnt = cache.get(rl_key, 0)
            if cnt >= 25:
                return Response(
                    {'error': 'محاولات كثيرة جداً، يرجى المحاولة بعد دقيقة.'},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            cache.set(rl_key, cnt + 1, timeout=60)

        if not user and user_id:
            try:
                parsed_uid = uuid.UUID(str(user_id).strip())
                user = User.objects.filter(id=parsed_uid, role=User.Roles.DRIVER).exclude(username__startswith='deleted_').first()
            except (ValueError, TypeError):
                return Response({'error': 'معرّف المستخدم غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
        elif not user and username:
            user = User.objects.filter(username__iexact=username, role=User.Roles.DRIVER).exclude(username__startswith='deleted_').first()
        elif not user and phone:
            digits = re.sub(r'\D', '', phone)
            norm = normalize_egyptian_phone(phone)
            pq = Q(phone_number=phone)
            if norm:
                pq |= Q(phone_number=norm)
            if len(digits) >= 7:
                pq |= Q(phone_number__endswith=digits[-10:] if len(digits) >= 10 else digits)
            user = User.objects.filter(pq, role=User.Roles.DRIVER).exclude(username__startswith='deleted_').first()

        if not user:
            return Response({'error': 'لم يتم العثور على حساب السائق'}, status=status.HTTP_404_NOT_FOUND)

        profile = getattr(user, 'driver_profile', None)
        if profile is not None:
            from apps.deliveries.suspension_service import auto_lift_expired_suspension
            if auto_lift_expired_suspension(profile):
                user.refresh_from_db()
                profile.refresh_from_db()

        approval_status = getattr(profile, 'approval_status', 'APPROVED' if user.is_active else 'PENDING')
        rejection_reason = (getattr(profile, 'rejection_reason', '') or '').strip()
        suspension_type = getattr(profile, 'suspension_type', 'NONE') or 'NONE'
        suspension_reason = (getattr(profile, 'suspension_reason', '') or '').strip()
        suspended_until = getattr(profile, 'suspended_until', None)
        is_suspended = bool(profile and profile.is_suspended) or (not user.is_active and approval_status == 'APPROVED')
        effective_susp = suspension_type if suspension_type != 'NONE' else ('INDEFINITE' if is_suspended else 'NONE')

        if user.is_active and not is_suspended:
            msg = 'تم تفعيل واعتماد الحساب بنجاح'
            status_label = 'ACTIVE'
        elif approval_status == 'REJECTED':
            msg = f"تم رفض طلب الانضمام: {rejection_reason}" if rejection_reason else 'تم رفض طلب الانضمام من الإدارة'
            status_label = 'REJECTED'
        elif is_suspended:
            if effective_susp == 'PERMANENT':
                msg = f"تم تعطيل الحساب نهائياً: {suspension_reason}" if suspension_reason else 'تم تعطيل الحساب نهائياً من الإدارة'
            elif effective_susp == 'TEMPORARY':
                msg = f"الحساب موقوف مؤقتاً: {suspension_reason}" if suspension_reason else 'الحساب موقوف مؤقتاً عن العمل'
            else:
                msg = f"الحساب موقوف عن العمل: {suspension_reason}" if suspension_reason else 'تم إيقاف الحساب عن العمل من الإدارة'
            status_label = 'SUSPENDED'
        else:
            msg = 'الحساب لا يزال قيد المراجعة والتدقيق'
            status_label = 'PENDING'

        payload = {
            'user_id': str(user.id),
            'username': user.username,
            'is_active': user.is_active,
            'approval_status': approval_status,
            'rejection_reason': rejection_reason,
            'is_suspended': is_suspended,
            'suspension_type': effective_susp,
            'suspended_until': suspended_until.isoformat() if suspended_until else None,
            'suspension_reason': suspension_reason,
            'pending_suspension': bool(getattr(profile, 'pending_suspension', False)),
            'status': status_label,
            'message': msg,
        }

        if token_user is not None and str(token_user.id) == str(user.id):
            from .pending_tokens import serialize_pending_driver_profile
            payload['user'] = UserSerializer(user, context={'request': request}).data
            payload['driver_profile'] = serialize_pending_driver_profile(profile, request=request)

        if (
            token_user is not None
            and str(token_user.id) == str(user.id)
            and user.is_active
            and not is_suspended
            and approval_status == 'APPROVED'
            and getattr(user, 'scheduled_deletion_at', None) is None
        ):
            refresh = RefreshToken.for_user(user)
            payload['access'] = str(refresh.access_token)
            payload['refresh'] = str(refresh)

        return Response(payload)


class DriverResubmitDocumentsView(APIView):
    """
    Allows a REJECTED driver (authenticated strictly via signed X-Pending-Token)
    to update vehicle/ID details and re-upload KYC documents on the same account,
    returning approval_status back to PENDING for supervisor/admin re-review.
    """
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def post(self, request):
        from .pending_tokens import (
            extract_pending_token_from_request,
            serialize_pending_driver_profile,
            verify_driver_pending_token,
        )
        from .serializers import normalize_digits
        from apps.deliveries.models import DriverProfile
        from apps.notifications.services import (
            notify_supervisors_new_driver_application,
            publish_centrifugo_event,
        )
        from django.core.cache import cache

        pending_token = extract_pending_token_from_request(request)
        user = verify_driver_pending_token(pending_token)
        if not user:
            return Response(
                {'error': 'جلسة التحقق غير صالحة أو منتهية؛ يرجى تسجيل الدخول مجدداً.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        profile = getattr(user, 'driver_profile', None)
        if not profile:
            return Response({'error': 'ملف الكابتن غير موجود.'}, status=status.HTTP_404_NOT_FOUND)

        if user.is_active and profile.approval_status == DriverProfile.ApprovalStatus.APPROVED:
            return Response({'error': 'حسابك مفعّل بالفعل.'}, status=status.HTTP_400_BAD_REQUEST)

        if profile.approval_status != DriverProfile.ApprovalStatus.REJECTED:
            return Response(
                {'error': 'طلبك قيد المراجعة بالفعل حالياً ولا يتطلب إعادة إرسال.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        data = request.data
        vehicle_type = str(data.get('vehicle_type') or profile.vehicle_type or 'MOTORCYCLE').strip().upper()
        if vehicle_type not in ('MOTORCYCLE', 'CAR', 'BICYCLE'):
            return Response({'error': 'نوع المركبة غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)

        id_document_type = str(data.get('id_document_type') or profile.id_document_type or 'NATIONAL_ID').strip().upper()
        if id_document_type not in ('NATIONAL_ID', 'PASSPORT', 'BIRTH_CERTIFICATE'):
            return Response({'error': 'نوع وثيقة الهوية غير صالح.'}, status=status.HTTP_400_BAD_REQUEST)

        license_plate = (
            normalize_digits(str(data.get('license_plate'))).strip()
            if 'license_plate' in data and data.get('license_plate') is not None
            else (profile.license_plate or '')
        )
        if vehicle_type == 'BICYCLE':
            license_plate = ''
        elif not license_plate:
            return Response({'error': 'رقم اللوحة المعدنية مطلوب للمركبة المختارة.'}, status=status.HTTP_400_BAD_REQUEST)

        raw_nid = str(data.get('national_id') or '').strip()
        if raw_nid:
            clean_nid = normalize_digits(raw_nid).replace(' ', '')
            if id_document_type == 'NATIONAL_ID':
                if not clean_nid.isdigit() or len(clean_nid) != 14:
                    return Response({'error': 'الرقم القومي يجب أن يتكون من 14 رقماً.'}, status=status.HTTP_400_BAD_REQUEST)
            elif len(clean_nid) < 6:
                return Response({'error': 'رقم الوثيقة غير مكتمل.'}, status=status.HTTP_400_BAD_REQUEST)
            dup = (
                DriverProfile.objects.filter(national_id__iexact=clean_nid)
                .exclude(pk=profile.pk)
                .exclude(approval_status=DriverProfile.ApprovalStatus.REJECTED)
                .exists()
            )
            if dup:
                return Response({'error': 'رقم الهوية هذا مسجّل لحساب آخر بالفعل.'}, status=status.HTTP_400_BAD_REQUEST)
            profile.national_id = clean_nid.upper() if id_document_type == 'PASSPORT' else clean_nid

        if 'whatsapp_number' in data and str(data.get('whatsapp_number') or '').strip():
            profile.whatsapp_number = normalize_digits(str(data.get('whatsapp_number'))).strip()[:25]

        profile.vehicle_type = vehicle_type
        profile.license_plate = license_plate
        profile.id_document_type = id_document_type

        file_fields = (
            'personal_photo',
            'id_document_front',
            'id_document_back',
            'vehicle_photo',
            'plate_photo',
            'selfie_with_vehicle_photo',
        )
        for fname in file_fields:
            uploaded = request.FILES.get(fname)
            if uploaded is not None:
                setattr(profile, fname, uploaded)

        if not profile.personal_photo or not profile.id_document_front:
            return Response(
                {'error': 'الصورة الشخصية وصورة الهوية (الأمامية) مطلوبتان.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if vehicle_type != 'BICYCLE' and (not profile.vehicle_photo or not profile.plate_photo or not profile.selfie_with_vehicle_photo):
            return Response(
                {'error': 'صور المركبة واللوحة وصورة الكابتن مع المركبة مطلوبة للمركبة المختارة.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        profile.approval_status = DriverProfile.ApprovalStatus.PENDING
        profile.rejection_reason = ''
        profile.is_online = False
        profile.save()

        if user.is_active:
            user.is_active = False
            user.save(update_fields=['is_active'])

        cache.delete('supervisor_stats:v1')
        notify_supervisors_new_driver_application(user, profile=profile)
        publish_centrifugo_event('supervisor:operations', 'DRIVER_RESUBMITTED', {
            'driver_id': str(user.id),
            'driver_name': user.get_full_name() or user.username,
        })

        return Response({
            'message': 'تم إعادة إرسال مستنداتك بنجاح، وحسابك الآن قيد المراجعة مجدداً.',
            'approval_status': profile.approval_status,
            'rejection_reason': '',
            'user': UserSerializer(user, context={'request': request}).data,
            'driver_profile': serialize_pending_driver_profile(profile, request=request),
        }, status=status.HTTP_200_OK)


_tile_session = None
_tile_s3_client = None
_TILE_L1_REDIS_TTL = 86400        # 24 hours in Redis RAM (fast hot viewport cache)
_TILE_L2_MINIO_TTL = 7776000      # 90 days persistent cache in MinIO + HTTP Cache-Control


def _get_tile_session():
    global _tile_session
    if _tile_session is None:
        _tile_session = requests.Session()
        _tile_session.headers.update({
            'User-Agent': 'NawlnyApp/1.1 (+https://github.com/solo3li/foxshop)',
            'Accept': 'image/png,image/*;q=0.8,*/*;q=0.5',
        })
    return _tile_session


def _get_tile_minio():
    global _tile_s3_client
    from django.conf import settings

    endpoint = getattr(settings, 'AWS_S3_ENDPOINT_URL', None) or ''
    key_id = getattr(settings, 'AWS_ACCESS_KEY_ID', None) or ''
    secret = getattr(settings, 'AWS_SECRET_ACCESS_KEY', None) or ''
    bucket = getattr(settings, 'AWS_STORAGE_BUCKET_NAME', None) or 'foxshop-media'
    if not (endpoint and key_id and secret and bucket):
        return None, None
    if _tile_s3_client is None:
        import boto3
        from botocore.config import Config
        _tile_s3_client = boto3.client(
            's3',
            endpoint_url=endpoint,
            aws_access_key_id=key_id,
            aws_secret_access_key=secret,
            config=Config(connect_timeout=2, read_timeout=4, retries={'max_attempts': 1}),
        )
    return _tile_s3_client, bucket


def _get_google_tiles_session(api_key: str) -> str | None:
    """Create & cache a Google 2D Map Tiles API session token (valid up to 14 days, cached 24h in Redis)."""
    import hashlib
    key_hash = hashlib.md5(api_key.encode('utf-8')).hexdigest()[:10]
    cache_key = f"gmaps:tiles:session:{key_hash}"
    token = cache.get(cache_key)
    if isinstance(token, str) and token:
        return token
    try:
        resp = _get_tile_session().post(
            f"https://tile.googleapis.com/v1/createSession?key={api_key}",
            json={
                'mapType': 'roadmap',
                'language': 'ar-EG',
                'region': 'EG',
                'highDpi': False,
            },
            timeout=5,
        )
        if resp.status_code == 200:
            data = resp.json() or {}
            sess = data.get('session')
            if sess:
                cache.set(cache_key, sess, timeout=86400)
                return sess
    except Exception:
        pass
    return None


class OsmTileProxyView(APIView):
    """
    Two-tier cached PNG tile proxy supporting BOTH OpenStreetMap and Google 2D Map Tiles API.
    - Respects PlatformSetting.map_tiles_provider (or explicit ?provider=OSM|GOOGLE override for preview)
    - Uses Redis L1 + MinIO L2 cache with separate namespaces per provider
    - Automatically falls back to OSM when Google key is missing/invalid/quota-exceeded and fallback is enabled
    """
    permission_classes = [permissions.AllowAny]

    def _fetch_osm_tile(self, z: int, x: int, y: int):
        from datetime import datetime, timezone
        cache_key = f"osm_tile:v2:{z}:{x}:{y}"
        tile_bytes = cache.get(cache_key)
        cache_hit_src = 'REDIS' if tile_bytes is not None else 'MISS'

        stale_bytes = None
        minio_key = f"map-tiles/{z}/{x}/{y}.png"
        if tile_bytes is None:
            s3_client, bucket = _get_tile_minio()
            if s3_client and bucket:
                try:
                    obj = s3_client.get_object(Bucket=bucket, Key=minio_key)
                    body_bytes = obj['Body'].read()
                    if body_bytes and len(body_bytes) > 100:
                        last_mod = obj.get('LastModified')
                        age_sec = (
                            (datetime.now(timezone.utc) - last_mod).total_seconds()
                            if last_mod is not None else 0
                        )
                        if age_sec <= _TILE_L2_MINIO_TTL:
                            tile_bytes = body_bytes
                            cache_hit_src = 'MINIO'
                            cache.set(cache_key, tile_bytes, timeout=_TILE_L1_REDIS_TTL)
                        else:
                            stale_bytes = body_bytes
                except Exception:
                    pass

        if tile_bytes is None:
            try:
                resp = _get_tile_session().get(
                    f"https://tile.openstreetmap.org/{z}/{x}/{y}.png",
                    timeout=6,
                )
                if resp.status_code == 200 and len(resp.content) > 100:
                    tile_bytes = resp.content
                    cache_hit_src = 'ORIGIN'
                    cache.set(cache_key, tile_bytes, timeout=_TILE_L1_REDIS_TTL)
                    s3_client, bucket = _get_tile_minio()
                    if s3_client and bucket:
                        try:
                            s3_client.put_object(
                                Bucket=bucket,
                                Key=minio_key,
                                Body=tile_bytes,
                                ContentType='image/png',
                                CacheControl=f'public, max-age={_TILE_L2_MINIO_TTL}',
                            )
                        except Exception:
                            pass
                elif stale_bytes is not None:
                    tile_bytes = stale_bytes
                    cache_hit_src = 'MINIO_STALE'
                else:
                    return None, resp.status_code, 'MISS'
            except Exception:
                if stale_bytes is not None:
                    tile_bytes = stale_bytes
                    cache_hit_src = 'MINIO_STALE'
                else:
                    return None, 502, 'MISS'

        return tile_bytes, 200, cache_hit_src

    def _fetch_google_tile(self, z: int, x: int, y: int, api_key: str):
        # Cache Google tiles in Redis briefly (12h) to respect policy & save quota while keeping tiles fresh
        cache_key = f"gmaps_tile:v1:{z}:{x}:{y}"
        tile_bytes = cache.get(cache_key)
        if tile_bytes is not None:
            return tile_bytes, 200, 'REDIS'

        session_token = _get_google_tiles_session(api_key)
        if not session_token:
            return None, 502, 'NO_SESSION'

        try:
            resp = _get_tile_session().get(
                f"https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}",
                params={'session': session_token, 'key': api_key},
                timeout=6,
            )
            if resp.status_code == 400 or resp.status_code == 401:
                # Session may have expired — refresh once
                import hashlib
                key_hash = hashlib.md5(api_key.encode('utf-8')).hexdigest()[:10]
                cache.delete(f"gmaps:tiles:session:{key_hash}")
                session_token = _get_google_tiles_session(api_key)
                if session_token:
                    resp = _get_tile_session().get(
                        f"https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}",
                        params={'session': session_token, 'key': api_key},
                        timeout=6,
                    )
            if resp.status_code == 200 and len(resp.content) > 100:
                tile_bytes = resp.content
                cache.set(cache_key, tile_bytes, timeout=43200)  # 12h
                return tile_bytes, 200, 'GOOGLE_ORIGIN'
            return None, resp.status_code, 'GOOGLE_ERR'
        except Exception:
            return None, 502, 'GOOGLE_ERR'

    def get(self, request, z, x, y):
        from django.http import HttpResponse

        if z < 0 or z > 19 or x < 0 or y < 0:
            return HttpResponse(status=400)

        setting = PlatformSetting.get_settings()
        requested = (request.query_params.get('provider') or setting.map_tiles_provider or 'OSM').upper()
        if requested not in ('OSM', 'GOOGLE'):
            requested = 'OSM'
        g_server_key = (getattr(setting, 'google_maps_server_key', '') or '').strip()
        allow_fallback = bool(getattr(setting, 'map_auto_fallback_to_osm', True))
        versioned = bool(request.query_params.get('v'))

        used_provider = 'OSM'
        fallback_from = None
        tile_bytes = None
        status_code = 200
        cache_hit_src = 'MISS'

        if requested == 'GOOGLE':
            if g_server_key:
                tile_bytes, status_code, cache_hit_src = self._fetch_google_tile(z, x, y, g_server_key)
                if tile_bytes is not None:
                    used_provider = 'GOOGLE'
            if tile_bytes is None:
                if allow_fallback:
                    fallback_from = 'GOOGLE'
                    tile_bytes, status_code, cache_hit_src = self._fetch_osm_tile(z, x, y)
                else:
                    return HttpResponse(status=status_code or 502)
        else:
            tile_bytes, status_code, cache_hit_src = self._fetch_osm_tile(z, x, y)

        if tile_bytes is None:
            return HttpResponse(status=status_code or 502)

        http_resp = HttpResponse(tile_bytes, content_type='image/png')
        # Versioned URLs (?v=...) can be cached long-term safely; unversioned URLs (legacy installed apps) use short TTL so switches propagate fast
        max_age = 604800 if (versioned and used_provider == 'OSM') else (43200 if (versioned and used_provider == 'GOOGLE') else 300)
        http_resp['Cache-Control'] = f'public, max-age={max_age}'
        http_resp['Access-Control-Allow-Origin'] = '*'
        http_resp['X-Tile-Cache'] = cache_hit_src
        http_resp['X-Tile-Provider'] = used_provider
        if fallback_from:
            http_resp['X-Tile-Fallback'] = fallback_from
        return http_resp


class ReverseGeocodeView(APIView):
    """
    Arabic reverse geocoding:
    - Respects PlatformSetting.geocoding_provider ('GOOGLE' vs 'NOMINATIM')
    - Local-first PostGIS buildings/streets/areas + OSRM + Meilisearch when NOMINATIM or on fallback
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from .map_styles import local_reverse_geocode

        lat_raw = request.query_params.get('lat')
        lng_raw = request.query_params.get('lng')
        try:
            lat = float(lat_raw)
            lng = float(lng_raw)
        except (TypeError, ValueError):
            return Response({'display_name': ''}, status=status.HTTP_400_BAD_REQUEST)

        setting = PlatformSetting.get_settings()
        geo_provider = getattr(setting, 'geocoding_provider', 'NOMINATIM') or 'NOMINATIM'
        g_server_key = (getattr(setting, 'google_maps_server_key', '') or '').strip()
        allow_fallback = bool(getattr(setting, 'map_auto_fallback_to_osm', True))

        if geo_provider == 'GOOGLE' and g_server_key:
            g_cache_key = f"revgeo:google_v1:{round(lat, 5)}:{round(lng, 5)}"
            cached_g = cache.get(g_cache_key)
            if isinstance(cached_g, dict) and cached_g.get('display_name'):
                return Response({**cached_g, 'cached': True, 'provider': 'GOOGLE'})
            try:
                resp = _GEO_SESSION.get(
                    'https://maps.googleapis.com/maps/api/geocode/json',
                    params={'latlng': f"{lat},{lng}", 'key': g_server_key, 'language': 'ar'},
                    timeout=4,
                )
                if resp.status_code == 200:
                    data = resp.json() or {}
                    results = data.get('results') or []
                    if data.get('status') == 'OK' and results:
                        formatted = results[0].get('formatted_address') or ''
                        if formatted:
                            payload = {
                                'display_name': formatted,
                                'street': formatted,
                                'source': 'google',
                                'provider': 'GOOGLE',
                            }
                            cache.set(g_cache_key, payload, timeout=86400 * 7)
                            return Response({**payload, 'cached': False})
            except Exception:
                pass
            if not allow_fallback:
                return Response({'display_name': '', 'source': 'google', 'provider': 'GOOGLE', 'cached': False})

        # ~1.1m precision (5 decimal places) resolves individual buildings cleanly
        cache_key = f"revgeo:v5:{round(lat, 5)}:{round(lng, 5)}"
        cached = cache.get(cache_key)
        if isinstance(cached, dict):
            return Response({**cached, 'cached': True, 'provider': 'NOMINATIM'})
        if isinstance(cached, str) and cached:
            return Response({'display_name': cached, 'cached': True, 'source': 'cache', 'provider': 'NOMINATIM'})

        geo = local_reverse_geocode(lat, lng)
        if geo.get('display_name'):
            cache.set(cache_key, geo, timeout=2592000)  # 30 days

        return Response({**geo, 'cached': False, 'provider': 'NOMINATIM'})


def _resolve_public_origin(request) -> str:
    host = request.get_host()
    scheme = 'https' if request.is_secure() else request.scheme
    if scheme == 'http' and host.endswith('.nip.io') and ':' not in host:
        scheme = 'https'
    return f"{scheme}://{host}"


class MapStyleView(APIView):
    """Serves dynamic MapLibre Style v8 JSON pointing to self-hosted Martin PMTiles & Arabic Tajawal fonts."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, theme='light'):
        from django.http import JsonResponse
        from .map_styles import build_maplibre_style

        clean_theme = 'dark' if str(theme).lower() == 'dark' else 'light'
        app_ctx = str(request.query_params.get('app') or 'customer').lower()
        if app_ctx not in ('customer', 'driver', 'supervisor'):
            app_ctx = 'customer'
        on_trip_raw = str(request.query_params.get('on_trip') or '').lower()
        on_trip = on_trip_raw in ('1', 'true', 'yes')
        origin = _resolve_public_origin(request)
        style_doc = build_maplibre_style(clean_theme, origin, app_ctx=app_ctx, on_trip=on_trip)
        resp = JsonResponse(style_doc)
        resp['Cache-Control'] = 'public, max-age=60'
        resp['Access-Control-Allow-Origin'] = '*'
        return resp


_ALLOWED_MAP_VENDOR_FILES = {
    'leaflet.css': 'text/css; charset=utf-8',
    'leaflet.js': 'application/javascript; charset=utf-8',
    'maplibre-gl.css': 'text/css; charset=utf-8',
    'maplibre-gl.js': 'application/javascript; charset=utf-8',
    'leaflet-maplibre-gl.js': 'application/javascript; charset=utf-8',
    'mapbox-gl-rtl-text.js': 'application/javascript; charset=utf-8',
    'ofm.json': 'application/json; charset=utf-8',
    'ofm.png': 'image/png',
    'ofm@2x.json': 'application/json; charset=utf-8',
    'ofm@2x.png': 'image/png',
}


class MapVendorAssetView(APIView):
    """Serves pinned local browser bundles for Leaflet + MapLibre GL JS + RTL shaping (zero external CDN needed)."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, filename):
        from django.conf import settings
        from django.http import HttpResponse

        content_type = _ALLOWED_MAP_VENDOR_FILES.get(filename)
        if not content_type:
            return HttpResponse(status=404)

        asset_path = settings.BASE_DIR / 'static' / 'map-vendor' / filename
        if not asset_path.is_file():
            return HttpResponse(status=404)

        resp = HttpResponse(asset_path.read_bytes(), content_type=content_type)
        resp['Cache-Control'] = 'public, max-age=2592000'
        resp['Access-Control-Allow-Origin'] = '*'
        return resp

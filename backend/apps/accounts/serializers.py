import math
import re
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from django.contrib.auth import authenticate
from rest_framework_simplejwt.tokens import RefreshToken
from core.image_utils import build_imgproxy_url
from .models import User, Address, PlatformSetting

_ARABIC_DIGITS_TRANS = str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
_EG_E164_RE = re.compile(r'^\+20(10|11|12|15)\d{8}$')
_USERNAME_RE = re.compile(r'^[a-zA-Z0-9_.]{3,30}$')


def normalize_digits(value: str) -> str:
    return str(value or '').translate(_ARABIC_DIGITS_TRANS)


def normalize_egyptian_phone(raw_value: str) -> str:
    """Convert valid Egyptian mobile inputs (01..., +201..., 201..., 00201...) to +201XXXXXXXXX."""
    cleaned = re.sub(r'[\s\-\(\)]+', '', normalize_digits(raw_value).strip())
    if not cleaned:
        return ''
    if cleaned.startswith('0020'):
        cleaned = '+20' + cleaned[4:]
    elif cleaned.startswith('+200') and len(cleaned) == 14:
        cleaned = '+20' + cleaned[4:]
    elif cleaned.startswith('20') and len(cleaned) == 12:
        cleaned = '+' + cleaned
    elif cleaned.startswith('0') and len(cleaned) == 11:
        cleaned = '+20' + cleaned[1:]
    elif len(cleaned) == 10 and cleaned[0] == '1':
        cleaned = '+20' + cleaned
    return cleaned


def validate_username_value(raw_value: str, exclude_pk=None) -> str:
    clean = normalize_digits(raw_value).strip()
    if not _USERNAME_RE.match(clean):
        raise serializers.ValidationError(
            'اسم المستخدم يجب أن يكون من 3 إلى 30 حرفاً (حروف إنجليزية وأرقام و _ أو . فقط بدون مسافات).'
        )
    qs = User.objects.filter(username__iexact=clean)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    existing = qs.first()
    if existing:
        if getattr(existing, 'scheduled_deletion_at', None):
            raise serializers.ValidationError(
                'اسم المستخدم مرتبط بحساب مجدول للحذف خلال 30 يوماً؛ يمكنك تسجيل الدخول لاستعادته.'
            )
        raise serializers.ValidationError('اسم المستخدم هذا مسجل مسبقاً، يرجى اختيار اسم آخر.')
    return clean


def validate_egyptian_phone_value(raw_value: str, required: bool = True, exclude_pk=None):
    raw = str(raw_value or '').strip()
    if not raw:
        if required:
            raise serializers.ValidationError('رقم الموبايل مطلوب.')
        return ''
    e164 = normalize_egyptian_phone(raw)
    if not _EG_E164_RE.match(e164):
        raise serializers.ValidationError(
            'رقم الموبايل غير صحيح؛ يجب إدخال رقم مصري صحيح يبدأ بـ 010 أو 011 أو 012 أو 015 (11 رقماً).'
        )
    local_10 = e164[-10:]
    qs = User.objects.filter(Q(phone_number=e164) | Q(phone_number__endswith=local_10))
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    existing = qs.first()
    if existing:
        if getattr(existing, 'scheduled_deletion_at', None):
            raise serializers.ValidationError(
                'رقم الموبايل مرتبط بحساب مجدول للحذف خلال 30 يوماً؛ يمكنك تسجيل الدخول لاستعادته.'
            )
        raise serializers.ValidationError('رقم الموبايل هذا مسجل مسبقاً بحساب آخر.')
    return e164


class PendingAccountDeletionError(Exception):
    def __init__(self, payload: dict):
        self.payload = payload
        super().__init__(payload.get('error', 'Account is pending deletion'))

class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'first_name',
            'last_name',
            'email',
            'phone_number',
            'role',
            'avatar',
            'is_superuser',
            'is_staff',
        ]
        read_only_fields = ['id', 'role', 'is_superuser', 'is_staff']

    def validate_username(self, value):
        return validate_username_value(value, exclude_pk=self.instance.pk if self.instance else None)

    def validate_phone_number(self, value):
        clean = (value or '').strip()
        if not clean:
            return None
        if self.instance is not None and clean == (self.instance.phone_number or '').strip():
            return clean
        return validate_egyptian_phone_value(
            clean,
            required=False,
            exclude_pk=self.instance.pk if self.instance else None,
        )

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        request = self.context.get('request')
        if getattr(instance, 'avatar', None):
            avatar_url = ret.get('avatar') or instance.avatar.url
            proxied = build_imgproxy_url(avatar_url, request=request, width=256, height=256, quality=78)
            if proxied and '/imgproxy/' in proxied:
                ret['avatar'] = proxied
            else:
                from apps.support.services import build_support_attachment_url
                ret['avatar'] = build_support_attachment_url(instance.avatar, request=request) or proxied
        else:
            ret['avatar'] = None
        return ret


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=6)
    phone_number = serializers.CharField(required=True, allow_blank=False)
    first_name = serializers.CharField(required=True, allow_blank=False, min_length=2)

    class Meta:
        model = User
        fields = ['username', 'password', 'first_name', 'last_name', 'email', 'phone_number']
        extra_kwargs = {
            'phone_number': {'validators': []},
            'username': {'validators': []},
        }

    def validate_username(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            return ''
        return validate_username_value(cleaned)

    def validate_phone_number(self, value):
        return validate_egyptian_phone_value(value, required=True)

    def create(self, validated_data):
        password = validated_data.pop('password')
        validated_data.pop('role', None)
        try:
            user = User.objects.create_user(password=password, role=User.Roles.CUSTOMER, **validated_data)
            return user
        except Exception as e:
            from django.db import IntegrityError
            if isinstance(e, IntegrityError):
                err_str = str(e).lower()
                if 'phone_number' in err_str:
                    raise serializers.ValidationError({"phone_number": ["رقم الهاتف هذا مسجل مسبقاً بحساب آخر"]})
                if 'username' in err_str:
                    raise serializers.ValidationError({"username": ["اسم المستخدم هذا مسجل مسبقاً"]})
            raise serializers.ValidationError({"detail": "فشل إنشاء الحساب، يرجى التحقق من صحة البيانات"})


class DriverRegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=6)
    phone_number = serializers.CharField(required=True, allow_blank=False)
    whatsapp_number = serializers.CharField(required=True, allow_blank=False)
    first_name = serializers.CharField(required=True, allow_blank=False, min_length=2)
    last_name = serializers.CharField(required=True, allow_blank=False, min_length=2)
    national_id = serializers.CharField(required=True, allow_blank=False, max_length=32)
    id_document_type = serializers.ChoiceField(
        choices=['NATIONAL_ID', 'PASSPORT', 'BIRTH_CERTIFICATE'],
        default='NATIONAL_ID',
    )
    vehicle_type = serializers.ChoiceField(choices=['MOTORCYCLE', 'CAR', 'BICYCLE'], default='MOTORCYCLE')
    license_plate = serializers.CharField(max_length=50, required=False, allow_blank=True, default='')
    personal_photo = serializers.ImageField(required=True, write_only=True)
    id_document_front = serializers.ImageField(required=True, write_only=True)
    id_document_back = serializers.ImageField(required=False, allow_null=True, write_only=True)
    vehicle_photo = serializers.ImageField(required=False, allow_null=True, write_only=True)
    plate_photo = serializers.ImageField(required=False, allow_null=True, write_only=True)
    selfie_with_vehicle_photo = serializers.ImageField(required=False, allow_null=True, write_only=True)

    class Meta:
        model = User
        fields = [
            'username',
            'password',
            'first_name',
            'last_name',
            'email',
            'phone_number',
            'whatsapp_number',
            'national_id',
            'id_document_type',
            'vehicle_type',
            'license_plate',
            'personal_photo',
            'id_document_front',
            'id_document_back',
            'vehicle_photo',
            'plate_photo',
            'selfie_with_vehicle_photo',
        ]
        extra_kwargs = {
            'phone_number': {'validators': []},
            'username': {'validators': []},
        }

    def validate_username(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            return ''
        return validate_username_value(cleaned)

    def validate_phone_number(self, value):
        return validate_egyptian_phone_value(value, required=True)

    def validate_whatsapp_number(self, value):
        e164 = normalize_egyptian_phone(str(value or '').strip())
        if not e164 or not _EG_E164_RE.match(e164):
            raise serializers.ValidationError(
                'رقم الواتساب غير صحيح؛ أدخل رقم موبايل مصري صحيح يبدأ بـ 010 أو 011 أو 012 أو 015.'
            )
        return e164

    def validate(self, attrs):
        from apps.deliveries.models import DriverProfile

        doc_type = attrs.get('id_document_type') or 'NATIONAL_ID'
        raw_nid = normalize_digits(attrs.get('national_id', '')).replace(' ', '').strip()
        if doc_type in ('NATIONAL_ID', 'BIRTH_CERTIFICATE'):
            if not re.match(r'^[23]\d{13}$', raw_nid):
                raise serializers.ValidationError({
                    'national_id': 'الرقم القومي يجب أن يتكون من 14 رقماً مصرياً صحيحاً يبدأ بـ 2 أو 3.'
                })
        else:
            if not re.match(r'^[a-zA-Z0-9]{6,20}$', raw_nid):
                raise serializers.ValidationError({
                    'national_id': 'رقم جواز السفر يجب أن يكون من 6 إلى 20 حرفاً أو رقماً.'
                })

        if (
            DriverProfile.objects.filter(national_id__iexact=raw_nid)
            .exclude(user__username__startswith='deleted_')
            .exclude(approval_status=DriverProfile.ApprovalStatus.REJECTED)
            .exists()
        ):
            raise serializers.ValidationError({
                'national_id': 'الرقم القومي / رقم المستند مسجل بالفعل لحساب أو طلب كابتن آخر.'
            })
        attrs['national_id'] = raw_nid.upper() if doc_type == 'PASSPORT' else raw_nid

        if doc_type == 'NATIONAL_ID' and not attrs.get('id_document_back'):
            raise serializers.ValidationError({
                'id_document_back': 'صورة ظهر البطاقة الشخصية مطلوبة.'
            })

        vehicle_type = attrs.get('vehicle_type') or 'MOTORCYCLE'
        license_plate = normalize_digits(attrs.get('license_plate', '')).strip()
        attrs['license_plate'] = license_plate
        if vehicle_type in ('MOTORCYCLE', 'CAR'):
            if len(license_plate) < 2:
                raise serializers.ValidationError({
                    'license_plate': 'رقم اللوحة المرورية مطلوب للموتوسيكل والسيارة.'
                })
            if not attrs.get('vehicle_photo'):
                raise serializers.ValidationError({
                    'vehicle_photo': 'صورة المركبة مطلوبة.'
                })
            if not attrs.get('plate_photo'):
                raise serializers.ValidationError({
                    'plate_photo': 'صورة اللوحة مطلوبة.'
                })
            if not attrs.get('selfie_with_vehicle_photo'):
                raise serializers.ValidationError({
                    'selfie_with_vehicle_photo': 'صورة الكابتن مع المركبة واللوحة مطلوبة.'
                })

        for field_name, label in (
            ('personal_photo', 'الصورة الشخصية'),
            ('id_document_front', 'صورة إثبات الهوية (الأمام)'),
            ('id_document_back', 'صورة إثبات الهوية (الخلف)'),
            ('vehicle_photo', 'صورة المركبة'),
            ('plate_photo', 'صورة اللوحة المرورية'),
            ('selfie_with_vehicle_photo', 'صورة الكابتن مع المركبة واللوحة'),
        ):
            if attrs.get(field_name):
                _validate_kyc_upload(attrs[field_name], label)

        return attrs

    def create(self, validated_data):
        from django.db import IntegrityError, transaction
        from apps.deliveries.models import DriverProfile

        vehicle_type = validated_data.pop('vehicle_type', 'MOTORCYCLE')
        license_plate = validated_data.pop('license_plate', '')
        whatsapp_number = validated_data.pop('whatsapp_number', '')
        national_id = validated_data.pop('national_id', '')
        id_document_type = validated_data.pop('id_document_type', 'NATIONAL_ID')
        personal_photo = validated_data.pop('personal_photo', None)
        id_document_front = validated_data.pop('id_document_front', None)
        id_document_back = validated_data.pop('id_document_back', None)
        vehicle_photo = validated_data.pop('vehicle_photo', None)
        plate_photo = validated_data.pop('plate_photo', None)
        selfie_with_vehicle_photo = validated_data.pop('selfie_with_vehicle_photo', None)
        password = validated_data.pop('password')

        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    password=password,
                    role=User.Roles.DRIVER,
                    is_active=False,  # pending supervisor approval
                    **validated_data
                )

                DriverProfile.objects.create(
                    user=user,
                    vehicle_type=vehicle_type,
                    license_plate=license_plate,
                    whatsapp_number=whatsapp_number,
                    national_id=national_id,
                    id_document_type=id_document_type,
                    personal_photo=personal_photo,
                    id_document_front=id_document_front,
                    id_document_back=id_document_back,
                    vehicle_photo=vehicle_photo,
                    plate_photo=plate_photo,
                    selfie_with_vehicle_photo=selfie_with_vehicle_photo,
                    approval_status=DriverProfile.ApprovalStatus.PENDING,
                    is_online=False,
                    is_busy=False
                )
            return user
        except IntegrityError as exc:
            err_str = str(exc).lower()
            if 'phone_number' in err_str:
                raise serializers.ValidationError({'phone_number': ['رقم الموبايل هذا مسجل مسبقاً بحساب آخر.']})
            if 'username' in err_str:
                raise serializers.ValidationError({'username': ['اسم المستخدم هذا مسجل مسبقاً.']})
            if 'national_id' in err_str:
                raise serializers.ValidationError({'national_id': ['الرقم القومي / رقم المستند مسجل بالفعل.']})
            raise serializers.ValidationError({'detail': 'فشل تسجيل طلب الكابتن، يرجى التحقق من صحة البيانات.'})


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField(write_only=True)
    restore_account = serializers.BooleanField(required=False, default=False)

    def validate(self, data):
        login_input = normalize_digits(data.get('username', '')).strip()
        password = str(data.get('password', ''))
        if not login_input or not password:
            raise serializers.ValidationError("يرجى إدخال اسم المستخدم أو رقم الموبايل وكلمة المرور.")

        passwords_to_try = [password]
        if password.strip() != password:
            passwords_to_try.append(password.strip())

        # Collect candidate users across username, email, and normalized phone without stopping at a mismatched .first()
        candidates = []
        seen_ids = set()

        def _add_qs(qs):
            for obj in qs:
                if obj.pk not in seen_ids:
                    seen_ids.add(obj.pk)
                    candidates.append(obj)

        _add_qs(User.objects.filter(username__exact=login_input))
        _add_qs(User.objects.filter(username__iexact=login_input))
        if '@' in login_input:
            _add_qs(User.objects.filter(email__iexact=login_input))

        digits = re.sub(r'\D', '', login_input)
        if len(digits) >= 7:
            normalized_eg = normalize_egyptian_phone(login_input)
            phone_query = Q(phone_number=login_input)
            if normalized_eg:
                phone_query |= Q(phone_number=normalized_eg)
            if len(digits) >= 10:
                phone_query |= Q(phone_number__endswith=digits[-10:])
            else:
                phone_query |= Q(phone_number__endswith=digits)
            _add_qs(User.objects.filter(phone_query))

        user = None
        for cand in candidates:
            for p in passwords_to_try:
                if cand.check_password(p):
                    user = cand
                    break
            if user is not None:
                break

        if not user:
            raise serializers.ValidationError("اسم المستخدم أو كلمة المرور غير صحيحة")

        restored = False
        if not user.is_active:
            if getattr(user, 'username', '').startswith('deleted_'):
                raise serializers.ValidationError("تم حذف هذا الحساب نهائياً.")

            scheduled_at = getattr(user, 'scheduled_deletion_at', None)
            if scheduled_at is not None:
                from .account_lifecycle import anonymize_and_deactivate_user, restore_scheduled_deletion

                now = timezone.now()
                if scheduled_at <= now:
                    anonymize_and_deactivate_user(user, reason=user.deletion_reason or 'اكتمال مهلة الـ 30 يوماً')
                    raise serializers.ValidationError("انتهت مهلة الـ 30 يوماً وتم حذف هذا الحساب نهائياً.")

                remaining_seconds = max(0.0, (scheduled_at - now).total_seconds())
                days_remaining = max(1, math.ceil(remaining_seconds / 86400.0))
                scheduled_date_str = timezone.localtime(scheduled_at).strftime('%Y-%m-%d')

                if user.role == User.Roles.DRIVER:
                    msg = (
                        f"حساب الكابتن معطّل ومجدول للحذف النهائي بتاريخ {scheduled_date_str} "
                        f"(متبقي {days_remaining} يوم). يرجى التواصل مع مشرف العمليات لإلغاء الحذف."
                    )
                    raise PendingAccountDeletionError({
                        'code': 'DRIVER_PENDING_DELETION',
                        'error': msg,
                        'detail': msg,
                        'scheduled_deletion_at': scheduled_at.isoformat(),
                        'scheduled_date_str': scheduled_date_str,
                        'days_remaining': days_remaining,
                        'can_restore': False,
                    })

                if data.get('restore_account'):
                    restore_scheduled_deletion(user, actor=user, reactivate=True)
                    user.refresh_from_db()
                    restored = True
                else:
                    msg = (
                        f"حسابك معطّل ومجدول للحذف النهائي بتاريخ {scheduled_date_str} "
                        f"(متبقي {days_remaining} يوم). يمكنك استعادة حسابك وإلغاء الحذف الآن."
                    )
                    raise PendingAccountDeletionError({
                        'code': 'ACCOUNT_PENDING_DELETION',
                        'error': msg,
                        'detail': msg,
                        'scheduled_deletion_at': scheduled_at.isoformat(),
                        'scheduled_date_str': scheduled_date_str,
                        'days_remaining': days_remaining,
                        'can_restore': True,
                    })
            else:
                if user.role == User.Roles.DRIVER:
                    from .pending_tokens import make_driver_pending_token, serialize_pending_driver_profile
                    from apps.deliveries.suspension_service import auto_lift_expired_suspension

                    profile = getattr(user, 'driver_profile', None)
                    suspension_lifted = False
                    if profile and auto_lift_expired_suspension(profile):
                        user.refresh_from_db()
                        if user.is_active:
                            suspension_lifted = True

                    if not suspension_lifted:
                        approval_status = getattr(profile, 'approval_status', 'PENDING') or 'PENDING'
                        rejection_reason = (getattr(profile, 'rejection_reason', '') or '').strip()
                        suspension_type = getattr(profile, 'suspension_type', 'NONE') or 'NONE'
                        suspension_reason = (getattr(profile, 'suspension_reason', '') or '').strip()
                        suspended_until = getattr(profile, 'suspended_until', None)
                        profile_summary = serialize_pending_driver_profile(profile, request=self.context.get('request'))

                        if approval_status == 'REJECTED':
                            msg = (
                                f"تم رفض طلب انضمام الكابتن: {rejection_reason}"
                                if rejection_reason
                                else "تم رفض طلب انضمام الكابتن حالياً؛ يرجى التواصل مع الدعم الفني."
                            )
                            raise PendingAccountDeletionError({
                                'code': 'DRIVER_REJECTED',
                                'error': msg,
                                'detail': msg,
                                'approval_status': 'REJECTED',
                                'rejection_reason': rejection_reason,
                                'pending_token': make_driver_pending_token(user.id),
                                'user': UserSerializer(user, context=self.context).data,
                                'driver_profile': profile_summary,
                            })
                        if approval_status == 'PENDING':
                            msg = "حساب الكابتن قيد المراجعة والاعتماد حالياً من قِبل الإدارة، سيتم إشعارك فور تفعيله."
                            raise PendingAccountDeletionError({
                                'code': 'DRIVER_PENDING_APPROVAL',
                                'error': msg,
                                'detail': msg,
                                'approval_status': 'PENDING',
                                'rejection_reason': '',
                                'pending_token': make_driver_pending_token(user.id),
                                'user': UserSerializer(user, context=self.context).data,
                                'driver_profile': profile_summary,
                            })
                        # Approved driver who is suspended (TEMPORARY / INDEFINITE / PERMANENT) or deactivated
                        effective_susp = suspension_type if suspension_type != 'NONE' else 'INDEFINITE'
                        if effective_susp == 'PERMANENT':
                            msg = f"تم تعطيل حساب الكابتن نهائياً: {suspension_reason}" if suspension_reason else "تم تعطيل حساب الكابتن نهائياً من قِبل الإدارة."
                        elif effective_susp == 'TEMPORARY':
                            msg = f"حسابك موقوف مؤقتاً عن العمل: {suspension_reason}" if suspension_reason else "حسابك موقوف مؤقتاً عن العمل من قِبل الإدارة."
                        else:
                            msg = f"حسابك موقوف عن العمل حالياً: {suspension_reason}" if suspension_reason else "تم إيقاف حساب الكابتن عن العمل من قِبل الإدارة، يمكنك التواصل مع الدعم الفني."
                        raise PendingAccountDeletionError({
                            'code': 'DRIVER_SUSPENDED',
                            'error': msg,
                            'detail': msg,
                            'approval_status': 'APPROVED',
                            'suspension_type': effective_susp,
                            'suspended_until': suspended_until.isoformat() if suspended_until else None,
                            'suspension_reason': suspension_reason,
                            'pending_token': make_driver_pending_token(user.id),
                            'user': UserSerializer(user, context=self.context).data,
                            'driver_profile': profile_summary,
                        })
                elif user.role == User.Roles.MERCHANT:
                    from .pending_tokens import make_merchant_pending_token
                    from apps.restaurants.models import Restaurant

                    rest = Restaurant.objects.filter(owner=user).order_by('-created_at').first()
                    if rest is not None:
                        approval_status = getattr(rest, 'approval_status', 'APPROVED') or 'APPROVED'
                        rejection_reason = (getattr(rest, 'rejection_reason', '') or '').strip()
                        if approval_status == Restaurant.ApprovalStatus.REJECTED:
                            msg = (
                                f"تم رفض طلب انضمام المتجر: {rejection_reason}"
                                if rejection_reason
                                else "تم رفض طلب انضمام المتجر حالياً؛ يرجى التواصل مع الدعم الفني."
                            )
                            raise PendingAccountDeletionError({
                                'code': 'MERCHANT_REJECTED',
                                'error': msg,
                                'detail': msg,
                                'approval_status': 'REJECTED',
                                'rejection_reason': rejection_reason,
                                'pending_token': make_merchant_pending_token(user.id),
                                'user_id': str(user.id),
                                'store_id': str(rest.id),
                                'store_name': rest.name,
                                'business_kind': rest.business_kind,
                                'user': UserSerializer(user, context=self.context).data,
                            })
                        if approval_status == Restaurant.ApprovalStatus.PENDING:
                            msg = "طلب انضمام متجرك قيد المراجعة حالياً من قِبل الإدارة، سيتم إشعارك فور تفعيله."
                            raise PendingAccountDeletionError({
                                'code': 'MERCHANT_PENDING_APPROVAL',
                                'error': msg,
                                'detail': msg,
                                'approval_status': 'PENDING',
                                'rejection_reason': '',
                                'pending_token': make_merchant_pending_token(user.id),
                                'user_id': str(user.id),
                                'store_id': str(rest.id),
                                'store_name': rest.name,
                                'business_kind': rest.business_kind,
                                'user': UserSerializer(user, context=self.context).data,
                            })
                    raise serializers.ValidationError(
                        "حساب المتجر معطّل حالياً من قِبل الإدارة، يرجى التواصل مع الدعم الفني."
                    )
                elif user.role == User.Roles.AGENCY_MANAGER:
                    from .pending_tokens import make_agency_pending_token
                    from apps.deliveries.models import FleetAgency

                    agency = FleetAgency.objects.filter(manager_user=user).order_by('-created_at').first()
                    if agency is not None:
                        approval_status = getattr(agency, 'approval_status', 'APPROVED') or 'APPROVED'
                        rejection_reason = (getattr(agency, 'rejection_reason', '') or '').strip()
                        if approval_status == FleetAgency.ApprovalStatus.REJECTED:
                            msg = (
                                f"تم رفض طلب انضمام مكتب التوصيل: {rejection_reason}"
                                if rejection_reason
                                else "تم رفض طلب انضمام مكتب التوصيل حالياً؛ يرجى التواصل مع الدعم الفني."
                            )
                            raise PendingAccountDeletionError({
                                'code': 'AGENCY_REJECTED',
                                'error': msg,
                                'detail': msg,
                                'approval_status': 'REJECTED',
                                'rejection_reason': rejection_reason,
                                'pending_token': make_agency_pending_token(user.id),
                                'user_id': str(user.id),
                                'agency_id': str(agency.id),
                                'agency_name': agency.name,
                                'user': UserSerializer(user, context=self.context).data,
                            })
                        if approval_status == FleetAgency.ApprovalStatus.PENDING:
                            msg = "طلب انضمام مكتب التوصيل قيد المراجعة حالياً من قِبل الإدارة، سيتم إشعارك فور تفعيله."
                            raise PendingAccountDeletionError({
                                'code': 'AGENCY_PENDING_APPROVAL',
                                'error': msg,
                                'detail': msg,
                                'approval_status': 'PENDING',
                                'rejection_reason': '',
                                'pending_token': make_agency_pending_token(user.id),
                                'user_id': str(user.id),
                                'agency_id': str(agency.id),
                                'agency_name': agency.name,
                                'user': UserSerializer(user, context=self.context).data,
                            })
                    raise serializers.ValidationError(
                        "تم تعطيل حساب مكتب التوصيل من قِبل الإدارة، يرجى التواصل مع الدعم الفني."
                    )
                else:
                    raise serializers.ValidationError("تم تعطيل هذا الحساب، يرجى التواصل مع الدعم الفني.")

        self.user = user
        refresh = RefreshToken.for_user(user)
        return {
            'user': UserSerializer(user, context=self.context).data,
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'restored': restored,
        }


class AddressSerializer(serializers.ModelSerializer):
    class Meta:
        model = Address
        fields = ['id', 'title', 'street', 'building_number', 'floor', 'apartment_number', 'delivery_instructions', 'latitude', 'longitude', 'is_default']
        read_only_fields = ['id']

    def to_internal_value(self, data):
        if hasattr(data, 'copy'):
            mutable = data.copy()
        elif isinstance(data, dict):
            mutable = dict(data)
        else:
            mutable = data
        if isinstance(mutable, dict) or hasattr(mutable, '__setitem__'):
            for coord_key in ('latitude', 'longitude'):
                raw = mutable.get(coord_key)
                if raw is not None and raw != '':
                    try:
                        mutable[coord_key] = f"{round(float(raw), 6):.6f}"
                    except (TypeError, ValueError):
                        pass
        return super().to_internal_value(mutable)

    def validate(self, attrs):
        lat = attrs.get('latitude')
        lng = attrs.get('longitude')
        if lat is not None and lng is not None:
            from apps.restaurants.models import DeliveryZone
            all_active_zones = list(DeliveryZone.objects.filter(is_active=True))
            if all_active_zones:
                polygon_zones = [z for z in all_active_zones if len(z.coordinates_list) >= 3]
                if not any(z.contains_point(float(lat), float(lng)) for z in polygon_zones):
                    raise serializers.ValidationError({
                        'non_field_errors': ['التوصيل غير متوفر في هذه المنطقة في الوقت الحالي.']
                    })
        return attrs


class PlatformSettingPublicSerializer(serializers.ModelSerializer):
    has_google_server_key = serializers.SerializerMethodField()
    effective_map_tiles_provider = serializers.SerializerMethodField()

    class Meta:
        model = PlatformSetting
        fields = [
            'google_maps_client_key',
            'has_google_server_key',
            'map_tiles_provider',
            'effective_map_tiles_provider',
            'routing_provider',
            'geocoding_provider',
            'map_auto_fallback_to_osm',
            'map_config_version',
            'customer_show_in_app_map',
            'customer_show_external_google_maps_btn',
            'driver_show_in_app_map',
            'driver_show_external_nav_btn',
            'driver_default_nav_app',
            'map_show_stores_customer',
            'map_show_stores_driver',
            'map_show_stores_supervisor',
            'map_hide_stores_driver_on_trip',
            'map_stores_color',
            'map_stores_style',
            'default_search_radius_km',
            'platform_commission_percent',
        ]

    def get_has_google_server_key(self, obj) -> bool:
        return bool((getattr(obj, 'google_maps_server_key', '') or '').strip())

    def get_effective_map_tiles_provider(self, obj) -> str:
        has_key = bool((getattr(obj, 'google_maps_server_key', '') or '').strip())
        if getattr(obj, 'map_tiles_provider', 'OSM') == 'GOOGLE' and has_key:
            return 'GOOGLE'
        return 'OSM'


def _validate_kyc_upload(file_obj, label: str):
    if not file_obj:
        return file_obj
    max_bytes = 10 * 1024 * 1024  # 10MB
    size = getattr(file_obj, 'size', 0) or 0
    if size > max_bytes:
        raise serializers.ValidationError(f'حجم {label} يجب ألا يتجاوز 10 ميجابايت.')
    content_type = str(getattr(file_obj, 'content_type', '') or '').lower()
    if content_type and not content_type.startswith('image/'):
        raise serializers.ValidationError(f'يجب أن يكون ملف {label} صورة صالحة (JPG / PNG / WebP).')
    return file_obj


class PartnerRegisterSerializer(serializers.Serializer):
    """Creates a pending Merchant user (or links the currently authenticated user) + Restaurant/Home-Based business with full KYC documents."""
    link_current_account = serializers.BooleanField(required=False, default=False)
    username = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, default='')
    first_name = serializers.CharField(max_length=150, min_length=2)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    phone_number = serializers.CharField(max_length=25)
    whatsapp_number = serializers.CharField(max_length=25)
    email = serializers.EmailField(required=False, allow_blank=True, default='')

    # Owner KYC
    owner_national_id = serializers.CharField(max_length=32)
    owner_id_document_type = serializers.ChoiceField(
        choices=['NATIONAL_ID', 'PASSPORT', 'BIRTH_CERTIFICATE'],
        default='NATIONAL_ID',
    )
    owner_personal_photo = serializers.ImageField(required=True, write_only=True)
    owner_id_document_front = serializers.ImageField(required=True, write_only=True)
    owner_id_document_back = serializers.ImageField(required=False, allow_null=True, write_only=True)

    # Business details
    business_kind = serializers.ChoiceField(
        choices=['COMMERCIAL_STORE', 'HOME_BASED'],
        default='COMMERCIAL_STORE',
    )
    store_name = serializers.CharField(max_length=255)
    store_type = serializers.CharField(max_length=50, required=False, default='RESTAURANT')
    sector_id = serializers.UUIDField(required=False, allow_null=True)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    logo = serializers.ImageField(required=False, allow_null=True, write_only=True)
    address_text = serializers.CharField(max_length=255)
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    delivery_zone_id = serializers.UUIDField(required=False, allow_null=True)
    delivery_mode = serializers.ChoiceField(
        choices=['PLATFORM_MANAGED', 'STORE_OWN_FLEET'],
        default='PLATFORM_MANAGED'
    )
    payout_bank_details = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    commercial_register = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    tax_number = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')

    # Conditional business / product sample KYC photos
    storefront_photo = serializers.ImageField(required=False, allow_null=True, write_only=True)
    interior_photo = serializers.ImageField(required=False, allow_null=True, write_only=True)
    commercial_register_photo = serializers.ImageField(required=False, allow_null=True, write_only=True)
    tax_card_photo = serializers.ImageField(required=False, allow_null=True, write_only=True)
    product_sample_photo_1 = serializers.ImageField(required=False, allow_null=True, write_only=True)
    product_sample_photo_2 = serializers.ImageField(required=False, allow_null=True, write_only=True)

    def to_internal_value(self, data):
        mutable = data.copy() if hasattr(data, 'copy') else (dict(data) if isinstance(data, dict) else data)
        if isinstance(mutable, dict) or hasattr(mutable, '__setitem__'):
            for coord_key in ('latitude', 'longitude'):
                raw = mutable.get(coord_key)
                if raw is not None and raw != '':
                    try:
                        mutable[coord_key] = f"{round(float(raw), 6):.6f}"
                    except (TypeError, ValueError):
                        pass
        return super().to_internal_value(mutable)

    def validate_username(self, value):
        cleaned = str(value or '').strip()
        if not cleaned:
            return ''
        return validate_username_value(cleaned)

    def validate_phone_number(self, value):
        return validate_egyptian_phone_value(value, required=True)

    def validate_whatsapp_number(self, value):
        e164 = normalize_egyptian_phone(str(value or '').strip())
        if not e164 or not _EG_E164_RE.match(e164):
            raise serializers.ValidationError(
                'رقم الواتساب غير صحيح؛ أدخل رقم موبايل مصري صحيح يبدأ بـ 010 أو 011 أو 012 أو 015.'
            )
        return e164

    def validate(self, attrs):
        from apps.restaurants.models import DeliveryZone

        request = self.context.get('request')
        auth_user = (
            request.user
            if (request and getattr(request, 'user', None) and request.user.is_authenticated)
            else None
        )
        link_existing = bool(auth_user and (attrs.get('link_current_account') or not str(attrs.get('username') or '').strip()))
        if link_existing:
            attrs['_existing_user'] = auth_user
        else:
            raw_username = str(attrs.get('username') or '').strip()
            raw_password = str(attrs.get('password') or '')
            if not raw_username:
                raise serializers.ValidationError({'username': 'اسم المستخدم مطلوب لإنشاء حساب التاجر.'})
            if len(raw_password) < 6:
                raise serializers.ValidationError({'password': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.'})
            attrs['_existing_user'] = None

        doc_type = attrs.get('owner_id_document_type') or 'NATIONAL_ID'
        raw_nid = normalize_digits(attrs.get('owner_national_id', '')).replace(' ', '').strip()
        if doc_type == 'NATIONAL_ID':
            if not re.match(r'^[23]\d{13}$', raw_nid):
                raise serializers.ValidationError({
                    'owner_national_id': 'الرقم القومي يجب أن يتكون من 14 رقماً مصرياً صحيحاً يبدأ بـ 2 أو 3.'
                })
        elif doc_type == 'PASSPORT':
            if not re.match(r'^[a-zA-Z0-9]{6,20}$', raw_nid):
                raise serializers.ValidationError({
                    'owner_national_id': 'رقم جواز السفر يجب أن يكون من 6 إلى 20 حرفاً أو رقماً.'
                })
        else:  # BIRTH_CERTIFICATE
            if not re.match(r'^[23]\d{13}$', raw_nid) and len(raw_nid) < 6:
                raise serializers.ValidationError({
                    'owner_national_id': 'أدخل الرقم القومي المدوّن في شهادة الميلاد (14 رقماً) أو رقم القيد الصحيح.'
                })
        attrs['owner_national_id'] = raw_nid.upper() if doc_type == 'PASSPORT' else raw_nid

        # Validate image sizes and content types
        for field_name, label in (
            ('owner_personal_photo', 'الصورة الشخصية'),
            ('owner_id_document_front', 'صورة إثبات الهوية (الأمام)'),
            ('owner_id_document_back', 'صورة إثبات الهوية (الخلف)'),
            ('logo', 'شعار المتجر'),
            ('storefront_photo', 'صورة واجهة المحل'),
            ('interior_photo', 'صورة المكان من الداخل'),
            ('commercial_register_photo', 'صورة السجل التجاري'),
            ('tax_card_photo', 'صورة البطاقة الضريبية'),
            ('product_sample_photo_1', 'صورة عينة المنتجات الأولى'),
            ('product_sample_photo_2', 'صورة عينة المنتجات الثانية'),
        ):
            if attrs.get(field_name):
                _validate_kyc_upload(attrs[field_name], label)

        if doc_type == 'NATIONAL_ID' and not attrs.get('owner_id_document_back'):
            raise serializers.ValidationError({
                'owner_id_document_back': 'صورة ظهر البطاقة الشخصية مطلوبة.'
            })

        business_kind = attrs.get('business_kind') or 'COMMERCIAL_STORE'
        if business_kind == 'COMMERCIAL_STORE' and not attrs.get('storefront_photo'):
            raise serializers.ValidationError({
                'storefront_photo': 'صورة واجهة المحل واللافتة مطلوبة للمتاجر التجارية.'
            })
        if business_kind == 'HOME_BASED' and not attrs.get('product_sample_photo_1'):
            raise serializers.ValidationError({
                'product_sample_photo_1': 'يرجى رفع صورة واحدة على الأقل لعينة من منتجاتك أو أعمالك المنزلية.'
            })

        # Zone coverage check
        lat = attrs.get('latitude')
        lng = attrs.get('longitude')
        all_active_zones = list(DeliveryZone.objects.filter(is_active=True))
        active_polygon_zones = [z for z in all_active_zones if len(z.coordinates_list) >= 3]
        matched_zones = [z for z in active_polygon_zones if z.contains_point(float(lat), float(lng))]
        if all_active_zones and not matched_zones:
            raise serializers.ValidationError({
                'non_field_errors': ['التوصيل غير متوفر في هذه المنطقة في الوقت الحالي، يرجى تحديد الموقع داخل حدود المناطق المغطاة على الخريطة.']
            })
        attrs['_matched_zones'] = matched_zones
        return attrs

    def create(self, validated_data):
        from django.db import transaction
        from apps.restaurants.models import Restaurant, DeliveryZone, StoreSector

        matched_zones = validated_data.pop('_matched_zones', [])
        existing_user = validated_data.pop('_existing_user', None)

        with transaction.atomic():
            if existing_user is not None:
                user = existing_user
                update_fields = []
                if not (user.first_name or '').strip() and validated_data['first_name'].strip():
                    user.first_name = validated_data['first_name'].strip()
                    update_fields.append('first_name')
                if not (user.last_name or '').strip() and validated_data.get('last_name', '').strip():
                    user.last_name = validated_data['last_name'].strip()
                    update_fields.append('last_name')
                if not (user.phone_number or '').strip() and validated_data.get('phone_number'):
                    if not User.objects.filter(phone_number=validated_data['phone_number']).exclude(pk=user.pk).exists():
                        user.phone_number = validated_data['phone_number']
                        update_fields.append('phone_number')
                if not (user.email or '').strip() and validated_data.get('email', '').strip():
                    user.email = validated_data['email'].strip()
                    update_fields.append('email')
                if update_fields:
                    user.save(update_fields=update_fields)
            else:
                user = User.objects.create_user(
                    username=validated_data['username'],
                    password=validated_data['password'],
                    first_name=validated_data['first_name'].strip(),
                    last_name=validated_data.get('last_name', '').strip(),
                    phone_number=validated_data['phone_number'],
                    email=validated_data.get('email', '').strip(),
                    role=User.Roles.MERCHANT,
                    is_active=False,  # Pending supervisor/admin approval
                )

            sector_obj = None
            sector_id = validated_data.get('sector_id')
            store_type_code = (validated_data.get('store_type') or 'RESTAURANT').strip().upper()
            if sector_id:
                sector_obj = StoreSector.objects.filter(id=sector_id).first()
            if not sector_obj:
                sector_obj = StoreSector.objects.filter(code__iexact=store_type_code).first()
            if sector_obj:
                store_type_code = sector_obj.code

            restaurant = Restaurant.objects.create(
                owner=user,
                name=validated_data['store_name'].strip(),
                business_kind=validated_data.get('business_kind', Restaurant.BusinessKind.COMMERCIAL_STORE),
                approval_status=Restaurant.ApprovalStatus.PENDING,
                sector=sector_obj,
                store_type=store_type_code,
                delivery_mode=validated_data.get('delivery_mode', 'PLATFORM_MANAGED'),
                description=validated_data.get('description', '').strip(),
                logo=validated_data.get('logo'),
                address_text=validated_data['address_text'].strip(),
                latitude=validated_data['latitude'],
                longitude=validated_data['longitude'],
                payout_bank_details=validated_data.get('payout_bank_details', '').strip(),
                commercial_register=validated_data.get('commercial_register', '').strip(),
                tax_number=validated_data.get('tax_number', '').strip(),
                whatsapp_number=validated_data['whatsapp_number'],
                owner_national_id=validated_data['owner_national_id'],
                owner_id_document_type=validated_data['owner_id_document_type'],
                owner_personal_photo=validated_data.get('owner_personal_photo'),
                owner_id_document_front=validated_data.get('owner_id_document_front'),
                owner_id_document_back=validated_data.get('owner_id_document_back'),
                storefront_photo=validated_data.get('storefront_photo'),
                interior_photo=validated_data.get('interior_photo'),
                commercial_register_photo=validated_data.get('commercial_register_photo'),
                tax_card_photo=validated_data.get('tax_card_photo'),
                product_sample_photo_1=validated_data.get('product_sample_photo_1'),
                product_sample_photo_2=validated_data.get('product_sample_photo_2'),
                is_active=False,  # Pending supervisor/admin approval
            )

            zones_to_attach = list(matched_zones)
            if not zones_to_attach:
                zone_id = validated_data.get('delivery_zone_id')
                if zone_id:
                    z = DeliveryZone.objects.filter(id=zone_id, is_active=True).first()
                    if z:
                        zones_to_attach.append(z)
            if zones_to_attach:
                restaurant.delivery_zones.set(zones_to_attach)

            return {
                'user': user,
                'restaurant': restaurant,
                'zone': zones_to_attach[0] if zones_to_attach else None,
            }


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True, required=True)
    new_password = serializers.CharField(write_only=True, required=True, min_length=6)
    confirm_password = serializers.CharField(write_only=True, required=True)

    def validate(self, attrs):
        user = self.context['request'].user
        if not user.check_password(attrs.get('old_password', '')):
            raise serializers.ValidationError({'old_password': 'كلمة المرور الحالية غير صحيحة.'})
        if attrs.get('new_password') != attrs.get('confirm_password'):
            raise serializers.ValidationError({'confirm_password': 'كلمة المرور الجديدة وتأكيدها غير متطابقتين.'})
        return attrs

from django.core import signing
from rest_framework.authentication import BaseAuthentication
from .models import User

_SIGNER = signing.TimestampSigner(salt='nawlny-driver-pending-v1')
_MERCHANT_SIGNER = signing.TimestampSigner(salt='nawlny-merchant-pending-v1')
_AGENCY_SIGNER = signing.TimestampSigner(salt='nawlny-agency-pending-v1')
_MAX_AGE_SECONDS = 30 * 24 * 3600  # 30 days


class PendingDriverTokenAuthentication(BaseAuthentication):
    """
    Scoped authentication fallback ONLY for explicitly opted-in endpoints
    (such as SupportTicketViewSet) so a pending/rejected driver can open
    and reply to their own support tickets without issuing a full JWT.
    """

    def authenticate(self, request):
        if request.META.get('HTTP_AUTHORIZATION'):
            return None
        token = extract_pending_token_from_request(request)
        if not token:
            return None
        user = verify_driver_pending_token(token)
        if user is None:
            return None
        return (user, 'pending_driver')


def make_driver_pending_token(user_id) -> str:
    return _SIGNER.sign(str(user_id))


def verify_driver_pending_token(token: str, expected_user_id=None):
    raw = str(token or '').strip()
    if not raw:
        return None
    try:
        uid = _SIGNER.unsign(raw, max_age=_MAX_AGE_SECONDS)
    except (signing.BadSignature, signing.SignatureExpired):
        return None
    if expected_user_id is not None and str(uid) != str(expected_user_id):
        return None
    user = User.objects.filter(id=uid, role=User.Roles.DRIVER).first()
    if not user or str(getattr(user, 'username', '')).startswith('deleted_'):
        return None
    return user


def make_merchant_pending_token(user_id) -> str:
    return _MERCHANT_SIGNER.sign(str(user_id))


def verify_merchant_pending_token(token: str, expected_user_id=None):
    raw = str(token or '').strip()
    if not raw:
        return None
    try:
        uid = _MERCHANT_SIGNER.unsign(raw, max_age=_MAX_AGE_SECONDS)
    except (signing.BadSignature, signing.SignatureExpired):
        return None
    if expected_user_id is not None and str(uid) != str(expected_user_id):
        return None
    user = User.objects.filter(id=uid, role=User.Roles.MERCHANT).first()
    if not user or str(getattr(user, 'username', '')).startswith('deleted_'):
        return None
    return user


def make_agency_pending_token(user_id) -> str:
    return _AGENCY_SIGNER.sign(str(user_id))


def verify_agency_pending_token(token: str, expected_user_id=None):
    raw = str(token or '').strip()
    if not raw:
        return None
    try:
        uid = _AGENCY_SIGNER.unsign(raw, max_age=_MAX_AGE_SECONDS)
    except (signing.BadSignature, signing.SignatureExpired):
        return None
    if expected_user_id is not None and str(uid) != str(expected_user_id):
        return None
    user = User.objects.filter(id=uid, role=User.Roles.AGENCY_MANAGER).first()
    if not user or str(getattr(user, 'username', '')).startswith('deleted_'):
        return None
    return user


def verify_any_pending_token(token: str):
    return (
        verify_driver_pending_token(token)
        or verify_merchant_pending_token(token)
        or verify_agency_pending_token(token)
    )


def extract_pending_token_from_request(request) -> str:
    return (
        str(request.META.get('HTTP_X_PENDING_TOKEN') or '').strip()
        or str(request.query_params.get('pending_token') or '').strip()
        or str((request.data.get('pending_token') if isinstance(getattr(request, 'data', None), dict) else '') or '').strip()
    )


def serialize_pending_driver_profile(profile, request=None) -> dict | None:
    """Safe account/application summary returned to an authenticated pending/rejected driver."""
    if profile is None:
        return None
    from core.image_utils import build_imgproxy_url

    def _safe_photo_url(field):
        if not field:
            return None
        try:
            url = field.url
        except Exception:
            return None
        if not url:
            return None
        try:
            proxied = build_imgproxy_url(url, width=300, height=300, request=request)
            if proxied:
                return proxied
        except Exception:
            pass
        if request is not None and str(url).startswith('/'):
            return request.build_absolute_uri(url)
        return url

    nid = (getattr(profile, 'national_id', '') or '').strip()
    nid_masked = f"{'*' * max(0, len(nid) - 4)}{nid[-4:]}" if len(nid) > 4 else nid

    return {
        'vehicle_type': getattr(profile, 'vehicle_type', 'MOTORCYCLE') or 'MOTORCYCLE',
        'license_plate': (getattr(profile, 'license_plate', '') or '').strip(),
        'whatsapp_number': (getattr(profile, 'whatsapp_number', '') or '').strip(),
        'id_document_type': getattr(profile, 'id_document_type', 'NATIONAL_ID') or 'NATIONAL_ID',
        'national_id_masked': nid_masked,
        'approval_status': getattr(profile, 'approval_status', 'PENDING') or 'PENDING',
        'rejection_reason': (getattr(profile, 'rejection_reason', '') or '').strip(),
        'suspension_type': getattr(profile, 'suspension_type', 'NONE') or 'NONE',
        'suspended_until': profile.suspended_until.isoformat() if getattr(profile, 'suspended_until', None) else None,
        'suspension_reason': (getattr(profile, 'suspension_reason', '') or '').strip(),
        'pending_suspension': bool(getattr(profile, 'pending_suspension', False)),
        'personal_photo': _safe_photo_url(getattr(profile, 'personal_photo', None)),
        'submitted_docs': {
            'personal_photo': bool(getattr(profile, 'personal_photo', None)),
            'id_document_front': bool(getattr(profile, 'id_document_front', None)),
            'id_document_back': bool(getattr(profile, 'id_document_back', None)),
            'vehicle_photo': bool(getattr(profile, 'vehicle_photo', None)),
            'plate_photo': bool(getattr(profile, 'plate_photo', None)),
            'selfie_with_vehicle_photo': bool(getattr(profile, 'selfie_with_vehicle_photo', None)),
        },
        'created_at': profile.created_at.isoformat() if getattr(profile, 'created_at', None) else None,
    }

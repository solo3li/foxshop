from django.core import signing
from .models import User

_SIGNER = signing.TimestampSigner(salt='hatly-driver-pending-v1')
_MAX_AGE_SECONDS = 30 * 24 * 3600  # 30 days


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


def extract_pending_token_from_request(request) -> str:
    return (
        str(request.META.get('HTTP_X_PENDING_TOKEN') or '').strip()
        or str(request.query_params.get('pending_token') or '').strip()
        or str((request.data.get('pending_token') if isinstance(getattr(request, 'data', None), dict) else '') or '').strip()
    )

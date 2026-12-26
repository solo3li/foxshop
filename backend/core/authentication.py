from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken
from core.cache_utils import _redis_client, get_auth_user_cache_key, invalidate_auth_user_cache

AUTH_USER_CACHE_TTL = 60

_USER_CACHE_FIELDS = (
    'id',
    'username',
    'email',
    'first_name',
    'last_name',
    'role',
    'phone_number',
    'is_active',
    'is_staff',
    'is_superuser',
)


def _mget_cache(keys: list[str]) -> list:
    """Fetch multiple Django cache keys in a single Redis MGET round-trip."""
    client = _redis_client()
    if client is not None:
        try:
            full_keys = [cache.make_key(k) for k in keys]
            raw_vals = client.mget(full_keys)
            import pickle
            out = []
            for v in raw_vals:
                if v is None:
                    out.append(None)
                else:
                    try:
                        out.append(pickle.loads(v))
                    except Exception:
                        out.append(None)
            return out
        except Exception:
            pass
    return [cache.get(k) for k in keys]


def _serialize_user_for_cache(user) -> dict:
    data = {}
    for f in _USER_CACHE_FIELDS:
        val = getattr(user, f, None)
        data[f] = str(val) if f == 'id' and val is not None else val
    # Preserve avatar file path name (if any) without hitting storage
    avatar = getattr(user, 'avatar', None)
    data['avatar'] = avatar.name if avatar and getattr(avatar, 'name', None) else ''
    return data


def _deserialize_user(data: dict):
    User = get_user_model()
    kwargs = dict(data)
    user = User(**kwargs)
    user._state.adding = False
    user._state.db = 'default'
    return user


class NawlnyJWTAuthentication(JWTAuthentication):
    """
    JWT authentication with immediate server-side revocation support:
    - Pipelines per-token JTI blacklist + per-user revocation timestamp in 1 Redis MGET.
    - Caches authenticated User row for 60s (auto-invalidated on save/delete/logout).
    """

    def get_validated_token(self, raw_token):
        validated_token = super().get_validated_token(raw_token)
        # Note: JTI revocation check is pipelined in get_user() to avoid 2 Redis RTTs.
        # Keep fallback check here if caller invokes get_validated_token() standalone.
        return validated_token

    def get_user(self, validated_token):
        jti = validated_token.get('jti')
        user_id = validated_token.get('user_id')
        if not user_id:
            raise InvalidToken('Token contained no recognizable user identification')

        keys = [
            f"jwt_revoked_jti:{jti}" if jti else None,
            f"jwt_revoked_before:{user_id}",
            get_auth_user_cache_key(user_id),
        ]
        fetch_keys = [k for k in keys if k is not None]
        vals = dict(zip(fetch_keys, _mget_cache(fetch_keys)))

        if jti and vals.get(f"jwt_revoked_jti:{jti}"):
            raise InvalidToken('تم إنهاء هذه الجلسة، يرجى تسجيل الدخول مرة أخرى.')

        revoked_before = vals.get(f"jwt_revoked_before:{user_id}")
        token_iat = validated_token.get('iat')
        if revoked_before is not None and token_iat is not None:
            try:
                if float(token_iat) <= float(revoked_before):
                    raise AuthenticationFailed('تم إبطال جميع جلسات هذا الحساب، يرجى تسجيل الدخول مجدداً.')
            except (TypeError, ValueError):
                pass

        cached_user = vals.get(get_auth_user_cache_key(user_id))
        if isinstance(cached_user, dict) and cached_user.get('id'):
            user = _deserialize_user(cached_user)
            if not user.is_active:
                raise AuthenticationFailed('User is inactive', code='user_inactive')
            if getattr(user, 'username', '').startswith('deleted_'):
                raise AuthenticationFailed('تم حذف هذا الحساب.')
            return user

        user = super().get_user(validated_token)
        if getattr(user, 'username', '').startswith('deleted_'):
            raise AuthenticationFailed('تم حذف هذا الحساب.')

        cache.set(get_auth_user_cache_key(user_id), _serialize_user_for_cache(user), AUTH_USER_CACHE_TTL)
        return user

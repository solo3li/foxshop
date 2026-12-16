from django.core.cache import cache
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken


class HatlyJWTAuthentication(JWTAuthentication):
    """
    JWT authentication with immediate server-side revocation support:
    - Checks per-token JTI blacklist in Redis (set on logout).
    - Checks per-user revocation timestamp in Redis (set on account deletion / suspension).
    """

    def get_validated_token(self, raw_token):
        validated_token = super().get_validated_token(raw_token)
        jti = validated_token.get('jti')
        if jti and cache.get(f"jwt_revoked_jti:{jti}"):
            raise InvalidToken('تم إنهاء هذه الجلسة، يرجى تسجيل الدخول مرة أخرى.')
        return validated_token

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if getattr(user, 'username', '').startswith('deleted_'):
            raise AuthenticationFailed('تم حذف هذا الحساب.')

        revoked_before = cache.get(f"jwt_revoked_before:{user.id}")
        token_iat = validated_token.get('iat')
        if revoked_before is not None and token_iat is not None:
            try:
                if float(token_iat) <= float(revoked_before):
                    raise AuthenticationFailed('تم إبطال جميع جلسات هذا الحساب، يرجى تسجيل الدخول مجدداً.')
            except (TypeError, ValueError):
                pass
        return user

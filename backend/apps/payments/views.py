from decimal import Decimal
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from .models import Wallet, Transaction
from .serializers import WalletSerializer, TopUpWalletInputSerializer

MAX_WALLET_BALANCE = Decimal('10000.00')
DAILY_TOPUP_LIMIT = Decimal('5000.00')


class CustomerWalletView(generics.RetrieveAPIView):
    serializer_class = WalletSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        wallet, _ = Wallet.objects.get_or_create(user=self.request.user)
        return wallet


class CustomerTopUpWalletView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        msg = 'شحن المحفظة الإلكتروني غير متاح حالياً؛ يمكنك الدفع نقداً عند الاستلام أو استخدام الرصيد المسترد من المرتجعات.'
        return Response(
            {'error': msg, 'detail': msg},
            status=status.HTTP_403_FORBIDDEN,
        )

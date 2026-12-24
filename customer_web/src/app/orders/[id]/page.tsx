'use client';

import React, { use, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigation, MapPin, AlertTriangle, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { orderService, isOrderActive } from '@/services/orderService';
import { ORDER_STATUS_META } from '@/lib/sectors';
import { formatCurrency } from '@/lib/config';
import { useT } from '@/store/uiStore';

export default function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { t, locale } = useT();
  const queryClient = useQueryClient();
  const [returnOtp, setReturnOtp] = useState('');
  const [busy, setBusy] = useState(false);

  const { data: order, isLoading } = useQuery({
    queryKey: ['order', id],
    queryFn: async () => (await orderService.getOrderDetails(id)).data,
  });

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="h-64 rounded-3xl bg-surface animate-pulse" />
      </div>
    );
  }
  if (!order) {
    return (
      <div className="max-w-3xl mx-auto p-12 text-center text-sub font-bold">
        {locale === 'ar' ? 'الطلب غير موجود' : 'Order not found'}
      </div>
    );
  }

  const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.PENDING;
  const active = isOrderActive(order.status);

  const handleCancel = async () => {
    if (!window.confirm(locale === 'ar' ? 'هل تريد إلغاء الطلب؟' : 'Cancel this order?')) return;
    setBusy(true);
    const res = await orderService.cancelOrder(order.id);
    setBusy(false);
    if (res.status >= 200 && res.status < 300) {
      toast.success(locale === 'ar' ? 'تم إلغاء الطلب' : 'Order cancelled');
      queryClient.invalidateQueries({ queryKey: ['order', id] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    } else {
      toast.error(res.error || 'Error');
    }
  };

  const handleConfirmReturn = async () => {
    if (!order.active_return || !returnOtp.trim()) return;
    setBusy(true);
    const res = await orderService.confirmReturnHandover(order.active_return.id, returnOtp.trim());
    setBusy(false);
    if (res.status >= 200 && res.status < 300) {
      toast.success(locale === 'ar' ? 'تم تأكيد تسليم المرتجع' : 'Return handover confirmed');
      setReturnOtp('');
      queryClient.invalidateQueries({ queryKey: ['order', id] });
    } else {
      toast.error(res.error || 'Invalid OTP');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      <div className="p-5 rounded-3xl bg-card border border-subtle flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-main">#{order.order_number}</h1>
          <p className="text-sm text-sub">{order.restaurant_name}</p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="px-3 py-1 rounded-full text-xs font-extrabold"
            style={{ color: meta.color, backgroundColor: meta.bg }}
          >
            {locale === 'ar' ? meta.ar : meta.en}
          </span>
          {active && (
            <Link
              href={`/orders/${order.id}/tracking`}
              className="h-9 px-4 rounded-xl bg-brand text-white text-xs font-extrabold flex items-center gap-1.5"
            >
              <Navigation className="w-3.5 h-3.5" />
              {t('trackOrder')}
            </Link>
          )}
        </div>
      </div>

      {order.active_return && (
        <div className="p-5 rounded-3xl bg-amber-500/10 border border-amber-500/30 space-y-3">
          <div className="flex items-center gap-2 font-extrabold text-sm text-amber-700 dark:text-amber-400">
            <RotateCcw className="w-4 h-4" />
            <span>
              {locale === 'ar' ? 'طلب مرتجع نشط:' : 'Active return:'}{' '}
              {order.active_return.status_display}
            </span>
          </div>
          {order.active_return.return_type === 'PHYSICAL_RETURN' && (
            <div className="flex gap-2">
              <input
                value={returnOtp}
                onChange={(e) => setReturnOtp(e.target.value)}
                placeholder={locale === 'ar' ? 'أدخل كود OTP من الكابتن' : 'Enter driver OTP'}
                className="flex-1 h-10 px-3 rounded-xl bg-card text-sm outline-none"
              />
              <button
                disabled={busy}
                onClick={handleConfirmReturn}
                className="h-10 px-4 rounded-xl bg-amber-600 text-white text-xs font-extrabold"
              >
                {locale === 'ar' ? 'تأكيد' : 'Confirm'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="p-5 rounded-3xl bg-card border border-subtle space-y-3">
        <h2 className="font-extrabold text-sm text-main">
          {locale === 'ar' ? 'الأصناف' : 'Items'}
        </h2>
        {(order.items || []).map((it) => (
          <div key={it.id} className="flex justify-between text-sm py-1.5 border-b border-subtle last:border-0">
            <div>
              <span className="font-bold text-main">
                {it.quantity}× {it.item_name}
              </span>
              {it.modifiers && it.modifiers.length > 0 && (
                <div className="text-xs text-muted">
                  {it.modifiers.map((m) => m.modifier_name).join('، ')}
                </div>
              )}
            </div>
            <span className="font-bold text-main">{formatCurrency(it.total_price, locale)}</span>
          </div>
        ))}
        <div className="pt-2 space-y-1.5 text-sm">
          <div className="flex justify-between text-sub">
            <span>{t('subtotal')}</span>
            <span>{formatCurrency(order.subtotal, locale)}</span>
          </div>
          <div className="flex justify-between text-sub">
            <span>{t('deliveryFee')}</span>
            <span>{formatCurrency(order.delivery_fee, locale)}</span>
          </div>
          {Number(order.service_fee || 0) > 0 && (
            <div className="flex justify-between text-sub">
              <span>{t('serviceFee')}</span>
              <span>{formatCurrency(order.service_fee, locale)}</span>
            </div>
          )}
          {Number(order.discount_amount || 0) > 0 && (
            <div className="flex justify-between text-emerald-600 font-bold">
              <span>{t('discount')}</span>
              <span>-{formatCurrency(order.discount_amount, locale)}</span>
            </div>
          )}
          <div className="flex justify-between font-extrabold text-base text-main pt-2 border-t border-subtle">
            <span>{t('total')}</span>
            <span className="text-brand">{formatCurrency(order.total_amount, locale)}</span>
          </div>
        </div>
      </div>

      {order.delivery_address_snapshot?.street && (
        <div className="p-5 rounded-3xl bg-card border border-subtle flex gap-3">
          <MapPin className="w-5 h-5 text-brand shrink-0" />
          <div className="text-sm">
            <div className="font-bold text-main">{order.delivery_address_snapshot.title}</div>
            <div className="text-sub">{order.delivery_address_snapshot.street}</div>
          </div>
        </div>
      )}

      {order.status === 'PENDING' && (
        <button
          disabled={busy}
          onClick={handleCancel}
          className="w-full h-11 rounded-2xl bg-red-500/10 text-red-600 font-extrabold text-sm flex items-center justify-center gap-2"
        >
          <AlertTriangle className="w-4 h-4" />
          {t('cancelOrder')}
        </button>
      )}
    </div>
  );
}

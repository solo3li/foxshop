'use client';

import React, { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  HelpCircle,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Store,
  Tag,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { orderService, isOrderActive } from '@/services/orderService';
import { centrifugo } from '@/services/centrifugo';
import { ORDER_STATUS_META } from '@/lib/sectors';
import { formatCurrency } from '@/lib/config';
import { sanitizeImageUrl } from '@/lib/media';
import { useT } from '@/store/uiStore';
import { OrderRatingCard } from '@/components/reviews/OrderRatingCard';

export default function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { t, locale, isRtl } = useT();
  const queryClient = useQueryClient();
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const [returnOtp, setReturnOtp] = useState('');
  const [returnErr, setReturnErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const { data: order, isLoading } = useQuery({
    queryKey: ['order', id],
    queryFn: async () => (await orderService.getOrderDetails(id)).data,
  });

  // Live Centrifugo updates (matches app/src/app/order/[id].tsx)
  useEffect(() => {
    if (!id) return;
    centrifugo.connect();
    const unsub = centrifugo.subscribe(`orders:order_${id}`, (data) => {
      if (data?.status || data?.trip_status || data?.event) {
        queryClient.invalidateQueries({ queryKey: ['order', id] });
      }
    });
    return () => unsub();
  }, [id, queryClient]);

  const copyText = async (key: string, val: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast.success(msg);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {}
  };

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-4">
        <div className="h-16 rounded-2xl bg-surface animate-pulse" />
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
  const isDelivered = order.status === 'DELIVERED';
  const isCancelled = order.status === 'CANCELLED';
  const activeRet = order.active_return;
  const isActiveReturnTracking = Boolean(
    activeRet && (activeRet.status === 'ASSIGNED' || activeRet.status === 'PICKED_UP_FROM_CUSTOMER')
  );

  const orderStepIdx = isDelivered
    ? 3
    : meta.step >= 4
    ? 2
    : meta.step >= 2
    ? 1
    : 0;

  const returnStepIdx = activeRet
    ? activeRet.status === 'COMPLETED' || activeRet.status === 'RETURNED_TO_STORE'
      ? 3
      : activeRet.status === 'PICKED_UP_FROM_CUSTOMER'
      ? 2
      : activeRet.status === 'ASSIGNED'
      ? 1
      : 0
    : -1;

  const storeLogo = sanitizeImageUrl(order.restaurant_logo);
  const cleanDriverPhone = (order.delivery_info?.driver_phone || '').replace(/[^0-9]/g, '');

  const origDelFee = Number(order.original_delivery_fee || 0);
  const finalDelFee = Number(order.delivery_fee || 0);
  const deliverySavings = origDelFee > finalDelFee ? origDelFee - finalDelFee : 0;
  const couponDiscount = Number(order.discount_amount || 0);
  const totalSavings = deliverySavings + couponDiscount;

  const formattedDate = order.created_at
    ? new Date(order.created_at).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  const handleCancel = async () => {
    setBusy(true);
    const res = await orderService.cancelOrder(order.id);
    setBusy(false);
    setConfirmCancel(false);
    if (res.status >= 200 && res.status < 300) {
      toast.success(locale === 'ar' ? 'تم إلغاء الطلب بنجاح' : 'Order cancelled');
      queryClient.invalidateQueries({ queryKey: ['order', id] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    } else {
      toast.error(res.error || 'Error');
    }
  };

  const handleConfirmReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRet) return;
    if (!returnOtp.trim()) {
      setReturnErr(locale === 'ar' ? 'أدخل رمز التأكيد من الكابتن (4 أرقام)' : 'Enter 4-digit OTP from captain');
      return;
    }
    setBusy(true);
    setReturnErr(null);
    const res = await orderService.confirmReturnHandover(activeRet.id, returnOtp.trim());
    setBusy(false);
    if (res.status >= 200 && res.status < 300) {
      toast.success(locale === 'ar' ? 'تم تأكيد تسليم المرتجع للكابتن' : 'Return handover confirmed');
      setReturnOtp('');
      queryClient.invalidateQueries({ queryKey: ['order', id] });
    } else {
      setReturnErr(res.error || (locale === 'ar' ? 'رمز التحقق غير صحيح' : 'Invalid OTP'));
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-5 sm:py-7 space-y-5">
      {/* Compact Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <Link
            href="/orders"
            aria-label={locale === 'ar' ? 'العودة للطلبات' : 'Back to orders'}
            className="w-10 h-10 rounded-full bg-surface hover:bg-surface-2 flex items-center justify-center shrink-0 transition-colors mt-0.5"
          >
            <BackIcon className="w-5 h-5 text-main" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-extrabold text-main">
                {locale === 'ar' ? 'فاتورة الطلب' : 'Order Receipt'}
              </h1>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'num',
                    order.order_number,
                    locale === 'ar' ? 'تم نسخ رقم الطلب' : 'Order # copied'
                  )
                }
                dir="ltr"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-surface text-xs font-mono font-bold text-sub hover:text-brand"
              >
                <span>#{order.order_number}</span>
                {copiedKey === 'num' ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3 text-muted" />
                )}
              </button>
            </div>
            <p className="text-xs text-sub mt-0.5">
              {order.restaurant_name}
              {formattedDate ? ` · ${formattedDate}` : ''}
            </p>
          </div>
        </div>

        <span
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold shrink-0"
          style={{
            color: activeRet
              ? activeRet.status === 'COMPLETED'
                ? '#059669'
                : '#EA580C'
              : meta.color,
            backgroundColor: activeRet
              ? activeRet.status === 'COMPLETED'
                ? 'rgba(5,150,105,0.12)'
                : 'rgba(234,88,12,0.12)'
              : meta.bg,
          }}
        >
          {active && !activeRet && (
            <span
              className="w-1.5 h-1.5 rounded-full animate-pulse"
              style={{ backgroundColor: meta.color }}
            />
          )}
          <span>
            {activeRet
              ? `${locale === 'ar' ? 'مرتجع:' : 'Return:'} ${activeRet.status_display}`
              : locale === 'ar'
              ? meta.ar
              : meta.en}
          </span>
        </span>
      </div>

      {/* Post-Delivery Rating Card */}
      {isDelivered && (
        <OrderRatingCard
          orderId={order.id}
          restaurantName={order.restaurant_name}
          hasDriver={Boolean(order.delivery_info?.driver_id)}
        />
      )}

      {/* 1. 4-Step Progress Stepper (Return Stepper OR Order Stepper — matches app/order/[id].tsx) */}
      {activeRet ? (
        <div className="p-5 rounded-3xl bg-card border border-amber-500/30 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-extrabold text-sm text-main flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-orange-600" />
              <span>{locale === 'ar' ? 'مسار إرجاع الطلب' : 'Return Progress'}</span>
            </h2>
            <span className="text-xs font-extrabold text-orange-600">
              {locale === 'ar' ? 'استرداد' : 'Refund'} {formatCurrency(activeRet.refund_amount, locale)}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              { ar: 'معتمد', en: 'Approved', idx: 0 },
              { ar: 'كابتن بالطريق', en: 'Assigned', idx: 1 },
              { ar: 'تم الاستلام', en: 'Picked up', idx: 2 },
              { ar: 'تم للمتجر', en: 'Completed', idx: 3 },
            ].map((s) => {
              const reached = returnStepIdx >= s.idx;
              return (
                <div key={s.idx} className="space-y-1.5">
                  <div
                    className={`h-1.5 rounded-full ${
                      reached ? (s.idx === 3 ? 'bg-emerald-500' : 'bg-orange-500') : 'bg-surface-2'
                    }`}
                  />
                  <div
                    className={`text-[11px] font-extrabold ${
                      reached ? 'text-main' : 'text-muted'
                    }`}
                  >
                    {locale === 'ar' ? s.ar : s.en}
                  </div>
                </div>
              );
            })}
          </div>

          {activeRet.status === 'ASSIGNED' && activeRet.return_type === 'PHYSICAL_RETURN' && (
            <form onSubmit={handleConfirmReturn} className="pt-3 border-t border-subtle space-y-2.5">
              <div className="text-xs font-extrabold text-main flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-orange-600" />
                <span>{locale === 'ar' ? 'تأكيد تسليم المرتجع للكابتن' : 'Confirm return handover'}</span>
              </div>
              <p className="text-xs text-sub">
                {locale === 'ar'
                  ? `عند وصول الكابتن (${activeRet.driver_name || 'المندوب'}) لاستلام المرتجع، اطلب منه رمز التأكيد (4 أرقام):`
                  : 'Ask the return captain for the 4-digit handover PIN and enter it below:'}
              </p>
              <div className="flex gap-2">
                <input
                  value={returnOtp}
                  onChange={(e) => {
                    setReturnOtp(e.target.value);
                    setReturnErr(null);
                  }}
                  inputMode="numeric"
                  maxLength={6}
                  dir="ltr"
                  placeholder="----"
                  className="flex-1 h-11 px-4 rounded-xl bg-surface border border-subtle text-center text-base font-extrabold tracking-widest outline-none focus:border-orange-500"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-11 px-5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold shrink-0"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : locale === 'ar' ? 'تأكيد التسليم' : 'Confirm'}
                </button>
              </div>
              {returnErr && <p className="text-xs font-bold text-red-600">{returnErr}</p>}
            </form>
          )}
        </div>
      ) : !isCancelled ? (
        <div className="p-5 rounded-3xl bg-card border border-subtle space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-extrabold text-sm text-main">
              {locale === 'ar' ? 'حالة مسار الطلب' : 'Order Progress'}
            </h2>
            {active && (
              <Link
                href={`/orders/${order.id}/tracking`}
                className="text-xs font-extrabold text-brand inline-flex items-center gap-1 hover:underline"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>{locale === 'ar' ? 'تتبع مباشر' : 'Live track'}</span>
              </Link>
            )}
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              { ar: 'تم الطلب', en: 'Placed', idx: 0 },
              { ar: 'بالتجهيز', en: 'Preparing', idx: 1 },
              { ar: 'في الطريق', en: 'On the way', idx: 2 },
              { ar: 'تم التوصيل', en: 'Delivered', idx: 3 },
            ].map((s) => {
              const reached = orderStepIdx >= s.idx;
              const isCurrent = orderStepIdx === s.idx && !isDelivered;
              return (
                <div key={s.idx} className="space-y-1.5">
                  <div
                    className={`h-1.5 rounded-full transition-colors ${
                      reached
                        ? s.idx === 3
                          ? 'bg-emerald-500'
                          : 'bg-brand'
                        : 'bg-surface-2'
                    } ${isCurrent ? 'animate-pulse' : ''}`}
                  />
                  <div
                    className={`text-[11px] font-extrabold ${
                      reached ? 'text-main' : 'text-muted'
                    }`}
                  >
                    {locale === 'ar' ? s.ar : s.en}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 2. Delivery OTP Security Card */}
      {order.delivery_info?.delivery_otp && !isDelivered && !isCancelled && (
        <div className="p-4 sm:p-5 rounded-3xl bg-brand-soft/60 border border-[#D70F64]/20 flex items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-card text-brand flex items-center justify-center shrink-0 shadow-xs">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-brand">
                {locale === 'ar' ? 'رمز تسليم الطلب (OTP)' : 'Delivery PIN (OTP)'}
              </div>
              <p className="text-xs text-sub mt-0.5">
                {locale === 'ar'
                  ? 'أعطِ هذا الرمز للكابتن فقط عند استلام طلبك.'
                  : 'Share this code with the captain only when receiving your order.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void copyText(
                'otp',
                order.delivery_info!.delivery_otp!,
                locale === 'ar' ? 'تم نسخ رمز الاستلام' : 'PIN copied'
              )
            }
            dir="ltr"
            className="px-4 py-2 rounded-2xl bg-brand text-white font-mono text-lg font-extrabold tracking-widest shrink-0 shadow-xs"
          >
            {order.delivery_info.delivery_otp}
          </button>
        </div>
      )}

      {/* 3. Captain & Store Cards (clean receipt grouping) */}
      <div className="bg-card rounded-3xl border border-subtle divide-y divide-[var(--border-subtle)] overflow-hidden">
        {/* Captain Section */}
        <div className="p-5 space-y-3">
          {order.delivery_info?.driver_name ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                    <Bike className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs text-sub font-bold">
                      {isActiveReturnTracking
                        ? locale === 'ar'
                          ? 'كابتن الإرجاع'
                          : 'Return Captain'
                        : locale === 'ar'
                        ? 'كابتن التوصيل'
                        : 'Delivery Captain'}
                    </div>
                    <div className="font-extrabold text-sm text-main truncate">
                      {order.delivery_info.driver_name}
                    </div>
                  </div>
                </div>

                {order.delivery_info.driver_phone && (
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={`tel:${order.delivery_info.driver_phone}`}
                      className="h-9 px-3.5 rounded-xl bg-brand text-white text-xs font-extrabold inline-flex items-center gap-1.5 hover:opacity-95"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{locale === 'ar' ? 'اتصال' : 'Call'}</span>
                    </a>
                    {cleanDriverPhone && (
                      <a
                        href={`https://wa.me/${cleanDriverPhone}?text=${encodeURIComponent(
                          `مرحباً، بخصوص الطلب #${order.order_number}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-3.5 rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-emerald-500/20"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{locale === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>

              {(active || isActiveReturnTracking) && (
                <Link
                  href={`/orders/${order.id}/tracking`}
                  className="w-full h-11 rounded-2xl bg-brand hover:opacity-95 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-opacity"
                >
                  <Navigation className="w-4 h-4" />
                  <span>
                    {isActiveReturnTracking
                      ? locale === 'ar'
                        ? 'تتبع كابتن الإرجاع على الخريطة'
                        : 'Track return captain on map'
                      : locale === 'ar'
                      ? 'تتبع حركة الكابتن على الخريطة'
                      : 'Track captain live on map'}
                  </span>
                </Link>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-surface text-brand flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-sub">
                    {locale === 'ar' ? 'كابتن التوصيل' : 'Delivery Captain'}
                  </div>
                  <div className="text-xs font-semibold text-muted">
                    {locale === 'ar'
                      ? 'جارٍ إسناد الطلب لأقرب كابتن متاح...'
                      : 'Assigning nearest available captain...'}
                  </div>
                </div>
              </div>
              {active && (
                <Link
                  href={`/orders/${order.id}/tracking`}
                  className="h-9 px-4 rounded-xl bg-brand-soft text-brand text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{locale === 'ar' ? 'عرض المسار' : 'View map'}</span>
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Store Section */}
        <div className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-surface border border-subtle overflow-hidden flex items-center justify-center shrink-0">
              {storeLogo ? (
                <img src={storeLogo} alt={order.restaurant_name} className="w-full h-full object-cover" />
              ) : (
                <Store className="w-5 h-5 text-sub" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs text-sub font-bold">
                {locale === 'ar' ? 'المتجر المُعد للطلب' : 'Store'}
              </div>
              {order.restaurant ? (
                <Link
                  href={`/store/${order.restaurant}`}
                  className="font-extrabold text-sm text-main hover:text-brand truncate block"
                >
                  {order.restaurant_name}
                </Link>
              ) : (
                <div className="font-extrabold text-sm text-main truncate">{order.restaurant_name}</div>
              )}
            </div>
          </div>

          <Link
            href="/support"
            className="h-9 px-3.5 rounded-xl bg-surface hover:bg-surface-2 border border-subtle text-xs font-extrabold text-main inline-flex items-center gap-1.5 transition-colors"
          >
            <HelpCircle className="w-3.5 h-3.5 text-brand" />
            <span>{locale === 'ar' ? 'الدعم الفني' : 'Support'}</span>
          </Link>
        </div>

        {/* Full Delivery Address Section */}
        {order.delivery_address_snapshot && (
          <div className="p-5 flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-surface text-brand flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0 space-y-1 text-sm">
              <div className="font-extrabold text-main">
                {order.delivery_address_snapshot.title || (locale === 'ar' ? 'عنوان التوصيل' : 'Delivery address')}
              </div>
              <div className="text-xs text-sub leading-relaxed">
                {order.delivery_address_snapshot.street || (locale === 'ar' ? 'العنوان محدد على الخريطة' : 'Pinned on map')}
              </div>
              {(order.delivery_address_snapshot.building_number ||
                order.delivery_address_snapshot.floor ||
                order.delivery_address_snapshot.apartment_number) && (
                <div className="text-xs text-muted font-semibold">
                  {[
                    order.delivery_address_snapshot.building_number &&
                      `${locale === 'ar' ? 'عمارة' : 'Bldg'}: ${order.delivery_address_snapshot.building_number}`,
                    order.delivery_address_snapshot.floor &&
                      `${locale === 'ar' ? 'دور' : 'Floor'}: ${order.delivery_address_snapshot.floor}`,
                    order.delivery_address_snapshot.apartment_number &&
                      `${locale === 'ar' ? 'شقة' : 'Apt'}: ${order.delivery_address_snapshot.apartment_number}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
              {order.delivery_address_snapshot.delivery_instructions && (
                <div className="text-xs text-amber-700 dark:text-amber-400 font-semibold">
                  {locale === 'ar' ? 'ملاحظات التوصيل:' : 'Delivery note:'}{' '}
                  {order.delivery_address_snapshot.delivery_instructions}
                </div>
              )}
              {order.customer_notes && (
                <div className="text-xs text-sub">
                  {locale === 'ar' ? 'ملاحظة على الطلب:' : 'Order note:'} {order.customer_notes}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 4. Complete Digital Receipt Breakdown (matches app/src/app/order/[id].tsx) */}
      <div className="p-5 rounded-3xl bg-card border border-subtle space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-extrabold text-sm text-main flex items-center gap-2">
            <Receipt className="w-4 h-4 text-brand" />
            <span>{locale === 'ar' ? 'تفاصيل الأصناف والفاتورة' : 'Items & Receipt'}</span>
          </h2>
          {order.payment_method && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface text-[11px] font-bold text-sub">
              {order.payment_method === 'WALLET' ? (
                <Wallet className="w-3.5 h-3.5 text-brand" />
              ) : (
                <Banknote className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>
                {order.payment_method === 'WALLET'
                  ? locale === 'ar'
                    ? 'محفظة ناولني'
                    : 'Nawlny Wallet'
                  : locale === 'ar'
                  ? 'كاش عند الاستلام'
                  : 'Cash on delivery'}
              </span>
            </span>
          )}
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {(order.items || []).map((it) => (
            <div key={it.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="min-w-[28px] h-6 px-1.5 rounded-lg bg-surface text-xs font-extrabold text-main flex items-center justify-center shrink-0">
                  {it.quantity}×
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-sm text-main">{it.item_name}</div>
                  {it.modifiers && it.modifiers.length > 0 && (
                    <div className="text-xs text-muted mt-0.5">
                      {it.modifiers.map((m) => m.modifier_name).join(' • ')}
                    </div>
                  )}
                </div>
              </div>
              <span className="font-extrabold text-sm text-main shrink-0">
                {formatCurrency(it.total_price, locale)}
              </span>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-subtle space-y-2 text-sm">
          <div className="flex justify-between text-sub">
            <span>{t('subtotal')}</span>
            <span className="font-bold text-main">{formatCurrency(order.subtotal, locale)}</span>
          </div>

          <div className="flex justify-between text-sub">
            <span>{t('deliveryFee')}</span>
            <div className="flex items-center gap-2">
              {origDelFee > finalDelFee && (
                <span className="text-xs text-muted line-through">
                  {formatCurrency(origDelFee, locale)}
                </span>
              )}
              <span
                className={`font-bold ${
                  finalDelFee === 0 || origDelFee > finalDelFee
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-main'
                }`}
              >
                {finalDelFee === 0
                  ? locale === 'ar'
                    ? 'مجاناً'
                    : 'Free'
                  : formatCurrency(finalDelFee, locale)}
              </span>
            </div>
          </div>

          {Number(order.service_fee || 0) > 0 && (
            <div className="flex justify-between text-sub">
              <span>{t('serviceFee')}</span>
              <span className="font-bold text-main">{formatCurrency(order.service_fee, locale)}</span>
            </div>
          )}

          {Number(order.heavy_order_fee || 0) > 0 && (
            <div className="flex justify-between text-sub">
              <span>{locale === 'ar' ? 'رسوم طلب كبير / وزن إضافي' : 'Heavy order fee'}</span>
              <span className="font-bold text-main">
                {formatCurrency(order.heavy_order_fee, locale)}
              </span>
            </div>
          )}

          {couponDiscount > 0 && (
            <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-bold">
              <span className="inline-flex items-center gap-1">
                <Tag className="w-3.5 h-3.5" />
                <span>
                  {t('discount')}
                  {order.coupon_code ? ` (${order.coupon_code})` : ''}
                </span>
              </span>
              <span>-{formatCurrency(couponDiscount, locale)}</span>
            </div>
          )}

          <div className="flex justify-between items-center font-extrabold text-base text-main pt-3 border-t border-subtle">
            <span>{locale === 'ar' ? 'الإجمالي النهائي' : t('total')}</span>
            <span className="text-brand text-lg">{formatCurrency(order.total_amount, locale)}</span>
          </div>

          {totalSavings > 0 && (
            <div className="mt-2 px-3.5 py-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-extrabold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {locale === 'ar'
                  ? `وفّرت ${formatCurrency(totalSavings, locale)} في هذا الطلب!`
                  : `You saved ${formatCurrency(totalSavings, locale)} on this order!`}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Cancel Action (Inline confirmation — zero window.confirm) */}
      {order.status === 'PENDING' && (
        <div className="p-4 rounded-3xl bg-card border border-subtle">
          {confirmCancel ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-extrabold text-red-600 dark:text-red-400">
                {locale === 'ar'
                  ? 'هل أنت متأكد من إلغاء هذا الطلب؟'
                  : 'Are you sure you want to cancel this order?'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  className="h-9 px-4 rounded-xl bg-surface text-xs font-bold text-sub"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancel()}
                  className="h-9 px-4 rounded-xl bg-red-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>{locale === 'ar' ? 'نعم، إلغاء الطلب' : 'Yes, cancel'}</span>
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="w-full h-11 rounded-2xl bg-red-500/10 hover:bg-red-500/15 text-red-600 dark:text-red-400 font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <AlertTriangle className="w-4 h-4" />
              <span>{t('cancelOrder')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

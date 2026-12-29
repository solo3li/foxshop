'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  MapPin,
  Plus,
  Minus,
  Trash2,
  TicketPercent,
  Wallet,
  Banknote,
  ShoppingBag,
  Bike,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/config';
import { computeLineTotal, formatQuantityDisplay, isWeightedUnit } from '@/lib/quantity';
import { orderService, type OrderQuoteResponse } from '@/services/orderService';
import { useT, useUiStore } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { useCartStore } from '@/store/cartStore';
import { useAddressStore } from '@/store/addressStore';

export default function CartPage() {
  const { t, locale } = useT();
  const router = useRouter();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const items = useCartStore((s) => s.items);
  const restaurantId = useCartStore((s) => s.restaurantId);
  const restaurantName = useCartStore((s) => s.restaurantName);
  const addItem = useCartStore((s) => s.addItem);
  const removeItem = useCartStore((s) => s.removeItem);
  const deleteItem = useCartStore((s) => s.deleteItem);
  const clearCart = useCartStore((s) => s.clearCart);
  const getTotalPrice = useCartStore((s) => s.getTotalPrice);
  const getTotalWeightKg = useCartStore((s) => s.getTotalWeightKg);
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const setAddressModalOpen = useUiStore((s) => s.setAddressModalOpen);

  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'WALLET'>('COD');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [notes, setNotes] = useState('');
  const [quote, setQuote] = useState<OrderQuoteResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const subtotal = getTotalPrice();

  useEffect(() => {
    if (!restaurantId || items.length === 0) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    orderService
      .getOrderQuote({
        restaurant_id: restaurantId,
        address_id:
          activeAddress && !String(activeAddress.id).startsWith('guest-')
            ? activeAddress.id
            : undefined,
        latitude: activeAddress?.latitude,
        longitude: activeAddress?.longitude,
        subtotal,
        total_weight_kg: getTotalWeightKg(),
        total_items_count: items.reduce((s, i) => s + (isWeightedUnit(i.pricing_unit) ? 1 : i.quantity), 0),
        coupon_code: appliedCoupon || undefined,
      })
      .then((res) => {
        if (!cancelled && res.data) {
          setQuote(res.data);
          if (appliedCoupon && res.data.coupon_error) {
            toast.error(res.data.coupon_error);
          }
        }
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, items, subtotal, activeAddress, appliedCoupon, getTotalWeightKg]);

  const handleCheckout = async () => {
    if (!isAuthenticated) {
      toast.info(locale === 'ar' ? 'يرجى تسجيل الدخول لإتمام الطلب' : 'Please sign in to place order');
      router.push('/login');
      return;
    }
    if (!activeAddress || String(activeAddress.id).startsWith('guest-')) {
      toast.error(locale === 'ar' ? 'يرجى اختيار أو حفظ عنوان توصيل' : 'Please save a delivery address');
      setAddressModalOpen(true);
      return;
    }
    if (!restaurantId || items.length === 0) return;

    setSubmitting(true);
    const res = await orderService.checkout({
      restaurant_id: restaurantId,
      delivery_address_id: activeAddress.id,
      payment_method: paymentMethod,
      customer_notes: notes.trim() || undefined,
      coupon_code: appliedCoupon || undefined,
      items: items.map((i) => ({
        menu_item_id: i.id,
        quantity: isWeightedUnit(i.pricing_unit) ? 1 : i.quantity,
        requested_weight: isWeightedUnit(i.pricing_unit) ? i.quantity : undefined,
        modifier_ids: i.selectedModifiers?.map((m) => m.id),
      })),
    });
    setSubmitting(false);

    if (res.data) {
      clearCart();
      toast.success(locale === 'ar' ? 'تم إرسال طلبك بنجاح!' : 'Order placed successfully!');
      router.push(`/orders/${res.data.id}/tracking`);
    } else {
      toast.error(res.error || 'Checkout failed');
    }
  };

  if (items.length === 0) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4">
        <div className="w-20 h-20 rounded-3xl bg-brand-soft text-brand flex items-center justify-center mx-auto">
          <ShoppingBag className="w-10 h-10" />
        </div>
        <h1 className="text-2xl font-extrabold text-main">{t('emptyCart')}</h1>
        <p className="text-sm text-sub">{t('emptyCartDesc')}</p>
        <Link
          href="/stores"
          className="inline-flex h-12 px-6 rounded-2xl bg-brand text-white font-extrabold text-sm items-center"
        >
          {t('browseStores')}
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 md:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-main">{t('cart')}</h1>
            {restaurantName && <p className="text-sm text-sub">{restaurantName}</p>}
          </div>
          <button onClick={clearCart} className="text-xs font-bold text-red-500 hover:underline">
            {locale === 'ar' ? 'إفراغ السلة' : 'Clear cart'}
          </button>
        </div>

        {/* Zone Hard Minimum Basket Banner */}
        {quote?.below_min_order && Number(quote.min_order_amount || 0) > 0 && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold">
            {locale === 'ar'
              ? `الحد الأدنى للطلب${quote.zone_name ? ` في منطقة ${quote.zone_name}` : ''} هو ${formatCurrency(quote.min_order_amount!, locale)} — أضف منتجات بقيمة ${formatCurrency(quote.min_order_remaining || 0, locale)} لإتمام الطلب.`
              : `Minimum order${quote.zone_name ? ` in ${quote.zone_name}` : ''} is ${formatCurrency(quote.min_order_amount!, locale)} — add ${formatCurrency(quote.min_order_remaining || 0, locale)} to checkout.`}
          </div>
        )}

        {/* Subsidy Progress Hint */}
        {!quote?.below_min_order && quote?.subsidy_hint && (
          <div
            className={`p-4 rounded-2xl border space-y-2 transition-colors ${
              quote.subsidy_hint.unlocked_min_fee
                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30'
                : 'bg-brand-soft border-[#D70F64]/20'
            }`}
          >
            <div
              className={`flex items-center gap-2 text-xs font-extrabold ${
                quote.subsidy_hint.unlocked_min_fee
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-brand'
              }`}
            >
              {quote.subsidy_hint.unlocked_min_fee ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <Bike className="w-4 h-4 shrink-0" />
              )}
              <span>{quote.subsidy_hint.message}</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/70 dark:bg-black/30 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  quote.subsidy_hint.unlocked_min_fee ? 'bg-emerald-600' : 'bg-brand'
                }`}
                style={{ width: `${Math.min(100, quote.subsidy_hint.progress_percent)}%` }}
              />
            </div>
          </div>
        )}

        {/* Items */}
        <div className="space-y-3">
          {items.map((item) => {
            const base = item.basePrice ?? item.price;
            const mods = (item.selectedModifiers || []).reduce(
              (s, m) => s + (Number(m.price_delta) || 0),
              0
            );
            const lineTotal = computeLineTotal(base, mods, item.quantity, item.pricing_unit);
            return (
              <div
                key={item.cartKey}
                className="p-4 rounded-2xl bg-card border border-subtle flex gap-3.5"
              >
                <img
                  src={item.image}
                  alt={item.name}
                  className="w-20 h-20 rounded-xl object-cover bg-surface shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-sm text-main">{item.name}</h3>
                    <button
                      onClick={() => deleteItem(item.cartKey)}
                      className="text-muted hover:text-red-500 p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {item.selectedModifiers && item.selectedModifiers.length > 0 && (
                    <p className="text-xs text-muted mt-0.5">
                      {item.selectedModifiers.map((m) => m.name).join('، ')}
                    </p>
                  )}
                  <div className="mt-3 flex items-center justify-between">
                    <span className="font-extrabold text-brand text-sm">
                      {formatCurrency(lineTotal, locale)}
                    </span>
                    <div className="flex items-center gap-2 bg-surface rounded-xl p-1">
                      <button
                        onClick={() => removeItem(item.cartKey)}
                        className="w-7 h-7 rounded-lg hover:bg-surface-2 flex items-center justify-center"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-xs font-extrabold min-w-[32px] text-center">
                        {formatQuantityDisplay(item.quantity, item.pricing_unit, locale)}
                      </span>
                      <button
                        onClick={() =>
                          addItem(item, item.restaurantId, item.restaurantName, item.selectedModifiers)
                        }
                        className="w-7 h-7 rounded-lg bg-brand text-white flex items-center justify-center"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Notes */}
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder={t('orderNotes')}
          className="w-full p-4 rounded-2xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/20"
        />
      </div>

      {/* Right Summary Column */}
      <div className="lg:col-span-5 space-y-4">
        {/* Address */}
        <div className="p-5 rounded-3xl bg-card border border-subtle space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-sm text-main flex items-center gap-2">
              <MapPin className="w-4 h-4 text-brand" />
              {t('deliverTo')}
            </h2>
            <button
              onClick={() => setAddressModalOpen(true)}
              className="text-xs font-bold text-brand hover:underline"
            >
              {activeAddress ? t('edit') : t('selectAddress')}
            </button>
          </div>
          {activeAddress ? (
            <div className="text-xs text-sub">
              <div className="font-bold text-main text-sm">{activeAddress.title}</div>
              <div>{activeAddress.street}</div>
            </div>
          ) : (
            <p className="text-xs text-muted">{t('selectAddress')}</p>
          )}
        </div>

        {/* Payment Method */}
        <div className="p-5 rounded-3xl bg-card border border-subtle space-y-3">
          <h2 className="font-extrabold text-sm text-main">
            {locale === 'ar' ? 'طريقة الدفع' : 'Payment method'}
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={() => setPaymentMethod('COD')}
              className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                paymentMethod === 'COD'
                  ? 'border-[#D70F64] bg-brand-soft text-brand'
                  : 'border-subtle bg-surface text-sub'
              }`}
            >
              <Banknote className="w-4 h-4" />
              {t('cod')}
            </button>
            <button
              onClick={() => setPaymentMethod('WALLET')}
              className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                paymentMethod === 'WALLET'
                  ? 'border-[#D70F64] bg-brand-soft text-brand'
                  : 'border-subtle bg-surface text-sub'
              }`}
            >
              <Wallet className="w-4 h-4" />
              {t('payWallet')}
            </button>
          </div>
        </div>

        {/* Coupon */}
        <div className="p-5 rounded-3xl bg-card border border-subtle space-y-2.5">
          <h2 className="font-extrabold text-sm text-main flex items-center gap-2">
            <TicketPercent className="w-4 h-4 text-brand" />
            {t('couponCode')}
          </h2>
          <div className="flex gap-2">
            <input
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              placeholder="NAWLNY10"
              className="flex-1 h-10 px-3.5 rounded-xl bg-surface text-sm font-bold uppercase outline-none"
            />
            <button
              onClick={() => setAppliedCoupon(couponInput.trim())}
              className="h-10 px-4 rounded-xl bg-brand text-white text-xs font-extrabold"
            >
              {t('apply')}
            </button>
          </div>
        </div>

        {/* Totals */}
        <div className="p-5 rounded-3xl bg-card border border-subtle space-y-3">
          <div className="space-y-2 text-sm">
            <div className="flex justify-between text-sub">
              <span>{t('subtotal')}</span>
              <span className="font-bold text-main">
                {formatCurrency(quote?.subtotal ?? subtotal, locale)}
              </span>
            </div>
            <div className="flex justify-between text-sub">
              <span>{t('deliveryFee')}</span>
              <span className="font-bold text-main">
                {quote
                  ? Number(quote.delivery_fee) === 0
                    ? t('freeDelivery')
                    : formatCurrency(quote.delivery_fee, locale)
                  : '—'}
              </span>
            </div>
            {quote && Number(quote.service_fee) > 0 && (
              <div className="flex justify-between text-sub">
                <span>{t('serviceFee')}</span>
                <span className="font-bold text-main">
                  {formatCurrency(quote.service_fee, locale)}
                </span>
              </div>
            )}
            {quote && Number(quote.heavy_order_fee || 0) > 0 && (
              <div className="flex justify-between text-sub">
                <span>{t('heavyFee')}</span>
                <span className="font-bold text-main">
                  {formatCurrency(quote.heavy_order_fee, locale)}
                </span>
              </div>
            )}
            {quote && Number(quote.discount_amount) > 0 && (
              <div className="flex justify-between text-emerald-600 font-bold">
                <span>{t('discount')}</span>
                <span>-{formatCurrency(quote.discount_amount, locale)}</span>
              </div>
            )}
            <div className="pt-3 border-t border-subtle flex justify-between text-base font-extrabold text-main">
              <span>{t('total')}</span>
              <span className="text-brand">
                {formatCurrency(quote?.estimated_total ?? subtotal, locale)}
              </span>
            </div>
          </div>

          <button
            disabled={submitting || Boolean(quote?.below_min_order)}
            onClick={handleCheckout}
            className="w-full h-12 rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-sm shadow-sm"
          >
            {submitting
              ? t('loading')
              : quote?.below_min_order
              ? locale === 'ar'
                ? `الحد الأدنى للطلب ${formatCurrency(quote.min_order_amount || 0, locale)}`
                : `Min order ${formatCurrency(quote.min_order_amount || 0, locale)}`
              : t('placeOrder')}
          </button>
        </div>
      </div>
    </div>
  );
}

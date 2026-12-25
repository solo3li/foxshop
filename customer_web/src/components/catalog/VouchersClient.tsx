'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TicketPercent, Copy, Check } from 'lucide-react';
import { toast } from 'sonner';
import { promotionService, type CouponItem } from '@/services/promotionService';
import { formatCurrency } from '@/lib/config';
import { useT } from '@/store/uiStore';
import { useGsapEntrance } from '@/lib/animations';

export function VouchersClient({ initialCoupons = [] }: { initialCoupons?: CouponItem[] }) {
  const { t, locale } = useT();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [testCode, setTestCode] = useState('');

  const { data: coupons = initialCoupons, isLoading } = useQuery({
    queryKey: ['coupons'],
    queryFn: async () => (await promotionService.getCoupons()).data || [],
    initialData: initialCoupons.length ? initialCoupons : undefined,
    staleTime: 60_000,
  });

  const gridRef = useGsapEntrance<HTMLDivElement>([coupons.length], {
    y: 10,
    duration: 0.28,
    stagger: 0.03,
    selector: '[data-anim="coupon"]',
  });

  const handleCopy = (code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    toast.success(locale === 'ar' ? `تم نسخ الكود ${code}` : `Copied ${code}`);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testCode.trim()) return;
    const res = await promotionService.validateCoupon(testCode.trim().toUpperCase(), 200);
    if (res.data?.valid) {
      toast.success(
        locale === 'ar'
          ? `الكود صالح! خصم ${formatCurrency(res.data.discount_amount, locale)}`
          : `Valid! Discount ${formatCurrency(res.data.discount_amount, locale)}`
      );
    } else {
      toast.error(res.error || (locale === 'ar' ? 'الكود غير صالح' : 'Invalid coupon'));
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <h1 className="text-2xl font-extrabold text-main flex items-center gap-2">
        <TicketPercent className="w-6 h-6 text-brand" />
        {t('vouchers')}
      </h1>

      <form onSubmit={handleTest} className="flex gap-2">
        <input
          value={testCode}
          onChange={(e) => setTestCode(e.target.value.toUpperCase())}
          placeholder={locale === 'ar' ? 'تحقق من صلاحية كود الخصم...' : 'Check coupon validity...'}
          className="flex-1 h-12 px-4 rounded-2xl bg-surface text-sm font-bold uppercase outline-none"
        />
        <button className="h-12 px-6 rounded-2xl bg-brand text-white text-sm font-extrabold hover:opacity-95 active:scale-[0.98] transition-all">
          {t('apply')}
        </button>
      </form>

      {isLoading && coupons.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-32 rounded-2xl bg-surface animate-pulse" />
          ))}
        </div>
      ) : coupons.length === 0 ? (
        <div className="p-12 rounded-3xl bg-surface text-center text-sub font-bold">
          {locale === 'ar' ? 'لا توجد كوبونات متاحة حالياً' : 'No coupons available right now'}
        </div>
      ) : (
        <div ref={gridRef} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {coupons.map((c) => (
            <div
              key={c.id}
              data-anim="coupon"
              className="p-5 rounded-3xl bg-card border border-dashed border-[#D70F64]/40 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-brand-soft text-brand text-xs font-extrabold">
                    {c.discount_type === 'FREE_DELIVERY'
                      ? t('freeDelivery')
                      : c.discount_type === 'PERCENT'
                      ? `${c.discount_value}%`
                      : formatCurrency(c.discount_value, locale)}
                  </span>
                  {c.restaurant_name && (
                    <div className="text-xs font-bold text-main mt-1.5">{c.restaurant_name}</div>
                  )}
                </div>
                <button
                  onClick={() => handleCopy(c.code)}
                  className="h-9 px-3 rounded-xl bg-surface hover:bg-surface-2 text-xs font-extrabold flex items-center gap-1.5"
                >
                  {copiedCode === c.code ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {c.code}
                </button>
              </div>
              <div className="text-xs text-sub flex justify-between">
                <span>
                  {locale === 'ar' ? 'الحد الأدنى:' : 'Min order:'}{' '}
                  {formatCurrency(c.min_order_amount, locale)}
                </span>
                <span>
                  {locale === 'ar' ? 'ينتهي:' : 'Expires:'}{' '}
                  {new Date(c.valid_to).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US')}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

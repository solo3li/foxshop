'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ReceiptText, Navigation, ChevronLeft, ChevronRight } from 'lucide-react';
import { orderService, isOrderActive } from '@/services/orderService';
import { ORDER_STATUS_META } from '@/lib/sectors';
import { formatCurrency } from '@/lib/config';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';

export default function OrdersPage() {
  const { t, locale, isRtl } = useT();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const Chevron = isRtl ? ChevronLeft : ChevronRight;

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['orders'],
    queryFn: async () => {
      const res = await orderService.getOrderHistory();
      return res.data || [];
    },
    enabled: isAuthenticated,
  });

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center space-y-4">
        <ReceiptText className="w-14 h-14 mx-auto text-brand" />
        <h1 className="text-xl font-extrabold">{t('guestTitle')}</h1>
        <p className="text-sm text-sub">{t('guestDesc')}</p>
        <Link
          href="/login"
          className="inline-flex h-11 px-6 rounded-2xl bg-brand text-white text-sm font-extrabold items-center"
        >
          {t('login')}
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-5">
      <h1 className="text-2xl font-extrabold text-main">{t('orders')}</h1>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-surface animate-pulse" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-3xl bg-surface p-12 text-center space-y-3">
          <p className="font-bold text-main">{t('noOrders')}</p>
          <Link
            href="/stores"
            className="inline-flex h-10 px-5 rounded-xl bg-brand text-white text-sm font-bold items-center"
          >
            {t('browseStores')}
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((ord) => {
            const meta = ORDER_STATUS_META[ord.status] || ORDER_STATUS_META.PENDING;
            const active = isOrderActive(ord.status);
            return (
              <div
                key={ord.id}
                className="p-4 rounded-2xl bg-card border border-subtle hover:shadow-sm transition-shadow space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-extrabold text-base text-main truncate">
                      {ord.restaurant_name}
                    </div>
                    <div className="text-xs text-muted mt-0.5">
                      #{ord.order_number} ·{' '}
                      {new Date(ord.created_at).toLocaleDateString(
                        locale === 'ar' ? 'ar-EG' : 'en-US'
                      )}
                    </div>
                  </div>
                  <span
                    className="px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0"
                    style={{ color: meta.color, backgroundColor: meta.bg }}
                  >
                    {locale === 'ar' ? meta.ar : meta.en}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-subtle">
                  <span className="font-extrabold text-sm text-main">
                    {formatCurrency(ord.total_amount, locale)}
                  </span>
                  <div className="flex items-center gap-2">
                    {active && (
                      <Link
                        href={`/orders/${ord.id}/tracking`}
                        className="h-9 px-3.5 rounded-xl bg-brand text-white text-xs font-extrabold flex items-center gap-1.5"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        {t('trackOrder')}
                      </Link>
                    )}
                    <Link
                      href={`/orders/${ord.id}`}
                      className="h-9 px-3 rounded-xl bg-surface text-sub text-xs font-bold flex items-center gap-1"
                    >
                      {locale === 'ar' ? 'التفاصيل' : 'Details'}
                      <Chevron className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

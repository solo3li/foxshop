'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { notificationService } from '@/services/notificationService';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';

export default function NotificationsPage() {
  const { t, locale } = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => (await notificationService.getNotifications()).data,
    enabled: isAuthenticated,
  });

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center space-y-4">
        <Bell className="w-12 h-12 mx-auto text-brand" />
        <h1 className="text-xl font-extrabold">{t('guestTitle')}</h1>
        <Link href="/login" className="inline-flex h-11 px-6 rounded-2xl bg-brand text-white text-sm font-extrabold items-center">
          {t('login')}
        </Link>
      </div>
    );
  }

  const list = data?.notifications || [];

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-extrabold text-main">{t('notifications')}</h1>
        {list.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              onClick={async () => {
                await notificationService.markAllAsRead();
                queryClient.invalidateQueries({ queryKey: ['notifications'] });
              }}
              className="h-9 px-3 rounded-xl bg-surface text-xs font-bold flex items-center gap-1"
            >
              <CheckCheck className="w-4 h-4 text-brand" />
              {locale === 'ar' ? 'قراءة الكل' : 'Mark all read'}
            </button>
            <button
              onClick={async () => {
                await notificationService.clearAll();
                queryClient.invalidateQueries({ queryKey: ['notifications'] });
              }}
              className="h-9 px-3 rounded-xl bg-red-500/10 text-red-600 text-xs font-bold flex items-center gap-1"
            >
              <Trash2 className="w-4 h-4" />
              {locale === 'ar' ? 'مسح' : 'Clear'}
            </button>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 rounded-2xl bg-surface animate-pulse" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="p-12 rounded-3xl bg-surface text-center text-sub font-bold">
          {locale === 'ar' ? 'لا توجد إشعارات حالياً' : 'No notifications yet'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {list.map((n) => (
            <button
              key={n.id}
              onClick={async () => {
                if (!n.is_read) {
                  await notificationService.markAsRead(n.id);
                  queryClient.invalidateQueries({ queryKey: ['notifications'] });
                }
                if (n.ticket_id) router.push(`/support/${n.ticket_id}`);
                else if (n.order) router.push(`/orders/${n.order}/tracking`);
              }}
              className={`w-full text-start p-4 rounded-2xl border flex gap-3 transition-colors ${
                n.is_read ? 'bg-card border-subtle' : 'bg-brand-soft border-[#D70F64]/25'
              }`}
            >
              <img
                src={n.image_url || '/nawlny-logo.png'}
                alt="Nawlny"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = '/nawlny-logo.png';
                }}
                className="w-10 h-10 rounded-xl object-cover shrink-0 bg-surface"
              />
              <div className="min-w-0 flex-1">
                <div className="font-extrabold text-sm text-main">{n.title}</div>
                <p className="text-xs text-sub mt-0.5">{n.message}</p>
                <div className="text-[10px] text-muted mt-1">
                  {new Date(n.created_at).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US')}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

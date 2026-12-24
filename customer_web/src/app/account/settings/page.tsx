'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useUiStore, useT } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import {
  disableCustomerWebPush,
  enableCustomerWebPush,
  getStoredWebPushToken,
} from '@/services/webPush';

export default function SettingsPage() {
  const { t, locale } = useT();
  const router = useRouter();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toggleLocale = useUiStore((s) => s.toggleLocale);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const deleteAccount = useAuthStore((s) => s.deleteAccount);

  const [pushEnabled, setPushEnabled] = useState(Boolean(getStoredWebPushToken()));

  const handleTogglePush = async (checked: boolean) => {
    if (checked) {
      const ok = await enableCustomerWebPush();
      setPushEnabled(ok);
      if (ok) toast.success(locale === 'ar' ? 'تم تفعيل إشعارات المتصفح' : 'Browser push enabled');
      else toast.error(locale === 'ar' ? 'تعذر تفعيل الإشعارات (تحقق من الأذونات أو HTTPS)' : 'Could not enable push notifications');
    } else {
      await disableCustomerWebPush();
      setPushEnabled(false);
    }
  };

  const handleDelete = async () => {
    if (
      !window.confirm(
        locale === 'ar'
          ? 'هل أنت متأكد من حذف حسابك نهائياً؟'
          : 'Are you sure you want to permanently delete your account?'
      )
    )
      return;
    const res = await deleteAccount();
    if (res.ok) {
      toast.success(locale === 'ar' ? 'تم حذف الحساب' : 'Account deleted');
      router.push('/');
    } else toast.error(res.error || 'Error');
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-5">
      <h1 className="text-2xl font-extrabold text-main">{t('settings')}</h1>

      <div className="bg-card rounded-3xl border border-subtle divide-y divide-[var(--border-subtle)] overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div>
            <div className="font-bold text-sm text-main">{t('darkMode')}</div>
            <div className="text-xs text-muted">
              {locale === 'ar' ? 'التبديل بين الوضع الفاتح والداكن' : 'Switch between light and dark theme'}
            </div>
          </div>
          <ToggleSwitch checked={theme === 'dark'} onChange={toggleTheme} ariaLabel={t('darkMode')} />
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div>
            <div className="font-bold text-sm text-main">{t('language')}</div>
            <div className="text-xs text-muted">
              {locale === 'ar' ? 'العربية (RTL) — بدّل إلى الإنجليزية' : 'English (LTR) — switch to Arabic'}
            </div>
          </div>
          <ToggleSwitch
            checked={locale === 'en'}
            onChange={toggleLocale}
            ariaLabel={t('language')}
          />
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-4">
          <div>
            <div className="font-bold text-sm text-main">
              {locale === 'ar' ? 'إشعارات المتصفح' : 'Web Push Notifications'}
            </div>
            <div className="text-xs text-muted">
              {locale === 'ar'
                ? 'استقبال تنبيهات حالة الطلب وردود الدعم'
                : 'Receive order status and support reply alerts'}
            </div>
          </div>
          <ToggleSwitch
            checked={pushEnabled}
            onChange={handleTogglePush}
            ariaLabel="Web Push"
          />
        </div>
      </div>

      {isAuthenticated && (
        <button
          onClick={handleDelete}
          className="w-full h-11 rounded-2xl bg-red-500/10 text-red-600 font-extrabold text-sm"
        >
          {t('accountDeletion')}
        </button>
      )}
    </div>
  );
}

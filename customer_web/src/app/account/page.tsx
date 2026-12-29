'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  User,
  Wallet,
  MapPin,
  Heart,
  TicketPercent,
  Bell,
  HelpCircle,
  Settings,
  Store,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Download,
} from 'lucide-react';
import { orderService } from '@/services/orderService';
import { formatCurrency } from '@/lib/config';
import { sanitizeImageUrl } from '@/lib/media';
import { useAuthStore } from '@/store/authStore';
import { usePwaStore } from '@/store/pwaStore';
import { useT } from '@/store/uiStore';

export default function AccountPage() {
  const { t, locale, isRtl } = useT();
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);
  const isPwaInstalled = usePwaStore((s) => s.isInstalled);
  const triggerPwaInstall = usePwaStore((s) => s.triggerInstall);
  const Chevron = isRtl ? ChevronLeft : ChevronRight;

  const { data: wallet } = useQuery({
    queryKey: ['wallet'],
    queryFn: async () => (await orderService.getWallet()).data,
    enabled: isAuthenticated,
  });

  const avatar = sanitizeImageUrl(user?.avatar || user?.profile_image);

  const menu = [
    { href: '/addresses', icon: MapPin, label: t('addresses') },
    { href: '/favorites', icon: Heart, label: t('favorites') },
    { href: '/vouchers', icon: TicketPercent, label: t('vouchers') },
    { href: '/notifications', icon: Bell, label: t('notifications') },
    { href: '/support', icon: HelpCircle, label: t('support') },
    { href: '/partner', icon: Store, label: t('partner') },
    { href: '/account/settings', icon: Settings, label: t('settings') },
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      {isAuthenticated && user ? (
        <div className="p-5 rounded-3xl bg-card border border-subtle flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-brand text-white flex items-center justify-center font-extrabold text-xl overflow-hidden shrink-0">
            {avatar ? (
              <img src={avatar} alt={user.username} className="w-full h-full object-cover" />
            ) : (
              (user.first_name || user.username || 'U')[0].toUpperCase()
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="font-extrabold text-lg text-main truncate">
              {`${user.first_name || ''} ${user.last_name || ''}`.trim() || user.username}
            </h1>
            <p className="text-xs text-sub truncate">{user.phone_number || user.email}</p>
          </div>
          <Link
            href="/account/profile"
            className="h-9 px-4 rounded-xl bg-brand-soft text-brand text-xs font-extrabold flex items-center"
          >
            {t('edit')}
          </Link>
        </div>
      ) : (
        <div className="p-6 rounded-3xl bg-card border border-subtle text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-surface text-sub flex items-center justify-center mx-auto">
            <User className="w-7 h-7" />
          </div>
          <h1 className="font-extrabold text-lg text-main">{t('guestTitle')}</h1>
          <p className="text-sm text-sub">{t('guestDesc')}</p>
          <div className="flex justify-center gap-2.5 pt-1">
            <Link
              href="/login"
              className="h-10 px-6 rounded-xl bg-brand text-white text-sm font-extrabold flex items-center"
            >
              {t('login')}
            </Link>
            <Link
              href="/register"
              className="h-10 px-6 rounded-xl bg-surface text-main text-sm font-bold flex items-center"
            >
              {t('register')}
            </Link>
          </div>
        </div>
      )}

      {isAuthenticated && wallet && (
        <div className="p-5 rounded-3xl bg-gradient-to-br from-[#D70F64] to-[#9F1239] text-white flex items-center justify-between">
          <div>
            <div className="text-xs text-white/80 flex items-center gap-1.5">
              <Wallet className="w-4 h-4" />
              {t('wallet')}
            </div>
            <div className="text-2xl font-extrabold mt-1">
              {formatCurrency(wallet.balance, locale)}
            </div>
          </div>
        </div>
      )}

      <div className="bg-card rounded-3xl border border-subtle divide-y divide-[var(--border-subtle)] overflow-hidden">
        {!isPwaInstalled && (
          <button
            type="button"
            onClick={() => void triggerPwaInstall()}
            className="w-full flex items-center gap-3.5 px-5 py-4 hover:bg-surface transition-colors text-start"
          >
            <Download className="w-5 h-5 text-brand shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-main">
                {locale === 'ar' ? 'تثبيت تطبيق ناولني' : 'Install Nawlny App'}
              </div>
              <div className="text-xs text-sub">
                {locale === 'ar'
                  ? 'أضف ناولني لشاشتك الرئيسية بنقرة واحدة'
                  : 'Add Nawlny to your home screen in one tap'}
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-brand-soft text-brand text-[11px] font-extrabold shrink-0">
              {locale === 'ar' ? 'تثبيت' : 'Install'}
            </span>
          </button>
        )}
        {menu.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center gap-3.5 px-5 py-4 hover:bg-surface transition-colors"
            >
              <Icon className="w-5 h-5 text-brand shrink-0" />
              <span className="flex-1 text-sm font-bold text-main">{item.label}</span>
              <Chevron className="w-4 h-4 text-muted" />
            </Link>
          );
        })}
      </div>

      {isAuthenticated && (
        <button
          onClick={() => void logout()}
          className="w-full h-12 rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400 font-extrabold text-sm flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          {t('logout')}
        </button>
      )}
    </div>
  );
}

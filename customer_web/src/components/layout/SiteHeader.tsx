'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  MapPin,
  Search,
  ShoppingBag,
  Bell,
  User,
  Moon,
  Sun,
  Globe,
  ChevronDown,
  Heart,
  TicketPercent,
} from 'lucide-react';
import { useUiStore, useT } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { useCartStore, getCartDisplayCount } from '@/store/cartStore';
import { useAddressStore } from '@/store/addressStore';
import { notificationService } from '@/services/notificationService';
import { formatCurrency } from '@/lib/config';

export function SiteHeader() {
  const { t, locale } = useT();
  const router = useRouter();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toggleLocale = useUiStore((s) => s.toggleLocale);
  const setCartDrawerOpen = useUiStore((s) => s.setCartDrawerOpen);
  const setAddressModalOpen = useUiStore((s) => s.setAddressModalOpen);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = useAuthStore((s) => s.user);
  const items = useCartStore((s) => s.items);
  const getTotalPrice = useCartStore((s) => s.getTotalPrice);
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const [searchTerm, setSearchTerm] = useState('');

  const cartCount = getCartDisplayCount(items);
  const cartTotal = getTotalPrice();

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => {
      const res = await notificationService.getNotifications();
      return res.data;
    },
    enabled: isAuthenticated,
    staleTime: 30_000,
  });
  const unreadCount = notifData?.unread_count || 0;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };

  return (
    <header className="sticky top-0 z-40 bg-card/95 backdrop-blur-md border-b border-subtle">
      <div className="max-w-7xl mx-auto px-4 h-16 md:h-[72px] flex items-center gap-3 md:gap-5">
        {/* Brand */}
        <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
          <img
            src="/hatly-logo.png"
            alt="Hatly"
            className="w-9 h-9 md:w-10 md:h-10 rounded-xl object-cover shadow-sm group-hover:scale-105 transition-transform"
          />
          <div className="hidden sm:flex flex-col leading-tight">
            <span className="font-extrabold text-lg text-brand tracking-tight">
              {t('brand')}
            </span>
            <span className="text-[10px] font-medium text-muted">
              {locale === 'ar' ? 'توصيل سريع' : 'Fast Delivery'}
            </span>
          </div>
        </Link>

        {/* Address Selector */}
        <button
          onClick={() => setAddressModalOpen(true)}
          className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-surface hover:bg-surface-2 transition-colors min-w-0 max-w-[180px] sm:max-w-[230px] shrink"
        >
          <MapPin className="w-4 h-4 text-brand shrink-0" />
          <div className="min-w-0 text-start">
            <div className="text-[10px] text-muted leading-none hidden sm:block">
              {t('deliverTo')}
            </div>
            <div className="text-xs sm:text-sm font-bold text-main truncate">
              {activeAddress?.title || t('selectAddress')}
            </div>
          </div>
          <ChevronDown className="w-3.5 h-3.5 text-muted shrink-0" />
        </button>

        {/* Desktop Search Bar */}
        <form onSubmit={handleSearch} className="hidden lg:flex flex-1 max-w-xl relative">
          <Search className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full h-11 rounded-2xl bg-surface ps-10 pe-4 text-sm text-main placeholder:text-muted outline-none focus:ring-2 focus:ring-[#D70F64]/25 transition-all"
          />
        </form>

        {/* Spacer on mobile/tablet */}
        <div className="flex-1 lg:hidden" />

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Mobile Search Icon */}
          <Link
            href="/search"
            className="lg:hidden w-9 h-9 rounded-xl bg-surface hover:bg-surface-2 flex items-center justify-center text-sub"
            aria-label={t('search')}
          >
            <Search className="w-4 h-4" />
          </Link>

          {/* Desktop Quick Links */}
          <Link
            href="/vouchers"
            className="hidden xl:flex w-9 h-9 rounded-xl bg-surface hover:bg-surface-2 items-center justify-center text-sub"
            title={t('vouchers')}
          >
            <TicketPercent className="w-4 h-4" />
          </Link>
          <Link
            href="/favorites"
            className="hidden xl:flex w-9 h-9 rounded-xl bg-surface hover:bg-surface-2 items-center justify-center text-sub"
            title={t('favorites')}
          >
            <Heart className="w-4 h-4" />
          </Link>

          {/* Language toggle */}
          <button
            onClick={toggleLocale}
            className="h-9 px-2.5 rounded-xl bg-surface hover:bg-surface-2 flex items-center gap-1 text-xs font-bold text-sub transition-colors"
            title={t('language')}
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{locale === 'ar' ? 'EN' : 'عربي'}</span>
          </button>

          {/* Theme toggle */}
          <button
            onClick={toggleTheme}
            className="w-9 h-9 rounded-xl bg-surface hover:bg-surface-2 flex items-center justify-center text-sub transition-colors"
            title={theme === 'dark' ? t('lightMode') : t('darkMode')}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Notifications */}
          {isAuthenticated && (
            <Link
              href="/notifications"
              className="relative w-9 h-9 rounded-xl bg-surface hover:bg-surface-2 flex items-center justify-center text-sub"
              title={t('notifications')}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-brand text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '+9' : unreadCount}
                </span>
              )}
            </Link>
          )}

          {/* Account / Login (Desktop) */}
          <Link
            href={isAuthenticated ? '/account' : '/login'}
            className="hidden md:flex items-center gap-2 h-9 px-3 rounded-xl bg-surface hover:bg-surface-2 text-sm font-bold text-main transition-colors"
          >
            <User className="w-4 h-4 text-brand" />
            <span className="max-w-[100px] truncate">
              {isAuthenticated ? user?.first_name || user?.username : t('login')}
            </span>
          </Link>

          {/* Cart Button */}
          <button
            onClick={() => setCartDrawerOpen(true)}
            className="hidden md:flex items-center gap-2 h-10 px-3.5 rounded-xl bg-brand hover:opacity-95 text-white font-bold text-sm shadow-sm transition-all"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>{cartCount}</span>
            {cartTotal > 0 && (
              <span className="border-s border-white/30 ps-2 text-xs font-semibold">
                {formatCurrency(cartTotal, locale)}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}

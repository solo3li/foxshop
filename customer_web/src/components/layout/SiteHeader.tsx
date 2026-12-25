'use client';

import React, { useState, useEffect, useRef } from 'react';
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
  Store,
  Loader2,
} from 'lucide-react';
import { useUiStore, useT } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { useCartStore, getCartDisplayCount } from '@/store/cartStore';
import { useAddressStore } from '@/store/addressStore';
import { notificationService } from '@/services/notificationService';
import { catalogService, mapMenuItem, mapRestaurant } from '@/services/catalogService';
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
  const addSearchHistory = useUiStore((s) => s.addSearchHistory);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedTerm, setDebouncedTerm] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchBoxRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const tmr = setTimeout(() => setDebouncedTerm(searchTerm.trim()), 220);
    return () => clearTimeout(tmr);
  }, [searchTerm]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const { data: quickResults, isFetching: quickLoading } = useQuery({
    queryKey: ['header-autocomplete', debouncedTerm],
    queryFn: async () => {
      const res = await catalogService.searchUniversal(debouncedTerm);
      return {
        stores: (res.data?.stores || []).slice(0, 4).map(mapRestaurant),
        items: (res.data?.products || res.data?.items || []).slice(0, 5).map((p) => mapMenuItem(p)),
      };
    },
    enabled: dropdownOpen && debouncedTerm.length >= 2,
    staleTime: 60_000,
  });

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
    if (q) addSearchHistory(q);
    setDropdownOpen(false);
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

        {/* Desktop Search Bar with Instant Autocomplete */}
        <form ref={searchBoxRef} onSubmit={handleSearch} className="hidden lg:flex flex-1 max-w-xl relative">
          <Search className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder={t('searchPlaceholder')}
            className="w-full h-11 rounded-2xl bg-surface ps-10 pe-10 text-sm text-main placeholder:text-muted outline-none focus:ring-2 focus:ring-[#D70F64]/25 transition-all"
          />
          {quickLoading && (
            <Loader2 className="w-4 h-4 text-brand animate-spin absolute top-1/2 -translate-y-1/2 end-3.5" />
          )}

          {dropdownOpen && debouncedTerm.length >= 2 && (
            <div className="absolute top-[calc(100%+8px)] inset-x-0 bg-card rounded-2xl border border-subtle shadow-xl overflow-hidden z-50 max-h-[70vh] overflow-y-auto">
              {quickLoading && !quickResults ? (
                <div className="p-4 text-xs text-muted text-center">
                  {locale === 'ar' ? 'جاري البحث...' : 'Searching...'}
                </div>
              ) : (quickResults?.stores.length || 0) === 0 && (quickResults?.items.length || 0) === 0 ? (
                <div className="p-4 text-xs text-sub text-center">
                  {locale === 'ar' ? `لا توجد نتائج لـ "${debouncedTerm}"` : `No results for "${debouncedTerm}"`}
                </div>
              ) : (
                <div className="divide-y divide-subtle">
                  {quickResults && quickResults.stores.length > 0 && (
                    <div className="p-2">
                      <div className="px-2 py-1 text-[11px] font-bold text-muted flex items-center gap-1">
                        <Store className="w-3.5 h-3.5" />
                        {locale === 'ar' ? 'المتاجر' : 'Stores'}
                      </div>
                      {quickResults.stores.map((st) => (
                        <Link
                          key={st.id}
                          href={`/store/${st.id}`}
                          onClick={() => {
                            addSearchHistory(debouncedTerm);
                            setDropdownOpen(false);
                          }}
                          className="flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-surface transition-colors"
                        >
                          <img src={st.logo || st.image} alt={st.name} className="w-9 h-9 rounded-lg object-cover bg-surface shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-main truncate">{st.name}</div>
                            <div className="text-[11px] text-muted truncate">{st.prepMinutes || 25} {t('min')}</div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                  {quickResults && quickResults.items.length > 0 && (
                    <div className="p-2">
                      <div className="px-2 py-1 text-[11px] font-bold text-muted">
                        {locale === 'ar' ? 'المنتجات' : 'Products'}
                      </div>
                      {quickResults.items.map((it) => (
                        <Link
                          key={it.id}
                          href={`/item/${it.id}`}
                          onClick={() => {
                            addSearchHistory(debouncedTerm);
                            setDropdownOpen(false);
                          }}
                          className="flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-surface transition-colors"
                        >
                          <img src={it.image} alt={it.name} className="w-9 h-9 rounded-lg object-cover bg-surface shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-main truncate">{it.name}</div>
                            {it.restaurantName && (
                              <div className="text-[11px] text-muted truncate">{it.restaurantName}</div>
                            )}
                          </div>
                          <span className="text-xs font-extrabold text-brand shrink-0">
                            {formatCurrency(it.price, locale)}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                  <button
                    type="submit"
                    className="w-full py-2.5 text-center text-xs font-extrabold text-brand hover:bg-surface transition-colors"
                  >
                    {locale === 'ar' ? `عرض كل النتائج لـ "${debouncedTerm}"` : `View all results for "${debouncedTerm}"`}
                  </button>
                </div>
              )}
            </div>
          )}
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

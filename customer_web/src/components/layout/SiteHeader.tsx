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
  ReceiptText,
  Settings,
  LogOut,
  Download,
} from 'lucide-react';
import { useUiStore, useT } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { useCartStore, getCartDisplayCount } from '@/store/cartStore';
import { useAddressStore } from '@/store/addressStore';
import { usePwaStore } from '@/store/pwaStore';
import { notificationService } from '@/services/notificationService';
import { catalogService, mapMenuItem, mapRestaurant } from '@/services/catalogService';
import { formatCurrency } from '@/lib/config';
import { sanitizeImageUrl } from '@/lib/media';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';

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
  const logout = useAuthStore((s) => s.logout);
  const items = useCartStore((s) => s.items);
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const addSearchHistory = useUiStore((s) => s.addSearchHistory);
  const isPwaInstalled = usePwaStore((s) => s.isInstalled);
  const triggerPwaInstall = usePwaStore((s) => s.triggerInstall);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedTerm, setDebouncedTerm] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const searchBoxRef = useRef<HTMLFormElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const avatar = sanitizeImageUrl(user?.avatar || user?.profile_image);
  const showAvatar = Boolean(avatar && failedAvatarUrl !== avatar);
  const userInitial = (user?.first_name || user?.username || 'U')[0].toUpperCase();
  const fullName = `${user?.first_name || ''} ${user?.last_name || ''}`.trim() || user?.username || '';

  useEffect(() => {
    const tmr = setTimeout(() => setDebouncedTerm(searchTerm.trim()), 220);
    return () => clearTimeout(tmr);
  }, [searchTerm]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        setMenuOpen(false);
      }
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
            src="/nawlny-logo.png"
            alt="Nawlny"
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
        <form ref={searchBoxRef} onSubmit={handleSearch} className="hidden lg:flex flex-1 max-w-2xl relative">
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

        {/* Left Controls (RTL) / Right Controls (LTR) */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Mobile Search Icon */}
          <Link
            href="/search"
            className="lg:hidden w-9 h-9 rounded-xl bg-surface hover:bg-surface-2 flex items-center justify-center text-sub"
            aria-label={t('search')}
          >
            <Search className="w-4 h-4" />
          </Link>

          {/* Cart Button (Innermost: right in RTL, left in LTR) */}
          <button
            type="button"
            onClick={() => setCartDrawerOpen(true)}
            title={t('cart')}
            aria-label={cartCount > 0 ? `${t('cart')} (${cartCount})` : t('cart')}
            className={`hidden md:flex relative w-10 h-10 rounded-full items-center justify-center transition-all ${
              cartCount > 0
                ? 'bg-brand hover:opacity-95 text-white shadow-sm'
                : 'bg-surface hover:bg-surface-2 text-sub'
            }`}
          >
            <ShoppingBag className="w-[18px] h-[18px]" />
            {cartCount > 0 && (
              <span className="absolute -top-0.5 -end-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-brand text-[10px] font-extrabold shadow-sm flex items-center justify-center ring-1 ring-brand/20">
                {cartCount > 9 ? '+9' : cartCount}
              </span>
            )}
          </button>

          {/* Notifications (Center) */}
          {isAuthenticated && (
            <Link
              href="/notifications"
              className="relative w-9 h-9 md:w-10 md:h-10 rounded-full bg-surface hover:bg-surface-2 flex items-center justify-center text-sub transition-colors"
              title={t('notifications')}
              aria-label={t('notifications')}
            >
              <Bell className="w-4 h-4 md:w-[18px] md:h-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -end-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '+9' : unreadCount}
                </span>
              )}
            </Link>
          )}

          {/* Profile Avatar & Dropdown Menu */}
          <div ref={profileMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={isAuthenticated ? t('account') : t('login')}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className={`w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center overflow-hidden transition-all ring-2 ${
                menuOpen ? 'ring-brand/50' : 'ring-transparent hover:ring-brand/25'
              } ${
                isAuthenticated
                  ? 'bg-brand text-white font-extrabold text-sm md:text-base'
                  : 'bg-surface hover:bg-surface-2 text-brand'
              }`}
            >
              {isAuthenticated ? (
                showAvatar ? (
                  <img
                    src={avatar!}
                    alt={fullName}
                    onError={() => setFailedAvatarUrl(avatar!)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  userInitial
                )
              ) : (
                <User className="w-4 h-4 md:w-[18px] md:h-[18px]" />
              )}
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute top-[calc(100%+10px)] end-0 w-72 max-w-[calc(100vw-2rem)] bg-card rounded-2xl border border-subtle shadow-xl overflow-hidden z-50"
              >
                {isAuthenticated && user ? (
                  <div className="p-3.5 bg-surface/60 border-b border-subtle flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-brand text-white flex items-center justify-center font-extrabold text-base overflow-hidden shrink-0">
                      {showAvatar ? (
                        <img
                          src={avatar!}
                          alt={fullName}
                          onError={() => setFailedAvatarUrl(avatar!)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        userInitial
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-extrabold text-main truncate">{fullName}</div>
                      <div className="text-xs text-muted truncate">
                        {user.phone_number || user.email}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 bg-surface/60 border-b border-subtle space-y-2.5">
                    <div className="text-sm font-extrabold text-main">{t('guestTitle')}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        href="/login"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="h-9 rounded-xl bg-brand text-white text-xs font-extrabold flex items-center justify-center hover:opacity-95 transition-opacity"
                      >
                        {t('login')}
                      </Link>
                      <Link
                        href="/register"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="h-9 rounded-xl bg-card border border-subtle text-main text-xs font-bold flex items-center justify-center hover:bg-surface transition-colors"
                      >
                        {t('register')}
                      </Link>
                    </div>
                  </div>
                )}

                <div className="p-1.5">
                  {isAuthenticated && (
                    <>
                      <Link
                        href="/account"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-main hover:bg-surface transition-colors"
                      >
                        <User className="w-4 h-4 text-brand shrink-0" />
                        <span>{t('account')}</span>
                      </Link>
                      <Link
                        href="/orders"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-main hover:bg-surface transition-colors"
                      >
                        <ReceiptText className="w-4 h-4 text-brand shrink-0" />
                        <span>{t('orders')}</span>
                      </Link>
                      <Link
                        href="/addresses"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-main hover:bg-surface transition-colors"
                      >
                        <MapPin className="w-4 h-4 text-brand shrink-0" />
                        <span>{t('addresses')}</span>
                      </Link>
                    </>
                  )}
                  <Link
                    href="/vouchers"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-main hover:bg-surface transition-colors"
                  >
                    <TicketPercent className="w-4 h-4 text-brand shrink-0" />
                    <span>{t('vouchers')}</span>
                  </Link>
                  <Link
                    href="/favorites"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-main hover:bg-surface transition-colors"
                  >
                    <Heart className="w-4 h-4 text-brand shrink-0" />
                    <span>{t('favorites')}</span>
                  </Link>
                  {isAuthenticated && (
                    <Link
                      href="/account/settings"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-main hover:bg-surface transition-colors"
                    >
                      <Settings className="w-4 h-4 text-brand shrink-0" />
                      <span>{t('settings')}</span>
                    </Link>
                  )}
                </div>

                <div className="border-t border-subtle p-1.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl hover:bg-surface transition-colors">
                    <div className="flex items-center gap-3 text-sm font-bold text-main">
                      {theme === 'dark' ? (
                        <Sun className="w-4 h-4 text-brand shrink-0" />
                      ) : (
                        <Moon className="w-4 h-4 text-brand shrink-0" />
                      )}
                      <span>{t('darkMode')}</span>
                    </div>
                    <ToggleSwitch
                      checked={theme === 'dark'}
                      onChange={toggleTheme}
                      ariaLabel={t('darkMode')}
                    />
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={toggleLocale}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl hover:bg-surface transition-colors"
                  >
                    <div className="flex items-center gap-3 text-sm font-bold text-main">
                      <Globe className="w-4 h-4 text-brand shrink-0" />
                      <span>{t('language')}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-lg bg-surface-2 text-xs font-extrabold text-sub">
                      {locale === 'ar' ? 'EN' : 'عربي'}
                    </span>
                  </button>
                  {!isPwaInstalled && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        void triggerPwaInstall();
                      }}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl hover:bg-surface transition-colors"
                    >
                      <div className="flex items-center gap-3 text-sm font-bold text-main">
                        <Download className="w-4 h-4 text-brand shrink-0" />
                        <span>{locale === 'ar' ? 'تثبيت تطبيق ناولني' : 'Install Nawlny App'}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-brand-soft text-[11px] font-extrabold text-brand">
                        {locale === 'ar' ? 'سريع' : 'App'}
                      </span>
                    </button>
                  )}
                </div>

                {isAuthenticated && (
                  <div className="border-t border-subtle p-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        void logout();
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-extrabold text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>{t('logout')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

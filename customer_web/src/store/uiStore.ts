'use client';

import { create } from 'zustand';
import { DICT, type DictKey, type Locale } from '@/lib/i18n';

export type ThemeMode = 'light' | 'dark';

interface UiState {
  locale: Locale;
  theme: ThemeMode;
  cartDrawerOpen: boolean;
  addressModalOpen: boolean;
  searchHistory: string[];
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setCartDrawerOpen: (open: boolean) => void;
  setAddressModalOpen: (open: boolean) => void;
  addSearchHistory: (q: string) => void;
  clearSearchHistory: () => void;
  hydrate: () => void;
}

const LOCALE_KEY = 'nawlny_web_locale';
const THEME_KEY = 'nawlny_web_theme';
const SEARCH_KEY = 'nawlny_web_search_history';

function syncDom(locale: Locale, theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  if (theme === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

export const useUiStore = create<UiState>((set, get) => ({
  locale: 'ar',
  theme: 'light',
  cartDrawerOpen: false,
  addressModalOpen: false,
  searchHistory: [],
  hydrate: () => {
    if (typeof window === 'undefined') return;
    try {
      const savedLocale = localStorage.getItem(LOCALE_KEY) as Locale | null;
      const savedTheme = localStorage.getItem(THEME_KEY) as ThemeMode | null;
      const savedSearch = JSON.parse(localStorage.getItem(SEARCH_KEY) || '[]');
      const locale: Locale = savedLocale === 'en' ? 'en' : 'ar';
      const theme: ThemeMode = savedTheme === 'dark' ? 'dark' : 'light';
      syncDom(locale, theme);
      set({
        locale,
        theme,
        searchHistory: Array.isArray(savedSearch) ? savedSearch.slice(0, 10) : [],
      });
    } catch {}
  },
  setLocale: (locale) => {
    try {
      localStorage.setItem(LOCALE_KEY, locale);
    } catch {}
    syncDom(locale, get().theme);
    set({ locale });
  },
  toggleLocale: () => {
    const next: Locale = get().locale === 'ar' ? 'en' : 'ar';
    get().setLocale(next);
  },
  setTheme: (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
    syncDom(get().locale, theme);
    set({ theme });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },
  setCartDrawerOpen: (cartDrawerOpen) => set({ cartDrawerOpen }),
  setAddressModalOpen: (addressModalOpen) => set({ addressModalOpen }),
  addSearchHistory: (q) => {
    const clean = q.trim();
    if (!clean) return;
    const next = [clean, ...get().searchHistory.filter((x) => x !== clean)].slice(0, 10);
    try {
      localStorage.setItem(SEARCH_KEY, JSON.stringify(next));
    } catch {}
    set({ searchHistory: next });
  },
  clearSearchHistory: () => {
    try {
      localStorage.removeItem(SEARCH_KEY);
    } catch {}
    set({ searchHistory: [] });
  },
}));

export function useT() {
  const locale = useUiStore((s) => s.locale);
  const t = (key: DictKey) => DICT[locale][key];
  return { t, locale, isRtl: locale === 'ar' };
}

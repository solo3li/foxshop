'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search, History, Trash2, AlertCircle, MapPinOff, X } from 'lucide-react';
import { catalogService, mapMenuItem, mapRestaurant } from '@/services/catalogService';
import { getSectorLabel } from '@/lib/sectors';
import { SectorThumb } from '@/components/catalog/SectorVisual';
import { useT, useUiStore } from '@/store/uiStore';
import { useAddressStore } from '@/store/addressStore';
import { useGsapEntrance } from '@/lib/animations';
import { RestaurantCard } from '@/components/catalog/RestaurantCard';
import { FoodItemCard } from '@/components/catalog/FoodItemCard';
import type { StoreSector } from '@/types/models';

export function SearchPageClient({ initialSectors = [] }: { initialSectors?: StoreSector[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const urlQ = params.get('q') || '';
  const urlSector = (params.get('sector') || 'ALL').toUpperCase();
  const { t, locale } = useT();
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const searchHistory = useUiStore((s) => s.searchHistory);
  const addSearchHistory = useUiStore((s) => s.addSearchHistory);
  const clearSearchHistory = useUiStore((s) => s.clearSearchHistory);

  const [query, setQuery] = useState(urlQ);
  const [debouncedQ, setDebouncedQ] = useState(urlQ);
  const [sector, setSector] = useState(urlSector);

  // Sync from browser Back/Forward or Header/Hero navigation
  useEffect(() => {
    setQuery(urlQ);
    setDebouncedQ(urlQ);
  }, [urlQ]);

  useEffect(() => {
    setSector(urlSector);
  }, [urlSector]);

  // Dynamic sectors (SSR seeded + fresh cache)
  const { data: sectorsData } = useQuery({
    queryKey: ['sectors'],
    queryFn: async () => (await catalogService.getSectors()).data?.sectors || [],
    initialData: initialSectors.length ? initialSectors : undefined,
    staleTime: 5 * 60_000,
  });
  const sectors = sectorsData?.length ? sectorsData : initialSectors;

  const syncUrl = useCallback(
    (qVal: string, secVal: string) => {
      const sp = new URLSearchParams();
      if (qVal.trim()) sp.set('q', qVal.trim());
      if (secVal && secVal !== 'ALL') sp.set('sector', secVal);
      const qs = sp.toString();
      router.replace(qs ? `/search?${qs}` : '/search', { scroll: false });
    },
    [router]
  );

  // Live debounced search (250ms) synced cleanly to URL
  useEffect(() => {
    const timer = setTimeout(() => {
      const clean = query.trim();
      setDebouncedQ(clean);
      if (clean !== urlQ.trim() || sector !== urlSector) {
        syncUrl(clean, sector);
      }
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, sector]);

  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['search', debouncedQ, sector, activeAddress?.latitude, activeAddress?.longitude],
    queryFn: async () => {
      const res = await catalogService.searchUniversal(debouncedQ, {
        store_type: sector,
        lat: activeAddress?.latitude,
        lng: activeAddress?.longitude,
      });
      if (res.error && !res.data) {
        throw new Error(res.error);
      }
      let stores = (res.data?.stores || []).map(mapRestaurant);
      let items = (res.data?.products || res.data?.items || []).map((p) => mapMenuItem(p));
      let outsideZoneFallback = false;

      // Auto-expand outside the delivery zone so users never hit a silent empty screen
      if (stores.length === 0 && items.length === 0 && activeAddress?.latitude && activeAddress?.longitude) {
        const wide = await catalogService.searchUniversal(debouncedQ, {
          store_type: sector,
        });
        if (wide.data) {
          const wStores = (wide.data.stores || []).map((s) => ({
            ...mapRestaurant(s),
            isDeliverable: false,
          }));
          const wItems = (wide.data.products || wide.data.items || []).map((p) => mapMenuItem(p));
          if (wStores.length > 0 || wItems.length > 0) {
            stores = wStores;
            items = wItems;
            outsideZoneFallback = true;
          }
        }
      }

      return { stores, items, outsideZoneFallback };
    },
    enabled: debouncedQ.trim().length > 0,
    staleTime: 60_000,
    retry: 1,
  });

  const resultsRef = useGsapEntrance<HTMLDivElement>(
    [debouncedQ, sector, data?.stores.length, data?.items.length],
    { y: 12, duration: 0.28, stagger: 0.025, selector: '[data-anim="card"]' }
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;
    addSearchHistory(clean);
    setDebouncedQ(clean);
    syncUrl(clean, sector);
  };

  const applyRecent = (term: string) => {
    addSearchHistory(term);
    setQuery(term);
    setDebouncedQ(term);
    syncUrl(term, sector);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-4 pointer-events-none" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full h-12 rounded-2xl bg-surface ps-11 pe-10 text-sm font-medium outline-none focus:ring-2 focus:ring-[#D70F64]/25"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setDebouncedQ('');
                syncUrl('', sector);
              }}
              aria-label="Clear search"
              className="absolute top-1/2 -translate-y-1/2 end-3 w-7 h-7 rounded-full hover:bg-surface-2 flex items-center justify-center text-muted"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="h-12 px-6 rounded-2xl bg-brand text-white text-sm font-extrabold shrink-0 hover:opacity-95 active:scale-[0.98] transition-all"
        >
          {t('search')}
        </button>
      </form>

      {/* Dynamic Sector Chips */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          onClick={() => {
            setSector('ALL');
            syncUrl(debouncedQ, 'ALL');
          }}
          className={`shrink-0 h-9 ps-2 pe-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
            sector === 'ALL' ? 'bg-brand text-white' : 'bg-surface text-sub hover:bg-surface-2'
          }`}
        >
          <SectorThumb alt={getSectorLabel('ALL', locale)} size="xs" />
          <span>{getSectorLabel('ALL', locale)}</span>
        </button>
        {sectors.map((sec) => {
          const active = sector === sec.code;
          const label = locale === 'ar' ? sec.short_title || sec.name : getSectorLabel(sec.code, 'en');
          return (
            <button
              key={sec.id || sec.code}
              onClick={() => {
                setSector(sec.code);
                syncUrl(debouncedQ, sec.code);
              }}
              className={`shrink-0 h-9 ps-1.5 pe-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                active ? 'bg-brand text-white' : 'bg-surface text-sub hover:bg-surface-2'
              }`}
            >
              <SectorThumb sector={sec} alt={label} size="xs" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {!debouncedQ && searchHistory.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-sub flex items-center gap-1.5">
              <History className="w-4 h-4" />
              {locale === 'ar' ? 'عمليات البحث الأخيرة' : 'Recent searches'}
            </h2>
            <button
              onClick={clearSearchHistory}
              className="text-xs font-bold text-red-500 flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {locale === 'ar' ? 'مسح' : 'Clear'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {searchHistory.map((h) => (
              <button
                key={h}
                onClick={() => applyRecent(h)}
                className="px-3.5 py-1.5 rounded-full bg-surface hover:bg-surface-2 text-xs font-bold text-main transition-colors"
              >
                {h}
              </button>
            ))}
          </div>
        </div>
      )}

      {isError && (
        <div className="rounded-2xl bg-red-500/10 border border-red-500/20 p-4 flex items-center justify-between gap-3 text-sm font-bold text-red-600 dark:text-red-400">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {locale === 'ar'
              ? 'تعذر تنفيذ البحث حالياً، تأكد من الاتصال وحاول مجدداً.'
              : 'Search failed. Please check your connection and try again.'}
          </span>
          <button
            onClick={() => refetch()}
            className="px-3 py-1.5 rounded-xl bg-red-500 text-white text-xs font-extrabold shrink-0"
          >
            {locale === 'ar' ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}

      {isFetching && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-44 rounded-2xl bg-surface animate-pulse" />
          ))}
        </div>
      )}

      {!isFetching && !isError && debouncedQ && data && (
        <div ref={resultsRef} className="space-y-8">
          {data.outsideZoneFallback && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-center gap-3 text-sm font-bold text-amber-800 dark:text-amber-300">
              <MapPinOff className="w-5 h-5 shrink-0" />
              <span>
                {locale === 'ar'
                  ? 'لا توجد نتائج ضمن نطاق التوصيل الخاص بك حالياً — نعرض لك نتائج مطابقة من مناطق أخرى (خارج نطاق التوصيل).'
                  : 'No matches inside your delivery zone — showing matching stores from other areas (outside your delivery area).'}
              </span>
            </div>
          )}

          {data.stores.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-extrabold text-main">
                {locale === 'ar'
                  ? `المتاجر (${data.stores.length})`
                  : `Stores (${data.stores.length})`}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {data.stores.map((r, idx) => (
                  <div key={r.id} data-anim="card" className="relative">
                    <RestaurantCard restaurant={r} priority={idx < 4} />
                    {data.outsideZoneFallback && (
                      <span className="absolute bottom-14 end-3 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold shadow">
                        {locale === 'ar' ? 'خارج نطاق التوصيل' : 'Outside zone'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {data.items.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-extrabold text-main">
                {locale === 'ar'
                  ? `المنتجات (${data.items.length})`
                  : `Products (${data.items.length})`}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {data.items.map((it, idx) => (
                  <div key={it.id} data-anim="card">
                    <FoodItemCard item={it} priority={idx < 6} />
                  </div>
                ))}
              </div>
            </section>
          )}

          {data.stores.length === 0 && data.items.length === 0 && (
            <div className="rounded-3xl bg-surface p-12 text-center text-sub font-bold space-y-2">
              <p>
                {locale === 'ar'
                  ? `لا توجد نتائج مطابقة لـ "${debouncedQ}"`
                  : `No results found for "${debouncedQ}"`}
              </p>
              {sector !== 'ALL' && (
                <button
                  onClick={() => {
                    setSector('ALL');
                    syncUrl(debouncedQ, 'ALL');
                  }}
                  className="text-sm font-extrabold text-brand hover:underline"
                >
                  {locale === 'ar' ? 'البحث في جميع الأقسام' : 'Search all categories'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

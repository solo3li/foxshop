'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search, History, Trash2 } from 'lucide-react';
import { catalogService, mapMenuItem, mapRestaurant } from '@/services/catalogService';
import { SECTOR_KEYS, getSectorLabel } from '@/lib/sectors';
import { useT, useUiStore } from '@/store/uiStore';
import { useAddressStore } from '@/store/addressStore';
import { RestaurantCard } from '@/components/catalog/RestaurantCard';
import { FoodItemCard } from '@/components/catalog/FoodItemCard';

function SearchContent() {
  const params = useSearchParams();
  const initialQ = params.get('q') || '';
  const { t, locale } = useT();
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const searchHistory = useUiStore((s) => s.searchHistory);
  const addSearchHistory = useUiStore((s) => s.addSearchHistory);
  const clearSearchHistory = useUiStore((s) => s.clearSearchHistory);

  const [query, setQuery] = useState(initialQ);
  const [submitted, setSubmitted] = useState(initialQ);
  const [sector, setSector] = useState('ALL');

  useEffect(() => {
    setQuery(initialQ);
    setSubmitted(initialQ);
  }, [initialQ]);

  const { data, isFetching } = useQuery({
    queryKey: ['search', submitted, sector, activeAddress?.latitude, activeAddress?.longitude],
    queryFn: async () => {
      const res = await catalogService.searchUniversal(submitted, {
        store_type: sector,
        lat: activeAddress?.latitude,
        lng: activeAddress?.longitude,
      });
      return {
        stores: (res.data?.stores || []).map(mapRestaurant),
        items: (res.data?.products || res.data?.items || []).map((p) => mapMenuItem(p)),
      };
    },
    enabled: submitted.trim().length > 0,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;
    addSearchHistory(clean);
    setSubmitted(clean);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <form onSubmit={handleSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-4" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full h-12 rounded-2xl bg-surface ps-11 pe-4 text-sm font-medium outline-none focus:ring-2 focus:ring-[#D70F64]/25"
          />
        </div>
        <button
          type="submit"
          className="h-12 px-6 rounded-2xl bg-brand text-white text-sm font-extrabold shrink-0"
        >
          {t('search')}
        </button>
      </form>

      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {SECTOR_KEYS.map((key) => (
          <button
            key={key}
            onClick={() => setSector(key)}
            className={`shrink-0 h-9 px-3.5 rounded-xl text-xs font-bold ${
              sector === key ? 'bg-brand text-white' : 'bg-surface text-sub'
            }`}
          >
            {getSectorLabel(key, locale)}
          </button>
        ))}
      </div>

      {!submitted && searchHistory.length > 0 && (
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
                onClick={() => {
                  setQuery(h);
                  setSubmitted(h);
                }}
                className="px-3.5 py-1.5 rounded-full bg-surface hover:bg-surface-2 text-xs font-bold text-main"
              >
                {h}
              </button>
            ))}
          </div>
        </div>
      )}

      {isFetching && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-40 rounded-2xl bg-surface animate-pulse" />
          ))}
        </div>
      )}

      {!isFetching && submitted && data && (
        <div className="space-y-8">
          {data.stores.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-extrabold text-main">
                {locale === 'ar'
                  ? `المتاجر (${data.stores.length})`
                  : `Stores (${data.stores.length})`}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {data.stores.map((r) => (
                  <RestaurantCard key={r.id} restaurant={r} />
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
                {data.items.map((it) => (
                  <FoodItemCard key={it.id} item={it} />
                ))}
              </div>
            </section>
          )}

          {data.stores.length === 0 && data.items.length === 0 && (
            <div className="rounded-3xl bg-surface p-12 text-center text-sub font-bold">
              {locale === 'ar'
                ? `لا توجد نتائج مطابقة لـ "${submitted}"`
                : `No results found for "${submitted}"`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto p-6">Loading...</div>}>
      <SearchContent />
    </Suspense>
  );
}

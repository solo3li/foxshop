'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { catalogService, mapRestaurant } from '@/services/catalogService';
import { SECTOR_EMOJI, SECTOR_KEYS, getSectorLabel } from '@/lib/sectors';
import { normalizeArabic } from '@/lib/config';
import { useT } from '@/store/uiStore';
import { useAddressStore } from '@/store/addressStore';
import { RestaurantCard } from '@/components/catalog/RestaurantCard';

function StoresContent() {
  const params = useSearchParams();
  const initialSector = params.get('sector') || 'ALL';
  const { t, locale } = useT();
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const [sector, setSector] = useState(initialSector);
  const [query, setQuery] = useState('');

  const { data: stores = [], isLoading } = useQuery({
    queryKey: ['stores', sector, activeAddress?.latitude, activeAddress?.longitude],
    queryFn: async () => {
      const res = await catalogService.getRestaurants({
        store_type: sector !== 'ALL' ? sector : undefined,
        lat: activeAddress?.latitude,
        lng: activeAddress?.longitude,
      });
      return (res.data || []).map(mapRestaurant);
    },
  });

  const filtered = useMemo(() => {
    const nq = normalizeArabic(query);
    if (!nq) return stores;
    return stores.filter(
      (s) =>
        normalizeArabic(s.name).includes(nq) ||
        normalizeArabic(s.description).includes(nq)
    );
  }, [stores, query]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-extrabold text-main">{t('allStores')}</h1>
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-3.5" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full h-11 rounded-2xl bg-surface ps-10 pe-4 text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
          />
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {SECTOR_KEYS.map((key) => {
          const active = sector === key;
          return (
            <button
              key={key}
              onClick={() => setSector(key)}
              className={`shrink-0 h-10 px-4 rounded-2xl text-sm font-bold flex items-center gap-1.5 transition-all ${
                active ? 'bg-brand text-white' : 'bg-surface text-sub hover:bg-surface-2'
              }`}
            >
              <span>{SECTOR_EMOJI[key]}</span>
              <span>{getSectorLabel(key, locale)}</span>
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-64 rounded-2xl bg-surface animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl bg-surface p-12 text-center text-sub font-bold">
          {locale === 'ar' ? 'لا توجد متاجر مطابقة' : 'No matching stores found'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
          {filtered.map((s) => (
            <RestaurantCard key={s.id} restaurant={s} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function StoresPage() {
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto p-6">Loading...</div>}>
      <StoresContent />
    </Suspense>
  );
}

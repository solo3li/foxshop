'use client';

import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { catalogService, mapRestaurant } from '@/services/catalogService';
import { getSectorLabel } from '@/lib/sectors';
import { SectorThumb } from '@/components/catalog/SectorVisual';
import { normalizeArabic } from '@/lib/config';
import { useT } from '@/store/uiStore';
import { useAddressStore } from '@/store/addressStore';
import { useGsapEntrance } from '@/lib/animations';
import { RestaurantCard } from '@/components/catalog/RestaurantCard';
import type { Restaurant, StoreSector } from '@/types/models';

export function StoresClient({
  initialStores = [],
  initialSectors = [],
}: {
  initialStores?: Restaurant[];
  initialSectors?: StoreSector[];
}) {
  const params = useSearchParams();
  const initialSector = (params.get('sector') || 'ALL').toUpperCase();
  const { t, locale } = useT();
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const [sector, setSector] = useState(initialSector);
  const [query, setQuery] = useState('');

  const { data: sectors = initialSectors } = useQuery({
    queryKey: ['sectors'],
    queryFn: async () => (await catalogService.getSectors()).data?.sectors || [],
    initialData: initialSectors.length ? initialSectors : undefined,
    staleTime: 5 * 60_000,
  });

  const { data: fetchedStores, isLoading } = useQuery({
    queryKey: ['stores', sector, activeAddress?.latitude, activeAddress?.longitude],
    queryFn: async () => {
      const res = await catalogService.getRestaurants({
        store_type: sector !== 'ALL' ? sector : undefined,
        lat: activeAddress?.latitude,
        lng: activeAddress?.longitude,
      });
      return (res.data || []).map(mapRestaurant);
    },
    enabled: Boolean(activeAddress?.latitude && activeAddress?.longitude) || sector !== 'ALL',
    staleTime: 60_000,
  });

  const baseStores = fetchedStores ?? (sector === 'ALL' ? initialStores : []);

  const filtered = useMemo(() => {
    const nq = normalizeArabic(query);
    let list = baseStores;
    if (sector !== 'ALL' && !fetchedStores) {
      list = initialStores.filter((s) => (s.store_type || 'RESTAURANT') === sector);
    }
    if (!nq) return list;
    return list.filter(
      (s) =>
        normalizeArabic(s.name).includes(nq) ||
        normalizeArabic(s.description).includes(nq)
    );
  }, [baseStores, initialStores, fetchedStores, sector, query]);

  const gridRef = useGsapEntrance<HTMLDivElement>([sector, filtered.length], {
    y: 12,
    duration: 0.3,
    stagger: 0.025,
    selector: '[data-anim="store"]',
  });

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
        <button
          onClick={() => setSector('ALL')}
          className={`shrink-0 h-10 ps-2.5 pe-4 rounded-2xl text-sm font-bold flex items-center gap-2 transition-all ${
            sector === 'ALL' ? 'bg-brand text-white' : 'bg-surface text-sub hover:bg-surface-2'
          }`}
        >
          <SectorThumb alt={getSectorLabel('ALL', locale)} size="sm" />
          <span>{getSectorLabel('ALL', locale)}</span>
        </button>
        {sectors.map((sec) => {
          const active = sector === sec.code;
          const label = locale === 'ar' ? sec.short_title || sec.name : getSectorLabel(sec.code, 'en');
          return (
            <button
              key={sec.id || sec.code}
              onClick={() => setSector(sec.code)}
              className={`shrink-0 h-10 ps-2 pe-4 rounded-2xl text-sm font-bold flex items-center gap-2 transition-all ${
                active ? 'bg-brand text-white' : 'bg-surface text-sub hover:bg-surface-2'
              }`}
            >
              <SectorThumb sector={sec} alt={label} size="sm" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {isLoading && filtered.length === 0 ? (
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
        <div ref={gridRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
          {filtered.map((s, idx) => (
            <div key={s.id} data-anim="store">
              <RestaurantCard restaurant={s} priority={idx < 4} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

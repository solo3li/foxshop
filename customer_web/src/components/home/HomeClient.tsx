'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search, ArrowLeft, ArrowRight, Store, Bike } from 'lucide-react';
import { catalogService, mapMenuItem, mapRestaurant } from '@/services/catalogService';
import { getSectorLabel } from '@/lib/sectors';
import { SectorTile } from '@/components/catalog/SectorVisual';
import { sanitizeImageUrl } from '@/lib/media';
import { useT } from '@/store/uiStore';
import { useAddressStore } from '@/store/addressStore';
import { RestaurantCard } from '@/components/catalog/RestaurantCard';
import { FoodItemCard } from '@/components/catalog/FoodItemCard';
import { ProgressiveImage } from '@/components/ui/ProgressiveImage';
import { useGsapEntrance } from '@/lib/animations';
import type { FoodItem, PromoBanner, Restaurant, StoreSector } from '@/types/models';

interface HomeClientProps {
  initialSectors: StoreSector[];
  initialStores: Restaurant[];
  initialQuickItems: FoodItem[];
  initialDeals: FoodItem[];
  initialBanners: PromoBanner[];
}

const INITIAL_VISIBLE_STORES = 8;

export function HomeClient({
  initialSectors,
  initialStores,
  initialQuickItems,
  initialDeals,
  initialBanners,
}: HomeClientProps) {
  const { t, locale, isRtl } = useT();
  const router = useRouter();
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const [selectedSector, setSelectedSector] = useState<string>('ALL');
  const [visibleStoreCount, setVisibleStoreCount] = useState<number>(INITIAL_VISIBLE_STORES);
  const [heroQuery, setHeroQuery] = useState('');
  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  const { data: feed } = useQuery({
    queryKey: ['home-feed', activeAddress?.latitude, activeAddress?.longitude],
    queryFn: async () => {
      const res = await catalogService.getHomeFeed(
        activeAddress
          ? { lat: activeAddress.latitude, lng: activeAddress.longitude }
          : undefined
      );
      if (!res.data) return null;
      return {
        sectors: res.data.sectors || [],
        stores: (res.data.stores || []).map(mapRestaurant),
        quickItems: (res.data.quick_products || []).map((i) => mapMenuItem(i)),
        deals: (res.data.deals || []).map((i) => mapMenuItem(i)),
        banners: res.data.banners || [],
      };
    },
    enabled: Boolean(activeAddress?.latitude && activeAddress?.longitude),
    staleTime: 60_000,
  });

  const sectors = feed?.sectors?.length ? feed.sectors : initialSectors;
  const stores = feed?.stores?.length ? feed.stores : initialStores;
  const quickItems = feed?.quickItems?.length ? feed.quickItems : initialQuickItems;
  const deals = feed?.deals?.length ? feed.deals : initialDeals;
  const banners = feed?.banners?.length ? feed.banners : initialBanners;

  const filteredStores = useMemo(() => {
    if (selectedSector === 'ALL') return stores;
    return stores.filter((s) => (s.store_type || 'RESTAURANT') === selectedSector);
  }, [stores, selectedSector]);

  const handleBannerClick = (b: PromoBanner) => {
    if (b.target_type === 'STORE' && b.target_restaurant) {
      router.push(`/store/${b.target_restaurant}`);
    } else if (b.target_type === 'SECTOR' && b.target_sector_code) {
      setSelectedSector(b.target_sector_code);
    } else if (b.target_type === 'COUPON') {
      router.push('/vouchers');
    }
  };

  const visibleStores = useMemo(
    () => filteredStores.slice(0, visibleStoreCount),
    [filteredStores, visibleStoreCount]
  );

  const storesGridRef = useGsapEntrance<HTMLDivElement>([selectedSector, visibleStores.length], {
    y: 12,
    duration: 0.28,
    stagger: 0.025,
    selector: '[data-anim="store-card"]',
  });

  return (
    <div className="max-w-7xl mx-auto px-4 py-4 md:py-6 space-y-6 md:space-y-8">
      {/* Slim 1-line mobile search pill (desktop uses header autocomplete search) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          router.push(
            heroQuery.trim()
              ? `/search?q=${encodeURIComponent(heroQuery.trim())}`
              : '/search'
          );
        }}
        className="lg:hidden relative"
      >
        <Search className="w-4 h-4 text-brand absolute top-1/2 -translate-y-1/2 start-4 pointer-events-none" />
        <input
          type="search"
          value={heroQuery}
          onChange={(e) => setHeroQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="w-full h-11 rounded-2xl bg-surface text-main placeholder:text-muted ps-11 pe-4 text-sm font-medium outline-none focus:ring-2 focus:ring-[#D70F64]/25"
        />
      </form>

      {/* Promotional Banners */}
      {banners.length > 0 && (
        <section className="flex gap-4 overflow-x-auto no-scrollbar pb-1 snap-x">
          {banners.map((b, idx) => {
            const img = sanitizeImageUrl(b.image);
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => handleBannerClick(b)}
                className="relative snap-start shrink-0 w-[85%] sm:w-[46%] lg:w-[32%] aspect-[16/8] rounded-2xl overflow-hidden bg-surface text-start shadow-sm hover:shadow-md transition-shadow"
              >
                {img ? (
                  <ProgressiveImage
                    src={img}
                    alt={b.title}
                    blurhash={b.image_blurhash}
                    priority={idx === 0}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#D70F64] to-[#9F1239]" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent p-4 flex flex-col justify-end">
                  <div className="font-extrabold text-white text-base line-clamp-1">
                    {b.title}
                  </div>
                  {b.subtitle && (
                    <div className="text-white/85 text-xs line-clamp-1 mt-0.5">
                      {b.subtitle}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* Sector Photo Tiles (Talabat-style backend images — tap active sector again to reset to ALL) */}
      <section className="space-y-3">
        <div className="flex items-start gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-2 pt-1 px-0.5">
          {sectors.map((sec) => {
            const label =
              locale === 'ar'
                ? sec.short_title || sec.name
                : getSectorLabel(sec.code, 'en');
            const isSelected = selectedSector === sec.code;
            return (
              <SectorTile
                key={sec.id || sec.code}
                sector={sec}
                label={label}
                active={isSelected}
                priority
                onClick={() => {
                  setSelectedSector(isSelected ? 'ALL' : sec.code);
                  setVisibleStoreCount(INITIAL_VISIBLE_STORES);
                }}
              />
            );
          })}
        </div>
      </section>

      {/* Deals Strip */}
      {deals.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold text-main">{t('dealsTitle')}</h2>
            <Link
              href="/vouchers"
              className="text-sm font-bold text-brand flex items-center gap-1 hover:underline"
            >
              {t('viewAll')}
              <ArrowIcon className="w-4 h-4" />
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {deals.slice(0, 10).map((item, idx) => (
              <FoodItemCard key={item.id} item={item} compact priority={idx < 4} />
            ))}
          </div>
        </section>
      )}

      {/* Stores Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-xl font-extrabold text-main truncate">
              {selectedSector === 'ALL'
                ? t('popularStores')
                : getSectorLabel(selectedSector, locale)}
            </h2>
            {selectedSector !== 'ALL' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedSector('ALL');
                  setVisibleStoreCount(INITIAL_VISIBLE_STORES);
                }}
                className="px-2.5 py-1 rounded-full bg-surface hover:bg-surface-2 text-xs font-bold text-sub shrink-0 transition-colors"
              >
                {locale === 'ar' ? 'عرض الكل' : 'Show all'}
              </button>
            )}
          </div>
          <Link
            href={selectedSector === 'ALL' ? '/stores' : `/stores?sector=${selectedSector}`}
            className="text-sm font-bold text-brand flex items-center gap-1 hover:underline shrink-0"
          >
            {t('viewAll')}
            <ArrowIcon className="w-4 h-4" />
          </Link>
        </div>

        {filteredStores.length === 0 ? (
          <div className="bg-surface rounded-3xl p-10 text-center space-y-2">
            <p className="font-bold text-main">
              {locale === 'ar'
                ? 'لا توجد متاجر متاحة في هذا القسم حالياً'
                : 'No stores available in this category yet'}
            </p>
            <button
              onClick={() => setSelectedSector('ALL')}
              className="text-sm font-bold text-brand hover:underline"
            >
              {locale === 'ar' ? 'عرض جميع المتاجر' : 'Show all stores'}
            </button>
          </div>
        ) : (
          <>
            <div ref={storesGridRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
              {visibleStores.map((r, idx) => (
                <div key={r.id} data-anim="store-card">
                  <RestaurantCard restaurant={r} priority={idx < 4} />
                </div>
              ))}
            </div>
            {filteredStores.length > visibleStoreCount && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleStoreCount((n) => n + INITIAL_VISIBLE_STORES)}
                  className="h-11 px-6 rounded-2xl bg-surface hover:bg-surface-2 text-main text-sm font-extrabold border border-subtle transition-colors"
                >
                  {locale === 'ar'
                    ? `عرض المزيد من المتاجر (${filteredStores.length - visibleStoreCount} متبقية)`
                    : `Show more stores (${filteredStores.length - visibleStoreCount} remaining)`}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Quick Add Products */}
      {quickItems.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-extrabold text-main">{t('quickItems')}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {quickItems.slice(0, 10).map((item) => (
              <FoodItemCard key={item.id} item={item} compact />
            ))}
          </div>
        </section>
      )}

      {/* Partner CTA Section */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Link
          href="/partner"
          className="p-6 rounded-3xl bg-surface hover:bg-surface-2 transition-colors flex items-center gap-4 border border-subtle"
        >
          <div className="w-14 h-14 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
            <Store className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <h3 className="font-extrabold text-base text-main">{t('applyStore')}</h3>
            <p className="text-xs text-sub mt-0.5">
              {locale === 'ar'
                ? 'مطعم، سوبرماركت، صيدلية أو مشروع منزلي — ابدأ البيع اليوم'
                : 'Restaurant, supermarket, pharmacy, or home business — start selling today'}
            </p>
          </div>
        </Link>
        <Link
          href="/partner?tab=captain"
          className="p-6 rounded-3xl bg-surface hover:bg-surface-2 transition-colors flex items-center gap-4 border border-subtle"
        >
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Bike className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <h3 className="font-extrabold text-base text-main">{t('applyCaptain')}</h3>
            <p className="text-xs text-sub mt-0.5">
              {locale === 'ar'
                ? 'دخل مرن يومي مع متابعة لحظية للرحلات والمحفظة'
                : 'Flexible daily earnings with real-time trip & wallet tracking'}
            </p>
          </div>
        </Link>
      </section>
    </div>
  );
}

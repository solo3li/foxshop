'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Search, Sparkles, ArrowLeft, ArrowRight, Store, Bike } from 'lucide-react';
import { catalogService, mapMenuItem, mapRestaurant } from '@/services/catalogService';
import { SECTOR_EMOJI, getSectorLabel } from '@/lib/sectors';
import { sanitizeImageUrl } from '@/lib/media';
import { useT } from '@/store/uiStore';
import { useAddressStore } from '@/store/addressStore';
import { RestaurantCard } from '@/components/catalog/RestaurantCard';
import { FoodItemCard } from '@/components/catalog/FoodItemCard';
import { ProgressiveImage } from '@/components/ui/ProgressiveImage';
import type { FoodItem, PromoBanner, Restaurant, StoreSector } from '@/types/models';

interface HomeClientProps {
  initialSectors: StoreSector[];
  initialStores: Restaurant[];
  initialQuickItems: FoodItem[];
  initialDeals: FoodItem[];
  initialBanners: PromoBanner[];
}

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

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 md:py-8 space-y-8 md:space-y-10">
      {/* Hero Section */}
      <section className="relative rounded-3xl overflow-hidden bg-gradient-to-br from-[#D70F64] via-[#B80C54] to-[#7A0839] text-white p-6 md:p-10 shadow-lg">
        <div className="absolute -end-16 -top-16 w-64 h-64 rounded-full bg-white/10 blur-2xl pointer-events-none" />
        <div className="absolute -start-10 -bottom-20 w-72 h-72 rounded-full bg-pink-300/15 blur-3xl pointer-events-none" />
        <div className="relative max-w-2xl space-y-4">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            {locale === 'ar'
              ? 'توصيل أسرع في مدينتك مع تتبع مباشر'
              : 'Faster local delivery with live tracking'}
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold leading-tight">
            {locale === 'ar'
              ? 'كل اللي تحتاجه… يوصلك لحد باب بيتك'
              : 'Everything you need, delivered to your door'}
          </h1>
          <p className="text-sm sm:text-base text-white/85 max-w-xl">
            {t('tagline')}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              router.push(
                heroQuery.trim()
                  ? `/search?q=${encodeURIComponent(heroQuery.trim())}`
                  : '/search'
              );
            }}
            className="flex flex-col sm:flex-row gap-2.5 pt-1"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-500 absolute top-1/2 -translate-y-1/2 start-4 pointer-events-none" />
              <input
                type="search"
                value={heroQuery}
                onChange={(e) => setHeroQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full h-12 rounded-2xl bg-white text-zinc-900 placeholder:text-zinc-400 ps-11 pe-4 text-sm font-medium outline-none shadow-sm"
              />
            </div>
            <button
              type="submit"
              className="h-12 px-6 rounded-2xl bg-zinc-950 hover:bg-zinc-900 text-white font-extrabold text-sm shadow-sm transition-colors shrink-0"
            >
              {t('search')}
            </button>
          </form>
        </div>
      </section>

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

      {/* Sector Chips */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            onClick={() => setSelectedSector('ALL')}
            className={`shrink-0 h-11 px-4 rounded-2xl text-sm font-bold flex items-center gap-2 transition-all ${
              selectedSector === 'ALL'
                ? 'bg-brand text-white shadow-sm'
                : 'bg-surface text-sub hover:bg-surface-2'
            }`}
          >
            <span>🌐</span>
            <span>{getSectorLabel('ALL', locale)}</span>
          </button>
          {sectors.map((sec) => {
            const active = selectedSector === sec.code;
            return (
              <button
                key={sec.id || sec.code}
                onClick={() => setSelectedSector(sec.code)}
                className={`shrink-0 h-11 px-4 rounded-2xl text-sm font-bold flex items-center gap-2 transition-all ${
                  active
                    ? 'bg-brand text-white shadow-sm'
                    : 'bg-surface text-sub hover:bg-surface-2'
                }`}
              >
                <span>{SECTOR_EMOJI[sec.code] || '🛍️'}</span>
                <span>{locale === 'ar' ? sec.short_title || sec.name : getSectorLabel(sec.code, 'en')}</span>
              </button>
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
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-main">
            {selectedSector === 'ALL'
              ? t('popularStores')
              : getSectorLabel(selectedSector, locale)}
          </h2>
          <Link
            href={selectedSector === 'ALL' ? '/stores' : `/stores?sector=${selectedSector}`}
            className="text-sm font-bold text-brand flex items-center gap-1 hover:underline"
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
            {filteredStores.map((r, idx) => (
              <RestaurantCard key={r.id} restaurant={r} priority={idx < 4} />
            ))}
          </div>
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

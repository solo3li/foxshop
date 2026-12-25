'use client';

import React, { useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Clock, Star, Bike, Heart, Home } from 'lucide-react';
import { formatCurrency } from '@/lib/config';
import { getSectorLabel } from '@/lib/sectors';
import { useT } from '@/store/uiStore';
import { useFavoriteStore } from '@/store/favoriteStore';
import { ProgressiveImage } from '@/components/ui/ProgressiveImage';
import type { Restaurant } from '@/types/models';

export function RestaurantCard({ restaurant, priority = false }: { restaurant: Restaurant; priority?: boolean }) {
  const { t, locale } = useT();
  const router = useRouter();
  const isFav = useFavoriteStore((s) => s.restaurants.some((x) => x.id === restaurant.id));
  const toggleRestaurant = useFavoriteStore((s) => s.toggleRestaurant);

  const handlePrefetch = useCallback(() => {
    router.prefetch(`/store/${restaurant.id}`);
  }, [router, restaurant.id]);

  return (
    <div
      onMouseEnter={handlePrefetch}
      onFocus={handlePrefetch}
      onTouchStart={handlePrefetch}
      className="group relative bg-card rounded-2xl overflow-hidden border border-subtle hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 flex flex-col"
    >
      <Link href={`/store/${restaurant.id}`} className="block relative aspect-[16/10] bg-surface overflow-hidden">
        <ProgressiveImage
          src={restaurant.image}
          alt={restaurant.name}
          blurhash={restaurant.coverBlurhash}
          priority={priority}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />

        {/* Badges */}
        <div className="absolute top-3 start-3 flex flex-wrap gap-1.5">
          {restaurant.hasActiveOffers && (restaurant.maxDiscountPercent || 0) > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-brand text-white text-xs font-extrabold shadow">
              -{restaurant.maxDiscountPercent}%
            </span>
          )}
          {restaurant.businessKind === 'HOME_BASED' && (
            <span className="px-2 py-1 rounded-full bg-black/65 backdrop-blur-sm text-white text-[11px] font-bold flex items-center gap-1">
              <Home className="w-3 h-3" />
              {locale === 'ar' ? 'مشروع منزلي' : 'Home Made'}
            </span>
          )}
          {restaurant.isBusy && (
            <span className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-[11px] font-bold">
              {t('busy')}
            </span>
          )}
        </div>

        {/* Store Logo */}
        {restaurant.logo && (
          <div className="w-12 h-12 rounded-xl overflow-hidden bg-white shadow-md absolute bottom-3 start-3 border-2 border-white">
            <ProgressiveImage
              src={restaurant.logo}
              alt={`${restaurant.name} logo`}
              blurhash={restaurant.logoBlurhash}
              priority={priority}
              className="w-full h-full object-cover"
            />
          </div>
        )}
      </Link>

      {/* Favorite toggle */}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          toggleRestaurant(restaurant);
        }}
        aria-label={t('favorites')}
        className="absolute top-3 end-3 w-8 h-8 rounded-full bg-white/90 dark:bg-zinc-900/90 backdrop-blur flex items-center justify-center shadow hover:scale-110 transition-transform"
      >
        <Heart
          className={`w-4 h-4 ${isFav ? 'fill-[#D70F64] text-[#D70F64]' : 'text-zinc-600 dark:text-zinc-300'}`}
        />
      </button>

      <Link href={`/store/${restaurant.id}`} className="p-3.5 flex-1 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-extrabold text-[15px] text-main truncate group-hover:text-brand transition-colors">
              {restaurant.name}
            </h3>
            <p className="text-xs text-muted truncate">
              {getSectorLabel(restaurant.store_type, locale)}
              {restaurant.distanceKm != null ? ` · ${restaurant.distanceKm.toFixed(1)} km` : ''}
            </p>
          </div>
          {restaurant.rating > 0 && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-surface shrink-0">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              <span className="text-xs font-extrabold text-main">
                {restaurant.rating.toFixed(1)}
              </span>
            </div>
          )}
        </div>

        <div className="mt-auto pt-2 border-t border-subtle flex items-center justify-between text-xs text-sub font-medium">
          <span className="flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-muted" />
            {restaurant.prepMinutes || 25} {t('min')}
          </span>
          <span className="flex items-center gap-1">
            <Bike className="w-3.5 h-3.5 text-brand" />
            {restaurant.deliveryFee === 0
              ? t('freeDelivery')
              : formatCurrency(restaurant.deliveryFee, locale)}
          </span>
        </div>
      </Link>
    </div>
  );
}

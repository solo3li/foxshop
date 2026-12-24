'use client';

import React, { useState } from 'react';
import { Heart } from 'lucide-react';
import { useFavoriteStore } from '@/store/favoriteStore';
import { useT } from '@/store/uiStore';
import { RestaurantCard } from '@/components/catalog/RestaurantCard';
import { FoodItemCard } from '@/components/catalog/FoodItemCard';

export default function FavoritesPage() {
  const { t, locale } = useT();
  const restaurants = useFavoriteStore((s) => s.restaurants);
  const items = useFavoriteStore((s) => s.items);
  const [tab, setTab] = useState<'stores' | 'items'>('stores');

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-5">
      <h1 className="text-2xl font-extrabold text-main flex items-center gap-2">
        <Heart className="w-6 h-6 text-brand fill-[#D70F64]" />
        {t('favorites')}
      </h1>

      <div className="flex gap-2">
        <button
          onClick={() => setTab('stores')}
          className={`h-10 px-5 rounded-xl text-sm font-bold ${
            tab === 'stores' ? 'bg-brand text-white' : 'bg-surface text-sub'
          }`}
        >
          {t('stores')} ({restaurants.length})
        </button>
        <button
          onClick={() => setTab('items')}
          className={`h-10 px-5 rounded-xl text-sm font-bold ${
            tab === 'items' ? 'bg-brand text-white' : 'bg-surface text-sub'
          }`}
        >
          {locale === 'ar' ? 'المنتجات' : 'Items'} ({items.length})
        </button>
      </div>

      {tab === 'stores' ? (
        restaurants.length === 0 ? (
          <div className="p-12 rounded-3xl bg-surface text-center text-sub font-bold">
            {locale === 'ar' ? 'لا توجد متاجر في المفضلة بعد' : 'No favorite stores yet'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {restaurants.map((r) => (
              <RestaurantCard key={r.id} restaurant={r} />
            ))}
          </div>
        )
      ) : items.length === 0 ? (
        <div className="p-12 rounded-3xl bg-surface text-center text-sub font-bold">
          {locale === 'ar' ? 'لا توجد منتجات في المفضلة بعد' : 'No favorite items yet'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((it) => (
            <FoodItemCard key={it.id} item={it} />
          ))}
        </div>
      )}
    </div>
  );
}

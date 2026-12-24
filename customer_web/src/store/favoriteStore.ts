'use client';

import { create } from 'zustand';
import type { FoodItem, Restaurant } from '@/types/models';

const FAV_STORES_KEY = 'foxshop_favorite_restaurants';
const FAV_ITEMS_KEY = 'foxshop_favorite_items';

interface FavoriteState {
  restaurants: Restaurant[];
  items: FoodItem[];
  hydrate: () => void;
  toggleRestaurant: (r: Restaurant) => void;
  toggleItem: (item: FoodItem) => void;
  isRestaurantFavorite: (id: string) => boolean;
  isItemFavorite: (id: string) => boolean;
}

export const useFavoriteStore = create<FavoriteState>((set, get) => ({
  restaurants: [],
  items: [],
  hydrate: () => {
    if (typeof window === 'undefined') return;
    try {
      const r = JSON.parse(localStorage.getItem(FAV_STORES_KEY) || '[]');
      const it = JSON.parse(localStorage.getItem(FAV_ITEMS_KEY) || '[]');
      set({
        restaurants: Array.isArray(r) ? r : [],
        items: Array.isArray(it) ? it : [],
      });
    } catch {}
  },
  toggleRestaurant: (r) => {
    const exists = get().restaurants.some((x) => x.id === r.id);
    const next = exists
      ? get().restaurants.filter((x) => x.id !== r.id)
      : [r, ...get().restaurants];
    try {
      localStorage.setItem(FAV_STORES_KEY, JSON.stringify(next));
    } catch {}
    set({ restaurants: next });
  },
  toggleItem: (item) => {
    const exists = get().items.some((x) => x.id === item.id);
    const next = exists
      ? get().items.filter((x) => x.id !== item.id)
      : [item, ...get().items];
    try {
      localStorage.setItem(FAV_ITEMS_KEY, JSON.stringify(next));
    } catch {}
    set({ items: next });
  },
  isRestaurantFavorite: (id) => get().restaurants.some((x) => x.id === id),
  isItemFavorite: (id) => get().items.some((x) => x.id === id),
}));

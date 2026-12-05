import { create } from 'zustand';
import { Platform } from 'react-native';
import { Restaurant, FoodItem } from '../types/models';
import { storage } from '../services/storage';

interface FavoriteState {
  restaurants: Restaurant[];
  items: FoodItem[];
  isLoaded: boolean;
  loadFavorites: () => Promise<void>;
  toggleRestaurant: (restaurant: Restaurant) => Promise<boolean>;
  isRestaurantFavorite: (id: string) => boolean;
  toggleItem: (item: FoodItem) => Promise<boolean>;
  isItemFavorite: (id: string) => boolean;
  removeRestaurant: (id: string) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
}

const STORAGE_KEY_RESTAURANTS = 'foxshop_favorite_restaurants';
const STORAGE_KEY_ITEMS = 'foxshop_favorite_items';

function readInitialArray<T>(key: string): T[] {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
  }
  return [];
}

export const useFavoriteStore = create<FavoriteState>((set, get) => ({
  restaurants: readInitialArray<Restaurant>(STORAGE_KEY_RESTAURANTS),
  items: readInitialArray<FoodItem>(STORAGE_KEY_ITEMS),
  isLoaded: Platform.OS === 'web',

  loadFavorites: async () => {
    try {
      const storedRes = await storage.getItem(STORAGE_KEY_RESTAURANTS);
      const storedItems = await storage.getItem(STORAGE_KEY_ITEMS);

      const restaurants = storedRes ? JSON.parse(storedRes) : [];
      const items = storedItems ? JSON.parse(storedItems) : [];

      set({
        restaurants: Array.isArray(restaurants) ? restaurants : [],
        items: Array.isArray(items) ? items : [],
        isLoaded: true,
      });
    } catch (e) {
      console.warn('Failed to load favorites:', e);
      set({ isLoaded: true });
    }
  },

  toggleRestaurant: async (restaurant: Restaurant) => {
    const targetId = String(restaurant.id);
    const current = get().restaurants;
    const exists = current.some((r) => String(r.id) === targetId);
    const updated = exists
      ? current.filter((r) => String(r.id) !== targetId)
      : [...current, restaurant];

    set({ restaurants: updated });
    await storage.setItem(STORAGE_KEY_RESTAURANTS, JSON.stringify(updated));
    return !exists;
  },

  isRestaurantFavorite: (id: string) => {
    const targetId = String(id);
    return get().restaurants.some((r) => String(r.id) === targetId);
  },

  removeRestaurant: async (id: string) => {
    const targetId = String(id);
    const updated = get().restaurants.filter((r) => String(r.id) !== targetId);
    set({ restaurants: updated });
    await storage.setItem(STORAGE_KEY_RESTAURANTS, JSON.stringify(updated));
  },

  toggleItem: async (item: FoodItem) => {
    const targetId = String(item.id);
    const current = get().items;
    const exists = current.some((i) => String(i.id) === targetId);
    const updated = exists
      ? current.filter((i) => String(i.id) !== targetId)
      : [...current, item];

    set({ items: updated });
    await storage.setItem(STORAGE_KEY_ITEMS, JSON.stringify(updated));
    return !exists;
  },

  isItemFavorite: (id: string) => {
    const targetId = String(id);
    return get().items.some((i) => String(i.id) === targetId);
  },

  removeItem: async (id: string) => {
    const targetId = String(id);
    const updated = get().items.filter((i) => String(i.id) !== targetId);
    set({ items: updated });
    await storage.setItem(STORAGE_KEY_ITEMS, JSON.stringify(updated));
  },
}));

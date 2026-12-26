'use client';

import { create } from 'zustand';
import {
  computeLineTotal,
  getMinOrderQuantity,
  getQuantityStep,
  isWeightedUnit,
  roundQty,
} from '@/lib/quantity';
import type { CartItem, FoodItem, SelectedModifier } from '@/types/models';

export function buildCartKey(itemId: string, modifiers?: SelectedModifier[]): string {
  if (!modifiers || modifiers.length === 0) return itemId;
  const sortedIds = [...modifiers].map((m) => m.id).sort().join(',');
  return `${itemId}::${sortedIds}`;
}

const CART_KEY = 'nawlny_web_cart_v1';

function persistCart(items: CartItem[], restaurantId: string | null, restaurantName: string | null) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CART_KEY, JSON.stringify({ items, restaurantId, restaurantName }));
  } catch {}
}

interface CartState {
  items: CartItem[];
  restaurantId: string | null;
  restaurantName: string | null;
  hydrate: () => void;
  addItem: (
    item: FoodItem,
    restaurantId?: string,
    restaurantName?: string,
    selectedModifiers?: SelectedModifier[],
    quantity?: number
  ) => void;
  removeItem: (idOrCartKey: string) => void;
  deleteItem: (idOrCartKey: string) => void;
  clearCart: () => void;
  getTotalPrice: () => number;
  getTotalWeightKg: () => number;
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  restaurantId: null,
  restaurantName: null,

  hydrate: () => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(CART_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.items)) {
        set({
          items: parsed.items,
          restaurantId: parsed.restaurantId || null,
          restaurantName: parsed.restaurantName || null,
        });
      }
    } catch {}
  },

  addItem: (item, resId, resName, selectedModifiers, quantity) => {
    const targetResId = resId || item.restaurantId || get().restaurantId;
    const effectiveModifiers =
      selectedModifiers !== undefined ? selectedModifiers : (item as CartItem).selectedModifiers;
    const cartKey = buildCartKey(item.id, effectiveModifiers);
    const basePrice =
      (item as CartItem).basePrice !== undefined
        ? Number((item as CartItem).basePrice)
        : Number(item.price) || 0;
    const modifiersDelta = (effectiveModifiers || []).reduce(
      (sum, m) => sum + (Number(m.price_delta) || 0),
      0
    );
    const unitPrice = Number((basePrice + modifiersDelta).toFixed(2));
    const stepQty = getQuantityStep(item);
    const minQty = getMinOrderQuantity(item);

    set((state) => {
      const isDifferent = Boolean(
        state.restaurantId && targetResId && state.restaurantId !== targetResId
      );
      const currentItems = isDifferent ? [] : state.items;
      const targetResName =
        resName || item.restaurantName || (isDifferent ? null : state.restaurantName);

      const existing = currentItems.find((i) => (i.cartKey || i.id) === cartKey);
      let addQty =
        quantity !== undefined ? Math.max(0.01, roundQty(quantity)) : existing ? stepQty : minQty;

      if (item.is_stock_tracked && item.stock_quantity !== undefined) {
        const currentTotalForId = currentItems
          .filter((i) => i.id === item.id)
          .reduce((sum, i) => sum + i.quantity, 0);
        const remaining = roundQty(Number(item.stock_quantity) - currentTotalForId);
        if (remaining <= 0) return state;
        addQty = Math.min(addQty, remaining);
      }

      const nextItems = existing
        ? currentItems.map((i) =>
            (i.cartKey || i.id) === cartKey
              ? {
                  ...i,
                  quantity: roundQty(i.quantity + addQty),
                  restaurantId: targetResId || i.restaurantId,
                  restaurantName: resName || item.restaurantName || i.restaurantName,
                }
              : i
          )
        : [
            ...currentItems,
            {
              ...item,
              cartKey,
              basePrice,
              price: unitPrice,
              selectedModifiers:
                effectiveModifiers && effectiveModifiers.length > 0
                  ? effectiveModifiers
                  : undefined,
              quantity: addQty,
              restaurantId: targetResId || undefined,
              restaurantName: resName || item.restaurantName,
            },
          ];

      const nextResId = targetResId || state.restaurantId || null;
      persistCart(nextItems, nextResId, targetResName || null);
      return { items: nextItems, restaurantId: nextResId, restaurantName: targetResName || null };
    });
  },

  removeItem: (idOrCartKey) => {
    set((state) => {
      const existing =
        state.items.find((i) => i.cartKey === idOrCartKey) ||
        state.items.find((i) => i.id === idOrCartKey);
      if (!existing) return state;
      const targetKey = existing.cartKey || existing.id;
      const nextQty = roundQty(existing.quantity - getQuantityStep(existing));
      const minQty = getMinOrderQuantity(existing);

      const nextItems =
        nextQty >= minQty - 1e-6 && nextQty > 0
          ? state.items.map((i) =>
              (i.cartKey || i.id) === targetKey ? { ...i, quantity: nextQty } : i
            )
          : state.items.filter((i) => (i.cartKey || i.id) !== targetKey);

      const nextResId = nextItems.length === 0 ? null : state.restaurantId;
      const nextResName = nextItems.length === 0 ? null : state.restaurantName;
      persistCart(nextItems, nextResId, nextResName);
      return { items: nextItems, restaurantId: nextResId, restaurantName: nextResName };
    });
  },

  deleteItem: (idOrCartKey) => {
    set((state) => {
      const hasExact = state.items.some((i) => i.cartKey === idOrCartKey);
      const nextItems = state.items.filter((i) =>
        hasExact ? (i.cartKey || i.id) !== idOrCartKey : i.id !== idOrCartKey
      );
      const nextResId = nextItems.length === 0 ? null : state.restaurantId;
      const nextResName = nextItems.length === 0 ? null : state.restaurantName;
      persistCart(nextItems, nextResId, nextResName);
      return { items: nextItems, restaurantId: nextResId, restaurantName: nextResName };
    });
  },

  clearCart: () => {
    persistCart([], null, null);
    set({ items: [], restaurantId: null, restaurantName: null });
  },

  getTotalPrice: () =>
    get().items.reduce((total, item) => {
      const base =
        item.basePrice !== undefined ? Number(item.basePrice) : Number(item.price) || 0;
      const mods = (item.selectedModifiers || []).reduce(
        (s, m) => s + (Number(m.price_delta) || 0),
        0
      );
      return total + computeLineTotal(base, mods, item.quantity, item.pricing_unit);
    }, 0),

  getTotalWeightKg: () =>
    get().items.reduce((sum, item) => {
      if (item.pricing_unit === 'GRAM') return sum + item.quantity / 1000;
      if (item.pricing_unit === 'KG' || item.pricing_unit === 'LITER') return sum + item.quantity;
      return sum;
    }, 0),
}));

export const getCartDisplayCount = (items: CartItem[]): number =>
  items.reduce((sum, item) => sum + (isWeightedUnit(item.pricing_unit) ? 1 : item.quantity), 0);

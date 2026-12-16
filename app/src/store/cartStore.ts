import { create } from 'zustand';
import { FoodItem } from '../types/models';
import {
  computeLineTotal,
  getMinOrderQuantity,
  getQuantityStep,
  isWeightedUnit,
  roundQty,
} from '../utils/quantity';

export interface SelectedModifier {
  id: string;
  name: string;
  price_delta: number;
}

export interface CartItem extends FoodItem {
  quantity: number;
  cartKey: string;
  basePrice?: number;
  selectedModifiers?: SelectedModifier[];
}

export function buildCartKey(itemId: string, modifiers?: SelectedModifier[]): string {
  if (!modifiers || modifiers.length === 0) return itemId;
  const sortedIds = [...modifiers].map((m) => m.id).sort().join(',');
  return `${itemId}::${sortedIds}`;
}

interface CartState {
  items: CartItem[];
  restaurantId: string | null;
  restaurantName: string | null;
  setRestaurant: (id: string, name?: string) => void;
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
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  restaurantId: null,
  restaurantName: null,
  setRestaurant: (id, name) => set({ restaurantId: id, restaurantName: name || null }),
  addItem: (item, resId, resName, selectedModifiers, quantity) => {
    const targetResId = resId || item.restaurantId || get().restaurantId;
    const effectiveModifiers =
      selectedModifiers !== undefined
        ? selectedModifiers
        : (item as CartItem).selectedModifiers;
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
      // If adding from a different restaurant, replace cart with the new restaurant's item
      const isDifferentRestaurant = Boolean(
        state.restaurantId && targetResId && state.restaurantId !== targetResId
      );
      const currentItems = isDifferentRestaurant ? [] : state.items;
      const targetResName =
        resName ||
        item.restaurantName ||
        (isDifferentRestaurant ? null : state.restaurantName);

      const existingItem = currentItems.find((i) => (i.cartKey || i.id) === cartKey);
      const requestedAdd =
        quantity !== undefined
          ? Math.max(0.01, roundQty(quantity))
          : existingItem
          ? stepQty
          : minQty;

      let addQty = requestedAdd;
      if (item.is_stock_tracked && item.stock_quantity !== undefined) {
        const currentTotalForId = currentItems
          .filter((i) => i.id === item.id)
          .reduce((sum, i) => sum + i.quantity, 0);
        const remaining = roundQty(Number(item.stock_quantity) - currentTotalForId);
        if (remaining <= 0) {
          return state;
        }
        addQty = Math.min(addQty, remaining);
      }

      if (existingItem) {
        return {
          restaurantId: targetResId || state.restaurantId,
          restaurantName: targetResName,
          items: currentItems.map((i) =>
            (i.cartKey || i.id) === cartKey
              ? {
                  ...i,
                  quantity: roundQty(i.quantity + addQty),
                  restaurantId: targetResId || i.restaurantId,
                  restaurantName: resName || item.restaurantName || i.restaurantName,
                }
              : i
          ),
        };
      }
      return {
        restaurantId: targetResId || state.restaurantId,
        restaurantName: targetResName,
        items: [
          ...currentItems,
          {
            ...item,
            cartKey,
            basePrice,
            price: unitPrice,
            selectedModifiers: effectiveModifiers && effectiveModifiers.length > 0 ? effectiveModifiers : undefined,
            quantity: addQty,
            restaurantId: targetResId || undefined,
            restaurantName: resName || item.restaurantName,
          },
        ],
      };
    });
  },
  removeItem: (idOrCartKey) => {
    set((state) => {
      const matchByKey = state.items.find((i) => i.cartKey === idOrCartKey);
      const existingItem = matchByKey || state.items.find((i) => i.id === idOrCartKey);
      if (!existingItem) return state;
      const targetKey = existingItem.cartKey || existingItem.id;
      const stepQty = getQuantityStep(existingItem);
      const minQty = getMinOrderQuantity(existingItem);
      const nextQty = roundQty(existingItem.quantity - stepQty);

      if (nextQty >= minQty - 1e-6 && nextQty > 0) {
        return {
          items: state.items.map((i) =>
            (i.cartKey || i.id) === targetKey ? { ...i, quantity: nextQty } : i
          ),
        };
      }
      const remainingItems = state.items.filter((i) => (i.cartKey || i.id) !== targetKey);
      return {
        items: remainingItems,
        restaurantId: remainingItems.length === 0 ? null : state.restaurantId,
        restaurantName: remainingItems.length === 0 ? null : state.restaurantName,
      };
    });
  },
  deleteItem: (idOrCartKey) => {
    set((state) => {
      const hasExactKey = state.items.some((i) => i.cartKey === idOrCartKey);
      const remainingItems = state.items.filter((i) =>
        hasExactKey ? (i.cartKey || i.id) !== idOrCartKey : i.id !== idOrCartKey
      );
      return {
        items: remainingItems,
        restaurantId: remainingItems.length === 0 ? null : state.restaurantId,
        restaurantName: remainingItems.length === 0 ? null : state.restaurantName,
      };
    });
  },
  clearCart: () => set({ items: [], restaurantId: null, restaurantName: null }),
  getTotalPrice: () => {
    return get().items.reduce((total, item) => {
      const basePrice = item.basePrice !== undefined ? Number(item.basePrice) : Number(item.price) || 0;
      const modsDelta = (item.selectedModifiers || []).reduce(
        (sum, m) => sum + (Number(m.price_delta) || 0),
        0
      );
      return total + computeLineTotal(basePrice, modsDelta, item.quantity, item.pricing_unit);
    }, 0);
  },
}));

export const getCartDisplayCount = (items: CartItem[]): number =>
  items.reduce((sum, item) => sum + (isWeightedUnit(item.pricing_unit) ? 1 : item.quantity), 0);

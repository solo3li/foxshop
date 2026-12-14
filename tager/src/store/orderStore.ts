import { create } from 'zustand';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { Order } from '../types';
import { soundNotifier } from '../utils/sound';

export type MerchantOrderActionStatus =
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'ON_THE_WAY'
  | 'DELIVERED'
  | 'CANCELLED';

interface OrderState {
  orders: Order[];
  isLoading: boolean;
  error: string | null;
  isSoundEnabled: boolean;
  lastOrderCount: number;
  hasLoadedOnce: boolean;

  fetchLiveOrders: () => Promise<void>;
  updateOrderStatus: (orderId: string, status: MerchantOrderActionStatus) => Promise<boolean>;
  upsertOrder: (order: Order) => void;
  toggleSound: () => void;
}

export const useOrderStore = create<OrderState>((set, get) => ({
  orders: [],
  isLoading: false,
  error: null,
  isSoundEnabled: true,
  lastOrderCount: 0,
  hasLoadedOnce: false,

  fetchLiveOrders: async () => {
    set({ isLoading: true, error: null });
    const res = await api.getLiveOrders();
    if (res.data) {
      const newOrders = res.data;
      const prevCount = get().lastOrderCount;
      const alreadyLoaded = get().hasLoadedOnce;

      const newIncomingCount = newOrders.filter(
        (o) => o.status === 'CONFIRMED' || o.status === 'PENDING'
      ).length;

      // Only play alert chime after initial load so login doesn't falsely ring for existing orders
      if (alreadyLoaded && newIncomingCount > prevCount && get().isSoundEnabled) {
        soundNotifier.playNewOrderAlert();
      }

      set({
        orders: newOrders,
        lastOrderCount: newIncomingCount,
        hasLoadedOnce: true,
        isLoading: false,
        error: null,
      });
    } else {
      set({
        isLoading: false,
        error: res.error || 'تعذر تحميل الطلبات الحية',
      });
    }
  },

  updateOrderStatus: async (orderId, status) => {
    const prevOrders = get().orders;
    set({
      orders: prevOrders.map((o) => (o.id === orderId ? { ...o, status } : o)),
    });

    const res = await api.updateOrderStatus(orderId, status);
    if (res.data) {
      const updatedOrder: Order = (res.data as { order?: Order }).order || (res.data as Order);
      set({
        orders: get().orders.map((o) => (o.id === orderId ? updatedOrder : o)),
      });
      return true;
    } else {
      set({ orders: prevOrders });
      toast.error(res.error || 'تعذر تحديث حالة الطلب');
      return false;
    }
  },

  upsertOrder: (order) => {
    const current = get().orders;
    const exists = current.some((o) => o.id === order.id);
    set({
      orders: exists ? current.map((o) => (o.id === order.id ? order : o)) : [order, ...current],
    });
  },

  toggleSound: () => {
    const next = !get().isSoundEnabled;
    soundNotifier.setMuted(!next);
    set({ isSoundEnabled: next });
  },
}));

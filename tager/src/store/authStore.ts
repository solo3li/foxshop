import { create } from 'zustand';
import { toast } from 'sonner';
import { api } from '../api/client';
import { unregisterTagerWebPush } from '../utils/webPush';
import type { User, Restaurant } from '../types';

interface AuthState {
  token: string | null;
  user: User | null;
  restaurant: Restaurant | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;

  login: (credentials: { username: string; password: string }) => Promise<boolean>;
  clearError: () => void;
  loadStoredAuth: () => Promise<void>;
  fetchRestaurant: () => Promise<void>;
  toggleStoreBusy: () => Promise<void>;
  updateStoreStatus: (status: 'OPEN' | 'BUSY' | 'CLOSED') => Promise<boolean>;
  updateRestaurantInfo: (updated: Partial<Restaurant>) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => {
  if (typeof window !== 'undefined') {
    window.addEventListener('auth:unauthorized', () => {
      get().logout();
    });
    window.addEventListener('auth:token-refreshed', (event: Event) => {
      const nextToken = (event as CustomEvent<string>).detail || api.getToken();
      if (nextToken) {
        set({ token: nextToken });
      }
    });
  }

  return {
    token: typeof window !== 'undefined' ? localStorage.getItem('tager_token') : null,
    user: null,
    restaurant: null,
    isAuthenticated: false,
    isLoading: typeof window !== 'undefined' && !!localStorage.getItem('tager_token'),
    error: null,

    clearError: () => set({ error: null }),

    login: async (credentials) => {
      set({ isLoading: true, error: null });
      const res = await api.login(credentials);

      if (res.data?.access) {
        const user = res.data.user;
        if (!user || user.role !== 'MERCHANT') {
          api.setToken(null);
          set({
            error: 'عذراً، هذا الحساب ليس حساب تاجر مصرح له بدخول لوحة المتجر',
            isLoading: false,
            isAuthenticated: false,
            token: null,
            user: null,
            restaurant: null,
          });
          return false;
        }

        api.setToken(res.data.access, res.data.refresh);
        const restRes = await api.getMyRestaurants();

        if (restRes.error || !restRes.data || restRes.data.length === 0) {
          api.setToken(null);
          set({
            error: 'عذراً، هذا الحساب غير مرتبط بأي متجر مسجل. يرجى مراجعة الإدارة.',
            isLoading: false,
            isAuthenticated: false,
            token: null,
            user: null,
            restaurant: null,
          });
          return false;
        }

        const rest = restRes.data[0];
        const status: 'OPEN' | 'BUSY' | 'CLOSED' =
          rest.is_active === false ? 'CLOSED' : rest.is_busy ? 'BUSY' : 'OPEN';

        set({
          token: res.data.access,
          user,
          restaurant: { ...rest, status },
          isAuthenticated: true,
          isLoading: false,
          error: null,
        });
        return true;
      } else {
        set({
          error: res.error || 'فشل تسجيل الدخول، تأكد من بياناتك',
          isLoading: false,
        });
        return false;
      }
    },

    loadStoredAuth: async () => {
      const token = typeof window !== 'undefined' ? localStorage.getItem('tager_token') : null;
      if (!token) {
        set({ isAuthenticated: false, isLoading: false, token: null });
        return;
      }

      api.setToken(token);
      set({ isLoading: true, token, error: null });

      const profileRes = await api.getProfile();
      if (profileRes.status === 401 || profileRes.status === 403) {
        get().logout();
        set({ isLoading: false });
        return;
      }

      // Transient network or 5xx error: do NOT wipe tokens/logout
      if (profileRes.status === 0 || profileRes.status >= 500 || !profileRes.data) {
        set({
          isLoading: false,
          error: profileRes.error || 'تعذر الاتصال بالخادم مؤقتاً، يرجى المحاولة مرة أخرى',
        });
        return;
      }

      const user = profileRes.data;
      if (user.role !== 'MERCHANT') {
        get().logout();
        set({ error: 'عذراً، هذا الحساب ليس حساب تاجر مصرح له بدخول لوحة المتجر', isLoading: false });
        return;
      }

      const restRes = await api.getMyRestaurants();
      if (restRes.status === 401 || restRes.status === 403) {
        get().logout();
        set({ isLoading: false });
        return;
      }

      if (restRes.status === 0 || restRes.status >= 500) {
        set({
          isLoading: false,
          error: restRes.error || 'تعذر تحميل بيانات المتجر مؤقتاً، يرجى المحاولة مرة أخرى',
        });
        return;
      }

      if (!restRes.data || restRes.data.length === 0) {
        get().logout();
        set({
          error: 'عذراً، هذا الحساب غير مرتبط بأي متجر مسجل. يرجى مراجعة الإدارة.',
          isLoading: false,
        });
        return;
      }

      const rest = restRes.data[0];
      const status: 'OPEN' | 'BUSY' | 'CLOSED' =
        rest.is_active === false ? 'CLOSED' : rest.is_busy ? 'BUSY' : 'OPEN';

      set({
        token: api.getToken(),
        user,
        restaurant: { ...rest, status },
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });
    },

    fetchRestaurant: async () => {
      const res = await api.getMyRestaurants();
      if (res.status === 401 || res.status === 403) {
        get().logout();
        return;
      }
      if (res.data && res.data.length > 0) {
        const rest = res.data[0];
        const status: 'OPEN' | 'BUSY' | 'CLOSED' =
          rest.is_active === false ? 'CLOSED' : rest.is_busy ? 'BUSY' : 'OPEN';
        set({ restaurant: { ...rest, status } });
      }
    },

    toggleStoreBusy: async () => {
      const current = get().restaurant;
      if (!current) return;

      const newStatus = current.is_busy ? 'OPEN' : 'BUSY';
      await get().updateStoreStatus(newStatus);
    },

    updateStoreStatus: async (newStatus: 'OPEN' | 'BUSY' | 'CLOSED') => {
      const current = get().restaurant;
      if (!current) return false;

      // Optimistic update
      set({
        restaurant: {
          ...current,
          status: newStatus,
          is_busy: newStatus === 'BUSY',
          is_active: newStatus !== 'CLOSED',
        },
      });

      const res = await api.updateStoreStatus(current.id, newStatus);
      if (res.data) {
        set({
          restaurant: {
            ...current,
            status: res.data.status,
            is_busy: res.data.is_busy,
            is_active: res.data.is_active,
          },
        });
        const label =
          res.data.status === 'OPEN'
            ? 'المتجر مفتوح الآن لاستقبال الطلبات'
            : res.data.status === 'BUSY'
            ? 'تم تحويل المتجر إلى وضع مشغول مؤقتاً'
            : 'تم إغلاق المتجر مؤقتاً';
        toast.success(label);
        return true;
      } else {
        toast.error(res.error || 'تعذر تحديث حالة المتجر');
        await get().fetchRestaurant();
        return false;
      }
    },

    updateRestaurantInfo: (updated: Partial<Restaurant>) => {
      const current = get().restaurant;
      if (current) {
        set({ restaurant: { ...current, ...updated } });
      }
    },

    logout: () => {
      unregisterTagerWebPush();
      api.logout();
      set({
        token: null,
        user: null,
        restaurant: null,
        isAuthenticated: false,
        isLoading: false,
        error: null,
      });
    },
  };
});

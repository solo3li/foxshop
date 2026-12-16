import { create } from 'zustand';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { syncOfferCredentials, clearOfferCredentials } from '../services/offerBackgroundService';
import { stopBackgroundLocationTracking } from '../services/locationService';
import { useSoundStore } from './soundStore';

export interface DriverUser {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  phone_number: string;
  email?: string;
  role: string;
  avatar?: string | null;
}

export interface DriverProfileData {
  vehicle_type?: string;
  license_plate?: string;
  rating?: number;
  total_delivered_orders?: number;
  cash_in_hand?: string | number;
  is_online?: boolean;
}

interface RegisterDriverPayload {
  username: string;
  password: string;
  phone_number: string;
  first_name: string;
  last_name: string;
  vehicle_type: 'MOTORCYCLE' | 'CAR' | 'BICYCLE';
  license_plate?: string;
}

interface AuthState {
  user: DriverUser | null;
  driverProfile: DriverProfileData | null;
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isPendingApproval: boolean;
  isInitialized: boolean;
  isLoading: boolean;
  error: string | null;

  login: (username: string, password: string) => Promise<boolean>;
  register: (payload: RegisterDriverPayload) => Promise<{ success: boolean; isPending?: boolean }>;
  checkApprovalStatus: () => Promise<boolean>;
  setApproved: () => void;
  updateProfile: (formData: FormData) => Promise<{ success: boolean; error?: string }>;
  logout: (options?: { skipRemote?: boolean }) => Promise<void>;
  requestAccountDeletion: (reason?: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  loadStoredAuth: () => Promise<void>;
  fetchProfile: () => Promise<void>;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => {
  api.onUnauthorized(() => {
    void get().logout({ skipRemote: true });
  });

  return {
    user: null,
    driverProfile: null,
    token: null,
    refreshToken: null,
    isAuthenticated: false,
    isPendingApproval: false,
    isInitialized: false,
    isLoading: false,
    error: null,

    clearError: () => set({ error: null }),

    setApproved: () => {
      set({ isPendingApproval: false, isAuthenticated: true });
    },

    updateProfile: async (formData: FormData) => {
      set({ isLoading: true, error: null });
      const res = await api.patch('/api/v1/auth/profile/', formData);
      if (res.error || !res.data) {
        const err = res.error || 'فشل تحديث الملف الشخصي';
        set({ isLoading: false, error: err });
        return { success: false, error: err };
      }

      const updatedUser = res.data;
      await storage.setItem('foxshop_driver_user', JSON.stringify(updatedUser));
      set({
        user: updatedUser,
        isLoading: false,
        error: null,
      });
      return { success: true };
    },

    checkApprovalStatus: async () => {
      const user = get().user;
      if (!user?.id) return false;
      const res = await api.get(`/api/v1/auth/driver/check-status/?user_id=${user.id}`);
      if (res.data?.is_active) {
        set({ isPendingApproval: false, isAuthenticated: true });
        return true;
      }
      return false;
    },

    login: async (username: string, password: string) => {
      set({ isLoading: true, error: null });
      const res = await api.post('/api/v1/auth/login/', { username, password });

      if (res.error || !res.data) {
        set({ isLoading: false, error: res.error || 'فشل تسجيل الدخول' });
        return false;
      }

      const { access, refresh, user } = res.data;

      if (user.role !== 'DRIVER') {
        set({ isLoading: false, error: 'هذا الحساب غير مصرح له باستخدام تطبيق السائقين' });
        return false;
      }

      api.setCachedToken(access);
      await Promise.all([
        storage.setItem('foxshop_driver_access_token', access),
        storage.setItem('foxshop_driver_refresh_token', refresh),
        storage.setItem('foxshop_driver_user', JSON.stringify(user)),
      ]);

      set({
        user,
        token: access,
        refreshToken: refresh,
        isAuthenticated: true,
        isPendingApproval: false,
        isLoading: false,
        error: null,
      });

      // Fetch full driver profile & sync native FCM credentials
      void syncOfferCredentials(false);
      get().fetchProfile();
      return true;
    },

    register: async (payload: RegisterDriverPayload) => {
      set({ isLoading: true, error: null });
      const res = await api.post('/api/v1/auth/driver/register/', payload);

      if (res.error || !res.data) {
        set({ isLoading: false, error: res.error || 'فشل إنشاء حساب السائق' });
        return { success: false };
      }

      const user = res.data.user;
      if (user) {
        await storage.setItem('foxshop_driver_user', JSON.stringify(user));
      }

      set({
        user: user || null,
        isLoading: false,
        isPendingApproval: true,
        error: null,
      });

      return { success: true, isPending: true };
    },

    fetchProfile: async () => {
      const res = await api.get('/api/v1/driver/profile/');
      if (res.data) {
        set({ driverProfile: res.data });
      }
    },

    logout: async (options?: { skipRemote?: boolean }) => {
      const refresh =
        get().refreshToken || (await storage.getItem('foxshop_driver_refresh_token'));
      if (!options?.skipRemote && (get().token || refresh)) {
        try {
          await api.post('/api/v1/auth/logout/', refresh ? { refresh } : {});
        } catch {
          // Proceed with local cleanup if offline or token expired
        }
      }
      try {
        const { unregisterDriverPushToken } = await import('../services/pushOfferService');
        await unregisterDriverPushToken();
      } catch {
        // ignore push unregister failure
      }
      api.setCachedToken(null);
      await Promise.allSettled([
        clearOfferCredentials(),
        stopBackgroundLocationTracking(),
        storage.removeItem('foxshop_driver_access_token'),
        storage.removeItem('foxshop_driver_refresh_token'),
        storage.removeItem('foxshop_driver_user'),
        storage.removeItem('foxshop_driver_trips_cache_v1'),
        storage.removeItem('foxshop_driver_analytics_cache_v1'),
        storage.removeItem('foxshop_driver_wallet_cache_v1'),
        storage.removeItem('foxshop_driver_tickets_cache_v1'),
      ]);

      set({
        user: null,
        driverProfile: null,
        token: null,
        refreshToken: null,
        isAuthenticated: false,
        isPendingApproval: false,
        error: null,
      });
    },

    requestAccountDeletion: async (reason?: string) => {
      const res = await api.post<{ message?: string }>('/api/v1/auth/driver/request-deletion/', {
        reason: reason || '',
      });
      if (res.status >= 200 && res.status < 300 && !res.error) {
        return {
          ok: true,
          message:
            res.data?.message ||
            'تم إرسال طلب حذف حسابك إلى المشرف وسيتم تنفيذه بعد مراجعة وتصفية العهد المالية.',
        };
      }
      return {
        ok: false,
        error: res.error || 'تعذر إرسال طلب حذف الحساب في الوقت الحالي',
      };
    },

    loadStoredAuth: async () => {
      try {
        const [token, refreshToken, storedUser] = await Promise.all([
          storage.getItem('foxshop_driver_access_token'),
          storage.getItem('foxshop_driver_refresh_token'),
          storage.getItem('foxshop_driver_user'),
          useSoundStore.getState().loadSoundSettings(),
        ]);

        api.setCachedToken(token || null);

        if (token && storedUser) {
          const user = JSON.parse(storedUser);
          set({
            token,
            refreshToken: refreshToken || null,
            user,
            isAuthenticated: true,
            isInitialized: true,
          });
          void syncOfferCredentials(false);
          get().fetchProfile();
        } else {
          set({ isInitialized: true });
        }
      } catch {
        api.setCachedToken(null);
        set({ isInitialized: true });
      }
    },
  };
});

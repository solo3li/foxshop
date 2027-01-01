import { create } from 'zustand';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { DEFAULT_COORDINATES } from '../constants/config';
import { useAddressStore } from './addressStore';
import { unregisterCustomerPushToken } from '../services/pushNotifications';
import { setMonitoringUser, clearMonitoringUser } from '../services/monitoring';

export interface User {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  phone_number: string;
  email?: string;
  avatar?: string | null;
  role: string;
}

export interface PendingDeletionInfo {
  scheduled_deletion_at: string;
  scheduled_date_str?: string;
  days_remaining: number;
  message: string;
  can_restore: boolean;
}

interface AuthState {
  user: User | null;
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isHydrated: boolean;
  isLoading: boolean;
  error: string | null;
  pendingDeletion: PendingDeletionInfo | null;

  login: (username: string, password: string, restoreAccount?: boolean) => Promise<boolean>;
  register: (data: {
    username: string;
    password: string;
    phone_number: string;
    first_name: string;
    last_name: string;
  }) => Promise<boolean>;
  updateProfile: (data: FormData | {
    username?: string;
    first_name?: string;
    last_name?: string;
    email?: string;
    phone_number?: string;
  }) => Promise<boolean>;
  changePassword: (data: {
    old_password: string;
    new_password: string;
    confirm_password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logout: (options?: { skipRemote?: boolean }) => Promise<void>;
  deleteAccount: (password?: string) => Promise<{ ok: boolean; error?: string; message?: string; scheduled_date_str?: string }>;
  clearPendingDeletion: () => void;
  loadStoredAuth: () => Promise<void>;
  clearError: () => void;
}

function getInitialWebAuth(): {
  user: User | null;
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isHydrated: boolean;
} {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const token = window.localStorage.getItem('foxshop_access_token');
      const refreshToken = window.localStorage.getItem('foxshop_refresh_token');
      const rawUser = window.localStorage.getItem('foxshop_user');
      if (token && token !== 'undefined' && token !== 'null') {
        const parsedUser =
          rawUser && rawUser !== 'undefined' && rawUser !== 'null'
            ? (JSON.parse(rawUser) as User)
            : null;
        return {
          user: parsedUser,
          token,
          refreshToken:
            refreshToken && refreshToken !== 'undefined' && refreshToken !== 'null'
              ? refreshToken
              : null,
          isAuthenticated: true,
          isHydrated: true,
        };
      }
      return { user: null, token: null, refreshToken: null, isAuthenticated: false, isHydrated: true };
    } catch {
      // Fallback to async hydration
    }
  }
  return { user: null, token: null, refreshToken: null, isAuthenticated: false, isHydrated: false };
}

export const useAuthStore = create<AuthState>((set, get) => {
  api.onUnauthorized(() => {
    void get().logout({ skipRemote: true });
  });

  const initial = getInitialWebAuth();

  return {
    user: initial.user,
    token: initial.token,
    refreshToken: initial.refreshToken,
    isAuthenticated: initial.isAuthenticated,
    isHydrated: initial.isHydrated,
    isLoading: false,
    error: null,
    pendingDeletion: null,

  clearError: () => set({ error: null }),
  clearPendingDeletion: () => set({ pendingDeletion: null }),

  login: async (username: string, password: string, restoreAccount: boolean = false) => {
    set({ isLoading: true, error: null, pendingDeletion: null });
    const res = await api.post('/api/v1/auth/login/', {
      username,
      password,
      ...(restoreAccount ? { restore_account: true } : {}),
    });

    if (res.error || !res.data) {
      const errData = res.errorData;
      if (errData?.code === 'ACCOUNT_PENDING_DELETION' && errData?.can_restore) {
        set({
          isLoading: false,
          error: null,
          pendingDeletion: {
            scheduled_deletion_at: errData.scheduled_deletion_at,
            scheduled_date_str: errData.scheduled_date_str,
            days_remaining: Number(errData.days_remaining || 30),
            message: errData.detail || errData.error || res.error || '',
            can_restore: true,
          },
        });
        return false;
      }
      set({ isLoading: false, error: res.error || 'فشل تسجيل الدخول' });
      return false;
    }

    const { access, refresh, user } = res.data;
    if (!access) {
      set({ isLoading: false, error: 'استجابة غير متوقعة من الخادم' });
      return false;
    }
    await storage.setItem('foxshop_access_token', access);
    if (refresh) {
      await storage.setItem('foxshop_refresh_token', refresh);
    }
    if (user) {
      await storage.setItem('foxshop_user', JSON.stringify(user));
    }

    // Automatically sync guest address to account if created while browsing
    try {
      const savedGuest = await storage.getItem('foxshop_guest_address');
      if (savedGuest) {
        const parsed = JSON.parse(savedGuest);
        await api.post('/api/v1/auth/addresses/', {
          title: parsed.title || 'موقعي الحالي',
          street: parsed.street || '',
          building_number: parsed.building_number || '',
          floor: parsed.floor || '',
          apartment_number: parsed.apartment_number || '',
          delivery_instructions: parsed.delivery_instructions || '',
          latitude: parsed.latitude || DEFAULT_COORDINATES.latitude,
          longitude: parsed.longitude || DEFAULT_COORDINATES.longitude,
          is_default: true,
        });
        await storage.removeItem('foxshop_guest_address');
      }
    } catch {}

    setMonitoringUser(user);
    set({
      user,
      token: access,
      refreshToken: refresh,
      isAuthenticated: true,
      isLoading: false,
      error: null,
      pendingDeletion: null,
    });
    return true;
  },

  register: async (registerData) => {
    set({ isLoading: true, error: null });
    const res = await api.post('/api/v1/auth/register/', {
      ...registerData,
      role: 'CUSTOMER',
    });

    if (res.error || !res.data) {
      set({ isLoading: false, error: res.error || 'فشل إنشاء الحساب' });
      return false;
    }

    const access = res.data.access || res.data.tokens?.access;
    const refresh = res.data.refresh || res.data.tokens?.refresh || '';
    const user = res.data.user;

    if (access) {
      await storage.setItem('foxshop_access_token', access);
      await storage.setItem('foxshop_refresh_token', refresh);
      await storage.setItem('foxshop_user', JSON.stringify(user));

      // Automatically sync guest address to newly registered account
      try {
        const savedGuest = await storage.getItem('foxshop_guest_address');
        if (savedGuest) {
          const parsed = JSON.parse(savedGuest);
          await api.post('/api/v1/auth/addresses/', {
            title: parsed.title || 'موقعي الحالي',
            street: parsed.street || '',
            building_number: parsed.building_number || '',
            floor: parsed.floor || '',
            apartment_number: parsed.apartment_number || '',
            delivery_instructions: parsed.delivery_instructions || '',
            latitude: parsed.latitude || DEFAULT_COORDINATES.latitude,
            longitude: parsed.longitude || DEFAULT_COORDINATES.longitude,
            is_default: true,
          });
          await storage.removeItem('foxshop_guest_address');
        }
      } catch {}

      setMonitoringUser(user);
      set({
        user,
        token: access,
        refreshToken: refresh || null,
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });
      return true;
    }

    set({ isLoading: false, error: 'استجابة غير متوقعة من الخادم' });
    return false;
  },

  updateProfile: async (data: FormData | {
    username?: string;
    first_name?: string;
    last_name?: string;
    email?: string;
    phone_number?: string;
  }) => {
    set({ isLoading: true, error: null });
    const res = await api.patch<User>('/api/v1/auth/profile/', data);
    if (res.data) {
      const updatedUser = res.data;
      await storage.setItem('foxshop_user', JSON.stringify(updatedUser));
      set({ user: updatedUser, isLoading: false, error: null });
      return true;
    }
    set({ isLoading: false, error: res.error || 'فشل تحديث البيانات' });
    return false;
  },

  changePassword: async (data: {
    old_password: string;
    new_password: string;
    confirm_password: string;
  }) => {
    set({ error: null });
    const res = await api.post('/api/v1/auth/change-password/', data);
    if (res.status >= 200 && res.status < 300 && !res.error) {
      return { ok: true };
    }
    return { ok: false, error: res.error || 'تعذر تغيير كلمة المرور' };
  },

  logout: async (options?: { skipRemote?: boolean }) => {
    const refresh = get().refreshToken || (await storage.getItem('foxshop_refresh_token'));
    if (!options?.skipRemote && (get().token || refresh)) {
      try {
        await api.post('/api/v1/auth/logout/', refresh ? { refresh } : {});
      } catch {
        // Proceed with local cleanup even if network/token already expired
      }
    }
    await unregisterCustomerPushToken();
    await storage.removeItem('foxshop_access_token');
    await storage.removeItem('foxshop_refresh_token');
    await storage.removeItem('foxshop_user');

    clearMonitoringUser();
    set({
      user: null,
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      error: null,
    });
    await useAddressStore.getState().fetchAddresses();
  },

  deleteAccount: async (password?: string) => {
    const res = await api.post<{
      message?: string;
      deleted?: boolean;
      scheduled?: boolean;
      scheduled_date_str?: string;
    }>('/api/v1/auth/delete-account/', {
      ...(password ? { password } : {}),
    });
    if (res.status >= 200 && res.status < 300 && !res.error) {
      await get().logout({ skipRemote: true });
      return {
        ok: true,
        message: res.data?.message,
        scheduled_date_str: res.data?.scheduled_date_str,
      };
    }
    return { ok: false, error: res.error || 'تعذر حذف الحساب في الوقت الحالي' };
  },

  loadStoredAuth: async () => {
    try {
      const token = await storage.getItem('foxshop_access_token');
      const refreshToken = await storage.getItem('foxshop_refresh_token');
      const storedUser = await storage.getItem('foxshop_user');
      if (token && token !== 'undefined' && token !== 'null') {
        let parsedUser: User | null = null;
        if (storedUser && storedUser !== 'undefined' && storedUser !== 'null') {
          try {
            parsedUser = JSON.parse(storedUser);
          } catch {
            parsedUser = null;
          }
        }
        if (parsedUser) {
          setMonitoringUser(parsedUser);
        }
        set({
          token,
          refreshToken:
            refreshToken && refreshToken !== 'undefined' && refreshToken !== 'null'
              ? refreshToken
              : null,
          user: parsedUser,
          isAuthenticated: true,
          isHydrated: true,
        });
        if (!parsedUser) {
          const profileRes = await api.get<User>('/api/v1/auth/profile/');
          if (profileRes.data) {
            await storage.setItem('foxshop_user', JSON.stringify(profileRes.data));
            setMonitoringUser(profileRes.data);
            set({ user: profileRes.data });
          }
        }
        return;
      }
    } catch {
      // Ignored
    }
    set({ isHydrated: true });
  },
  };
});

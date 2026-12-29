'use client';

import { create } from 'zustand';
import {
  api,
  AUTH_KEYS,
  getStoredToken,
  removeStoredToken,
  setStoredToken,
} from '@/services/api';
import { centrifugo } from '@/services/centrifugo';
import { disableCustomerWebPush } from '@/services/webPush';
import type { UserProfile } from '@/types/models';

interface AuthState {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isHydrated: boolean;
  isLoading: boolean;
  hydrate: () => Promise<void>;
  login: (
    identifier: string,
    password: string,
    restoreAccount?: boolean
  ) => Promise<{ ok: boolean; error?: string; errorData?: any; restored?: boolean }>;
  register: (payload: {
    first_name: string;
    last_name?: string;
    username: string;
    phone_number: string;
    email?: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateProfile: (data: FormData | Partial<UserProfile>) => Promise<{ ok: boolean; error?: string }>;
  changePassword: (data: {
    old_password: string;
    new_password: string;
    confirm_password?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  deleteAccount: () => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
}

let unsubAttached = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isHydrated: false,
  isLoading: false,

  hydrate: async () => {
    if (!unsubAttached) {
      unsubAttached = true;
      api.onUnauthorized(() => {
        set({ user: null, isAuthenticated: false });
      });
    }
    const token = getStoredToken(AUTH_KEYS.ACCESS);
    const cached = getStoredToken(AUTH_KEYS.USER);
    if (!token) {
      set({ user: null, isAuthenticated: false, isHydrated: true });
      return;
    }
    if (cached) {
      try {
        set({ user: JSON.parse(cached), isAuthenticated: true, isHydrated: true });
      } catch {
        set({ isHydrated: true });
      }
    }
    const res = await api.get<UserProfile>('/api/v1/auth/profile/');
    if (res.data) {
      setStoredToken(AUTH_KEYS.USER, JSON.stringify(res.data));
      set({ user: res.data, isAuthenticated: true, isHydrated: true });
      centrifugo.connect();
    } else if (res.status === 401) {
      removeStoredToken(AUTH_KEYS.ACCESS);
      removeStoredToken(AUTH_KEYS.REFRESH);
      removeStoredToken(AUTH_KEYS.USER);
      set({ user: null, isAuthenticated: false, isHydrated: true });
    } else {
      set({ isHydrated: true });
    }
  },

  login: async (identifier, password, restoreAccount = false) => {
    set({ isLoading: true });
    const res = await api.post<{
      access: string;
      refresh: string;
      user: UserProfile;
      restored?: boolean;
    }>('/api/v1/auth/login/', {
      username: identifier.trim(),
      identifier: identifier.trim(),
      password,
      ...(restoreAccount ? { restore_account: true } : {}),
    });
    set({ isLoading: false });
    if (res.data?.access) {
      setStoredToken(AUTH_KEYS.ACCESS, res.data.access);
      if (res.data.refresh) setStoredToken(AUTH_KEYS.REFRESH, res.data.refresh);
      if (res.data.user) setStoredToken(AUTH_KEYS.USER, JSON.stringify(res.data.user));
      set({ user: res.data.user || null, isAuthenticated: true });
      centrifugo.connect();
      return { ok: true, restored: Boolean(res.data.restored) };
    }
    return {
      ok: false,
      error: res.error || 'Invalid credentials',
      errorData: res.errorData,
    };
  },

  register: async (payload) => {
    set({ isLoading: true });
    const res = await api.post<{
      access?: string;
      refresh?: string;
      user?: UserProfile;
    }>('/api/v1/auth/register/', payload);
    set({ isLoading: false });
    if (res.data?.access) {
      setStoredToken(AUTH_KEYS.ACCESS, res.data.access);
      if (res.data.refresh) setStoredToken(AUTH_KEYS.REFRESH, res.data.refresh);
      if (res.data.user) setStoredToken(AUTH_KEYS.USER, JSON.stringify(res.data.user));
      set({ user: res.data.user || null, isAuthenticated: true });
      centrifugo.connect();
      return { ok: true };
    }
    if (res.status >= 200 && res.status < 300) {
      return get().login(payload.username, payload.password);
    }
    return { ok: false, error: res.error || 'Registration failed' };
  },

  updateProfile: async (data) => {
    const res = await api.patch<UserProfile>('/api/v1/auth/profile/', data);
    if (res.data) {
      setStoredToken(AUTH_KEYS.USER, JSON.stringify(res.data));
      set({ user: res.data });
      return { ok: true };
    }
    return { ok: false, error: res.error || 'Could not update profile' };
  },

  changePassword: async (data) => {
    const res = await api.post('/api/v1/auth/change-password/', {
      ...data,
      confirm_password: data.confirm_password ?? data.new_password,
    });
    if (res.status >= 200 && res.status < 300) return { ok: true };
    return { ok: false, error: res.error || 'Could not change password' };
  },

  deleteAccount: async () => {
    const res = await api.post('/api/v1/auth/delete-account/', {});
    if (res.status >= 200 && res.status < 300) {
      await get().logout();
      return { ok: true };
    }
    return { ok: false, error: res.error || 'Could not delete account' };
  },

  logout: async () => {
    const refresh = getStoredToken(AUTH_KEYS.REFRESH);
    await disableCustomerWebPush();
    if (refresh) {
      await api.post('/api/v1/auth/logout/', { refresh }).catch(() => {});
    }
    removeStoredToken(AUTH_KEYS.ACCESS);
    removeStoredToken(AUTH_KEYS.REFRESH);
    removeStoredToken(AUTH_KEYS.USER);
    set({ user: null, isAuthenticated: false });
  },
}));

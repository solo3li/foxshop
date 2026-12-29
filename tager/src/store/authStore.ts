import { create } from 'zustand';
import { toast } from 'sonner';
import { api } from '../api/client';
import { unregisterTagerWebPush } from '../utils/webPush';
import type { User, Restaurant } from '../types';

const PENDING_TOKEN_KEY = 'tager_pending_token';
const PENDING_META_KEY = 'tager_pending_meta';

type PartnerKind = 'COMMERCIAL_STORE' | 'HOME_BASED' | 'FLEET_AGENCY';

interface PendingMeta {
  userId: string;
  storeName: string;
  businessKind: PartnerKind;
  approvalStatus: 'PENDING' | 'REJECTED';
  rejectionReason: string;
}

function readPendingFromStorage(): { token: string | null; meta: PendingMeta | null } {
  if (typeof window === 'undefined') return { token: null, meta: null };
  try {
    const token = localStorage.getItem(PENDING_TOKEN_KEY);
    const raw = localStorage.getItem(PENDING_META_KEY);
    const meta = raw ? (JSON.parse(raw) as PendingMeta) : null;
    return { token: token || null, meta: meta || null };
  } catch {
    return { token: null, meta: null };
  }
}

interface AuthState {
  token: string | null;
  user: User | null;
  restaurant: Restaurant | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;

  pendingToken: string | null;
  pendingUserId: string | null;
  pendingStoreName: string | null;
  pendingBusinessKind: PartnerKind | null;
  approvalStatus: 'PENDING' | 'REJECTED' | null;
  rejectionReason: string;

  login: (credentials: { username: string; password: string }) => Promise<boolean>;
  clearError: () => void;
  setPendingApplication: (data: {
    pendingToken: string;
    userId: string;
    storeName: string;
    businessKind: PartnerKind;
    approvalStatus: 'PENDING' | 'REJECTED';
    rejectionReason?: string;
  }) => void;
  clearPendingApplication: () => void;
  checkApprovalStatus: () => Promise<'APPROVED' | 'PENDING' | 'REJECTED' | 'ERROR'>;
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

  const initialPending = readPendingFromStorage();

  return {
    token: typeof window !== 'undefined' ? localStorage.getItem('tager_token') : null,
    user: null,
    restaurant: null,
    isAuthenticated: false,
    isLoading: typeof window !== 'undefined' && !!localStorage.getItem('tager_token'),
    error: null,

    pendingToken: initialPending.token,
    pendingUserId: initialPending.meta?.userId || null,
    pendingStoreName: initialPending.meta?.storeName || null,
    pendingBusinessKind: initialPending.meta?.businessKind || null,
    approvalStatus: initialPending.meta?.approvalStatus || null,
    rejectionReason: initialPending.meta?.rejectionReason || '',

    clearError: () => set({ error: null }),

    setPendingApplication: ({
      pendingToken,
      userId,
      storeName,
      businessKind,
      approvalStatus,
      rejectionReason = '',
    }) => {
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(PENDING_TOKEN_KEY, pendingToken);
          localStorage.setItem(
            PENDING_META_KEY,
            JSON.stringify({ userId, storeName, businessKind, approvalStatus, rejectionReason })
          );
        } catch {
          // ignore storage failure
        }
      }
      set({
        pendingToken,
        pendingUserId: userId,
        pendingStoreName: storeName,
        pendingBusinessKind: businessKind,
        approvalStatus,
        rejectionReason,
        error: null,
        isLoading: false,
      });
    },

    clearPendingApplication: () => {
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem(PENDING_TOKEN_KEY);
          localStorage.removeItem(PENDING_META_KEY);
        } catch {
          // ignore storage failure
        }
      }
      set({
        pendingToken: null,
        pendingUserId: null,
        pendingStoreName: null,
        pendingBusinessKind: null,
        approvalStatus: null,
        rejectionReason: '',
      });
    },

    checkApprovalStatus: async () => {
      const pToken = get().pendingToken;
      if (!pToken) return 'ERROR';
      const isAgency = get().pendingBusinessKind === 'FLEET_AGENCY';

      if (isAgency) {
        const agRes = await api.checkAgencyStatus(pToken);
        if (agRes.status === 401) {
          get().clearPendingApplication();
          return 'ERROR';
        }
        if (!agRes.data) return 'ERROR';
        const ad = agRes.data;
        if (ad.access && ad.refresh && ad.user) {
          api.setToken(ad.access, ad.refresh);
          get().clearPendingApplication();
          set({
            token: ad.access,
            user: ad.user,
            restaurant: null,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });
          toast.success(`تم اعتماد وتفعيل مكتب التوصيل «${ad.agency_name}»! أهلاً بك في بوابة الشركاء`);
          return 'APPROVED';
        }
        if (ad.approval_status === 'REJECTED') {
          get().setPendingApplication({
            pendingToken: pToken,
            userId: ad.user_id,
            storeName: ad.agency_name,
            businessKind: 'FLEET_AGENCY',
            approvalStatus: 'REJECTED',
            rejectionReason: ad.rejection_reason || '',
          });
          return 'REJECTED';
        }
        get().setPendingApplication({
          pendingToken: pToken,
          userId: ad.user_id,
          storeName: ad.agency_name,
          businessKind: 'FLEET_AGENCY',
          approvalStatus: 'PENDING',
          rejectionReason: '',
        });
        return 'PENDING';
      }

      const res = await api.checkPartnerStatus(pToken);
      if (res.status === 401) {
        get().clearPendingApplication();
        return 'ERROR';
      }
      if (!res.data) return 'ERROR';
      const d = res.data;
      if (d.access && d.refresh && d.user) {
        api.setToken(d.access, d.refresh);
        get().clearPendingApplication();
        const restRes = await api.getMyRestaurants();
        const rest = restRes.data?.[0] || null;
        const status: 'OPEN' | 'BUSY' | 'CLOSED' =
          rest?.is_active === false ? 'CLOSED' : rest?.is_busy ? 'BUSY' : 'OPEN';
        set({
          token: d.access,
          user: d.user,
          restaurant: rest ? { ...rest, status } : null,
          isAuthenticated: Boolean(rest),
          isLoading: false,
          error: null,
        });
        toast.success(`تم اعتماد وتفعيل «${d.store_name}»! أهلاً بك في لوحة ناولني`);
        return 'APPROVED';
      }
      if (d.approval_status === 'REJECTED') {
        get().setPendingApplication({
          pendingToken: pToken,
          userId: d.user_id,
          storeName: d.store_name,
          businessKind: d.business_kind,
          approvalStatus: 'REJECTED',
          rejectionReason: d.rejection_reason || '',
        });
        return 'REJECTED';
      }
      get().setPendingApplication({
        pendingToken: pToken,
        userId: d.user_id,
        storeName: d.store_name,
        businessKind: d.business_kind,
        approvalStatus: 'PENDING',
        rejectionReason: '',
      });
      return 'PENDING';
    },

    login: async (credentials) => {
      set({ isLoading: true, error: null });
      const res = await api.login(credentials);

      if (res.data?.access) {
        const user = res.data.user;
        if (!user || (user.role !== 'MERCHANT' && user.role !== 'AGENCY_MANAGER')) {
          api.setToken(null);
          set({
            error: 'عذراً، هذا الحساب غير مصرح له بدخول بوابة الشركاء (تجار / مكاتب توصيل)',
            isLoading: false,
            isAuthenticated: false,
            token: null,
            user: null,
            restaurant: null,
          });
          return false;
        }

        get().clearPendingApplication();
        api.setToken(res.data.access, res.data.refresh);

        if (user.role === 'AGENCY_MANAGER') {
          const agDash = await api.getAgencyDashboard();
          if (agDash.error || !agDash.data?.agency) {
            api.setToken(null);
            set({
              error: agDash.error || 'عذراً، لا يوجد مكتب توصيل مفعّل مرتبط بهذا الحساب.',
              isLoading: false,
              isAuthenticated: false,
              token: null,
              user: null,
              restaurant: null,
            });
            return false;
          }
          set({
            token: res.data.access,
            user,
            restaurant: null,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });
          return true;
        }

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
        const ed = res.errorData;
        if (
          res.status === 403 &&
          ed?.pending_token &&
          (ed.code === 'MERCHANT_PENDING_APPROVAL' ||
            ed.code === 'MERCHANT_REJECTED' ||
            ed.code === 'AGENCY_PENDING_APPROVAL' ||
            ed.code === 'AGENCY_REJECTED')
        ) {
          const isAg = ed.code === 'AGENCY_PENDING_APPROVAL' || ed.code === 'AGENCY_REJECTED';
          get().setPendingApplication({
            pendingToken: ed.pending_token,
            userId: String(ed.user_id || ed.user?.id || ''),
            storeName: (isAg ? ed.agency_name : ed.store_name) || (isAg ? 'مكتب التوصيل' : 'متجرك'),
            businessKind: isAg ? 'FLEET_AGENCY' : ed.business_kind || 'COMMERCIAL_STORE',
            approvalStatus:
              ed.code === 'MERCHANT_REJECTED' || ed.code === 'AGENCY_REJECTED' ? 'REJECTED' : 'PENDING',
            rejectionReason: ed.rejection_reason || '',
          });
          return false;
        }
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
      if (user.role !== 'MERCHANT' && user.role !== 'AGENCY_MANAGER') {
        get().logout();
        set({ error: 'عذراً، هذا الحساب غير مصرح له بدخول بوابة الشركاء', isLoading: false });
        return;
      }

      if (user.role === 'AGENCY_MANAGER') {
        set({
          token: api.getToken(),
          user,
          restaurant: null,
          isAuthenticated: true,
          isLoading: false,
          error: null,
        });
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
      if ((useAuthStore as any)._loggingOut) return;
      (useAuthStore as any)._loggingOut = true;
      try {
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
      } finally {
        (useAuthStore as any)._loggingOut = false;
      }
    },
  };
});

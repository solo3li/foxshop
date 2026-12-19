import { create } from 'zustand';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { syncOfferCredentials, clearOfferCredentials } from '../services/offerBackgroundService';
import { stopBackgroundLocationTracking } from '../services/locationService';
import { useSoundStore } from './soundStore';
import { appendMediaToFormData, type PickedMedia } from '../utils/mediaPicker';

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
  whatsapp_number: string;
  first_name: string;
  last_name: string;
  national_id: string;
  id_document_type: 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE';
  vehicle_type: 'MOTORCYCLE' | 'CAR' | 'BICYCLE';
  license_plate?: string;
  personal_photo: PickedMedia;
  id_document_front: PickedMedia;
  id_document_back?: PickedMedia | null;
  vehicle_photo?: PickedMedia | null;
  plate_photo?: PickedMedia | null;
  selfie_with_vehicle_photo?: PickedMedia | null;
}

interface AuthState {
  user: DriverUser | null;
  driverProfile: DriverProfileData | null;
  token: string | null;
  refreshToken: string | null;
  pendingToken: string | null;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  rejectionReason: string | null;
  isAuthenticated: boolean;
  isPendingApproval: boolean;
  isInitialized: boolean;
  isLoading: boolean;
  error: string | null;

  login: (username: string, password: string) => Promise<boolean>;
  register: (payload: RegisterDriverPayload) => Promise<{ success: boolean; isPending?: boolean }>;
  checkApprovalStatus: () => Promise<'ACTIVE' | 'PENDING' | 'REJECTED' | 'NEEDS_LOGIN'>;
  setApproved: () => Promise<void>;
  setRejected: (reason?: string) => Promise<void>;
  updateProfile: (formData: FormData) => Promise<{ success: boolean; error?: string }>;
  logout: (options?: { skipRemote?: boolean }) => Promise<void>;
  requestAccountDeletion: (reason?: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  loadStoredAuth: () => Promise<void>;
  fetchProfile: () => Promise<void>;
  clearError: () => void;
}

const PENDING_FLAG_KEY = 'foxshop_driver_pending_approval';
const PENDING_TOKEN_KEY = 'foxshop_driver_pending_token';
const APPROVAL_STATUS_KEY = 'foxshop_driver_approval_status';
const REJECTION_REASON_KEY = 'foxshop_driver_rejection_reason';

async function clearPendingStorage() {
  await Promise.allSettled([
    storage.removeItem(PENDING_FLAG_KEY),
    storage.removeItem(PENDING_TOKEN_KEY),
    storage.removeItem(APPROVAL_STATUS_KEY),
    storage.removeItem(REJECTION_REASON_KEY),
  ]);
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
    pendingToken: null,
    approvalStatus: null,
    rejectionReason: null,
    isAuthenticated: false,
    isPendingApproval: false,
    isInitialized: false,
    isLoading: false,
    error: null,

    clearError: () => set({ error: null }),

    setApproved: async () => {
      const outcome = await get().checkApprovalStatus();
      if (outcome === 'NEEDS_LOGIN') {
        await clearPendingStorage();
        set({ isPendingApproval: false, approvalStatus: 'APPROVED', pendingToken: null });
      }
    },

    setRejected: async (reason?: string) => {
      const clean = (reason || '').trim();
      await Promise.allSettled([
        storage.setItem(PENDING_FLAG_KEY, '1'),
        storage.setItem(APPROVAL_STATUS_KEY, 'REJECTED'),
        storage.setItem(REJECTION_REASON_KEY, clean),
      ]);
      set({
        isPendingApproval: true,
        isAuthenticated: false,
        approvalStatus: 'REJECTED',
        rejectionReason: clean,
      });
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
      const pendingToken = get().pendingToken || (await storage.getItem(PENDING_TOKEN_KEY));
      if (!user?.id && !pendingToken) return 'PENDING';

      const qs = pendingToken
        ? `?pending_token=${encodeURIComponent(pendingToken)}`
        : `?user_id=${encodeURIComponent(user!.id)}`;
      const res = await api.request<{
        is_active: boolean;
        approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
        rejection_reason?: string;
        access?: string;
        refresh?: string;
        user?: DriverUser;
      }>(`/api/v1/auth/driver/check-status/${qs}`, {
        method: 'GET',
        ...(pendingToken ? { headers: { 'X-Pending-Token': pendingToken } } : {}),
      });

      if (!res.data) return 'PENDING';

      if (res.data.approval_status === 'REJECTED') {
        await get().setRejected(res.data.rejection_reason || '');
        return 'REJECTED';
      }

      if (res.data.is_active) {
        if (res.data.access && res.data.refresh) {
          const finalUser = res.data.user || user;
          api.setCachedToken(res.data.access);
          await Promise.all([
            clearPendingStorage(),
            storage.setItem('foxshop_driver_access_token', res.data.access),
            storage.setItem('foxshop_driver_refresh_token', res.data.refresh),
            ...(finalUser ? [storage.setItem('foxshop_driver_user', JSON.stringify(finalUser))] : []),
          ]);
          set({
            user: finalUser || null,
            token: res.data.access,
            refreshToken: res.data.refresh,
            pendingToken: null,
            approvalStatus: 'APPROVED',
            rejectionReason: null,
            isPendingApproval: false,
            isAuthenticated: true,
          });
          void syncOfferCredentials(false);
          void get().fetchProfile();
          return 'ACTIVE';
        }
        return 'NEEDS_LOGIN';
      }
      return 'PENDING';
    },

    login: async (username: string, password: string) => {
      set({ isLoading: true, error: null });
      const res = await api.post('/api/v1/auth/login/', { username, password });

      if (res.error || !res.data) {
        const errData = res.errorData;
        if (
          (errData?.code === 'DRIVER_PENDING_APPROVAL' || errData?.code === 'DRIVER_REJECTED') &&
          errData?.user
        ) {
          const nextStatus: 'PENDING' | 'REJECTED' =
            errData.code === 'DRIVER_REJECTED' ? 'REJECTED' : 'PENDING';
          const nextPendingToken = errData.pending_token || null;
          const nextReason = errData.rejection_reason || '';
          await Promise.allSettled([
            storage.setItem('foxshop_driver_user', JSON.stringify(errData.user)),
            storage.setItem(PENDING_FLAG_KEY, '1'),
            storage.setItem(APPROVAL_STATUS_KEY, nextStatus),
            storage.setItem(REJECTION_REASON_KEY, nextReason),
            ...(nextPendingToken ? [storage.setItem(PENDING_TOKEN_KEY, nextPendingToken)] : []),
          ]);
          set({
            user: errData.user,
            pendingToken: nextPendingToken,
            approvalStatus: nextStatus,
            rejectionReason: nextReason || null,
            isPendingApproval: true,
            isAuthenticated: false,
            isLoading: false,
            error: null,
          });
          if (nextPendingToken && nextStatus === 'PENDING') {
            void import('../services/pushOfferService').then(({ registerDriverPushToken }) =>
              registerDriverPushToken(nextPendingToken)
            );
          }
          return false;
        }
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
        clearPendingStorage(),
        storage.setItem('foxshop_driver_access_token', access),
        storage.setItem('foxshop_driver_refresh_token', refresh),
        storage.setItem('foxshop_driver_user', JSON.stringify(user)),
      ]);

      set({
        user,
        token: access,
        refreshToken: refresh,
        pendingToken: null,
        approvalStatus: 'APPROVED',
        rejectionReason: null,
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
      let pushInfo: { push_token?: string; platform?: string; device_name?: string } = {};
      try {
        const { acquireDriverPushDeviceInfo } = await import('../services/pushOfferService');
        pushInfo = await acquireDriverPushDeviceInfo();
      } catch {
        pushInfo = {};
      }

      const formData = new FormData();
      formData.append('username', payload.username);
      formData.append('password', payload.password);
      formData.append('phone_number', payload.phone_number);
      formData.append('whatsapp_number', payload.whatsapp_number);
      formData.append('first_name', payload.first_name);
      formData.append('last_name', payload.last_name);
      formData.append('national_id', payload.national_id);
      formData.append('id_document_type', payload.id_document_type);
      formData.append('vehicle_type', payload.vehicle_type);
      formData.append('license_plate', payload.license_plate || '');
      if (pushInfo.push_token) formData.append('push_token', pushInfo.push_token);
      if (pushInfo.platform) formData.append('platform', pushInfo.platform);
      if (pushInfo.device_name) formData.append('device_name', pushInfo.device_name);

      await appendMediaToFormData(formData, 'personal_photo', payload.personal_photo);
      await appendMediaToFormData(formData, 'id_document_front', payload.id_document_front);
      if (payload.id_document_back) {
        await appendMediaToFormData(formData, 'id_document_back', payload.id_document_back);
      }
      if (payload.vehicle_photo) {
        await appendMediaToFormData(formData, 'vehicle_photo', payload.vehicle_photo);
      }
      if (payload.plate_photo) {
        await appendMediaToFormData(formData, 'plate_photo', payload.plate_photo);
      }
      if (payload.selfie_with_vehicle_photo) {
        await appendMediaToFormData(formData, 'selfie_with_vehicle_photo', payload.selfie_with_vehicle_photo);
      }

      const res = await api.post('/api/v1/auth/driver/register/', formData);

      if (res.error || !res.data) {
        set({ isLoading: false, error: res.error || 'فشل إنشاء حساب السائق' });
        return { success: false };
      }

      const user = res.data.user;
      const pendingToken: string | null = res.data.pending_token || null;

      await Promise.allSettled([
        ...(user ? [storage.setItem('foxshop_driver_user', JSON.stringify(user))] : []),
        storage.setItem(PENDING_FLAG_KEY, '1'),
        storage.setItem(APPROVAL_STATUS_KEY, 'PENDING'),
        storage.removeItem(REJECTION_REASON_KEY),
        ...(pendingToken ? [storage.setItem(PENDING_TOKEN_KEY, pendingToken)] : []),
      ]);

      set({
        user: user || null,
        pendingToken,
        approvalStatus: 'PENDING',
        rejectionReason: null,
        isLoading: false,
        isPendingApproval: true,
        isAuthenticated: false,
        error: null,
      });

      if (pendingToken && !pushInfo.push_token) {
        void import('../services/pushOfferService').then(({ registerDriverPushToken }) =>
          registerDriverPushToken(pendingToken)
        );
      }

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
        clearPendingStorage(),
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
        pendingToken: null,
        approvalStatus: null,
        rejectionReason: null,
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
        const [
          token,
          refreshToken,
          storedUser,
          pendingFlag,
          pendingToken,
          savedApprovalStatus,
          savedRejectionReason,
        ] = await Promise.all([
          storage.getItem('foxshop_driver_access_token'),
          storage.getItem('foxshop_driver_refresh_token'),
          storage.getItem('foxshop_driver_user'),
          storage.getItem(PENDING_FLAG_KEY),
          storage.getItem(PENDING_TOKEN_KEY),
          storage.getItem(APPROVAL_STATUS_KEY),
          storage.getItem(REJECTION_REASON_KEY),
          useSoundStore.getState().loadSoundSettings(),
        ]);

        api.setCachedToken(token || null);

        if (token && storedUser) {
          const user = JSON.parse(storedUser);
          await clearPendingStorage();
          set({
            token,
            refreshToken: refreshToken || null,
            user,
            pendingToken: null,
            approvalStatus: 'APPROVED',
            rejectionReason: null,
            isAuthenticated: true,
            isPendingApproval: false,
            isInitialized: true,
          });
          void syncOfferCredentials(false);
          get().fetchProfile();
        } else if (storedUser && pendingFlag === '1') {
          const user = JSON.parse(storedUser);
          set({
            user,
            pendingToken: pendingToken || null,
            approvalStatus: (savedApprovalStatus as 'PENDING' | 'REJECTED') || 'PENDING',
            rejectionReason: savedRejectionReason || null,
            isPendingApproval: true,
            isAuthenticated: false,
            isInitialized: true,
          });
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

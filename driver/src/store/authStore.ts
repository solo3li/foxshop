import { create } from 'zustand';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { syncOfferCredentials, clearOfferCredentials } from '../services/offerBackgroundService';
import { stopBackgroundLocationTracking } from '../services/locationService';
import { useSoundStore } from './soundStore';
import { appendMediaToFormData, type PickedMedia } from '../utils/mediaPicker';
import { setMonitoringUser, clearMonitoringUser } from '../services/monitoring';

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

export type DriverSuspensionType = 'NONE' | 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT';

export interface DriverProfileData {
  vehicle_type?: string;
  license_plate?: string;
  whatsapp_number?: string;
  id_document_type?: 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE' | string;
  national_id_masked?: string;
  personal_photo?: string | null;
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejection_reason?: string;
  suspension_type?: DriverSuspensionType;
  suspended_until?: string | null;
  suspension_reason?: string;
  pending_suspension?: boolean;
  submitted_docs?: {
    personal_photo?: boolean;
    id_document_front?: boolean;
    id_document_back?: boolean;
    vehicle_photo?: boolean;
    plate_photo?: boolean;
    selfie_with_vehicle_photo?: boolean;
  };
  created_at?: string | null;
  rating?: number;
  total_delivered_orders?: number;
  cash_in_hand?: string | number;
  is_online?: boolean;
}

export interface ResubmitDriverDocumentsPayload {
  vehicle_type: 'MOTORCYCLE' | 'CAR' | 'BICYCLE';
  license_plate?: string;
  id_document_type: 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE';
  national_id?: string;
  whatsapp_number?: string;
  personal_photo?: PickedMedia | null;
  id_document_front?: PickedMedia | null;
  id_document_back?: PickedMedia | null;
  vehicle_photo?: PickedMedia | null;
  plate_photo?: PickedMedia | null;
  selfie_with_vehicle_photo?: PickedMedia | null;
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
  isSuspended: boolean;
  suspensionType: DriverSuspensionType;
  suspendedUntil: string | null;
  suspensionReason: string | null;
  isAuthenticated: boolean;
  isPendingApproval: boolean;
  isInitialized: boolean;
  isLoading: boolean;
  error: string | null;

  login: (username: string, password: string) => Promise<'ACTIVE' | 'PENDING' | 'ERROR'>;
  register: (payload: RegisterDriverPayload) => Promise<{ success: boolean; isPending?: boolean }>;
  resubmitDocuments: (
    payload: ResubmitDriverDocumentsPayload
  ) => Promise<{ success: boolean; message?: string; error?: string }>;
  checkApprovalStatus: () => Promise<'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED' | 'NEEDS_LOGIN'>;
  setApproved: () => Promise<void>;
  setRejected: (reason?: string) => Promise<void>;
  setSuspended: (info: {
    suspensionType?: DriverSuspensionType;
    suspendedUntil?: string | null;
    reason?: string;
    pendingToken?: string | null;
  }) => Promise<void>;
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
const SUSPENSION_TYPE_KEY = 'foxshop_driver_suspension_type';
const SUSPENDED_UNTIL_KEY = 'foxshop_driver_suspended_until';
const SUSPENSION_REASON_KEY = 'foxshop_driver_suspension_reason';
const DRIVER_PROFILE_KEY = 'foxshop_driver_profile';

async function clearPendingStorage() {
  api.setCachedPendingToken(null);
  await Promise.allSettled([
    storage.removeItem(PENDING_FLAG_KEY),
    storage.removeItem(PENDING_TOKEN_KEY),
    storage.removeItem(APPROVAL_STATUS_KEY),
    storage.removeItem(REJECTION_REASON_KEY),
    storage.removeItem(SUSPENSION_TYPE_KEY),
    storage.removeItem(SUSPENDED_UNTIL_KEY),
    storage.removeItem(SUSPENSION_REASON_KEY),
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
    isSuspended: false,
    suspensionType: 'NONE',
    suspendedUntil: null,
    suspensionReason: null,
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
        set({
          isPendingApproval: false,
          isSuspended: false,
          suspensionType: 'NONE',
          suspendedUntil: null,
          suspensionReason: null,
          approvalStatus: 'APPROVED',
          pendingToken: null,
        });
      }
    },

    setRejected: async (reason?: string) => {
      const clean = (reason || '').trim();
      await Promise.allSettled([
        storage.setItem(PENDING_FLAG_KEY, '1'),
        storage.setItem(APPROVAL_STATUS_KEY, 'REJECTED'),
        storage.setItem(REJECTION_REASON_KEY, clean),
        storage.removeItem(SUSPENSION_TYPE_KEY),
        storage.removeItem(SUSPENDED_UNTIL_KEY),
        storage.removeItem(SUSPENSION_REASON_KEY),
      ]);
      set({
        isPendingApproval: true,
        isAuthenticated: false,
        isSuspended: false,
        suspensionType: 'NONE',
        suspendedUntil: null,
        suspensionReason: null,
        approvalStatus: 'REJECTED',
        rejectionReason: clean,
      });
    },

    setSuspended: async (info) => {
      const sType: DriverSuspensionType =
        info.suspensionType && info.suspensionType !== 'NONE'
          ? info.suspensionType
          : 'INDEFINITE';
      const sUntil = info.suspendedUntil || null;
      const sReason = (info.reason || '').trim();
      const nextPendingToken =
        info.pendingToken !== undefined
          ? info.pendingToken || get().pendingToken
          : get().pendingToken;

      api.setCachedToken(null);
      if (nextPendingToken) {
        api.setCachedPendingToken(nextPendingToken);
      }

      await Promise.allSettled([
        clearOfferCredentials(),
        stopBackgroundLocationTracking(),
        storage.removeItem('foxshop_driver_access_token'),
        storage.removeItem('foxshop_driver_refresh_token'),
        storage.setItem(PENDING_FLAG_KEY, '1'),
        storage.setItem(APPROVAL_STATUS_KEY, 'APPROVED'),
        storage.setItem(SUSPENSION_TYPE_KEY, sType),
        sUntil ? storage.setItem(SUSPENDED_UNTIL_KEY, sUntil) : storage.removeItem(SUSPENDED_UNTIL_KEY),
        storage.setItem(SUSPENSION_REASON_KEY, sReason),
        ...(nextPendingToken ? [storage.setItem(PENDING_TOKEN_KEY, nextPendingToken)] : []),
      ]);

      set({
        token: null,
        refreshToken: null,
        pendingToken: nextPendingToken || null,
        approvalStatus: 'APPROVED',
        rejectionReason: null,
        isSuspended: true,
        suspensionType: sType,
        suspendedUntil: sUntil,
        suspensionReason: sReason || null,
        isPendingApproval: true,
        isAuthenticated: false,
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
        is_suspended?: boolean;
        suspension_type?: DriverSuspensionType;
        suspended_until?: string | null;
        suspension_reason?: string;
        access?: string;
        refresh?: string;
        user?: DriverUser;
        driver_profile?: DriverProfileData | null;
      }>(`/api/v1/auth/driver/check-status/${qs}`, {
        method: 'GET',
        ...(pendingToken ? { headers: { 'X-Pending-Token': pendingToken } } : {}),
      });

      if (!res.data) return get().isSuspended ? 'SUSPENDED' : 'PENDING';

      if (res.data.driver_profile || res.data.user) {
        const nextUser = res.data.user || user;
        const nextProfile = res.data.driver_profile || get().driverProfile;
        await Promise.allSettled([
          ...(nextUser ? [storage.setItem('foxshop_driver_user', JSON.stringify(nextUser))] : []),
          ...(nextProfile ? [storage.setItem(DRIVER_PROFILE_KEY, JSON.stringify(nextProfile))] : []),
        ]);
        set({
          ...(nextUser ? { user: nextUser } : {}),
          ...(nextProfile ? { driverProfile: nextProfile } : {}),
        });
      }

      if (res.data.approval_status === 'REJECTED') {
        await get().setRejected(res.data.rejection_reason || '');
        return 'REJECTED';
      }

      if (res.data.is_suspended || (!res.data.is_active && res.data.approval_status === 'APPROVED')) {
        await get().setSuspended({
          suspensionType: res.data.suspension_type || 'INDEFINITE',
          suspendedUntil: res.data.suspended_until || null,
          reason: res.data.suspension_reason || '',
          pendingToken: pendingToken || null,
        });
        return 'SUSPENDED';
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
            driverProfile: res.data.driver_profile || get().driverProfile,
            token: res.data.access,
            refreshToken: res.data.refresh,
            pendingToken: null,
            approvalStatus: 'APPROVED',
            rejectionReason: null,
            isSuspended: false,
            suspensionType: 'NONE',
            suspendedUntil: null,
            suspensionReason: null,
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
          (errData?.code === 'DRIVER_PENDING_APPROVAL' ||
            errData?.code === 'DRIVER_REJECTED' ||
            errData?.code === 'DRIVER_SUSPENDED') &&
          errData?.user
        ) {
          const isSusp = errData.code === 'DRIVER_SUSPENDED';
          const nextStatus: 'PENDING' | 'REJECTED' | 'APPROVED' = isSusp
            ? 'APPROVED'
            : errData.code === 'DRIVER_REJECTED'
              ? 'REJECTED'
              : 'PENDING';
          const nextPendingToken = errData.pending_token || null;
          const nextReason = errData.rejection_reason || '';
          const nextSuspType: DriverSuspensionType = isSusp
            ? errData.suspension_type || 'INDEFINITE'
            : 'NONE';
          const nextSuspUntil: string | null = isSusp ? errData.suspended_until || null : null;
          const nextSuspReason: string = isSusp ? errData.suspension_reason || '' : '';
          const nextProfile: DriverProfileData | null = errData.driver_profile || null;
          api.setCachedToken(null);
          api.setCachedPendingToken(nextPendingToken);
          await Promise.allSettled([
            storage.setItem('foxshop_driver_user', JSON.stringify(errData.user)),
            ...(nextProfile ? [storage.setItem(DRIVER_PROFILE_KEY, JSON.stringify(nextProfile))] : []),
            storage.setItem(PENDING_FLAG_KEY, '1'),
            storage.setItem(APPROVAL_STATUS_KEY, nextStatus),
            storage.setItem(REJECTION_REASON_KEY, nextReason),
            isSusp
              ? storage.setItem(SUSPENSION_TYPE_KEY, nextSuspType)
              : storage.removeItem(SUSPENSION_TYPE_KEY),
            nextSuspUntil
              ? storage.setItem(SUSPENDED_UNTIL_KEY, nextSuspUntil)
              : storage.removeItem(SUSPENDED_UNTIL_KEY),
            isSusp
              ? storage.setItem(SUSPENSION_REASON_KEY, nextSuspReason)
              : storage.removeItem(SUSPENSION_REASON_KEY),
            ...(nextPendingToken ? [storage.setItem(PENDING_TOKEN_KEY, nextPendingToken)] : []),
          ]);
          set({
            user: errData.user,
            driverProfile: nextProfile,
            pendingToken: nextPendingToken,
            approvalStatus: nextStatus,
            rejectionReason: nextReason || null,
            isSuspended: isSusp,
            suspensionType: nextSuspType,
            suspendedUntil: nextSuspUntil,
            suspensionReason: nextSuspReason || null,
            isPendingApproval: true,
            isAuthenticated: false,
            isLoading: false,
            error: null,
          });
          if (nextPendingToken && (nextStatus === 'PENDING' || isSusp)) {
            void import('../services/pushOfferService').then(({ registerDriverPushToken }) =>
              registerDriverPushToken(nextPendingToken)
            );
          }
          return 'PENDING';
        }
        set({ isLoading: false, error: res.error || 'فشل تسجيل الدخول' });
        return 'ERROR';
      }

      const { access, refresh, user } = res.data;

      if (user.role !== 'DRIVER') {
        set({ isLoading: false, error: 'هذا الحساب غير مصرح له باستخدام تطبيق السائقين' });
        return 'ERROR';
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
        isSuspended: false,
        suspensionType: 'NONE',
        suspendedUntil: null,
        suspensionReason: null,
        isAuthenticated: true,
        isPendingApproval: false,
        isLoading: false,
        error: null,
      });

      // Fetch full driver profile & sync native FCM credentials
      setMonitoringUser(user);
      void syncOfferCredentials(false);
      get().fetchProfile();
      return 'ACTIVE';
    },

    register: async (payload: RegisterDriverPayload) => {
      set({ isLoading: true, error: null });
      let pushInfo: { push_token?: string; platform?: string; device_name?: string } = {};
      try {
        const { acquireDriverPushDeviceInfo } = await import('../services/pushOfferService');
        const timeoutPromise = new Promise<{}>((resolve) => setTimeout(() => resolve({}), 5000));
        pushInfo = await Promise.race([acquireDriverPushDeviceInfo(), timeoutPromise]);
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
      const driverProfile: DriverProfileData | null = res.data.driver_profile || {
        vehicle_type: payload.vehicle_type,
        license_plate: payload.license_plate || '',
        whatsapp_number: payload.whatsapp_number,
        id_document_type: payload.id_document_type,
        approval_status: 'PENDING',
      };
      const pendingToken: string | null = res.data.pending_token || null;

      api.setCachedToken(null);
      api.setCachedPendingToken(pendingToken);

      await Promise.allSettled([
        ...(user ? [storage.setItem('foxshop_driver_user', JSON.stringify(user))] : []),
        ...(driverProfile ? [storage.setItem(DRIVER_PROFILE_KEY, JSON.stringify(driverProfile))] : []),
        storage.setItem(PENDING_FLAG_KEY, '1'),
        storage.setItem(APPROVAL_STATUS_KEY, 'PENDING'),
        storage.removeItem(REJECTION_REASON_KEY),
        ...(pendingToken ? [storage.setItem(PENDING_TOKEN_KEY, pendingToken)] : []),
      ]);

      set({
        user: user || null,
        driverProfile,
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

    resubmitDocuments: async (payload: ResubmitDriverDocumentsPayload) => {
      const pendingToken = get().pendingToken || (await storage.getItem(PENDING_TOKEN_KEY));
      if (!pendingToken) {
        return { success: false, error: 'جلسة التحقق غير متوفرة، يرجى تسجيل الدخول مجدداً.' };
      }

      set({ isLoading: true, error: null });
      const formData = new FormData();
      formData.append('vehicle_type', payload.vehicle_type);
      formData.append('license_plate', payload.license_plate || '');
      formData.append('id_document_type', payload.id_document_type);
      if (payload.national_id && payload.national_id.trim()) {
        formData.append('national_id', payload.national_id.trim());
      }
      if (payload.whatsapp_number && payload.whatsapp_number.trim()) {
        formData.append('whatsapp_number', payload.whatsapp_number.trim());
      }

      if (payload.personal_photo) {
        await appendMediaToFormData(formData, 'personal_photo', payload.personal_photo);
      }
      if (payload.id_document_front) {
        await appendMediaToFormData(formData, 'id_document_front', payload.id_document_front);
      }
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
        await appendMediaToFormData(
          formData,
          'selfie_with_vehicle_photo',
          payload.selfie_with_vehicle_photo
        );
      }

      const res = await api.request<{
        message?: string;
        user?: DriverUser;
        driver_profile?: DriverProfileData;
      }>('/api/v1/auth/driver/resubmit/', {
        method: 'POST',
        body: formData as any,
        headers: { 'X-Pending-Token': pendingToken },
      });

      if (res.error || !res.data) {
        const err = res.error || 'تعذر إعادة إرسال المستندات حالياً.';
        set({ isLoading: false, error: err });
        return { success: false, error: err };
      }

      const nextUser = res.data.user || get().user;
      const nextProfile = res.data.driver_profile || get().driverProfile;

      await Promise.allSettled([
        storage.setItem(PENDING_FLAG_KEY, '1'),
        storage.setItem(APPROVAL_STATUS_KEY, 'PENDING'),
        storage.removeItem(REJECTION_REASON_KEY),
        ...(nextUser ? [storage.setItem('foxshop_driver_user', JSON.stringify(nextUser))] : []),
        ...(nextProfile ? [storage.setItem(DRIVER_PROFILE_KEY, JSON.stringify(nextProfile))] : []),
      ]);

      set({
        user: nextUser || null,
        driverProfile: nextProfile || null,
        approvalStatus: 'PENDING',
        rejectionReason: null,
        isPendingApproval: true,
        isAuthenticated: false,
        isLoading: false,
        error: null,
      });

      return {
        success: true,
        message: res.data.message || 'تم إعادة إرسال المستندات للمراجعة بنجاح.',
      };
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
        storage.removeItem(DRIVER_PROFILE_KEY),
        storage.removeItem('foxshop_driver_trips_cache_v1'),
        storage.removeItem('foxshop_driver_analytics_cache_v1'),
        storage.removeItem('foxshop_driver_wallet_cache_v1'),
        storage.removeItem('foxshop_driver_tickets_cache_v1'),
      ]);

      clearMonitoringUser();
      set({
        user: null,
        driverProfile: null,
        token: null,
        refreshToken: null,
        pendingToken: null,
        approvalStatus: null,
        rejectionReason: null,
        isSuspended: false,
        suspensionType: 'NONE',
        suspendedUntil: null,
        suspensionReason: null,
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
          storedProfile,
          pendingFlag,
          pendingToken,
          savedApprovalStatus,
          savedRejectionReason,
          savedSuspensionType,
          savedSuspendedUntil,
          savedSuspensionReason,
        ] = await Promise.all([
          storage.getItem('foxshop_driver_access_token'),
          storage.getItem('foxshop_driver_refresh_token'),
          storage.getItem('foxshop_driver_user'),
          storage.getItem(DRIVER_PROFILE_KEY),
          storage.getItem(PENDING_FLAG_KEY),
          storage.getItem(PENDING_TOKEN_KEY),
          storage.getItem(APPROVAL_STATUS_KEY),
          storage.getItem(REJECTION_REASON_KEY),
          storage.getItem(SUSPENSION_TYPE_KEY),
          storage.getItem(SUSPENDED_UNTIL_KEY),
          storage.getItem(SUSPENSION_REASON_KEY),
          useSoundStore.getState().loadSoundSettings(),
        ]);

        api.setCachedToken(token || null);
        api.setCachedPendingToken(token ? null : pendingToken || null);
        let parsedProfile: DriverProfileData | null = null;
        if (storedProfile) {
          try {
            parsedProfile = JSON.parse(storedProfile);
          } catch {
            parsedProfile = null;
          }
        }

        if (token && storedUser) {
          const user = JSON.parse(storedUser);
          await clearPendingStorage();
          set({
            token,
            refreshToken: refreshToken || null,
            user,
            driverProfile: parsedProfile,
            pendingToken: null,
            approvalStatus: 'APPROVED',
            rejectionReason: null,
            isSuspended: false,
            suspensionType: 'NONE',
            suspendedUntil: null,
            suspensionReason: null,
            isAuthenticated: true,
            isPendingApproval: false,
            isInitialized: true,
          });
          setMonitoringUser(user);
          void syncOfferCredentials(false);
          get().fetchProfile();
        } else if (storedUser && pendingFlag === '1') {
          const user = JSON.parse(storedUser);
          const sType = (savedSuspensionType as DriverSuspensionType) || 'NONE';
          const isSusp = sType !== 'NONE';
          set({
            user,
            driverProfile: parsedProfile,
            pendingToken: pendingToken || null,
            approvalStatus: (savedApprovalStatus as 'PENDING' | 'REJECTED' | 'APPROVED') || (isSusp ? 'APPROVED' : 'PENDING'),
            rejectionReason: savedRejectionReason || null,
            isSuspended: isSusp,
            suspensionType: sType,
            suspendedUntil: savedSuspendedUntil || null,
            suspensionReason: savedSuspensionReason || null,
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

import { create } from 'zustand';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { calculateDistanceKm, LatLng } from '../utils/navigationUtils';
import { startBackgroundLocationTracking, stopBackgroundLocationTracking } from '../services/locationService';
import { addMonitoringBreadcrumb } from '../services/monitoring';
import { syncOfferCredentials } from '../services/offerBackgroundService';

export type ShiftStatus = 'ONLINE' | 'BREAK' | 'OFFLINE';

interface ShiftState {
  isOnline: boolean;
  status: ShiftStatus;
  isShiftLocked: boolean;
  shiftLockedUntil: string | null;
  shiftLockReason: string;
  isUpdating: boolean;
  shiftError: string | null;
  lastLatitude: number | null;
  lastLongitude: number | null;
  lastHeading: number;
  lastSpeed: number;
  setShiftStatus: (newStatus: ShiftStatus) => Promise<boolean>;
  applyShiftLock: (payload: {
    is_shift_locked: boolean;
    shift_locked_until?: string | null;
    shift_lock_reason?: string;
    is_online?: boolean;
  }) => void;
  toggleOnline: () => Promise<boolean>;
  updateLocation: (latitude: number, longitude: number, heading?: number, speed?: number) => Promise<void>;
  setLocationDirectly: (latitude: number, longitude: number, heading?: number) => void;
  syncStatus: () => Promise<void>;
}

// Default Cairo / El Shorouk operating area center
const DEFAULT_LAT = 30.1200;
const DEFAULT_LON = 31.6100;

const ACTIVE_TRIP_GPS_MIN_INTERVAL_MS = 4000;
const IDLE_GPS_MIN_INTERVAL_MS = 15000;
const IDLE_GPS_MOVE_THRESHOLD_METERS = 25;
const STORAGE_PERSIST_INTERVAL_MS = 30000;

let lastGpsPostAt = 0;
let lastGpsPostCoords: LatLng | null = null;
let lastLocationPersistAt = 0;
let syncInFlight: Promise<void> | null = null;
let hasLiveGpsFix = false;

// Registered by tripStore to avoid circular imports while sharing analytics & active-trip state
let onAnalyticsReceived: ((data: any) => void) | null = null;
let checkHasActiveTrip: (() => boolean) | null = null;

export function bindTripStoreToShift(hooks: {
  onAnalytics: (data: any) => void;
  hasActiveTrip: () => boolean;
}) {
  onAnalyticsReceived = hooks.onAnalytics;
  checkHasActiveTrip = hooks.hasActiveTrip;
}

function persistLocationThrottled(lat: number, lon: number) {
  const now = Date.now();
  if (now - lastLocationPersistAt < STORAGE_PERSIST_INTERVAL_MS) {
    return;
  }
  lastLocationPersistAt = now;
  void storage.setItem('driver_last_latitude', String(lat));
  void storage.setItem('driver_last_longitude', String(lon));
}

export const useShiftStore = create<ShiftState>((set, get) => ({
  isOnline: false,
  status: 'OFFLINE',
  isShiftLocked: false,
  shiftLockedUntil: null,
  shiftLockReason: '',
  isUpdating: false,
  shiftError: null,
  lastLatitude: null,
  lastLongitude: null,
  lastHeading: 0,
  lastSpeed: 0,

  applyShiftLock: (payload) => {
    const locked = Boolean(payload.is_shift_locked);
    set((prev) => ({
      isShiftLocked: locked,
      shiftLockedUntil: locked ? payload.shift_locked_until || null : null,
      shiftLockReason: locked ? payload.shift_lock_reason || '' : '',
      ...(locked || payload.is_online === false ? { isOnline: false, status: 'OFFLINE' as ShiftStatus } : {}),
      ...(locked ? { shiftError: payload.shift_lock_reason || prev.shiftError } : { shiftError: null }),
    }));
    if (locked) {
      syncOfferCredentials(false);
      stopBackgroundLocationTracking();
    }
  },

  setShiftStatus: async (newStatus: ShiftStatus) => {
    set({ isUpdating: true, shiftError: null });
    try {
      const res = await api.post('/api/v1/driver/shift/', { status: newStatus });
      if (res.data) {
        set({
          isOnline: res.data.is_online,
          status: res.data.status as ShiftStatus,
          isShiftLocked: Boolean(res.data.is_shift_locked),
          shiftLockedUntil: res.data.shift_locked_until || null,
          shiftLockReason: res.data.shift_lock_reason || '',
          isUpdating: false,
          shiftError: null,
        });
        syncOfferCredentials(Boolean(res.data.is_online));
        addMonitoringBreadcrumb('shift', 'Shift status changed', {
          status: res.data.status,
          is_online: Boolean(res.data.is_online),
        });
        if (res.data.is_online) {
          startBackgroundLocationTracking({ promptPermissions: true });
        } else {
          stopBackgroundLocationTracking();
        }
        return true;
      }
      const errData = (res as any)?.raw;
      set({
        isUpdating: false,
        shiftError: res.error || 'تعذر تحديث حالة العمل',
        ...(errData?.is_shift_locked
          ? {
              isOnline: false,
              status: 'OFFLINE' as ShiftStatus,
              isShiftLocked: true,
              shiftLockedUntil: errData.shift_locked_until || null,
              shiftLockReason: errData.shift_lock_reason || '',
            }
          : {}),
      });
      return false;
    } catch (e: any) {
      console.warn('Shift status update error:', e);
      set({ isUpdating: false, shiftError: e?.message || 'تعذر تحديث حالة العمل' });
      return false;
    }
  },

  toggleOnline: async () => {
    const nextStatus: ShiftStatus = get().isOnline ? 'OFFLINE' : 'ONLINE';
    return get().setShiftStatus(nextStatus);
  },

  setLocationDirectly: (latitude: number, longitude: number, heading = 0) => {
    const lat = Number(latitude.toFixed(6));
    const lon = Number(longitude.toFixed(6));
    const hdg = Number(heading.toFixed(1));
    set({ lastLatitude: lat, lastLongitude: lon, lastHeading: hdg });
    persistLocationThrottled(lat, lon);
  },

  updateLocation: async (latitude: number, longitude: number, heading = 0, speed = 0) => {
    hasLiveGpsFix = true;
    const lat = Number(latitude.toFixed(6));
    const lon = Number(longitude.toFixed(6));
    const hdg = Number(heading.toFixed(1));
    const spd = Number(speed.toFixed(1));

    set({ lastLatitude: lat, lastLongitude: lon, lastHeading: hdg, lastSpeed: spd });
    persistLocationThrottled(lat, lon);

    const now = Date.now();
    const elapsedMs = now - lastGpsPostAt;
    const hasActiveTrip = checkHasActiveTrip?.() ?? false;

    if (hasActiveTrip) {
      if (elapsedMs < ACTIVE_TRIP_GPS_MIN_INTERVAL_MS) {
        return;
      }
    } else {
      if (elapsedMs < ACTIVE_TRIP_GPS_MIN_INTERVAL_MS) {
        return;
      }
      if (elapsedMs < IDLE_GPS_MIN_INTERVAL_MS && lastGpsPostCoords) {
        const movedMeters =
          calculateDistanceKm(lastGpsPostCoords, { latitude: lat, longitude: lon }) * 1000;
        if (movedMeters <= IDLE_GPS_MOVE_THRESHOLD_METERS) {
          return;
        }
      }
    }

    lastGpsPostAt = now;
    lastGpsPostCoords = { latitude: lat, longitude: lon };

    try {
      await api.post('/api/v1/driver/gps/', {
        latitude: lat,
        longitude: lon,
        heading: hdg,
        speed: spd,
      });
    } catch {
      // Background GPS update error ignored
    }
  },

  syncStatus: async () => {
    if (syncInFlight) {
      return syncInFlight;
    }

    syncInFlight = (async () => {
      try {
        const res = await api.get('/api/v1/driver/analytics/');
        if (res.data) {
          // Share analytics payload with tripStore to prevent duplicate startup requests
          onAnalyticsReceived?.(res.data);

          const isOnline = !!res.data.is_online;
          const curLat = res.data.current_latitude != null ? Number(res.data.current_latitude) : null;
          const curLon = res.data.current_longitude != null ? Number(res.data.current_longitude) : null;

          let finalLat = hasLiveGpsFix && get().lastLatitude !== null ? get().lastLatitude : (get().lastLatitude ?? curLat);
          let finalLon = hasLiveGpsFix && get().lastLongitude !== null ? get().lastLongitude : (get().lastLongitude ?? curLon);

          if (finalLat === null || finalLon === null) {
            const [cachedLat, cachedLon] = await Promise.all([
              storage.getItem('driver_last_latitude'),
              storage.getItem('driver_last_longitude'),
            ]);
            if (cachedLat && cachedLon) {
              finalLat = Number(cachedLat);
              finalLon = Number(cachedLon);
            } else {
              finalLat = DEFAULT_LAT;
              finalLon = DEFAULT_LON;
            }
          }

          set({
            isOnline,
            status: isOnline ? 'ONLINE' : 'OFFLINE',
            isShiftLocked: Boolean(res.data.is_shift_locked),
            shiftLockedUntil: res.data.shift_locked_until || null,
            shiftLockReason: res.data.shift_lock_reason || '',
            lastLatitude: finalLat,
            lastLongitude: finalLon,
          });
          syncOfferCredentials(isOnline);
          if (isOnline) {
            startBackgroundLocationTracking({ promptPermissions: false });
          }
        }
      } catch (e) {
        console.warn('Sync status error:', e);
      } finally {
        syncInFlight = null;
      }
    })();

    return syncInFlight;
  },
}));

api.setIsOnlineProvider(() => useShiftStore.getState().isOnline);

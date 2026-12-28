import { create } from 'zustand';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { appendMediaToFormData, PickedMedia } from '../utils/mediaPicker';
import { bindTripStoreToShift, useShiftStore } from './shiftStore';

const TRIPS_CACHE_KEY = 'foxshop_driver_trips_cache_v1';
const ANALYTICS_CACHE_KEY = 'foxshop_driver_analytics_cache_v1';

export interface TripTeamLeader {
  id: string;
  name: string;
  phone_number?: string;
  latitude?: number | null;
  longitude?: number | null;
  heading?: number;
  speed?: number;
}

export interface TripAssistantMember {
  id: string;
  driver_id: string;
  name: string;
  phone_number?: string;
  vehicle_type?: string;
  status: 'ACCEPTED' | 'ARRIVED_AT_STORE' | 'PICKED_UP' | 'DELIVERED' | 'CANCELLED';
  status_display: string;
  assistant_fee: string;
  latitude?: number | null;
  longitude?: number | null;
  heading?: number;
  speed?: number;
}

export interface AssistantAssignment {
  id: string;
  status: 'ACCEPTED' | 'ARRIVED_AT_STORE' | 'PICKED_UP' | 'DELIVERED' | 'CANCELLED';
  status_display: string;
  assistant_fee: string;
  accepted_at?: string | null;
  picked_up_at?: string | null;
  delivered_at?: string | null;
}

export interface TripItem {
  id?: string;
  name: string;
  quantity: number;
  unit_price: string | number;
  total_price: string | number;
  notes?: string;
  modifiers?: Array<{ name: string; price: string | number }>;
}

export interface DeliveryTrip {
  id: string;
  order_id: string;
  order_number: string;
  status: 'OFFERED' | 'ACCEPTED' | 'ARRIVED_AT_STORE' | 'PICKED_UP' | 'ARRIVED_AT_CUSTOMER' | 'COMPLETED' | 'CANCELLED';
  status_display: string;
  phase: 'TO_RESTAURANT' | 'AT_RESTAURANT' | 'TO_CUSTOMER' | 'AT_CUSTOMER' | 'COMPLETED';
  restaurant: {
    id: string;
    name: string;
    logo?: string | null;
    phone_number?: string;
    latitude: number;
    longitude: number;
    address_text?: string;
  };
  customer: {
    first_name: string;
    last_name: string;
    phone_number: string;
  };
  delivery_address: {
    title?: string;
    street?: string;
    building_number?: string;
    floor?: string;
    apartment_number?: string;
    delivery_instructions?: string;
    latitude: number;
    longitude: number;
  };
  items: TripItem[];
  payment_method: 'COD' | 'WALLET' | 'CARD';
  total_amount: string;
  cash_to_collect: string;
  driver_earnings: string;
  hide_payout?: boolean;
  distance_km: number;
  customer_notes?: string;
  offered_at: string;
  accepted_at?: string;
  picked_up_at?: string;
  completed_at?: string;
  pending_store_custody?: {
    has_pending_custody: boolean;
    restaurant_id: string;
    restaurant_name: string;
    orders_count: number;
    total_amount: number;
    pending_settlement_id?: string | null;
    has_otp?: boolean;
  } | null;
  is_large_order?: boolean;
  required_assistants?: number;
  needs_manual_assistant_dispatch?: boolean;
  team_role?: 'LEADER' | 'ASSISTANT';
  leader?: TripTeamLeader | null;
  assistants?: TripAssistantMember[];
  assistant_assignment?: AssistantAssignment | null;
  latest_assistance_request?: {
    id: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    status_display: string;
    requested_count: number;
    approved_count?: number | null;
    reason: string;
    ticket_id?: string | null;
    review_note?: string;
  } | null;
  offer_role?: 'PRIMARY' | 'ASSISTANT';
  leader_name?: string | null;
}

export type DeliveryOffer = DeliveryTrip;

export interface NavigationStep {
  instruction: string;
  distance_text: string;
  distance_meters: number;
  duration_text: string;
  maneuver: string;
  start_location?: { lat: number; lng: number };
  end_location?: { lat: number; lng: number };
}

export interface RouteInfo {
  phase: 'RESTAURANT' | 'CUSTOMER';
  destination_name: string;
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  polyline: string;
  distance_km: number;
  duration_minutes: number;
  steps?: NavigationStep[];
}

export interface DriverAnalytics {
  total_delivered: number;
  rating: number;
  cash_in_hand: string;
  cod_max_ceiling: string;
  earnings_today: string;
  earnings_week: string;
  earnings_month: string;
  trips_today_count: number;
  trips_week_count: number;
  total_distance_km: number;
  vehicle_type: string;
  license_plate: string;
  is_online: boolean;
}

export interface BatchTripStop {
  id: string;
  order_id: string;
  order_number: string;
  status: string;
  pickup_sequence: number;
  delivery_sequence: number;
  restaurant_name: string;
  restaurant_address?: string;
  customer_address?: string;
  driver_earnings: string;
  is_addon_offer?: boolean;
  extra_drop_bonus?: string;
}

interface TripState {
  activeTrip: DeliveryTrip | null;
  activeTrips: BatchTripStop[];
  incomingOffer: DeliveryOffer | null;
  currentRoute: RouteInfo | null;
  tripsHistory: DeliveryTrip[];
  analytics: DriverAnalytics | null;
  isLoading: boolean;
  isLoadingTrip: boolean;
  isLoadingHistory: boolean;
  isLoadingMoreHistory: boolean;
  hasMoreHistory: boolean;
  historyPage: number;
  historyStatusFilter: string;
  isActionLoading: boolean;
  error: string | null;

  setIncomingOffer: (offer: DeliveryOffer | null) => void;
  setAnalytics: (analytics: DriverAnalytics | null) => void;
  hydrateFromCache: () => Promise<void>;
  fetchCurrentTrip: () => Promise<DeliveryTrip | null>;
  fetchRoute: (tripId: string, lat?: number, lon?: number, forceRefresh?: boolean) => Promise<RouteInfo | null>;
  fetchTripsHistory: (statusFilter?: string) => Promise<void>;
  loadMoreTripsHistory: () => Promise<void>;
  fetchAnalytics: () => Promise<void>;
  acceptTrip: (tripId: string) => Promise<boolean>;
  rejectTrip: (tripId: string) => Promise<boolean>;
  pickupTrip: (tripId: string, photo: PickedMedia) => Promise<{ success: boolean; error?: string }>;
  verifyOtpAndComplete: (tripId: string, otp: string, photo: PickedMedia) => Promise<{ success: boolean; error?: string }>;
  completeContactless: (tripId: string, note?: string) => Promise<{ success: boolean; error?: string }>;
  requestAssistance: (
    tripId: string,
    payload?: { reason?: string; count?: number; photo?: PickedMedia | null } | number
  ) => Promise<{ success: boolean; message?: string; ticketId?: string | null; error?: string }>;
  updateAssistantStatus: (assistantId: string, status: 'ARRIVED_AT_STORE' | 'PICKED_UP' | 'DELIVERED') => Promise<{ success: boolean; error?: string }>;
}

let cacheHydrated = false;
let analyticsInFlight: Promise<void> | null = null;
let routeInFlightKey: string | null = null;
let routeInFlightPromise: Promise<RouteInfo | null> | null = null;

export const useTripStore = create<TripState>((set, get) => ({
  activeTrip: null,
  activeTrips: [],
  incomingOffer: null,
  currentRoute: null,
  tripsHistory: [],
  analytics: null,
  isLoading: false,
  isLoadingTrip: false,
  isLoadingHistory: false,
  isLoadingMoreHistory: false,
  hasMoreHistory: false,
  historyPage: 1,
  historyStatusFilter: 'ALL',
  isActionLoading: false,
  error: null,

  setIncomingOffer: (offer) => set({ incomingOffer: offer }),

  setAnalytics: (analytics) => {
    set({ analytics });
    if (analytics) {
      void storage.setItem(ANALYTICS_CACHE_KEY, JSON.stringify(analytics));
    }
  },

  hydrateFromCache: async () => {
    if (cacheHydrated) return;
    cacheHydrated = true;
    try {
      const [cachedTripsRaw, cachedAnalyticsRaw] = await Promise.all([
        storage.getItem(TRIPS_CACHE_KEY),
        storage.getItem(ANALYTICS_CACHE_KEY),
      ]);
      const updates: Partial<TripState> = {};
      if (cachedTripsRaw && get().tripsHistory.length === 0) {
        const parsedTrips = JSON.parse(cachedTripsRaw);
        if (Array.isArray(parsedTrips)) {
          updates.tripsHistory = parsedTrips;
        }
      }
      if (cachedAnalyticsRaw && !get().analytics) {
        const parsedAnalytics = JSON.parse(cachedAnalyticsRaw);
        if (parsedAnalytics && typeof parsedAnalytics === 'object') {
          updates.analytics = parsedAnalytics;
        }
      }
      if (Object.keys(updates).length > 0) {
        set(updates);
      }
    } catch {
      // Ignore corrupt cache entries
    }
  },

  fetchCurrentTrip: async () => {
    set((s) => ({ isLoadingTrip: true, isLoading: true || s.isLoadingHistory }));
    const res = await api.get('/api/v1/driver/current-trip/');
    // DRF RetrieveAPIView returns the object directly (not nested under 'trip')
    const trip: DeliveryTrip | null = res.data?.trip ?? (res.data?.id ? res.data : null);
    if (trip) {
      if (trip.status === 'OFFERED') {
        set((s) => ({
          incomingOffer: trip,
          activeTrip: null,
          activeTrips: [],
          isLoadingTrip: false,
          isLoading: s.isLoadingHistory,
        }));
      } else {
        const batchList: BatchTripStop[] = Array.isArray(res.data?.active_trips) ? res.data.active_trips : [];
        set((s) => ({
          activeTrip: trip,
          activeTrips: batchList,
          incomingOffer: null,
          isLoadingTrip: false,
          isLoading: s.isLoadingHistory,
        }));
        // Auto fetch route for active trip
        get().fetchRoute(trip.id);
      }
      return trip;
    } else {
      set((s) => ({
        activeTrip: null,
        incomingOffer: null,
        currentRoute: null,
        isLoadingTrip: false,
        isLoading: s.isLoadingHistory,
      }));
      return null;
    }
  },

  fetchRoute: async (tripId: string, lat?: number, lon?: number, forceRefresh = false) => {
    const reqKey = `${tripId}:${forceRefresh ? 1 : 0}`;
    if (!forceRefresh && routeInFlightPromise && routeInFlightKey === reqKey) {
      return routeInFlightPromise;
    }

    const shift = useShiftStore.getState();
    const originLat = lat ?? shift.lastLatitude;
    const originLon = lon ?? shift.lastLongitude;

    const payload: any = { force_refresh: forceRefresh };
    if (originLat !== null && originLat !== undefined && originLon !== null && originLon !== undefined) {
      payload.origin_lat = originLat;
      payload.origin_lon = originLon;
    }

    routeInFlightKey = reqKey;
    routeInFlightPromise = (async () => {
      try {
        const res = await api.post(`/api/v1/driver/trips/${tripId}/route/`, payload);
        if (res.data) {
          const prev = get().currentRoute;
          const next = res.data as RouteInfo;
          const unchanged =
            prev &&
            prev.polyline === next.polyline &&
            prev.phase === next.phase &&
            prev.destination_name === next.destination_name &&
            Math.abs(Number(prev.distance_km || 0) - Number(next.distance_km || 0)) < 0.01 &&
            Math.abs(Number(prev.origin?.latitude || 0) - Number(next.origin?.latitude || 0)) < 0.0001 &&
            Math.abs(Number(prev.origin?.longitude || 0) - Number(next.origin?.longitude || 0)) < 0.0001;
          if (!unchanged) {
            set({ currentRoute: next });
          }
          // Only seed shiftStore if driver still has no coordinates at all
          if (next.origin?.latitude && next.origin?.longitude) {
            if (shift.lastLatitude === null || shift.lastLongitude === null) {
              shift.setLocationDirectly(Number(next.origin.latitude), Number(next.origin.longitude));
            }
          }
          return next;
        }
      } catch (e) {
        console.warn('Fetch route failed:', e);
      } finally {
        if (routeInFlightKey === reqKey) {
          routeInFlightKey = null;
          routeInFlightPromise = null;
        }
      }
      return null;
    })();

    return routeInFlightPromise;
  },

  fetchTripsHistory: async (statusFilter = 'ALL') => {
    if (!cacheHydrated) {
      await get().hydrateFromCache();
    }

    const prevState = get();
    const hasCachedForFilter =
      prevState.tripsHistory.length > 0 && prevState.historyStatusFilter === statusFilter;

    if (!hasCachedForFilter) {
      set((s) => ({
        isLoadingHistory: true,
        isLoading: s.isLoadingTrip || true,
        historyStatusFilter: statusFilter,
      }));
    } else {
      set({ historyStatusFilter: statusFilter });
    }

    const query = statusFilter !== 'ALL' ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const res = await api.get(`/api/v1/driver/trips/${query}`);
    if (res.data) {
      const items: DeliveryTrip[] = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data.results)
        ? res.data.results
        : [];
      const hasMore = !Array.isArray(res.data) && Boolean(res.data.next);

      set((s) => ({
        tripsHistory: items,
        hasMoreHistory: hasMore,
        historyPage: 1,
        historyStatusFilter: statusFilter,
        isLoadingHistory: false,
        isLoading: s.isLoadingTrip,
      }));

      if (statusFilter === 'ALL') {
        void storage.setItem(TRIPS_CACHE_KEY, JSON.stringify(items.slice(0, 50)));
      }
    } else {
      set((s) => ({
        isLoadingHistory: false,
        isLoading: s.isLoadingTrip,
      }));
    }
  },

  loadMoreTripsHistory: async () => {
    const state = get();
    if (!state.hasMoreHistory || state.isLoadingMoreHistory || state.isLoadingHistory) {
      return;
    }

    const nextPage = state.historyPage + 1;
    const statusFilter = state.historyStatusFilter || 'ALL';
    set({ isLoadingMoreHistory: true });

    const params = new URLSearchParams();
    if (statusFilter !== 'ALL') {
      params.set('status', statusFilter);
    }
    params.set('page', String(nextPage));

    const res = await api.get(`/api/v1/driver/trips/?${params.toString()}`);
    if (res.data) {
      const incoming: DeliveryTrip[] = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data.results)
        ? res.data.results
        : [];
      const hasMore = !Array.isArray(res.data) && Boolean(res.data.next);

      set((s) => {
        const seen = new Set(s.tripsHistory.map((t) => String(t.id)));
        const merged = [...s.tripsHistory];
        for (const item of incoming) {
          if (!seen.has(String(item.id))) {
            seen.add(String(item.id));
            merged.push(item);
          }
        }
        return {
          tripsHistory: merged,
          hasMoreHistory: hasMore,
          historyPage: nextPage,
          isLoadingMoreHistory: false,
        };
      });
    } else {
      set({ isLoadingMoreHistory: false });
    }
  },

  fetchAnalytics: async () => {
    if (!cacheHydrated) {
      await get().hydrateFromCache();
    }
    if (analyticsInFlight) {
      return analyticsInFlight;
    }
    analyticsInFlight = (async () => {
      try {
        const res = await api.get('/api/v1/driver/analytics/');
        if (res.data) {
          get().setAnalytics(res.data);
        }
      } finally {
        analyticsInFlight = null;
      }
    })();
    return analyticsInFlight;
  },

  acceptTrip: async (tripId: string) => {
    set({ isActionLoading: true });
    const res = await api.post(`/api/v1/driver/trips/${tripId}/accept/`);
    if (res.data?.trip) {
      set({
        activeTrip: res.data.trip,
        incomingOffer: null,
        isActionLoading: false,
      });
      get().fetchRoute(res.data.trip.id || tripId);
      return true;
    }
    set({ isActionLoading: false });
    return false;
  },

  rejectTrip: async (tripId: string) => {
    set({ isActionLoading: true });
    const res = await api.post(`/api/v1/driver/trips/${tripId}/reject/`);
    set({ incomingOffer: null, isActionLoading: false });
    return !res.error;
  },

  pickupTrip: async (tripId: string, photo: PickedMedia) => {
    set({ isActionLoading: true });
    const formData = new FormData();
    await appendMediaToFormData(formData, 'pickup_photo', photo);
    const res = await api.post(`/api/v1/driver/trips/${tripId}/pickup/`, formData);
    if (res.data?.trip) {
      set({
        activeTrip: res.data.trip,
        isActionLoading: false,
      });
      get().fetchRoute(tripId);
      return { success: true };
    }
    set({ isActionLoading: false });
    return { success: false, error: res.error || 'تعذر تأكيد استلام الطلب بالصورة' };
  },

  verifyOtpAndComplete: async (tripId: string, otp: string, photo: PickedMedia) => {
    set({ isActionLoading: true });
    const formData = new FormData();
    formData.append('otp', otp.trim());
    await appendMediaToFormData(formData, 'pod_photo', photo);
    const res = await api.post(`/api/v1/driver/trips/${tripId}/verify-otp/`, formData);
    if (res.data?.trip) {
      set({
        activeTrip: null,
        currentRoute: null,
        isActionLoading: false,
      });
      // Refresh wallet & analytics
      get().fetchAnalytics();
      return { success: true };
    }
    set({ isActionLoading: false });
    return { success: false, error: res.error || 'رمز التحقق أو الصورة غير صالحة' };
  },

  completeContactless: async (tripId: string, note?: string) => {
    set({ isActionLoading: true });
    const res = await api.post(`/api/v1/driver/trips/${tripId}/verify-otp/`, {
      is_contactless: true,
      note: note || 'تسليم بدون تواصل مع إثبات بالصورة عند الباب',
    });
    if (res.data?.trip) {
      set({
        activeTrip: null,
        currentRoute: null,
        isActionLoading: false,
      });
      // Refresh wallet & analytics
      get().fetchAnalytics();
      return { success: true };
    }
    set({ isActionLoading: false });
    return { success: false, error: res.error || 'تعذر إتمام التسليم بدون تواصل' };
  },

  requestAssistance: async (tripId: string, payload) => {
    set({ isActionLoading: true });
    const opts = typeof payload === 'number' ? { count: payload } : (payload || {});
    let body: any = {
      count: opts.count || 1,
      reason: opts.reason || 'طلب مساعدة كابتن في توصيل أوردر كبير',
    };
    if (opts.photo) {
      const fd = new FormData();
      fd.append('count', String(opts.count || 1));
      fd.append('reason', opts.reason || 'طلب مساعدة كابتن في توصيل أوردر كبير');
      await appendMediaToFormData(fd, 'photo', opts.photo);
      body = fd;
    }
    const res = await api.post(`/api/v1/driver/trips/${tripId}/request-assistance/`, body);
    set({ isActionLoading: false });
    if (res.error) {
      return { success: false, error: res.error };
    }
    await get().fetchCurrentTrip();
    return {
      success: true,
      message: res.data?.message || 'تم إرسال طلب المساعدة للمشرف',
      ticketId: res.data?.ticket_id || null,
    };
  },

  updateAssistantStatus: async (assistantId: string, status: 'ARRIVED_AT_STORE' | 'PICKED_UP' | 'DELIVERED') => {
    set({ isActionLoading: true });
    const res = await api.post(`/api/v1/driver/assistant-trips/${assistantId}/status/`, { status });
    if (res.data?.trip) {
      if (status === 'DELIVERED') {
        set({ activeTrip: null, currentRoute: null, isActionLoading: false });
        get().fetchAnalytics();
      } else {
        set({ activeTrip: res.data.trip, isActionLoading: false });
      }
      return { success: true };
    }
    set({ isActionLoading: false });
    return { success: false, error: res.error || 'تعذر تحديث حالة المساعد' };
  },
}));

// Register hooks with shiftStore (zero circular imports)
bindTripStoreToShift({
  onAnalytics: (data: DriverAnalytics) => {
    useTripStore.getState().setAnalytics(data);
  },
  hasActiveTrip: () => Boolean(useTripStore.getState().activeTrip),
});

// Pre-warm SWR cache in background for instant screen launch
void useTripStore.getState().hydrateFromCache();

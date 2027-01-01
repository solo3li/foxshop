import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
  TouchableOpacity,
  Modal,
  Pressable,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import polyline from '@mapbox/polyline';
import * as Location from 'expo-location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import NetInfo from '@react-native-community/netinfo';
import { Clock, Package, Store, MapPin, Route, RefreshCw, RotateCcw, ExternalLink, WifiOff } from 'lucide-react-native';

import { useAuthStore } from '../../store/authStore';
import { useShiftStore } from '../../store/shiftStore';
import { useTripStore } from '../../store/tripStore';
import { useThemeStore } from '../../store/themeStore';
import { useLiveMapConfig } from '../../utils/leafletLoader';
import { openExternalNavigation, NavigationApp } from '../../utils/navigation';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { formatEGP, formatDistanceKm } from '../../utils/currency';
import { normalizeMediaUrl } from '../../utils/media';
import { DriverMap, computeRouteProgress, computeDistanceToPolylineMeters } from '../../components/DriverMap';
import { TripOfferModal } from '../../components/TripOfferModal';
import { ActiveTripCard } from '../../components/ActiveTripCard';
import { ActiveReturnCard, DriverReturnTask } from '../../components/ActiveReturnCard';
import {
  SettlementRouteCard,
  SettlementRouteData,
  SettlementStop,
} from '../../components/SettlementRouteCard';
import { api } from '../../services/api';
import {
  DriverBellSvg,
  DriverSettingsSvg,
} from '../../components/DriverNavIcons';
import { driverNotificationService } from '../../services/notificationService';
import { centrifugo } from '../../services/centrifugo';
import { PendingDriverDashboard } from '../../components/PendingDriverDashboard';

export default function DriverHomeScreen() {
  const isPendingApproval = useAuthStore((s) => s.isPendingApproval);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (isPendingApproval && !isAuthenticated) {
    return <PendingDriverDashboard />;
  }
  return <ActiveDriverHomeScreen />;
}

function ActiveDriverHomeScreen() {
  const router = useRouter();

  // Atomic Zustand selectors
  const colors = useThemeStore((s) => s.colors);
  const preferredNavApp = useThemeStore((s) => s.preferredNavApp);
  const autoOpenExternalNavOnAccept = useThemeStore((s) => s.autoOpenExternalNavOnAccept);
  const mapConfig = useLiveMapConfig();
  const resolvedNavApp: NavigationApp =
    preferredNavApp === 'default' ? (mapConfig.driver_default_nav_app || 'google') : preferredNavApp;
  const showInAppMap = mapConfig.driver_show_in_app_map !== false;
  const showExternalNavBtn = mapConfig.driver_show_external_nav_btn !== false;

  const userId = useAuthStore((s) => s.user?.id);
  const userFirstName = useAuthStore((s) => s.user?.first_name);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const isOnline = useShiftStore((s) => s.isOnline);
  const status = useShiftStore((s) => s.status);
  const isShiftLocked = useShiftStore((s) => s.isShiftLocked);
  const shiftLockedUntil = useShiftStore((s) => s.shiftLockedUntil);
  const shiftLockReason = useShiftStore((s) => s.shiftLockReason);
  const updateLocation = useShiftStore((s) => s.updateLocation);
  const setLocationDirectly = useShiftStore((s) => s.setLocationDirectly);
  const syncStatus = useShiftStore((s) => s.syncStatus);
  const lastLatitude = useShiftStore((s) => s.lastLatitude);
  const lastLongitude = useShiftStore((s) => s.lastLongitude);
  const lastHeading = useShiftStore((s) => s.lastHeading);
  const lastSpeed = useShiftStore((s) => s.lastSpeed);

  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTrips = useTripStore((s) => s.activeTrips);
  const incomingOffer = useTripStore((s) => s.incomingOffer);
  const currentRoute = useTripStore((s) => s.currentRoute);
  const analytics = useTripStore((s) => s.analytics);
  const fetchCurrentTrip = useTripStore((s) => s.fetchCurrentTrip);
  const setIncomingOffer = useTripStore((s) => s.setIncomingOffer);
  const acceptTrip = useTripStore((s) => s.acceptTrip);
  const rejectTrip = useTripStore((s) => s.rejectTrip);

  const [isTripCardOpen, setIsTripCardOpen] = useState(false);
  const [settlementRoute, setSettlementRoute] = useState<SettlementRouteData | null>(null);
  const [settledStopsHistory, setSettledStopsHistory] = useState<SettlementStop[]>([]);
  const [isSettlementMode, setIsSettlementMode] = useState(false);
  const [isSettlementCardOpen, setIsSettlementCardOpen] = useState(false);
  const [activeReturn, setActiveReturn] = useState<DriverReturnTask | null>(null);
  const [offeredReturn, setOfferedReturn] = useState<DriverReturnTask | null>(null);
  const [isReturnCardOpen, setIsReturnCardOpen] = useState(false);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const isOfflineRef = useRef<boolean>(isOffline);
  useEffect(() => {
    isOfflineRef.current = isOffline;
  }, [isOffline]);

  const [returnRoute, setReturnRoute] = useState<{
    polyline?: string;
    distance_km?: number;
    duration_mins?: number;
    steps?: any[];
    destination?: { latitude: number; longitude: number; name: string; type: 'CUSTOMER' | 'RESTAURANT' };
  } | null>(null);
  const returnRouteMetaRef = useRef<{ id: string; status: string } | null>(null);
  const returnRouteReqSeqRef = useRef(0);

  // Refs to decouple GPS ticks from callbacks & WebSocket subscriptions
  const coordsRef = useRef<{ lat: number | null; lng: number | null }>({
    lat: lastLatitude,
    lng: lastLongitude,
  });
  useEffect(() => {
    coordsRef.current = { lat: lastLatitude, lng: lastLongitude };
  }, [lastLatitude, lastLongitude]);

  const lastAcceptedCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastHeadingRef = useRef<number>(lastHeading);
  useEffect(() => {
    lastHeadingRef.current = lastHeading;
  }, [lastHeading]);

  const fetchReturnRoute = useCallback(async (returnId: string, returnStatus?: string) => {
    if (isOfflineRef.current) return;
    const reqSeq = ++returnRouteReqSeqRef.current;
    const { lat, lng } = coordsRef.current;
    const res = await api.post<any>(`/api/v1/driver/returns/${returnId}/route/`, {
      origin_lat: lat ?? undefined,
      origin_lon: lng ?? undefined,
    });
    if (reqSeq !== returnRouteReqSeqRef.current) return;
    // Never overwrite an existing drawn return route on network error or empty polyline
    if (!res.error && res.status === 200 && res.data && typeof res.data.polyline === 'string' && res.data.polyline.trim().length > 0) {
      setReturnRoute(res.data);
      if (returnStatus) {
        returnRouteMetaRef.current = { id: returnId, status: returnStatus };
      }
    }
  }, []);

  const fetchReturns = useCallback(async () => {
    if (!isAuthenticated || isOfflineRef.current) return;
    const res = await api.get<{ returns: DriverReturnTask[]; offered_returns?: DriverReturnTask[] }>(
      '/api/v1/driver/returns/'
    );
    // Only update/clear return state on confirmed HTTP 200 — never wipe on transient network drop
    if (res.error || res.status !== 200 || !res.data) {
      return;
    }
    const nextActive = res.data.returns?.[0] || null;
    const nextOffered = res.data.offered_returns?.[0] || null;
    setActiveReturn(nextActive);
    setOfferedReturn(nextOffered);
    if (nextActive) {
      const prevMeta = returnRouteMetaRef.current;
      const needsRoute =
        !prevMeta || prevMeta.id !== nextActive.id || prevMeta.status !== nextActive.status;
      if (needsRoute) {
        fetchReturnRoute(nextActive.id, nextActive.status);
      }
    } else {
      returnRouteMetaRef.current = null;
      setReturnRoute(null);
      setIsReturnCardOpen(false);
    }
  }, [isAuthenticated, fetchReturnRoute]);

  const acceptReturn = useCallback(
    async (returnId: string) => {
      const res = await api.post<{ return: DriverReturnTask }>(
        `/api/v1/driver/returns/${returnId}/accept/`,
        {}
      );
      if (res.data?.return) {
        setOfferedReturn(null);
        setActiveReturn(res.data.return);
        setIsReturnCardOpen(true);
        await Promise.all([fetchReturnRoute(res.data.return.id, res.data.return.status), syncStatus()]);
      }
    },
    [fetchReturnRoute, syncStatus]
  );

  const rejectReturn = useCallback(async (returnId: string) => {
    await api.post(`/api/v1/driver/returns/${returnId}/reject/`, {});
    setOfferedReturn(null);
  }, []);

  const loadSettlementRoute = useCallback(
    async (startMode = false, originOverride?: { lat: number; lng: number }) => {
      if (isOfflineRef.current && !startMode) return;
      const lat = originOverride?.lat ?? coordsRef.current.lat ?? undefined;
      const lng = originOverride?.lng ?? coordsRef.current.lng ?? undefined;
      const body = { lat, lng };
      const qs =
        lat != null && lng != null
          ? `?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
          : '';
      const res = startMode
        ? await api.post<SettlementRouteData>('/api/v1/driver/settlement/route/', body)
        : await api.get<SettlementRouteData>(`/api/v1/driver/settlement/route/${qs}`);
      if (!res.error && res.status === 200 && res.data) {
        const nextData = res.data;
        setSettlementRoute((prev) => {
          // Preserve previously drawn polyline if server transiently omitted it while stops remain
          if (
            prev?.polyline &&
            nextData.stops_count > 0 &&
            (!nextData.polyline || !nextData.polyline.trim())
          ) {
            return { ...nextData, polyline: prev.polyline };
          }
          return nextData;
        });
        if (
          startMode ||
          nextData.is_settling_custody ||
          (nextData.ceiling_reached && nextData.stops_count > 0)
        ) {
          setIsSettlementMode(nextData.stops_count > 0);
          if (startMode) syncStatus();
        }
      }
    },
    [syncStatus]
  );

  // Track connectivity for offline navigation resilience & silent sync on reconnect
  useEffect(() => {
    let wasOffline = isOfflineRef.current;
    const handleConnectivity = (offline: boolean) => {
      isOfflineRef.current = offline;
      setIsOffline(offline);
      if (wasOffline && !offline && isAuthenticated) {
        // Network recovered — silently refresh active state without clearing drawn routes
        void fetchCurrentTrip();
        void fetchReturns();
      }
      wasOffline = offline;
    };

    const unsub = NetInfo.addEventListener((state) => {
      const offline =
        state.isConnected === false ||
        (Platform.OS !== 'web' && state.isInternetReachable === false);
      handleConnectivity(offline);
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onOnline = () => handleConnectivity(false);
      const onOffline = () => handleConnectivity(true);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      return () => {
        unsub();
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }

    return () => unsub();
  }, [isAuthenticated, fetchCurrentTrip, fetchReturns]);

  const hasActiveNav = Boolean(activeTrip || activeReturn || isSettlementMode);

  // Keep screen awake during active delivery, return, or settlement navigation
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (hasActiveNav) {
      activateKeepAwakeAsync('nawlny_active_route').catch(() => {});
    } else {
      deactivateKeepAwake('nawlny_active_route').catch(() => {});
    }
    return () => {
      deactivateKeepAwake('nawlny_active_route').catch(() => {});
    };
  }, [hasActiveNav]);

  // Fetch initial unread notification count
  useEffect(() => {
    if (!isAuthenticated) return;
    driverNotificationService.getNotifications().then((res) => {
      if (res.data) {
        setUnreadNotificationCount(res.data.unread_count || 0);
      }
    });
  }, [isAuthenticated]);

  // Initial load: hydrate 0ms SWR cache + single syncStatus (populates analytics too)
  useEffect(() => {
    if (!isAuthenticated) return;
    void useTripStore.getState().hydrateFromCache();
    syncStatus();
    fetchCurrentTrip();
    loadSettlementRoute(false);
    fetchReturns();
  }, [isAuthenticated, syncStatus, fetchCurrentTrip, loadSettlementRoute, fetchReturns]);

  // Subscribe to Centrifugo for realtime order & return pushes (never torn down on GPS ticks)
  useEffect(() => {
    if (!userId) return;

    const channelName = `orders:driver_${userId}`;
    const unsubscribe = centrifugo.subscribe(channelName, (data) => {
      if (data?.event === 'NEW_DELIVERY_OFFER' && data?.trip) {
        setIncomingOffer(data.trip);
      } else if (
        data?.event === 'TRIP_CANCELLED' ||
        data?.event === 'TEAM_UPDATED' ||
        data?.event === 'TRIP_UPDATED'
      ) {
        fetchCurrentTrip();
      }
    });

    const unsubDriver = centrifugo.subscribe(`driver_${userId}`, (data: any) => {
      if (data?.event === 'SHIFT_LOCKED' || data?.event === 'SHIFT_UNLOCKED') {
        useShiftStore.getState().applyShiftLock({
          is_shift_locked: data.event === 'SHIFT_LOCKED' || Boolean(data.is_shift_locked),
          shift_locked_until: data.shift_locked_until || null,
          shift_lock_reason: data.shift_lock_reason || '',
          is_online: data.is_online,
        });
      } else if (data?.event === 'RETURN_OFFER' || data?.is_return_offer) {
        setOfferedReturn(data as DriverReturnTask);
      } else if (
        data?.return_id ||
        data?.event === 'RETURN_HANDOVER_CONFIRMED' ||
        data?.event === 'RETURN_UPDATED'
      ) {
        fetchReturns();
      }
    });

    return () => {
      unsubscribe();
      unsubDriver();
    };
  }, [userId, setIncomingOffer, fetchCurrentTrip, fetchReturns]);

  // Fallback polling ONLY when Centrifugo WebSocket is disconnected (20s interval)
  useEffect(() => {
    if (!isOnline) return;

    const interval = setInterval(() => {
      if (centrifugo.isConnected()) return;
      if (!activeTrip && !incomingOffer) {
        fetchCurrentTrip();
      }
      if (!activeTrip) {
        fetchReturns();
      }
    }, 20000);

    return () => clearInterval(interval);
  }, [isOnline, activeTrip, incomingOffer, fetchCurrentTrip, fetchReturns]);

  const requestLiveGps = useCallback(() => {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && !window.isSecureContext) return;
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const { latitude, longitude, heading, speed } = pos.coords;
            const h =
              typeof heading === 'number' && !isNaN(heading) && heading >= 0
                ? heading
                : lastHeadingRef.current || 0;
            if (isOnline) {
              void updateLocation(latitude, longitude, h, speed ?? 0);
            } else {
              setLocationDirectly(latitude, longitude, h);
            }
          },
          () => {},
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
        );
      }
      return;
    }

    void (async () => {
      try {
        const { status: permStatus } = await Location.requestForegroundPermissionsAsync();
        if (permStatus !== 'granted') return;
        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        const h =
          typeof loc.coords.heading === 'number' && !isNaN(loc.coords.heading) && loc.coords.heading >= 0
            ? loc.coords.heading
            : lastHeadingRef.current || 0;
        if (isOnline) {
          void updateLocation(loc.coords.latitude, loc.coords.longitude, h, loc.coords.speed ?? 0);
        } else {
          setLocationDirectly(loc.coords.latitude, loc.coords.longitude, h);
        }
      } catch {
        // Ignore transient GPS errors
      }
    })();
  }, [isOnline, updateLocation, setLocationDirectly]);

  // Acquire the driver's real current GPS position immediately on mount (when offline)
  // so the map opens on the driver's actual location instead of a hardcoded default.
  // When online or actively navigating, startGpsWatch below performs the initial fix to avoid
  // duplicate concurrent getCurrentPositionAsync() calls.
  useEffect(() => {
    if (!isAuthenticated || isOnline || hasActiveNav) return;
    requestLiveGps();
  }, [isAuthenticated, isOnline, hasActiveNav, requestLiveGps]);

  // Adaptive foreground GPS tracker with strict unmount cancellation
  useEffect(() => {
    if (!isOnline && !hasActiveNav) return;

    let isCancelled = false;
    let watcher: { remove: () => void } | null = null;
    let prevPos: { lat: number; lng: number } | null = null;

    const resolveHeading = (lat: number, lng: number, rawHeading?: number | null) => {
      if (typeof rawHeading === 'number' && !isNaN(rawHeading) && rawHeading >= 0) {
        prevPos = { lat, lng };
        return rawHeading;
      }
      if (prevPos) {
        const dLat = (lat - prevPos.lat) * (Math.PI / 180);
        const dLng = (lng - prevPos.lng) * (Math.PI / 180);
        if (Math.abs(dLat) > 0.000018 || Math.abs(dLng) > 0.000018) {
          const lat1 = prevPos.lat * (Math.PI / 180);
          const lat2 = lat * (Math.PI / 180);
          const y = Math.sin(dLng) * Math.cos(lat2);
          const x =
            Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
          const brng = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
          prevPos = { lat, lng };
          return brng;
        }
      }
      prevPos = { lat, lng };
      return lastHeadingRef.current || 0;
    };

    const acceptAndDispatchLocation = (
      lat: number,
      lng: number,
      rawHeading?: number | null,
      rawSpeed?: number | null,
      accuracy?: number | null,
      isCachedInitial = false
    ) => {
      if (isCancelled) return;
      if (isCachedInitial && coordsRef.current.lat !== null && coordsRef.current.lng !== null) {
        return;
      }
      if (accuracy != null && accuracy > 65 && lastAcceptedCoordsRef.current !== null) {
        return;
      }
      const speedVal = rawSpeed ?? 0;
      const prev = lastAcceptedCoordsRef.current;
      if (prev) {
        const dLatM = (lat - prev.lat) * 111320;
        const dLngM = (lng - prev.lng) * 111320 * Math.cos((lat * Math.PI) / 180);
        const movedM = Math.sqrt(dLatM * dLatM + dLngM * dLngM);
        // Suppress stationary indoor GPS jitter (<12m while speed < 0.5 m/s) so maps never flicker
        if (speedVal < 0.5 && movedM < 12) {
          return;
        }
      }
      lastAcceptedCoordsRef.current = { lat, lng };
      updateLocation(lat, lng, resolveHeading(lat, lng, rawHeading), speedVal);
    };

    const startGpsWatch = async () => {
      try {
        if (Platform.OS === 'web') {
          if (typeof window !== 'undefined' && !window.isSecureContext) {
            return;
          }
          if (typeof navigator !== 'undefined' && navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                acceptAndDispatchLocation(
                  pos.coords.latitude,
                  pos.coords.longitude,
                  pos.coords.heading,
                  pos.coords.speed,
                  pos.coords.accuracy,
                  true
                );
              },
              () => {},
              { enableHighAccuracy: hasActiveNav, timeout: 10000 }
            );

            const watchId = navigator.geolocation.watchPosition(
              (pos) => {
                acceptAndDispatchLocation(
                  pos.coords.latitude,
                  pos.coords.longitude,
                  pos.coords.heading,
                  pos.coords.speed,
                  pos.coords.accuracy,
                  false
                );
              },
              () => {},
              {
                enableHighAccuracy: hasActiveNav,
                maximumAge: hasActiveNav ? 1000 : 5000,
                timeout: 10000,
              }
            );
            if (isCancelled) {
              navigator.geolocation.clearWatch(watchId);
            } else {
              watcher = { remove: () => navigator.geolocation.clearWatch(watchId) };
            }
            return;
          }
        }

        const { status: permStatus } = await Location.requestForegroundPermissionsAsync();
        if (isCancelled || permStatus !== 'granted') return;

        const loc = await Location.getCurrentPositionAsync({
          accuracy: hasActiveNav ? Location.Accuracy.High : Location.Accuracy.Balanced,
        });
        if (isCancelled) return;

        acceptAndDispatchLocation(
          loc.coords.latitude,
          loc.coords.longitude,
          loc.coords.heading,
          loc.coords.speed,
          loc.coords.accuracy,
          true
        );

        const sub = await Location.watchPositionAsync(
          hasActiveNav
            ? {
                accuracy: Location.Accuracy.BestForNavigation,
                timeInterval: 3000,
                distanceInterval: 8,
              }
            : {
                accuracy: Location.Accuracy.Balanced,
                timeInterval: 8000,
                distanceInterval: 15,
              },
          (newLoc) => {
            acceptAndDispatchLocation(
              newLoc.coords.latitude,
              newLoc.coords.longitude,
              newLoc.coords.heading,
              newLoc.coords.speed,
              newLoc.coords.accuracy,
              false
            );
          }
        );

        if (isCancelled) {
          sub.remove();
        } else {
          watcher = sub;
        }
      } catch {
        // Fallback or permission denial handled gracefully
      }
    };

    startGpsWatch();

    return () => {
      isCancelled = true;
      if (watcher) watcher.remove();
    };
  }, [isOnline, hasActiveNav, updateLocation]);

  // Destination coords memoized
  const dest = useMemo(() => {
    if (!activeTrip) return null;
    const isToStore = activeTrip.status === 'ACCEPTED' || activeTrip.status === 'ARRIVED_AT_STORE';
    if (isToStore) {
      const rest = activeTrip.restaurant;
      const rawLat = rest?.latitude ?? (activeTrip as any).restaurant_latitude;
      const rawLon = rest?.longitude ?? (activeTrip as any).restaurant_longitude;
      const name = rest?.name ?? (activeTrip as any).restaurant_name ?? 'المطعم';

      const lat = rawLat !== undefined && rawLat !== null ? Number(rawLat) : null;
      const lon = rawLon !== undefined && rawLon !== null ? Number(rawLon) : null;

      if (lat === null || lon === null || isNaN(lat) || isNaN(lon)) return null;

      return {
        lat,
        lon,
        name,
        type: 'RESTAURANT' as const,
      };
    } else {
      const addr = activeTrip.delivery_address;
      const cust = activeTrip.customer;
      const rawLat = addr?.latitude ?? (activeTrip as any).delivery_address_latitude;
      const rawLon = addr?.longitude ?? (activeTrip as any).delivery_address_longitude;
      const custName = cust
        ? `${cust.first_name || ''} ${cust.last_name || ''}`.trim()
        : ((activeTrip as any).customer_name ?? 'العميل');

      const lat = rawLat !== undefined && rawLat !== null ? Number(rawLat) : null;
      const lon = rawLon !== undefined && rawLon !== null ? Number(rawLon) : null;

      if (lat === null || lon === null || isNaN(lat) || isNaN(lon)) return null;

      return {
        lat,
        lon,
        name: custName || 'العميل',
        type: 'CUSTOMER' as const,
      };
    }
  }, [
    activeTrip?.id,
    activeTrip?.status,
    activeTrip?.restaurant?.latitude,
    activeTrip?.restaurant?.longitude,
    activeTrip?.restaurant?.name,
    activeTrip?.delivery_address?.latitude,
    activeTrip?.delivery_address?.longitude,
    activeTrip?.customer?.first_name,
    activeTrip?.customer?.last_name,
  ]);

  // Memoized DriverMap locations
  const mapDestinationLocation = useMemo(() => {
    if (isSettlementMode && settlementRoute?.stops[0]?.latitude && settlementRoute?.stops[0]?.longitude) {
      return {
        latitude: settlementRoute.stops[0].latitude,
        longitude: settlementRoute.stops[0].longitude,
      };
    }
    if (!activeTrip && activeReturn) {
      if (returnRoute?.destination) {
        return {
          latitude: returnRoute.destination.latitude,
          longitude: returnRoute.destination.longitude,
        };
      }
      if (
        activeReturn.status === 'ASSIGNED' &&
        activeReturn.customer_latitude != null &&
        activeReturn.customer_longitude != null
      ) {
        return {
          latitude: activeReturn.customer_latitude,
          longitude: activeReturn.customer_longitude,
        };
      }
      if (
        activeReturn.status === 'PICKED_UP_FROM_CUSTOMER' &&
        activeReturn.restaurant_latitude != null &&
        activeReturn.restaurant_longitude != null
      ) {
        return {
          latitude: activeReturn.restaurant_latitude,
          longitude: activeReturn.restaurant_longitude,
        };
      }
    }
    return dest ? { latitude: dest.lat, longitude: dest.lon } : null;
  }, [
    isSettlementMode,
    settlementRoute?.stops,
    activeTrip,
    activeReturn,
    returnRoute?.destination,
    dest?.lat,
    dest?.lon,
  ]);

  const mapRestaurantLocation = useMemo(() => {
    if (
      !activeTrip &&
      activeReturn &&
      activeReturn.restaurant_latitude != null &&
      activeReturn.restaurant_longitude != null
    ) {
      return {
        latitude: activeReturn.restaurant_latitude,
        longitude: activeReturn.restaurant_longitude,
      };
    }
    if (!activeTrip) return null;
    const rawLat = activeTrip.restaurant?.latitude ?? (activeTrip as any).restaurant_latitude;
    const rawLon = activeTrip.restaurant?.longitude ?? (activeTrip as any).restaurant_longitude;
    const lat = rawLat !== undefined && rawLat !== null ? Number(rawLat) : null;
    const lon = rawLon !== undefined && rawLon !== null ? Number(rawLon) : null;
    if (lat === null || lon === null || isNaN(lat) || isNaN(lon)) return null;
    return { latitude: lat, longitude: lon };
  }, [
    activeTrip?.id,
    activeTrip?.restaurant?.latitude,
    activeTrip?.restaurant?.longitude,
    activeReturn?.id,
    activeReturn?.restaurant_latitude,
    activeReturn?.restaurant_longitude,
  ]);

  const mapCustomerLocation = useMemo(() => {
    if (
      !activeTrip &&
      activeReturn &&
      activeReturn.customer_latitude != null &&
      activeReturn.customer_longitude != null
    ) {
      return {
        latitude: activeReturn.customer_latitude,
        longitude: activeReturn.customer_longitude,
      };
    }
    if (!activeTrip) return null;
    const rawLat =
      activeTrip.delivery_address?.latitude ?? (activeTrip as any).delivery_address_latitude;
    const rawLon =
      activeTrip.delivery_address?.longitude ?? (activeTrip as any).delivery_address_longitude;
    const lat = rawLat !== undefined && rawLat !== null ? Number(rawLat) : null;
    const lon = rawLon !== undefined && rawLon !== null ? Number(rawLon) : null;
    if (lat === null || lon === null || isNaN(lat) || isNaN(lon)) return null;
    return { latitude: lat, longitude: lon };
  }, [
    activeTrip?.id,
    activeTrip?.delivery_address?.latitude,
    activeTrip?.delivery_address?.longitude,
    activeReturn?.id,
    activeReturn?.customer_latitude,
    activeReturn?.customer_longitude,
  ]);

  const mapTeamMembers = useMemo(() => {
    if (!activeTrip) return [];
    const members: Array<{
      id: string;
      name: string;
      role: 'LEADER' | 'ASSISTANT';
      latitude: number;
      longitude: number;
      heading?: number;
      speed?: number;
    }> = [];
    if (
      activeTrip.team_role === 'ASSISTANT' &&
      activeTrip.leader?.latitude &&
      activeTrip.leader?.longitude
    ) {
      members.push({
        id: activeTrip.leader.id,
        name: activeTrip.leader.name,
        role: 'LEADER',
        latitude: activeTrip.leader.latitude,
        longitude: activeTrip.leader.longitude,
        heading: activeTrip.leader.heading || 0,
        speed: activeTrip.leader.speed || 0,
      });
    }
    (activeTrip.assistants || []).forEach((a) => {
      if (String(a.driver_id) === String(userId || '')) return;
      if (a.latitude && a.longitude) {
        members.push({
          id: a.driver_id,
          name: a.name,
          role: 'ASSISTANT',
          latitude: a.latitude,
          longitude: a.longitude,
          heading: a.heading || 0,
          speed: a.speed || 0,
        });
      }
    });
    return members;
  }, [activeTrip?.team_role, activeTrip?.leader, activeTrip?.assistants, userId]);

  const gpsRouteSyncedKeyRef = useRef<string>('');
  const offRouteCountRef = useRef<number>(0);
  const offRouteSinceRef = useRef<number | null>(null);
  const lastRerouteAtRef = useRef<number>(0);

  // Whenever active trip id or status changes, ensure up-to-date route is fetched (skip redundant calls when cached/offline)
  useEffect(() => {
    if (!activeTrip?.id) return;
    const expectedPhase =
      activeTrip.status === 'ACCEPTED' || activeTrip.status === 'ARRIVED_AT_STORE'
        ? 'RESTAURANT'
        : 'CUSTOMER';
    const existingRoute = useTripStore.getState().currentRoute;
    const hasMatchingRoute = Boolean(
      existingRoute &&
        existingRoute.polyline &&
        existingRoute.polyline.trim().length > 0 &&
        existingRoute.phase === expectedPhase
    );
    if (isOfflineRef.current && hasMatchingRoute) {
      return;
    }
    gpsRouteSyncedKeyRef.current = '';
    useTripStore
      .getState()
      .fetchRoute(
        activeTrip.id,
        coordsRef.current.lat ?? undefined,
        coordsRef.current.lng ?? undefined,
        false
      );
  }, [activeTrip?.id, activeTrip?.status]);

  // Re-fetch route once when real GPS arrives if initial route used stale/fallback origin (>150m away)
  useEffect(() => {
    if (isOffline || !activeTrip?.id || lastLatitude == null || lastLongitude == null) return;
    if (!currentRoute?.origin?.latitude || !currentRoute?.origin?.longitude) return;
    const syncKey = `${activeTrip.id}:${activeTrip.status}`;
    if (gpsRouteSyncedKeyRef.current === syncKey) return;

    const dLat = (lastLatitude - Number(currentRoute.origin.latitude)) * 111.32;
    const dLng =
      (lastLongitude - Number(currentRoute.origin.longitude)) *
      111.32 *
      Math.cos((lastLatitude * Math.PI) / 180);
    const distKm = Math.sqrt(dLat * dLat + dLng * dLng);

    if (distKm > 0.15) {
      gpsRouteSyncedKeyRef.current = syncKey;
      lastRerouteAtRef.current = Date.now();
      useTripStore.getState().fetchRoute(activeTrip.id, lastLatitude, lastLongitude, true);
    }
  }, [
    isOffline,
    activeTrip?.id,
    activeTrip?.status,
    lastLatitude,
    lastLongitude,
    currentRoute?.origin?.latitude,
    currentRoute?.origin?.longitude,
  ]);

  // Robust driver location resolution memoized (never manufacture fake offset next to restaurant)
  const resolvedDriverLoc = useMemo(() => {
    if (lastLatitude !== null && lastLongitude !== null) {
      return {
        latitude: lastLatitude,
        longitude: lastLongitude,
        heading: lastHeading,
        speed: lastSpeed,
      };
    }
    if (currentRoute?.origin?.latitude && currentRoute?.origin?.longitude) {
      return {
        latitude: Number(currentRoute.origin.latitude),
        longitude: Number(currentRoute.origin.longitude),
        heading: lastHeading,
        speed: lastSpeed,
      };
    }
    return null;
  }, [
    lastLatitude,
    lastLongitude,
    lastHeading,
    lastSpeed,
    currentRoute?.origin?.latitude,
    currentRoute?.origin?.longitude,
  ]);

  // Auto re-routing callback (reads latest GPS from coordsRef so reference stays stable)
  const handleRerouteNeeded = useCallback(() => {
    if (activeTrip?.id) {
      useTripStore
        .getState()
        .fetchRoute(
          activeTrip.id,
          coordsRef.current.lat ?? undefined,
          coordsRef.current.lng ?? undefined,
          true
        );
    }
  }, [activeTrip?.id]);

  const handleToggleTripCard = useCallback(() => {
    if (activeTrip) setIsTripCardOpen((prev) => !prev);
    else if (activeReturn) setIsReturnCardOpen((prev) => !prev);
  }, [activeTrip, activeReturn]);

  const activePolyline = isSettlementMode
    ? settlementRoute?.polyline
    : !activeTrip && activeReturn
    ? returnRoute?.polyline
    : currentRoute?.polyline;

  const decodedRouteCoords = useMemo<[number, number][]>(() => {
    if (!activePolyline || !activePolyline.trim()) return [];
    try {
      return polyline.decode(activePolyline) as [number, number][];
    } catch {
      return [];
    }
  }, [activePolyline]);

  // Reset off-route tracking whenever the active route or trip changes
  useEffect(() => {
    offRouteCountRef.current = 0;
    offRouteSinceRef.current = null;
  }, [activeTrip?.id, activeTrip?.status, activeReturn?.id, isSettlementMode, activePolyline]);

  // Smart 100m Off-Route Rerouting:
  // Re-requests route ONLY when online AND driver deviates >100m from drawn polyline
  // for 2 consecutive GPS readings (or >=5s), rate-limited by a 20-second cooldown.
  useEffect(() => {
    if (
      isOffline ||
      !hasActiveNav ||
      lastLatitude == null ||
      lastLongitude == null ||
      decodedRouteCoords.length < 2
    ) {
      return;
    }

    const distMeters = computeDistanceToPolylineMeters(
      decodedRouteCoords,
      lastLatitude,
      lastLongitude
    );

    if (distMeters > 100) {
      offRouteCountRef.current += 1;
      const now = Date.now();
      if (offRouteSinceRef.current === null) {
        offRouteSinceRef.current = now;
      }
      const offDurationMs = now - offRouteSinceRef.current;
      const cooldownPassed = now - lastRerouteAtRef.current >= 20_000;

      if ((offRouteCountRef.current >= 2 || offDurationMs >= 5000) && cooldownPassed) {
        lastRerouteAtRef.current = now;
        offRouteCountRef.current = 0;
        offRouteSinceRef.current = null;

        if (activeTrip?.id) {
          void useTripStore.getState().fetchRoute(activeTrip.id, lastLatitude, lastLongitude, true);
        } else if (activeReturn?.id) {
          void fetchReturnRoute(activeReturn.id, activeReturn.status);
        } else if (isSettlementMode) {
          void loadSettlementRoute(false, { lat: lastLatitude, lng: lastLongitude });
        }
      }
    } else {
      offRouteCountRef.current = 0;
      offRouteSinceRef.current = null;
    }
  }, [
    isOffline,
    hasActiveNav,
    lastLatitude,
    lastLongitude,
    decodedRouteCoords,
    activeTrip?.id,
    activeReturn?.id,
    activeReturn?.status,
    isSettlementMode,
    fetchReturnRoute,
    loadSettlementRoute,
  ]);

  const settlementMapStops = useMemo(() => {
    if (!isSettlementMode || !settlementRoute) return [];
    const backendDone = (settlementRoute.settled_stops || []).map((s) => ({
      ...s,
      stop_order: s.stop_order || 0,
      settled: true,
    }));
    const localDone = settledStopsHistory
      .filter((s) => !backendDone.some((b) => b.restaurant_id === s.restaurant_id))
      .map((s) => ({ ...s, settled: true }));
    const pending = (settlementRoute.stops || []).map((s) => ({ ...s, settled: false }));
    return [...backendDone, ...localDone, ...pending];
  }, [isSettlementMode, settlementRoute, settledStopsHistory]);

  const routeProgress = useMemo(() => {
    if (isSettlementMode) {
      return {
        coveredCoords: [] as [number, number][],
        remainingCoords: decodedRouteCoords,
        coveredKm: 0,
        remainingKm: settlementRoute?.total_distance_km || 0,
        totalKm: settlementRoute?.total_distance_km || 0,
        progressPct: 0,
      };
    }
    return computeRouteProgress(
      decodedRouteCoords,
      resolvedDriverLoc?.latitude,
      resolvedDriverLoc?.longitude
    );
  }, [
    isSettlementMode,
    settlementRoute?.total_distance_km,
    decodedRouteCoords,
    resolvedDriverLoc?.latitude,
    resolvedDriverLoc?.longitude,
  ]);

  const activeStoreLogoUrl = normalizeMediaUrl(
    activeTrip?.restaurant?.logo || (activeTrip as any)?.restaurant_logo
  );

  const statusColor =
    status === 'ONLINE' ? colors.success : status === 'BREAK' ? colors.warning : colors.danger;
  const statusLabel =
    status === 'ONLINE' ? 'متصل' : status === 'BREAK' ? 'استراحة' : 'غير متصل';

  const hasFloatingSettlementBtn =
    !activeTrip && !isSettlementMode && parseFloat(String(analytics?.cash_in_hand || '0')) > 0;

  const formattedEta =
    typeof currentRoute?.duration_minutes === 'number' && currentRoute.duration_minutes > 0
      ? `${Math.round(currentRoute.duration_minutes)} د`
      : '—';
  const formattedFallbackDist =
    typeof currentRoute?.distance_km === 'number' && currentRoute.distance_km > 0
      ? formatDistanceKm(currentRoute.distance_km)
      : '—';

  const handleCloseDrawer = useCallback(() => {
    setIsTripCardOpen(false);
    setIsReturnCardOpen(false);
    setIsSettlementCardOpen(false);
  }, []);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Unified Top Header — Full-Screen Map Navigation (A2: Trips, Wallet, Notifications, Settings/Status) */}
      <View
        style={[
          styles.headerWrapper,
          Shadows.soft,
          {
            backgroundColor: colors.card,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={styles.header}>
          {/* Right Side (RTL): Active Trip Store Logo + Destination OR Driver Name + Live Status */}
          <View style={styles.headerRightCol}>
            {activeTrip && (
              <View
                style={[
                  styles.headerDestIcon,
                  {
                    backgroundColor:
                      dest?.type === 'RESTAURANT' ? colors.primaryLight : colors.successLight,
                    borderColor: colors.border,
                  },
                ]}
              >
                {dest?.type === 'RESTAURANT' ? (
                  activeStoreLogoUrl ? (
                    <Image
                      source={{ uri: activeStoreLogoUrl }}
                      style={styles.headerStoreLogo}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Store size={17} color={colors.primary} />
                  )
                ) : (
                  <MapPin size={17} color={colors.success} />
                )}
              </View>
            )}
            <View style={styles.driverInfo}>
              {activeTrip ? (
                <Text
                  style={[styles.greeting, { color: colors.textSecondary, fontFamily: Fonts.regular }]}
                  numberOfLines={1}
                >
                  {`${dest?.type === 'RESTAURANT' ? 'إلى المطعم' : 'إلى العميل'} · #${activeTrip.order_number || ''}`}
                </Text>
              ) : (
                <TouchableOpacity
                  onPress={() => router.push('/(tabs)/settings')}
                  activeOpacity={0.75}
                  hitSlop={6}
                  style={styles.inlineStatusRow}
                  accessibilityLabel="تغيير حالة العمل"
                >
                  <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                  <Text
                    style={[styles.greeting, { color: statusColor, fontFamily: Fonts.bold }]}
                    numberOfLines={1}
                  >
                    {statusLabel}
                  </Text>
                </TouchableOpacity>
              )}
              <Text
                style={[styles.driverName, { color: colors.text, fontFamily: Fonts.bold }]}
                numberOfLines={1}
              >
                {activeTrip
                  ? dest?.name || (dest?.type === 'RESTAURANT' ? 'المطعم' : 'العميل')
                  : `كابتن ${userFirstName || 'السائق'}`}
              </Text>
            </View>
          </View>

          {/* Left Side (RTL): Crisp 44x44 Header Controls (Notifications & Settings) */}
          <View style={styles.headerLeftControls}>
            {/* Notifications (Single Clean Badge — NO double red dot) */}
            <TouchableOpacity
              onPress={() => router.push('/notifications' as any)}
              activeOpacity={0.8}
              style={[styles.headerIconBtn, { backgroundColor: colors.surface }]}
              accessibilityLabel="الإشعارات"
            >
              <DriverBellSvg size={20} color={colors.text} hasUnread={false} />
              {unreadNotificationCount > 0 && (
                <View style={[styles.bellBadge, { backgroundColor: colors.danger }]}>
                  <Text
                    style={[
                      styles.bellBadgeText,
                      { color: colors.white, fontFamily: Fonts.bold },
                    ]}
                  >
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            {/* Settings & Live Status Indicator */}
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/settings')}
              activeOpacity={0.8}
              style={[styles.headerIconBtn, { backgroundColor: colors.surface }]}
              accessibilityLabel="الإعدادات وحالة العمل"
            >
              <DriverSettingsSvg size={20} color={colors.text} />
              <View
                style={[
                  styles.settingsStatusDot,
                  { backgroundColor: statusColor, borderColor: colors.card },
                ]}
              />
            </TouchableOpacity>
          </View>
        </View>

        {!activeTrip && isSettlementMode && settlementRoute && (
          <View
            style={[
              styles.headerTripRow,
              { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
            ]}
          >
            {routeProgress.totalKm > 0 && (
              <View style={[styles.headerProgressTrack, { backgroundColor: colors.surface }]}>
                <View
                  style={[
                    styles.headerProgressFill,
                    {
                      backgroundColor: colors.custody,
                      width: `${Math.min(100, Math.max(4, routeProgress.progressPct))}%`,
                    },
                  ]}
                />
              </View>
            )}
            <View style={styles.headerStatsRow}>
              <View style={styles.headerStatItem}>
                <Clock size={13} color={colors.custody} />
                <Text style={[styles.headerStatText, { color: colors.text, fontFamily: Fonts.bold }]}>
                  ~{settlementRoute.duration_mins} د
                </Text>
              </View>
              <View style={[styles.headerStatItem, { flex: 1 }]}>
                <Store size={13} color={colors.custody} />
                <Text
                  style={[styles.headerStatText, { color: colors.text, fontFamily: Fonts.bold, flex: 1, textAlign: 'right' }]}
                  numberOfLines={1}
                >
                  تخليص العهد ({settlementRoute.stops_count} متاجر) ·{' '}
                  {formatDistanceKm(settlementRoute.total_distance_km)} ·{' '}
                  {formatEGP(settlementRoute.cash_in_hand)}
                </Text>
              </View>
            </View>
          </View>
        )}

        {activeTrip && (
          <View
            style={[
              styles.headerTripRow,
              { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
            ]}
          >
            {activeTrips.length > 1 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {activeTrips.map((stop, idx) => {
                  const isCurrent = stop.id === activeTrip.id;
                  return (
                    <View
                      key={stop.id}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: isCurrent ? colors.primary : colors.border,
                        backgroundColor: isCurrent ? colors.primary : colors.surface,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontFamily: Fonts.bold,
                          color: isCurrent ? colors.white : colors.text,
                        }}
                        numberOfLines={1}
                      >
                        {`${idx + 1}/${activeTrips.length} • #${stop.order_number.slice(-5)} · ${stop.restaurant_name}`}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}
            {routeProgress.totalKm > 0 && (
              <View style={[styles.headerProgressTrack, { backgroundColor: colors.surface }]}>
                <View
                  style={[
                    styles.headerProgressFill,
                    {
                      backgroundColor:
                        dest?.type === 'RESTAURANT' ? colors.primary : colors.success,
                      width: `${routeProgress.progressPct}%`,
                    },
                  ]}
                />
              </View>
            )}
            <View style={styles.headerStatsRow}>
              <View style={styles.headerStatItem}>
                <Clock size={13} color={colors.primary} />
                <Text style={[styles.headerStatText, { color: colors.text, fontFamily: Fonts.bold }]}>
                  {formattedEta}
                </Text>
              </View>
              <View style={[styles.headerStatItem, { flex: 1 }]}>
                <Route size={13} color={colors.secondary} />
                <Text
                  style={[styles.headerStatText, { color: colors.text, fontFamily: Fonts.bold }]}
                  numberOfLines={1}
                >
                  {routeProgress.totalKm > 0
                    ? `انقطع ${formatDistanceKm(routeProgress.coveredKm)} (${routeProgress.progressPct}%) · متبقي ${formatDistanceKm(routeProgress.remainingKm)}`
                    : formattedFallbackDist}
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleRerouteNeeded}
                hitSlop={8}
                activeOpacity={0.75}
                style={[styles.routeRefreshChip, { backgroundColor: colors.surface }]}
                accessibilityLabel="تحديث المسار"
              >
                <RefreshCw size={14} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {/* Full-Screen Map (with Side Drawer) OR Inline Full-Page Trip Screen when Map is disabled */}
      <View style={styles.mapFullContainer}>
        {isOffline && hasActiveNav && !activeTrip ? (
          <View pointerEvents="none" style={styles.offlineNavPillWrap}>
            <View style={styles.offlineNavPill}>
              <WifiOff size={14} color="#92400E" />
              <Text style={[styles.offlineNavPillText, { fontFamily: Fonts.bold }]}>
                انقطاع مؤقت للإنترنت — الملاحة مستمرة على آخر مسار محفوظ
              </Text>
            </View>
          </View>
        ) : null}
        {showInAppMap ? (
          <>
            <DriverMap
              driverLocation={resolvedDriverLoc}
              onRequestLiveGps={requestLiveGps}
              destinationLocation={mapDestinationLocation}
              destinationName={
                isSettlementMode && settlementRoute?.stops[0]?.restaurant_name
                  ? settlementRoute.stops[0].restaurant_name
                  : !activeTrip && activeReturn && returnRoute?.destination
                    ? returnRoute.destination.name
                    : !activeTrip && activeReturn
                      ? activeReturn.status === 'ASSIGNED'
                        ? activeReturn.customer_name
                        : activeReturn.restaurant_name
                      : dest?.name
              }
              destinationType={
                isSettlementMode
                  ? 'RESTAURANT'
                  : !activeTrip && activeReturn && returnRoute?.destination
                    ? returnRoute.destination.type
                    : !activeTrip && activeReturn
                      ? activeReturn.status === 'ASSIGNED'
                        ? 'CUSTOMER'
                        : 'RESTAURANT'
                      : dest?.type
              }
              restaurantLocation={mapRestaurantLocation}
              restaurantName={
                !activeTrip && activeReturn
                  ? activeReturn.restaurant_name
                  : activeTrip?.restaurant?.name || (activeTrip as any)?.restaurant_name
              }
              customerLocation={mapCustomerLocation}
              customerName={
                !activeTrip && activeReturn
                  ? activeReturn.customer_name
                  : activeTrip?.customer
                    ? `${activeTrip.customer.first_name || ''} ${activeTrip.customer.last_name || ''}`.trim()
                    : (activeTrip as any)?.customer_name
              }
              settlementStops={settlementMapStops}
              teamMembers={mapTeamMembers}
              routePolyline={activePolyline}
              decodedRouteCoords={decodedRouteCoords}
              routeProgress={routeProgress}
              distanceKm={
                isSettlementMode
                  ? settlementRoute?.total_distance_km
                  : !activeTrip && activeReturn
                    ? returnRoute?.distance_km
                    : currentRoute?.distance_km
              }
              durationMins={
                isSettlementMode
                  ? settlementRoute?.duration_mins
                  : !activeTrip && activeReturn
                    ? returnRoute?.duration_mins
                    : currentRoute?.duration_minutes
              }
              steps={!activeTrip && activeReturn ? returnRoute?.steps : currentRoute?.steps}
              onRerouteNeeded={handleRerouteNeeded}
              hasActiveTrip={
                !!activeTrip || (isSettlementMode && !!settlementRoute?.polyline) || !!activeReturn
              }
              isTripCardOpen={isTripCardOpen || isReturnCardOpen}
              onToggleTripCard={handleToggleTripCard}
              bottomOffset={hasFloatingSettlementBtn ? 86 : 24}
            />

            {showExternalNavBtn && mapDestinationLocation && !hasFloatingSettlementBtn && (activeTrip || activeReturn || isSettlementMode) ? (
              <TouchableOpacity
                onPress={() =>
                  openExternalNavigation(
                    mapDestinationLocation.latitude,
                    mapDestinationLocation.longitude,
                    dest?.name ||
                      settlementRoute?.stops[0]?.restaurant_name ||
                      activeReturn?.restaurant_name ||
                      'الوجهة',
                    resolvedNavApp
                  )
                }
                activeOpacity={0.88}
                style={[styles.floatingExternalNavBtn, Shadows.floating, { backgroundColor: '#1A73E8' }]}
                accessibilityLabel="فتح في تطبيق الملاحة الخارجي"
              >
                <ExternalLink size={15} color="#FFFFFF" />
                <Text style={[styles.floatingExternalNavText, { fontFamily: Fonts.bold }]}>
                  {resolvedNavApp === 'waze' ? 'Waze' : resolvedNavApp === 'apple' ? 'Apple Maps' : 'خرائط Google'}
                </Text>
              </TouchableOpacity>
            ) : null}

            {hasFloatingSettlementBtn && (
              <TouchableOpacity
                onPress={() => loadSettlementRoute(true)}
                activeOpacity={0.85}
                style={[
                  styles.floatingSettlementBtn,
                  Shadows.floating,
                  { backgroundColor: colors.custody },
                ]}
                accessibilityLabel="بدء رحلة تخليص العهد"
              >
                <Store size={16} color={colors.white} />
                <Text style={[styles.floatingSettlementText, { color: colors.white, fontFamily: Fonts.bold }]}>
                  تخليص العهد ({formatEGP(analytics?.cash_in_hand)})
                </Text>
              </TouchableOpacity>
            )}

            {isSettlementMode && settlementRoute && !isSettlementCardOpen && !activeTrip && (
              <TouchableOpacity
                onPress={() => setIsSettlementCardOpen(true)}
                activeOpacity={0.85}
                style={[styles.floatingOrderBtn, Shadows.floating, { backgroundColor: colors.custody }]}
                accessibilityLabel="فتح تفاصيل رحلة تخليص العهد"
              >
                <Store size={22} color={colors.white} />
              </TouchableOpacity>
            )}

            {activeTrip && !isTripCardOpen && (
              <TouchableOpacity
                onPress={() => setIsTripCardOpen((prev) => !prev)}
                activeOpacity={0.85}
                style={[styles.floatingOrderBtn, Shadows.floating, { backgroundColor: colors.primary }]}
                accessibilityLabel="فتح تفاصيل الطلب"
              >
                <Package size={22} color={colors.white} />
              </TouchableOpacity>
            )}

            {!activeTrip && !isSettlementMode && activeReturn && !isReturnCardOpen && (
              <TouchableOpacity
                onPress={() => setIsReturnCardOpen(true)}
                activeOpacity={0.85}
                style={[styles.floatingOrderBtn, Shadows.floating, { backgroundColor: colors.custody }]}
                accessibilityLabel="فتح تفاصيل رحلة الإرجاع"
              >
                <RotateCcw size={22} color={colors.white} />
              </TouchableOpacity>
            )}
          </>
        ) : activeTrip ? (
          <View style={{ flex: 1, backgroundColor: colors.card }}>
            <ActiveTripCard trip={activeTrip} fullPage driverLocation={resolvedDriverLoc} />
          </View>
        ) : !isSettlementMode && activeReturn ? (
          <View style={{ flex: 1, backgroundColor: colors.card }}>
            <ActiveReturnCard
              task={activeReturn}
              onRefresh={fetchReturns}
              onCompleted={async () => {
                setIsReturnCardOpen(false);
                await Promise.all([fetchReturns(), syncStatus()]);
              }}
            />
          </View>
        ) : isSettlementMode && settlementRoute ? (
          <View style={{ flex: 1, backgroundColor: colors.card }}>
            <SettlementRouteCard
              routeData={settlementRoute}
              onStopSettled={(stop) => {
                setSettledStopsHistory((prev) =>
                  prev.some((p) => p.restaurant_id === stop.restaurant_id) ? prev : [...prev, stop]
                );
              }}
              onRefreshRoute={async (settledStop) => {
                const origin =
                  settledStop?.latitude && settledStop?.longitude
                    ? { lat: Number(settledStop.latitude), lng: Number(settledStop.longitude) }
                    : undefined;
                await Promise.all([
                  loadSettlementRoute(false, origin),
                  useTripStore.getState().fetchAnalytics(),
                ]);
              }}
              onAllSettled={() => {
                setIsSettlementMode(false);
                setIsSettlementCardOpen(false);
                setSettlementRoute(null);
                setSettledStopsHistory([]);
                syncStatus();
              }}
              onExitMode={() => {
                setIsSettlementMode(false);
                setIsSettlementCardOpen(false);
                setSettledStopsHistory([]);
              }}
            />
          </View>
        ) : (
          <View style={[styles.mapDisabledWrap, { backgroundColor: colors.background }]}>
            <View style={[styles.mapDisabledCard, Shadows.soft, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.mapDisabledIcon, { backgroundColor: isOnline ? colors.successLight : colors.surface }]}>
                <Package size={28} color={isOnline ? colors.success : colors.textSecondary} />
              </View>
              <Text style={[styles.mapDisabledTitle, { color: isShiftLocked ? '#991B1B' : colors.text, fontFamily: Fonts.bold }]}>
                {isShiftLocked
                  ? 'تم قفل ورديتك لباقي اليوم'
                  : isOnline
                  ? 'أنت متصل وجاهز لاستقبال الطلبات'
                  : 'أنت غير متصل حالياً'}
              </Text>
              <Text style={[styles.mapDisabledSub, { color: isShiftLocked ? '#7F1D1D' : colors.textSecondary, fontFamily: Fonts.regular }]}>
                {isShiftLocked
                  ? `السبب: ${shiftLockReason || 'قرار إداري'}\nيُعاد الفتح تلقائياً الساعة 12:00 منتصف الليل بتوقيت القاهرة${shiftLockedUntil ? '' : ''}.`
                  : isOnline
                  ? 'فور قبول طلب جديد ستظهر لك هنا كامل تفاصيله وأزرار الاتصال والملاحة الخارجية.'
                  : 'فعّل حالة الاتصال من الإعدادات لبدء استقبال طلبات التوصيل.'}
              </Text>
              <View style={{ width: '100%', flexDirection: 'row-reverse', justifyContent: 'space-around', paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
                <View style={{ alignItems: 'center', gap: 2 }}>
                  <Text style={{ fontSize: 11, color: colors.textSecondary, fontFamily: Fonts.regular }}>الكاش بيدك</Text>
                  <Text style={{ fontSize: 14, color: colors.text, fontFamily: Fonts.bold }}>{formatEGP(analytics?.cash_in_hand)}</Text>
                </View>
                <View style={{ alignItems: 'center', gap: 2 }}>
                  <Text style={{ fontSize: 11, color: colors.textSecondary, fontFamily: Fonts.regular }}>حالة الوردية</Text>
                  <Text style={{ fontSize: 14, color: statusColor, fontFamily: Fonts.bold }}>{statusLabel}</Text>
                </View>
              </View>
              {hasFloatingSettlementBtn ? (
                <TouchableOpacity
                  onPress={() => loadSettlementRoute(true)}
                  activeOpacity={0.85}
                  style={[styles.externalNavPrimaryBtn, { backgroundColor: colors.custody }]}
                >
                  <Store size={16} color={colors.white} />
                  <Text style={[styles.externalNavPrimaryText, { fontFamily: Fonts.bold }]}>
                    بدء تخليص العهد ({formatEGP(analytics?.cash_in_hand)})
                  </Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => router.push('/(tabs)/settings')}
                activeOpacity={0.85}
                style={[styles.externalNavPrimaryBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.externalNavPrimaryText, { fontFamily: Fonts.bold }]}>
                  إعدادات الوردية والملاحة
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {/* Side Drawer Modal ONLY when in-app map is enabled */}
      {showInAppMap ? (
        <Modal
          visible={
            (!!activeTrip && isTripCardOpen) ||
            (!activeTrip && !isSettlementMode && !!activeReturn && isReturnCardOpen) ||
            (isSettlementMode && !!settlementRoute && isSettlementCardOpen && !activeTrip)
          }
          transparent
          animationType="fade"
          onRequestClose={handleCloseDrawer}
        >
          <View style={[styles.drawerOverlay, { backgroundColor: colors.overlay }]}>
            <Pressable style={styles.drawerBackdrop} onPress={handleCloseDrawer} />
            <SafeAreaView
              edges={['top', 'bottom']}
              style={[styles.sideDrawer, { backgroundColor: colors.card }]}
            >
              {activeTrip ? (
                <ActiveTripCard trip={activeTrip} onClose={() => setIsTripCardOpen(false)} />
              ) : !isSettlementMode && activeReturn ? (
                <ActiveReturnCard
                  task={activeReturn}
                  onRefresh={fetchReturns}
                  onCompleted={async () => {
                    setIsReturnCardOpen(false);
                    await Promise.all([fetchReturns(), syncStatus()]);
                  }}
                  onClose={() => setIsReturnCardOpen(false)}
                />
              ) : isSettlementMode && settlementRoute ? (
                <SettlementRouteCard
                  routeData={settlementRoute}
                  onStopSettled={(stop) => {
                    setSettledStopsHistory((prev) =>
                      prev.some((p) => p.restaurant_id === stop.restaurant_id) ? prev : [...prev, stop]
                    );
                  }}
                  onRefreshRoute={async (settledStop) => {
                    const origin =
                      settledStop?.latitude && settledStop?.longitude
                        ? { lat: Number(settledStop.latitude), lng: Number(settledStop.longitude) }
                        : undefined;
                    await Promise.all([
                      loadSettlementRoute(false, origin),
                      useTripStore.getState().fetchAnalytics(),
                    ]);
                  }}
                  onAllSettled={() => {
                    setIsSettlementMode(false);
                    setIsSettlementCardOpen(false);
                    setSettlementRoute(null);
                    setSettledStopsHistory([]);
                    syncStatus();
                  }}
                  onClose={() => setIsSettlementCardOpen(false)}
                  onExitMode={() => {
                    setIsSettlementMode(false);
                    setIsSettlementCardOpen(false);
                    setSettledStopsHistory([]);
                  }}
                />
              ) : null}
            </SafeAreaView>
          </View>
        </Modal>
      ) : null}

      {/* Incoming Offer Modal (Normal Trip or Return Trip) */}
      <TripOfferModal
        offer={incomingOffer}
        onAccept={async (tripId) => {
          const acceptedOffer = incomingOffer;
          await acceptTrip(tripId);
          if (autoOpenExternalNavOnAccept && showExternalNavBtn) {
            const rawLat =
              acceptedOffer?.restaurant?.latitude ?? (acceptedOffer as any)?.restaurant_latitude;
            const rawLon =
              acceptedOffer?.restaurant?.longitude ?? (acceptedOffer as any)?.restaurant_longitude;
            const lat = rawLat != null ? Number(rawLat) : NaN;
            const lon = rawLon != null ? Number(rawLon) : NaN;
            if (Number.isFinite(lat) && Number.isFinite(lon)) {
              openExternalNavigation(
                lat,
                lon,
                acceptedOffer?.restaurant?.name || (acceptedOffer as any)?.restaurant_name || 'المطعم',
                resolvedNavApp
              );
            }
          }
        }}
        onReject={async (tripId) => {
          await rejectTrip(tripId);
        }}
        returnOffer={offeredReturn}
        onAcceptReturn={acceptReturn}
        onRejectReturn={rejectReturn}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerWrapper: {
    zIndex: 40,
  },
  header: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: 8,
  },
  headerRightCol: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  headerDestIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  headerStoreLogo: {
    width: '100%',
    height: '100%',
  },
  driverInfo: {
    flex: 1,
    alignItems: 'flex-end',
    minWidth: 0,
  },
  inlineStatusRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  greeting: {
    fontSize: 11,
  },
  driverName: {
    fontSize: 15,
    marginTop: 1,
  },
  headerLeftControls: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  headerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: {
    fontSize: 9,
    lineHeight: 12,
  },
  settingsStatusDot: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  headerTripRow: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    gap: 6,
  },
  headerProgressTrack: {
    height: 3,
    width: '100%',
    borderRadius: 2,
    overflow: 'hidden',
  },
  headerProgressFill: {
    height: '100%',
    borderRadius: 2,
  },
  headerStatsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerStatItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  headerStatText: {
    fontSize: 12,
  },
  routeRefreshChip: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  mapFullContainer: {
    flex: 1,
    position: 'relative',
  },
  offlineNavPillWrap: {
    position: 'absolute',
    top: 10,
    left: 14,
    right: 14,
    zIndex: 60,
    alignItems: 'center',
  },
  offlineNavPill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
  },
  offlineNavPillText: {
    color: '#92400E',
    fontSize: 11,
  },
  floatingSettlementBtn: {
    position: 'absolute',
    bottom: 20,
    left: 16,
    zIndex: 40,
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: Radius.full,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  floatingSettlementText: {
    fontSize: 12,
  },
  floatingOrderBtn: {
    position: 'absolute',
    bottom: 24,
    right: 16,
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  floatingExternalNavBtn: {
    position: 'absolute',
    bottom: 80,
    left: 16,
    zIndex: 45,
    minHeight: 40,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: Radius.full,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  floatingExternalNavText: {
    color: '#FFFFFF',
    fontSize: 12,
  },
  mapDisabledWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  mapDisabledCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  mapDisabledIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapDisabledTitle: {
    fontSize: 15,
    textAlign: 'center',
  },
  mapDisabledSub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 20,
  },
  externalNavPrimaryBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1A73E8',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    width: '100%',
  },
  externalNavPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13,
  },
  drawerOverlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  drawerBackdrop: {
    flex: 1,
  },
  sideDrawer: {
    width: '86%',
    maxWidth: 380,
    height: '100%',
  },
});

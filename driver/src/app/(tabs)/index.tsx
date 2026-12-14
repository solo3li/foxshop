import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Platform, TouchableOpacity, Modal, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../../store/authStore';
import { useShiftStore } from '../../store/shiftStore';
import { useTripStore, DeliveryTrip } from '../../store/tripStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import polyline from '@mapbox/polyline';
import { DriverMap, computeRouteProgress } from '../../components/DriverMap';
import { TripOfferModal } from '../../components/TripOfferModal';
import { ActiveTripCard } from '../../components/ActiveTripCard';
import { ActiveReturnCard, DriverReturnTask } from '../../components/ActiveReturnCard';
import { SettlementRouteCard, SettlementRouteData, SettlementStop } from '../../components/SettlementRouteCard';
import { api } from '../../services/api';
import { DriverBellSvg } from '../../components/DriverNavIcons';
import { driverNotificationService } from '../../services/notificationService';
import { centrifugo } from '../../services/centrifugo';
import { ShieldAlert, Clock, Settings, Package, Store, MapPin, Route, RefreshCw, RotateCcw } from 'lucide-react-native';
import * as Location from 'expo-location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

export default function DriverHomeScreen() {
  const router = useRouter();
  const { colors, mode } = useThemeStore();
  const { user, isAuthenticated } = useAuthStore();
  const { isOnline, status, updateLocation, syncStatus, lastLatitude, lastLongitude, lastHeading } = useShiftStore();
  const {
    activeTrip,
    incomingOffer,
    currentRoute,
    fetchCurrentTrip,
    fetchAnalytics,
    analytics,
    setIncomingOffer,
    acceptTrip,
    rejectTrip,
    isLoading,
  } = useTripStore();

  const [routeStats, setRouteStats] = useState<{ distanceText?: string; durationText?: string } | null>(null);
  const [isTripCardOpen, setIsTripCardOpen] = useState(false);
  const [settlementRoute, setSettlementRoute] = useState<SettlementRouteData | null>(null);
  const [settledStopsHistory, setSettledStopsHistory] = useState<SettlementStop[]>([]);
  const [isSettlementMode, setIsSettlementMode] = useState(false);
  const [isSettlementCardOpen, setIsSettlementCardOpen] = useState(false);
  const [activeReturn, setActiveReturn] = useState<DriverReturnTask | null>(null);
  const [offeredReturn, setOfferedReturn] = useState<DriverReturnTask | null>(null);
  const [isReturnCardOpen, setIsReturnCardOpen] = useState(false);
  const [returnRoute, setReturnRoute] = useState<{
    polyline?: string;
    distance_km?: number;
    duration_mins?: number;
    steps?: any[];
    destination?: { latitude: number; longitude: number; name: string; type: 'CUSTOMER' | 'RESTAURANT' };
  } | null>(null);

  const fetchReturnRoute = useCallback(async (returnId: string) => {
    const res = await api.post<any>(`/api/v1/driver/returns/${returnId}/route/`, {
      origin_lat: lastLatitude ?? undefined,
      origin_lon: lastLongitude ?? undefined,
    });
    if (res.data) {
      setReturnRoute(res.data);
    }
  }, [lastLatitude, lastLongitude]);

  const fetchReturns = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await api.get<{ returns: DriverReturnTask[]; offered_returns?: DriverReturnTask[] }>('/api/v1/driver/returns/');
    if (res.data) {
      const nextActive = res.data.returns?.[0] || null;
      const nextOffered = res.data.offered_returns?.[0] || null;
      setActiveReturn(nextActive);
      setOfferedReturn(nextOffered);
      if (nextActive) {
        fetchReturnRoute(nextActive.id);
      } else {
        setReturnRoute(null);
        setIsReturnCardOpen(false);
      }
    }
  }, [isAuthenticated, fetchReturnRoute]);

  const acceptReturn = useCallback(async (returnId: string) => {
    const res = await api.post<{ return: DriverReturnTask }>(`/api/v1/driver/returns/${returnId}/accept/`, {});
    if (res.data?.return) {
      setOfferedReturn(null);
      setActiveReturn(res.data.return);
      setIsReturnCardOpen(true);
      await Promise.all([fetchReturnRoute(res.data.return.id), syncStatus()]);
    }
  }, [fetchReturnRoute, syncStatus]);

  const rejectReturn = useCallback(async (returnId: string) => {
    await api.post(`/api/v1/driver/returns/${returnId}/reject/`, {});
    setOfferedReturn(null);
  }, []);

  const loadSettlementRoute = useCallback(async (startMode = false, originOverride?: { lat: number; lng: number }) => {
    const lat = originOverride?.lat ?? lastLatitude ?? undefined;
    const lng = originOverride?.lng ?? lastLongitude ?? undefined;
    const body = { lat, lng };
    const qs = lat && lng ? `?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}` : '';
    const res = startMode
      ? await api.post<SettlementRouteData>('/api/v1/driver/settlement/route/', body)
      : await api.get<SettlementRouteData>(`/api/v1/driver/settlement/route/${qs}`);
    if (res.data) {
      setSettlementRoute(res.data);
      if (startMode || res.data.is_settling_custody || (res.data.ceiling_reached && res.data.stops_count > 0)) {
        setIsSettlementMode(res.data.stops_count > 0);
        if (startMode) syncStatus();
      }
    }
  }, [lastLatitude, lastLongitude, syncStatus]);

  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);

  // Keep screen awake during active delivery, return, or settlement navigation
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const shouldKeepAwake = !!(activeTrip || activeReturn || isSettlementMode);
    if (shouldKeepAwake) {
      activateKeepAwakeAsync('hatly_active_route').catch(() => {});
    } else {
      deactivateKeepAwake('hatly_active_route').catch(() => {});
    }
    return () => {
      deactivateKeepAwake('hatly_active_route').catch(() => {});
    };
  }, [activeTrip, activeReturn, isSettlementMode]);

  // Fetch initial unread notification count
  useEffect(() => {
    if (!isAuthenticated) return;
    driverNotificationService.getNotifications().then((res) => {
      if (res.data) {
        setUnreadNotificationCount(res.data.unread_count || 0);
      }
    });
  }, [isAuthenticated]);

  // Keep side card closed by default; driver opens it via floating button when needed

  // Active navigation maneuver step memoized
  const activeStep = useMemo(() => {
    if (!activeTrip || !currentRoute?.steps || currentRoute.steps.length === 0) return null;
    return currentRoute.steps[0];
  }, [activeTrip, currentRoute?.steps]);

  // Initial load
  useEffect(() => {
    if (!isAuthenticated) return;
    syncStatus();
    fetchCurrentTrip();
    fetchAnalytics();
    loadSettlementRoute(false);
    fetchReturns();
  }, [isAuthenticated]);

  // Subscribe to Centrifugo for realtime order & return pushes
  useEffect(() => {
    if (!user?.id) return;

    const channelName = `orders:driver_${user.id}`;
    const unsubscribe = centrifugo.subscribe(channelName, (data) => {
      if (data?.event === 'NEW_DELIVERY_OFFER' && data?.trip) {
        setIncomingOffer(data.trip);
      } else if (data?.event === 'TRIP_CANCELLED' || data?.event === 'TEAM_UPDATED' || data?.event === 'TRIP_UPDATED') {
        fetchCurrentTrip();
      }
    });

    const unsubDriver = centrifugo.subscribe(`driver_${user.id}`, (data: any) => {
      if (data?.event === 'RETURN_OFFER' || data?.is_return_offer) {
        setOfferedReturn(data as DriverReturnTask);
      } else if (data?.return_id || data?.event === 'RETURN_HANDOVER_CONFIRMED' || data?.event === 'RETURN_UPDATED') {
        fetchReturns();
      }
    });

    return () => {
      unsubscribe();
      unsubDriver();
    };
  }, [user?.id, fetchReturns]);

  // Periodic check when online (fallback if websocket disconnects)
  useEffect(() => {
    if (!isOnline) return;

    const interval = setInterval(() => {
      if (!activeTrip && !incomingOffer) {
        fetchCurrentTrip();
      }
      if (!activeTrip) {
        fetchReturns();
      }
    }, 10000);

    return () => clearInterval(interval);
  }, [isOnline, activeTrip, incomingOffer, fetchReturns]);

  // Periodic GPS tracker
  useEffect(() => {
    let watcher: any = null;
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
          const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
          const brng = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
          prevPos = { lat, lng };
          return brng;
        }
      }
      prevPos = { lat, lng };
      return lastHeading || 0;
    };

    const startGpsWatch = async () => {
      try {
        if (Platform.OS === 'web') {
          if (typeof window !== 'undefined' && !window.isSecureContext) {
            // Geolocation is restricted to HTTPS/localhost on modern browsers
            return;
          }
          if (typeof navigator !== 'undefined' && navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                updateLocation(
                  pos.coords.latitude,
                  pos.coords.longitude,
                  resolveHeading(pos.coords.latitude, pos.coords.longitude, pos.coords.heading),
                  pos.coords.speed ?? 0
                );
              },
              () => {},
              { enableHighAccuracy: true, timeout: 10000 }
            );

            const watchId = navigator.geolocation.watchPosition(
              (pos) => {
                updateLocation(
                  pos.coords.latitude,
                  pos.coords.longitude,
                  resolveHeading(pos.coords.latitude, pos.coords.longitude, pos.coords.heading),
                  pos.coords.speed ?? 0
                );
              },
              () => {},
              { enableHighAccuracy: true, maximumAge: 1000, timeout: 8000 }
            );
            watcher = { remove: () => navigator.geolocation.clearWatch(watchId) };
            return;
          }
        }

        const { status: permStatus } = await Location.requestForegroundPermissionsAsync();
        if (permStatus === 'granted') {
          const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
          updateLocation(
            loc.coords.latitude,
            loc.coords.longitude,
            resolveHeading(loc.coords.latitude, loc.coords.longitude, loc.coords.heading),
            loc.coords.speed ?? 0
          );

          watcher = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.BestForNavigation,
              timeInterval: 2000,
              distanceInterval: 3,
            },
            (newLoc) => {
              updateLocation(
                newLoc.coords.latitude,
                newLoc.coords.longitude,
                resolveHeading(newLoc.coords.latitude, newLoc.coords.longitude, newLoc.coords.heading),
                newLoc.coords.speed ?? 0
              );
            }
          );
        }
      } catch (e) {
        // Fallback or permission denial handled gracefully
      }
    };

    if (isOnline || !!activeTrip) {
      startGpsWatch();
    }

    return () => {
      if (watcher) watcher.remove();
    };
  }, [isOnline, !!activeTrip]);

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
    activeTrip?.delivery_address?.latitude,
    activeTrip?.delivery_address?.longitude,
  ]);

  // Destination location object memoized for DriverMap
  const destinationLocationProp = useMemo(() => {
    return dest ? { latitude: dest.lat, longitude: dest.lon } : null;
  }, [dest?.lat, dest?.lon]);

  const restaurantLocationProp = useMemo(() => {
    if (!activeTrip) return null;
    const rawLat = activeTrip.restaurant?.latitude ?? (activeTrip as any).restaurant_latitude;
    const rawLon = activeTrip.restaurant?.longitude ?? (activeTrip as any).restaurant_longitude;
    const lat = rawLat !== undefined && rawLat !== null ? Number(rawLat) : null;
    const lon = rawLon !== undefined && rawLon !== null ? Number(rawLon) : null;
    if (lat === null || lon === null || isNaN(lat) || isNaN(lon)) return null;
    return { latitude: lat, longitude: lon };
  }, [activeTrip?.id, activeTrip?.restaurant?.latitude, activeTrip?.restaurant?.longitude]);

  const customerLocationProp = useMemo(() => {
    if (!activeTrip) return null;
    const rawLat = activeTrip.delivery_address?.latitude ?? (activeTrip as any).delivery_address_latitude;
    const rawLon = activeTrip.delivery_address?.longitude ?? (activeTrip as any).delivery_address_longitude;
    const lat = rawLat !== undefined && rawLat !== null ? Number(rawLat) : null;
    const lon = rawLon !== undefined && rawLon !== null ? Number(rawLon) : null;
    if (lat === null || lon === null || isNaN(lat) || isNaN(lon)) return null;
    return { latitude: lat, longitude: lon };
  }, [activeTrip?.id, activeTrip?.delivery_address?.latitude, activeTrip?.delivery_address?.longitude]);

  const gpsRouteSyncedKeyRef = useRef<string>('');

  // Whenever active trip id or status changes, ensure up-to-date route is fetched
  useEffect(() => {
    if (activeTrip?.id) {
      gpsRouteSyncedKeyRef.current = '';
      useTripStore.getState().fetchRoute(activeTrip.id, lastLatitude ?? undefined, lastLongitude ?? undefined);
    }
  }, [activeTrip?.id, activeTrip?.status]);

  // Re-fetch route once when real GPS arrives if initial route used stale/fallback origin (>150m away)
  useEffect(() => {
    if (!activeTrip?.id || lastLatitude == null || lastLongitude == null) return;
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
      useTripStore.getState().fetchRoute(activeTrip.id, lastLatitude, lastLongitude, true);
    }
  }, [
    activeTrip?.id,
    activeTrip?.status,
    lastLatitude,
    lastLongitude,
    currentRoute?.origin?.latitude,
    currentRoute?.origin?.longitude,
  ]);

  // Robust driver location resolution memoized ensuring marker is always visible and object reference is stable
  const resolvedDriverLoc = useMemo(() => {
    if (lastLatitude !== null && lastLongitude !== null) {
      return { latitude: lastLatitude, longitude: lastLongitude, heading: lastHeading };
    }
    if (currentRoute?.origin?.latitude && currentRoute?.origin?.longitude) {
      return {
        latitude: Number(currentRoute.origin.latitude),
        longitude: Number(currentRoute.origin.longitude),
        heading: lastHeading,
      };
    }
    if (dest) {
      return { latitude: dest.lat - 0.015, longitude: dest.lon - 0.012, heading: lastHeading };
    }
    return { latitude: 30.0444, longitude: 31.2357, heading: 0 };
  }, [
    lastLatitude,
    lastLongitude,
    lastHeading,
    currentRoute?.origin?.latitude,
    currentRoute?.origin?.longitude,
    dest?.lat,
    dest?.lon,
  ]);

  // Callback memoized with equality check to prevent infinite re-render cycles
  const handleRouteCalculated = useCallback((stats: { distanceText: string; durationText: string }) => {
    setRouteStats((prev) => {
      if (prev && prev.distanceText === stats.distanceText && prev.durationText === stats.durationText) {
        return prev;
      }
      return stats;
    });
  }, []);

  // Auto re-routing callback triggered when driver deviates from current route
  const handleRerouteNeeded = useCallback(() => {
    if (activeTrip?.id) {
      useTripStore.getState().fetchRoute(
        activeTrip.id,
        lastLatitude ?? undefined,
        lastLongitude ?? undefined,
        true // force_refresh
      );
    }
  }, [activeTrip?.id, lastLatitude, lastLongitude]);

  const decodedRouteCoords = useMemo(() => {
    const poly = isSettlementMode
      ? settlementRoute?.polyline
      : !activeTrip && activeReturn
        ? returnRoute?.polyline
        : currentRoute?.polyline;
    if (!poly || !poly.trim()) return [];
    try {
      return polyline.decode(poly) as [number, number][];
    } catch {
      return [];
    }
  }, [isSettlementMode, settlementRoute?.polyline, activeTrip, activeReturn, returnRoute?.polyline, currentRoute?.polyline]);

  const settlementMapStops = useMemo(() => {
    if (!isSettlementMode || !settlementRoute) return [];
    const backendDone = (settlementRoute.settled_stops || []).map((s) => ({ ...s, stop_order: s.stop_order || 0, settled: true }));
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
    return computeRouteProgress(decodedRouteCoords, resolvedDriverLoc?.latitude, resolvedDriverLoc?.longitude);
  }, [isSettlementMode, settlementRoute?.total_distance_km, decodedRouteCoords, resolvedDriverLoc?.latitude, resolvedDriverLoc?.longitude]);

  const formattedEta =
    typeof currentRoute?.duration_minutes === 'number' && currentRoute.duration_minutes > 0
      ? `${Math.round(currentRoute.duration_minutes)} د`
      : '—';
  const formattedFallbackDist =
    typeof currentRoute?.distance_km === 'number' && currentRoute.distance_km > 0
      ? `${currentRoute.distance_km.toFixed(1)} كم`
      : '—';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Unified Top Header (includes route progress when trip is active) */}
      <View
        style={[
          styles.headerWrapper,
          Shadows.soft,
          { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.headerRightCol}>
            {activeTrip && (
              <View
                style={[
                  styles.headerDestIcon,
                  { backgroundColor: dest?.type === 'RESTAURANT' ? colors.primaryLight : colors.successLight },
                ]}
              >
                {dest?.type === 'RESTAURANT' ? (
                  <Store size={16} color={colors.primary} />
                ) : (
                  <MapPin size={16} color={colors.success} />
                )}
              </View>
            )}
            <View style={styles.driverInfo}>
              <Text style={[styles.greeting, { color: colors.textSecondary, fontFamily: Fonts.regular }]} numberOfLines={1}>
                {activeTrip
                  ? `${dest?.type === 'RESTAURANT' ? 'متجه إلى المطعم' : 'متجه إلى العميل'} · #${activeTrip.order_number || ''}`
                  : 'مرحباً بك'}
              </Text>
              <Text style={[styles.driverName, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                {activeTrip
                  ? dest?.name || (dest?.type === 'RESTAURANT' ? 'المطعم' : 'العميل')
                  : `كابتن ${user?.first_name || 'السائق'}`}
              </Text>
            </View>
          </View>

          <View style={styles.headerLeftControls}>
            {activeTrip && (
              <TouchableOpacity
                onPress={handleRerouteNeeded}
                activeOpacity={0.8}
                style={[styles.bellBtn, { backgroundColor: colors.surface }]}
                accessibilityLabel="تحديث المسار"
              >
                <RefreshCw size={16} color={colors.primary} />
              </TouchableOpacity>
            )}

            {/* Notifications Bell */}
            <TouchableOpacity
              onPress={() => router.push('/notifications' as any)}
              activeOpacity={0.8}
              style={[styles.bellBtn, { backgroundColor: colors.surface }]}
              accessibilityLabel="إشعارات الكابتن"
            >
              <DriverBellSvg size={20} color={colors.text} hasUnread={unreadNotificationCount > 0} />
              {unreadNotificationCount > 0 && (
                <View style={[styles.bellBadge, { backgroundColor: colors.danger }]}>
                  <Text style={styles.bellBadgeText}>
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            {/* Shift Status Pill */}
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/settings')}
              activeOpacity={0.8}
              style={[
                styles.statusPill,
                {
                  backgroundColor:
                    status === 'ONLINE'
                      ? colors.successLight
                      : status === 'BREAK'
                      ? colors.warningLight
                      : colors.dangerLight,
                },
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor:
                      status === 'ONLINE'
                        ? colors.success
                        : status === 'BREAK'
                        ? colors.warning
                        : colors.danger,
                  },
                ]}
              />
              <Text
                style={[
                  styles.statusText,
                  {
                    color:
                      status === 'ONLINE'
                        ? colors.success
                        : status === 'BREAK'
                        ? colors.warning
                        : colors.danger,
                    fontFamily: Fonts.bold,
                  },
                ]}
              >
                {status === 'ONLINE' ? 'متصل' : status === 'BREAK' ? 'استراحة' : 'غير متصل'}
              </Text>
              <Settings
                size={12}
                color={
                  status === 'ONLINE'
                    ? colors.success
                    : status === 'BREAK'
                    ? colors.warning
                    : colors.danger
                }
              />
            </TouchableOpacity>
          </View>
        </View>

        {!activeTrip && isSettlementMode && settlementRoute && (
          <View style={[styles.headerTripRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
            {routeProgress.totalKm > 0 && (
              <View style={[styles.headerProgressTrack, { backgroundColor: colors.surface }]}>
                <View
                  style={[
                    styles.headerProgressFill,
                    {
                      backgroundColor: '#EA580C',
                      width: `${Math.min(100, Math.max(4, routeProgress.progressPct))}%`,
                    },
                  ]}
                />
              </View>
            )}
            <View style={styles.headerStatsRow}>
              <View style={styles.headerStatItem}>
                <Clock size={13} color="#EA580C" />
                <Text style={[styles.headerStatText, { color: colors.text, fontFamily: Fonts.bold }]}>
                  ~{settlementRoute.duration_mins} د
                </Text>
              </View>
              <View style={styles.headerStatItem}>
                <Store size={13} color="#EA580C" />
                <Text style={[styles.headerStatText, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                  تخليص العهد ({settlementRoute.stops_count} متاجر) • {settlementRoute.total_distance_km} كم • {settlementRoute.cash_in_hand.toFixed(0)} ج.م
                </Text>
              </View>
            </View>
          </View>
        )}

        {activeTrip && (
          <View style={[styles.headerTripRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
            {routeProgress.totalKm > 0 && (
              <View style={[styles.headerProgressTrack, { backgroundColor: colors.surface }]}>
                <View
                  style={[
                    styles.headerProgressFill,
                    {
                      backgroundColor: dest?.type === 'RESTAURANT' ? colors.primary : colors.success,
                      width: `${routeProgress.progressPct}%`,
                    },
                  ]}
                />
              </View>
            )}
            <View style={styles.headerStatsRow}>
              <View style={styles.headerStatItem}>
                <Clock size={13} color={colors.primary} />
                <Text style={[styles.headerStatText, { color: colors.text, fontFamily: Fonts.bold }]}>{formattedEta}</Text>
              </View>
              <View style={styles.headerStatItem}>
                <Route size={13} color={colors.secondary} />
                <Text style={[styles.headerStatText, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                  {routeProgress.totalKm > 0
                    ? `انقطع ${routeProgress.coveredKm.toFixed(1)} كم (${routeProgress.progressPct}%) · متبقي ${routeProgress.remainingKm.toFixed(1)} كم`
                    : formattedFallbackDist}
                </Text>
              </View>
            </View>
          </View>
        )}
      </View>

      {/* Full-Screen OSRM Map + Floating Order Button + Side Drawer */}
      <View style={styles.mapFullContainer}>
        <DriverMap
          driverLocation={resolvedDriverLoc}
          destinationLocation={
            isSettlementMode && settlementRoute?.stops[0]?.latitude && settlementRoute?.stops[0]?.longitude
              ? { latitude: settlementRoute.stops[0].latitude, longitude: settlementRoute.stops[0].longitude }
              : !activeTrip && activeReturn && returnRoute?.destination
                ? { latitude: returnRoute.destination.latitude, longitude: returnRoute.destination.longitude }
                : !activeTrip && activeReturn && activeReturn.status === 'ASSIGNED' && activeReturn.customer_latitude != null && activeReturn.customer_longitude != null
                  ? { latitude: activeReturn.customer_latitude, longitude: activeReturn.customer_longitude }
                  : !activeTrip && activeReturn && activeReturn.status === 'PICKED_UP_FROM_CUSTOMER' && activeReturn.restaurant_latitude != null && activeReturn.restaurant_longitude != null
                    ? { latitude: activeReturn.restaurant_latitude, longitude: activeReturn.restaurant_longitude }
                    : destinationLocationProp
          }
          destinationName={
            isSettlementMode && settlementRoute?.stops[0]?.restaurant_name
              ? settlementRoute.stops[0].restaurant_name
              : !activeTrip && activeReturn && returnRoute?.destination
                ? returnRoute.destination.name
                : !activeTrip && activeReturn
                  ? (activeReturn.status === 'ASSIGNED' ? activeReturn.customer_name : activeReturn.restaurant_name)
                  : dest?.name
          }
          destinationType={
            isSettlementMode
              ? 'RESTAURANT'
              : !activeTrip && activeReturn && returnRoute?.destination
                ? returnRoute.destination.type
                : !activeTrip && activeReturn
                  ? (activeReturn.status === 'ASSIGNED' ? 'CUSTOMER' : 'RESTAURANT')
                  : dest?.type
          }
          restaurantLocation={
            !activeTrip && activeReturn && activeReturn.restaurant_latitude != null && activeReturn.restaurant_longitude != null
              ? { latitude: activeReturn.restaurant_latitude, longitude: activeReturn.restaurant_longitude }
              : restaurantLocationProp
          }
          restaurantName={
            !activeTrip && activeReturn
              ? activeReturn.restaurant_name
              : (activeTrip?.restaurant?.name || (activeTrip as any)?.restaurant_name)
          }
          customerLocation={
            !activeTrip && activeReturn && activeReturn.customer_latitude != null && activeReturn.customer_longitude != null
              ? { latitude: activeReturn.customer_latitude, longitude: activeReturn.customer_longitude }
              : customerLocationProp
          }
          customerName={
            !activeTrip && activeReturn
              ? activeReturn.customer_name
              : (activeTrip?.customer
                ? `${activeTrip.customer.first_name || ''} ${activeTrip.customer.last_name || ''}`.trim()
                : (activeTrip as any)?.customer_name)
          }
          settlementStops={settlementMapStops}
          teamMembers={(() => {
            if (!activeTrip) return [];
            const members: Array<{ id: string; name: string; role: 'LEADER' | 'ASSISTANT'; latitude: number; longitude: number; heading?: number; speed?: number }> = [];
            if (activeTrip.team_role === 'ASSISTANT' && activeTrip.leader?.latitude && activeTrip.leader?.longitude) {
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
              if (String(a.driver_id) === String(user?.id || '')) return;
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
          })()}
          routePolyline={
            isSettlementMode
              ? settlementRoute?.polyline
              : !activeTrip && activeReturn
                ? returnRoute?.polyline
                : currentRoute?.polyline
          }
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
          onRouteCalculated={handleRouteCalculated}
          onRerouteNeeded={handleRerouteNeeded}
          hasActiveTrip={!!activeTrip || (isSettlementMode && !!settlementRoute?.polyline) || !!activeReturn}
          isTripCardOpen={isTripCardOpen || isReturnCardOpen}
          onToggleTripCard={() => {
            if (activeTrip) setIsTripCardOpen((prev) => !prev);
            else if (activeReturn) setIsReturnCardOpen((prev) => !prev);
          }}
        />

        {!activeTrip && !isSettlementMode && parseFloat(String(analytics?.cash_in_hand || '0')) > 0 && (
          <TouchableOpacity
            onPress={() => loadSettlementRoute(true)}
            activeOpacity={0.85}
            style={[
              Shadows.floating,
              {
                position: 'absolute',
                bottom: 20,
                left: 16,
                zIndex: 40,
                backgroundColor: '#EA580C',
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 999,
                flexDirection: 'row-reverse',
                alignItems: 'center',
                gap: 6,
              },
            ]}
          >
            <Store size={16} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontFamily: Fonts.bold, fontSize: 12 }}>
              تخليص العهد ({analytics?.cash_in_hand} ج.م)
            </Text>
          </TouchableOpacity>
        )}

        {isSettlementMode && settlementRoute && !isSettlementCardOpen && !activeTrip && (
          <TouchableOpacity
            onPress={() => setIsSettlementCardOpen(true)}
            activeOpacity={0.85}
            style={[styles.floatingOrderBtn, Shadows.floating, { backgroundColor: '#EA580C' }]}
            accessibilityLabel="فتح تفاصيل رحلة تخليص العهد"
          >
            <Store size={22} color="#FFFFFF" />
          </TouchableOpacity>
        )}

        {activeTrip && !isTripCardOpen && (
          <TouchableOpacity
            onPress={() => setIsTripCardOpen((prev) => !prev)}
            activeOpacity={0.85}
            style={[styles.floatingOrderBtn, Shadows.floating, { backgroundColor: colors.primary }]}
            accessibilityLabel="فتح تفاصيل الطلب"
          >
            <Package size={22} color="#FFFFFF" />
          </TouchableOpacity>
        )}

        {!activeTrip && !isSettlementMode && activeReturn && !isReturnCardOpen && (
          <TouchableOpacity
            onPress={() => setIsReturnCardOpen(true)}
            activeOpacity={0.85}
            style={[styles.floatingOrderBtn, Shadows.floating, { backgroundColor: '#EA580C' }]}
            accessibilityLabel="فتح تفاصيل رحلة الإرجاع"
          >
            <RotateCcw size={22} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </View>

      {/* Side Drawer Modal for Active Trip OR Return Trip OR Settlement Route */}
      <Modal
        visible={(!!activeTrip && isTripCardOpen) || (!activeTrip && !isSettlementMode && !!activeReturn && isReturnCardOpen) || (isSettlementMode && !!settlementRoute && isSettlementCardOpen && !activeTrip)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setIsTripCardOpen(false);
          setIsReturnCardOpen(false);
          setIsSettlementCardOpen(false);
        }}
      >
        <View style={styles.drawerOverlay}>
          <Pressable
            style={styles.drawerBackdrop}
            onPress={() => {
              setIsTripCardOpen(false);
              setIsReturnCardOpen(false);
              setIsSettlementCardOpen(false);
            }}
          />
          <SafeAreaView edges={['top', 'bottom']} style={[styles.sideDrawer, { backgroundColor: colors.card }]}>
            {activeTrip ? (
              <ActiveTripCard
                trip={activeTrip}
                onClose={() => setIsTripCardOpen(false)}
              />
            ) : !isSettlementMode && activeReturn ? (
              <ActiveReturnCard
                task={activeReturn}
                onRefresh={fetchReturns}
                onCompleted={async () => {
                  setIsReturnCardOpen(false);
                  await Promise.all([fetchReturns(), syncStatus(), fetchAnalytics()]);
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
                  await Promise.all([loadSettlementRoute(false, origin), fetchAnalytics()]);
                }}
                onAllSettled={() => {
                  setIsSettlementMode(false);
                  setIsSettlementCardOpen(false);
                  setSettlementRoute(null);
                  setSettledStopsHistory([]);
                  syncStatus();
                  fetchAnalytics();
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

      {/* Incoming Offer Modal (Normal Trip or Return Trip) */}
      <TripOfferModal
        offer={incomingOffer}
        onAccept={async (tripId) => {
          await acceptTrip(tripId);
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
    paddingVertical: Spacing.sm + 2,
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
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  driverInfo: {
    flex: 1,
    alignItems: 'flex-end',
    minWidth: 0,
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
    gap: 10,
  },
  headerStatItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  headerStatText: {
    fontSize: 12,
  },
  greeting: {
    fontSize: 11,
  },
  driverName: {
    fontSize: 15,
    marginTop: 1,
  },
  navGuidanceBlock: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  navManeuverIconBox: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  navTextCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  navDistText: {
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'right',
  },
  navInstructionText: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'right',
  },
  statusPill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    gap: 5,
    flexShrink: 0,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusText: {
    fontSize: 11,
  },
  statsPill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    gap: 4,
    flexShrink: 0,
  },
  statsPillText: {
    fontSize: 11,
  },
  statsPillDot: {
    fontSize: 10,
  },
  mapFullContainer: {
    flex: 1,
    position: 'relative',
  },
  floatingOrderBtn: {
    position: 'absolute',
    bottom: 24,
    right: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  drawerOverlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  drawerBackdrop: {
    flex: 1,
  },
  sideDrawer: {
    width: '86%',
    maxWidth: 380,
    height: '100%',
  },
  headerLeftControls: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  bellBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: 'bold',
  },
});

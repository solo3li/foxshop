/**
 * DriverMap — Full-Screen In-App OSRM & Leaflet / MapLibre Map for Hatly Captain
 *
 * Cross-platform (Web via Leaflet + Android/iOS via MapLibre or WebView Leaflet) with:
 * - Light (CartoDB Voyager) & Dark (CartoDB Dark Matter + #0B1120 canvas) tile support
 * - Split fast driver GPS marker updates vs. signature-gated route/stops/team layer updates
 * - Initial Full Route Overview Mode (2D fitBounds)
 * - Toggle between Full Route Overview <-> Driving Mode (zoom 17 + live auto-follow)
 * - Dual-tone OSRM polyline (Emerald covered vs Hatly-Pink remaining)
 * - 3D Scooter Rider + Ultra-slim Restaurant & Customer pins
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Animated,
} from 'react-native';
import polyline from '@mapbox/polyline';
import { useThemeStore } from '../store/themeStore';
import { useShiftStore } from '../store/shiftStore';
import { API_BASE_URL } from '../services/api';
import { NavigationStep } from '../store/tripStore';
import { Fonts, Radius } from '../constants/theme';
import {
  Navigation,
  CornerUpRight,
  CornerUpLeft,
  ArrowUpRight,
  ArrowUpLeft,
  ArrowUp,
  RotateCw,
  Undo2,
  Maximize2,
} from 'lucide-react-native';

import { DriverMapNative, NativeWebView } from './mapNativeLoader';
import {
  createDriverBaseLayer,
  getMapVendorBaseUrl,
  getOsmTileUrl,
  loadLeafletWithMapLibre,
  useLiveMapConfig,
} from '../utils/leafletLoader';

const MAP_FONT_FAMILY = "'Tajawal', system-ui, -apple-system, sans-serif";
const TAJAWAL_FONT_CSS = 'https://fonts.googleapis.com/css2?family=Tajawal:wght@500;700;800&display=swap';

export interface RouteProgressInfo {
  coveredCoords: [number, number][];
  remainingCoords: [number, number][];
  coveredKm: number;
  remainingKm: number;
  totalKm: number;
  progressPct: number;
}

export interface SettlementMapStop {
  stop_order: number;
  restaurant_id: string;
  restaurant_name: string;
  total_goods_amount: number;
  latitude?: number | null;
  longitude?: number | null;
  settled?: boolean;
}

export interface DriverMapProps {
  driverLocation?: { latitude: number; longitude: number; heading?: number; speed?: number } | null;
  destinationLocation?: { latitude: number; longitude: number } | null;
  destinationName?: string;
  destinationType?: 'RESTAURANT' | 'CUSTOMER';
  restaurantLocation?: { latitude: number; longitude: number } | null;
  restaurantName?: string;
  customerLocation?: { latitude: number; longitude: number } | null;
  customerName?: string;
  settlementStops?: SettlementMapStop[];
  teamMembers?: Array<{ id: string; name: string; role: 'LEADER' | 'ASSISTANT'; latitude: number; longitude: number; heading?: number; speed?: number }>;
  routePolyline?: string;
  decodedRouteCoords?: Array<{ latitude: number; longitude: number } | [number, number]>;
  distanceKm?: number;
  durationMins?: number;
  steps?: NavigationStep[];
  routeProgress?: RouteProgressInfo;
  onRouteCalculated?: (stats: { distanceText: string; durationText: string }) => void;
  onRerouteNeeded?: () => void;
  hasActiveTrip?: boolean;
  isTripCardOpen?: boolean;
  onToggleTripCard?: () => void;
  onRequestLiveGps?: () => void;
  bottomOffset?: number;
}

export function renderManeuverIcon(maneuver?: string, color: string = '#FFFFFF', size: number = 24) {
  const m = (maneuver || '').toLowerCase();
  if (m.includes('uturn')) return <Undo2 size={size} color={color} />;
  if (m.includes('roundabout')) return <RotateCw size={size} color={color} />;
  if (m.includes('sharp-left') || m === 'turn-left') return <CornerUpLeft size={size} color={color} />;
  if (m.includes('slight-left') || m.includes('keep-left') || m.includes('ramp-left'))
    return <ArrowUpLeft size={size} color={color} />;
  if (m.includes('sharp-right') || m === 'turn-right') return <CornerUpRight size={size} color={color} />;
  if (m.includes('slight-right') || m.includes('keep-right') || m.includes('ramp-right'))
    return <ArrowUpRight size={size} color={color} />;
  return <ArrowUp size={size} color={color} />;
}

function haversineKm(a: [number, number], b: [number, number]): number {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function computeDistanceToPolylineMeters(
  coords: [number, number][],
  lat?: number | null,
  lng?: number | null
): number {
  if (!coords || coords.length === 0 || lat == null || lng == null) return 0;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const toMeters = (p: [number, number]): [number, number] => [
    (p[1] - lng) * 111320 * cosLat,
    (p[0] - lat) * 111320,
  ];
  let minSq = Infinity;
  if (coords.length === 1) {
    const [dx, dy] = toMeters(coords[0]);
    return Math.sqrt(dx * dx + dy * dy);
  }
  for (let i = 0; i < coords.length - 1; i++) {
    const [ax, ay] = toMeters(coords[i]);
    const [bx, by] = toMeters(coords[i + 1]);
    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    let t = abLenSq > 0 ? -(ax * abx + ay * aby) / abLenSq : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = ax + t * abx;
    const py = ay + t * aby;
    const dSq = px * px + py * py;
    if (dSq < minSq) minSq = dSq;
  }
  return Number.isFinite(minSq) ? Math.sqrt(minSq) : 0;
}

export function computeRouteProgress(
  coords: [number, number][],
  driverLat?: number | null,
  driverLng?: number | null
): RouteProgressInfo {
  if (!coords || coords.length < 2) {
    return { coveredCoords: [], remainingCoords: coords || [], coveredKm: 0, remainingKm: 0, totalKm: 0, progressPct: 0 };
  }
  const cumDist: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    cumDist.push(cumDist[i - 1] + haversineKm(coords[i - 1], coords[i]));
  }
  const totalKm = cumDist[cumDist.length - 1];
  if (!driverLat || !driverLng || totalKm <= 0) {
    return { coveredCoords: [], remainingCoords: coords, coveredKm: 0, remainingKm: totalKm, totalKm, progressPct: 0 };
  }
  let closestIdx = 0;
  let minD = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = haversineKm([driverLat, driverLng], coords[i]);
    if (d < minD) {
      minD = d;
      closestIdx = i;
    }
  }
  const coveredKm = cumDist[closestIdx];
  const remainingKm = Math.max(0, totalKm - coveredKm);
  const progressPct = Math.min(100, Math.max(0, Math.round((coveredKm / totalKm) * 100)));
  const snapPt = coords[closestIdx];
  const coveredCoords = closestIdx > 0 ? [...coords.slice(0, closestIdx), snapPt] : [];
  const remainingCoords = [snapPt, ...coords.slice(closestIdx + 1)];
  return { coveredCoords, remainingCoords, coveredKm, remainingKm, totalKm, progressPct };
}

function escapeHtml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function createDriverScooterHtml(headingDeg: number, isMoving: boolean): string {
  return `<div class="hatly-drv-wrap" style="position:relative;width:36px;height:42px;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding-top:1px;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.38));">
    <svg class="hatly-drv-svg" width="34" height="34" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate(${Math.round(headingDeg)}deg);transition:transform 0.35s ease;">
      <defs>
        <linearGradient id="beamG_drv" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>
        <linearGradient id="bodyG_drv" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>
        <linearGradient id="boxG_drv" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FB7185"/><stop offset="50%" stop-color="#D70F64"/><stop offset="100%" stop-color="#881337"/></linearGradient>
        <radialGradient id="helmG_drv" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>
      </defs>
      <g class="hatly-drv-nose" style="display:${isMoving ? 'inline' : 'none'};">
        <path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="#D70F64" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
      </g>
      <polygon points="20,9 13,1 27,1" fill="url(#beamG_drv)"/>
      <ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>
      <rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
      <rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
      <path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
      <circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/>
      <circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>
      <rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#bodyG_drv)" stroke="#475569" stroke-width="0.7"/>
      <rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#boxG_drv)" stroke="#FFFFFF" stroke-width="0.9"/>
      <line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>
      <path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>
      <path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>
      <circle cx="20" cy="17.5" r="4.6" fill="url(#helmG_drv)" stroke="#0F172A" stroke-width="0.7"/>
      <path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M17.8 15.8 Q20 14.4 22.2 15.8" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="0.8" stroke-linecap="round"/>
    </svg>
    <div class="hatly-drv-pause" style="margin-top:-4px;background:#0F172A;padding:2px 4px;border-radius:6px;border:1px solid #FFFFFF;display:${isMoving ? 'none' : 'flex'};align-items:center;justify-content:center;">
      <svg width="8" height="8" viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><rect x="1.5" y="1" width="2.5" height="8" rx="1" fill="#FFFFFF"/><rect x="6" y="1" width="2.5" height="8" rx="1" fill="#FFFFFF"/></svg>
    </div>
  </div>`;
}

function createPlacePinHtml(color: string, label: string, kind: 'restaurant' | 'customer', isDark: boolean): string {
  const svgIcon =
    kind === 'restaurant'
      ? `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l2-5h14l2 5"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/></svg>`
      : `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>`;
  const pillBg = isDark ? 'rgba(15,23,42,0.94)' : 'rgba(255,255,255,0.95)';
  const pillColor = isDark ? '#F8FAFC' : '#0F172A';
  return `<div style="width:120px;height:44px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;pointer-events:none;">
    <div style="font-size:10px;line-height:14px;padding:1px 6px;border-radius:999px;background:${pillBg};color:${pillColor};border:1px solid ${color};white-space:nowrap;font-weight:700;margin-bottom:2px;box-shadow:0 1px 3px rgba(0,0,0,0.22);font-family:${MAP_FONT_FAMILY};">${escapeHtml(label)}</div>
    <div style="width:18px;height:18px;border-radius:9px;background:${color};border:1.5px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.26);">${svgIcon}</div>
    <div style="width:1.5px;height:9px;background:${color};border-radius:1px;"></div>
  </div>`;
}

export const DriverMap: React.FC<DriverMapProps> = React.memo(({
  driverLocation,
  destinationLocation,
  destinationName,
  destinationType = 'CUSTOMER',
  restaurantLocation,
  restaurantName,
  customerLocation,
  customerName,
  settlementStops = [],
  teamMembers = [],
  routePolyline,
  decodedRouteCoords: decodedRouteCoordsProp,
  routeProgress: routeProgressProp,
  hasActiveTrip = false,
  onRequestLiveGps,
  bottomOffset = 24,
}) => {
  // Atomic Zustand selectors
  const mode = useThemeStore((s) => s.mode);
  const colors = useThemeStore((s) => s.colors);
  const mapEngine = useThemeStore((s) => s.mapEngine);
  const liveMapConfig = useLiveMapConfig();
  const isOnline = useShiftStore((s) => s.isOnline);
  const isDark = mode === 'dark';

  const webViewRef = useRef<any>(null);
  const webViewLoadedRef = useRef<boolean>(false);
  const webMapContainerRef = useRef<HTMLDivElement | null>(null);
  const webMapRef = useRef<any>(null);
  const webTileLayerRef = useRef<any>(null);
  const webTileIsDarkRef = useRef<boolean | null>(null);
  const webLayersRef = useRef<{
    drv?: any;
    rest?: any;
    cust?: any;
    lead?: any;
    tail?: any;
    covered?: any;
    glow?: any;
    route?: any;
    arrows?: any[];
    stops?: any[];
    team?: any[];
    fitted?: boolean;
    fittedRoute?: boolean;
    fittedMulti?: boolean;
    lastPoly?: string;
    lastRouteSig?: string;
    lastRestSig?: string;
    lastCustSig?: string;
    lastStopsSig?: string;
    lastTeamSig?: string;
    lastArrowsSig?: string;
  }>({});
  const lastNativeRouteSigRef = useRef<string>('');
  const followDriverRef = useRef<boolean>(false);
  const [isLeafletReady, setIsLeafletReady] = useState(false);
  const [cameraMode, setCameraMode] = useState<'driving' | 'overview' | 'free'>('overview');
  const [cameraToggleSeq, setCameraToggleSeq] = useState(0);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (isOnline && !hasActiveTrip) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.35, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
        ])
      );
      loop.start();
      return () => loop.stop();
    }
    pulseAnim.setValue(1);
  }, [isOnline, hasActiveTrip, pulseAnim]);

  // Avoid re-decoding routePolyline if decodedRouteCoords prop is already passed
  const decodedRouteCoords = useMemo<[number, number][]>(() => {
    if (decodedRouteCoordsProp && decodedRouteCoordsProp.length > 0) {
      return decodedRouteCoordsProp.map((pt) =>
        Array.isArray(pt) ? [pt[0], pt[1]] : [pt.latitude, pt.longitude]
      );
    }
    if (!routePolyline || !routePolyline.trim()) return [];
    try {
      return polyline.decode(routePolyline) as [number, number][];
    } catch {
      return [];
    }
  }, [decodedRouteCoordsProp, routePolyline]);

  const dLat = driverLocation?.latitude || 30.0444;
  const dLng = driverLocation?.longitude || 31.2357;
  const dHeading = driverLocation?.heading || 0;
  const dSpeed = driverLocation?.speed || 0;
  const dIsMoving = dSpeed > 0.5;
  const hasDriverCoord = Boolean(driverLocation?.latitude && driverLocation?.longitude);

  const routeProgress = useMemo(
    () => routeProgressProp ?? computeRouteProgress(decodedRouteCoords, driverLocation?.latitude, driverLocation?.longitude),
    [routeProgressProp, decodedRouteCoords, driverLocation?.latitude, driverLocation?.longitude]
  );

  const restCoords = useMemo(() => {
    if (restaurantLocation?.latitude && restaurantLocation?.longitude) {
      return { lat: restaurantLocation.latitude, lng: restaurantLocation.longitude };
    }
    if (destinationType === 'RESTAURANT' && destinationLocation?.latitude && destinationLocation?.longitude) {
      return { lat: destinationLocation.latitude, lng: destinationLocation.longitude };
    }
    return null;
  }, [restaurantLocation?.latitude, restaurantLocation?.longitude, destinationType, destinationLocation?.latitude, destinationLocation?.longitude]);

  const custCoords = useMemo(() => {
    if (customerLocation?.latitude && customerLocation?.longitude) {
      return { lat: customerLocation.latitude, lng: customerLocation.longitude };
    }
    if (destinationType === 'CUSTOMER' && destinationLocation?.latitude && destinationLocation?.longitude) {
      return { lat: destinationLocation.latitude, lng: destinationLocation.longitude };
    }
    return null;
  }, [customerLocation?.latitude, customerLocation?.longitude, destinationType, destinationLocation?.latitude, destinationLocation?.longitude]);

  const restLabel = (restaurantName || (destinationType === 'RESTAURANT' ? destinationName : '') || 'المتجر').slice(0, 18);
  const custLabel = (customerName || (destinationType === 'CUSTOMER' ? destinationName : '') || 'العميل').slice(0, 18);

  // Quantized covered split bucket so minor GPS ticks do NOT tear down route/stop layers
  const coveredSplitBucket = useMemo(() => {
    const covLen = routeProgress.coveredCoords.length;
    const totalPts = covLen + routeProgress.remainingCoords.length;
    if (covLen === 0) return 0;
    if (totalPts > 0 && covLen >= totalPts - 1) return totalPts;
    return Math.floor(covLen / 6);
  }, [routeProgress.coveredCoords.length, routeProgress.remainingCoords.length]);

  const routeLayerSignature = useMemo(() => {
    const polyKey = routePolyline
      ? `${routePolyline.length}:${routePolyline.slice(0, 14)}:${routePolyline.slice(-14)}`
      : decodedRouteCoords.length > 0
        ? `dc:${decodedRouteCoords.length}:${decodedRouteCoords[0][0].toFixed(5)},${decodedRouteCoords[decodedRouteCoords.length - 1][0].toFixed(5)}`
        : '';
    const pickupKey = restCoords ? `${restCoords.lat.toFixed(5)},${restCoords.lng.toFixed(5)}:${restLabel}` : '';
    const dropoffKey = custCoords ? `${custCoords.lat.toFixed(5)},${custCoords.lng.toFixed(5)}:${custLabel}` : '';
    const destKey = `${destinationType || ''}:${destinationLocation?.latitude?.toFixed(5) ?? ''},${destinationLocation?.longitude?.toFixed(5) ?? ''}`;
    const stopsKey = settlementStops
      .map((s) => `${s.restaurant_id}:${s.stop_order}:${s.settled ? 1 : 0}:${s.latitude ?? ''},${s.longitude ?? ''}:${Math.round(s.total_goods_amount)}`)
      .join('|');
    const teamKey = teamMembers
      .map((t) => `${t.id}:${t.role}:${t.name}:${Number(t.latitude).toFixed(5)},${Number(t.longitude).toFixed(5)}:${Math.round((t.heading || 0) / 5)}:${Number(t.speed || 0) > 0.5 ? 1 : 0}`)
      .join('|');
    return `${isDark ? 1 : 0}#${hasActiveTrip ? 1 : 0}#${polyKey}#${coveredSplitBucket}#${pickupKey}#${dropoffKey}#${destKey}#${stopsKey}#${teamKey}`;
  }, [
    isDark,
    hasActiveTrip,
    routePolyline,
    decodedRouteCoords,
    coveredSplitBucket,
    restCoords,
    restLabel,
    custCoords,
    custLabel,
    destinationType,
    destinationLocation?.latitude,
    destinationLocation?.longitude,
    settlementStops,
    teamMembers,
  ]);

  // Keep latest driver position in a ref for route/fitBounds updates without triggering them on every GPS tick
  const latestDriverRef = useRef({ lat: dLat, lng: dLng, heading: dHeading, isMoving: dIsMoving, hasCoord: hasDriverCoord, mode: cameraMode });
  latestDriverRef.current = { lat: dLat, lng: dLng, heading: dHeading, isMoving: dIsMoving, hasCoord: hasDriverCoord, mode: cameraMode };

  // Helper to apply Light OSM / Dark OSM tile theme on Web Leaflet (never tears down on hasActiveTrip!)
  const applyWebTileTheme = useCallback((L: any, map: any, dark: boolean) => {
    webTileIsDarkRef.current = dark;

    const containerEl = webMapContainerRef.current;
    if (containerEl) {
      containerEl.style.backgroundColor = dark ? '#0B1120' : '#F4F5F7';
      containerEl.classList.toggle('foxshop-dark-map', dark);
    }

    if (!webTileLayerRef.current) {
      webTileLayerRef.current = createDriverBaseLayer(L, liveMapConfig, dark ? 'dark' : 'light', false).addTo(map);
      webTileLayerRef.current.bringToBack?.();
    }
  }, [liveMapConfig]);

  // Swap Web Leaflet tile layer ONLY when map provider, theme, or version changes (NEVER on hasActiveTrip toggle!)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const map = webMapRef.current;
    const L = (window as any).L;
    if (!map || !L) return;
    if (webTileLayerRef.current && map.hasLayer(webTileLayerRef.current)) {
      map.removeLayer(webTileLayerRef.current);
    }
    webTileLayerRef.current = createDriverBaseLayer(L, liveMapConfig, isDark ? 'dark' : 'light', false).addTo(map);
    webTileLayerRef.current.bringToBack?.();
  }, [isDark, liveMapConfig.effective_map_tiles_provider, liveMapConfig.map_config_version]);

  // Toggle partner store pins in-place via MapLibre setLayoutProperty without reloading style or tiles!
  useEffect(() => {
    if (Platform.OS !== 'web' || !isLeafletReady) return;
    const glMap = webTileLayerRef.current?._glMap;
    if (!glMap || typeof glMap.setLayoutProperty !== 'function') return;

    const applyStoreVisibility = () => {
      const visibility = hasActiveTrip ? 'none' : 'visible';
      for (const layerId of ['nawlny-stores-circle', 'nawlny-stores-label']) {
        try {
          if (glMap.getLayer?.(layerId)) {
            glMap.setLayoutProperty(layerId, 'visibility', visibility);
          }
        } catch {
          // Style may still be initializing; styledata listener will apply once ready
        }
      }
    };

    applyStoreVisibility();
    glMap.on?.('styledata', applyStoreVisibility);
    return () => {
      glMap.off?.('styledata', applyStoreVisibility);
    };
  }, [isLeafletReady, hasActiveTrip, isDark, liveMapConfig.effective_map_tiles_provider, liveMapConfig.map_config_version]);

  // Web Leaflet Map setup
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    let mounted = true;

    // Load Tajawal font and dark popup CSS once on web
    if (!document.querySelector('link[href*="family=Tajawal"]')) {
      const fontLink = document.createElement('link');
      fontLink.rel = 'stylesheet';
      fontLink.href = TAJAWAL_FONT_CSS;
      document.head.appendChild(fontLink);
    }
    if (!document.getElementById('foxshop-driver-map-css')) {
      const styleEl = document.createElement('style');
      styleEl.id = 'foxshop-driver-map-css';
      styleEl.textContent = `
        .foxshop-slim-pin { background: transparent !important; border: none !important; }
        .foxshop-dark-map .leaflet-container { background: #0B1120 !important; }
        .foxshop-dark-map .leaflet-tile-pane { filter: invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%); }
        .foxshop-dark-map .leaflet-popup-content-wrapper,
        .foxshop-dark-map .leaflet-popup-tip {
          background: #1E293B !important;
          color: #F8FAFC !important;
          border: 1px solid #334155 !important;
        }
      `;
      document.head.appendChild(styleEl);
    }

    const initLeaflet = () => {
      const L = (window as any).L;
      if (!L || !webMapContainerRef.current) return;
      if (!webMapRef.current) {
        webMapContainerRef.current.style.backgroundColor = isDark ? '#0B1120' : '#F5F7FA';
        const map = L.map(webMapContainerRef.current, { zoomControl: false, attributionControl: false }).setView([dLat, dLng], 15);
        applyWebTileTheme(L, map, isDark);
        map.on('dragstart', () => {
          followDriverRef.current = false;
          setCameraMode('free');
        });
        webMapRef.current = map;
      }
      if (mounted) setIsLeafletReady(true);
    };

    if (!(window as any).L || typeof (window as any).L.map !== 'function') {
      loadLeafletWithMapLibre()
        .then(() => mounted && initLeaflet())
        .catch(() => {});
    } else {
      initLeaflet();
    }

    return () => {
      mounted = false;
    };
  }, []);

  // Web Leaflet Path 1: Fast Driver Marker Update (GPS ticks only — zero route/stop/team teardown!)
  useEffect(() => {
    if (Platform.OS !== 'web' || !isLeafletReady || !webMapRef.current || !(window as any).L) return;
    if (!hasDriverCoord) return;
    const L = (window as any).L;
    const map = webMapRef.current;
    const layers = webLayersRef.current;
    const p: [number, number] = [dLat, dLng];

    if (!layers.drv) {
      const drvIcon = L.divIcon({
        className: 'foxshop-slim-pin',
        html: createDriverScooterHtml(dHeading, dIsMoving),
        iconSize: [36, 42],
        iconAnchor: [18, 18],
      });
      layers.drv = L.marker(p, { icon: drvIcon, zIndexOffset: 300 }).addTo(map);
      if (!layers.fitted) {
        map.setView(p, 15);
        layers.fitted = true;
      }
    } else {
      layers.drv.setLatLng(p);
      const el = layers.drv.getElement?.() as HTMLElement | null;
      if (el) {
        const svg = el.querySelector('.hatly-drv-svg') as HTMLElement | null;
        if (svg) svg.style.transform = `rotate(${Math.round(dHeading)}deg)`;
        const nose = el.querySelector('.hatly-drv-nose') as HTMLElement | null;
        if (nose) nose.style.display = dIsMoving ? 'inline' : 'none';
        const pause = el.querySelector('.hatly-drv-pause') as HTMLElement | null;
        if (pause) pause.style.display = dIsMoving ? 'none' : 'flex';
      }
    }

    if (layers.fitted && (followDriverRef.current || cameraMode === 'driving')) {
      map.panTo(p, { animate: true, duration: 0.5 });
    }
  }, [isLeafletReady, hasDriverCoord, dLat, dLng, dHeading, dIsMoving, cameraMode]);

  // Web Leaflet Path 2: Route / Stops / Team / Theme Update (signature-gated!)
  useEffect(() => {
    if (Platform.OS !== 'web' || !isLeafletReady || !webMapRef.current || !(window as any).L) return;
    const L = (window as any).L;
    const map = webMapRef.current;
    const layers = webLayersRef.current;

    if (layers.lastRouteSig === routeLayerSignature) return;
    layers.lastRouteSig = routeLayerSignature;

    applyWebTileTheme(L, map, isDark);

    const pts: [number, number][] = [];
    const curDrv = latestDriverRef.current;
    if (curDrv.hasCoord) {
      pts.push([curDrv.lat, curDrv.lng]);
    }

    const makePlaceIcon = (color: string, label: string, kind: 'restaurant' | 'customer') =>
      L.divIcon({
        className: 'foxshop-slim-pin',
        html: createPlacePinHtml(color, label, kind, isDark),
        iconSize: [120, 44],
        iconAnchor: [60, 44],
      });

    if (hasActiveTrip && restCoords) {
      const p: [number, number] = [restCoords.lat, restCoords.lng];
      pts.push(p);
      const nextRestSig = `${restCoords.lat.toFixed(5)},${restCoords.lng.toFixed(5)}:${restLabel}:${isDark ? 1 : 0}`;
      if (!layers.rest) {
        const restIcon = makePlaceIcon('#D70F64', restLabel, 'restaurant');
        layers.rest = L.marker(p, { icon: restIcon, zIndexOffset: 200 }).addTo(map);
        layers.lastRestSig = nextRestSig;
      } else if (layers.lastRestSig !== nextRestSig) {
        const restIcon = makePlaceIcon('#D70F64', restLabel, 'restaurant');
        layers.rest.setLatLng(p).setIcon(restIcon);
        layers.lastRestSig = nextRestSig;
      }
    } else if (layers.rest) {
      map.removeLayer(layers.rest);
      layers.rest = null;
      layers.lastRestSig = '';
    }

    if (hasActiveTrip && custCoords) {
      const p: [number, number] = [custCoords.lat, custCoords.lng];
      pts.push(p);
      const nextCustSig = `${custCoords.lat.toFixed(5)},${custCoords.lng.toFixed(5)}:${custLabel}:${isDark ? 1 : 0}`;
      if (!layers.cust) {
        const custIcon = makePlaceIcon('#10B981', custLabel, 'customer');
        layers.cust = L.marker(p, { icon: custIcon, zIndexOffset: 250 }).addTo(map);
        layers.lastCustSig = nextCustSig;
      } else if (layers.lastCustSig !== nextCustSig) {
        const custIcon = makePlaceIcon('#10B981', custLabel, 'customer');
        layers.cust.setLatLng(p).setIcon(custIcon);
        layers.lastCustSig = nextCustSig;
      }
    } else if (layers.cust) {
      map.removeLayer(layers.cust);
      layers.cust = null;
      layers.lastCustSig = '';
    }

    // In-place polyline helper: mutates coordinates via setLatLngs() with ZERO DOM teardown or flicker!
    const upsertWebLine = (
      key: 'lead' | 'tail' | 'covered' | 'glow' | 'route',
      coords: [number, number][] | null,
      styleOpts: Record<string, any>
    ) => {
      const existing = layers[key];
      if (!coords || coords.length < 2) {
        if (existing) {
          map.removeLayer(existing);
          layers[key] = null;
        }
        return;
      }
      if (existing && typeof existing.setLatLngs === 'function') {
        existing.setLatLngs(coords);
        if (typeof existing.setStyle === 'function') {
          existing.setStyle(styleOpts);
        }
      } else {
        layers[key] = L.polyline(coords, styleOpts).addTo(map);
      }
    };

    const nextStopsSig = (settlementStops || [])
      .map((s) => `${s.restaurant_id}:${s.stop_order}:${s.settled ? 1 : 0}:${s.latitude ?? ''},${s.longitude ?? ''}:${Math.round(s.total_goods_amount)}`)
      .join('|') + `:${isDark ? 1 : 0}`;
    const nextTeamSig = (teamMembers || [])
      .map((t) => `${t.id}:${t.role}:${t.name}:${Number(t.latitude).toFixed(5)},${Number(t.longitude).toFixed(5)}:${Math.round((t.heading || 0) / 5)}:${Number(t.speed || 0) > 0.5 ? 1 : 0}`)
      .join('|');

    if (settlementStops && settlementStops.length > 0) {
      settlementStops.forEach((st) => {
        if (st.latitude && st.longitude) pts.push([Number(st.latitude), Number(st.longitude)]);
      });
    }
    if (teamMembers && teamMembers.length > 0) {
      teamMembers.forEach((tm) => {
        if (tm.latitude && tm.longitude) pts.push([Number(tm.latitude), Number(tm.longitude)]);
      });
    }

    if (layers.lastStopsSig !== nextStopsSig) {
      layers.lastStopsSig = nextStopsSig;
      if (Array.isArray(layers.stops)) {
        layers.stops.forEach((m: any) => map.removeLayer(m));
      }
      layers.stops = [];

      if (settlementStops && settlementStops.length > 0) {
        const popupTitleColor = isDark ? '#F8FAFC' : '#0F172A';
        settlementStops.forEach((st) => {
          if (!st.latitude || !st.longitude) return;
          const bg = st.settled ? '#10B981' : '#EA580C';
          const innerGlyph = st.settled
            ? `<svg width="9" height="9" viewBox="0 0 12 12" xmlns="http://www.w3.org/2000/svg"><path d="M2.2 6.2 L5 9 L9.8 3.2" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
            : `${st.stop_order}`;
          const stopIcon = L.divIcon({
            className: 'foxshop-slim-pin',
            html: `<div style="width:20px;height:26px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;">
              <div style="width:16px;height:16px;border-radius:8px;background:${bg};border:1px solid #FFFFFF;color:#FFFFFF;font-size:9px;font-weight:800;line-height:1;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:${MAP_FONT_FAMILY};">${innerGlyph}</div>
              <div style="width:1.5px;height:9px;background:${bg};border-radius:1px;"></div>
            </div>`,
            iconSize: [20, 26],
            iconAnchor: [10, 26],
          });
          const p: [number, number] = [Number(st.latitude), Number(st.longitude)];
          const marker = L.marker(p, { icon: stopIcon, zIndexOffset: 280 }).addTo(map);
          marker.bindPopup(
            `<div style="font-family:${MAP_FONT_FAMILY};text-align:right;font-size:12px;font-weight:700;color:${popupTitleColor};">${escapeHtml(st.restaurant_name)}<br/><span style="color:#FF6B00;">${Math.round(st.total_goods_amount)} ج.م</span></div>`
          );
          layers.stops!.push(marker);
        });
      }
    }

    if (layers.lastTeamSig !== nextTeamSig) {
      layers.lastTeamSig = nextTeamSig;
      if (Array.isArray(layers.team)) {
        layers.team.forEach((m: any) => map.removeLayer(m));
      }
      layers.team = [];

      if (teamMembers && teamMembers.length > 0) {
        teamMembers.forEach((tm, tmIdx) => {
          if (!tm.latitude || !tm.longitude) return;
          const isLeader = tm.role === 'LEADER';
          const cTop = isLeader ? '#FBBF24' : '#60A5FA';
          const cMid = isLeader ? '#D97706' : '#2563EB';
          const cBot = isLeader ? '#92400E' : '#1E3A8A';
          const sz = isLeader ? 34 : 30;
          const deg = Math.round(tm.heading || 0);
          const moving = Number(tm.speed || 0) > 0.5;
          const gid = `tm_${tmIdx}_${String(tm.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
          const nose = moving
            ? `<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="${cMid}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`
            : '';
          const tmIcon = L.divIcon({
            className: 'foxshop-slim-pin',
            html: `<div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;">
              <svg width="${sz}" height="${sz}" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate(${deg}deg);filter:drop-shadow(0 2px 4px rgba(15,23,42,0.34));">
                <defs>
                  <linearGradient id="bm_${gid}" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>
                  <linearGradient id="bd_${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>
                  <linearGradient id="bx_${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${cTop}"/><stop offset="50%" stop-color="${cMid}"/><stop offset="100%" stop-color="${cBot}"/></linearGradient>
                  <radialGradient id="hl_${gid}" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>
                </defs>
                ${nose}
                <polygon points="20,9 13,1 27,1" fill="url(#bm_${gid})"/>
                <ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>
                <rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
                <rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
                <path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
                <circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/><circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>
                <rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#bd_${gid})" stroke="#475569" stroke-width="0.7"/>
                <rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#bx_${gid})" stroke="#FFFFFF" stroke-width="0.9"/>
                <line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>
                <path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>
                <path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>
                <circle cx="20" cy="17.5" r="4.6" fill="url(#hl_${gid})" stroke="#0F172A" stroke-width="0.7"/>
                <path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
              <div style="margin-top:-2px;display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;border-radius:999px;background:rgba(15,23,42,0.9);color:#FFFFFF;font-size:9.5px;font-weight:700;white-space:nowrap;border:1px solid rgba(255,255,255,0.85);box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:${MAP_FONT_FAMILY};">
                <span style="width:5px;height:5px;border-radius:50%;background:${cMid};display:inline-block;"></span>
                <span>${escapeHtml(tm.name)}</span>
              </div>
            </div>`,
            iconSize: [96, 48],
            iconAnchor: [48, 16],
          });
          const p: [number, number] = [Number(tm.latitude), Number(tm.longitude)];
          const marker = L.marker(p, { icon: tmIcon, zIndexOffset: 350 }).addTo(map);
          layers.team!.push(marker);
        });
      }
    }

    const lastSettlementStop =
      settlementStops && settlementStops.length > 0
        ? [...settlementStops].reverse().find((s) => !s.settled && s.latitude && s.longitude)
        : null;

    const activeTarget: [number, number] | null =
      lastSettlementStop && lastSettlementStop.latitude && lastSettlementStop.longitude
        ? [Number(lastSettlementStop.latitude), Number(lastSettlementStop.longitude)]
        : destinationLocation?.latitude && destinationLocation?.longitude
          ? [destinationLocation.latitude, destinationLocation.longitude]
          : destinationType === 'RESTAURANT' && restCoords
            ? [restCoords.lat, restCoords.lng]
            : custCoords
              ? [custCoords.lat, custCoords.lng]
              : restCoords
                ? [restCoords.lat, restCoords.lng]
                : null;

    const arrowCircleFill = isDark ? '#0F172A' : '#FFFFFF';

    if (hasActiveTrip && decodedRouteCoords.length > 1) {
      upsertWebLine(
        'covered',
        routeProgress.coveredCoords.length > 1 ? routeProgress.coveredCoords : null,
        { color: '#10B981', weight: 3.5, opacity: 0.9, dashArray: '5, 5' }
      );
      if (routeProgress.remainingCoords.length > 1) {
        const remStart = routeProgress.remainingCoords[0];
        const remEnd = routeProgress.remainingCoords[routeProgress.remainingCoords.length - 1];
        upsertWebLine(
          'lead',
          haversineKm([curDrv.lat, curDrv.lng], remStart) > 0.015 ? [[curDrv.lat, curDrv.lng], remStart] : null,
          { color: '#38BDF8', weight: 3.5, opacity: 0.65, dashArray: '4, 8' }
        );
        upsertWebLine(
          'tail',
          activeTarget && haversineKm(remEnd, activeTarget) > 0.015 ? [remEnd, activeTarget] : null,
          { color: '#38BDF8', weight: 3.5, opacity: 0.65, dashArray: '4, 8' }
        );
        upsertWebLine('glow', routeProgress.remainingCoords, {
          color: '#EA580C',
          weight: 8,
          opacity: isDark ? 0.28 : 0.2,
        });
        upsertWebLine('route', routeProgress.remainingCoords, {
          color: '#D70F64',
          weight: 4,
          opacity: 0.95,
        });

        const rem = routeProgress.remainingCoords;
        const nextArrowsSig = `${isDark ? 1 : 0}:${rem.length}:${rem[0][0].toFixed(4)},${rem[0][1].toFixed(4)}:${rem[rem.length - 1][0].toFixed(4)},${rem[rem.length - 1][1].toFixed(4)}`;
        if (layers.lastArrowsSig !== nextArrowsSig) {
          layers.lastArrowsSig = nextArrowsSig;
          if (Array.isArray(layers.arrows)) {
            layers.arrows.forEach((m: any) => map.removeLayer(m));
          }
          layers.arrows = [];
          const count = rem.length === 2 ? 1 : Math.min(8, Math.max(2, Math.floor((rem.length - 1) / 3)));
          for (let k = 1; k <= count; k++) {
            const idx = Math.min(rem.length - 2, Math.max(0, Math.floor((k * (rem.length - 1)) / (count + 1))));
            const p1 = rem[idx];
            const p2 = rem[idx + 1];
            const segDLat = p2[0] - p1[0];
            const segDLng = (p2[1] - p1[1]) * Math.cos(((p1[0] + p2[0]) / 2) * (Math.PI / 180));
            if (segDLat === 0 && segDLng === 0) continue;
            const deg = Math.round((Math.atan2(segDLng, segDLat) * 180) / Math.PI);
            const arrowIcon = L.divIcon({
              className: 'foxshop-slim-pin',
              html: `<div style="width:18px;height:18px;display:flex;align-items:center;justify-content:center;pointer-events:none;transform:rotate(${deg}deg)"><svg width="16" height="16" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg"><circle cx="9" cy="9" r="7.5" fill="${arrowCircleFill}" stroke="#D70F64" stroke-width="1.6"/><path d="M5.8 10.6 L9 6.6 L12.2 10.6" fill="none" stroke="#D70F64" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`,
              iconSize: [18, 18],
              iconAnchor: [9, 9],
            });
            layers.arrows.push(
              L.marker([(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], {
                icon: arrowIcon,
                interactive: false,
                zIndexOffset: 200,
              }).addTo(map)
            );
          }
        }
      } else {
        upsertWebLine('lead', null, {});
        upsertWebLine('tail', null, {});
        upsertWebLine('glow', null, {});
        upsertWebLine('route', null, {});
        if (Array.isArray(layers.arrows) && layers.arrows.length > 0) {
          layers.arrows.forEach((m: any) => map.removeLayer(m));
          layers.arrows = [];
          layers.lastArrowsSig = '';
        }
      }
      pts.push(...decodedRouteCoords);
    } else {
      upsertWebLine('covered', null, {});
      upsertWebLine('lead', null, {});
      upsertWebLine('glow', null, {});
      upsertWebLine('route', null, {});
      if (Array.isArray(layers.arrows) && layers.arrows.length > 0) {
        layers.arrows.forEach((m: any) => map.removeLayer(m));
        layers.arrows = [];
        layers.lastArrowsSig = '';
      }
      if (hasActiveTrip && activeTarget && haversineKm([curDrv.lat, curDrv.lng], activeTarget) > 0.008) {
        upsertWebLine('tail', [[curDrv.lat, curDrv.lng], activeTarget], {
          color: '#38BDF8',
          weight: 3.5,
          opacity: 0.65,
          dashArray: '4, 8',
        });
      } else {
        upsertWebLine('tail', null, {});
      }
    }

    if (!hasActiveTrip) {
      layers.fittedRoute = false;
      layers.fittedMulti = false;
      layers.lastPoly = '';
    }

    const hasRouteNow = hasActiveTrip && decodedRouteCoords.length > 1;
    const polyChanged = Boolean(settlementStops && settlementStops.length > 0 && routePolyline && layers.lastPoly !== routePolyline);
    const allowAutoFit = curDrv.mode === 'overview';
    if (
      pts.length > 1 &&
      (!layers.fitted || (allowAutoFit && ((hasActiveTrip && !layers.fittedMulti) || (hasRouteNow && !layers.fittedRoute) || polyChanged)))
    ) {
      map.fitBounds(L.latLngBounds(pts), { padding: [55, 55] });
      layers.fitted = true;
      if (hasActiveTrip) layers.fittedMulti = true;
      if (hasRouteNow) layers.fittedRoute = true;
      if (routePolyline) layers.lastPoly = routePolyline;
    } else if (pts.length === 1 && !layers.fitted) {
      map.setView(pts[0], 15);
      layers.fitted = true;
    }
  }, [isLeafletReady, routeLayerSignature, applyWebTileTheme]);

  // Payload ref for Native WebView flushing on onLoadEnd
  const latestRoutePayloadRef = useRef<any>(null);
  latestRoutePayloadRef.current = {
    drv: hasDriverCoord ? { lat: dLat, lng: dLng, heading: dHeading, speed: dSpeed } : null,
    rest: restCoords,
    cust: custCoords,
    restLbl: restLabel,
    custLbl: custLabel,
    coveredPts: routeProgress.coveredCoords,
    remPts: routeProgress.remainingCoords,
    active: hasActiveTrip,
    stops: settlementStops,
    destType: destinationType || 'CUSTOMER',
    team: teamMembers,
    isDark,
    cameraMode,
  };

  // Native WebView HTML (Leaflet + MinIO-cached OSM Carto PNG tiles + split fast/full updates)
  const nativeHtml = useMemo(() => {
    if (Platform.OS === 'web') return '';
    const initDark = isDark;
    const initBg = initDark ? '#0B1120' : '#F4F5F7';
    const vendorBase = getMapVendorBaseUrl();
    const tileUrl = getOsmTileUrl(liveMapConfig);
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no"/>
      <link rel="stylesheet" href="${vendorBase}/leaflet.css"/>
      <link rel="stylesheet" href="${TAJAWAL_FONT_CSS}"/>
      <script src="${vendorBase}/leaflet.js"></script>
      <style>
        html,body,#map{margin:0;padding:0;width:100%;height:100%;background:${initBg};font-family:${MAP_FONT_FAMILY};}
        .foxshop-slim-pin{background:transparent !important;border:none !important;}
        .dark-map .leaflet-container{background:#0B1120 !important;}
        .dark-map .leaflet-tile-pane{filter:invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%);}
        .dark-map .leaflet-popup-content-wrapper,.dark-map .leaflet-popup-tip{background:#1E293B !important;color:#F8FAFC !important;border:1px solid #334155 !important;}
      </style></head>
      <body class="${initDark ? 'dark-map' : ''}"><div id="map"></div><script>
        var OSM_TILES = '${tileUrl}';
        var FONT_STACK = "${MAP_FONT_FAMILY}";
        var currentDark = ${initDark ? 'true' : 'false'};
        var tileLayer = null;
        var map = L.map('map',{zoomControl:false,attributionControl:false}).setView([${dLat},${dLng}],15);
        function applyTileTheme(dark) {
          currentDark = !!dark;
          var bg = currentDark ? '#0B1120' : '#F4F5F7';
          document.documentElement.style.background = bg;
          document.body.style.background = bg;
          document.getElementById('map').style.background = bg;
          if (currentDark) document.body.classList.add('dark-map');
          else document.body.classList.remove('dark-map');
          if (!tileLayer) {
            tileLayer = L.tileLayer(OSM_TILES, {maxZoom:19}).addTo(map);
          }
        }
        applyTileTheme(currentDark);

        var drvMarker = null, restMarker = null, custMarker = null, leadLine = null, tailLine = null, coveredLine = null, glowLine = null, routeLine = null, arrowMarkers = [], stopMarkers = [], teamMarkers = [];
        var hasFitted = false, hasFittedRoute = false, lastRemKey = '', lastThemeApplied = currentDark, lastRestSig = '', lastCustSig = '', lastStopsSig = '', lastTeamSig = '', lastArrowsSig = '';
        function upsertLine(existing, latLngs, opts) {
          if (!latLngs || latLngs.length < 2) {
            if (existing) map.removeLayer(existing);
            return null;
          }
          if (existing && typeof existing.setLatLngs === 'function') {
            existing.setLatLngs(latLngs);
            if (typeof existing.setStyle === 'function') existing.setStyle(opts);
            return existing;
          }
          return L.polyline(latLngs, opts).addTo(map);
        }
        var followDriver = false;
        map.on('dragstart', function(){ followDriver = false; if (window.ReactNativeWebView) { window.ReactNativeWebView.postMessage('free'); } });
        function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
        function makeDriverIcon(headingDeg, isMoving) {
          var html = '<div class="hatly-drv-wrap" style="position:relative;width:36px;height:42px;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding-top:1px;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.38));">'
            + '<svg class="hatly-drv-svg" width="34" height="34" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate('+Math.round(headingDeg||0)+'deg);transition:transform 0.35s ease;">'
            + '<defs>'
            + '<linearGradient id="beamG_wv" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>'
            + '<linearGradient id="bodyG_wv" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>'
            + '<linearGradient id="boxG_wv" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FB7185"/><stop offset="50%" stop-color="#D70F64"/><stop offset="100%" stop-color="#881337"/></linearGradient>'
            + '<radialGradient id="helmG_wv" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>'
            + '</defs>'
            + '<g class="hatly-drv-nose" style="display:'+(isMoving ? 'inline' : 'none')+';"><path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="#D70F64" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></g>'
            + '<polygon points="20,9 13,1 27,1" fill="url(#beamG_wv)"/>'
            + '<ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>'
            + '<rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>'
            + '<rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>'
            + '<path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>'
            + '<circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/><circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>'
            + '<rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#bodyG_wv)" stroke="#475569" stroke-width="0.7"/>'
            + '<rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#boxG_wv)" stroke="#FFFFFF" stroke-width="0.9"/>'
            + '<line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>'
            + '<path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>'
            + '<path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>'
            + '<circle cx="20" cy="17.5" r="4.6" fill="url(#helmG_wv)" stroke="#0F172A" stroke-width="0.7"/>'
            + '<path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/>'
            + '<path d="M17.8 15.8 Q20 14.4 22.2 15.8" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="0.8" stroke-linecap="round"/>'
            + '</svg>'
            + '<div class="hatly-drv-pause" style="margin-top:-4px;background:#0F172A;padding:2px 4px;border-radius:6px;border:1px solid #FFFFFF;display:'+(isMoving ? 'none' : 'flex')+';align-items:center;justify-content:center;">'
            + '<svg width="8" height="8" viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"><rect x="1.5" y="1" width="2.5" height="8" rx="1" fill="#FFFFFF"/><rect x="6" y="1" width="2.5" height="8" rx="1" fill="#FFFFFF"/></svg>'
            + '</div></div>';
          return L.divIcon({className:'foxshop-slim-pin',html:html,iconSize:[36,42],iconAnchor:[18,18]});
        }
        function makePlaceIcon(color, label, kind, dark) {
          var svg = kind === 'restaurant'
            ? '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l2-5h14l2 5"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/></svg>'
            : '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>';
          var pBg = dark ? 'rgba(15,23,42,0.94)' : 'rgba(255,255,255,0.95)';
          var pFg = dark ? '#F8FAFC' : '#0F172A';
          var html = '<div style="width:120px;height:44px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;pointer-events:none;">'
            + '<div style="font-size:10px;line-height:14px;padding:1px 6px;border-radius:999px;background:'+pBg+';color:'+pFg+';border:1px solid '+color+';white-space:nowrap;font-weight:700;margin-bottom:2px;box-shadow:0 1px 3px rgba(0,0,0,0.22);font-family:'+FONT_STACK+';">'+esc(label)+'</div>'
            + '<div style="width:18px;height:18px;border-radius:9px;background:'+color+';border:1.5px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.26);">'+svg+'</div>'
            + '<div style="width:1.5px;height:9px;background:'+color+';border-radius:1px;"></div>'
            + '</div>';
          return L.divIcon({className:'foxshop-slim-pin',html:html,iconSize:[120,44],iconAnchor:[60,44]});
        }
        // Path 1: Fast driver marker update ONLY (no route/stop/team teardown)
        window.updateDriverOnly = function(lat, lng, heading, isMoving, mode) {
          if (!lat || !lng) return;
          if (!drvMarker) {
            drvMarker = L.marker([lat, lng], {icon: makeDriverIcon(heading, isMoving), zIndexOffset: 300}).addTo(map);
            if (!hasFitted) { map.setView([lat, lng], 15); hasFitted = true; }
          } else {
            drvMarker.setLatLng([lat, lng]);
            var el = drvMarker.getElement();
            if (el) {
              var svg = el.querySelector('.hatly-drv-svg');
              if (svg) svg.style.transform = 'rotate(' + Math.round(heading || 0) + 'deg)';
              var nose = el.querySelector('.hatly-drv-nose');
              if (nose) nose.style.display = isMoving ? 'inline' : 'none';
              var pause = el.querySelector('.hatly-drv-pause');
              if (pause) pause.style.display = isMoving ? 'none' : 'flex';
            }
          }
          if (hasFitted && (followDriver || mode === 'driving')) {
            map.panTo([lat, lng], {animate: true, duration: 0.5});
          }
        };
        // Path 2: Route, stops, team, and theme update (called only when signature changes)
        window.updateRouteAndMarkers = function(p) {
          if (!p) return;
          var drv = p.drv, rest = p.rest, cust = p.cust, restLbl = p.restLbl, custLbl = p.custLbl;
          var coveredPts = p.coveredPts, remPts = p.remPts, active = !!p.active, stops = p.stops, destType = p.destType, team = p.team, dark = !!p.isDark;
          if (dark !== lastThemeApplied) {
            lastThemeApplied = dark;
            applyTileTheme(dark);
          }
          var pts = [];
          if (drv && drv.lat && drv.lng) {
            pts.push([drv.lat, drv.lng]);
            if (!drvMarker) {
              drvMarker = L.marker([drv.lat, drv.lng], {icon: makeDriverIcon(drv.heading || 0, (drv.speed || 0) > 0.5), zIndexOffset: 300}).addTo(map);
            }
          }
          if (active && rest && rest.lat && rest.lng) {
            var nextRestSig = Number(rest.lat).toFixed(5) + ',' + Number(rest.lng).toFixed(5) + ':' + (restLbl || '') + ':' + (dark ? 1 : 0);
            if (!restMarker) {
              var rIcon = makePlaceIcon('#D70F64', restLbl || 'المتجر', 'restaurant', dark);
              restMarker = L.marker([rest.lat, rest.lng], {icon:rIcon, zIndexOffset:200}).addTo(map);
              lastRestSig = nextRestSig;
            } else if (lastRestSig !== nextRestSig) {
              var rIconUpd = makePlaceIcon('#D70F64', restLbl || 'المتجر', 'restaurant', dark);
              restMarker.setLatLng([rest.lat, rest.lng]);
              restMarker.setIcon(rIconUpd);
              lastRestSig = nextRestSig;
            }
            pts.push([rest.lat, rest.lng]);
          } else if (restMarker) { map.removeLayer(restMarker); restMarker = null; lastRestSig = ''; }
          if (active && cust && cust.lat && cust.lng) {
            var nextCustSig = Number(cust.lat).toFixed(5) + ',' + Number(cust.lng).toFixed(5) + ':' + (custLbl || '') + ':' + (dark ? 1 : 0);
            if (!custMarker) {
              var cIcon = makePlaceIcon('#10B981', custLbl || 'العميل', 'customer', dark);
              custMarker = L.marker([cust.lat, cust.lng], {icon:cIcon, zIndexOffset:250}).addTo(map);
              lastCustSig = nextCustSig;
            } else if (lastCustSig !== nextCustSig) {
              var cIconUpd = makePlaceIcon('#10B981', custLbl || 'العميل', 'customer', dark);
              custMarker.setLatLng([cust.lat, cust.lng]);
              custMarker.setIcon(cIconUpd);
              lastCustSig = nextCustSig;
            }
            pts.push([cust.lat, cust.lng]);
          } else if (custMarker) { map.removeLayer(custMarker); custMarker = null; lastCustSig = ''; }
          var popupTitleColor = dark ? '#F8FAFC' : '#0F172A';
          var nextStopsSig = (stops && stops.length)
            ? stops.map(function(s){ return s.restaurant_id + ':' + s.stop_order + ':' + (s.settled?1:0) + ':' + (s.latitude||'') + ',' + (s.longitude||'') + ':' + Math.round(s.total_goods_amount||0); }).join('|') + ':' + (dark?1:0)
            : '';
          if (stops && stops.length) {
            stops.forEach(function(st) {
              if (st.latitude && st.longitude) pts.push([Number(st.latitude), Number(st.longitude)]);
            });
          }
          if (nextStopsSig !== lastStopsSig) {
            lastStopsSig = nextStopsSig;
            if (stopMarkers.length) { stopMarkers.forEach(function(m){ map.removeLayer(m); }); stopMarkers = []; }
            if (stops && stops.length) {
              stops.forEach(function(st) {
                if (!st.latitude || !st.longitude) return;
                var bg = st.settled ? '#10B981' : '#EA580C';
                var inner = st.settled
                  ? '<svg width="9" height="9" viewBox="0 0 12 12" xmlns="http://www.w3.org/2000/svg"><path d="M2.2 6.2 L5 9 L9.8 3.2" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
                  : String(st.stop_order);
                var sIcon = L.divIcon({
                  className: 'foxshop-slim-pin',
                  html: '<div style="width:20px;height:26px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;">'
                    + '<div style="width:16px;height:16px;border-radius:8px;background:'+bg+';border:1px solid #FFFFFF;color:#FFFFFF;font-size:9px;font-weight:800;line-height:1;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:'+FONT_STACK+';">'+inner+'</div>'
                    + '<div style="width:1.5px;height:9px;background:'+bg+';border-radius:1px;"></div></div>',
                  iconSize: [20, 26],
                  iconAnchor: [10, 26]
                });
                var mk = L.marker([Number(st.latitude), Number(st.longitude)], {icon: sIcon, zIndexOffset: 280}).addTo(map);
                mk.bindPopup('<div style="font-family:'+FONT_STACK+';text-align:right;font-size:12px;font-weight:700;color:'+popupTitleColor+';">'+esc(st.restaurant_name)+'<br/><span style="color:#FF6B00;">'+Math.round(st.total_goods_amount)+' ج.م</span></div>');
                stopMarkers.push(mk);
              });
            }
          }
          var nextTeamSig = (team && team.length)
            ? team.map(function(t){ return t.id + ':' + t.role + ':' + Number(t.latitude).toFixed(5) + ',' + Number(t.longitude).toFixed(5) + ':' + Math.round((t.heading||0)/5) + ':' + (Number(t.speed||0)>0.5?1:0); }).join('|')
            : '';
          if (team && team.length) {
            team.forEach(function(tm) {
              if (tm.latitude && tm.longitude) pts.push([Number(tm.latitude), Number(tm.longitude)]);
            });
          }
          if (nextTeamSig !== lastTeamSig) {
            lastTeamSig = nextTeamSig;
            if (teamMarkers.length) { teamMarkers.forEach(function(m){ map.removeLayer(m); }); teamMarkers = []; }
            if (team && team.length) {
              team.forEach(function(tm, tmIdx) {
                if (!tm.latitude || !tm.longitude) return;
                var isL = tm.role === 'LEADER';
                var cTop = isL ? '#FBBF24' : '#60A5FA';
                var cMid = isL ? '#D97706' : '#2563EB';
                var cBot = isL ? '#92400E' : '#1E3A8A';
                var sz = isL ? 34 : 30;
                var deg = Math.round(tm.heading || 0);
                var mv = Number(tm.speed || 0) > 0.5;
                var gid = 'wvtm_' + tmIdx + '_' + String(tm.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
                var nose = mv
                  ? '<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="'+cMid+'" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'
                  : '';
                var svgHtml = '<svg width="'+sz+'" height="'+sz+'" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate('+deg+'deg);filter:drop-shadow(0 2px 4px rgba(15,23,42,0.34));">'
                  + '<defs>'
                  + '<linearGradient id="bm_'+gid+'" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>'
                  + '<linearGradient id="bd_'+gid+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>'
                  + '<linearGradient id="bx_'+gid+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="'+cTop+'"/><stop offset="50%" stop-color="'+cMid+'"/><stop offset="100%" stop-color="'+cBot+'"/></linearGradient>'
                  + '<radialGradient id="hl_'+gid+'" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>'
                  + '</defs>'
                  + nose
                  + '<polygon points="20,9 13,1 27,1" fill="url(#bm_'+gid+')"/>'
                  + '<ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>'
                  + '<rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>'
                  + '<rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>'
                  + '<path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>'
                  + '<circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/><circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>'
                  + '<rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#bd_'+gid+')" stroke="#475569" stroke-width="0.7"/>'
                  + '<rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#bx_'+gid+')" stroke="#FFFFFF" stroke-width="0.9"/>'
                  + '<line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>'
                  + '<path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>'
                  + '<path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>'
                  + '<circle cx="20" cy="17.5" r="4.6" fill="url(#hl_'+gid+')" stroke="#0F172A" stroke-width="0.7"/>'
                  + '<path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/>'
                  + '</svg>';
                var tIcon = L.divIcon({
                  className: 'foxshop-slim-pin',
                  html: '<div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;">'
                    + svgHtml
                    + '<div style="margin-top:-2px;display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;border-radius:999px;background:rgba(15,23,42,0.9);color:#FFFFFF;font-size:9.5px;font-weight:700;white-space:nowrap;border:1px solid rgba(255,255,255,0.85);box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:'+FONT_STACK+';"><span style="width:5px;height:5px;border-radius:50%;background:'+cMid+';display:inline-block;"></span><span>'+esc(tm.name)+'</span></div>'
                    + '</div>',
                  iconSize: [96, 48],
                  iconAnchor: [48, 16]
                });
                var tMk = L.marker([Number(tm.latitude), Number(tm.longitude)], {icon: tIcon, zIndexOffset: 350}).addTo(map);
                teamMarkers.push(tMk);
              });
            }
          }
          var arrowFill = dark ? '#0F172A' : '#FFFFFF';
          if (active) {
            var lastStopPt = null;
            if (stops && stops.length) {
              for (var si = stops.length - 1; si >= 0; si--) {
                if (!stops[si].settled && stops[si].latitude && stops[si].longitude) {
                  lastStopPt = [Number(stops[si].latitude), Number(stops[si].longitude)];
                  break;
                }
              }
            }
            var targetPt = lastStopPt
              ? lastStopPt
              : (destType === 'RESTAURANT'
                ? ((rest && rest.lat && rest.lng) ? [rest.lat, rest.lng] : null)
                : ((cust && cust.lat && cust.lng) ? [cust.lat, cust.lng] : ((rest && rest.lat && rest.lng) ? [rest.lat, rest.lng] : null)));
            coveredLine = upsertLine(coveredLine, (coveredPts && coveredPts.length > 1) ? coveredPts : null, {color:'#10B981',weight:3.5,opacity:0.9,dashArray:'5, 5'});
            if (coveredPts && coveredPts.length > 1) {
              pts = pts.concat(coveredPts);
            }
            if (remPts && remPts.length > 1) {
              var leadPts = null;
              if (drv && drv.lat && drv.lng) {
                var dLatDiff = Math.abs(drv.lat - remPts[0][0]) + Math.abs(drv.lng - remPts[0][1]);
                if (dLatDiff > 0.00015) leadPts = [[drv.lat, drv.lng], remPts[0]];
              }
              leadLine = upsertLine(leadLine, leadPts, {color:'#38BDF8',weight:3.5,opacity:0.65,dashArray:'4, 8'});
              var tailPts = null;
              if (targetPt) {
                var rEnd = remPts[remPts.length - 1];
                var tDiff = Math.abs(rEnd[0] - targetPt[0]) + Math.abs(rEnd[1] - targetPt[1]);
                if (tDiff > 0.00015) tailPts = [rEnd, targetPt];
              }
              tailLine = upsertLine(tailLine, tailPts, {color:'#38BDF8',weight:3.5,opacity:0.65,dashArray:'4, 8'});
              glowLine = upsertLine(glowLine, remPts, {color:'#EA580C',weight:8,opacity:dark?0.28:0.2});
              routeLine = upsertLine(routeLine, remPts, {color:'#D70F64',weight:4,opacity:0.95});
              var nextArrSig = (dark?1:0) + ':' + remPts.length + ':' + remPts[0][0].toFixed(4) + ',' + remPts[0][1].toFixed(4) + ':' + remPts[remPts.length-1][0].toFixed(4) + ',' + remPts[remPts.length-1][1].toFixed(4);
              if (lastArrowsSig !== nextArrSig) {
                lastArrowsSig = nextArrSig;
                if (arrowMarkers.length) { arrowMarkers.forEach(function(m){ map.removeLayer(m); }); arrowMarkers = []; }
                var cnt = remPts.length === 2 ? 1 : Math.min(8, Math.max(2, Math.floor((remPts.length - 1) / 3)));
                for (var k = 1; k <= cnt; k++) {
                  var idx = Math.min(remPts.length - 2, Math.max(0, Math.floor((k * (remPts.length - 1)) / (cnt + 1))));
                  var p1 = remPts[idx], p2 = remPts[idx + 1];
                  var segLat = p2[0] - p1[0];
                  var segLng = (p2[1] - p1[1]) * Math.cos(((p1[0] + p2[0]) / 2) * (Math.PI / 180));
                  if (segLat === 0 && segLng === 0) continue;
                  var deg = Math.round((Math.atan2(segLng, segLat) * 180) / Math.PI);
                  var aIcon = L.divIcon({
                    className: 'foxshop-slim-pin',
                    html: '<div style="width:18px;height:18px;display:flex;align-items:center;justify-content:center;pointer-events:none;transform:rotate('+deg+'deg)"><svg width="16" height="16" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg"><circle cx="9" cy="9" r="7.5" fill="'+arrowFill+'" stroke="#D70F64" stroke-width="1.6"/><path d="M5.8 10.6 L9 6.6 L12.2 10.6" fill="none" stroke="#D70F64" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>',
                    iconSize: [18, 18],
                    iconAnchor: [9, 9]
                  });
                  arrowMarkers.push(L.marker([(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], {icon: aIcon, interactive: false, zIndexOffset: 200}).addTo(map));
                }
              }
              pts = pts.concat(remPts);
            } else {
              leadLine = upsertLine(leadLine, null, {});
              glowLine = upsertLine(glowLine, null, {});
              routeLine = upsertLine(routeLine, null, {});
              if (arrowMarkers.length) { arrowMarkers.forEach(function(m){ map.removeLayer(m); }); arrowMarkers = []; lastArrowsSig = ''; }
              var fallbackTail = null;
              if (drv && drv.lat && drv.lng && targetPt) {
                var wDiff = Math.abs(drv.lat - targetPt[0]) + Math.abs(drv.lng - targetPt[1]);
                if (wDiff > 0.00008) fallbackTail = [[drv.lat, drv.lng], targetPt];
              }
              tailLine = upsertLine(tailLine, fallbackTail, {color:'#38BDF8',weight:3.5,opacity:0.65,dashArray:'4, 8'});
            }
          } else {
            leadLine = upsertLine(leadLine, null, {});
            tailLine = upsertLine(tailLine, null, {});
            coveredLine = upsertLine(coveredLine, null, {});
            glowLine = upsertLine(glowLine, null, {});
            routeLine = upsertLine(routeLine, null, {});
            if (arrowMarkers.length) { arrowMarkers.forEach(function(m){ map.removeLayer(m); }); arrowMarkers = []; lastArrowsSig = ''; }
          }
          if (!active) { hasFittedRoute = false; lastRemKey = ''; }
          var remKey = (stops && stops.length && remPts && remPts.length) ? (remPts.length + ':' + remPts[0][0] + ',' + remPts[remPts.length - 1][0]) : '';
          var routeChanged = !!(remKey && remKey !== lastRemKey);
          var hasRouteNow = !!(active && ((remPts && remPts.length > 1) || (coveredPts && coveredPts.length > 1)));
          var allowFitBounds = !followDriver && p.cameraMode !== 'free' && p.cameraMode !== 'driving';
          if (!hasFitted || (allowFitBounds && ((hasRouteNow && !hasFittedRoute) || routeChanged))) {
            if (pts.length > 1) {
              map.fitBounds(pts, {padding:[55, 55]});
              hasFitted = true;
              if (hasRouteNow) hasFittedRoute = true;
              if (remKey) lastRemKey = remKey;
            } else if (pts.length === 1 && !hasFitted) {
              map.setView(pts[0], 15);
              hasFitted = true;
            }
          }
        };
        window.__setCameraMode = function(mode, lat, lng, allPts) {
          if (mode === 'driving') {
            followDriver = true;
            map.setView([lat, lng], 17, {animate:true});
          } else {
            followDriver = false;
            if (allPts && allPts.length > 1) {
              map.fitBounds(allPts, {padding:[55, 55], animate:true});
            } else {
              map.setView([lat, lng], 14, {animate:true});
            }
          }
        };
      </script></body></html>`;
  }, []);

  const latestRouteSigRef = useRef(routeLayerSignature);
  latestRouteSigRef.current = routeLayerSignature;

  useEffect(() => {
    if (mapEngine !== 'leaflet') {
      webViewLoadedRef.current = false;
      lastNativeRouteSigRef.current = '';
    }
  }, [mapEngine]);

  // Flush latest state immediately once Native WebView finishes loading (eliminates initial stale state race)
  const handleWebViewLoadEnd = useCallback(() => {
    webViewLoadedRef.current = true;
    if (!webViewRef.current) return;
    const payload = latestRoutePayloadRef.current;
    const drv = latestDriverRef.current;
    lastNativeRouteSigRef.current = latestRouteSigRef.current;
    webViewRef.current.injectJavaScript(
      `window.updateRouteAndMarkers && window.updateRouteAndMarkers(${JSON.stringify(payload)});` +
      (drv.hasCoord
        ? `window.updateDriverOnly && window.updateDriverOnly(${drv.lat}, ${drv.lng}, ${drv.heading}, ${drv.isMoving ? 'true' : 'false'}, ${JSON.stringify(drv.mode)});`
        : '') +
      ` true;`
    );
  }, []);

  // Native WebView Path 1: Fast driver marker update ONLY on GPS ticks
  useEffect(() => {
    if (Platform.OS === 'web' || mapEngine !== 'leaflet' || !webViewRef.current || !webViewLoadedRef.current) return;
    if (!hasDriverCoord) return;
    webViewRef.current.injectJavaScript(
      `window.updateDriverOnly && window.updateDriverOnly(${dLat}, ${dLng}, ${dHeading}, ${dIsMoving ? 'true' : 'false'}, ${JSON.stringify(cameraMode)}); true;`
    );
  }, [mapEngine, hasDriverCoord, dLat, dLng, dHeading, dIsMoving, cameraMode]);

  // Native WebView Path 2: Route, stops, team, theme update ONLY when signature changes
  useEffect(() => {
    if (Platform.OS === 'web' || mapEngine !== 'leaflet' || !webViewRef.current || !webViewLoadedRef.current) return;
    if (lastNativeRouteSigRef.current === routeLayerSignature) return;
    lastNativeRouteSigRef.current = routeLayerSignature;
    webViewRef.current.injectJavaScript(
      `window.updateRouteAndMarkers && window.updateRouteAndMarkers(${JSON.stringify(latestRoutePayloadRef.current)}); true;`
    );
  }, [mapEngine, routeLayerSignature]);

  const allTripPoints = useMemo(() => {
    const pts: [number, number][] = hasDriverCoord ? [[dLat, dLng]] : [];
    if (restCoords) pts.push([restCoords.lat, restCoords.lng]);
    if (custCoords) pts.push([custCoords.lat, custCoords.lng]);
    settlementStops.forEach((st) => {
      if (st.latitude && st.longitude) pts.push([Number(st.latitude), Number(st.longitude)]);
    });
    if (decodedRouteCoords.length > 0) pts.push(...decodedRouteCoords);
    return pts;
  }, [dLat, dLng, restCoords, custCoords, settlementStops, decodedRouteCoords]);

  const handleToggleCameraMode = useCallback(() => {
    const nextMode: 'driving' | 'overview' =
      !hasActiveTrip ? 'driving' : cameraMode === 'driving' ? 'overview' : 'driving';
    setCameraMode(nextMode);
    setCameraToggleSeq((s) => s + 1);
    followDriverRef.current = nextMode === 'driving';
    if (nextMode === 'driving' && onRequestLiveGps) {
      onRequestLiveGps();
    }

    if (Platform.OS === 'web') {
      const L = (window as any).L;
      const map = webMapRef.current;
      if (!map) return;
      if (nextMode === 'driving') {
        map.setView([dLat, dLng], 17, { animate: true });
      } else if (L && allTripPoints.length > 1) {
        map.fitBounds(L.latLngBounds(allTripPoints), { padding: [55, 55], animate: true });
      } else {
        map.setView([dLat, dLng], 14, { animate: true });
      }
    } else {
      webViewRef.current?.injectJavaScript(
        `window.__setCameraMode && window.__setCameraMode('${nextMode}', ${dLat}, ${dLng}, ${JSON.stringify(allTripPoints)}); true;`
      );
    }
  }, [hasActiveTrip, cameraMode, dLat, dLng, allTripPoints, onRequestLiveGps]);

  const handleNativeUserPan = useCallback(() => {
    setCameraMode('free');
  }, []);

  const recenterBottom = !hasActiveTrip ? bottomOffset + 58 : bottomOffset;

  return (
    <View style={[styles.mapRoot, { backgroundColor: isDark ? '#0B1120' : colors.background }]}>
      {Platform.OS === 'web' ? (
        <div
          ref={webMapContainerRef as any}
          style={{
            width: '100%',
            height: '100%',
            position: 'relative',
            zIndex: 1,
            backgroundColor: isDark ? '#0B1120' : '#F5F7FA',
          }}
        />
      ) : mapEngine === 'maplibre' && DriverMapNative ? (
        <DriverMapNative
          isDark={isDark}
          cameraMode={cameraMode}
          cameraToggleSeq={cameraToggleSeq}
          hasActiveTrip={hasActiveTrip}
          onUserPan={handleNativeUserPan}
          driverLocation={driverLocation}
          restaurantLocation={restaurantLocation}
          restaurantName={restaurantName}
          customerLocation={customerLocation}
          customerName={customerName}
          destinationLocation={destinationLocation}
          destinationName={destinationName}
          destinationType={destinationType}
          settlementStops={settlementStops}
          teamMembers={teamMembers}
          coveredCoords={routeProgress.coveredCoords}
          remainingCoords={routeProgress.remainingCoords}
        />
      ) : NativeWebView ? (
        <NativeWebView
          ref={webViewRef}
          originWhitelist={['*']}
          source={{ html: nativeHtml, baseUrl: 'https://nawlny.app' }}
          style={{ flex: 1, backgroundColor: isDark ? '#0B1120' : '#F5F7FA' }}
          javaScriptEnabled
          domStorageEnabled
          mixedContentMode="compatibility"
          userAgent="NawlnyApp/1.1 (Mobile; Android/iOS)"
          onLoadEnd={handleWebViewLoadEnd}
          onMessage={(e: any) => {
            if (e?.nativeEvent?.data === 'free') setCameraMode('free');
          }}
        />
      ) : null}

      {!hasActiveTrip && (
        <View
          style={[
            styles.standbyPill,
            {
              bottom: bottomOffset,
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <Animated.View
            style={[
              styles.standbyDot,
              {
                backgroundColor: isOnline ? colors.success : colors.textMuted,
                transform: [{ scale: pulseAnim }],
              },
            ]}
          />
          <Text style={[styles.standbyText, { color: colors.text, fontFamily: Fonts.bold }]}>
            {isOnline ? 'متصل — بانتظار طلبات جديدة' : 'غير متصل — فعّل المناوبة من الإعدادات'}
          </Text>
        </View>
      )}

      {/* Camera Mode Toggle Button (Full Route Overview <-> Driving Mode) */}
      <TouchableOpacity
        onPress={handleToggleCameraMode}
        activeOpacity={0.85}
        style={[
          styles.recenterBtn,
          {
            bottom: recenterBottom,
            backgroundColor: hasActiveTrip && cameraMode === 'driving' ? colors.primary : colors.card,
            borderColor: hasActiveTrip && cameraMode === 'driving' ? colors.primary : colors.border,
          },
        ]}
        accessibilityLabel={cameraMode === 'driving' ? 'عرض المسار كامل' : 'وضع القيادة'}
      >
        {hasActiveTrip && cameraMode === 'driving' ? (
          <Maximize2 size={18} color="#FFFFFF" />
        ) : (
          <Navigation size={18} color={colors.primary} />
        )}
      </TouchableOpacity>
    </View>
  );
});
DriverMap.displayName = 'DriverMap';

const styles = StyleSheet.create({
  mapRoot: {
    flex: 1,
    position: 'relative',
    width: '100%',
    height: '100%',
  },
  standbyPill: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    zIndex: 1000,
    elevation: 10,
  },
  standbyDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  standbyText: {
    fontSize: 13,
  },
  recenterBtn: {
    position: 'absolute',
    bottom: 24,
    left: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    elevation: 10,
  },
});

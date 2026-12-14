/**
 * DriverMap — Full-Screen In-App OSRM & Leaflet (OSM) Map for Hatly Captain
 *
 * Cross-platform (Web via Leaflet + Android/iOS via WebView) with:
 * - Initial Full Route Overview Mode (2D fitBounds)
 * - Toggle between Full Route Overview <-> Driving Mode (zoom 17 + live auto-follow)
 * - Dual-tone OSRM polyline (Emerald covered vs Hatly-Pink remaining)
 * - 3D Scooter Rider + Ultra-slim Restaurant & Customer pins
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  distanceKm?: number;
  durationMins?: number;
  steps?: NavigationStep[];
  routeProgress?: RouteProgressInfo;
  onRouteCalculated?: (stats: { distanceText: string; durationText: string }) => void;
  onRerouteNeeded?: () => void;
  hasActiveTrip?: boolean;
  isTripCardOpen?: boolean;
  onToggleTripCard?: () => void;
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

export const DriverMap: React.FC<DriverMapProps> = ({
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
  routeProgress: routeProgressProp,
  hasActiveTrip = false,
}) => {
  const { colors, mode, mapEngine } = useThemeStore();
  const { isOnline } = useShiftStore();

  const webViewRef = useRef<any>(null);
  const webMapContainerRef = useRef<HTMLDivElement | null>(null);
  const webMapRef = useRef<any>(null);
  const webLayersRef = useRef<{ drv?: any; rest?: any; cust?: any; lead?: any; tail?: any; covered?: any; glow?: any; route?: any; arrows?: any[]; stops?: any[]; fitted?: boolean; fittedRoute?: boolean; fittedMulti?: boolean; lastPoly?: string }>({});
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

  const decodedRouteCoords = useMemo(() => {
    if (!routePolyline || !routePolyline.trim()) return [];
    try {
      return polyline.decode(routePolyline) as [number, number][];
    } catch {
      return [];
    }
  }, [routePolyline]);

  const dLat = driverLocation?.latitude || 30.0444;
  const dLng = driverLocation?.longitude || 31.2357;
  const dHeading = driverLocation?.heading || 0;
  const dSpeed = driverLocation?.speed || 0;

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

  const escapeHtml = (s: string) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const createSlimPinHtml = (color: string, label: string, kind: 'driver' | 'restaurant' | 'customer', headingDeg = 0, isMoving = false) => {
    if (kind === 'driver') {
      const noseArrow = isMoving
        ? `<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="#D70F64" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`
        : '';
      return `<div style="position:relative;width:36px;height:42px;display:flex;flex-direction:column;align-items:center;justify-content:center;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.38));">
        <svg width="34" height="34" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate(${Math.round(headingDeg)}deg);transition:transform 0.35s ease;">
          <defs>
            <linearGradient id="beamG" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>
            <linearGradient id="bodyG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>
            <linearGradient id="boxG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FB7185"/><stop offset="50%" stop-color="#D70F64"/><stop offset="100%" stop-color="#881337"/></linearGradient>
            <radialGradient id="helmG" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>
          </defs>
          ${noseArrow}
          <polygon points="20,9 13,1 27,1" fill="url(#beamG)"/>
          <ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>
          <rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
          <rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
          <path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
          <circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/>
          <circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>
          <rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#bodyG)" stroke="#475569" stroke-width="0.7"/>
          <rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#boxG)" stroke="#FFFFFF" stroke-width="0.9"/>
          <line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>
          <path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>
          <path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>
          <circle cx="20" cy="17.5" r="4.6" fill="url(#helmG)" stroke="#0F172A" stroke-width="0.7"/>
          <path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/>
          <path d="M17.8 15.8 Q20 14.4 22.2 15.8" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="0.8" stroke-linecap="round"/>
        </svg>
        ${!isMoving ? '<div style="margin-top:-4px;background:#0F172A;color:#fff;font-size:8px;padding:0 4px;border-radius:6px;border:1px solid #fff;line-height:12px;">⏸</div>' : ''}
      </div>`;
    }
    const svgIcon =
      kind === 'restaurant'
        ? `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l2-5h14l2 5"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/></svg>`
        : `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>`;
    return `<div style="width:120px;height:44px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;pointer-events:none;">
      <div style="font-size:10px;line-height:14px;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,0.95);color:#0F172A;border:1px solid ${color};white-space:nowrap;font-weight:700;margin-bottom:2px;box-shadow:0 1px 3px rgba(0,0,0,0.14);font-family:sans-serif;">${escapeHtml(label)}</div>
      <div style="width:18px;height:18px;border-radius:9px;background:${color};border:1.5px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.26);">${svgIcon}</div>
      <div style="width:1.5px;height:9px;background:${color};border-radius:1px;"></div>
    </div>`;
  };

  // Web Leaflet Map setup
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    let mounted = true;

    const initLeaflet = () => {
      const L = (window as any).L;
      if (!L || !webMapContainerRef.current) return;
      if (!webMapRef.current) {
        const map = L.map(webMapContainerRef.current, { zoomControl: false, attributionControl: false }).setView([dLat, dLng], 15);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
        map.on('dragstart', () => {
          followDriverRef.current = false;
          setCameraMode('free');
        });
        webMapRef.current = map;
      }
      if (mounted) setIsLeafletReady(true);
    };

    if (!(window as any).L) {
      if (!document.querySelector('link[href*="leaflet.css"]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      script.async = true;
      script.onload = () => mounted && initLeaflet();
      document.body.appendChild(script);
    } else {
      initLeaflet();
    }

    return () => {
      mounted = false;
    };
  }, []);

  // Update Web Leaflet layers
  useEffect(() => {
    if (Platform.OS !== 'web' || !isLeafletReady || !webMapRef.current || !(window as any).L) return;
    const L = (window as any).L;
    const map = webMapRef.current;
    const layers = webLayersRef.current;
    const pts: [number, number][] = [];

    const makeIcon = (color: string, label: string, kind: 'driver' | 'restaurant' | 'customer', headingDeg = 0, isMoving = false) =>
      L.divIcon({
        className: 'foxshop-slim-pin',
        html: createSlimPinHtml(color, label, kind, headingDeg, isMoving),
        iconSize: kind === 'driver' ? [36, 42] : [120, 44],
        iconAnchor: kind === 'driver' ? [18, 18] : [60, 44],
      });

    if (driverLocation?.latitude && driverLocation?.longitude) {
      const p: [number, number] = [driverLocation.latitude, driverLocation.longitude];
      pts.push(p);
      const drvIcon = makeIcon('#0F172A', '', 'driver', dHeading, dSpeed > 0.5);
      if (!layers.drv) {
        layers.drv = L.marker(p, { icon: drvIcon, zIndexOffset: 300 }).addTo(map);
      } else {
        layers.drv.setLatLng(p).setIcon(drvIcon);
      }
      if (layers.fitted && followDriverRef.current) {
        map.panTo(p, { animate: true, duration: 0.5 });
      }
    }

    if (hasActiveTrip && restCoords) {
      const p: [number, number] = [restCoords.lat, restCoords.lng];
      pts.push(p);
      const restIcon = makeIcon('#D70F64', restLabel, 'restaurant');
      if (!layers.rest) {
        layers.rest = L.marker(p, { icon: restIcon, zIndexOffset: 200 }).addTo(map);
      } else {
        layers.rest.setLatLng(p).setIcon(restIcon);
      }
    } else if (layers.rest) {
      map.removeLayer(layers.rest);
      layers.rest = null;
    }

    if (hasActiveTrip && custCoords) {
      const p: [number, number] = [custCoords.lat, custCoords.lng];
      pts.push(p);
      const custIcon = makeIcon('#10B981', custLabel, 'customer');
      if (!layers.cust) {
        layers.cust = L.marker(p, { icon: custIcon, zIndexOffset: 250 }).addTo(map);
      } else {
        layers.cust.setLatLng(p).setIcon(custIcon);
      }
    } else if (layers.cust) {
      map.removeLayer(layers.cust);
      layers.cust = null;
    }

    if (layers.lead) { map.removeLayer(layers.lead); layers.lead = null; }
    if (layers.tail) { map.removeLayer(layers.tail); layers.tail = null; }
    if (layers.covered) { map.removeLayer(layers.covered); layers.covered = null; }
    if (layers.glow) { map.removeLayer(layers.glow); layers.glow = null; }
    if (layers.route) { map.removeLayer(layers.route); layers.route = null; }
    if (Array.isArray(layers.arrows)) {
      layers.arrows.forEach((m: any) => map.removeLayer(m));
    }
    layers.arrows = [];
    if (Array.isArray(layers.stops)) {
      layers.stops.forEach((m: any) => map.removeLayer(m));
    }
    layers.stops = [];

    if (settlementStops && settlementStops.length > 0) {
      settlementStops.forEach((st) => {
        if (!st.latitude || !st.longitude) return;
        const bg = st.settled ? '#10B981' : '#EA580C';
        const stopIcon = L.divIcon({
          className: 'foxshop-slim-pin',
          html: `<div style="width:20px;height:26px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;">
            <div style="width:16px;height:16px;border-radius:8px;background:${bg};border:1px solid #FFFFFF;color:#FFFFFF;font-size:9px;font-weight:800;line-height:1;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:sans-serif;">${st.settled ? '✓' : st.stop_order}</div>
            <div style="width:1.5px;height:9px;background:${bg};border-radius:1px;"></div>
          </div>`,
          iconSize: [20, 26],
          iconAnchor: [10, 26],
        });
        const p: [number, number] = [Number(st.latitude), Number(st.longitude)];
        const marker = L.marker(p, { icon: stopIcon, zIndexOffset: 280 }).addTo(map);
        marker.bindPopup(
          `<div style="font-family:sans-serif;text-align:right;font-size:12px;font-weight:700;">${escapeHtml(st.restaurant_name)}<br/><span style="color:#EA580C;">${Math.round(st.total_goods_amount)} ج.م</span></div>`
        );
        layers.stops!.push(marker);
        pts.push(p);
      });
    }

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
        const gid = `tm${tmIdx}`;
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
            <div style="margin-top:-2px;display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;border-radius:999px;background:rgba(15,23,42,0.9);color:#FFFFFF;font-size:9.5px;font-weight:700;white-space:nowrap;border:1px solid rgba(255,255,255,0.85);box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:sans-serif;">
              <span style="width:5px;height:5px;border-radius:50%;background:${cMid};display:inline-block;"></span>
              <span>${escapeHtml(tm.name)}</span>
            </div>
          </div>`,
          iconSize: [96, 48],
          iconAnchor: [48, 16],
        });
        const p: [number, number] = [Number(tm.latitude), Number(tm.longitude)];
        const marker = L.marker(p, { icon: tmIcon, zIndexOffset: 350 }).addTo(map);
        layers.stops!.push(marker);
        pts.push(p);
      });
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

    if (hasActiveTrip && decodedRouteCoords.length > 1) {
      if (routeProgress.coveredCoords.length > 1) {
        layers.covered = L.polyline(routeProgress.coveredCoords, {
          color: '#10B981',
          weight: 3.5,
          opacity: 0.9,
          dashArray: '5, 5',
        }).addTo(map);
      }
      if (routeProgress.remainingCoords.length > 1) {
        const remStart = routeProgress.remainingCoords[0];
        const remEnd = routeProgress.remainingCoords[routeProgress.remainingCoords.length - 1];
        if (haversineKm([dLat, dLng], remStart) > 0.015) {
          layers.lead = L.polyline([[dLat, dLng], remStart], {
            color: '#38BDF8',
            weight: 3.5,
            opacity: 0.65,
            dashArray: '4, 8',
          }).addTo(map);
        }
        if (activeTarget && haversineKm(remEnd, activeTarget) > 0.015) {
          layers.tail = L.polyline([remEnd, activeTarget], {
            color: '#38BDF8',
            weight: 3.5,
            opacity: 0.65,
            dashArray: '4, 8',
          }).addTo(map);
        }
        layers.glow = L.polyline(routeProgress.remainingCoords, { color: '#EA580C', weight: 8, opacity: 0.2 }).addTo(map);
        layers.route = L.polyline(routeProgress.remainingCoords, { color: '#D70F64', weight: 4, opacity: 0.95 }).addTo(map);
        const rem = routeProgress.remainingCoords;
        const count = rem.length === 2 ? 1 : Math.min(8, Math.max(2, Math.floor((rem.length - 1) / 3)));
        for (let k = 1; k <= count; k++) {
          const idx = Math.min(rem.length - 2, Math.max(0, Math.floor((k * (rem.length - 1)) / (count + 1))));
          const p1 = rem[idx];
          const p2 = rem[idx + 1];
          const dLat = p2[0] - p1[0];
          const dLng = (p2[1] - p1[1]) * Math.cos(((p1[0] + p2[0]) / 2) * (Math.PI / 180));
          if (dLat === 0 && dLng === 0) continue;
          const deg = Math.round((Math.atan2(dLng, dLat) * 180) / Math.PI);
          const arrowIcon = L.divIcon({
            className: 'foxshop-slim-pin',
            html: `<div style="width:18px;height:18px;display:flex;align-items:center;justify-content:center;pointer-events:none;transform:rotate(${deg}deg)"><svg width="16" height="16" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg"><circle cx="9" cy="9" r="7.5" fill="#FFFFFF" stroke="#D70F64" stroke-width="1.6"/><path d="M5.8 10.6 L9 6.6 L12.2 10.6" fill="none" stroke="#D70F64" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`,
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
      pts.push(...decodedRouteCoords);
    } else if (hasActiveTrip && activeTarget && haversineKm([dLat, dLng], activeTarget) > 0.008) {
      layers.tail = L.polyline([[dLat, dLng], activeTarget], {
        color: '#38BDF8',
        weight: 3.5,
        opacity: 0.65,
        dashArray: '4, 8',
      }).addTo(map);
    }

    if (!hasActiveTrip) {
      layers.fittedRoute = false;
      layers.fittedMulti = false;
      layers.lastPoly = '';
    }

    const hasRouteNow = hasActiveTrip && decodedRouteCoords.length > 1;
    const polyChanged = Boolean(settlementStops && settlementStops.length > 0 && routePolyline && layers.lastPoly !== routePolyline);
    if (pts.length > 1 && (!layers.fitted || (hasActiveTrip && !layers.fittedMulti) || (hasRouteNow && !layers.fittedRoute) || polyChanged)) {
      map.fitBounds(L.latLngBounds(pts), { padding: [55, 55] });
      layers.fitted = true;
      if (hasActiveTrip) layers.fittedMulti = true;
      if (hasRouteNow) layers.fittedRoute = true;
      if (routePolyline) layers.lastPoly = routePolyline;
    } else if (pts.length === 1 && !layers.fitted) {
      map.setView(pts[0], 15);
      layers.fitted = true;
    }
  }, [isLeafletReady, driverLocation, dHeading, restCoords, custCoords, restLabel, custLabel, settlementStops, teamMembers, hasActiveTrip, decodedRouteCoords, routeProgress]);

  // Native WebView HTML (Leaflet 2D)
  const nativeHtml = useMemo(() => {
    if (Platform.OS === 'web') return '';
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no"/>
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
      <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
      <style>html,body,#map{margin:0;padding:0;width:100%;height:100%;}.foxshop-slim-pin{background:transparent;border:none;}</style></head>
      <body><div id="map"></div><script>
        var map = L.map('map',{zoomControl:false,attributionControl:false}).setView([${dLat},${dLng}],15);
        L.tileLayer('${API_BASE_URL}/api/v1/auth/tiles/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);
        var drvMarker = null, restMarker = null, custMarker = null, leadLine = null, tailLine = null, coveredLine = null, glowLine = null, routeLine = null, arrowMarkers = [], stopMarkers = [];
        var hasFitted = false, hasFittedRoute = false, lastRemKey = '';
        var followDriver = false;
        map.on('dragstart', function(){ followDriver = false; if (window.ReactNativeWebView) { window.ReactNativeWebView.postMessage('free'); } });
        function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
        function makeSlimIcon(color, label, kind, headingDeg, isMoving) {
          var html = '';
          if (kind === 'driver') {
            var nose = isMoving ? '<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="#D70F64" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>' : '';
            html = '<div style="position:relative;width:36px;height:42px;display:flex;flex-direction:column;align-items:center;justify-content:center;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.38));">'
              + '<svg width="34" height="34" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate('+Math.round(headingDeg||0)+'deg);transition:transform 0.35s ease;">'
              + '<defs>'
              + '<linearGradient id="beamG" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>'
              + '<linearGradient id="bodyG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>'
              + '<linearGradient id="boxG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FB7185"/><stop offset="50%" stop-color="#D70F64"/><stop offset="100%" stop-color="#881337"/></linearGradient>'
              + '<radialGradient id="helmG" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>'
              + '</defs>'
              + nose
              + '<polygon points="20,9 13,1 27,1" fill="url(#beamG)"/>'
              + '<ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>'
              + '<rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>'
              + '<rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>'
              + '<path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>'
              + '<circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/><circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>'
              + '<rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#bodyG)" stroke="#475569" stroke-width="0.7"/>'
              + '<rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#boxG)" stroke="#FFFFFF" stroke-width="0.9"/>'
              + '<line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>'
              + '<path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>'
              + '<path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>'
              + '<circle cx="20" cy="17.5" r="4.6" fill="url(#helmG)" stroke="#0F172A" stroke-width="0.7"/>'
              + '<path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/>'
              + '<path d="M17.8 15.8 Q20 14.4 22.2 15.8" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="0.8" stroke-linecap="round"/>'
              + '</svg>' + (!isMoving ? '<div style="margin-top:-4px;background:#0F172A;color:#fff;font-size:8px;padding:0 4px;border-radius:6px;border:1px solid #fff;line-height:12px;">⏸</div>' : '') + '</div>';
          } else {
            var svg = kind === 'restaurant'
              ? '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l2-5h14l2 5"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/></svg>'
              : '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>';
            html = '<div style="width:120px;height:44px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;pointer-events:none;">'
              + '<div style="font-size:10px;line-height:14px;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,0.94);color:#0F172A;border:1px solid '+color+';white-space:nowrap;font-weight:700;margin-bottom:2px;box-shadow:0 1px 3px rgba(0,0,0,0.14);font-family:sans-serif;">'+esc(label)+'</div>'
              + '<div style="width:18px;height:18px;border-radius:9px;background:'+color+';border:1.5px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.26);">'+svg+'</div>'
              + '<div style="width:1.5px;height:9px;background:'+color+';border-radius:1px;"></div>'
              + '</div>';
          }
          return L.divIcon({className:'foxshop-slim-pin',html:html,iconSize:kind==='driver'?[36,36]:[120,44],iconAnchor:kind==='driver'?[18,18]:[60,44]});
        }
        window.__updateDriverMap = function(drv, rest, cust, restLbl, custLbl, coveredPts, remPts, active, stops, destType, team) {
          var pts = [];
          if (drv && drv.lat && drv.lng) {
            var dIcon = makeSlimIcon('#0F172A', '', 'driver', drv.heading || 0, (drv.speed || 0) > 0.5);
            if (!drvMarker) drvMarker = L.marker([drv.lat, drv.lng], {icon:dIcon, zIndexOffset:300}).addTo(map);
            else { drvMarker.setLatLng([drv.lat, drv.lng]); drvMarker.setIcon(dIcon); }
            pts.push([drv.lat, drv.lng]);
            if (hasFitted && followDriver) { map.panTo([drv.lat, drv.lng], {animate:true, duration:0.5}); }
          }
          if (active && rest && rest.lat && rest.lng) {
            var rIcon = makeSlimIcon('#D70F64', restLbl || 'المتجر', 'restaurant', 0);
            if (!restMarker) restMarker = L.marker([rest.lat, rest.lng], {icon:rIcon, zIndexOffset:200}).addTo(map);
            else { restMarker.setLatLng([rest.lat, rest.lng]); restMarker.setIcon(rIcon); }
            pts.push([rest.lat, rest.lng]);
          } else if (restMarker) { map.removeLayer(restMarker); restMarker = null; }
          if (active && cust && cust.lat && cust.lng) {
            var cIcon = makeSlimIcon('#10B981', custLbl || 'العميل', 'customer', 0);
            if (!custMarker) custMarker = L.marker([cust.lat, cust.lng], {icon:cIcon, zIndexOffset:250}).addTo(map);
            else { custMarker.setLatLng([cust.lat, cust.lng]); custMarker.setIcon(cIcon); }
            pts.push([cust.lat, cust.lng]);
          } else if (custMarker) { map.removeLayer(custMarker); custMarker = null; }
          if (leadLine) { map.removeLayer(leadLine); leadLine = null; }
          if (tailLine) { map.removeLayer(tailLine); tailLine = null; }
          if (coveredLine) { map.removeLayer(coveredLine); coveredLine = null; }
          if (glowLine) { map.removeLayer(glowLine); glowLine = null; }
          if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
          if (arrowMarkers.length) { arrowMarkers.forEach(function(m){ map.removeLayer(m); }); arrowMarkers = []; }
          if (stopMarkers.length) { stopMarkers.forEach(function(m){ map.removeLayer(m); }); stopMarkers = []; }
          if (stops && stops.length) {
            stops.forEach(function(st) {
              if (!st.latitude || !st.longitude) return;
              var bg = st.settled ? '#10B981' : '#EA580C';
              var sIcon = L.divIcon({
                className: 'foxshop-slim-pin',
                html: '<div style="width:20px;height:26px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;">'
                  + '<div style="width:16px;height:16px;border-radius:8px;background:'+bg+';border:1px solid #FFFFFF;color:#FFFFFF;font-size:9px;font-weight:800;line-height:1;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:sans-serif;">'+(st.settled ? '✓' : st.stop_order)+'</div>'
                  + '<div style="width:1.5px;height:9px;background:'+bg+';border-radius:1px;"></div></div>',
                iconSize: [20, 26],
                iconAnchor: [10, 26]
              });
              var mk = L.marker([Number(st.latitude), Number(st.longitude)], {icon: sIcon, zIndexOffset: 280}).addTo(map);
              mk.bindPopup('<div style="font-family:sans-serif;text-align:right;font-size:12px;font-weight:700;">'+esc(st.restaurant_name)+'<br/><span style="color:#EA580C;">'+Math.round(st.total_goods_amount)+' ج.م</span></div>');
              stopMarkers.push(mk);
              pts.push([Number(st.latitude), Number(st.longitude)]);
            });
          }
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
              var gid = 'wvtm' + tmIdx;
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
                  + '<div style="margin-top:-2px;display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;border-radius:999px;background:rgba(15,23,42,0.9);color:#FFFFFF;font-size:9.5px;font-weight:700;white-space:nowrap;border:1px solid rgba(255,255,255,0.85);box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:sans-serif;"><span style="width:5px;height:5px;border-radius:50%;background:'+cMid+';display:inline-block;"></span><span>'+esc(tm.name)+'</span></div>'
                  + '</div>',
                iconSize: [96, 48],
                iconAnchor: [48, 16]
              });
              var tMk = L.marker([Number(tm.latitude), Number(tm.longitude)], {icon: tIcon, zIndexOffset: 350}).addTo(map);
              stopMarkers.push(tMk);
              pts.push([Number(tm.latitude), Number(tm.longitude)]);
            });
          }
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
            if (coveredPts && coveredPts.length > 1) {
              coveredLine = L.polyline(coveredPts, {color:'#10B981',weight:3.5,opacity:0.9,dashArray:'5, 5'}).addTo(map);
              pts = pts.concat(coveredPts);
            }
            if (remPts && remPts.length > 1) {
              if (drv && drv.lat && drv.lng) {
                var dLatDiff = Math.abs(drv.lat - remPts[0][0]) + Math.abs(drv.lng - remPts[0][1]);
                if (dLatDiff > 0.00015) {
                  leadLine = L.polyline([[drv.lat, drv.lng], remPts[0]], {color:'#38BDF8',weight:3.5,opacity:0.65,dashArray:'4, 8'}).addTo(map);
                }
              }
              if (targetPt) {
                var rEnd = remPts[remPts.length - 1];
                var tDiff = Math.abs(rEnd[0] - targetPt[0]) + Math.abs(rEnd[1] - targetPt[1]);
                if (tDiff > 0.00015) {
                  tailLine = L.polyline([rEnd, targetPt], {color:'#38BDF8',weight:3.5,opacity:0.65,dashArray:'4, 8'}).addTo(map);
                }
              }
              glowLine = L.polyline(remPts, {color:'#EA580C',weight:8,opacity:0.2}).addTo(map);
              routeLine = L.polyline(remPts, {color:'#D70F64',weight:4,opacity:0.95}).addTo(map);
              var cnt = remPts.length === 2 ? 1 : Math.min(8, Math.max(2, Math.floor((remPts.length - 1) / 3)));
              for (var k = 1; k <= cnt; k++) {
                var idx = Math.min(remPts.length - 2, Math.max(0, Math.floor((k * (remPts.length - 1)) / (cnt + 1))));
                var p1 = remPts[idx], p2 = remPts[idx + 1];
                var dLat = p2[0] - p1[0];
                var dLng = (p2[1] - p1[1]) * Math.cos(((p1[0] + p2[0]) / 2) * (Math.PI / 180));
                if (dLat === 0 && dLng === 0) continue;
                var deg = Math.round((Math.atan2(dLng, dLat) * 180) / Math.PI);
                var aIcon = L.divIcon({
                  className: 'foxshop-slim-pin',
                  html: '<div style="width:18px;height:18px;display:flex;align-items:center;justify-content:center;pointer-events:none;transform:rotate('+deg+'deg)"><svg width="16" height="16" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg"><circle cx="9" cy="9" r="7.5" fill="#FFFFFF" stroke="#D70F64" stroke-width="1.6"/><path d="M5.8 10.6 L9 6.6 L12.2 10.6" fill="none" stroke="#D70F64" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>',
                  iconSize: [18, 18],
                  iconAnchor: [9, 9]
                });
                arrowMarkers.push(L.marker([(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], {icon: aIcon, interactive: false, zIndexOffset: 200}).addTo(map));
              }
              pts = pts.concat(remPts);
            } else if (drv && drv.lat && drv.lng && targetPt) {
              var wDiff = Math.abs(drv.lat - targetPt[0]) + Math.abs(drv.lng - targetPt[1]);
              if (wDiff > 0.00008) {
                tailLine = L.polyline([[drv.lat, drv.lng], targetPt], {color:'#38BDF8',weight:3.5,opacity:0.65,dashArray:'4, 8'}).addTo(map);
              }
            }
          }
          if (!active) { hasFittedRoute = false; lastRemKey = ''; }
          var remKey = (stops && stops.length && remPts && remPts.length) ? (remPts.length + ':' + remPts[0][0] + ',' + remPts[remPts.length - 1][0]) : '';
          var routeChanged = !!(remKey && remKey !== lastRemKey);
          var hasRouteNow = !!(active && ((remPts && remPts.length > 1) || (coveredPts && coveredPts.length > 1)));
          if (!hasFitted || (hasRouteNow && !hasFittedRoute) || routeChanged) {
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
        window.__updateDriverMap(
          ${JSON.stringify({ lat: dLat, lng: dLng, heading: dHeading, speed: dSpeed })},
          ${JSON.stringify(restCoords)},
          ${JSON.stringify(custCoords)},
          ${JSON.stringify(restLabel)},
          ${JSON.stringify(custLabel)},
          ${JSON.stringify(routeProgress.coveredCoords)},
          ${JSON.stringify(routeProgress.remainingCoords)},
          ${hasActiveTrip ? 'true' : 'false'},
          ${JSON.stringify(settlementStops)},
          ${JSON.stringify(destinationType || 'CUSTOMER')},
          ${JSON.stringify(teamMembers)}
        );
      </script></body></html>`;
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || mapEngine !== 'leaflet' || !webViewRef.current) return;
    webViewRef.current.injectJavaScript(
      `window.__updateDriverMap && window.__updateDriverMap(${JSON.stringify({ lat: dLat, lng: dLng, heading: dHeading, speed: dSpeed })}, ${JSON.stringify(restCoords)}, ${JSON.stringify(custCoords)}, ${JSON.stringify(restLabel)}, ${JSON.stringify(custLabel)}, ${JSON.stringify(routeProgress.coveredCoords)}, ${JSON.stringify(routeProgress.remainingCoords)}, ${hasActiveTrip ? 'true' : 'false'}, ${JSON.stringify(settlementStops)}, ${JSON.stringify(destinationType || 'CUSTOMER')}, ${JSON.stringify(teamMembers)}); true;`
    );
  }, [dLat, dLng, dHeading, restCoords, custCoords, restLabel, custLabel, settlementStops, teamMembers, routeProgress, hasActiveTrip, destinationType]);

  const allTripPoints = useMemo(() => {
    const pts: [number, number][] = [[dLat, dLng]];
    if (restCoords) pts.push([restCoords.lat, restCoords.lng]);
    if (custCoords) pts.push([custCoords.lat, custCoords.lng]);
    settlementStops.forEach((st) => {
      if (st.latitude && st.longitude) pts.push([Number(st.latitude), Number(st.longitude)]);
    });
    if (decodedRouteCoords.length > 0) pts.push(...decodedRouteCoords);
    return pts;
  }, [dLat, dLng, restCoords, custCoords, settlementStops, decodedRouteCoords]);

  const handleToggleCameraMode = () => {
    const nextMode: 'driving' | 'overview' =
      !hasActiveTrip ? 'driving' : cameraMode === 'driving' ? 'overview' : 'driving';
    setCameraMode(nextMode);
    setCameraToggleSeq((s) => s + 1);
    followDriverRef.current = nextMode === 'driving';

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
  };

  return (
    <View style={styles.mapRoot}>
      {Platform.OS === 'web' ? (
        <div ref={webMapContainerRef as any} style={{ width: '100%', height: '100%', position: 'relative', zIndex: 1 }} />
      ) : mapEngine === 'maplibre' && DriverMapNative ? (
        <DriverMapNative
          isDark={mode === 'dark'}
          cameraMode={cameraMode}
          cameraToggleSeq={cameraToggleSeq}
          hasActiveTrip={hasActiveTrip}
          onUserPan={() => setCameraMode('free')}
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
          source={{ html: nativeHtml, baseUrl: 'https://hatly.app' }}
          style={{ flex: 1 }}
          javaScriptEnabled
          domStorageEnabled
          mixedContentMode="compatibility"
          userAgent="HatlyApp/1.1 (Mobile; Android/iOS)"
          onMessage={(e: any) => {
            if (e?.nativeEvent?.data === 'free') setCameraMode('free');
          }}
        />
      ) : null}

      {!hasActiveTrip && (
        <View style={[styles.standbyPill, { backgroundColor: colors.card, borderColor: colors.border }]}>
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
            backgroundColor: hasActiveTrip && cameraMode === 'driving' ? colors.primary : colors.card,
            borderColor: hasActiveTrip && cameraMode === 'driving' ? colors.primary : colors.border,
          },
        ]}
        accessibilityLabel={cameraMode === 'driving' ? 'عرض المسار كامل' : 'وضع القيادة'}
      >
        {hasActiveTrip && cameraMode === 'overview' ? (
          <Maximize2 size={18} color={colors.text} />
        ) : (
          <Navigation size={18} color={hasActiveTrip && cameraMode === 'driving' ? '#FFFFFF' : colors.primary} />
        )}
      </TouchableOpacity>
    </View>
  );
};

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

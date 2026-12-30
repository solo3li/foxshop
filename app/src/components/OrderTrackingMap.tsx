import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform, ActivityIndicator } from 'react-native';
import polyline from '@mapbox/polyline';
import { DEFAULT_COORDINATES } from '../constants/config';
import { API_BASE_URL } from '../services/api';
import { loadLeaflet, attachOsmTileLayer, getMapVendorBaseUrl, getOsmTileUrl } from '../utils/leafletLoader';

import { OrderTrackingMapNative } from './mapNativeLoader';
import {
  getScooterMarkerSvg,
  getRestaurantMarkerSvg,
  getCustomerMarkerSvg,
} from './TrackingIcons';
import { Navigation } from 'lucide-react-native';

export interface OrderTrackingMapProps {
  restaurantLocation?: { latitude: number; longitude: number; name?: string } | null;
  customerLocation?: { latitude: number; longitude: number; address?: string } | null;
  driverLocation?: { latitude: number; longitude: number; heading?: number } | null;
  assistants?: Array<{
    id: string;
    driver_name: string;
    driver_latitude?: number | null;
    driver_longitude?: number | null;
    driver_heading?: number;
    driver_speed?: number;
  }>;
  routePolyline?: string;
  orderStatus?: string;
  isDark?: boolean;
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
) {
  if (!coords || coords.length < 2) {
    return { coveredCoords: [] as [number, number][], remainingCoords: coords || ([] as [number, number][]), coveredKm: 0, remainingKm: 0, totalKm: 0, progressPct: 0 };
  }
  const cumDist: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    cumDist.push(cumDist[i - 1] + haversineKm(coords[i - 1], coords[i]));
  }
  const totalKm = cumDist[cumDist.length - 1];
  if (!driverLat || !driverLng || totalKm <= 0) {
    return { coveredCoords: [] as [number, number][], remainingCoords: coords, coveredKm: 0, remainingKm: totalKm, totalKm, progressPct: 0 };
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
  const coveredCoords = closestIdx > 0 ? [...coords.slice(0, closestIdx), snapPt] : ([] as [number, number][]);
  const remainingCoords = [snapPt, ...coords.slice(closestIdx + 1)];
  return { coveredCoords, remainingCoords, coveredKm, remainingKm, totalKm, progressPct };
}

export const OrderTrackingMap: React.FC<OrderTrackingMapProps> = ({
  restaurantLocation,
  customerLocation,
  driverLocation,
  assistants = [],
  routePolyline,
  orderStatus,
  isDark = false,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const webViewRef = useRef<any>(null);
  const mapInstanceRef = useRef<any>(null);
  const restMarkerRef = useRef<any>(null);
  const custMarkerRef = useRef<any>(null);
  const driverMarkerRef = useRef<any>(null);
  const assistantMarkersRef = useRef<any[]>([]);
  const coveredPolylineRef = useRef<any>(null);
  const leadPolylineRef = useRef<any>(null);
  const tailPolylineRef = useRef<any>(null);
  const glowPolylineRef = useRef<any>(null);
  const routePolylineRef = useRef<any>(null);
  const arrowMarkersRef = useRef<any[]>([]);
  const hasFittedBoundsRef = useRef<boolean>(false);
  const hasFittedRouteRef = useRef<boolean>(false);

  const [leafletReady, setLeafletReady] = useState(false);
  const [cameraMode, setCameraMode] = useState<'overview' | 'driving'>('overview');
  const [cameraToggleSeq, setCameraToggleSeq] = useState(0);

  const decodedRouteCoords = useMemo(() => {
    if (!routePolyline || !routePolyline.trim()) return [];
    try {
      return polyline.decode(routePolyline) as [number, number][];
    } catch {
      return [];
    }
  }, [routePolyline]);

  const routeProgress = useMemo(
    () => computeRouteProgress(decodedRouteCoords, driverLocation?.latitude, driverLocation?.longitude),
    [decodedRouteCoords, driverLocation?.latitude, driverLocation?.longitude]
  );

  const isHeadingToStore = useMemo(() => {
    const s = (orderStatus || '').toUpperCase();
    return s === 'ACCEPTED' || s === 'ARRIVED_AT_STORE' || s === 'PREPARING' || s === 'READY' || s === 'PICKED_UP_FROM_CUSTOMER';
  }, [orderStatus]);

  const headingDirectionLabel = useMemo(() => {
    const s = (orderStatus || '').toUpperCase();
    if (s === 'PICKED_UP' || s === 'ON_THE_WAY' || s === 'ARRIVED_AT_CUSTOMER') {
      return 'الكابتن متجه إليك';
    }
    if (s === 'ACCEPTED' || s === 'ARRIVED_AT_STORE' || s === 'PREPARING' || s === 'READY') {
      return 'الكابتن متجه إلى المطعم';
    }
    return 'تتبع الكابتن المباشر';
  }, [orderStatus]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let mounted = true;
    loadLeaflet()
      .then(() => {
        if (mounted) setLeafletReady(true);
      })
      .catch((err) => {
        console.error('[OrderTrackingMap] Leaflet load error:', err);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Initialize OpenStreetMap Leaflet instance
  useEffect(() => {
    if (Platform.OS !== 'web' || !leafletReady || !mapContainerRef.current) return;
    const L = (window as any).L;
    if (!L || mapInstanceRef.current) return;

    const initialLat =
      restaurantLocation?.latitude ||
      customerLocation?.latitude ||
      driverLocation?.latitude ||
      DEFAULT_COORDINATES.latitude;
    const initialLng =
      restaurantLocation?.longitude ||
      customerLocation?.longitude ||
      driverLocation?.longitude ||
      DEFAULT_COORDINATES.longitude;

    const map = L.map(mapContainerRef.current, {
      center: [initialLat, initialLng],
      zoom: 14,
      zoomControl: false,
      attributionControl: false,
    });

    attachOsmTileLayer(L, map);

    mapInstanceRef.current = map;

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        restMarkerRef.current = null;
        custMarkerRef.current = null;
        driverMarkerRef.current = null;
        coveredPolylineRef.current = null;
        glowPolylineRef.current = null;
        routePolylineRef.current = null;
        hasFittedBoundsRef.current = false;
      }
    };
  }, [leafletReady, isDark]);

  // Update markers & OSRM polyline
  useEffect(() => {
    const map = mapInstanceRef.current;
    const L = typeof window !== 'undefined' ? (window as any).L : null;
    if (!map || !L) return;

    const points: [number, number][] = [];

    const esc = (s: string) =>
      String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const makeSlimWebPin = (color: string, label: string, kind: 'restaurant' | 'customer') => {
      const svg =
        kind === 'restaurant'
          ? '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l2-5h14l2 5"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/></svg>'
          : '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>';
      return L.divIcon({
        className: 'foxshop-slim-pin',
        html: `<div style="width:120px;height:44px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;pointer-events:none;">
          <div style="font-size:10px;line-height:14px;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,0.95);color:#0F172A;border:1px solid ${color};white-space:nowrap;font-weight:700;margin-bottom:2px;box-shadow:0 1px 3px rgba(0,0,0,0.14);font-family:sans-serif;">${esc(label)}</div>
          <div style="width:18px;height:18px;border-radius:9px;background:${color};border:1.5px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.26);">${svg}</div>
          <div style="width:1.5px;height:9px;background:${color};border-radius:1px;"></div>
        </div>`,
        iconSize: [120, 44],
        iconAnchor: [60, 44],
      });
    };

    if (restaurantLocation?.latitude && restaurantLocation?.longitude) {
      const pos: [number, number] = [restaurantLocation.latitude, restaurantLocation.longitude];
      points.push(pos);
      const icon = makeSlimWebPin('#D70F64', (restaurantLocation.name || 'المطعم').slice(0, 18), 'restaurant');
      if (!restMarkerRef.current) {
        restMarkerRef.current = L.marker(pos, { icon, zIndexOffset: 200 }).addTo(map);
      } else {
        restMarkerRef.current.setLatLng(pos).setIcon(icon);
      }
    }

    if (customerLocation?.latitude && customerLocation?.longitude) {
      const pos: [number, number] = [customerLocation.latitude, customerLocation.longitude];
      points.push(pos);
      const icon = makeSlimWebPin('#10B981', 'موقعك', 'customer');
      if (!custMarkerRef.current) {
        custMarkerRef.current = L.marker(pos, { icon, zIndexOffset: 250 }).addTo(map);
      } else {
        custMarkerRef.current.setLatLng(pos).setIcon(icon);
      }
    }

    if (driverLocation?.latitude && driverLocation?.longitude) {
      const pos: [number, number] = [driverLocation.latitude, driverLocation.longitude];
      points.push(pos);
      const deg = Math.round(driverLocation.heading || 0);
      const isMoving = Number((driverLocation as any).speed || 0) > 0.5;
      const noseArrow = isMoving
        ? `<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="#D70F64" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`
        : '';
      const icon = L.divIcon({
        className: 'foxshop-driver-marker',
        html: `<div style="position:relative;width:36px;height:42px;display:flex;flex-direction:column;align-items:center;justify-content:center;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.38));">
          <svg width="34" height="34" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate(${deg}deg);transition:transform 0.35s ease;">
            <defs>
              <linearGradient id="cBeamG" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>
              <linearGradient id="cBodyG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>
              <linearGradient id="cBoxG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FB7185"/><stop offset="50%" stop-color="#D70F64"/><stop offset="100%" stop-color="#881337"/></linearGradient>
              <radialGradient id="cHelmG" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>
            </defs>
            ${noseArrow}
            <polygon points="20,9 13,1 27,1" fill="url(#cBeamG)"/>
            <ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>
            <rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
            <rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
            <path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
            <circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/><circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>
            <rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#cBodyG)" stroke="#475569" stroke-width="0.7"/>
            <rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#cBoxG)" stroke="#FFFFFF" stroke-width="0.9"/>
            <line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>
            <path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>
            <path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>
            <circle cx="20" cy="17.5" r="4.6" fill="url(#cHelmG)" stroke="#0F172A" stroke-width="0.7"/>
            <path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/>
            <path d="M17.8 15.8 Q20 14.4 22.2 15.8" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="0.8" stroke-linecap="round"/>
          </svg>
          ${!isMoving ? '<div style="margin-top:-4px;background:#0F172A;color:#fff;font-size:8px;padding:0 4px;border-radius:6px;border:1px solid #fff;line-height:12px;">⏸</div>' : ''}
        </div>`,
        iconSize: [36, 42],
        iconAnchor: [18, 18],
      });
      if (!driverMarkerRef.current) {
        driverMarkerRef.current = L.marker(pos, { icon, zIndexOffset: 1000 }).addTo(map);
      } else {
        driverMarkerRef.current.setLatLng(pos);
        driverMarkerRef.current.setIcon(icon);
      }
    }

    assistantMarkersRef.current.forEach((m) => m.remove());
    assistantMarkersRef.current = [];
    if (assistants && assistants.length > 0) {
      assistants.forEach((a, aIdx) => {
        if (!a.driver_latitude || !a.driver_longitude) return;
        const deg = Math.round(a.driver_heading || 0);
        const mv = Number(a.driver_speed || 0) > 0.5;
        const gid = `ca${aIdx}`;
        const nose = mv
          ? `<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="#2563EB" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`
          : '';
        const aIcon = L.divIcon({
          className: 'foxshop-slim-pin',
          html: `<div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;">
            <svg width="30" height="30" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate(${deg}deg);filter:drop-shadow(0 2px 4px rgba(15,23,42,0.34));">
              <defs>
                <linearGradient id="bm_${gid}" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>
                <linearGradient id="bd_${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>
                <linearGradient id="bx_${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#60A5FA"/><stop offset="50%" stop-color="#2563EB"/><stop offset="100%" stop-color="#1E3A8A"/></linearGradient>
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
              <span style="width:5px;height:5px;border-radius:50%;background:#2563EB;display:inline-block;"></span>
              <span>${a.driver_name || 'مساعد'}</span>
            </div>
          </div>`,
          iconSize: [96, 48],
          iconAnchor: [48, 16],
        });
        const am = L.marker([Number(a.driver_latitude), Number(a.driver_longitude)], { icon: aIcon, zIndexOffset: 900 }).addTo(map);
        assistantMarkersRef.current.push(am);
      });
    }

    // Draw Dual-Tone OSRM Polyline (Covered vs Remaining)
    if (coveredPolylineRef.current) {
      coveredPolylineRef.current.remove();
      coveredPolylineRef.current = null;
    }
    if (leadPolylineRef.current) {
      leadPolylineRef.current.remove();
      leadPolylineRef.current = null;
    }
    if (tailPolylineRef.current) {
      tailPolylineRef.current.remove();
      tailPolylineRef.current = null;
    }
    if (glowPolylineRef.current) {
      glowPolylineRef.current.remove();
      glowPolylineRef.current = null;
    }
    if (routePolylineRef.current) {
      routePolylineRef.current.remove();
      routePolylineRef.current = null;
    }
    if (arrowMarkersRef.current.length > 0) {
      arrowMarkersRef.current.forEach((m) => m.remove());
      arrowMarkersRef.current = [];
    }

    const sNorm = (orderStatus || '').toUpperCase();
    const isHeadingToStore = sNorm === 'ACCEPTED' || sNorm === 'ARRIVED_AT_STORE' || sNorm === 'PREPARING' || sNorm === 'READY' || sNorm === 'PICKED_UP_FROM_CUSTOMER';
    const activeTarget: [number, number] | null = isHeadingToStore
      ? (restaurantLocation?.latitude && restaurantLocation?.longitude ? [restaurantLocation.latitude, restaurantLocation.longitude] : null)
      : (customerLocation?.latitude && customerLocation?.longitude ? [customerLocation.latitude, customerLocation.longitude] : null);

    if (decodedRouteCoords.length > 1) {
      decodedRouteCoords.forEach((pt) => points.push(pt));
      if (routeProgress.coveredCoords.length > 1) {
        coveredPolylineRef.current = L.polyline(routeProgress.coveredCoords, {
          color: '#10B981',
          weight: 3.5,
          opacity: 0.9,
          dashArray: '5, 5',
        }).addTo(map);
      }
      if (routeProgress.remainingCoords.length > 1) {
        const remStart = routeProgress.remainingCoords[0];
        const remEnd = routeProgress.remainingCoords[routeProgress.remainingCoords.length - 1];
        if (driverLocation?.latitude && driverLocation?.longitude && haversineKm([driverLocation.latitude, driverLocation.longitude], remStart) > 0.015) {
          leadPolylineRef.current = L.polyline([[driverLocation.latitude, driverLocation.longitude], remStart], {
            color: '#38BDF8',
            weight: 3.5,
            opacity: 0.65,
            dashArray: '4, 8',
          }).addTo(map);
        }
        if (activeTarget && haversineKm(remEnd, activeTarget) > 0.015) {
          tailPolylineRef.current = L.polyline([remEnd, activeTarget], {
            color: '#38BDF8',
            weight: 3.5,
            opacity: 0.65,
            dashArray: '4, 8',
          }).addTo(map);
        }
        glowPolylineRef.current = L.polyline(routeProgress.remainingCoords, {
          color: '#EA580C',
          weight: 8,
          opacity: 0.2,
        }).addTo(map);
        routePolylineRef.current = L.polyline(routeProgress.remainingCoords, {
          color: '#D70F64',
          weight: 4,
          opacity: 0.95,
        }).addTo(map);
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
          arrowMarkersRef.current.push(
            L.marker([(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], {
              icon: arrowIcon,
              interactive: false,
              zIndexOffset: 200,
            }).addTo(map)
          );
        }
      }
    } else if (driverLocation?.latitude && driverLocation?.longitude && activeTarget && haversineKm([driverLocation.latitude, driverLocation.longitude], activeTarget) > 0.008) {
      tailPolylineRef.current = L.polyline([[driverLocation.latitude, driverLocation.longitude], activeTarget], {
        color: '#38BDF8',
        weight: 3.5,
        opacity: 0.65,
        dashArray: '4, 8',
      }).addTo(map);
    }

    const hasRouteNow = decodedRouteCoords.length > 1;
    if (points.length > 1 && (!hasFittedBoundsRef.current || (hasRouteNow && !hasFittedRouteRef.current))) {
      map.fitBounds(L.latLngBounds(points), { padding: [55, 55] });
      hasFittedBoundsRef.current = true;
      if (hasRouteNow) hasFittedRouteRef.current = true;
    } else if (points.length === 1 && !hasFittedBoundsRef.current) {
      map.setView(points[0], 15);
      hasFittedBoundsRef.current = true;
    }
  }, [restaurantLocation, customerLocation, driverLocation, decodedRouteCoords, routeProgress, leafletReady]);

  const handleRecenter = useCallback(() => {
    const nextMode: 'overview' | 'driving' =
      cameraMode === 'overview' && driverLocation?.latitude && driverLocation?.longitude
        ? 'driving'
        : 'overview';
    setCameraMode(nextMode);
    setCameraToggleSeq((s) => s + 1);

    const pts: [number, number][] = [];
    if (restaurantLocation?.latitude && restaurantLocation?.longitude) {
      pts.push([restaurantLocation.latitude, restaurantLocation.longitude]);
    }
    if (customerLocation?.latitude && customerLocation?.longitude) {
      pts.push([customerLocation.latitude, customerLocation.longitude]);
    }
    if (driverLocation?.latitude && driverLocation?.longitude) {
      pts.push([driverLocation.latitude, driverLocation.longitude]);
    }
    if (decodedRouteCoords.length > 0) {
      decodedRouteCoords.forEach((p) => pts.push(p));
    }

    if (Platform.OS !== 'web') {
      webViewRef.current?.injectJavaScript(
        `window.__setTrackingCamera && window.__setTrackingCamera('${nextMode}', ${driverLocation?.latitude || 0}, ${driverLocation?.longitude || 0}, ${JSON.stringify(pts)}); true;`
      );
      return;
    }

    const map = mapInstanceRef.current;
    const L = typeof window !== 'undefined' ? (window as any).L : null;
    if (!map || !L) return;

    if (nextMode === 'driving' && driverLocation?.latitude && driverLocation?.longitude) {
      map.setView([driverLocation.latitude, driverLocation.longitude], 17, { animate: true });
    } else if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [55, 55], animate: true });
    } else if (pts.length === 1) {
      map.setView(pts[0], 15, { animate: true });
    }
  }, [cameraMode, restaurantLocation, customerLocation, driverLocation, decodedRouteCoords]);

  const nativeHtml = useMemo(() => {
    if (Platform.OS === 'web') return '';
    const rLat = restaurantLocation?.latitude || 30.0444;
    const rLng = restaurantLocation?.longitude || 31.2357;
    const cLat = customerLocation?.latitude || 0;
    const cLng = customerLocation?.longitude || 0;
    const dLat = driverLocation?.latitude || 0;
    const dLng = driverLocation?.longitude || 0;
    const dHead = driverLocation?.heading || 0;
    const vendorBase = getMapVendorBaseUrl();
    const tileUrl = getOsmTileUrl();
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no"/>
      <link rel="stylesheet" href="${vendorBase}/leaflet.css"/>
      <script src="${vendorBase}/leaflet.js"></script>
      <style>html,body,#map{margin:0;padding:0;width:100%;height:100%;}.foxshop-slim-pin{background:transparent;border:none;}</style></head>
      <body><div id="map"></div><script>
        var map = L.map('map',{zoomControl:false,attributionControl:false}).setView([${rLat},${rLng}],14);
        L.tileLayer('${tileUrl}',{maxZoom:19}).addTo(map);
        var restMarker = null, custMarker = null, drvMarker = null, asstMarkers = [], leadLine = null, tailLine = null, coveredLine = null, glowLine = null, routeLine = null, arrowMarkers = [];
        var hasFitted = false;
        function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
        function makeSlimIcon(color, label, kind, headingDeg, isMoving) {
          var html = '';
          if (kind === 'driver') {
            var nose = isMoving ? '<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="#D70F64" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>' : '';
            html = '<div style="position:relative;width:36px;height:42px;display:flex;flex-direction:column;align-items:center;justify-content:center;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.38));">'
              + '<svg width="34" height="34" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate('+Math.round(headingDeg||0)+'deg);transition:transform 0.35s ease;">'
              + '<defs>'
              + '<linearGradient id="nBeamG" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>'
              + '<linearGradient id="nBodyG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>'
              + '<linearGradient id="nBoxG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FB7185"/><stop offset="50%" stop-color="#D70F64"/><stop offset="100%" stop-color="#881337"/></linearGradient>'
              + '<radialGradient id="nHelmG" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>'
              + '</defs>'
              + nose
              + '<polygon points="20,9 13,1 27,1" fill="url(#nBeamG)"/>'
              + '<ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>'
              + '<rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>'
              + '<rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>'
              + '<path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>'
              + '<circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/><circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>'
              + '<rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#nBodyG)" stroke="#475569" stroke-width="0.7"/>'
              + '<rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#nBoxG)" stroke="#FFFFFF" stroke-width="0.9"/>'
              + '<line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>'
              + '<path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>'
              + '<path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>'
              + '<circle cx="20" cy="17.5" r="4.6" fill="url(#nHelmG)" stroke="#0F172A" stroke-width="0.7"/>'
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
        window.__updateTracking = function(r, c, d, coveredPts, remPts, isToStore, assts) {
          var pts = [];
          if (r && r.lat && r.lng) {
            var rIcon = makeSlimIcon('#D70F64', r.name || 'المطعم', 'restaurant', 0);
            if (!restMarker) restMarker = L.marker([r.lat,r.lng],{icon:rIcon,zIndexOffset:200}).addTo(map);
            else { restMarker.setLatLng([r.lat,r.lng]); restMarker.setIcon(rIcon); }
            pts.push([r.lat,r.lng]);
          }
          if (c && c.lat && c.lng) {
            var cIcon = makeSlimIcon('#10B981', 'موقعك', 'customer', 0);
            if (!custMarker) custMarker = L.marker([c.lat,c.lng],{icon:cIcon,zIndexOffset:250}).addTo(map);
            else { custMarker.setLatLng([c.lat,c.lng]); custMarker.setIcon(cIcon); }
            pts.push([c.lat,c.lng]);
          }
          if (d && d.lat && d.lng) {
            var dIcon = makeSlimIcon('#0F172A', '', 'driver', d.heading || 0, (d.speed || 0) > 0.5);
            if (!drvMarker) drvMarker = L.marker([d.lat,d.lng],{icon:dIcon,zIndexOffset:300}).addTo(map);
            else { drvMarker.setLatLng([d.lat,d.lng]); drvMarker.setIcon(dIcon); }
            pts.push([d.lat,d.lng]);
          }
          asstMarkers.forEach(function(m){ map.removeLayer(m); });
          asstMarkers = [];
          if (assts && assts.length) {
            assts.forEach(function(a, aIdx) {
              if (!a.driver_latitude || !a.driver_longitude) return;
              var deg = Math.round(a.driver_heading || 0);
              var mv = Number(a.driver_speed || 0) > 0.5;
              var gid = 'wca' + aIdx;
              var nose = mv
                ? '<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="#2563EB" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'
                : '';
              var svgHtml = '<svg width="30" height="30" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform:rotate('+deg+'deg);filter:drop-shadow(0 2px 4px rgba(15,23,42,0.34));">'
                + '<defs>'
                + '<linearGradient id="bm_'+gid+'" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>'
                + '<linearGradient id="bd_'+gid+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>'
                + '<linearGradient id="bx_'+gid+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#60A5FA"/><stop offset="50%" stop-color="#2563EB"/><stop offset="100%" stop-color="#1E3A8A"/></linearGradient>'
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
              var aIcon = L.divIcon({
                className: 'foxshop-slim-pin',
                html: '<div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;">'
                  + svgHtml
                  + '<div style="margin-top:-2px;display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;border-radius:999px;background:rgba(15,23,42,0.9);color:#FFFFFF;font-size:9.5px;font-weight:700;white-space:nowrap;border:1px solid rgba(255,255,255,0.85);box-shadow:0 1px 4px rgba(0,0,0,0.28);font-family:sans-serif;"><span style="width:5px;height:5px;border-radius:50%;background:#2563EB;display:inline-block;"></span><span>'+esc(a.driver_name || 'مساعد')+'</span></div>'
                  + '</div>',
                iconSize: [96, 48],
                iconAnchor: [48, 16]
              });
              asstMarkers.push(L.marker([Number(a.driver_latitude), Number(a.driver_longitude)], {icon:aIcon, zIndexOffset:290}).addTo(map));
              pts.push([Number(a.driver_latitude), Number(a.driver_longitude)]);
            });
          }
          if (leadLine) { map.removeLayer(leadLine); leadLine = null; }
          if (tailLine) { map.removeLayer(tailLine); tailLine = null; }
          if (coveredLine) { map.removeLayer(coveredLine); coveredLine = null; }
          if (glowLine) { map.removeLayer(glowLine); glowLine = null; }
          if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
          if (arrowMarkers.length) { arrowMarkers.forEach(function(m){ map.removeLayer(m); }); arrowMarkers = []; }
          if (coveredPts && coveredPts.length > 1) {
            coveredLine = L.polyline(coveredPts, {color:'#10B981',weight:3.5,opacity:0.9,dashArray:'5, 5'}).addTo(map);
            pts = pts.concat(coveredPts);
          }
          var targetPt = isToStore
            ? ((r && r.lat && r.lng) ? [r.lat, r.lng] : null)
            : ((c && c.lat && c.lng) ? [c.lat, c.lng] : ((r && r.lat && r.lng) ? [r.lat, r.lng] : null));
          if (remPts && remPts.length > 1) {
            if (d && d.lat && d.lng) {
              if (Math.abs(d.lat - remPts[0][0]) + Math.abs(d.lng - remPts[0][1]) > 0.00015) {
                leadLine = L.polyline([[d.lat, d.lng], remPts[0]], {color:'#38BDF8',weight:3.5,opacity:0.65,dashArray:'4, 8'}).addTo(map);
              }
            }
            if (targetPt) {
              var rEnd = remPts[remPts.length - 1];
              if (Math.abs(rEnd[0] - targetPt[0]) + Math.abs(rEnd[1] - targetPt[1]) > 0.00015) {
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
          } else if (d && d.lat && d.lng && targetPt) {
            if (Math.abs(d.lat - targetPt[0]) + Math.abs(d.lng - targetPt[1]) > 0.00008) {
              tailLine = L.polyline([[d.lat, d.lng], targetPt], {color:'#38BDF8',weight:3.5,opacity:0.65,dashArray:'4, 8'}).addTo(map);
            }
          }
          if (!hasFitted) {
            if (pts.length > 1) { map.fitBounds(pts,{padding:[42,42]}); hasFitted = true; }
            else if (pts.length === 1) { map.setView(pts[0],15); hasFitted = true; }
          }
        };
        window.__setTrackingCamera = function(mode, lat, lng, allPts) {
          if (mode === 'driving' && lat && lng) {
            map.setView([lat, lng], 17, { animate: true });
          } else if (allPts && allPts.length > 1) {
            map.fitBounds(L.latLngBounds(allPts), { padding: [55, 55], animate: true });
          } else if (allPts && allPts.length === 1) {
            map.setView(allPts[0], 15, { animate: true });
          }
        };
        window.__updateTracking(
          ${restaurantLocation ? JSON.stringify({ lat: rLat, lng: rLng, name: restaurantLocation.name || 'المطعم' }) : 'null'},
          ${cLat && cLng ? JSON.stringify({ lat: cLat, lng: cLng }) : 'null'},
          ${dLat && dLng ? JSON.stringify({ lat: dLat, lng: dLng, heading: dHead }) : 'null'},
          ${JSON.stringify(routeProgress.coveredCoords)},
          ${JSON.stringify(routeProgress.remainingCoords)},
          ${isHeadingToStore ? 'true' : 'false'},
          ${JSON.stringify(assistants)}
        );
      </script></body></html>`;
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || !webViewRef.current) return;
    const payload = {
      r: restaurantLocation ? { lat: restaurantLocation.latitude, lng: restaurantLocation.longitude, name: restaurantLocation.name || 'المطعم' } : null,
      c: customerLocation?.latitude && customerLocation?.longitude ? { lat: customerLocation.latitude, lng: customerLocation.longitude } : null,
      d: driverLocation?.latitude && driverLocation?.longitude ? { lat: driverLocation.latitude, lng: driverLocation.longitude, heading: driverLocation.heading || 0, speed: (driverLocation as any).speed || 0 } : null,
      covered: routeProgress.coveredCoords,
      rem: routeProgress.remainingCoords,
    };
    webViewRef.current.injectJavaScript(
      `window.__updateTracking && window.__updateTracking(${JSON.stringify(payload.r)}, ${JSON.stringify(payload.c)}, ${JSON.stringify(payload.d)}, ${JSON.stringify(payload.covered)}, ${JSON.stringify(payload.rem)}, ${isHeadingToStore ? 'true' : 'false'}, ${JSON.stringify(assistants)}); true;`
    );
  }, [restaurantLocation, customerLocation, driverLocation, assistants, routeProgress, isHeadingToStore]);

  if (Platform.OS !== 'web' && OrderTrackingMapNative) {
    return (
      <View style={styles.container}>
        <OrderTrackingMapNative
          isDark={isDark}
          cameraMode={cameraMode}
          cameraToggleSeq={cameraToggleSeq}
          isHeadingToStore={isHeadingToStore}
          onUserPan={() => setCameraMode('overview')}
          restaurantLocation={restaurantLocation}
          customerLocation={customerLocation}
          driverLocation={driverLocation}
          assistants={assistants}
          coveredCoords={routeProgress.coveredCoords}
          remainingCoords={routeProgress.remainingCoords}
        />
        <TouchableOpacity
          onPress={handleRecenter}
          style={[
            styles.recenterBtn,
            {
              backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
              borderColor: isDark ? '#334155' : '#E2E8F0',
            },
          ]}
          activeOpacity={0.85}
        >
          <Navigation size={15} color="#D70F64" />
          <Text style={[styles.recenterText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
            {cameraMode === 'driving' ? 'المسار الكامل' : 'وضع القيادة'}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <div
        ref={(el) => {
          mapContainerRef.current = el;
        }}
        style={{ width: '100%', height: '100%', minHeight: 300, position: 'relative', zIndex: 1 }}
      />

      {!leafletReady && (
        <View style={styles.loaderOverlay}>
          <ActivityIndicator size="large" color="#D70F64" />
          <Text style={styles.loaderText}>جاري تحميل خريطة التتبع الحية (OSM)...</Text>
        </View>
      )}

      {leafletReady && (
        <TouchableOpacity
          onPress={handleRecenter}
          style={[
            styles.recenterBtn,
            {
              backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
              borderColor: isDark ? '#334155' : '#E2E8F0',
            },
          ]}
          activeOpacity={0.85}
        >
          <Navigation size={15} color="#D70F64" />
          <Text style={[styles.recenterText, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
            {cameraMode === 'driving' ? 'المسار الكامل' : 'وضع القيادة'}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  fallbackBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loaderOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(248, 250, 252, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    zIndex: 500,
  },
  loaderText: {
    color: '#334155',
    fontSize: 13,
    fontWeight: '700',
  },
  recenterBtn: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    height: 36,
    zIndex: 1000,
    elevation: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 13,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
  },
  recenterText: {
    color: '#0F172A',
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    fontWeight: '700',
  },
  progressPill: {
    position: 'absolute',
    top: 86,
    left: 12,
    right: 12,
    zIndex: 1000,
    elevation: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E2E8F0',
  },
  progressHeaderRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  progressDirText: {
    color: '#D70F64',
    fontSize: 12,
    fontWeight: '700',
  },
  progressStatsText: {
    color: '#334155',
    fontSize: 11,
    fontWeight: '600',
  },
  progressTrack: {
    height: 3,
    width: '100%',
    backgroundColor: '#E2E8F0',
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#D70F64',
    borderRadius: 2,
  },
});

import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  Bike,
  Car,
  Phone,
  Navigation,
  AlertTriangle,
  Search,
  Layers,
  MapPin,
  Store,
  X,
  Route,
  Maximize2,
  Send,
  Crosshair,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { toast } from 'sonner';
import type { DriverRadarItem } from '../types';
import { escapeHtml, formatEGP, formatVehicleType } from '../utils/format';
import { buildTileAttribution, buildTileUrl, useLiveMapConfig } from '../utils/mapConfig';
import { MapSettingsModal } from './MapSettingsModal';

if (typeof window !== 'undefined') {
  (window as any).L = L;
}

const DEFAULT_CENTER: [number, number] = [30.1200, 31.6100]; // Cairo / Al-Shorouk fallback

interface RadarMapProps {
  drivers: DriverRadarItem[];
  codCeiling: number;
  focusDriverId?: string | null;
  onSelectDriverForDispatch?: (driver: DriverRadarItem) => void;
  onOpenMapSettings?: () => void;
}

function decodePolyline(str: string): [number, number][] {
  let index = 0;
  let lat = 0;
  let lng = 0;
  const coordinates: [number, number][] = [];
  while (index < str.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dlat;
    shift = 0;
    result = 0;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dlng;
    coordinates.push([lat / 1e5, lng / 1e5]);
  }
  return coordinates;
}

function getDriverVisualMeta(driver: DriverRadarItem) {
  let bgColor = '#10b981'; // emerald available
  let statusText = 'متصل ومستعد';

  if (driver.is_settling_custody || driver.work_mode === 'SETTLING_CUSTODY') {
    bgColor = '#ea580c'; // orange settling custody
    statusText = 'في رحلة تصفية عهد';
  } else if (driver.active_return || driver.work_mode === 'RETURNING_ORDER') {
    bgColor = '#9333ea'; // purple returning order
    statusText = 'في رحلة إرجاع مرتجع';
  } else if (driver.active_role === 'ASSISTANT') {
    bgColor = '#2563eb'; // royal blue assistant
    statusText = 'مساعد في توصيل طلب';
  } else if (driver.is_busy || driver.active_trip) {
    bgColor = '#f59e0b'; // amber busy
    statusText = driver.active_role === 'LEADER' ? 'قائد رحلة توصيل' : 'في رحلة توصيل طلب';
  } else if (!driver.is_online) {
    bgColor = '#64748b'; // slate offline
    statusText = 'غير متصل';
  }

  if (driver.is_over_limit) {
    bgColor = '#ef4444'; // red debt exceeded
  }

  return { bgColor, statusText };
}

function buildDriverIcon(driver: DriverRadarItem, isSelected: boolean): L.DivIcon {
  const { bgColor } = getDriverVisualMeta(driver);
  const headingDeg = Math.round(driver.heading || 0);
  const isMoving = Number(driver.speed || 0) > 0.5;
  const gid = driver.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'drv';
  const isAssistantRole = driver.active_role === 'ASSISTANT';
  const boxTop = isAssistantRole ? '#60A5FA' : '#FB7185';
  const boxMid = isAssistantRole ? '#2563EB' : '#D70F64';
  const boxBot = isAssistantRole ? '#1E3A8A' : '#881337';
  const scooterSize = isSelected ? (isAssistantRole ? 38 : 42) : isAssistantRole ? 31 : 36;
  const safeName = escapeHtml(driver.name);

  const arrowHead = isMoving
    ? `<path d="M14.5 5.8 L20 0.6 L25.5 5.8" fill="none" stroke="${boxMid}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.2 7.2 L20 3.4 L23.8 7.2" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`
    : '';

  const pauseIconSvg = !isMoving
    ? `<svg width="8" height="8" viewBox="0 0 10 10" fill="none" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;opacity:0.9;"><rect x="2" y="1.5" width="2.2" height="7" rx="0.8" fill="#ffffff"/><rect x="5.8" y="1.5" width="2.2" height="7" rx="0.8" fill="#ffffff"/></svg>`
    : '';

  const riderSvg = `
    <svg data-rider-svg="1" width="${scooterSize}" height="${scooterSize}" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" style="transform: rotate(${headingDeg}deg); transition: transform 0.35s ease; filter: drop-shadow(0 3px 5px rgba(15,23,42,0.38));">
      <defs>
        <linearGradient id="beam_${gid}" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.45"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></linearGradient>
        <linearGradient id="body_${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="55%" stop-color="#0F172A"/><stop offset="100%" stop-color="#020617"/></linearGradient>
        <linearGradient id="box_${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${boxTop}"/><stop offset="50%" stop-color="${boxMid}"/><stop offset="100%" stop-color="${boxBot}"/></linearGradient>
        <radialGradient id="helm_${gid}" cx="38%" cy="32%" r="65%"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="60%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#64748B"/></radialGradient>
      </defs>
      ${arrowHead}
      <polygon points="20,9 13,1 27,1" fill="url(#beam_${gid})"/>
      <ellipse cx="20" cy="22" rx="7.5" ry="13.5" fill="rgba(2,6,23,0.22)"/>
      <rect x="18" y="6" width="4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
      <rect x="17.8" y="29" width="4.4" height="7" rx="2" fill="#0F172A" stroke="#475569" stroke-width="0.6"/>
      <path d="M12.5 12.5 Q20 10 27.5 12.5" fill="none" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
      <circle cx="12.5" cy="12.5" r="1.4" fill="#0F172A"/><circle cx="27.5" cy="12.5" r="1.4" fill="#0F172A"/>
      <rect x="15.2" y="10" width="9.6" height="19" rx="4.8" fill="url(#body_${gid})" stroke="#475569" stroke-width="0.7"/>
      <rect x="14.5" y="23.5" width="11" height="8.5" rx="2.4" fill="url(#box_${gid})" stroke="#FFFFFF" stroke-width="0.9"/>
      <line x1="16" y1="25" x2="24" y2="25" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-linecap="round"/>
      <path d="M14 18.5 C14 14.8 26 14.8 26 18.5 L24.5 22.5 C22 23.5 18 23.5 15.5 22.5 Z" fill="#1E293B" stroke="#64748B" stroke-width="0.6"/>
      <path d="M14.5 16.5 L14 12.8 M25.5 16.5 L26 12.8" stroke="#334155" stroke-width="2" stroke-linecap="round"/>
      <circle cx="20" cy="17.5" r="4.6" fill="url(#helm_${gid})" stroke="#0F172A" stroke-width="0.7"/>
      <path d="M16.5 15.2 Q20 12.6 23.5 15.2" fill="none" stroke="#0F172A" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M17.8 15.8 Q20 14.4 22.2 15.8" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="0.8" stroke-linecap="round"/>
    </svg>
  `;

  const iconHtml = `
    <div style="position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; font-family: 'Tajawal', sans-serif;">
      <div style="position: relative; display: flex; align-items: center; justify-content: center;">
        ${riderSvg}
        ${
          driver.is_over_limit
            ? `<div style="position: absolute; top: -4px; right: -8px; background: #ef4444; color: #fff; font-size: 8px; font-weight: bold; padding: 0 4px; border-radius: 5px; border: 1px solid #fff;">سقف</div>`
            : ''
        }
      </div>
      <div style="
        margin-top: 1px;
        background: rgba(15, 23, 42, 0.92);
        color: #ffffff;
        font-size: 9.5px;
        font-weight: 800;
        padding: 1px 6px;
        border-radius: 999px;
        border: 1.5px solid ${bgColor};
        white-space: nowrap;
        display: flex;
        align-items: center;
        gap: 4px;
        box-shadow: 0 2px 5px rgba(0,0,0,0.24);
      "><span style="width: 6px; height: 6px; border-radius: 3px; background: ${bgColor}; display: inline-block; flex-shrink: 0;"></span>${pauseIconSvg}${safeName}</div>
    </div>
  `;

  return L.divIcon({
    className: 'custom-driver-pin',
    html: iconHtml,
    iconSize: [96, 62],
    iconAnchor: [48, 22],
    popupAnchor: [0, -22],
  });
}

function buildDriverPopupHtml(driver: DriverRadarItem): string {
  const { bgColor, statusText } = getDriverVisualMeta(driver);
  const safeName = escapeHtml(driver.name);
  const safePhone = escapeHtml(driver.phone_number || '');
  const safeVehicle = escapeHtml(formatVehicleType(driver.vehicle_type, driver.vehicle_type_display));
  const safePlate = escapeHtml(driver.license_plate || 'بدون لوحة');
  const safeRating = escapeHtml(driver.rating);
  const safeDelivered = escapeHtml(driver.total_delivered_orders);
  const safeCash = escapeHtml(formatEGP(driver.cash_in_hand));
  const safeCeiling = escapeHtml(formatEGP(driver.cod_max_ceiling));

  return `
    <div style="font-family: 'Tajawal', sans-serif; min-width: 210px; text-align: right; direction: rtl; color: #0f172a;">
      <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin-bottom: 8px; gap: 8px;">
        <strong style="color: #0f172a; font-size: 13px;">${safeName}</strong>
        <span style="font-size: 10px; padding: 2px 7px; border-radius: 8px; font-weight: bold; background: ${bgColor}18; color: ${bgColor}; white-space: nowrap;">
          ${escapeHtml(statusText)}
        </span>
      </div>
      <div style="font-size: 11px; color: #475569; line-height: 1.7;">
        <div><strong>الهاتف:</strong> ${
          safePhone
            ? `<a href="tel:${safePhone}" style="color: #0284c7; font-weight: bold; text-decoration: none;">${safePhone}</a>`
            : '—'
        }</div>
        <div><strong>المركبة:</strong> ${safeVehicle} (${safePlate})</div>
        <div><strong>التقييم:</strong> ${safeRating} من 5 (${safeDelivered} طلب)</div>
        <div style="margin-top: 4px; padding: 4px 8px; border-radius: 6px; background: #f8fafc; border: 1px solid #e2e8f0;">
          <strong>الكاش بيده:</strong> <span style="font-weight: bold; color: ${driver.is_over_limit ? '#ef4444' : '#10b981'};">${safeCash}</span>
          <span style="font-size: 10px; color: #64748b;"> / سقف ${safeCeiling}</span>
        </div>
      </div>
    </div>
  `;
}

function makeSlimPin(color: string, label: string, kind: 'restaurant' | 'customer'): L.DivIcon {
  const safeLabel = escapeHtml(label);
  const svgIcon =
    kind === 'restaurant'
      ? `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l2-5h14l2 5"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/></svg>`
      : `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>`;
  return L.divIcon({
    className: 'custom-stop-marker',
    html: `<div style="width:120px;height:44px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;pointer-events:none;font-family:'Tajawal',sans-serif;">
      <div style="font-size:10px;line-height:14px;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,0.95);color:#0F172A;border:1px solid ${color};white-space:nowrap;font-weight:700;margin-bottom:2px;box-shadow:0 1px 3px rgba(0,0,0,0.14);max-width:118px;overflow:hidden;text-overflow:ellipsis;">${safeLabel}</div>
      <div style="width:18px;height:18px;border-radius:9px;background:${color};border:1.5px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.26);">${svgIcon}</div>
      <div style="width:1.5px;height:9px;background:${color};border-radius:1px;"></div>
    </div>`,
    iconSize: [120, 44],
    iconAnchor: [60, 44],
  });
}

export const RadarMap: React.FC<RadarMapProps> = ({
  drivers,
  codCeiling,
  focusDriverId,
  onSelectDriverForDispatch,
  onOpenMapSettings,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);

  // Persistent Leaflet refs (no teardown on GPS ticks)
  const leafletMapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const leafletMarkersLayerRef = useRef<L.LayerGroup | null>(null);
  const driverMarkersMapRef = useRef<Map<string, L.Marker>>(new Map());
  const driverMetaMapRef = useRef<Map<string, { iconKey: string; popupKey: string; heading: number }>>(new Map());
  const leafletRouteLayerRef = useRef<L.LayerGroup | null>(null);
  const hasInitialFitRef = useRef<boolean>(false);
  const liveMapConfig = useLiveMapConfig();
  const [showMapSettings, setShowMapSettings] = useState(false);

  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<'overview' | 'driving'>('overview');
  const [filterMode, setFilterMode] = useState<'all' | 'online' | 'busy' | 'returning' | 'settling' | 'over_debt'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Memoized counts for filter toolbar
  const filterCounts = useMemo(() => {
    let online = 0;
    let busy = 0;
    let returning = 0;
    let settling = 0;
    let overDebt = 0;
    for (const d of drivers) {
      if (d.is_online && !d.is_busy) online++;
      if (d.is_busy) busy++;
      if (d.active_return || d.work_mode === 'RETURNING_ORDER') returning++;
      if (d.is_settling_custody || d.work_mode === 'SETTLING_CUSTODY') settling++;
      if (d.is_over_limit) overDebt++;
    }
    return { all: drivers.length, online, busy, returning, settling, overDebt };
  }, [drivers]);

  // Memoized filtered drivers
  const filteredDrivers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return drivers.filter((d) => {
      if (filterMode === 'online' && (!d.is_online || d.is_busy)) return false;
      if (filterMode === 'busy' && !d.is_busy) return false;
      if (filterMode === 'returning' && !(d.active_return || d.work_mode === 'RETURNING_ORDER')) return false;
      if (filterMode === 'settling' && !(d.is_settling_custody || d.work_mode === 'SETTLING_CUSTODY')) return false;
      if (filterMode === 'over_debt' && !d.is_over_limit) return false;

      if (q) {
        return (
          (d.name || '').toLowerCase().includes(q) ||
          (d.phone_number || '').includes(q) ||
          (d.license_plate || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [drivers, filterMode, searchQuery]);

  const selectedDriver = useMemo(
    () => (selectedDriverId ? drivers.find((d) => d.id === selectedDriverId) || null : null),
    [drivers, selectedDriverId]
  );

  // Sync focusDriverId from parent (e.g., from SettlementRoutesPanel)
  useEffect(() => {
    if (!focusDriverId) return;
    const target = drivers.find((d) => d.id === focusDriverId);
    if (target) {
      setSelectedDriverId(target.id);
      setIsDrawerOpen(true);
      if (leafletMapRef.current && target.latitude && target.longitude) {
        leafletMapRef.current.setView([target.latitude, target.longitude], 15, { animate: true });
      }
    }
  }, [focusDriverId]);

  // Initialize Leaflet Map once and destroy cleanly on unmount
  useEffect(() => {
    if (!mapContainerRef.current || leafletMapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 12,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    tileLayerRef.current = L.tileLayer(buildTileUrl(liveMapConfig), {
      attribution: buildTileAttribution(liveMapConfig),
      maxZoom: 19,
    }).addTo(map);

    leafletMarkersLayerRef.current = L.layerGroup().addTo(map);
    leafletRouteLayerRef.current = L.layerGroup().addTo(map);
    leafletMapRef.current = map;

    return () => {
      driverMarkersMapRef.current.clear();
      driverMetaMapRef.current.clear();
      tileLayerRef.current = null;
      leafletMarkersLayerRef.current = null;
      leafletRouteLayerRef.current = null;
      hasInitialFitRef.current = false;
      map.remove();
      leafletMapRef.current = null;
    };
  }, []);

  // Swap tile layer live when map provider or config version changes (zero teardown, keeps all markers & popups)
  useEffect(() => {
    const map = leafletMapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    tileLayerRef.current = L.tileLayer(buildTileUrl(liveMapConfig), {
      attribution: buildTileAttribution(liveMapConfig),
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [liveMapConfig.effective_map_tiles_provider, liveMapConfig.map_config_version]);

  // In-place driver marker reconciliation (NO clearLayers(), NO popup closing, NO camera hijack!)
  useEffect(() => {
    const map = leafletMapRef.current;
    const markersLayer = leafletMarkersLayerRef.current;
    if (!map || !markersLayer) return;

    const markersMap = driverMarkersMapRef.current;
    const metaMap = driverMetaMapRef.current;
    const visibleIds = new Set<string>();
    const initialBounds = L.latLngBounds([]);

    filteredDrivers.forEach((driver) => {
      visibleIds.add(driver.id);
      const lat = driver.latitude || DEFAULT_CENTER[0];
      const lng = driver.longitude || DEFAULT_CENTER[1];
      initialBounds.extend([lat, lng]);

      const isSelected = selectedDriverId === driver.id;
      const isMoving = Number(driver.speed || 0) > 0.5;
      const headingDeg = Math.round(driver.heading || 0);
      const { bgColor } = getDriverVisualMeta(driver);

      const iconKey = `${bgColor}|${isSelected ? 1 : 0}|${isMoving ? 1 : 0}|${driver.active_role || ''}|${driver.is_over_limit ? 1 : 0}|${driver.name}`;
      const popupKey = `${driver.name}|${bgColor}|${driver.phone_number}|${driver.cash_in_hand}|${driver.total_delivered_orders}|${driver.is_over_limit ? 1 : 0}|${driver.rating}`;

      const existingMarker = markersMap.get(driver.id);
      const prevMeta = metaMap.get(driver.id);

      if (existingMarker && prevMeta) {
        // Update GPS coordinates IN-PLACE without touching open popups
        existingMarker.setLatLng([lat, lng]);

        if (prevMeta.iconKey !== iconKey) {
          existingMarker.setIcon(buildDriverIcon(driver, isSelected));
          prevMeta.iconKey = iconKey;
          prevMeta.heading = headingDeg;
        } else if (prevMeta.heading !== headingDeg) {
          // Rotate SVG element in-place without rebuilding icon DOM
          const el = existingMarker.getElement();
          const svg = el?.querySelector('svg[data-rider-svg="1"]') as SVGElement | null;
          if (svg) {
            svg.style.transform = `rotate(${headingDeg}deg)`;
          }
          prevMeta.heading = headingDeg;
        }

        if (prevMeta.popupKey !== popupKey) {
          existingMarker.setPopupContent(buildDriverPopupHtml(driver));
          prevMeta.popupKey = popupKey;
        }
      } else {
        const marker = L.marker([lat, lng], {
          icon: buildDriverIcon(driver, isSelected),
        });
        marker.bindPopup(buildDriverPopupHtml(driver));
        marker.on('click', () => {
          setSelectedDriverId(driver.id);
        });
        markersLayer.addLayer(marker);
        markersMap.set(driver.id, marker);
        metaMap.set(driver.id, { iconKey, popupKey, heading: headingDeg });
      }
    });

    // Remove markers that are no longer in filteredDrivers
    for (const [id, marker] of markersMap.entries()) {
      if (!visibleIds.has(id)) {
        markersLayer.removeLayer(marker);
        markersMap.delete(id);
        metaMap.delete(id);
      }
    }

    // Fit bounds ONLY ONCE on initial load when drivers arrive
    if (!hasInitialFitRef.current && filteredDrivers.length > 0 && initialBounds.isValid()) {
      hasInitialFitRef.current = true;
      map.fitBounds(initialBounds, { padding: [50, 50], maxZoom: 14 });
    }
  }, [filteredDrivers, selectedDriverId]);

  // Render active route / return / settlement layers for the selected driver (does NOT hijack camera on GPS tick)
  useEffect(() => {
    const routeLayer = leafletRouteLayerRef.current;
    if (!routeLayer) return;

    routeLayer.clearLayers();
    if (!selectedDriver) return;

    const driverLat = selectedDriver.latitude || DEFAULT_CENTER[0];
    const driverLng = selectedDriver.longitude || DEFAULT_CENTER[1];

    if (selectedDriver.active_trip) {
      const trip = selectedDriver.active_trip;
      const restLat = trip.restaurant_latitude || driverLat;
      const restLng = trip.restaurant_longitude || driverLng;
      const custLat = trip.customer_latitude || DEFAULT_CENTER[0];
      const custLng = trip.customer_longitude || DEFAULT_CENTER[1];

      const restMarker = L.marker([restLat, restLng], {
        icon: makeSlimPin('#D70F64', trip.restaurant_name || 'المتجر', 'restaurant'),
      });
      restMarker.bindPopup(`
        <div style="font-family: 'Tajawal', sans-serif; direction: rtl; text-align: right; color: #0f172a;">
          <strong style="font-size: 12px; color: #D70F64;">نقطة الاستلام: ${escapeHtml(trip.restaurant_name || 'المتجر')}</strong>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">${escapeHtml(trip.restaurant_address || 'عنوان المتجر')}</div>
        </div>
      `);
      routeLayer.addLayer(restMarker);

      const custMarker = L.marker([custLat, custLng], {
        icon: makeSlimPin('#10B981', trip.customer_name || 'العميل', 'customer'),
      });
      custMarker.bindPopup(`
        <div style="font-family: 'Tajawal', sans-serif; direction: rtl; text-align: right; color: #0f172a;">
          <strong style="font-size: 12px; color: #10B981;">وجهة التسليم: ${escapeHtml(trip.customer_name || 'العميل')}</strong>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">${escapeHtml(trip.customer_address || 'عنوان العميل')}</div>
        </div>
      `);
      routeLayer.addLayer(custMarker);

      const rawPoly = trip.route_polyline;
      const rawRemPoly = trip.remaining_route_polyline;
      const polyCoords: [number, number][] = rawPoly ? decodePolyline(rawPoly) : [];
      const remCoords: [number, number][] = rawRemPoly ? decodePolyline(rawRemPoly) : [];
      const isHeadingToStore =
        trip.status === 'ACCEPTED' || trip.status === 'ARRIVED_AT_STORE';

      // Draw next leg (Store -> Customer) softly when driver is still heading to the store
      if (isHeadingToStore && remCoords.length > 1) {
        routeLayer.addLayer(
          L.polyline(remCoords, {
            color: '#64748b',
            weight: 3,
            opacity: 0.55,
            dashArray: '6, 6',
          })
        );
      }

      if (polyCoords.length > 1) {
        const startGap = Math.abs(driverLat - polyCoords[0][0]) + Math.abs(driverLng - polyCoords[0][1]);
        if (startGap > 0.00015) {
          routeLayer.addLayer(
            L.polyline([[driverLat, driverLng], polyCoords[0]], {
              color: '#38BDF8',
              weight: 3,
              opacity: 0.65,
              dashArray: '4, 8',
            })
          );
        }
        const targetPt: [number, number] = isHeadingToStore
          ? [restLat, restLng]
          : [custLat, custLng];
        const endPt = polyCoords[polyCoords.length - 1];
        if (Math.abs(endPt[0] - targetPt[0]) + Math.abs(endPt[1] - targetPt[1]) > 0.00015) {
          routeLayer.addLayer(
            L.polyline([endPt, targetPt], {
              color: '#38BDF8',
              weight: 3,
              opacity: 0.65,
              dashArray: '4, 8',
            })
          );
        }
        routeLayer.addLayer(
          L.polyline(polyCoords, { color: '#D70F64', weight: 4.5, opacity: 0.92 })
        );
      } else {
        // Fallback only when routing service returned no geometry
        const targetPt: [number, number] = isHeadingToStore
          ? [restLat, restLng]
          : [custLat, custLng];
        routeLayer.addLayer(
          L.polyline([[driverLat, driverLng], targetPt], {
            color: '#D70F64',
            weight: 3.5,
            opacity: 0.75,
            dashArray: '6, 8',
          })
        );
      }
    } else if (selectedDriver.active_return) {
      const ret = selectedDriver.active_return;
      const cLat = ret.customer_latitude || driverLat;
      const cLng = ret.customer_longitude || driverLng;
      const rLat = ret.restaurant_latitude || driverLat;
      const rLng = ret.restaurant_longitude || driverLng;

      routeLayer.addLayer(
        L.marker([cLat, cLng], {
          icon: makeSlimPin('#10B981', ret.customer_name || 'العميل', 'customer'),
        })
      );
      routeLayer.addLayer(
        L.marker([rLat, rLng], {
          icon: makeSlimPin('#D70F64', ret.restaurant_name || 'المتجر', 'restaurant'),
        })
      );

      const polyCoords: [number, number][] = ret.route_polyline ? decodePolyline(ret.route_polyline) : [];
      if (polyCoords.length > 1) {
        if (Math.abs(driverLat - polyCoords[0][0]) + Math.abs(driverLng - polyCoords[0][1]) > 0.00015) {
          routeLayer.addLayer(
            L.polyline([[driverLat, driverLng], polyCoords[0]], {
              color: '#38BDF8',
              weight: 3.5,
              opacity: 0.65,
              dashArray: '4, 8',
            })
          );
        }
        const targetPt: [number, number] = ret.status === 'ASSIGNED' ? [cLat, cLng] : [rLat, rLng];
        const endPt = polyCoords[polyCoords.length - 1];
        if (Math.abs(endPt[0] - targetPt[0]) + Math.abs(endPt[1] - targetPt[1]) > 0.00015) {
          routeLayer.addLayer(
            L.polyline([endPt, targetPt], {
              color: '#38BDF8',
              weight: 3.5,
              opacity: 0.65,
              dashArray: '4, 8',
            })
          );
        }
        routeLayer.addLayer(
          L.polyline(polyCoords, { color: '#9333ea', weight: 4.5, opacity: 0.9 })
        );
      } else {
        const targetPt: [number, number] = ret.status === 'ASSIGNED' ? [cLat, cLng] : [rLat, rLng];
        routeLayer.addLayer(
          L.polyline([[driverLat, driverLng], targetPt], {
            color: '#9333ea',
            weight: 3.5,
            opacity: 0.75,
            dashArray: '4, 8',
          })
        );
      }
    } else if (selectedDriver.settlement_route?.stops?.length) {
      const sRoute = selectedDriver.settlement_route;

      (sRoute.settled_stops || []).forEach((st) => {
        if (!st.latitude || !st.longitude) return;
        const pos: [number, number] = [Number(st.latitude), Number(st.longitude)];
        const doneIcon = L.divIcon({
          className: 'custom-stop-marker',
          html: `<div style="width:20px;height:26px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;">
            <div style="width:16px;height:16px;border-radius:8px;background:#10B981;border:1px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.28);">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <div style="width:1.5px;height:9px;background:#10B981;border-radius:1px;"></div>
          </div>`,
          iconSize: [20, 26],
          iconAnchor: [10, 26],
        });
        routeLayer.addLayer(
          L.marker(pos, { icon: doneIcon }).bindPopup(
            `<div dir="rtl" style="font-family:'Tajawal',sans-serif;font-size:12px;"><strong style="color:#10B981;">تمت التسوية: ${escapeHtml(st.restaurant_name)}</strong><br/>المبلغ: ${escapeHtml(formatEGP(st.total_goods_amount))}</div>`
          )
        );
      });

      sRoute.stops.forEach((st) => {
        if (!st.latitude || !st.longitude) return;
        const pos: [number, number] = [Number(st.latitude), Number(st.longitude)];
        const stopIcon = L.divIcon({
          className: 'custom-stop-marker',
          html: `<div style="width:20px;height:26px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;font-family:'Tajawal',sans-serif;">
            <div style="width:16px;height:16px;border-radius:8px;background:#EA580C;border:1px solid #fff;color:#fff;font-size:9px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.28);">${escapeHtml(st.stop_order)}</div>
            <div style="width:1.5px;height:9px;background:#EA580C;border-radius:1px;"></div>
          </div>`,
          iconSize: [20, 26],
          iconAnchor: [10, 26],
        });
        routeLayer.addLayer(
          L.marker(pos, { icon: stopIcon }).bindPopup(
            `<div dir="rtl" style="font-family:'Tajawal',sans-serif;font-size:12px;"><strong>${escapeHtml(st.stop_order)}. ${escapeHtml(st.restaurant_name)}</strong><br/>العهدة: ${escapeHtml(formatEGP(st.total_goods_amount))}</div>`
          )
        );
      });

      const polyCoords: [number, number][] = sRoute.polyline
        ? decodePolyline(sRoute.polyline)
        : [
            [driverLat, driverLng],
            ...sRoute.stops
              .filter((s) => s.latitude && s.longitude)
              .map((s) => [Number(s.latitude), Number(s.longitude)] as [number, number]),
          ];

      if (polyCoords.length > 1) {
        if (Math.abs(driverLat - polyCoords[0][0]) + Math.abs(driverLng - polyCoords[0][1]) > 0.00015) {
          routeLayer.addLayer(
            L.polyline([[driverLat, driverLng], polyCoords[0]], {
              color: '#38BDF8',
              weight: 3.5,
              opacity: 0.65,
              dashArray: '4, 8',
            })
          );
        }

        const lastStop = sRoute.stops[sRoute.stops.length - 1];
        if (lastStop?.latitude && lastStop?.longitude) {
          const endPt = polyCoords[polyCoords.length - 1];
          const tLat = Number(lastStop.latitude);
          const tLng = Number(lastStop.longitude);
          if (Math.abs(endPt[0] - tLat) + Math.abs(endPt[1] - tLng) > 0.00015) {
            routeLayer.addLayer(
              L.polyline([endPt, [tLat, tLng]], {
                color: '#38BDF8',
                weight: 3.5,
                opacity: 0.65,
                dashArray: '4, 8',
              })
            );
          }
        }

        routeLayer.addLayer(
          L.polyline(polyCoords, { color: '#EA580C', weight: 4.5, opacity: 0.92 })
        );

        const count = polyCoords.length === 2 ? 1 : Math.min(8, Math.max(2, Math.floor((polyCoords.length - 1) / 3)));
        for (let k = 1; k <= count; k++) {
          const idx = Math.min(polyCoords.length - 2, Math.max(0, Math.floor((k * (polyCoords.length - 1)) / (count + 1))));
          const p1 = polyCoords[idx];
          const p2 = polyCoords[idx + 1];
          const dLat = p2[0] - p1[0];
          const dLng = (p2[1] - p1[1]) * Math.cos(((p1[0] + p2[0]) / 2) * (Math.PI / 180));
          if (dLat === 0 && dLng === 0) continue;
          const deg = Math.round((Math.atan2(dLng, dLat) * 180) / Math.PI);
          const arrowIcon = L.divIcon({
            className: 'custom-stop-marker',
            html: `<div style="width:18px;height:18px;display:flex;align-items:center;justify-content:center;pointer-events:none;transform:rotate(${deg}deg)"><svg width="16" height="16" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg"><circle cx="9" cy="9" r="7.5" fill="#FFFFFF" stroke="#EA580C" stroke-width="1.6"/><path d="M5.8 10.6 L9 6.6 L12.2 10.6" fill="none" stroke="#EA580C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`,
            iconSize: [18, 18],
            iconAnchor: [9, 9],
          });
          routeLayer.addLayer(
            L.marker([(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], {
              icon: arrowIcon,
              interactive: false,
              zIndexOffset: 200,
            })
          );
        }
      }
    }
  }, [selectedDriver]);

  const handleCenterOn = useCallback((lat: number, lng: number, zoom: number = 15) => {
    leafletMapRef.current?.setView([lat, lng], zoom, { animate: true });
  }, []);

  const handleFitAllDrivers = useCallback(() => {
    const map = leafletMapRef.current;
    if (!map || filteredDrivers.length === 0) return;
    const b = L.latLngBounds(
      filteredDrivers.map((d) => [d.latitude || DEFAULT_CENTER[0], d.longitude || DEFAULT_CENTER[1]] as [number, number])
    );
    if (b.isValid()) {
      map.fitBounds(b, { padding: [50, 50], maxZoom: 14, animate: true });
    }
  }, [filteredDrivers]);

  const handleFitEntireRoute = useCallback((target: DriverRadarItem | null = selectedDriver) => {
    const map = leafletMapRef.current;
    if (!map || !target) return;
    const pts: [number, number][] = [
      [target.latitude || DEFAULT_CENTER[0], target.longitude || DEFAULT_CENTER[1]],
    ];
    if (target.active_trip) {
      const trip = target.active_trip;
      if (trip.restaurant_latitude && trip.restaurant_longitude) {
        pts.push([trip.restaurant_latitude, trip.restaurant_longitude]);
      }
      if (trip.customer_latitude && trip.customer_longitude) {
        pts.push([trip.customer_latitude, trip.customer_longitude]);
      }
    } else if (target.active_return) {
      const ret = target.active_return;
      if (ret.customer_latitude && ret.customer_longitude) {
        pts.push([ret.customer_latitude, ret.customer_longitude]);
      }
      if (ret.restaurant_latitude && ret.restaurant_longitude) {
        pts.push([ret.restaurant_latitude, ret.restaurant_longitude]);
      }
    } else if (target.settlement_route?.stops?.length) {
      target.settlement_route.stops.forEach((st) => {
        if (st.latitude && st.longitude) pts.push([Number(st.latitude), Number(st.longitude)]);
      });
    }

    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [70, 70], maxZoom: 15, animate: true });
    } else {
      map.setView(pts[0], 15, { animate: true });
    }
  }, [selectedDriver]);

  const handleFocusDriver = (driver: DriverRadarItem) => {
    setSelectedDriverId(driver.id);
    setCameraMode('overview');
    if (driver.active_trip || driver.active_return || driver.settlement_route?.stops?.length) {
      handleFitEntireRoute(driver);
    } else if (driver.latitude && driver.longitude) {
      handleCenterOn(driver.latitude, driver.longitude, 15);
    }
  };

  const handleToggleCameraMode = () => {
    if (!selectedDriver) return;
    const nextMode: 'overview' | 'driving' =
      cameraMode === 'overview' && selectedDriver.latitude && selectedDriver.longitude
        ? 'driving'
        : 'overview';
    setCameraMode(nextMode);
    if (nextMode === 'driving' && selectedDriver.latitude && selectedDriver.longitude) {
      handleCenterOn(selectedDriver.latitude, selectedDriver.longitude, 17);
    } else {
      handleFitEntireRoute(selectedDriver);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm grid grid-cols-1 xl:grid-cols-4">
      {/* Map Main Canvas (3 columns on xl screen, isolated stacking context below drawer/modals) */}
      <div className="xl:col-span-3 relative isolate z-0 overflow-hidden h-[52dvh] min-h-[340px] max-h-[460px] sm:h-[520px] sm:max-h-none xl:h-[680px] w-full bg-slate-100">
        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {/* Top Floating Controls (horizontally scrollable on narrow screens) */}
        <div className="absolute top-3 right-3 left-3 z-[400] flex items-center gap-2 overflow-x-auto pb-1">
          <div className="flex items-center gap-1 bg-white/95 backdrop-blur-sm p-1.5 rounded-2xl border border-slate-200 shadow-sm shrink-0">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                filterMode === 'all'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              الكل ({filterCounts.all})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('online')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                filterMode === 'online'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              متاح ({filterCounts.online})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('busy')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                filterMode === 'busy'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              في رحلة ({filterCounts.busy})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('returning')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                filterMode === 'returning'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-purple-400" />
              مرتجع ({filterCounts.returning})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('settling')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                filterMode === 'settling'
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-orange-400" />
              تصفية عهد ({filterCounts.settling})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('over_debt')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                filterMode === 'over_debt'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <AlertTriangle className={`w-3.5 h-3.5 ${filterMode === 'over_debt' ? 'text-white' : 'text-rose-500'}`} />
              تجاوز السقف ({filterCounts.overDebt})
            </button>
          </div>

          <button
            type="button"
            onClick={handleFitAllDrivers}
            title="احتواء جميع الكباتن في الخريطة"
            className="flex items-center gap-1.5 bg-white/95 hover:bg-white backdrop-blur-sm px-3 py-2 rounded-2xl border border-slate-200 shadow-sm text-xs font-bold text-slate-700 shrink-0 transition"
          >
            <Crosshair className="w-3.5 h-3.5 text-primary" />
            <span>احتواء الكل</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (onOpenMapSettings) onOpenMapSettings();
              else setShowMapSettings(true);
            }}
            title="فتح صفحة إعدادات الخرائط والتوجيه والبحث (OSM / Google)"
            className="flex items-center gap-1.5 bg-white/95 hover:bg-white backdrop-blur-sm px-3 py-2 rounded-2xl border border-slate-200 shadow-sm text-xs font-bold text-slate-700 shrink-0 transition cursor-pointer"
          >
            <span
              className={`w-2 h-2 rounded-full animate-pulse ${
                liveMapConfig.effective_map_tiles_provider === 'GOOGLE' ? 'bg-blue-500' : 'bg-emerald-500'
              }`}
            />
            <Layers className="w-3.5 h-3.5 text-slate-500" />
            <span>
              {liveMapConfig.effective_map_tiles_provider === 'GOOGLE' ? 'Google Maps مباشر' : 'OSM مباشر'}
            </span>
          </button>
        </div>

        {/* Floating Button to open Side Drawer */}
        {selectedDriver && !isDrawerOpen && (
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            title="فتح تفاصيل الكابتن والمسار"
            className={`absolute bottom-14 sm:bottom-5 right-4 z-[420] flex items-center gap-2 px-3.5 py-2.5 rounded-2xl text-white text-xs font-extrabold shadow-xl transition hover:scale-105 cursor-pointer max-w-[60%] sm:max-w-[200px] ${
              selectedDriver.is_settling_custody ||
              (selectedDriver.settlement_route && selectedDriver.settlement_route.stops.length > 0 && !selectedDriver.active_trip)
                ? 'bg-orange-600 hover:bg-orange-700'
                : selectedDriver.active_trip
                ? 'bg-primary hover:bg-primary-dark'
                : 'bg-slate-800 hover:bg-slate-900'
            }`}
          >
            {selectedDriver.is_settling_custody ||
            (selectedDriver.settlement_route && selectedDriver.settlement_route.stops.length > 0 && !selectedDriver.active_trip) ? (
              <Store className="w-4 h-4 shrink-0" />
            ) : selectedDriver.active_trip ? (
              <Route className="w-4 h-4 shrink-0" />
            ) : (
              <Bike className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">{selectedDriver.name}</span>
          </button>
        )}

        {/* Unified Side Drawer Slider for Selected Driver / Trip / Settlement Route */}
        {selectedDriver && isDrawerOpen && (
          <div className="absolute top-0 right-0 bottom-0 w-80 sm:w-96 max-w-[92%] z-[450] bg-white/95 backdrop-blur-sm border-l border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="p-3.5 sm:p-4 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/80 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    selectedDriver.is_settling_custody
                      ? 'bg-orange-100 text-orange-600'
                      : selectedDriver.active_trip
                      ? 'bg-primary-50 text-primary'
                      : selectedDriver.is_online
                      ? 'bg-emerald-50 text-emerald-600'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {selectedDriver.is_settling_custody ? (
                    <Store className="w-4 h-4" />
                  ) : selectedDriver.vehicle_type === 'CAR' ? (
                    <Car className="w-4 h-4" />
                  ) : (
                    <Bike className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 truncate">{selectedDriver.name}</div>
                  <div className="text-[10px] font-bold text-slate-500 truncate">
                    {selectedDriver.is_settling_custody
                      ? 'في رحلة تصفية عهد'
                      : selectedDriver.active_return
                      ? `إرجاع مرتجع #${selectedDriver.active_return.order_number}`
                      : selectedDriver.active_trip
                      ? `توصيل طلب #${selectedDriver.active_trip.order_number}`
                      : selectedDriver.is_online
                      ? 'متصل ومتاح للطلب'
                      : 'غير متصل حالياً'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                title="إخفاء الشريط الجانبي"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-4">
              <div className="bg-slate-50 rounded-xl p-3 border border-slate-100 space-y-1.5 text-xs text-slate-600">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="shrink-0">الهاتف:</span>
                  <a href={`tel:${selectedDriver.phone_number}`} className="font-bold text-sky-600 hover:underline min-w-0 truncate">
                    {selectedDriver.phone_number || '—'}
                  </a>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="shrink-0">المركبة:</span>
                  <span className="font-medium text-slate-800 min-w-0 truncate">
                    {formatVehicleType(selectedDriver.vehicle_type, selectedDriver.vehicle_type_display)} ({selectedDriver.license_plate || '—'})
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="shrink-0">الكاش بيده:</span>
                  <span className={`font-bold shrink-0 ${selectedDriver.is_over_limit ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {formatEGP(selectedDriver.cash_in_hand)} / سقف {formatEGP(codCeiling)}
                  </span>
                </div>
                {selectedDriver.latitude && selectedDriver.longitude && (
                  <button
                    type="button"
                    onClick={() => handleCenterOn(selectedDriver.latitude, selectedDriver.longitude, 16)}
                    className="w-full mt-2 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    تركيز على موقع الكابتن
                  </button>
                )}
              </div>

              {!selectedDriver.active_trip && selectedDriver.active_return && (
                <div className="bg-purple-50/70 rounded-xl p-3 border border-purple-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-extrabold text-purple-900 min-w-0 truncate">
                      رحلة إرجاع #{selectedDriver.active_return.order_number}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold text-[10px] shrink-0">
                      {selectedDriver.active_return.status_display}
                    </span>
                  </div>
                  <div className="text-slate-700 space-y-1">
                    <div className="break-words">
                      <span className="text-slate-500">1. الاستلام من العميل: </span>
                      <strong>{selectedDriver.active_return.customer_name}</strong>
                    </div>
                    <div className="break-words">
                      <span className="text-slate-500">2. الإرجاع إلى المتجر: </span>
                      <strong>{selectedDriver.active_return.restaurant_name}</strong>
                    </div>
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-purple-200/70">
                      <span>الاسترداد: <strong>{formatEGP(selectedDriver.active_return.refund_amount)}</strong></span>
                      <span>أرباح الكابتن: <strong>{formatEGP(selectedDriver.active_return.driver_earnings)}</strong></span>
                    </div>
                  </div>
                  {(() => {
                    const ret = selectedDriver.active_return!;
                    const dLat = selectedDriver.latitude;
                    const dLng = selectedDriver.longitude;
                    const cLat = ret.customer_latitude;
                    const cLng = ret.customer_longitude;
                    const rLat = ret.restaurant_latitude;
                    const rLng = ret.restaurant_longitude;
                    if (!rLat || !rLng) return null;
                    const isBeforePickup = ret.status === 'ASSIGNED';
                    const params = new URLSearchParams({ api: '1', travelmode: 'driving' });
                    if (dLat && dLng) params.set('origin', `${dLat},${dLng}`);
                    if (isBeforePickup && cLat && cLng) params.set('waypoints', `${cLat},${cLng}`);
                    params.set('destination', `${rLat},${rLng}`);
                    return (
                      <a
                        href={`https://www.google.com/maps/dir/?${params.toString()}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2 px-3 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-blue-700 text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>فتح المسار في خرائط Google</span>
                      </a>
                    );
                  })()}
                </div>
              )}

              {!selectedDriver.active_trip && selectedDriver.settlement_route && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-extrabold text-slate-900">
                      محطات تصفية العهد ({selectedDriver.settlement_route.stops_count} متبقية)
                    </span>
                    <span className="text-[11px] font-bold text-orange-700 shrink-0">
                      {selectedDriver.settlement_route.total_distance_km} كم • ~{selectedDriver.settlement_route.duration_mins} د
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {(selectedDriver.settlement_route.settled_stops || []).map((st) => (
                      <div
                        key={`done-${st.restaurant_id}`}
                        className="flex items-center justify-between gap-2 bg-emerald-50/80 px-2.5 py-2 rounded-xl border border-emerald-200"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span className="font-bold text-emerald-900 truncate">{st.restaurant_name}</span>
                        </div>
                        <span className="font-bold text-emerald-700 shrink-0 whitespace-nowrap">{formatEGP(st.total_goods_amount)} (تمت)</span>
                      </div>
                    ))}
                    {selectedDriver.settlement_route.stops.map((st) => (
                      <div
                        key={st.restaurant_id}
                        className="flex items-center justify-between gap-2 bg-orange-50/70 px-2.5 py-2 rounded-xl border border-orange-100"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                            {st.stop_order}
                          </span>
                          <span className="font-bold text-slate-800 truncate">{st.restaurant_name}</span>
                        </div>
                        <span className="font-bold text-orange-700 shrink-0 whitespace-nowrap">{formatEGP(st.total_goods_amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedDriver.active_trip && (
                <div className="space-y-2.5 text-xs">
                  <div className="text-xs font-extrabold text-slate-900">
                    تفاصيل الرحلة ({selectedDriver.active_trip.status_display})
                  </div>
                  <div className="flex items-start justify-between bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-100 gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Store className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-emerald-900 truncate">{selectedDriver.active_trip.restaurant_name}</div>
                        <div className="text-[11px] text-emerald-700 truncate">
                          {selectedDriver.active_trip.restaurant_address || 'عنوان المتجر'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        selectedDriver.active_trip?.restaurant_latitude &&
                        selectedDriver.active_trip?.restaurant_longitude &&
                        handleCenterOn(
                          selectedDriver.active_trip.restaurant_latitude,
                          selectedDriver.active_trip.restaurant_longitude,
                          16
                        )
                      }
                      className="px-2 py-1 rounded-lg bg-white border border-emerald-200 text-[10px] font-bold text-emerald-800 shrink-0"
                    >
                      تركيز
                    </button>
                  </div>

                  <div className="flex items-start justify-between bg-indigo-50/60 p-2.5 rounded-xl border border-indigo-100 gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <MapPin className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-indigo-900 truncate">
                          {selectedDriver.active_trip.customer_name || 'العميل'}
                        </div>
                        <div className="text-[11px] text-indigo-700 truncate">
                          {selectedDriver.active_trip.customer_address || 'عنوان التسليم'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        selectedDriver.active_trip?.customer_latitude &&
                        selectedDriver.active_trip?.customer_longitude &&
                        handleCenterOn(
                          selectedDriver.active_trip.customer_latitude,
                          selectedDriver.active_trip.customer_longitude,
                          16
                        )
                      }
                      className="px-2 py-1 rounded-lg bg-white border border-indigo-200 text-[10px] font-bold text-indigo-800 shrink-0"
                    >
                      تركيز
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleFitEntireRoute(selectedDriver)}
                    className="w-full py-2 px-3 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>عرض كامل المسار ({selectedDriver.active_trip.distance_km || 0} كم)</span>
                  </button>

                  {(() => {
                    const trip = selectedDriver.active_trip!;
                    const dLat = selectedDriver.latitude;
                    const dLng = selectedDriver.longitude;
                    const rLat = trip.restaurant_latitude;
                    const rLng = trip.restaurant_longitude;
                    const cLat = trip.customer_latitude;
                    const cLng = trip.customer_longitude;
                    if (!cLat || !cLng) return null;
                    const isBeforePickup =
                      trip.status === 'ACCEPTED' || trip.status === 'ARRIVED_AT_STORE';
                    const params = new URLSearchParams({ api: '1', travelmode: 'driving' });
                    if (dLat && dLng) {
                      params.set('origin', `${dLat},${dLng}`);
                      if (isBeforePickup && rLat && rLng) {
                        params.set('waypoints', `${rLat},${rLng}`);
                      }
                    } else if (isBeforePickup && rLat && rLng) {
                      params.set('origin', `${rLat},${rLng}`);
                    }
                    params.set('destination', `${cLat},${cLng}`);
                    return (
                      <a
                        href={`https://www.google.com/maps/dir/?${params.toString()}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2 px-3 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-blue-700 text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>فتح المسار في خرائط Google</span>
                      </a>
                    );
                  })()}
                </div>
              )}

              {onSelectDriverForDispatch && !selectedDriver.active_trip && selectedDriver.is_online && (
                <button
                  type="button"
                  onClick={() => onSelectDriverForDispatch(selectedDriver)}
                  className="w-full py-2 px-3 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>تكليف بطلب في لوحة التوزيع</span>
                </button>
              )}
            </div>

            <div className="p-3 border-t border-slate-100 bg-slate-50/60 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsDrawerOpen(false);
                  setSelectedDriverId(null);
                  handleFitAllDrivers();
                }}
                className="w-full py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-600"
              >
                إلغاء تحديد الكابتن وعرض كل الأسطول
              </button>
            </div>
          </div>
        )}

        {/* Camera Mode Toggle */}
        {selectedDriver && (
          <button
            type="button"
            onClick={handleToggleCameraMode}
            className="absolute bottom-24 left-3 z-[400] bg-white/95 hover:bg-white backdrop-blur-sm px-3.5 py-2 rounded-xl border border-slate-200 shadow-md text-xs font-extrabold text-primary flex items-center gap-1.5 transition"
            title="التبديل بين وضع القيادة والمسار الكامل"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>{cameraMode === 'driving' ? 'المسار الكامل' : 'وضع القيادة'}</span>
          </button>
        )}

        {/* Complete Map Legend (clear of bottom-left zoom controls) */}
        <div className="absolute bottom-3 left-14 right-3 sm:right-auto z-[400] bg-white/95 backdrop-blur-sm px-3 py-2 rounded-xl border border-slate-200 shadow-md text-[11px] text-slate-700 flex items-center gap-x-3 gap-y-1 overflow-x-auto sm:flex-wrap max-w-full sm:max-w-[calc(100%-13rem)]">
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
            <span>متاح</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
            <span>في رحلة</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
            <span>مساعد</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-purple-600 shrink-0" />
            <span>إرجاع مرتجع</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-600 shrink-0" />
            <span>تصفية عهد</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-400 shrink-0" />
            <span>غير متصل</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
            <span>تجاوز السقف</span>
          </div>
        </div>
      </div>

      {/* Driver List & Interactive Radar Panel */}
      <div className="xl:col-span-1 border-t xl:border-t-0 xl:border-r border-slate-200 bg-white flex flex-col h-[360px] sm:h-[420px] xl:h-[680px]">
        <div className="p-4 border-b border-slate-200 bg-slate-50/50">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Navigation className="w-4 h-4 text-primary" />
              <span>كباتن الرادار ({filteredDrivers.length})</span>
            </h3>
          </div>
          <div className="relative">
            <input
              type="text"
              placeholder="ابحث بالاسم، الهاتف أو اللوحة..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-3 pr-9 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition shadow-sm"
            />
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2 space-y-1">
          {filteredDrivers.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              لا يوجد كباتن مطابقين للبحث أو الفلتر
            </div>
          ) : (
            filteredDrivers.map((driver) => {
              const isSelected = selectedDriverId === driver.id;
              return (
                <div
                  key={driver.id}
                  onClick={() => handleFocusDriver(driver)}
                  className={`p-3 rounded-2xl cursor-pointer transition flex items-center justify-between ${
                    isSelected
                      ? 'bg-primary-50 border border-primary-200 shadow-sm'
                      : 'hover:bg-slate-50 border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold shrink-0 ${
                        driver.is_over_limit
                          ? 'bg-rose-50 text-rose-600 border border-rose-200'
                          : driver.is_busy
                          ? 'bg-amber-50 text-amber-600 border border-amber-200'
                          : driver.is_online
                          ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                          : 'bg-slate-100 text-slate-400 border border-slate-200'
                      }`}
                    >
                      {driver.vehicle_type === 'CAR' ? <Car className="w-4 h-4" /> : <Bike className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 truncate">{driver.name}</span>
                        {driver.is_shift_locked ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold">
                            شفت مقفول
                          </span>
                        ) : driver.is_settling_custody ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-800 font-bold">
                            تصفية عهد
                          </span>
                        ) : driver.active_return || driver.work_mode === 'RETURNING_ORDER' ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold">
                            إرجاع مرتجع
                          </span>
                        ) : driver.settlement_route && driver.settlement_route.stops_count > 0 && !driver.active_trip ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-orange-50 text-orange-700 font-bold border border-orange-200">
                            عليه عهدة
                          </span>
                        ) : driver.active_role === 'ASSISTANT' ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold">
                            مساعد{driver.assistant_trip?.order_number ? ` #${driver.assistant_trip.order_number}` : ''}
                          </span>
                        ) : driver.is_busy || driver.active_trip ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                            {driver.active_role === 'LEADER' ? 'قائد طلب' : 'توصيل طلب'}
                          </span>
                        ) : driver.is_online ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                            متاح
                          </span>
                        ) : (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            أوفلاين
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 truncate">
                        <span>{driver.phone_number || 'بدون هاتف'}</span>
                        <span>•</span>
                        <span>{driver.license_plate || '—'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-left shrink-0 mr-2">
                    <div
                      className={`text-xs font-extrabold ${
                        driver.is_over_limit ? 'text-rose-600' : 'text-slate-800'
                      }`}
                    >
                      {formatEGP(driver.cash_in_hand)}
                    </div>
                    <div className="text-[10px] text-slate-400">كاش بيده</div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {selectedDriver && (
          <div className="p-3 bg-slate-50 border-t border-slate-200">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-extrabold text-slate-900 truncate">{selectedDriver.name}</span>
              <a
                href={`tel:${selectedDriver.phone_number}`}
                className="flex items-center gap-1 text-[11px] px-2.5 py-1 bg-white hover:bg-slate-100 rounded-lg text-sky-700 font-bold border border-slate-200 shadow-sm shrink-0"
              >
                <Phone className="w-3 h-3 text-sky-600" />
                <span>اتصال</span>
              </a>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-600">
              <span>الكاش المحصل: {formatEGP(selectedDriver.cash_in_hand)}</span>
              {selectedDriver.is_over_limit ? (
                <span className="text-rose-700 font-bold">متجاوز السقف ({formatEGP(codCeiling)})</span>
              ) : (
                <span className="text-emerald-700 font-semibold">ضمن السقف المسموح</span>
              )}
            </div>
          </div>
        )}
      </div>
      <MapSettingsModal
        isOpen={showMapSettings}
        onClose={() => setShowMapSettings(false)}
        onNotify={(msg, type) => {
          if (type === 'error') toast.error(msg);
          else if (type === 'info') toast.info(msg);
          else toast.success(msg);
        }}
      />
    </div>
  );
};

export default RadarMap;

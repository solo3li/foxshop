import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Bike,
  Car,
  Crosshair,
  Eye,
  EyeOff,
  MapPin,
  Package,
  Phone,
  Radio,
  Store,
  Wallet,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../api/client';
import type { PartnerCaptain } from '../types';

export interface FleetOrderMapPin {
  id: string;
  order_number: string;
  customer_name?: string;
  delivery_address_text?: string;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  assigned_driver_name?: string;
  is_picked_up?: boolean;
  delivery_sequence?: number | null;
  selected?: boolean;
}

export interface FleetLiveMapProps {
  captains: PartnerCaptain[];
  storePin?: {
    name: string;
    latitude: number | null;
    longitude: number | null;
  } | null;
  orderPins?: FleetOrderMapPin[];
  selectedCaptainUserId?: string | null;
  onSelectCaptain?: (captain: PartnerCaptain | null) => void;
  onToggleOrderSelect?: (orderId: string) => void;
  isRealtimeConnected?: boolean;
  heightClass?: string;
}

type StatusFilter = 'all' | 'idle' | 'busy' | 'offline';

const DEFAULT_CENTER: [number, number] = [31.615, 30.15]; // [lng, lat] Cairo East / Shorouk

function ensureRtlTextPlugin() {
  if (typeof window === 'undefined') return;
  const win = window as any;
  if (win.__nawlnyRtlInit) return;
  win.__nawlnyRtlInit = true;
  try {
    if (typeof (maplibregl as any).setWorkerUrl === 'function') {
      (maplibregl as any).setWorkerUrl(maplibreWorkerUrl);
    }
    const status =
      typeof (maplibregl as any).getRTLTextPluginStatus === 'function'
        ? (maplibregl as any).getRTLTextPluginStatus()
        : 'unavailable';
    if (status === 'unavailable' && typeof maplibregl.setRTLTextPlugin === 'function') {
      const apiBase = API_BASE_URL.replace(/\/$/, '');
      Promise.resolve(
        maplibregl.setRTLTextPlugin(`${apiBase}/api/v1/auth/map-vendor/mapbox-gl-rtl-text.js`, true)
      ).catch(() => {});
    }
  } catch {
    // ignore duplicate plugin init
  }
}

export function formatRelativeSeen(iso?: string | null): string {
  if (!iso) return 'لا يوجد موقع مسجّل بعد';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 30) return 'الآن';
  if (diffSec < 60) return `منذ ${diffSec} ث`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  const diffDay = Math.floor(diffHr / 24);
  return `منذ ${diffDay} يوم`;
}

function buildCaptainMarkerEl(c: PartnerCaptain, isSelected: boolean): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.className = 'fleet-captain-pin';
  wrap.style.cssText = 'position:relative;cursor:pointer;display:flex;flex-direction:column;align-items:center;user-select:none;';

  const tripsCount = c.active_trips_count || c.active_trips?.length || 0;
  const isOnline = Boolean(c.is_active && c.is_online && !c.is_suspended);
  const isBusy = isOnline && (Boolean(c.is_busy) || tripsCount > 0);

  const bg = !isOnline ? '#64748b' : isBusy ? '#2563eb' : '#059669';
  const ring = isSelected ? '0 0 0 4px rgba(215, 15, 100, 0.35)' : '0 3px 10px rgba(15,23,42,0.28)';

  const badgeHtml =
    tripsCount > 0
      ? `<span style="position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 4px;border-radius:999px;background:#d70f64;color:#fff;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 4px rgba(0,0,0,0.2);">${tripsCount}</span>`
      : '';

  const pulseHtml = isOnline
    ? `<span style="position:absolute;inset:-4px;border-radius:999px;border:2px solid ${bg};opacity:0.45;animation:ping 1.8s cubic-bezier(0,0,0.2,1) infinite;"></span>`
    : '';

  const vehicleSvg =
    c.vehicle_type === 'CAR'
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>`;

  const safeName = (c.name || c.username || '').replace(/[<>&"]/g, '').slice(0, 16);

  wrap.innerHTML = `
    <div style="position:relative;width:36px;height:36px;border-radius:999px;background:${bg};border:2.5px solid #fff;box-shadow:${ring};display:flex;align-items:center;justify-content:center;opacity:${isOnline ? '1' : '0.78'};transition:transform 0.15s ease;">
      ${pulseHtml}
      ${vehicleSvg}
      ${badgeHtml}
    </div>
    <div style="margin-top:3px;padding:1px 7px;border-radius:999px;background:rgba(15,23,42,0.88);color:#fff;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.25);opacity:${isOnline ? '1' : '0.8'};">
      ${safeName}
    </div>
  `;
  return wrap;
}

function buildOrderMarkerEl(o: FleetOrderMapPin): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'cursor:pointer;display:flex;flex-direction:column;align-items:center;user-select:none;';
  const isAssigned = Boolean(o.assigned_driver_name);
  const bg = o.selected ? '#d70f64' : isAssigned ? '#4f46e5' : '#f59e0b';
  const label = o.delivery_sequence && isAssigned ? `#${o.delivery_sequence}` : 'طلب';
  const safeNum = (o.order_number || '').replace(/[<>&"]/g, '').slice(-5);

  wrap.innerHTML = `
    <div style="padding:3px 7px;border-radius:10px;background:${bg};color:#fff;border:2px solid #fff;box-shadow:0 3px 8px rgba(15,23,42,0.28);font-size:10px;font-weight:900;display:flex;align-items:center;gap:3px;transform:${o.selected ? 'scale(1.12)' : 'scale(1)'};transition:transform 0.15s;">
      <span>${label}</span>
      <span style="opacity:0.9;font-family:monospace;">${safeNum}</span>
    </div>
    <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${bg};margin-top:-1px;"></div>
  `;
  return wrap;
}

function buildStoreMarkerEl(name: string): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;user-select:none;';
  const safeName = (name || 'المتجر').replace(/[<>&"]/g, '').slice(0, 18);
  wrap.innerHTML = `
    <div style="width:38px;height:38px;border-radius:14px;background:#0f172a;color:#fff;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/></svg>
    </div>
    <div style="margin-top:3px;padding:1px 7px;border-radius:999px;background:#0f172a;color:#fff;font-size:10px;font-weight:900;white-space:nowrap;">
      ${safeName}
    </div>
  `;
  return wrap;
}

export const FleetLiveMap: React.FC<FleetLiveMapProps> = ({
  captains,
  storePin,
  orderPins = [],
  selectedCaptainUserId,
  onSelectCaptain,
  onToggleOrderSelect,
  isRealtimeConnected = false,
  heightClass = 'h-[430px] lg:h-[540px]',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const captainMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const orderMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const storeMarkerRef = useRef<maplibregl.Marker | null>(null);
  const hasAutoFittedRef = useRef(false);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [showOrderPins, setShowOrderPins] = useState(true);
  const [internalSelectedUserId, setInternalSelectedUserId] = useState<string | null>(null);

  const effectiveSelectedId =
    selectedCaptainUserId !== undefined ? selectedCaptainUserId : internalSelectedUserId;

  const handleSelectCaptain = (c: PartnerCaptain | null) => {
    setInternalSelectedUserId(c ? c.user_id : null);
    onSelectCaptain?.(c);
  };

  const counts = useMemo(() => {
    let idle = 0;
    let busy = 0;
    let offline = 0;
    captains.forEach((c) => {
      const online = Boolean(c.is_active && c.is_online && !c.is_suspended);
      const trips = c.active_trips_count || c.active_trips?.length || 0;
      if (!online) offline += 1;
      else if (c.is_busy || trips > 0) busy += 1;
      else idle += 1;
    });
    return { all: captains.length, idle, busy, offline };
  }, [captains]);

  const filteredCaptains = useMemo(() => {
    return captains.filter((c) => {
      const online = Boolean(c.is_active && c.is_online && !c.is_suspended);
      const trips = c.active_trips_count || c.active_trips?.length || 0;
      const busy = online && (Boolean(c.is_busy) || trips > 0);
      if (statusFilter === 'idle') return online && !busy;
      if (statusFilter === 'busy') return busy;
      if (statusFilter === 'offline') return !online;
      return true;
    });
  }, [captains, statusFilter]);

  const selectedCaptain = useMemo(
    () => captains.find((c) => c.user_id === effectiveSelectedId) || null,
    [captains, effectiveSelectedId]
  );

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    ensureRtlTextPlugin();
    const apiBase = API_BASE_URL.replace(/\/$/, '');
    const styleUrl = `${apiBase}/api/v1/auth/map-style/light.json?app=supervisor&v=1`;

    const initialCenter: [number, number] =
      storePin?.longitude && storePin?.latitude
        ? [storePin.longitude, storePin.latitude]
        : DEFAULT_CENTER;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: styleUrl,
      center: initialCenter,
      zoom: 13,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');

    // Fallback to OSM raster tiles if vector style fails
    let fellBack = false;
    map.on('error', () => {
      if (fellBack) return;
      fellBack = true;
      try {
        map.setStyle({
          version: 8,
          sources: {
            osm: {
              type: 'raster',
              tiles: [`${apiBase}/api/v1/auth/tiles/{z}/{x}/{y}.png?provider=OSM&v=1`],
              tileSize: 256,
            },
          },
          layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
        });
      } catch {
        // ignore
      }
    });

    mapRef.current = map;
    return () => {
      captainMarkersRef.current.forEach((m) => m.remove());
      captainMarkersRef.current.clear();
      orderMarkersRef.current.forEach((m) => m.remove());
      orderMarkersRef.current.clear();
      storeMarkerRef.current?.remove();
      storeMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      hasAutoFittedRef.current = false;
    };
  }, []);

  const fitAllPoints = () => {
    const map = mapRef.current;
    if (!map) return;
    const bounds = new maplibregl.LngLatBounds();
    let count = 0;

    if (storePin?.latitude && storePin?.longitude) {
      bounds.extend([storePin.longitude, storePin.latitude]);
      count += 1;
    }
    filteredCaptains.forEach((c) => {
      if (typeof c.latitude === 'number' && typeof c.longitude === 'number') {
        bounds.extend([c.longitude, c.latitude]);
        count += 1;
      }
    });
    if (showOrderPins) {
      orderPins.forEach((o) => {
        if (typeof o.dropoff_lat === 'number' && typeof o.dropoff_lng === 'number') {
          bounds.extend([o.dropoff_lng, o.dropoff_lat]);
          count += 1;
        }
      });
    }

    if (count === 1) {
      const center = bounds.getCenter();
      map.flyTo({ center: [center.lng, center.lat], zoom: 14.5, duration: 500 });
    } else if (count > 1) {
      map.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 500 });
    }
  };

  // Render Store Pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    storeMarkerRef.current?.remove();
    storeMarkerRef.current = null;
    if (storePin?.latitude && storePin?.longitude) {
      const el = buildStoreMarkerEl(storePin.name);
      storeMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([storePin.longitude, storePin.latitude])
        .addTo(map);
    }
  }, [storePin?.name, storePin?.latitude, storePin?.longitude]);

  // Sync Captain Markers smoothly without flicker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const visibleIds = new Set<string>();
    filteredCaptains.forEach((c) => {
      if (typeof c.latitude !== 'number' || typeof c.longitude !== 'number') return;
      visibleIds.add(c.user_id);

      const isSel = c.user_id === effectiveSelectedId;
      const existing = captainMarkersRef.current.get(c.user_id);
      if (existing) {
        existing.setLngLat([c.longitude, c.latitude]);
        const newEl = buildCaptainMarkerEl(c, isSel);
        const curEl = existing.getElement();
        curEl.innerHTML = newEl.innerHTML;
        curEl.onclick = () => {
          handleSelectCaptain(c);
          map.flyTo({ center: [c.longitude!, c.latitude!], zoom: Math.max(map.getZoom(), 14.5), duration: 400 });
        };
      } else {
        const el = buildCaptainMarkerEl(c, isSel);
        el.onclick = () => {
          handleSelectCaptain(c);
          map.flyTo({ center: [c.longitude!, c.latitude!], zoom: Math.max(map.getZoom(), 14.5), duration: 400 });
        };
        const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([c.longitude, c.latitude])
          .addTo(map);
        captainMarkersRef.current.set(c.user_id, marker);
      }
    });

    // Remove filtered-out or removed captains
    for (const [uid, marker] of captainMarkersRef.current.entries()) {
      if (!visibleIds.has(uid)) {
        marker.remove();
        captainMarkersRef.current.delete(uid);
      }
    }

    if (!hasAutoFittedRef.current && (visibleIds.size > 0 || storePin?.latitude)) {
      hasAutoFittedRef.current = true;
      setTimeout(() => fitAllPoints(), 180);
    }
  }, [filteredCaptains, effectiveSelectedId]);

  // Sync Customer Order Dropoff Pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    orderMarkersRef.current.forEach((m) => m.remove());
    orderMarkersRef.current.clear();

    if (!showOrderPins) return;

    orderPins.forEach((o) => {
      if (typeof o.dropoff_lat !== 'number' || typeof o.dropoff_lng !== 'number') return;
      const el = buildOrderMarkerEl(o);
      el.title = `#${o.order_number}${o.customer_name ? ` - ${o.customer_name}` : ''}${o.delivery_address_text ? ` (${o.delivery_address_text})` : ''}`;
      if (onToggleOrderSelect) {
        el.onclick = () => onToggleOrderSelect(o.id);
      }
      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([o.dropoff_lng, o.dropoff_lat])
        .addTo(map);
      orderMarkersRef.current.set(o.id, marker);
    });
  }, [orderPins, showOrderPins, onToggleOrderSelect]);

  // Pan to externally selected captain
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedCaptain) return;
    if (typeof selectedCaptain.latitude === 'number' && typeof selectedCaptain.longitude === 'number') {
      map.flyTo({
        center: [selectedCaptain.longitude, selectedCaptain.latitude],
        zoom: Math.max(map.getZoom(), 14.5),
        duration: 450,
      });
    }
  }, [effectiveSelectedId]);

  const captainsWithGpsCount = filteredCaptains.filter(
    (c) => typeof c.latitude === 'number' && typeof c.longitude === 'number'
  ).length;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col" dir="rtl">
      {/* Top Filter & Status Bar */}
      <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
              isRealtimeConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            <Radio className={`w-3 h-3 ${isRealtimeConnected ? 'animate-pulse text-emerald-600' : ''}`} />
            <span>{isRealtimeConnected ? 'بث حي مباشر' : 'رادار الأسطول'}</span>
          </span>

          {(
            [
              { id: 'all', label: `الكل (${counts.all})`, dot: 'bg-slate-500' },
              { id: 'idle', label: `متاح (${counts.idle})`, dot: 'bg-emerald-500' },
              { id: 'busy', label: `في توصيلة (${counts.busy})`, dot: 'bg-blue-600' },
              { id: 'offline', label: `غير متصل (${counts.offline})`, dot: 'bg-slate-400' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-2.5 py-1 rounded-full border transition cursor-pointer inline-flex items-center gap-1.5 ${
                statusFilter === f.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${f.dot}`} />
              <span>{f.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {orderPins.length > 0 && (
            <button
              type="button"
              onClick={() => setShowOrderPins((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                showOrderPins
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-white text-slate-500 border-slate-200'
              }`}
            >
              {showOrderPins ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>دبابيس الطلبات ({orderPins.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={fitAllPoints}
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            title="توسيط الخريطة على جميع العناصر"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>توسيط</span>
          </button>
        </div>
      </div>

      {/* Map Canvas */}
      <div className={`relative w-full ${heightClass} bg-slate-100`}>
        <div ref={containerRef} className="w-full h-full" />

        {/* Empty GPS Overlay Hint */}
        {captainsWithGpsCount === 0 && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-10 px-3.5 py-1.5 rounded-full bg-slate-900/85 text-white text-[11px] font-bold shadow-md flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-amber-400" />
            <span>لا توجد إحداثيات GPS مسجّلة للكباتن المصفّين حالياً — ستظهر تلقائياً عند فتح تطبيق الكابتن.</span>
          </div>
        )}

        {/* Selected Captain Floating Drawer Card */}
        {selectedCaptain && (
          <div className="absolute bottom-3 right-3 left-3 sm:left-auto sm:w-96 z-20 bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200 shadow-xl p-3.5 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0 ${
                    !selectedCaptain.is_online
                      ? 'bg-slate-500'
                      : selectedCaptain.is_busy || (selectedCaptain.active_trips_count || 0) > 0
                        ? 'bg-blue-600'
                        : 'bg-emerald-600'
                  }`}
                >
                  {selectedCaptain.vehicle_type === 'CAR' ? (
                    <Car className="w-4 h-4" />
                  ) : (
                    <Bike className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-black text-slate-900 truncate">{selectedCaptain.name}</div>
                  <div className="text-[11px] text-slate-500 font-medium flex items-center gap-1.5">
                    <span dir="ltr">{selectedCaptain.phone_number}</span>
                    <span>•</span>
                    <span>{formatRelativeSeen(selectedCaptain.last_seen_at)}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleSelectCaptain(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`px-2 py-0.5 rounded-full font-extrabold ${
                  !selectedCaptain.is_online
                    ? 'bg-slate-100 text-slate-600'
                    : selectedCaptain.is_busy || (selectedCaptain.active_trips_count || 0) > 0
                      ? 'bg-blue-50 text-blue-700'
                      : 'bg-emerald-50 text-emerald-700'
                }`}
              >
                {!selectedCaptain.is_online
                  ? 'غير متصل'
                  : selectedCaptain.is_busy || (selectedCaptain.active_trips_count || 0) > 0
                    ? `في توصيلة (${selectedCaptain.active_trips_count || selectedCaptain.active_trips?.length || 1})`
                    : 'متاح الآن'}
              </span>
              {typeof selectedCaptain.cash_in_hand === 'number' && selectedCaptain.cash_in_hand > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-bold">
                  <Wallet className="w-3 h-3" />
                  <span>عهدة: {selectedCaptain.cash_in_hand.toFixed(0)} ج.م</span>
                </span>
              )}
              {selectedCaptain.phone_number && (
                <a
                  href={`tel:${selectedCaptain.phone_number}`}
                  className="mr-auto inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900 text-white font-bold hover:bg-slate-800"
                >
                  <Phone className="w-3 h-3" />
                  <span>اتصال</span>
                </a>
              )}
            </div>

            {selectedCaptain.active_trips && selectedCaptain.active_trips.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5 max-h-32 overflow-y-auto">
                <div className="text-[10px] font-black text-slate-400 flex items-center gap-1">
                  <Package className="w-3 h-3" /> الطلبات الجارية مع الكابتن:
                </div>
                {selectedCaptain.active_trips.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-100"
                  >
                    <div className="min-w-0">
                      <span className="font-black text-slate-900">#{t.order_number}</span>
                      {t.restaurant_name && (
                        <span className="mr-1.5 text-[10px] text-slate-500 inline-flex items-center gap-0.5">
                          <Store className="w-2.5 h-2.5" /> {t.restaurant_name}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold text-[10px]">
                      {t.status_display}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Legend */}
      <div className="px-3.5 py-2 bg-white border-t border-slate-100 flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" /> كابتن متاح
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-600" /> كابتن في توصيلة (الرقم = عدد الطلبات)
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-slate-500" /> غير متصل (آخر موقع معروف)
        </span>
        {orderPins.length > 0 && (
          <>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-amber-500" /> طلب بانتظار التوزيع
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-indigo-600" /> طلب مسند
            </span>
          </>
        )}
      </div>
    </div>
  );
};

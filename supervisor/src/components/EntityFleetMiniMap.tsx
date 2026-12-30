import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Bike,
  Car,
  Crosshair,
  MapPin,
  Phone,
  Radio,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../api/client';
import { centrifugo } from '../api/centrifugo';

export interface MiniRadarDriver {
  id: string;
  user_id: string;
  username?: string;
  name: string;
  phone_number: string;
  vehicle_type: string;
  is_active?: boolean;
  is_suspended?: boolean;
  is_online: boolean;
  is_busy: boolean;
  cash_in_hand?: number;
  total_delivered_orders: number;
  latitude?: number | null;
  longitude?: number | null;
  last_seen_at?: string | null;
  active_trips_count?: number;
}

export interface MiniRadarOrderPin {
  id: string;
  order_number: string;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  assigned_driver_name?: string;
}

interface EntityFleetMiniMapProps {
  drivers: MiniRadarDriver[];
  trackingChannel?: string | null;
  storePin?: { name: string; latitude?: number | null; longitude?: number | null } | null;
  orderPins?: MiniRadarOrderPin[];
  onSelectDriverProfile?: (userId: string) => void;
  heightClass?: string;
}

type FilterMode = 'all' | 'idle' | 'busy' | 'offline';

function ensureRtl() {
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

export function formatRelativeTimeAr(iso?: string | null): string {
  if (!iso) return 'لا يوجد موقع بعد';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 30) return 'الآن';
  if (diffSec < 60) return `منذ ${diffSec} ث`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  return `منذ ${Math.floor(diffHr / 24)} يوم`;
}

function createDriverEl(d: MiniRadarDriver, selected: boolean): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'cursor:pointer;display:flex;flex-direction:column;align-items:center;user-select:none;';
  const trips = d.active_trips_count || 0;
  const online = Boolean(d.is_active !== false && d.is_online && !d.is_suspended);
  const busy = online && (d.is_busy || trips > 0);
  const bg = !online ? '#64748b' : busy ? '#2563eb' : '#059669';
  const ring = selected ? '0 0 0 4px rgba(215,15,100,0.35)' : '0 3px 10px rgba(15,23,42,0.28)';
  const safeName = (d.name || '').replace(/[<>&"]/g, '').slice(0, 14);
  const badge =
    trips > 0
      ? `<span style="position:absolute;top:-5px;right:-5px;min-width:17px;height:17px;padding:0 4px;border-radius:999px;background:#d70f64;color:#fff;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid #fff;">${trips}</span>`
      : '';
  wrap.innerHTML = `
    <div style="position:relative;width:34px;height:34px;border-radius:999px;background:${bg};border:2.5px solid #fff;box-shadow:${ring};display:flex;align-items:center;justify-content:center;opacity:${online ? 1 : 0.75};">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>
      ${badge}
    </div>
    <div style="margin-top:2px;padding:1px 6px;border-radius:999px;background:rgba(15,23,42,0.88);color:#fff;font-size:10px;font-weight:800;white-space:nowrap;">${safeName}</div>
  `;
  return wrap;
}

export const EntityFleetMiniMap: React.FC<EntityFleetMiniMapProps> = ({
  drivers,
  trackingChannel,
  storePin,
  orderPins = [],
  onSelectDriverProfile,
  heightClass = 'h-[360px]',
}) => {
  const [liveDrivers, setLiveDrivers] = useState<MiniRadarDriver[]>(drivers);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [isLive, setIsLive] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const driverMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const orderMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const storeMarkerRef = useRef<maplibregl.Marker | null>(null);
  const fittedRef = useRef(false);

  useEffect(() => {
    setLiveDrivers(drivers);
  }, [drivers]);

  // Subscribe to isolated agency/store tracking channel via Centrifugo
  useEffect(() => {
    if (!trackingChannel) return;
    void centrifugo.connect();
    setIsLive(true);
    const unsub = centrifugo.subscribe(trackingChannel, (msg: any) => {
      if (!msg) return;
      const ev = msg.type || msg.event;
      const p = msg.data || msg;
      if (ev === 'DRIVER_LOCATION' && p?.driver_id) {
        const uid = String(p.driver_id);
        const lat = Number(p.latitude);
        const lng = Number(p.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        const tsIso = p.timestamp ? new Date(Number(p.timestamp) * 1000).toISOString() : new Date().toISOString();
        setLiveDrivers((prev) =>
          prev.map((d) =>
            d.user_id === uid
              ? {
                  ...d,
                  latitude: lat,
                  longitude: lng,
                  last_seen_at: tsIso,
                  is_online: true,
                  active_trips_count:
                    typeof p.active_trips_count === 'number' ? p.active_trips_count : d.active_trips_count,
                }
              : d
          )
        );
      }
    });
    return () => {
      unsub();
      setIsLive(false);
    };
  }, [trackingChannel]);

  const filteredDrivers = useMemo(() => {
    return liveDrivers.filter((d) => {
      const online = Boolean(d.is_active !== false && d.is_online && !d.is_suspended);
      const busy = online && (d.is_busy || (d.active_trips_count || 0) > 0);
      if (filter === 'idle') return online && !busy;
      if (filter === 'busy') return busy;
      if (filter === 'offline') return !online;
      return true;
    });
  }, [liveDrivers, filter]);

  const selectedDriver = useMemo(
    () => liveDrivers.find((d) => d.user_id === selectedUserId) || null,
    [liveDrivers, selectedUserId]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    ensureRtl();
    const apiBase = API_BASE_URL.replace(/\/$/, '');
    const initCenter: [number, number] =
      storePin?.longitude && storePin?.latitude ? [storePin.longitude, storePin.latitude] : [31.615, 30.15];

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: `${apiBase}/api/v1/auth/map-style/light.json?app=supervisor&v=1`,
      center: initCenter,
      zoom: 12.8,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');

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
      driverMarkersRef.current.forEach((m) => m.remove());
      driverMarkersRef.current.clear();
      orderMarkersRef.current.forEach((m) => m.remove());
      orderMarkersRef.current.clear();
      storeMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  const fitBounds = () => {
    const map = mapRef.current;
    if (!map) return;
    const b = new maplibregl.LngLatBounds();
    let cnt = 0;
    if (storePin?.latitude && storePin?.longitude) {
      b.extend([storePin.longitude, storePin.latitude]);
      cnt += 1;
    }
    filteredDrivers.forEach((d) => {
      if (typeof d.latitude === 'number' && typeof d.longitude === 'number') {
        b.extend([d.longitude, d.latitude]);
        cnt += 1;
      }
    });
    orderPins.forEach((o) => {
      if (typeof o.dropoff_lat === 'number' && typeof o.dropoff_lng === 'number') {
        b.extend([o.dropoff_lng, o.dropoff_lat]);
        cnt += 1;
      }
    });
    if (cnt === 1) {
      const c = b.getCenter();
      map.flyTo({ center: [c.lng, c.lat], zoom: 14.5, duration: 400 });
    } else if (cnt > 1) {
      map.fitBounds(b, { padding: 48, maxZoom: 15, duration: 450 });
    }
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    storeMarkerRef.current?.remove();
    storeMarkerRef.current = null;
    if (storePin?.latitude && storePin?.longitude) {
      const el = document.createElement('div');
      const safe = (storePin.name || 'المتجر').replace(/[<>&"]/g, '').slice(0, 16);
      el.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;"><div style="width:34px;height:34px;border-radius:12px;background:#0f172a;color:#fff;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:11px;">متجر</div><div style="margin-top:2px;padding:1px 6px;border-radius:999px;background:#0f172a;color:#fff;font-size:10px;font-weight:800;">${safe}</div></div>`;
      storeMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([storePin.longitude, storePin.latitude])
        .addTo(map);
    }
  }, [storePin?.name, storePin?.latitude, storePin?.longitude]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const visible = new Set<string>();
    filteredDrivers.forEach((d) => {
      if (typeof d.latitude !== 'number' || typeof d.longitude !== 'number') return;
      visible.add(d.user_id);
      const isSel = d.user_id === selectedUserId;
      const existing = driverMarkersRef.current.get(d.user_id);
      if (existing) {
        existing.setLngLat([d.longitude, d.latitude]);
        const nextEl = createDriverEl(d, isSel);
        const curEl = existing.getElement();
        curEl.innerHTML = nextEl.innerHTML;
        curEl.onclick = () => setSelectedUserId(d.user_id);
      } else {
        const el = createDriverEl(d, isSel);
        el.onclick = () => setSelectedUserId(d.user_id);
        const m = new maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([d.longitude, d.latitude])
          .addTo(map);
        driverMarkersRef.current.set(d.user_id, m);
      }
    });
    for (const [uid, m] of driverMarkersRef.current.entries()) {
      if (!visible.has(uid)) {
        m.remove();
        driverMarkersRef.current.delete(uid);
      }
    }
    if (!fittedRef.current && (visible.size > 0 || storePin?.latitude)) {
      fittedRef.current = true;
      setTimeout(() => fitBounds(), 160);
    }
  }, [filteredDrivers, selectedUserId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    orderMarkersRef.current.forEach((m) => m.remove());
    orderMarkersRef.current.clear();
    orderPins.forEach((o) => {
      if (typeof o.dropoff_lat !== 'number' || typeof o.dropoff_lng !== 'number') return;
      const el = document.createElement('div');
      const num = (o.order_number || '').replace(/[<>&"]/g, '').slice(-5);
      el.innerHTML = `<div style="padding:2px 6px;border-radius:8px;background:#4f46e5;color:#fff;border:2px solid #fff;font-size:10px;font-weight:900;box-shadow:0 2px 6px rgba(0,0,0,0.25);">#${num}</div>`;
      const m = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([o.dropoff_lng, o.dropoff_lat])
        .addTo(map);
      orderMarkersRef.current.set(o.id, m);
    });
  }, [orderPins]);

  const gpsCount = filteredDrivers.filter((d) => typeof d.latitude === 'number' && typeof d.longitude === 'number').length;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col" dir="rtl">
      <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <Radio className={`w-3 h-3 ${isLive ? 'animate-pulse' : ''}`} />
            <span>رادار حي مباشر</span>
          </span>
          {(
            [
              { id: 'all', label: `الكل (${liveDrivers.length})` },
              { id: 'idle', label: 'متاح' },
              { id: 'busy', label: 'في توصيلة' },
              { id: 'offline', label: 'غير متصل' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-2.5 py-1 rounded-full border cursor-pointer ${
                filter === f.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={fitBounds}
          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>توسيط</span>
        </button>
      </div>

      <div className={`relative w-full ${heightClass} bg-slate-100`}>
        <div ref={containerRef} className="w-full h-full" />
        {gpsCount === 0 && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-10 px-3 py-1.5 rounded-full bg-slate-900/85 text-white text-[11px] font-bold flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-amber-400" />
            <span>لا توجد إحداثيات GPS نشطة حالياً — ستظهر تلقائياً عند اتصال الكباتن.</span>
          </div>
        )}

        {selectedDriver && (
          <div className="absolute bottom-3 right-3 left-3 sm:left-auto sm:w-80 z-20 bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200 shadow-xl p-3 text-xs space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                  {selectedDriver.vehicle_type === 'CAR' ? <Car className="w-4 h-4" /> : <Bike className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="font-black text-slate-900 truncate">{selectedDriver.name}</div>
                  <div className="text-[10px] text-slate-500">
                    {formatRelativeTimeAr(selectedDriver.last_seen_at)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserId(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {typeof selectedDriver.cash_in_hand === 'number' && selectedDriver.cash_in_hand > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-bold">
                  <Wallet className="w-3 h-3" /> {selectedDriver.cash_in_hand.toFixed(0)} ج.م
                </span>
              )}
              {selectedDriver.phone_number && (
                <a
                  href={`tel:${selectedDriver.phone_number}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold"
                >
                  <Phone className="w-3 h-3" /> اتصال
                </a>
              )}
              {onSelectDriverProfile && (
                <button
                  type="button"
                  onClick={() => onSelectDriverProfile(selectedDriver.user_id)}
                  className="mr-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-white font-bold cursor-pointer"
                >
                  <UserCheck className="w-3 h-3" /> ملف الكابتن
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
} from 'lucide-react';
import { api, API_BASE_URL } from '../api/client';

interface CoverageZoneItem {
  id: string;
  name: string;
  city?: string;
  center?: { latitude: number; longitude: number } | null;
  polygon_coordinates?: [number, number][];
}

interface StoreLocationPickerMapProps {
  latitude: number;
  longitude: number;
  onChange: (lat: number, lng: number, detectedAddress?: string) => void;
  onZoneValidityChange?: (isValid: boolean, zoneName: string | null) => void;
}

const ZONES_SOURCE_ID = 'nawlny-coverage-zones';
const ZONES_FILL_LAYER_ID = 'nawlny-coverage-zones-fill';
const ZONES_LINE_LAYER_ID = 'nawlny-coverage-zones-line';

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

function buildZonesGeoJson(zones: CoverageZoneItem[]): {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: { id: string; name: string };
    geometry: { type: 'Polygon'; coordinates: [number, number][][] };
  }>;
} {
  const features: Array<{
    type: 'Feature';
    properties: { id: string; name: string };
    geometry: { type: 'Polygon'; coordinates: [number, number][][] };
  }> = [];
  for (const z of zones) {
    const raw = z.polygon_coordinates;
    if (!Array.isArray(raw) || raw.length < 3) continue;
    // Backend stores [lat, lng]; GeoJSON requires [lng, lat] closed ring
    const ring: [number, number][] = raw
      .filter((pt) => Array.isArray(pt) && pt.length >= 2)
      .map((pt) => [Number(pt[1]), Number(pt[0])]);
    if (ring.length < 3) continue;
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
    features.push({
      type: 'Feature',
      properties: { id: z.id, name: z.name },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function syncZonesLayer(map: maplibregl.Map, zones: CoverageZoneItem[]) {
  if (!map.isStyleLoaded()) return;
  const geojson = buildZonesGeoJson(zones);
  const existing = map.getSource(ZONES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (existing) {
    existing.setData(geojson);
    return;
  }
  try {
    map.addSource(ZONES_SOURCE_ID, {
      type: 'geojson',
      data: geojson,
    });
    map.addLayer({
      id: ZONES_FILL_LAYER_ID,
      type: 'fill',
      source: ZONES_SOURCE_ID,
      paint: {
        'fill-color': '#10b981',
        'fill-opacity': 0.13,
      },
    });
    map.addLayer({
      id: ZONES_LINE_LAYER_ID,
      type: 'line',
      source: ZONES_SOURCE_ID,
      paint: {
        'line-color': '#059669',
        'line-width': 2,
        'line-dasharray': [3, 2],
      },
    });
  } catch {
    // Ignore transient style-load race
  }
}

export const StoreLocationPickerMap: React.FC<StoreLocationPickerMapProps> = ({
  latitude,
  longitude,
  onChange,
  onZoneValidityChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const zonesRef = useRef<CoverageZoneItem[]>([]);
  const onChangeRef = useRef(onChange);
  const onZoneValidityRef = useRef(onZoneValidityChange);
  onChangeRef.current = onChange;
  onZoneValidityRef.current = onZoneValidityChange;

  const [checkingZone, setCheckingZone] = useState(false);
  const [zoneName, setZoneName] = useState<string | null>(null);
  const [inZone, setInZone] = useState<boolean>(true);
  const [locating, setLocating] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [zones, setZones] = useState<CoverageZoneItem[]>([]);

  const applyZonesList = (list: CoverageZoneItem[]) => {
    if (!Array.isArray(list) || list.length === 0) return;
    zonesRef.current = list;
    setZones(list);
    if (mapRef.current) {
      syncZonesLayer(mapRef.current, list);
    }
  };

  const checkZone = async (lat: number, lng: number) => {
    setCheckingZone(true);
    const res = await api.detectCoverageZone(lat, lng);
    setCheckingZone(false);
    if (res.data) {
      const matched = res.data.matched_zone || res.data.zone || null;
      const covered = Boolean(matched || res.data.in_zone || res.data.covered);
      setInZone(covered);
      setZoneName(matched?.name || null);
      onZoneValidityRef.current?.(covered, matched?.name || null);
      if (Array.isArray(res.data.zones) && res.data.zones.length > 0 && zonesRef.current.length === 0) {
        applyZonesList(res.data.zones);
      }
    }
  };

  useEffect(() => {
    api.getCoverageZones().then((res) => {
      const list = Array.isArray(res.data)
        ? (res.data as CoverageZoneItem[])
        : Array.isArray(res.data?.zones)
          ? res.data.zones
          : [];
      if (list.length > 0) applyZonesList(list);
    });
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    ensureRtl();
    const apiBase = API_BASE_URL.replace(/\/$/, '');
    const startLat = Number.isFinite(latitude) && latitude !== 0 ? latitude : 30.15;
    const startLng = Number.isFinite(longitude) && longitude !== 0 ? longitude : 31.615;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: `${apiBase}/api/v1/auth/map-style/light.json?app=supervisor&v=1`,
      center: [startLng, startLat],
      zoom: 14.5,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');

    const renderZones = () => {
      if (zonesRef.current.length > 0) {
        syncZonesLayer(map, zonesRef.current);
      }
    };
    map.on('load', renderZones);
    map.on('styledata', renderZones);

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

    let moveTimer: number | null = null;
    map.on('moveend', () => {
      const center = map.getCenter();
      const nextLat = Number(center.lat.toFixed(6));
      const nextLng = Number(center.lng.toFixed(6));
      onChangeRef.current(nextLat, nextLng);
      if (moveTimer) window.clearTimeout(moveTimer);
      moveTimer = window.setTimeout(() => {
        void checkZone(nextLat, nextLng);
      }, 260);
    });

    mapRef.current = map;
    void checkZone(startLat, startLng);

    return () => {
      if (moveTimer) window.clearTimeout(moveTimer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const jumpTo = (lat: number, lng: number) => {
    mapRef.current?.flyTo({ center: [lng, lat], zoom: 14.5, duration: 500 });
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        jumpTo(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleReverseGeocode = async () => {
    const c = mapRef.current?.getCenter();
    const lat = c ? Number(c.lat.toFixed(6)) : latitude;
    const lng = c ? Number(c.lng.toFixed(6)) : longitude;
    setGeocoding(true);
    try {
      const apiBase = API_BASE_URL.replace(/\/$/, '');
      const resp = await fetch(`${apiBase}/api/v1/auth/reverse-geocode/?lat=${lat}&lng=${lng}`);
      if (resp.ok) {
        const j = await resp.json();
        const addr = j?.address || j?.display_name || j?.formatted_address;
        if (addr && typeof addr === 'string') {
          onChangeRef.current(lat, lng, addr);
        }
      }
    } catch {
      // ignore
    }
    setGeocoding(false);
  };

  return (
    <div className="space-y-3" dir="rtl">
      {/* Quick Zone Jump Pills */}
      {zones.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-bold text-slate-500">انتقال سريع لمنطقة تغطية:</span>
          {zones.map((z) =>
            z.center && typeof z.center.latitude === 'number' && typeof z.center.longitude === 'number' ? (
              <button
                key={z.id}
                type="button"
                onClick={() => jumpTo(z.center!.latitude, z.center!.longitude)}
                className={`px-2.5 py-1 rounded-full border font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                  zoneName === z.name
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-pink-50 hover:bg-pink-100 text-primary border-pink-200'
                }`}
              >
                <MapPin className="w-3 h-3" />
                <span>{z.name}</span>
              </button>
            ) : null
          )}
        </div>
      )}

      {/* Map Container with Fixed High-Precision Center Pin */}
      <div className="relative h-72 sm:h-80 rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
        <div ref={containerRef} className="w-full h-full" />

        {/* Fixed Center Pin */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
          <div className="-mt-9 flex flex-col items-center">
            <div
              className={`w-10 h-10 rounded-full text-white border-4 border-white shadow-xl flex items-center justify-center transition-colors ${
                inZone ? 'bg-primary' : 'bg-rose-600'
              }`}
            >
              <MapPin className="w-5 h-5" />
            </div>
            <div className="w-2.5 h-2.5 rounded-full bg-slate-900/35 blur-[1px] mt-0.5" />
          </div>
        </div>

        {/* Floating Map Action Controls */}
        <div className="absolute top-3 right-3 z-20 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={handleLocateMe}
            disabled={locating}
            className="px-3 py-1.5 rounded-xl bg-white/95 hover:bg-white text-slate-800 border border-slate-200 shadow-sm text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" /> : <Crosshair className="w-3.5 h-3.5 text-primary" />}
            <span>موقعي الحالي</span>
          </button>
          <button
            type="button"
            onClick={() => void handleReverseGeocode()}
            disabled={geocoding}
            className="px-3 py-1.5 rounded-xl bg-white/95 hover:bg-white text-slate-800 border border-slate-200 shadow-sm text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {geocoding ? <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" /> : <Navigation className="w-3.5 h-3.5 text-indigo-600" />}
            <span>تعبئة العنوان من الدبوس</span>
          </button>
        </div>

        {/* Coordinates Badge */}
        <div
          dir="ltr"
          className="absolute bottom-2.5 right-2.5 z-10 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white font-mono text-[10px] font-bold"
        >
          {latitude.toFixed(5)}, {longitude.toFixed(5)}
        </div>
      </div>

      {/* Coverage Zone Validation Banner */}
      <div
        className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
          checkingZone
            ? 'bg-slate-50 border-slate-200 text-slate-600'
            : inZone
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}
      >
        {checkingZone ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>جاري التحقق من منطقة التغطية...</span>
          </>
        ) : inZone ? (
          <>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              الموقع ضمن منطقة التغطية المفعّلة{zoneName ? `: ${zoneName}` : ''} — المنطقة المظلّلة بالأخضر توضّح حدود التغطية.
            </span>
          </>
        ) : (
          <>
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>هذا الموقع خارج مناطق التغطية المفعّلة حالياً — يرجى تحريك الدبوس داخل إحدى المناطق المظلّلة بالأخضر للحفظ.</span>
          </>
        )}
      </div>
    </div>
  );
};

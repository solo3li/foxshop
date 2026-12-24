import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Pencil, Undo2, Trash2, Store, Search, CheckCircle2, AlertTriangle } from 'lucide-react';
import { API_BASE_URL } from '../api/client';
import type { ZoneMapStorePin } from '../types';
import { buildTileAttribution, buildTileUrl, useLiveMapConfig } from '../utils/mapConfig';

export interface OtherZoneOutline {
  id: string;
  name: string;
  coordinates: [number, number][];
}

interface ZonePolygonMapProps {
  coordinates: [number, number][];
  onChange: (coords: [number, number][]) => void;
  otherZones: OtherZoneOutline[];
  stores: ZoneMapStorePin[];
  canEdit: boolean;
}

const DEFAULT_CENTER: [number, number] = [30.15, 31.615];

/** Client-side ray-casting matching backend DeliveryZone.contains_point */
export function isPointInPolygon(lat: number, lng: number, coords: [number, number][]): boolean {
  if (!coords || coords.length < 3) return false;
  let inside = false;
  const n = coords.length;
  let [p1Lat, p1Lng] = coords[0];
  for (let i = 1; i <= n; i++) {
    const [p2Lat, p2Lng] = coords[i % n];
    if (Math.min(p1Lat, p2Lat) < lat && lat <= Math.max(p1Lat, p2Lat)) {
      if (lng <= Math.max(p1Lng, p2Lng)) {
        const xinters =
          p1Lat !== p2Lat ? ((lat - p1Lat) * (p2Lng - p1Lng)) / (p2Lat - p1Lat) + p1Lng : p1Lng;
        if (p1Lng === p2Lng || lng <= xinters) {
          inside = !inside;
        }
      }
    }
    p1Lat = p2Lat;
    p1Lng = p2Lng;
  }
  return inside;
}

export const ZonePolygonMap: React.FC<ZonePolygonMapProps> = ({
  coordinates,
  onChange,
  otherZones,
  stores,
  canEdit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const activeLayerRef = useRef<L.LayerGroup | null>(null);
  const othersLayerRef = useRef<L.LayerGroup | null>(null);
  const storesLayerRef = useRef<L.LayerGroup | null>(null);
  const liveMapConfig = useLiveMapConfig();

  const [isDrawing, setIsDrawing] = useState(false);
  const [showStores, setShowStores] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);

  const isDrawingRef = useRef(isDrawing);
  const canEditRef = useRef(canEdit);
  const coordsRef = useRef(coordinates);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    isDrawingRef.current = isDrawing;
  }, [isDrawing]);

  useEffect(() => {
    canEditRef.current = canEdit;
  }, [canEdit]);

  useEffect(() => {
    coordsRef.current = coordinates;
  }, [coordinates]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const insideStoresCount = useMemo(() => {
    if (coordinates.length < 3) return 0;
    return stores.filter((s) => isPointInPolygon(s.latitude, s.longitude, coordinates)).length;
  }, [stores, coordinates]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 12,
      zoomControl: false,
    });
    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    tileLayerRef.current = L.tileLayer(buildTileUrl(liveMapConfig), {
      attribution: buildTileAttribution(liveMapConfig),
      maxZoom: 19,
    }).addTo(map);

    othersLayerRef.current = L.layerGroup().addTo(map);
    storesLayerRef.current = L.layerGroup().addTo(map);
    activeLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (!canEditRef.current || !isDrawingRef.current) return;
      const lat = Number(ev.latlng.lat.toFixed(6));
      const lng = Number(ev.latlng.lng.toFixed(6));
      onChangeRef.current([...coordsRef.current, [lat, lng]]);
    });

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      activeLayerRef.current = null;
      othersLayerRef.current = null;
      storesLayerRef.current = null;
    };
  }, []);

  // Swap tile layer live when map provider or version changes
  useEffect(() => {
    const map = mapRef.current;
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

  // Update cursor style during drawing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.style.cursor = canEdit && isDrawing ? 'crosshair' : '';
  }, [canEdit, isDrawing]);

  // Fit bounds when switching zones (based on polygon coords identity change when non-empty on first render)
  const fittedKeyRef = useRef<string>('');
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const key = otherZones.map((z) => z.id).join(',') + '|' + (coordinates.length > 0 ? 'has' : 'empty');
    if (fittedKeyRef.current === key) return;
    fittedKeyRef.current = key;
    if (coordinates.length >= 3) {
      map.fitBounds(L.latLngBounds(coordinates), { padding: [36, 36], maxZoom: 14 });
    } else if (otherZones.length > 0) {
      const pts = otherZones.flatMap((z) => z.coordinates);
      if (pts.length >= 3) {
        map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 13 });
      }
    } else if (stores.length > 0) {
      const pts: [number, number][] = stores.map((s) => [s.latitude, s.longitude]);
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 13 });
    }
  }, [otherZones, coordinates, stores]);

  // Draw other zones' outlines
  useEffect(() => {
    const grp = othersLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    otherZones.forEach((z) => {
      if (z.coordinates.length < 3) return;
      L.polygon(z.coordinates, {
        color: '#64748b',
        weight: 2,
        dashArray: '6,6',
        fillColor: '#94a3b8',
        fillOpacity: 0.14,
      })
        .bindTooltip(z.name, { direction: 'center', sticky: true })
        .addTo(grp);
    });
  }, [otherZones]);

  // Draw active polygon & draggable vertices
  useEffect(() => {
    const grp = activeLayerRef.current;
    if (!grp) return;
    grp.clearLayers();

    if (coordinates.length >= 3) {
      L.polygon(coordinates, {
        color: '#D70F64',
        weight: 3,
        fillColor: '#D70F64',
        fillOpacity: 0.18,
      }).addTo(grp);
    } else if (coordinates.length === 2) {
      L.polyline(coordinates, {
        color: '#D70F64',
        weight: 3,
        dashArray: '5,5',
      }).addTo(grp);
    }

    coordinates.forEach((pt, idx) => {
      const icon = L.divIcon({
        className: 'fox-vertex-pin',
        html: `<div style="width:18px;height:18px;border-radius:999px;background:#D70F64;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:#fff;font-size:9px;font-weight:900;">${idx + 1}</div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });
      const marker = L.marker(pt, { draggable: canEdit, icon }).addTo(grp);
      if (canEdit) {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          const next = [...coordsRef.current];
          next[idx] = [Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6))];
          onChangeRef.current(next);
        });
      }
    });
  }, [coordinates, canEdit]);

  // Draw store pins colored by whether they fall inside the active polygon
  useEffect(() => {
    const grp = storesLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!showStores) return;

    stores.forEach((s) => {
      const inside = coordinates.length >= 3 && isPointInPolygon(s.latitude, s.longitude, coordinates);
      L.circleMarker([s.latitude, s.longitude], {
        radius: inside ? 6 : 4.5,
        color: '#ffffff',
        weight: 1.5,
        fillColor: inside ? '#10b981' : '#64748b',
        fillOpacity: inside ? 0.95 : 0.72,
      })
        .bindTooltip(`${s.name}${inside ? ' (داخل المضلع)' : ''}`, { direction: 'top' })
        .addTo(grp);
    });
  }, [stores, showStores, coordinates]);

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (q.length < 2 || !mapRef.current) return;
    setSearching(true);
    try {
      const apiBase = API_BASE_URL.replace(/\/$/, '');
      const resp = await fetch(`${apiBase}/api/v1/auth/geocode-search/?q=${encodeURIComponent(q)}`);
      const data = await resp.json();
      const first = data?.results?.[0];
      if (first?.lat && first?.lng) {
        mapRef.current.setView([Number(first.lat), Number(first.lng)], 13);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-3" dir="rtl">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0 flex items-center gap-1.5">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearch();
              }
            }}
            placeholder="ابحث عن مدينة أو حي للانتقال إليه..."
            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <button
            type="button"
            onClick={() => void handleSearch()}
            disabled={searching}
            className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{searching ? '...' : 'بحث'}</span>
          </button>
        </div>

        {canEdit && (
          <>
            <button
              type="button"
              onClick={() => setIsDrawing((v) => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                isDrawing
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-primary text-white border-primary hover:bg-primary-dark'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{isDrawing ? 'إيقاف الرسم (انقر على الخريطة)' : 'رسم نقاط المضلع'}</span>
            </button>

            <button
              type="button"
              disabled={coordinates.length === 0}
              onClick={() => onChange(coordinates.slice(0, -1))}
              className="px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>تراجع</span>
            </button>

            <button
              type="button"
              disabled={coordinates.length === 0}
              onClick={() => {
                onChange([]);
                setIsDrawing(true);
              }}
              className="px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>مسح المضلع</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setShowStores((v) => !v)}
          className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
            showStores
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-slate-50 text-slate-600 border-slate-200'
          }`}
        >
          <Store className="w-3.5 h-3.5" />
          <span>المتاجر ({stores.length})</span>
        </button>
      </div>

      {/* Status chips */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        {coordinates.length >= 3 ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-pink-50 text-primary border border-pink-200">
            <CheckCircle2 className="w-3.5 h-3.5" />
            مضلع صالح ({coordinates.length} نقطة)
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
            <AlertTriangle className="w-3.5 h-3.5" />
            {coordinates.length} نقطة (ارسم 3 نقاط على الأقل لتحديد حدود المنطقة)
          </span>
        )}
        {coordinates.length >= 3 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <Store className="w-3.5 h-3.5" />
            {insideStoresCount} متجر نشط داخل المضلع
          </span>
        )}
        <span className="text-slate-400 font-medium">
          الخط المتقطع الرمادي يمثل المناطق الأخرى • يمكنك سحب أي نقطة رقمية لتعديل الحدود بدقة
        </span>
      </div>

      {/* Map Canvas */}
      <div
        ref={containerRef}
        className="w-full h-[280px] sm:h-[380px] md:h-[430px] rounded-2xl border border-slate-200 overflow-hidden bg-slate-100 relative z-0"
      />
    </div>
  );
};

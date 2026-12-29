'use client';

import React, { useEffect, useRef, useState } from 'react';
import type LType from 'leaflet';
import polyline from '@mapbox/polyline';
import { getPublicApiBaseUrl } from '@/lib/config';
import { useMapConfigStore } from '@/store/mapConfigStore';
import { useUiStore } from '@/store/uiStore';
import type { DeliveryZone } from '@/types/models';

function buildProxyTileUrl(provider: 'OSM' | 'GOOGLE', version: number): string {
  const base = getPublicApiBaseUrl().replace(/\/$/, '');
  return `${base}/api/v1/auth/tiles/{z}/{x}/{y}.png?provider=${provider}&v=${version}`;
}

function buildMartinStyleUrl(theme: 'light' | 'dark', version: number): string {
  const base = getPublicApiBaseUrl().replace(/\/$/, '');
  return `${base}/api/v1/auth/map-style/${theme}.json?v=${version}`;
}

function loadVendorScript(src: string, ready: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ready()) return resolve();
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error(src)));
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(src));
    document.head.appendChild(s);
  });
}

async function createWebBaseLayer(
  L: any,
  provider: 'OSM' | 'GOOGLE',
  version: number,
  theme: 'light' | 'dark' = 'light'
): Promise<any> {
  if (provider !== 'GOOGLE' && typeof window !== 'undefined') {
    try {
      const win = window as any;
      const vendorBase = `${getPublicApiBaseUrl().replace(/\/$/, '')}/api/v1/auth/map-vendor`;
      if (!document.getElementById('nawlny-maplibre-css')) {
        const link = document.createElement('link');
        link.id = 'nawlny-maplibre-css';
        link.rel = 'stylesheet';
        link.href = `${vendorBase}/maplibre-gl.css`;
        document.head.appendChild(link);
      }
      if (!win.L) win.L = L;
      await loadVendorScript(`${vendorBase}/maplibre-gl.js`, () => Boolean(win.maplibregl));
      await loadVendorScript(`${vendorBase}/leaflet-maplibre-gl.js`, () => typeof win.L?.maplibreGL === 'function');
      if (win.maplibregl && typeof win.maplibregl.setRTLTextPlugin === 'function' && !win.__nawlnyRtlLoaded) {
        win.__nawlnyRtlLoaded = true;
        win.maplibregl.setRTLTextPlugin(`${vendorBase}/mapbox-gl-rtl-text.js`, true);
      }
      if (typeof win.L?.maplibreGL === 'function') {
        return win.L.maplibreGL({
          style: buildMartinStyleUrl(theme, version),
          interactive: false,
          attribution: '© OpenStreetMap contributors · Overture Maps',
        });
      }
    } catch {
      // Fallback to raster PNG proxy if WebGL or plugin fails
    }
  }
  return L.tileLayer(buildProxyTileUrl(provider, version), {
    maxZoom: 19,
    updateWhenIdle: true,
    updateWhenZooming: false,
    keepBuffer: 2,
    attribution: provider === 'GOOGLE' ? '&copy; Google' : '&copy; OpenStreetMap contributors',
  });
}

export interface MapMarkerPoint {
  lat: number;
  lng: number;
  label?: string;
  color?: string;
  kind?: 'store' | 'customer' | 'driver' | 'pin';
}

interface DynamicMapProps {
  center: { lat: number; lng: number };
  zoom?: number;
  markers?: MapMarkerPoint[];
  encodedPolyline?: string | null;
  pickable?: boolean;
  onPick?: (coords: { lat: number; lng: number }) => void;
  /** World-class Uber/Talabat center-pin drag mode (matches app/LocationPickerModal) */
  centerPin?: boolean;
  /** Increment to programmatically fly/recenter the map in centerPin mode */
  flyToKey?: number;
  /** Active delivery zones drawn as soft pink coverage polygons */
  zones?: DeliveryZone[];
  /** Controls center pin color (pink when covered, red when outside coverage) */
  inCoverage?: boolean;
  /** Fired on moveend (user pan/zoom) in centerPin mode */
  onCenterChange?: (coords: { lat: number; lng: number }) => void;
  /** Fired on movestart / moveend in centerPin mode */
  onMovingChange?: (moving: boolean) => void;
  /** Hide Leaflet +/- zoom buttons for a cleaner mobile look */
  hideZoomControl?: boolean;
  className?: string;
}

const MARKER_HTML: Record<string, (color: string, label?: string) => string> = {
  store: (color) =>
    `<div style="width:36px;height:36px;border-radius:12px;background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;color:#fff;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/></svg></div>`,
  customer: (color) =>
    `<div style="width:36px;height:36px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;color:#fff;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div>`,
  driver: (color) =>
    `<div style="width:40px;height:40px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 4px 14px rgba(215,15,100,.4);display:flex;align-items:center;justify-content:center;color:#fff;"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg></div>`,
  pin: (color) =>
    `<div style="width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;"><div style="width:10px;height:10px;border-radius:50%;background:#fff;"></div></div>`,
};

export function DynamicMap({
  center,
  zoom = 16,
  markers = [],
  encodedPolyline,
  pickable = false,
  onPick,
  centerPin = false,
  flyToKey = 0,
  zones = [],
  inCoverage = true,
  onCenterChange,
  onMovingChange,
  hideZoomControl = false,
  className = 'w-full h-[360px] rounded-2xl overflow-hidden',
}: DynamicMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const layerGroupRef = useRef<LType.LayerGroup | null>(null);
  const polygonGroupRef = useRef<LType.LayerGroup | null>(null);
  const tileLayerRef = useRef<LType.TileLayer | null>(null);
  const isProgrammaticRef = useRef(false);
  const progTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFlyKeyRef = useRef<number>(flyToKey);

  const [isDragging, setIsDragging] = useState(false);

  const mapConfig = useMapConfigStore((s) => s.config);
  const uiTheme = useUiStore((s) => s.theme);
  const mapTheme: 'light' | 'dark' = uiTheme === 'dark' ? 'dark' : 'light';

  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const onCenterChangeRef = useRef(onCenterChange);
  onCenterChangeRef.current = onCenterChange;
  const onMovingChangeRef = useRef(onMovingChange);
  onMovingChangeRef.current = onMovingChange;

  const beginProgrammaticMove = () => {
    isProgrammaticRef.current = true;
    if (progTimerRef.current) clearTimeout(progTimerRef.current);
    progTimerRef.current = setTimeout(() => {
      isProgrammaticRef.current = false;
      progTimerRef.current = null;
    }, 550);
  };

  useEffect(() => {
    let active = true;
    import('leaflet').then((mod) => {
      if (!active || !containerRef.current || mapRef.current) return;
      const L = mod.default;
      const map = L.map(containerRef.current, {
        center: [center.lat, center.lng],
        zoom,
        zoomControl: !centerPin && !hideZoomControl,
        attributionControl: false,
      });

      const polyGroup = L.layerGroup().addTo(map);
      const group = L.layerGroup().addTo(map);
      mapRef.current = map;
      polygonGroupRef.current = polyGroup;
      layerGroupRef.current = group;

      const provider = mapConfig.effective_map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : 'OSM';
      const version = mapConfig.map_config_version || 1;
      void createWebBaseLayer(L, provider, version, mapTheme).then((baseLayer) => {
        if (!active || !mapRef.current) return;
        tileLayerRef.current = baseLayer.addTo(mapRef.current);
        (tileLayerRef.current as any)?.bringToBack?.();
        setTimeout(() => mapRef.current?.invalidateSize(), 120);
        setTimeout(() => mapRef.current?.invalidateSize(), 360);
      });

      if (centerPin) {
        map.on('movestart', () => {
          if (isProgrammaticRef.current) return;
          setIsDragging(true);
          onMovingChangeRef.current?.(true);
        });
        map.on('moveend', () => {
          setIsDragging(false);
          onMovingChangeRef.current?.(false);
          if (isProgrammaticRef.current) return;
          const c = map.getCenter();
          onCenterChangeRef.current?.({ lat: c.lat, lng: c.lng });
          onPickRef.current?.({ lat: c.lat, lng: c.lng });
        });
      } else if (pickable) {
        map.on('click', (e: LType.LeafletMouseEvent) => {
          onPickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
        });
      }
    });

    return () => {
      active = false;
      if (progTimerRef.current) clearTimeout(progTimerRef.current);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
        polygonGroupRef.current = null;
        tileLayerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-measure map smoothly on container resize (essential inside <dialog> modals)
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !containerRef.current) return;
    const obs = new ResizeObserver(() => {
      mapRef.current?.invalidateSize();
    });
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  // Dynamically switch OSM <-> Google tile provider or light/dark theme live
  useEffect(() => {
    if (!mapRef.current) return;
    import('leaflet').then((mod) => {
      const L = mod.default;
      if (!mapRef.current) return;
      if (tileLayerRef.current) {
        mapRef.current.removeLayer(tileLayerRef.current);
      }
      const provider = mapConfig.effective_map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : 'OSM';
      const version = mapConfig.map_config_version || 1;
      void createWebBaseLayer(L, provider, version, mapTheme).then((baseLayer) => {
        if (!mapRef.current) return;
        tileLayerRef.current = baseLayer.addTo(mapRef.current);
        (tileLayerRef.current as any)?.bringToBack?.();
        setTimeout(() => mapRef.current?.invalidateSize(), 80);
      });
    });
  }, [mapConfig.effective_map_tiles_provider, mapConfig.map_config_version, mapTheme]);

  // Draw active delivery zone polygons (matching app/LocationPickerModal soft pink overlay)
  useEffect(() => {
    if (!mapRef.current || !polygonGroupRef.current) return;
    import('leaflet').then((mod) => {
      const L = mod.default;
      const group = polygonGroupRef.current;
      if (!group) return;
      group.clearLayers();
      for (const z of zones) {
        if (!Array.isArray(z.polygon_coordinates) || z.polygon_coordinates.length < 3) continue;
        L.polygon(z.polygon_coordinates, {
          color: '#D70F64',
          weight: 1.5,
          opacity: 0.55,
          fillColor: '#D70F64',
          fillOpacity: 0.08,
          interactive: false,
        }).addTo(group);
      }
    });
  }, [zones]);

  // Programmatic flyTo when flyToKey changes in centerPin mode
  useEffect(() => {
    if (!centerPin || !mapRef.current) return;
    if (flyToKey === lastFlyKeyRef.current) return;
    lastFlyKeyRef.current = flyToKey;
    beginProgrammaticMove();
    mapRef.current.setView([center.lat, center.lng], zoom, { animate: true });
    setTimeout(() => mapRef.current?.invalidateSize(), 100);
  }, [centerPin, flyToKey, center.lat, center.lng, zoom]);

  // Update markers & polyline (non-centerPin modes)
  useEffect(() => {
    if (centerPin || !mapRef.current || !layerGroupRef.current) return;
    import('leaflet').then((mod) => {
      const L = mod.default;
      const map = mapRef.current;
      const group = layerGroupRef.current;
      if (!map || !group) return;
      group.clearLayers();

      const bounds: Array<[number, number]> = [];
      markers.forEach((m) => {
        if (!Number.isFinite(m.lat) || !Number.isFinite(m.lng)) return;
        const kind = m.kind || 'pin';
        const color =
          m.color ||
          (kind === 'customer' ? '#059669' : kind === 'driver' ? '#D70F64' : '#18181B');
        const icon = L.divIcon({
          className: '',
          html: (MARKER_HTML[kind] || MARKER_HTML.pin)(color, m.label),
          iconSize: [38, 38],
          iconAnchor: kind === 'pin' ? [19, 36] : [19, 19],
        });
        const marker = L.marker([m.lat, m.lng], { icon }).addTo(group);
        if (m.label) marker.bindTooltip(m.label, { direction: 'top', offset: [0, -18] });
        bounds.push([m.lat, m.lng]);
      });

      if (encodedPolyline) {
        try {
          const decoded = polyline.decode(encodedPolyline) as Array<[number, number]>;
          if (decoded.length > 1) {
            L.polyline(decoded, {
              color: '#D70F64',
              weight: 4,
              opacity: 0.9,
            }).addTo(group);
            decoded.forEach((pt) => bounds.push(pt));
          }
        } catch {}
      }

      if (pickable) {
        map.setView([center.lat, center.lng], zoom, { animate: true });
      } else if (bounds.length >= 2) {
        map.fitBounds(bounds, { padding: [44, 44], maxZoom: 16 });
      } else if (bounds.length === 1) {
        map.setView(bounds[0], zoom);
      } else {
        map.setView([center.lat, center.lng], zoom);
      }
    });
  }, [centerPin, markers, encodedPolyline, center.lat, center.lng, pickable, zoom]);

  const pinColor = inCoverage ? '#D70F64' : '#DC2626';

  return (
    <div className={`relative bg-surface select-none ${className}`}>
      <div ref={containerRef} className="w-full h-full" />

      {/* Uber / Talabat style Animated Center Pin Overlay */}
      {centerPin && (
        <div className="pointer-events-none absolute inset-0 z-[450] flex items-center justify-center">
          <div className="relative flex flex-col items-center">
            {/* Pin head + stem lifted smoothly when dragging */}
            <div
              className="flex flex-col items-center transition-transform duration-150 ease-out"
              style={{
                transform: isDragging
                  ? 'translateY(-28px) scale(1.06)'
                  : 'translateY(-19px) scale(1)',
              }}
            >
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center shadow-[0_6px_16px_rgba(0,0,0,0.28)] border-[3px] border-white transition-colors duration-150"
                style={{ backgroundColor: pinColor }}
              >
                <div className="w-2.5 h-2.5 rounded-full bg-white" />
              </div>
              <div
                className="w-[3px] h-3.5 -mt-0.5 rounded-b-full transition-colors duration-150"
                style={{ backgroundColor: pinColor }}
              />
            </div>

            {/* Ground target dot + dynamic shadow directly at exact center */}
            <div
              className="w-3 h-1.5 rounded-full bg-black/25 -mt-4 transition-all duration-150"
              style={{
                transform: isDragging ? 'scale(0.65)' : 'scale(1)',
                opacity: isDragging ? 0.25 : 0.45,
              }}
            />
          </div>
        </div>
      )}

      {/* Subtle unobtrusive attribution */}
      <span className="pointer-events-none absolute bottom-1.5 start-2 z-[420] px-1.5 py-0.5 rounded bg-black/45 text-white/90 text-[9px] font-semibold">
        {mapConfig.effective_map_tiles_provider === 'GOOGLE' ? '© Google' : '© OSM · Nawlny'}
      </span>
    </div>
  );
}

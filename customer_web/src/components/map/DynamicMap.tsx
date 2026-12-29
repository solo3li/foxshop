'use client';

import React, { useEffect, useRef } from 'react';
import type LType from 'leaflet';
import polyline from '@mapbox/polyline';
import { getPublicApiBaseUrl } from '@/lib/config';
import { useMapConfigStore } from '@/store/mapConfigStore';
import { useUiStore } from '@/store/uiStore';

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
      // leaflet-maplibre-gl attaches to window.L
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
  className?: string;
}

const MARKER_HTML: Record<string, (color: string, label?: string) => string> = {
  store: (color) =>
    `<div style="width:36px;height:36px;border-radius:12px;background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;color:#fff;font-size:17px;">🏪</div>`,
  customer: (color) =>
    `<div style="width:36px;height:36px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;color:#fff;font-size:17px;">🏠</div>`,
  driver: (color) =>
    `<div style="width:40px;height:40px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 4px 14px rgba(215,15,100,.4);display:flex;align-items:center;justify-content:center;color:#fff;font-size:19px;">🛵</div>`,
  pin: (color) =>
    `<div style="width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;"><div style="width:10px;height:10px;border-radius:50%;background:#fff;"></div></div>`,
};

export function DynamicMap({
  center,
  zoom = 14,
  markers = [],
  encodedPolyline,
  pickable = false,
  onPick,
  className = 'w-full h-[360px] rounded-2xl overflow-hidden',
}: DynamicMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const layerGroupRef = useRef<LType.LayerGroup | null>(null);
  const tileLayerRef = useRef<LType.TileLayer | null>(null);
  const mapConfig = useMapConfigStore((s) => s.config);
  const uiTheme = useUiStore((s) => s.theme);
  const mapTheme: 'light' | 'dark' = uiTheme === 'dark' ? 'dark' : 'light';
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    let active = true;
    import('leaflet').then((mod) => {
      if (!active || !containerRef.current || mapRef.current) return;
      const L = mod.default;
      const map = L.map(containerRef.current, {
        center: [center.lat, center.lng],
        zoom,
        zoomControl: true,
        attributionControl: false,
      });

      const group = L.layerGroup().addTo(map);
      mapRef.current = map;
      layerGroupRef.current = group;

      const provider = mapConfig.effective_map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : 'OSM';
      const version = mapConfig.map_config_version || 1;
      void createWebBaseLayer(L, provider, version, mapTheme).then((baseLayer) => {
        if (!active || !mapRef.current) return;
        tileLayerRef.current = baseLayer.addTo(mapRef.current);
        (tileLayerRef.current as any)?.bringToBack?.();
        setTimeout(() => mapRef.current?.invalidateSize(), 120);
      });

      if (pickable) {
        map.on('click', (e: LType.LeafletMouseEvent) => {
          onPickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
        });
      }
    });

    return () => {
      active = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
        tileLayerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // Update markers & polyline
  useEffect(() => {
    if (!mapRef.current || !layerGroupRef.current) return;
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
  }, [markers, encodedPolyline, center.lat, center.lng, pickable, zoom]);

  return (
    <div className={`relative bg-surface ${className}`}>
      <div ref={containerRef} className="w-full h-full" />
      <span className="pointer-events-none absolute bottom-2 start-2 z-[500] px-2 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-bold">
        {mapConfig.effective_map_tiles_provider === 'GOOGLE' ? '© Google Maps' : '© OSM · Overture (Martin)'}
      </span>
    </div>
  );
}

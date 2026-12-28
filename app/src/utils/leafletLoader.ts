import { useEffect, useState } from 'react';
import { API_BASE_URL } from '../services/api';
import { centrifugo } from '../services/centrifugo';

export interface LiveMapConfig {
  effective_map_tiles_provider: 'OSM' | 'GOOGLE';
  map_tiles_provider: 'OSM' | 'GOOGLE';
  routing_provider: 'OSRM' | 'GOOGLE';
  geocoding_provider: 'NOMINATIM' | 'GOOGLE';
  map_config_version: number;
  customer_show_in_app_map: boolean;
  customer_show_external_google_maps_btn: boolean;
  driver_show_in_app_map: boolean;
  driver_show_external_nav_btn: boolean;
  driver_default_nav_app: 'google' | 'waze' | 'apple';
}

const DEFAULT_MAP_CONFIG: LiveMapConfig = {
  effective_map_tiles_provider: 'OSM',
  map_tiles_provider: 'OSM',
  routing_provider: 'OSRM',
  geocoding_provider: 'NOMINATIM',
  map_config_version: 1,
  customer_show_in_app_map: true,
  customer_show_external_google_maps_btn: true,
  driver_show_in_app_map: true,
  driver_show_external_nav_btn: true,
  driver_default_nav_app: 'google',
};

let cachedMapConfig: LiveMapConfig = DEFAULT_MAP_CONFIG;
let configFetched = false;
let configSubscribed = false;
const configListeners = new Set<(cfg: LiveMapConfig) => void>();

function applyLiveMapConfig(partial: any) {
  if (!partial || typeof partial !== 'object') return;
  const eff =
    partial.effective_map_tiles_provider === 'GOOGLE'
      ? 'GOOGLE'
      : partial.effective_map_tiles_provider === 'OSM'
      ? 'OSM'
      : cachedMapConfig.effective_map_tiles_provider;
  const next: LiveMapConfig = {
    effective_map_tiles_provider: eff,
    map_tiles_provider: partial.map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : partial.map_tiles_provider === 'OSM' ? 'OSM' : cachedMapConfig.map_tiles_provider,
    routing_provider: partial.routing_provider === 'GOOGLE' ? 'GOOGLE' : partial.routing_provider === 'OSRM' ? 'OSRM' : cachedMapConfig.routing_provider,
    geocoding_provider: partial.geocoding_provider === 'GOOGLE' ? 'GOOGLE' : partial.geocoding_provider === 'NOMINATIM' ? 'NOMINATIM' : cachedMapConfig.geocoding_provider,
    map_config_version: Number(partial.map_config_version || cachedMapConfig.map_config_version || 1),
    customer_show_in_app_map: typeof partial.customer_show_in_app_map === 'boolean' ? partial.customer_show_in_app_map : cachedMapConfig.customer_show_in_app_map,
    customer_show_external_google_maps_btn: typeof partial.customer_show_external_google_maps_btn === 'boolean' ? partial.customer_show_external_google_maps_btn : cachedMapConfig.customer_show_external_google_maps_btn,
    driver_show_in_app_map: typeof partial.driver_show_in_app_map === 'boolean' ? partial.driver_show_in_app_map : cachedMapConfig.driver_show_in_app_map,
    driver_show_external_nav_btn: typeof partial.driver_show_external_nav_btn === 'boolean' ? partial.driver_show_external_nav_btn : cachedMapConfig.driver_show_external_nav_btn,
    driver_default_nav_app:
      partial.driver_default_nav_app === 'waze' || partial.driver_default_nav_app === 'apple' || partial.driver_default_nav_app === 'google'
        ? partial.driver_default_nav_app
        : cachedMapConfig.driver_default_nav_app,
  };
  cachedMapConfig = next;
  configListeners.forEach((fn) => fn(next));
}

function ensureMapConfigSync() {
  if (!configFetched) {
    configFetched = true;
    const base = API_BASE_URL.replace(/\/$/, '');
    fetch(`${base}/api/v1/auth/config/`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) applyLiveMapConfig(data);
      })
      .catch(() => {
        configFetched = false;
      });
  }
  if (!configSubscribed) {
    configSubscribed = true;
    try {
      centrifugo.subscribe('platform:config', (data) => {
        if (data && (data.event === 'map_config_updated' || data.effective_map_tiles_provider)) {
          applyLiveMapConfig(data);
        }
      });
    } catch {
      configSubscribed = false;
    }
  }
}

export function useLiveMapConfig(): LiveMapConfig {
  const [cfg, setCfg] = useState<LiveMapConfig>(cachedMapConfig);
  useEffect(() => {
    configListeners.add(setCfg);
    ensureMapConfigSync();
    return () => {
      configListeners.delete(setCfg);
    };
  }, []);
  return cfg;
}

// Singleton loader for local pinned Leaflet + dynamic OSM / Google raster tile proxy
let leafletPromise: Promise<any> | null = null;

function ensureCss(href: string, id: string) {
  if (document.getElementById(id) || document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

function loadScriptOnce(src: string, checkGlobal?: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    if (checkGlobal && checkGlobal()) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (checkGlobal && checkGlobal()) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error(`Failed loading ${src}`)));
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed loading ${src}`));
    document.head.appendChild(script);
  });
}

export function getOsmTileUrl(cfg?: LiveMapConfig): string {
  const active = cfg || cachedMapConfig;
  const base = API_BASE_URL.replace(/\/$/, '');
  return `${base}/api/v1/auth/tiles/{z}/{x}/{y}.png?provider=${active.effective_map_tiles_provider}&v=${active.map_config_version}`;
}

export function getMapVendorBaseUrl(): string {
  return `${API_BASE_URL.replace(/\/$/, '')}/api/v1/auth/map-vendor`;
}

export function getMartinStyleUrl(theme: 'light' | 'dark' = 'light', cfg?: LiveMapConfig): string {
  const active = cfg || cachedMapConfig;
  const base = API_BASE_URL.replace(/\/$/, '');
  return `${base}/api/v1/auth/map-style/${theme}.json?v=${active.map_config_version}`;
}

let mapLibrePluginsPromise: Promise<boolean> | null = null;

function ensureRtlPlugin(win: any, vendorBase: string) {
  try {
    const ml = win.maplibregl;
    if (ml && typeof ml.setRTLTextPlugin === 'function' && !win.__nawlnyRtlLoaded) {
      win.__nawlnyRtlLoaded = true;
      ml.setRTLTextPlugin(`${vendorBase}/mapbox-gl-rtl-text.js`, true);
    }
  } catch {
    // Ignore if already registered
  }
}

export function loadMapLibrePlugins(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  const win = window as any;
  if (typeof win.L?.maplibreGL === 'function' && win.maplibregl) {
    ensureRtlPlugin(win, getMapVendorBaseUrl());
    return Promise.resolve(true);
  }
  if (mapLibrePluginsPromise) return mapLibrePluginsPromise;

  const vendorBase = getMapVendorBaseUrl();
  mapLibrePluginsPromise = (async () => {
    ensureCss(`${vendorBase}/maplibre-gl.css`, 'nawlny-maplibre-css');
    await loadScriptOnce(`${vendorBase}/maplibre-gl.js`, () => Boolean(win.maplibregl));
    await loadScriptOnce(`${vendorBase}/leaflet-maplibre-gl.js`, () => typeof win.L?.maplibreGL === 'function');
    ensureRtlPlugin(win, vendorBase);
    return typeof win.L?.maplibreGL === 'function';
  })().catch(() => {
    mapLibrePluginsPromise = null;
    return false;
  });
  return mapLibrePluginsPromise;
}

function createRasterFallbackLayer(L: any, cfg: LiveMapConfig) {
  return L.tileLayer(getOsmTileUrl(cfg), {
    maxZoom: 19,
    crossOrigin: 'anonymous',
    updateWhenIdle: true,
    updateWhenZooming: false,
    keepBuffer: 2,
    attribution: cfg.effective_map_tiles_provider === 'GOOGLE' ? '© Google' : '© OpenStreetMap',
  });
}

function createDualModeBaseLayer(L: any, cfg: LiveMapConfig, theme: 'light' | 'dark') {
  const win = typeof window !== 'undefined' ? (window as any) : null;
  if (cfg.effective_map_tiles_provider !== 'GOOGLE' && win && typeof L?.maplibreGL === 'function') {
    try {
      ensureRtlPlugin(win, getMapVendorBaseUrl());
      return L.maplibreGL({
        style: getMartinStyleUrl(theme, cfg),
        interactive: false,
        attribution: '© OpenStreetMap contributors · Overture Maps',
      });
    } catch {
      // Graceful fallback to raster proxy if WebGL context fails
    }
  }
  return createRasterFallbackLayer(L, cfg);
}

export function attachOsmTileLayer(L: any, map: any, theme: 'light' | 'dark' = 'light'): any {
  ensureMapConfigSync();
  let layer: any = createDualModeBaseLayer(L, cachedMapConfig, theme).addTo(map);
  if (layer?.bringToBack) layer.bringToBack();

  // Upgrade initial raster layer to Martin vector tiles once MapLibre plugins finish loading
  if (cachedMapConfig.effective_map_tiles_provider !== 'GOOGLE' && typeof L?.maplibreGL !== 'function') {
    void loadMapLibrePlugins().then((ready) => {
      if (!ready || cachedMapConfig.effective_map_tiles_provider === 'GOOGLE') return;
      try {
        if (!map || !map.hasLayer) return;
        const vecLayer = createDualModeBaseLayer(L, cachedMapConfig, theme);
        if (vecLayer && layer && map.hasLayer(layer)) {
          map.removeLayer(layer);
        }
        layer = vecLayer.addTo(map);
        if (layer?.bringToBack) layer.bringToBack();
      } catch {
        // Keep raster layer if upgrade fails
      }
    });
  }

  const onUpdate = (nextCfg: LiveMapConfig) => {
    try {
      if (!map || !map.hasLayer) return;
      if (layer && map.hasLayer(layer)) {
        map.removeLayer(layer);
      }
      layer = createDualModeBaseLayer(L, nextCfg, theme).addTo(map);
      if (layer?.bringToBack) layer.bringToBack();
    } catch {
      // Map likely unmounted
      configListeners.delete(onUpdate);
    }
  };
  configListeners.add(onUpdate);
  if (typeof map?.on === 'function') {
    map.on('unload', () => configListeners.delete(onUpdate));
  }
  return layer;
}

export function loadLeaflet(): Promise<any> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Leaflet requires browser DOM'));
  }
  const win = window as any;
  if (win.L && typeof win.L.map === 'function') {
    void loadMapLibrePlugins();
    return Promise.resolve(win.L);
  }
  if (leafletPromise) return leafletPromise;

  const vendorBase = getMapVendorBaseUrl();

  leafletPromise = (async () => {
    ensureCss(`${vendorBase}/leaflet.css`, 'nawlny-leaflet-css');
    await loadScriptOnce(`${vendorBase}/leaflet.js`, () => Boolean(win.L?.map));

    if (!win.L) throw new Error('Leaflet loaded but window.L missing');
    // Load MapLibre vector plugins in parallel so Martin z0-z16 + Overture renders cleanly
    await loadMapLibrePlugins().catch(() => false);
    return win.L;
  })().catch((err) => {
    leafletPromise = null;
    throw err;
  });

  return leafletPromise;
}

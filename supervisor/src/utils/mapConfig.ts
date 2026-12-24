import { useEffect, useState } from 'react';
import { API_BASE_URL } from '../api/client';
import { centrifugo } from '../api/centrifugo';

export interface LiveMapConfig {
  map_tiles_provider: 'OSM' | 'GOOGLE';
  effective_map_tiles_provider: 'OSM' | 'GOOGLE';
  routing_provider: 'OSRM' | 'GOOGLE';
  geocoding_provider: 'NOMINATIM' | 'GOOGLE';
  map_auto_fallback_to_osm: boolean;
  map_config_version: number;
  customer_show_in_app_map: boolean;
  customer_show_external_google_maps_btn: boolean;
  driver_show_in_app_map: boolean;
  driver_show_external_nav_btn: boolean;
  driver_default_nav_app: 'google' | 'waze' | 'apple';
  has_google_server_key: boolean;
  google_maps_client_key: string;
}

const DEFAULT_CONFIG: LiveMapConfig = {
  map_tiles_provider: 'OSM',
  effective_map_tiles_provider: 'OSM',
  routing_provider: 'OSRM',
  geocoding_provider: 'NOMINATIM',
  map_auto_fallback_to_osm: true,
  map_config_version: 1,
  customer_show_in_app_map: true,
  customer_show_external_google_maps_btn: true,
  driver_show_in_app_map: true,
  driver_show_external_nav_btn: true,
  driver_default_nav_app: 'google',
  has_google_server_key: false,
  google_maps_client_key: '',
};

let currentConfig: LiveMapConfig = DEFAULT_CONFIG;
let hasFetchedOnce = false;
let subscribed = false;
const listeners = new Set<(cfg: LiveMapConfig) => void>();

function applyConfig(partial: Partial<LiveMapConfig>) {
  const next: LiveMapConfig = {
    ...currentConfig,
    ...partial,
    map_tiles_provider: partial.map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : partial.map_tiles_provider === 'OSM' ? 'OSM' : currentConfig.map_tiles_provider,
    effective_map_tiles_provider:
      partial.effective_map_tiles_provider === 'GOOGLE'
        ? 'GOOGLE'
        : partial.effective_map_tiles_provider === 'OSM'
        ? 'OSM'
        : currentConfig.effective_map_tiles_provider,
    routing_provider: partial.routing_provider === 'GOOGLE' ? 'GOOGLE' : partial.routing_provider === 'OSRM' ? 'OSRM' : currentConfig.routing_provider,
    geocoding_provider: partial.geocoding_provider === 'GOOGLE' ? 'GOOGLE' : partial.geocoding_provider === 'NOMINATIM' ? 'NOMINATIM' : currentConfig.geocoding_provider,
  };
  currentConfig = next;
  listeners.forEach((fn) => fn(next));
}

export async function refreshLiveMapConfig() {
  try {
    const apiBase = API_BASE_URL.replace(/\/$/, '');
    const resp = await fetch(`${apiBase}/api/v1/auth/config/`);
    if (resp.ok) {
      const data = await resp.json();
      hasFetchedOnce = true;
      applyConfig(data);
    }
  } catch {
    // Keep existing config
  }
}

export function buildTileUrl(cfg: LiveMapConfig): string {
  const apiBase = API_BASE_URL.replace(/\/$/, '');
  const provider = cfg.effective_map_tiles_provider || 'OSM';
  const v = cfg.map_config_version || 1;
  return `${apiBase}/api/v1/auth/tiles/{z}/{x}/{y}.png?provider=${provider}&v=${v}`;
}

export function buildTileAttribution(cfg: LiveMapConfig): string {
  return cfg.effective_map_tiles_provider === 'GOOGLE'
    ? '&copy; Google'
    : '&copy; OpenStreetMap contributors';
}

export function useLiveMapConfig(): LiveMapConfig {
  const [cfg, setCfg] = useState<LiveMapConfig>(currentConfig);

  useEffect(() => {
    listeners.add(setCfg);
    if (!hasFetchedOnce) {
      void refreshLiveMapConfig();
    }
    if (!subscribed) {
      subscribed = true;
      centrifugo.subscribe('platform:config', (data) => {
        if (data && (data.event === 'map_config_updated' || data.map_tiles_provider)) {
          applyConfig(data);
        }
      });
    }
    return () => {
      listeners.delete(setCfg);
    };
  }, []);

  return cfg;
}

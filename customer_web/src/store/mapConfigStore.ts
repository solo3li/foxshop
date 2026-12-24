'use client';

import { create } from 'zustand';
import { getPublicApiBaseUrl } from '@/lib/config';
import { centrifugo } from '@/services/centrifugo';
import type { LiveMapConfig } from '@/types/models';

const DEFAULT_CONFIG: LiveMapConfig = {
  effective_map_tiles_provider: 'OSM',
  map_tiles_provider: 'OSM',
  routing_provider: 'OSRM',
  geocoding_provider: 'NOMINATIM',
  map_config_version: 1,
  customer_show_in_app_map: true,
  customer_show_external_google_maps_btn: true,
  google_maps_client_key: null,
};

interface MapConfigState {
  config: LiveMapConfig;
  synced: boolean;
  init: () => void;
}

let unsubbed = false;

export const useMapConfigStore = create<MapConfigState>((set, get) => ({
  config: DEFAULT_CONFIG,
  synced: false,
  init: () => {
    if (typeof window === 'undefined') return;
    if (!get().synced) {
      fetch(`${getPublicApiBaseUrl()}/api/v1/auth/config/`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          set((s) => ({
            synced: true,
            config: {
              effective_map_tiles_provider:
                data.effective_map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : 'OSM',
              map_tiles_provider:
                data.map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : 'OSM',
              routing_provider: data.routing_provider === 'GOOGLE' ? 'GOOGLE' : 'OSRM',
              geocoding_provider:
                data.geocoding_provider === 'GOOGLE' ? 'GOOGLE' : 'NOMINATIM',
              map_config_version: Number(data.map_config_version || s.config.map_config_version),
              customer_show_in_app_map:
                typeof data.customer_show_in_app_map === 'boolean'
                  ? data.customer_show_in_app_map
                  : s.config.customer_show_in_app_map,
              customer_show_external_google_maps_btn:
                typeof data.customer_show_external_google_maps_btn === 'boolean'
                  ? data.customer_show_external_google_maps_btn
                  : s.config.customer_show_external_google_maps_btn,
              google_maps_client_key:
                data.google_maps_client_key || s.config.google_maps_client_key,
            },
          }));
        })
        .catch(() => {});
    }
    if (!unsubbed) {
      unsubbed = true;
      centrifugo.subscribe('platform:config', (data) => {
        if (!data) return;
        if (data.event === 'map_config_updated' || data.effective_map_tiles_provider) {
          set((s) => ({
            config: {
              ...s.config,
              effective_map_tiles_provider:
                data.effective_map_tiles_provider === 'GOOGLE'
                  ? 'GOOGLE'
                  : data.effective_map_tiles_provider === 'OSM'
                  ? 'OSM'
                  : s.config.effective_map_tiles_provider,
              map_tiles_provider:
                data.map_tiles_provider === 'GOOGLE'
                  ? 'GOOGLE'
                  : data.map_tiles_provider === 'OSM'
                  ? 'OSM'
                  : s.config.map_tiles_provider,
              routing_provider:
                data.routing_provider === 'GOOGLE'
                  ? 'GOOGLE'
                  : data.routing_provider === 'OSRM'
                  ? 'OSRM'
                  : s.config.routing_provider,
              geocoding_provider:
                data.geocoding_provider === 'GOOGLE'
                  ? 'GOOGLE'
                  : data.geocoding_provider === 'NOMINATIM'
                  ? 'NOMINATIM'
                  : s.config.geocoding_provider,
              map_config_version: Number(data.map_config_version || s.config.map_config_version),
              customer_show_in_app_map:
                typeof data.customer_show_in_app_map === 'boolean'
                  ? data.customer_show_in_app_map
                  : s.config.customer_show_in_app_map,
              customer_show_external_google_maps_btn:
                typeof data.customer_show_external_google_maps_btn === 'boolean'
                  ? data.customer_show_external_google_maps_btn
                  : s.config.customer_show_external_google_maps_btn,
            },
          }));
        }
      });
    }
  },
}));

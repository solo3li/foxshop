import { create } from 'zustand';
import { storage } from '../services/storage';
import { Colors, ThemeMode, ColorPalette } from '../constants/theme';

export type MapEngine = 'leaflet' | 'maplibre';
export type PreferredNavApp = 'default' | 'google' | 'waze' | 'apple';

interface ThemeState {
  mode: ThemeMode;
  colors: ColorPalette;
  mapEngine: MapEngine;
  preferredNavApp: PreferredNavApp;
  autoOpenExternalNavOnAccept: boolean;
  toggleTheme: () => Promise<void>;
  setTheme: (mode: ThemeMode) => Promise<void>;
  setMapEngine: (engine: MapEngine) => Promise<void>;
  setPreferredNavApp: (app: PreferredNavApp) => Promise<void>;
  setAutoOpenExternalNavOnAccept: (enabled: boolean) => Promise<void>;
  loadTheme: () => Promise<void>;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'light',
  colors: Colors.light,
  mapEngine: 'leaflet',
  preferredNavApp: 'default',
  autoOpenExternalNavOnAccept: false,

  toggleTheme: async () => {
    const nextMode = get().mode === 'light' ? 'dark' : 'light';
    await get().setTheme(nextMode);
  },

  setTheme: async (mode: ThemeMode) => {
    set({
      mode,
      colors: Colors[mode],
    });
    await storage.setItem('foxshop_driver_theme', mode);
  },

  setMapEngine: async (mapEngine: MapEngine) => {
    set({ mapEngine });
    await storage.setItem('foxshop_driver_map_engine', mapEngine);
  },

  setPreferredNavApp: async (preferredNavApp: PreferredNavApp) => {
    set({ preferredNavApp });
    await storage.setItem('foxshop_driver_nav_app', preferredNavApp);
  },

  setAutoOpenExternalNavOnAccept: async (autoOpenExternalNavOnAccept: boolean) => {
    set({ autoOpenExternalNavOnAccept });
    await storage.setItem('foxshop_driver_auto_open_nav', autoOpenExternalNavOnAccept ? '1' : '0');
  },

  loadTheme: async () => {
    try {
      const [savedMode, savedMapEngine, savedNavApp, savedAutoOpen] = await Promise.all([
        storage.getItem('foxshop_driver_theme'),
        storage.getItem('foxshop_driver_map_engine'),
        storage.getItem('foxshop_driver_nav_app'),
        storage.getItem('foxshop_driver_auto_open_nav'),
      ]);
      const updates: Partial<ThemeState> = {};
      if (savedMode === 'light' || savedMode === 'dark') {
        updates.mode = savedMode;
        updates.colors = Colors[savedMode];
      }
      if (savedMapEngine === 'leaflet' || savedMapEngine === 'maplibre') {
        updates.mapEngine = savedMapEngine;
      }
      if (
        savedNavApp === 'default' ||
        savedNavApp === 'google' ||
        savedNavApp === 'waze' ||
        savedNavApp === 'apple'
      ) {
        updates.preferredNavApp = savedNavApp;
      }
      if (savedAutoOpen === '1' || savedAutoOpen === '0') {
        updates.autoOpenExternalNavOnAccept = savedAutoOpen === '1';
      }
      if (Object.keys(updates).length > 0) {
        set(updates);
      }
    } catch {
      // keep defaults
    }
  },
}));

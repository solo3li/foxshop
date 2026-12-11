import { create } from 'zustand';
import { storage } from '../services/storage';
import { Colors, ThemeMode, ColorPalette } from '../constants/theme';

export type MapEngine = 'leaflet' | 'maplibre';

interface ThemeState {
  mode: ThemeMode;
  colors: ColorPalette;
  mapEngine: MapEngine;
  toggleTheme: () => Promise<void>;
  setTheme: (mode: ThemeMode) => Promise<void>;
  setMapEngine: (engine: MapEngine) => Promise<void>;
  loadTheme: () => Promise<void>;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'light',
  colors: Colors.light,
  mapEngine: 'leaflet',

  toggleTheme: async () => {
    const nextMode = get().mode === 'light' ? 'dark' : 'light';
    await get().setTheme(nextMode);
  },

  setTheme: async (mode: ThemeMode) => {
    await storage.setItem('foxshop_driver_theme', mode);
    set({
      mode,
      colors: Colors[mode],
    });
  },

  setMapEngine: async (mapEngine: MapEngine) => {
    await storage.setItem('foxshop_driver_map_engine', mapEngine);
    set({ mapEngine });
  },

  loadTheme: async () => {
    try {
      const [savedMode, savedMapEngine] = await Promise.all([
        storage.getItem('foxshop_driver_theme'),
        storage.getItem('foxshop_driver_map_engine'),
      ]);
      const updates: Partial<ThemeState> = {};
      if (savedMode === 'light' || savedMode === 'dark') {
        updates.mode = savedMode;
        updates.colors = Colors[savedMode];
      }
      if (savedMapEngine === 'leaflet' || savedMapEngine === 'maplibre') {
        updates.mapEngine = savedMapEngine;
      }
      if (Object.keys(updates).length > 0) {
        set(updates);
      }
    } catch {
      // keep defaults
    }
  },
}));

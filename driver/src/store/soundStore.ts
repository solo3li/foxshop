import { create } from 'zustand';
import { Platform } from 'react-native';
import { storage } from '../services/storage';

const RADAR_SOUND_KEY = 'foxshop_driver_radar_sound';
const ORDER_SOUND_KEY = 'foxshop_driver_order_sound';

function readInitialBool(key: string, fallback: boolean): boolean {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      const val = window.localStorage.getItem(key);
      if (val === 'false') return false;
      if (val === 'true') return true;
    } catch {}
  }
  return fallback;
}

interface SoundState {
  radarSoundEnabled: boolean;
  orderSoundEnabled: boolean;
  isLoaded: boolean;
  setRadarSoundEnabled: (enabled: boolean) => Promise<void>;
  setOrderSoundEnabled: (enabled: boolean) => Promise<void>;
  loadSoundSettings: () => Promise<void>;
}

export const useSoundStore = create<SoundState>((set) => ({
  radarSoundEnabled: readInitialBool(RADAR_SOUND_KEY, true),
  orderSoundEnabled: readInitialBool(ORDER_SOUND_KEY, true),
  isLoaded: Platform.OS === 'web',

  setRadarSoundEnabled: async (enabled: boolean) => {
    set({ radarSoundEnabled: enabled });
    await storage.setItem(RADAR_SOUND_KEY, String(enabled));
  },

  setOrderSoundEnabled: async (enabled: boolean) => {
    set({ orderSoundEnabled: enabled });
    await storage.setItem(ORDER_SOUND_KEY, String(enabled));
  },

  loadSoundSettings: async () => {
    try {
      const [radarVal, orderVal] = await Promise.all([
        storage.getItem(RADAR_SOUND_KEY),
        storage.getItem(ORDER_SOUND_KEY),
      ]);
      set({
        radarSoundEnabled: radarVal === null ? true : radarVal !== 'false',
        orderSoundEnabled: orderVal === null ? true : orderVal !== 'false',
        isLoaded: true,
      });
    } catch {
      set({ isLoaded: true });
    }
  },
}));

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }

  if (!unlockBound && typeof document !== 'undefined') {
    unlockBound = true;
    const unlock = () => {
      if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }
    };
    document.addEventListener('pointerdown', unlock, { passive: true });
    document.addEventListener('keydown', unlock, { passive: true });
  }

  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }

  return sharedAudioCtx;
}

/** Soft, low-volume sonar ping synchronized with the radar search pulse */
export function playRadarSonarPing() {
  try {
    const ctx = getAudioContext();
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(740, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.34);
  } catch {
    // ignore audio errors
  }
}

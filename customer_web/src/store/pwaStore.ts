'use client';

import { create } from 'zustand';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

const DISMISS_KEY = 'nawlny_pwa_banner_dismiss_until';
const DISMISS_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export type IosBrowserKind = 'none' | 'safari' | 'chrome' | 'edge' | 'firefox' | 'in-app';

interface PwaState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIos: boolean;
  iosBrowser: IosBrowserKind;
  bannerDismissed: boolean;
  guideOpen: boolean;
  initialized: boolean;
  init: () => () => void;
  dismissBanner: () => void;
  setGuideOpen: (open: boolean) => void;
  triggerInstall: () => Promise<'accepted' | 'dismissed' | 'guide'>;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (window.navigator as any)?.standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

function detectIos(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isClassicIos = /iPad|iPhone|iPod/i.test(ua);
  const isIpadOs =
    window.navigator.platform === 'MacIntel' && (window.navigator.maxTouchPoints || 0) > 1;
  return isClassicIos || isIpadOs;
}

function detectIosBrowser(isIos: boolean): IosBrowserKind {
  if (!isIos || typeof window === 'undefined') return 'none';
  const ua = window.navigator.userAgent || '';
  if (/FBAN|FBAV|Instagram|WhatsApp|Snapchat|Line|Twitter|TikTok|BytedanceWebview/i.test(ua)) {
    return 'in-app';
  }
  if (/CriOS/i.test(ua)) return 'chrome';
  if (/EdgiOS/i.test(ua)) return 'edge';
  if (/FxiOS/i.test(ua)) return 'firefox';
  return 'safari';
}

function readDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

export const usePwaStore = create<PwaState>((set, get) => ({
  deferredPrompt: null,
  isInstalled: false,
  isIos: false,
  iosBrowser: 'none',
  bannerDismissed: false,
  guideOpen: false,
  initialized: false,

  init: () => {
    if (typeof window === 'undefined') return () => {};
    if (get().initialized) return () => {};

    const isInstalled = detectStandalone();
    const isIos = detectIos();
    const iosBrowser = detectIosBrowser(isIos);
    const bannerDismissed = readDismissed();
    const earlyPrompt = (window as any).__nawlnyDeferredPrompt as BeforeInstallPromptEvent | undefined;

    set({
      initialized: true,
      isInstalled,
      isIos,
      iosBrowser,
      bannerDismissed,
      deferredPrompt: earlyPrompt || null,
    });

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      const evt = e as BeforeInstallPromptEvent;
      (window as any).__nawlnyDeferredPrompt = evt;
      set({ deferredPrompt: evt, isInstalled: false });
    };

    const onAppInstalled = () => {
      (window as any).__nawlnyDeferredPrompt = undefined;
      set({ deferredPrompt: null, isInstalled: true, guideOpen: false });
    };

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        set({ isInstalled: true, deferredPrompt: null, guideOpen: false });
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    mq?.addEventListener?.('change', onDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      mq?.removeEventListener?.('change', onDisplayModeChange);
    };
  },

  dismissBanner: () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_DAYS_MS));
      } catch {}
    }
    set({ bannerDismissed: true });
  },

  setGuideOpen: (open) => set({ guideOpen: open }),

  triggerInstall: async () => {
    const promptEvt = get().deferredPrompt;
    if (promptEvt) {
      try {
        await promptEvt.prompt();
        const choice = await promptEvt.userChoice;
        if (choice.outcome === 'accepted') {
          (window as any).__nawlnyDeferredPrompt = undefined;
          set({ deferredPrompt: null, isInstalled: true });
          return 'accepted';
        }
        return 'dismissed';
      } catch {
        set({ guideOpen: true });
        return 'guide';
      }
    }
    set({ guideOpen: true });
    return 'guide';
  },
}));

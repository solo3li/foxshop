import { API_BASE_URL } from './api';

const FIREBASE_APP_SCRIPT = 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app-compat.js';
const FIREBASE_MSG_SCRIPT = 'https://www.gstatic.com/firebasejs/11.6.1/firebase-messaging-compat.js';
const STORAGE_KEY = 'nawlny_customer_fcm_web_token';

interface WebPushConfigResponse {
  enabled: boolean;
  vapid_key: string;
  config: Record<string, string>;
}

let sdkLoadPromise: Promise<any> | null = null;
let foregroundAttached = false;
let gestureListenerAttached = false;

function loadExternalScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if ((existing as any).dataset.loaded === '1') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

async function ensureFirebaseMessagingSdk(): Promise<any> {
  const win = window as any;
  if (win.firebase?.messaging) return win.firebase;
  if (!sdkLoadPromise) {
    sdkLoadPromise = loadExternalScript(FIREBASE_APP_SCRIPT)
      .then(() => loadExternalScript(FIREBASE_MSG_SCRIPT))
      .then(() => (window as any).firebase)
      .catch((err) => {
        sdkLoadPromise = null;
        throw err;
      });
  }
  return sdkLoadPromise;
}

export function getStoredWebPushToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearStoredWebPushToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function registerCustomerWebPush(options?: {
  onForeground?: (payload: any) => void;
  onToken?: (token: string) => Promise<void> | void;
}): Promise<string | null> {
  if (
    typeof window === 'undefined' ||
    !window.isSecureContext ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator)
  ) {
    return null;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/notifications/web-config/`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const cfg: WebPushConfigResponse = await res.json();
    if (!cfg?.enabled || !cfg.vapid_key || !cfg.config?.apiKey || !cfg.config?.appId) {
      return null;
    }

    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission().catch(() => 'default' as NotificationPermission);
    }
    if (permission === 'default' && !gestureListenerAttached) {
      gestureListenerAttached = true;
      window.addEventListener(
        'pointerdown',
        () => {
          gestureListenerAttached = false;
          void registerCustomerWebPush(options);
        },
        { once: true }
      );
      return null;
    }
    if (permission !== 'granted') {
      return null;
    }

    const firebase = await ensureFirebaseMessagingSdk();
    if (!firebase?.messaging) return null;

    if (!firebase.apps?.length) {
      firebase.initializeApp(cfg.config);
    }

    const swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;

    const messaging = firebase.messaging();
    const token: string = await messaging.getToken({
      vapidKey: cfg.vapid_key,
      serviceWorkerRegistration: swReg,
    });

    if (!foregroundAttached) {
      foregroundAttached = true;
      messaging.onMessage((payload: any) => {
        if (options?.onForeground) {
          options.onForeground(payload);
        } else {
          const notif = payload?.notification || payload?.data || {};
          const title = notif.title || 'ناولني';
          const body = notif.body || '';
          navigator.serviceWorker
            .getRegistration('/')
            .then((reg) =>
              reg?.showNotification(title, {
                body,
                icon: payload?.data?.image_url || notif.image || notif.icon || '/nawlny-logo.png',
                badge: '/notification-badge.png',
                dir: 'rtl',
                lang: 'ar',
                data: payload?.data || {},
              })
            )
            .catch(() => {});
        }
      });
    }

    if (token) {
      try {
        window.localStorage.setItem(STORAGE_KEY, token);
      } catch {
        // ignore storage errors
      }
      if (options?.onToken) {
        await options.onToken(token);
      }
    }
    return token || null;
  } catch (err) {
    console.warn('[webPush] Customer web push setup skipped:', err);
    return null;
  }
}

export async function deleteBrowserWebPushSubscription(): Promise<void> {
  clearStoredWebPushToken();
  if (typeof window === 'undefined') return;
  try {
    const firebase = (window as any).firebase;
    if (firebase?.apps?.length && firebase?.messaging) {
      await firebase.messaging().deleteToken();
    }
  } catch {
    // ignore cleanup errors
  }
}

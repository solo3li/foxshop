import { getPublicApiBaseUrl } from '@/lib/config';
import { notificationService } from './notificationService';

const STORAGE_KEY = 'nawlny_customer_web_fcm_token';
const FIREBASE_APP_SCRIPT = 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app-compat.js';
const FIREBASE_MSG_SCRIPT = 'https://www.gstatic.com/firebasejs/11.6.1/firebase-messaging-compat.js';

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(src)), { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => {
      s.dataset.loaded = '1';
      resolve();
    };
    s.onerror = () => reject(new Error(src));
    document.head.appendChild(s);
  });
}

export function getStoredWebPushToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function enableCustomerWebPush(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !window.isSecureContext ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator)
  ) {
    return false;
  }
  try {
    const res = await fetch(`${getPublicApiBaseUrl()}/api/v1/notifications/web-config/`);
    if (!res.ok) return false;
    const cfg = await res.json();
    if (!cfg?.enabled || !cfg.vapid_key || !cfg.config?.apiKey) return false;

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return false;

    await loadScript(FIREBASE_APP_SCRIPT);
    await loadScript(FIREBASE_MSG_SCRIPT);
    const firebase = (window as any).firebase;
    if (!firebase?.messaging) return false;
    if (!firebase.apps?.length) firebase.initializeApp(cfg.config);

    const swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    const token: string = await firebase.messaging().getToken({
      vapidKey: cfg.vapid_key,
      serviceWorkerRegistration: swReg,
    });
    if (!token) return false;
    localStorage.setItem(STORAGE_KEY, token);
    await notificationService.registerDevice(token);
    return true;
  } catch {
    return false;
  }
}

export async function disableCustomerWebPush(): Promise<void> {
  const token = getStoredWebPushToken();
  try {
    if (token) {
      await notificationService.unregisterDevice(token);
      localStorage.removeItem(STORAGE_KEY);
    }
    const firebase = (window as any).firebase;
    if (firebase?.apps?.length && firebase?.messaging) {
      await firebase.messaging().deleteToken();
    }
  } catch {}
}

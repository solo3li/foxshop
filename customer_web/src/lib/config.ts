export const APP_CONFIG = {
  appName: 'Nawlny',
  appNameAr: 'ناولني',
  currency: 'ج.م',
  currencyEn: 'EGP',
  currencyCode: 'EGP',
  primaryColor: '#D70F64',
  defaultCoordinates: {
    latitude: 30.1496,
    longitude: 31.6305,
  },
} as const;

export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') || 'http://169.58.32.179:3000';

export function getPublicApiBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.hostname) {
    const { protocol, hostname } = window.location;
    if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
      const apiHost = hostname
        .replace(/^(customer-nawlny|app-nawlny|web-nawlny|nawlny)\./, 'api-nawlny.')
        .replace(/^(web-foxshop|hatly-foxshop|app-foxshop|customer-foxshop|foxshop)\./, 'api-foxshop.');
      return `https://${apiHost}`;
    }
    if (process.env.NEXT_PUBLIC_API_URL) {
      const envUrl = process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, '');
      if (envUrl.includes(hostname) || envUrl.startsWith('https://')) {
        return envUrl;
      }
    }
    return `${protocol}//${hostname}:8180`;
  }
  return (
    process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ||
    'https://api-nawlny.169.58.32.179.nip.io'
  );
}

export function getCentrifugoWsUrl(): string {
  if (typeof window !== 'undefined' && window.location?.hostname) {
    const { protocol, hostname } = window.location;
    if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
      const apiHost = hostname
        .replace(/^(customer-nawlny|app-nawlny|web-nawlny|nawlny)\./, 'api-nawlny.')
        .replace(/^(web-foxshop|hatly-foxshop|app-foxshop|customer-foxshop|foxshop)\./, 'api-foxshop.');
      return `wss://${apiHost}/connection/websocket`;
    }
  }
  if (process.env.NEXT_PUBLIC_CENTRIFUGO_URL) {
    return process.env.NEXT_PUBLIC_CENTRIFUGO_URL;
  }
  if (typeof window !== 'undefined' && window.location?.hostname) {
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${window.location.hostname}:8180/connection/websocket`;
  }
  return 'ws://169.58.32.179:8180/connection/websocket';
}

export function roundDeliveryFee(fee: number | string | undefined | null): number {
  if (fee === undefined || fee === null || fee === '') return 0;
  const numeric = typeof fee === 'number' ? fee : parseFloat(String(fee));
  if (isNaN(numeric) || numeric <= 0) return 0;
  return Math.round(numeric);
}

export function formatCurrency(
  amount: number | string | undefined | null,
  locale: 'ar' | 'en' = 'ar'
): string {
  const unit = locale === 'en' ? APP_CONFIG.currencyEn : APP_CONFIG.currency;
  if (amount === undefined || amount === null || amount === '') {
    return `0 ${unit}`;
  }
  const numeric = typeof amount === 'number' ? amount : parseFloat(String(amount));
  if (isNaN(numeric)) return `0 ${unit}`;
  const formatted = numeric.toFixed(2).replace(/\.00$/, '');
  return `${formatted} ${unit}`;
}

export function normalizeArabic(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

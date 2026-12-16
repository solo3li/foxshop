import { API_BASE_URL } from '../services/api';

// Singleton loader for local pinned Leaflet + MinIO-cached OSM PNG raster tiles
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

export function getOsmTileUrl(): string {
  const base = API_BASE_URL.replace(/\/$/, '');
  return `${base}/api/v1/auth/tiles/{z}/{x}/{y}.png`;
}

export function getMapVendorBaseUrl(): string {
  return `${API_BASE_URL.replace(/\/$/, '')}/api/v1/auth/map-vendor`;
}

export function attachOsmTileLayer(L: any, map: any): any {
  return L.tileLayer(getOsmTileUrl(), {
    maxZoom: 19,
    crossOrigin: 'anonymous',
  }).addTo(map);
}

export function loadLeaflet(): Promise<any> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Leaflet requires browser DOM'));
  }
  const win = window as any;
  if (win.L && typeof win.L.map === 'function') {
    return Promise.resolve(win.L);
  }
  if (leafletPromise) return leafletPromise;

  const vendorBase = getMapVendorBaseUrl();

  leafletPromise = (async () => {
    ensureCss(`${vendorBase}/leaflet.css`, 'hatly-leaflet-css');
    await loadScriptOnce(`${vendorBase}/leaflet.js`, () => Boolean(win.L?.map));

    if (!win.L) throw new Error('Leaflet loaded but window.L missing');
    return win.L;
  })().catch((err) => {
    leafletPromise = null;
    throw err;
  });

  return leafletPromise;
}

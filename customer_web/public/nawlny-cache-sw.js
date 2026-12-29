/* Nawlny Customer Web PWA & Static Asset Service Worker (separate from firebase-messaging-sw.js) */
const CACHE_NAME = 'nawlny-web-static-v2';
const PRECACHE_URLS = [
  '/nawlny-logo.png',
  '/favicon.png',
  '/notification-badge.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/firebase-messaging-sw.js') return;

  // Network-first for HTML navigations so pages stay fresh while meeting full PWA install criteria
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(
            '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>ناولني — غير متصل</title><style>body{font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#fff;color:#18181b;text-align:center;padding:24px}main{max-width:340px}h1{font-size:20px;margin:0 0 8px}p{font-size:14px;color:#52525b;margin:0 0 18px}button{background:#D70F64;color:#fff;border:0;padding:12px 24px;border-radius:14px;font-weight:700;font-size:14px;cursor:pointer}</style></head><body><main><h1>لا يوجد اتصال بالإنترنت</h1><p>تحقق من الشبكة وحاول إعادة تحميل ناولني.</p><button onclick="location.reload()">إعادة المحاولة</button></main></body></html>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          )
      )
    );
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/nawlny-logo.png' ||
    url.pathname === '/favicon.png' ||
    url.pathname === '/notification-badge.png';

  if (!isStaticAsset) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      });
    })
  );
});

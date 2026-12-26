/* Nawlny Customer Web Static Asset Cache Service Worker (separate from firebase-messaging-sw.js) */
const CACHE_NAME = 'nawlny-web-static-v1';
const PRECACHE_URLS = [
  '/nawlny-logo.png',
  '/favicon.png',
  '/notification-badge.png',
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
  // Only cache same-origin immutable Next.js static bundles, fonts, and brand assets.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/firebase-messaging-sw.js') return;

  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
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

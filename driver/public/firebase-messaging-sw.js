/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/11.6.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.6.1/firebase-messaging-compat.js');

firebase.initializeApp({
  projectId: 'hatly-2921e',
  appId: '1:925972697036:web:826d74331cadead9a51769',
  storageBucket: 'hatly-2921e.firebasestorage.app',
  apiKey: 'AIzaSyAPPSxLOvssh-3pMEEc0517b4nHbcguhvU',
  authDomain: 'hatly-2921e.firebaseapp.com',
  messagingSenderId: '925972697036',
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || 'ناولني كابتن';
  const body = notif.body || data.body || '';
  if (!title && !body) return;

  const targetUrl = data.url || '/';
  const brandIcon = data.image_url || notif.image || notif.icon || '/nawlny-logo.png';
  self.registration.showNotification(title, {
    body,
    icon: brandIcon,
    badge: '/notification-badge.png',
    dir: 'rtl',
    lang: 'ar',
    data: { ...data, url: targetUrl },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.focus();
          if (targetUrl && targetUrl !== '/' && 'navigate' in client) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

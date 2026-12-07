/* GUTO PWA Service Worker — handles background Web Push notifications */
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'GUTO',
    body: 'Seu parceiro de treino mandou uma mensagem.',
    url: '/',
    tag: 'guto-proactive',
  };

  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      data: { url: payload.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          try {
            client.postMessage({ type: 'GUTO_NOTIFICATION_NAVIGATE', url: targetUrl });
            if ('navigate' in client && typeof client.navigate === 'function') {
              await client.navigate(targetUrl).catch(() => null);
            }
          } catch {
            // Fall through to focusing the existing window
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});

// Minimal service worker to fulfill PWA installability requirements
const CACHE_NAME = 'pathd-cache-v5';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  // Only handle GET requests with http/https schemes
  if (event.request.method !== 'GET' || !event.request.url.startsWith('http')) {
    return;
  }

  const url = new URL(event.request.url);

  // Let browser natively handle cross-origin assets (external CDN images, APIs) and backend endpoints
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) {
          return cached;
        }
        if (event.request.mode === 'navigate') {
          const cachedHome = await caches.match('/');
          if (cachedHome) return cachedHome;
        }
        return new Response('Network connection failed', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'text/plain' }
        });
      })
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Pathd', body: event.data ? event.data.text() : '' };
  }

  const title = data.title || 'Pathd';
  const options = {
    body: data.body || '',
    icon: data.icon || '/icon-192.png',
    badge: data.badge || '/notification-badge.png',
    tag: data.tag || 'pathd-notification',
    data: {
      url: data.url || '/',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  const resolvedUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const sameOriginClients = clientList.filter((client) =>
        client.url && client.url.startsWith(self.location.origin)
      );
      const preferredClient =
        sameOriginClients.find((client) => client.focused) ||
        sameOriginClients.find((client) => client.visibilityState === 'visible') ||
        sameOriginClients[0];

      if (preferredClient && 'focus' in preferredClient) {
        return preferredClient.focus().then((focusedClient) => {
          const clientToNavigate = focusedClient || preferredClient;
          if ('navigate' in clientToNavigate && clientToNavigate.url !== resolvedUrl) {
            return clientToNavigate.navigate(resolvedUrl).catch(() => undefined);
          }
          return clientToNavigate;
        });
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(resolvedUrl);
      }
    })
  );
});


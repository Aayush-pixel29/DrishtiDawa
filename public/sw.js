const CACHE_NAME = 'drishtidawa-pwa-v9';
const SHELL_CACHE_PREFIXES = ['/models/', '/ort/', '/assets/', '/icons/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(['/', '/index.html', '/manifest.json'])).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || event.request.method !== 'GET') return;

  // Cache-first for heavy ONNX models, self-hosted WASM runtimes, hashed assets, and icons
  if (SHELL_CACHE_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const fresh = await fetch(event.request);
        if (fresh && fresh.ok) {
          cache.put(event.request, fresh.clone()).catch(() => {});
        }
        return fresh;
      })
    );
    return;
  }

  // Network-first with offline cache fallback for HTML navigations & manifest
  if (
    event.request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/manifest.json'
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const fresh = await fetch(new Request(event.request, { cache: 'no-store' }));
          if (fresh && fresh.ok) {
            cache.put(event.request, fresh.clone()).catch(() => {});
          }
          return fresh;
        } catch {
          const fallback = (await cache.match(event.request)) || (await cache.match('/index.html'));
          if (fallback) return fallback;
          return new Response('Offline — please reconnect once to finish caching DrishtiDawa.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          });
        }
      })
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('/');
    })
  );
});

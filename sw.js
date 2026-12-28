const CACHE_VERSION = 'taskflow-nexus-shell-v2';
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/css/reset.css',
  '/css/variables.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/responsive.css',
  '/js/app.js',
  '/js/router.js',
  '/js/storage.js',
  '/js/state.js',
  '/js/tasks.js',
  '/js/projects.js',
  '/js/goals.js',
  '/js/calendar.js',
  '/js/analytics.js',
  '/js/focus.js',
  '/js/notifications.js',
  '/js/search.js',
  '/js/nlp.js',
  '/js/ai.js',
  '/js/exports.js',
  '/js/pwa.js',
  '/js/utils.js',
  '/vendor/lucide/lucide.min.js',
  '/vendor/chartjs/chart.umd.min.js',
  '/icons/icon.svg',
  '/icons/pwa-192x192.png',
  '/icons/pwa-512x512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    // Cache-first for external fonts
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      event.respondWith(
        caches.match(request).then(
          (cached) =>
            cached ||
            fetch(request)
              .then((res) => {
                const clone = res.clone();
                caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
                return res;
              })
              .catch(() => cached)
        )
      );
    }
    return;
  }

  // Always bypass Service Worker cache for API endpoints
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Navigation requests: network-first, fall back to cached shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put('/index.html', clone));
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Same-origin static assets: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

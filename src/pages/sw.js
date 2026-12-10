const scope = self.registration.scope;
const cachePrefix = 'forzero-pages:' + scope + ':';
const cacheName = cachePrefix + '__BUILD_DIGEST__';
const assets = new Set(['__PRECACHE_FILES__'].map(file => new URL(file, scope).href));
const root = new URL(scope);
const index = new URL('index.html', root);
const offlineEntry = new URL('__OFFLINE_ENTRY__', root).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    [...assets].map(url => new Request(url, { cache: 'reload' })),
  )).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

async function loadEntry(request) {
  const response = await fetch(request, { cache: 'no-cache' }).catch(() => null);
  if (response?.ok) return response;
  return await caches.match(offlineEntry, { cacheName }) ?? response ?? Response.error();
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const navigation = event.request.mode === 'navigate' && url.origin === root.origin &&
    (url.pathname === root.pathname || url.pathname === index.pathname);
  if (navigation) {
    event.respondWith(loadEntry(event.request));
  } else if (assets.has(url.href)) {
    event.respondWith(caches.match(url.href, { cacheName }).then(cached => cached ?? fetch(event.request)));
  }
});

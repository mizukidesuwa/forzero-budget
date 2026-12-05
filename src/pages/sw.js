const scope = self.registration.scope;
const cachePrefix = 'forzero-pages:' + scope + ':';
const cacheName = cachePrefix + '__BUILD_DIGEST__';
const assets = new Set(['__PRECACHE_FILES__'].map(file => new URL(file, scope).href));
const root = new URL(scope);
const index = new URL('index.html', root);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    [...assets].map(url => new Request(url, { cache: 'reload' })),
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const navigation = event.request.mode === 'navigate' && url.origin === root.origin &&
    (url.pathname === root.pathname || url.pathname === index.pathname);
  const key = navigation ? index.href : url.href;
  if (!assets.has(key)) return;
  event.respondWith(caches.open(cacheName).then(cache => cache.match(key)).then(cached => cached ?? fetch(event.request)));
});

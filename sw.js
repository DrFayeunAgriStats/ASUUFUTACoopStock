const cacheName = 'asuu-stock-pos-1';
const files = ['./index.html', './style.css', './app.js', './pos.js', './coop-auth.js',
  './coop-config.js', './icon.svg', './manifest.webmanifest'];
const assetPaths = new Set(files.map(path => new URL(path, self.registration.scope).pathname));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('asuu-stock-') && key !== cacheName).map(key => caches.delete(key))
  )));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && ['', 'index.html'].some(path => url.pathname === new URL(path, self.registration.scope).pathname)) {
    event.respondWith(fetch(event.request).catch(() => caches.open(cacheName).then(cache => cache.match('./index.html'))));
  } else if (assetPaths.has(url.pathname)) {
    event.respondWith(fetch(event.request).catch(() => caches.open(cacheName).then(cache => cache.match(event.request))));
  }
});

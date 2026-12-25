// Open Atlas service worker: lets the app open without a connection.
//
// - App files (this site): network first, so updates show up right away;
//   the saved copy is used when offline.
// - Pinned library files (Leaflet, Supabase): saved once, then used from the cache.
// - Map tiles you've viewed: kept (up to a limit) so those areas show offline.
// - Place photos (Wikimedia): kept (up to a limit) so cities you've seen show offline.
// - Everything else (Supabase sync, place search, guides, exchange rates)
//   goes straight to the network. Your trip data is never stored here; it
//   lives in the browser's own storage (encrypted if you turned that on).

const SHELL_CACHE = 'wanderlog-shell-v19';
const LIB_CACHE = 'wanderlog-libs-v1';
const TILE_CACHE = 'wanderlog-tiles-v1';
const PHOTO_CACHE = 'openatlas-photos-v1';
const MAX_TILES = 600;
const MAX_PHOTOS = 400;

const FONTS = ['inter-latin-400-normal', 'inter-latin-500-normal', 'inter-latin-600-normal', 'inter-latin-700-normal',
  'inter-latin-ext-400-normal', 'inter-latin-ext-600-normal', 'fraunces-latin-400-normal', 'fraunces-latin-400-italic',
  'fraunces-latin-600-normal', 'fraunces-latin-ext-400-normal', 'fraunces-latin-ext-400-italic', 'fraunces-latin-ext-600-normal']
  .map((f) => `fonts/${f}.woff2`);
const SHELL = ['./', 'index.html', 'style.css', 'atlas.css', 'scrapbook.css', 'app.js', 'atlas.js', 'scrapbook.js', 'config.js', 'manifest.webmanifest',
  'fonts/fonts.css', 'data/countries-110m.json', ...FONTS,
  'icons/icon-192.png?v=2', 'icons/icon-512.png?v=2', 'icons/apple-touch-icon.png?v=2'];
const LIBS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))); // skip the browser's HTTP cache
    const libs = await caches.open(LIB_CACHE);
    await Promise.all(LIBS.map(async (url) => {
      if (await libs.match(url)) return;
      const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (res.ok) await libs.put(url, res);
    })).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  const keep = [SHELL_CACHE, LIB_CACHE, TILE_CACHE, PHOTO_CACHE];
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (!keep.includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

const isTile = (url) => url.hostname === 'server.arcgisonline.com' || url.hostname === 'tile.openstreetmap.org';
const isLib = (url) => (url.hostname === 'unpkg.com' || url.hostname === 'cdn.jsdelivr.net');
const isPhoto = (url) => url.hostname === 'upload.wikimedia.org';

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));
  } else if (isLib(url)) {
    event.respondWith(cacheFirst(req, LIB_CACHE));
  } else if (isTile(url)) {
    event.respondWith(tile(req));
  } else if (isPhoto(url)) {
    event.respondWith(limited(req, PHOTO_CACHE, MAX_PHOTOS));
  }
  // Anything else isn't touched: sync and searches always go to the network.
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    // Ask the server whether the file changed instead of trusting the browser's
    // HTTP cache (GitHub Pages caches for 10 minutes), so updates show up at once.
    const res = await fetch(req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache' }) : new Request(req, { cache: 'no-cache' }));
    // Save a fresh copy of the app's files (not other pages' query strings).
    if (res.ok && res.type === 'basic') await cache.put(req.mode === 'navigate' ? 'index.html' : req, res.clone());
    return res;
  } catch (err) {
    const hit = req.mode === 'navigate'
      ? await cache.match('index.html')
      : await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type !== 'opaque') await cache.put(req, res.clone());
  return res;
}

const tile = (req) => limited(req, TILE_CACHE, MAX_TILES);

// Cache-first with a size cap: the oldest entries are dropped past the limit.
async function limited(req, name, max) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  // Only CORS responses are kept (opaque ones count heavily against storage).
  if (res.ok && res.type === 'cors') {
    await cache.put(req, res.clone());
    const keys = await cache.keys();
    if (keys.length > max) await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)));
  }
  return res;
}

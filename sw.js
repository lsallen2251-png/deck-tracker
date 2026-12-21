/* Keeps Deck Tracker working with no Wi-Fi or service.
   Online: files are fetched fresh (so updates arrive) and saved.
   Offline or very slow signal: the saved copy is used. */
const CACHE = 'deck-tracker-v5';
const FILES = [
  './', 'index.html', 'styles.css', 'cards.js', 'engine.js', 'vision.js', 'splay.js', 'app.js',
  'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const key = req.mode === 'navigate' ? './' : req;
  const fromCache = () => caches.match(key, { ignoreSearch: true }).then((r) => r || caches.match('index.html'));
  const fromNet = fetch(req).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key, copy));
    }
    return res;
  });
  // Use the network, but don't wait more than 3 seconds on a weak signal.
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
  e.respondWith(
    Promise.race([fromNet.catch(() => null), timeout]).then((res) => res || fromCache().then((r) => r || fromNet))
  );
});

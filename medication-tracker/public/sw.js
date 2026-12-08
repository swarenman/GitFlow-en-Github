/* Service worker: la app abre al instante (y sin conexión); los datos ya viven en el teléfono. */
const CACHE = 'botiquin-v18';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-192.png'];
// Si la red no responde en este tiempo, se abre la versión guardada (y se actualiza en segundo plano).
const NET_TIMEOUT = 2500;

/** Guarda la página y los archivos que necesita para arrancar (JS y CSS con hash). */
async function cacheShell() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  const html = await (await cache.match('./index.html')).text();
  const assets = [...html.matchAll(/(?:src|href)="(\.?\/?assets\/[^"]+)"/g)].map((m) => m[1]);
  await cache.addAll([...new Set(assets)]);
}

self.addEventListener('install', (e) => {
  e.waitUntil(cacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function openApp(e) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match('./index.html');
  const net = fetch(e.request).then(async (res) => {
    if (res.ok) {
      // Guarda la nueva versión y sus archivos para el próximo arranque.
      await cache.put('./index.html', res.clone());
      const html = await res.clone().text();
      const assets = [...html.matchAll(/(?:src|href)="(\.?\/?assets\/[^"]+)"/g)].map((m) => m[1]);
      await Promise.all(assets.map((a) => cache.match(a).then((hit) => hit || cache.add(a).catch(() => {}))));
    }
    return res;
  });
  if (!cached) return net;
  if (self.navigator && self.navigator.onLine === false) {
    e.waitUntil(net.catch(() => {}));
    return cached;
  }
  e.waitUntil(net.catch(() => {}));
  const slow = new Promise((resolve) => setTimeout(() => resolve(cached), NET_TIMEOUT));
  return Promise.race([net.then((r) => (r.ok ? r : cached)).catch(() => cached), slow]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Abrir la app: red con límite de tiempo; si tarda o no hay conexión, la versión guardada.
  if (req.mode === 'navigate') {
    e.respondWith(openApp(e));
    return;
  }
  // Recursos: caché primero y se guarda lo nuevo (incluye el motor OCR y los idiomas).
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok || res.type === 'opaque') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});

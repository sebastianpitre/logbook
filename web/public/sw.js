// Service worker de Logbook: abre la app sin señal y muestra los avisos push.
// La API nunca se guarda en caché (siempre datos frescos); los reportes sin señal los guarda la app en IndexedDB.
const CACHE = 'logbook-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data?.tipo !== 'precargar') return;
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.urls.map((u) => c.add(u).catch(() => {})))));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // La API, el APK y los archivos de verificación de Android van siempre directo a la red
  if (url.origin !== location.origin || /^\/(api|descargas|\.well-known)\//.test(url.pathname)) return;
  // Páginas: primero la red (para tener siempre la última versión); sin señal, la copia guardada
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        if (r.ok) (await caches.open(CACHE)).put('/', r.clone());
        return r;
      } catch {
        return (await caches.match('/')) || new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }
  // Archivos con huella (/assets/…): no cambian nunca, primero la copia guardada
  e.respondWith((async () => {
    const guardada = await caches.match(req);
    if (guardada) return guardada;
    const r = await fetch(req);
    if (r.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/iconos/') || url.pathname.endsWith('.svg'))) (await caches.open(CACHE)).put(req, r.clone());
    return r;
  })());
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { titulo: 'Logbook', texto: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Logbook', {
    body: d.texto || '', tag: d.etiqueta, renotify: !!d.etiqueta, icon: '/iconos/icono-192.png', badge: '/iconos/insignia-96.png',
    data: { url: d.url || '/' }, lang: 'es-CO',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const destino = new URL(e.notification.data?.url || '/', location.origin).href;
  e.waitUntil((async () => {
    const lista = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of lista) {
      if (c.url.startsWith(location.origin)) { await c.focus(); return c.navigate(destino).catch(() => {}); }
    }
    return self.clients.openWindow(destino);
  })());
});

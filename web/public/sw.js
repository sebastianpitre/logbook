// Service worker de Logbook: abre la app sin señal y muestra los avisos push.
// La API nunca se guarda en caché (siempre datos frescos), menos las fotos pequeñas del Tablero; los reportes sin señal los guarda la app en IndexedDB.
const CACHE = 'logbook-v3';
const FOTOS = 'logbook-fotos'; // se borra al salir o si entra otra persona (ui/copia.js)
const PROPIAS = [CACHE, FOTOS, 'logbook-ocr', 'logbook-borrador', 'logbook-compartidas'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!PROPIAS.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data?.tipo !== 'precargar') return;
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.urls.map((u) => c.add(u).catch(() => {})))));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // §3.11 Una foto compartida desde WhatsApp u otra app abre un reporte con la foto puesta (también sin señal)
  if (req.method === 'POST' && url.origin === location.origin && url.pathname === '/compartir') { e.respondWith(recibirCompartida(req)); return; }
  if (req.method !== 'GET') return;
  // Las fotos de las tarjetas (20 KB como máximo) no cambian nunca: la que ya se vio sale sin señal
  if (url.origin === location.origin && /^\/api\/fotos\/\d+$/.test(url.pathname) && url.search === '?m=3') { e.respondWith(fotoTarjeta(req)); return; }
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
    // El lector de placas pesa varios MB: aparte, para que una versión nueva de la app no lo borre
    if (r.ok && url.pathname.startsWith('/ocr/')) (await caches.open('logbook-ocr')).put(req, r.clone());
    else if (r.ok && (url.pathname.startsWith('/assets/') || /-v[0-9]+\.(png|svg)$/.test(url.pathname))) (await caches.open(CACHE)).put(req, r.clone());
    return r;
  })());
});

async function fotoTarjeta(req) {
  const c = await caches.open(FOTOS);
  const guardada = await c.match(req.url);
  if (guardada) return guardada;
  const r = await fetch(req);
  if (r.ok && /^image\//.test(r.headers.get('Content-Type') || '')) {
    await c.put(req.url, r.clone()).catch(() => {});
    // Quedan las últimas 400 (unos 8 MB)
    const k = await c.keys();
    await Promise.all(k.slice(0, Math.max(0, k.length - 400)).map((x) => c.delete(x)));
  }
  return r;
}

async function recibirCompartida(req) {
  try {
    const fotos = (await req.formData()).getAll('fotos').filter((f) => f && f.size && String(f.type).startsWith('image/')).slice(0, 3);
    await caches.delete('logbook-compartidas');
    const c = await caches.open('logbook-compartidas');
    await Promise.all(fotos.map((f, i) => c.put(`/compartida/${i}`, new Response(f, { headers: { 'Content-Type': f.type } }))));
  } catch { /* se abre el reporte sin la foto */ }
  return Response.redirect('/reportar?compartida=1', 303);
}

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { titulo: 'Logbook', texto: e.data?.text() }; }
  // §3.9 Número en el ícono: los asignados sin iniciar
  if (d.insignia != null && navigator.setAppBadge) e.waitUntil((d.insignia > 0 ? navigator.setAppBadge(d.insignia) : navigator.clearAppBadge()).catch(() => {}));
  e.waitUntil(self.registration.showNotification(d.titulo || 'Logbook', {
    body: d.texto || '', tag: d.etiqueta, renotify: !!d.etiqueta, icon: '/iconos/icono-192-v2.png', badge: '/iconos/insignia-96-v2.png',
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

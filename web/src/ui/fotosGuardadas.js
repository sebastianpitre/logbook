// Fotos que todavía no se envían: las de los borradores (un reporte o un cierre sin terminar) y las que llegan por
// «Compartir» desde otra app. Se guardan en el almacén de archivos del navegador (el mismo del service worker), no en localStorage.
import { api, urlFoto, esSinConexion } from '../api.js';
import { leerLocal, guardarLocal } from '../estado.jsx';

const BORRADOR = 'logbook-borrador', COMPARTIDAS = 'logbook-compartidas', POR_BORRAR = 'logbook:fotos-por-borrar';
const hay = () => typeof caches !== 'undefined';
const abrir = (n) => caches.open(n);
const ruta = (clave, parte) => `/borrador/${clave}/${parte}`;

export async function guardarFotoBorrador(f) {
  if (!hay() || !f.archivo) return;
  try { const c = await abrir(BORRADOR); await c.put(ruta(f.clave, 'archivo'), new Response(f.archivo)); if (f.miniatura) await c.put(ruta(f.clave, 'mini'), new Response(f.miniatura)); } catch { /* sin espacio */ }
}
/** Borra del celular las copias de estas fotos. Cada borrador tiene las suyas: las de otro no se tocan. */
export async function borrarFotosBorrador(fotos = []) {
  if (!hay() || !fotos.length) return;
  try { const c = await abrir(BORRADOR); await Promise.all(fotos.flatMap((f) => [c.delete(ruta(f.clave, 'archivo')), c.delete(ruta(f.clave, 'mini'))])); } catch { /* sin almacén */ }
}
/** Al abrir la app: borra las fotos que ya no son de ningún borrador (el navegador se cerró antes de borrarlas). */
export async function limpiarFotosBorrador() {
  if (!hay()) return;
  try {
    const usadas = new Set(Object.keys(localStorage).filter((k) => k.startsWith('logbook:borrador:')).flatMap((k) => (leerLocal(k)?.d?.fotos || []).map((f) => f.clave)));
    const c = await abrir(BORRADOR);
    for (const k of await c.keys()) if (!usadas.has(new URL(k.url).pathname.split('/')[2])) await c.delete(k);
  } catch { /* sin almacén */ }
}

// ---------- Descartar: también en el servidor
const descartadas = new Set();
/** ¿La persona la quitó mientras subía? */
export const fueDescartada = (clave) => descartadas.has(clave);
/** Borra estas fotos del celular y del servidor. Sin señal, las del servidor quedan anotadas y se borran al volver. */
export async function descartarFotos(fotos) {
  fotos.forEach((f) => descartadas.add(f.clave));
  await borrarFotosBorrador(fotos);
  const ids = fotos.map((f) => f.id).filter(Boolean);
  if (ids.length) guardarLocal(POR_BORRAR, [...(leerLocal(POR_BORRAR, []) || []), ...ids].slice(-60));
  await borrarPendientes();
}
export async function borrarPendientes() {
  const ids = leerLocal(POR_BORRAR, []) || [];
  if (!ids.length || !navigator.onLine) return;
  try { await api.post('/api/fotos/descartar', { ids: ids.slice(0, 20) }); } catch (e) { if (esSinConexion(e) || e.status === 401) return; }
  guardarLocal(POR_BORRAR, (leerLocal(POR_BORRAR, []) || []).filter((id) => !ids.slice(0, 20).includes(id)));
}

const DIAS_EN_SERVIDOR = 7; // después de esto el servidor ya pudo borrar las fotos sueltas: se vuelven a subir
/** `lista`: [{ clave, id }] como quedó en el borrador, guardado en el momento `t`. */
export async function leerFotosBorrador(lista = [], t = Date.now()) {
  const vieja = Date.now() - t > DIAS_EN_SERVIDOR * 864e5;
  const c = hay() ? await abrir(BORRADOR).catch(() => null) : null;
  const l = await Promise.all(lista.map(async (x) => {
    const [a, m] = c ? await Promise.all([c.match(ruta(x.clave, 'archivo')), c.match(ruta(x.clave, 'mini'))]) : [];
    const archivo = a && await a.blob(), miniatura = m && await m.blob();
    const id = vieja ? null : x.id || null;
    if (!id && !archivo) return null;
    return { clave: x.clave, id, archivo, miniatura, vista: miniatura ? URL.createObjectURL(miniatura) : urlFoto(id, true), estado: id ? 'listo' : 'sin-senal' };
  }));
  return l.filter(Boolean);
}
/** Lo que se guarda de cada foto en un borrador. */
export const fotosParaBorrador = (fotos) => fotos.map((f) => ({ clave: f.clave, id: f.id }));
/** Lo que se guarda de cada foto en la cola de envío. */
export const fotosParaCola = (fotos) => fotos.map((f) => ({ id: f.id || null, archivo: f.archivo, miniatura: f.miniatura }));

/** Fotos compartidas desde WhatsApp u otra app (las deja el service worker). Se entregan una sola vez. */
export async function tomarCompartidas() {
  if (!hay()) return [];
  try {
    const c = await abrir(COMPARTIDAS);
    const l = await Promise.all((await c.keys()).map(async (k) => { const b = await (await c.match(k)).blob(); return new File([b], 'compartida.jpg', { type: b.type || 'image/jpeg' }); }));
    await caches.delete(COMPARTIDAS);
    return l;
  } catch { return []; }
}

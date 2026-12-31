// Fotos que todavía no se envían: las del borrador de un reporte y las que llegan por «Compartir» desde otra app.
// Se guardan en el almacén de archivos del navegador (el mismo que usa el service worker), no en localStorage.
import { urlFoto } from '../api.js';

const BORRADOR = 'logbook-borrador', COMPARTIDAS = 'logbook-compartidas';
const hay = () => typeof caches !== 'undefined';
const abrir = (n) => caches.open(n);
const ruta = (clave, parte) => `/borrador/${clave}/${parte}`;

export async function guardarFotoBorrador(f) {
  if (!hay() || !f.archivo) return;
  try { const c = await abrir(BORRADOR); await c.put(ruta(f.clave, 'archivo'), new Response(f.archivo)); if (f.miniatura) await c.put(ruta(f.clave, 'mini'), new Response(f.miniatura)); } catch { /* sin espacio */ }
}
export async function borrarFotosBorrador() { if (hay()) await caches.delete(BORRADOR).catch(() => {}); }
/** `lista`: [{ clave, id }] como quedó en el borrador. */
export async function leerFotosBorrador(lista = []) {
  const c = hay() ? await abrir(BORRADOR).catch(() => null) : null;
  const l = await Promise.all(lista.map(async (x) => {
    const [a, m] = c ? await Promise.all([c.match(ruta(x.clave, 'archivo')), c.match(ruta(x.clave, 'mini'))]) : [];
    const archivo = a && await a.blob(), miniatura = m && await m.blob();
    if (!x.id && !archivo) return null;
    return { clave: x.clave, id: x.id || null, archivo, miniatura, vista: miniatura ? URL.createObjectURL(miniatura) : urlFoto(x.id, true), estado: x.id ? 'listo' : 'sin-senal' };
  }));
  return l.filter(Boolean);
}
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

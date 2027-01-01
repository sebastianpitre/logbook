// Modo sin señal: los reportes y lo marcado en las tareas del cronograma (con sus fotos) se guardan en el celular (IndexedDB) y se envían solos
// cuando vuelve la conexión: al abrir la app, al recuperar la señal y cada 30 segundos mientras haya algo pendiente.
import { useEffect, useState } from 'react';
import { api, esSinConexion } from '../api.js';
import { borrarPendientes } from './fotosGuardadas.js';

const BASE = 'logbook', ALMACEN = 'cola';

function abrir() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ALMACEN, { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}
async function operar(modo, fn) {
  const db = await abrir();
  return new Promise((ok, mal) => {
    const t = db.transaction(ALMACEN, modo);
    const res = fn(t.objectStore(ALMACEN));
    t.oncomplete = () => { db.close(); ok(res?.result); };
    t.onerror = () => { db.close(); mal(t.error); };
  });
}
const avisarCambio = () => window.dispatchEvent(new CustomEvent('logbook:cola'));

/**
 * Guarda en el celular. tipo 'reporte' (por defecto): un reporte de daño. tipo 'cronograma': lo hecho en un activo
 * dentro de una tarea programada (`url` del PUT); sus fotos llevan `grupo` = antes | despues. tipo 'terminar': el cierre de un
 * pendiente (`datos.reporteId` y la hora real en `datos.terminadoEn`). Devuelve el número en la cola, para poder quitarlo.
 */
export async function guardarEnCola({ datos, fotos, etiqueta, tipo = 'reporte', url = null }) {
  const id = await operar('readwrite', (s) => s.add({ tipo, url, datos, fotos, etiqueta, creado: Date.now(), intentos: 0, error: null }));
  avisarCambio();
  return id;
}
export const listarCola = () => operar('readonly', (s) => s.getAll()).then((l) => l || []).catch(() => []);
export async function quitarDeCola(id) { await operar('readwrite', (s) => s.delete(id)); avisarCambio(); }
/** Quita la marca de error para que se intente de nuevo. */
export async function reintentarDeCola(id) { const x = (await listarCola()).find((y) => y.id === id); if (x) { x.error = null; await actualizar(x); } }
async function actualizar(item) { await operar('readwrite', (s) => s.put(item)); }

/** Si la señal se cortó justo después de enviarlo, el servidor ya lo tiene: eso también es «enviado», no un error. */
async function enviarCierre(id, usuarioId, datos) {
  try { return await api.post(`/api/reportes/${id}/terminar`, datos); } catch (e) {
    if (e.status !== 400) throw e;
    const r = await api.get(`/api/reportes/${id}`);
    if (r.terminadoPorId === usuarioId && ['terminado', 'verificado'].includes(r.estado)) return r;
    throw e;
  }
}
/** Los pendientes que esta persona ya terminó en el celular y esperan señal: Map de número de pendiente → registro de la cola. */
export function useCierresPorEnviar() {
  const [m, setM] = useState(() => new Map());
  useEffect(() => {
    const leer = () => listarCola().then((l) => setM(new Map(l.filter((x) => x.tipo === 'terminar').map((x) => [x.datos.reporteId, x]))));
    leer();
    window.addEventListener('logbook:cola', leer);
    return () => window.removeEventListener('logbook:cola', leer);
  }, []);
  return m;
}

let enviando = false;
/** Envía lo que está en la cola. Devuelve cuántos se enviaron. Se detiene al primer error de conexión. */
export async function enviarCola(forzar = false) {
  if (enviando || (!forzar && !navigator.onLine)) return 0;
  enviando = true;
  let enviados = 0;
  try {
    for (const item of await listarCola()) {
      if (item.error) continue; // necesita revisión de la persona
      try {
        const ids = [];
        for (const f of item.fotos) {
          if (!f.id) { const { id } = await api.foto(f); f.id = id; await actualizar(item); }
          ids.push(f.id);
        }
        let r;
        if (item.tipo === 'chequeo') {
          const resultados = item.datos.resultados.map((x) => ({ ...x, fotos: item.fotos.filter((f) => f.grupo === x.itemId).map((f) => f.id) }));
          r = await api.post(item.url || '/api/chequeos', { ...item.datos, capturadoEn: undefined, resultados });
          r = { codigo: item.etiqueta, chequeo: true };
        } else if (item.tipo === 'cronograma') {
          r = await api.put(item.url, { ...item.datos, fotosAntes: item.fotos.filter((f) => f.grupo === 'antes').map((f) => f.id), fotosDespues: item.fotos.filter((f) => f.grupo === 'despues').map((f) => f.id) });
          r = { ...r, codigo: item.etiqueta, cronograma: true };
        } else if (item.tipo === 'terminar') {
          const { reporteId, usuarioId, ...datos } = item.datos;
          r = { ...(await enviarCierre(reporteId, usuarioId, { ...datos, fotos: ids })), cierre: true };
        } else r = await api.post('/api/reportes', { ...item.datos, fotos: ids });
        await quitarDeCola(item.id);
        enviados += 1;
        window.dispatchEvent(new CustomEvent('logbook:cola-enviado', { detail: { ...r, colaId: item.id } }));
      } catch (e) {
        if (esSinConexion(e) || e.status === 401 || e.status === 428) break;
        item.error = e.message; item.intentos += 1;
        await actualizar(item);
        avisarCambio();
      }
    }
  } finally {
    enviando = false;
  }
  return enviados;
}

/** Arranca el envío automático. Devuelve la función para detenerlo. */
export function iniciarEnvioAutomatico() {
  const intentar = () => { enviarCola().catch(() => {}); borrarPendientes(); };
  window.addEventListener('online', intentar);
  const t = setInterval(async () => { if ((await listarCola()).some((x) => !x.error)) intentar(); }, 30000);
  setTimeout(intentar, 1500);
  return () => { window.removeEventListener('online', intentar); clearInterval(t); };
}

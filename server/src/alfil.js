// 7.6 Integración con Alfil (turnos del personal): al asignar, primero salen los operadores que están de turno.
// Alfil expone GET /api/publico/integracion/turnos?fecha=AAAA-MM-DD protegido con un token compartido (ALFIL_TOKEN = INTEGRACION_TOKEN de Alfil).
// Si Alfil no responde, la asignación sigue igual que antes: nunca bloquea el trabajo.
import { hoyBogota } from './logic/fechas.js';

export function crearClienteAlfil({ url, token, log, pedir = globalThis.fetch, cacheMs = 5 * 60 * 1000 }) {
  if (!url || !token) return null;
  const base = String(url).replace(/\/+$/, '');
  const cache = new Map();
  return {
    /** Turnos de trabajo de hoy (o de la fecha dada): [{ cedula, nombre, motel, turno, inicio, fin }]. null si Alfil no respondió. */
    async turnos(fecha = hoyBogota()) {
      const c = cache.get(fecha);
      if (c && Date.now() - c.t < cacheMs) return c.datos;
      try {
        const r = await pedir(`${base}/api/publico/integracion/turnos?fecha=${fecha}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(3000) });
        if (!r.ok) throw new Error(`Alfil respondió ${r.status}`);
        const datos = (await r.json()).turnos || [];
        cache.set(fecha, { t: Date.now(), datos });
        return datos;
      } catch (e) {
        log?.warn?.({ err: e.message }, 'Alfil no disponible');
        cache.set(fecha, { t: Date.now() - cacheMs + 60 * 1000, datos: c?.datos ?? null }); // reintenta en un minuto
        return c?.datos ?? null;
      }
    },
  };
}

// Semáforo y tiempos de un pendiente. El reloj corre en horas corridas desde la fecha del reporte.
import { HORA, ms } from './fechas.js';

export const UMBRAL_POR_VENCER = 0.75;

/**
 * Semáforo de un pendiente. El reloj se pausa mientras está En espera: el tiempo propio es el transcurrido
 * menos el tiempo en espera (6.2 del documento de mejoras), y con él se mide el cumplimiento.
 * r: { creado, horasObjetivo, estado, terminadoEn, segundosEspera, esperaDesde }
 * - Pendiente: a_tiempo (< 75 % del tiempo usado), por_vencer (≥ 75 %) o vencido (≥ 100 %). En espera: pausado = true.
 * - Terminado o verificado: se mide hasta la hora en que se terminó (cumplido o fuera de tiempo).
 * - Anulado: sin semáforo.
 */
export function semaforo(r, ahora = Date.now()) {
  if (!r || r.estado === 'anulado') return null;
  const objetivo = Number(r.horasObjetivo) * HORA;
  const cerrado = ['terminado', 'verificado'].includes(r.estado) && r.terminadoEn != null;
  const fin = cerrado ? ms(r.terminadoEn) : ahora;
  const espera = tiempoEspera(r, fin);
  const transcurrido = Math.max(0, fin - ms(r.creado) - espera);
  const usado = objetivo > 0 ? transcurrido / objetivo : 0;
  const vence = ms(r.creado) + objetivo + espera;
  const pausado = !cerrado && r.estado === 'en_espera';
  let estado;
  if (cerrado) estado = usado <= 1 ? 'cumplido' : 'fuera_de_tiempo';
  else estado = usado >= 1 ? 'vencido' : usado >= UMBRAL_POR_VENCER ? 'por_vencer' : 'a_tiempo';
  return { estado, usado, transcurrido, objetivo, vence, restante: vence - ahora, cerrado, pausado, espera };
}

export const NOMBRE_SEMAFORO = {
  a_tiempo: 'A tiempo',
  por_vencer: 'Por vencer',
  vencido: 'Vencido',
  cumplido: 'Resuelto a tiempo',
  fuera_de_tiempo: 'Resuelto fuera de tiempo',
};

/** Tiempo total en espera hasta `ahora` (lo acumulado más la espera actual, si está en espera). */
export function tiempoEspera(r, ahora = Date.now()) {
  const acumulado = (Number(r.segundosEspera) || 0) * 1000;
  return acumulado + (r.estado === 'en_espera' && r.esperaDesde ? Math.max(0, ahora - ms(r.esperaDesde)) : 0);
}

/** Tiempo propio en milisegundos: desde el reporte hasta `hasta` (o hasta que se terminó), sin el tiempo en espera. */
export function tiempoPropio(r, hasta = null) {
  const fin = hasta != null ? ms(hasta) : r.terminadoEn != null ? ms(r.terminadoEn) : Date.now();
  return Math.max(0, fin - ms(r.creado) - tiempoEspera(r, fin));
}

/** ¿Se resolvió dentro del tiempo objetivo de su prioridad (con tiempo propio)? null si aún no se ha terminado. */
export function cumplio(r) {
  if (r.terminadoEn == null) return null;
  return tiempoPropio(r, r.terminadoEn) <= Number(r.horasObjetivo) * HORA;
}

/** Orden del tablero: prioridad (más urgente primero) y luego antigüedad (más viejo primero). */
export function compararTablero(a, b, ordenPrioridad = {}) {
  const pa = ordenPrioridad[a.prioridad] ?? 99, pb = ordenPrioridad[b.prioridad] ?? 99;
  if (pa !== pb) return pa - pb;
  return ms(a.creado) - ms(b.creado);
}

/** Une intervalos [desde, hasta] que se cruzan y devuelve la duración total en milisegundos. */
export function duracionUnion(intervalos) {
  const l = intervalos.filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0]);
  let total = 0, ini = null, fin = null;
  for (const [a, b] of l) {
    if (ini == null) { ini = a; fin = b; continue; }
    if (a <= fin) fin = Math.max(fin, b);
    else { total += fin - ini; ini = a; fin = b; }
  }
  if (ini != null) total += fin - ini;
  return total;
}

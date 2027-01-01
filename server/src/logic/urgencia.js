// Urgencia de un pendiente: la etiqueta fija (fondo, letra y barras), el orden de las listas y el tiempo en palabras.
// La usan igual el Tablero, Mis tareas, el pendiente, Reportar, los Avisos, los Informes y el PDF.
import { PENDIENTES } from './constantes.js';
import { DIA, HORA, ms } from './fechas.js';
import { semaforo } from './tiempos.js';

/**
 * Una etiqueta por urgencia. Las barras (`nivel` de 4) y el nombre permiten reconocerla sin depender del color.
 * `borde`: la franja del grupo y las barras de las gráficas, donde el fondo claro no se vería.
 */
export const URGENCIAS = [
  { codigo: 'muy_urgente', nombre: 'Muy urgente', fondo: '#C1272D', letra: '#FFFFFF', borde: '#C1272D', nivel: 4, uso: 'Hay riesgo o no se puede vender.' },
  { codigo: 'urgente', nombre: 'Urgente', fondo: '#B84E00', letra: '#FFFFFF', borde: '#B84E00', nivel: 3, uso: 'Molesta al cliente, pero se puede usar.' },
  { codigo: 'normal', nombre: 'Normal', fondo: '#FFE9A8', letra: '#4A3800', borde: '#D9A400', nivel: 2, uso: 'Daño menor que no afecta la venta.' },
  { codigo: 'puede_esperar', nombre: 'Puede esperar', fondo: '#E6EBED', letra: '#3E5961', borde: '#87979D', nivel: 1, uso: 'Pintura, mejoras y detalles.' },
];
export const urgencia = (codigo) => URGENCIAS.find((u) => u.codigo === codigo) || URGENCIAS[2];
const ordenDe = (codigo) => { const i = URGENCIAS.findIndex((u) => u.codigo === codigo); return i < 0 ? URGENCIAS.length : i; };

/** Dentro de una misma urgencia: 0 vencido, 1 corriendo, 2 en espera. */
const tramo = (r, s) => (r.estado === 'en_espera' ? 2 : s?.estado === 'vencido' ? 0 : 1);

/** Primero la urgencia; en cada una, lo vencido, luego lo que vence antes y al final lo que está en espera. */
export function compararUrgencia(a, b, ahora = Date.now()) {
  const u = ordenDe(a.prioridad) - ordenDe(b.prioridad);
  if (u) return u;
  const sa = semaforo(a, ahora), sb = semaforo(b, ahora);
  return tramo(a, sa) - tramo(b, sb) || (sa?.vence ?? Infinity) - (sb?.vence ?? Infinity) || a.id - b.id;
}
/** Para quien hace el trabajo: lo que le devolvieron va de primero. */
export const compararTareas = (a, b, ahora = Date.now()) => Number(!!b.devuelto) - Number(!!a.devuelto) || compararUrgencia(a, b, ahora);

/** «9 h», «40 min», «11 días»: una sola unidad, la que se entiende de un vistazo. */
export function tiempoCorto(milis) {
  const t = Math.abs(milis);
  if (t < HORA) return `${Math.max(1, Math.round(t / 60000))} min`;
  if (t < 2 * DIA) return `${Math.floor(t / HORA)} h`;
  return `${Math.floor(t / DIA)} días`;
}

/**
 * El tiempo de un pendiente en palabras: { texto, resaltar }. Solo resalta lo vencido ('vencido') y lo que vence en menos
 * de 24 horas ('pronto'); lo demás va en gris.
 */
export function tiempoEnPalabras(r, ahora = Date.now()) {
  if (!r || r.estado === 'anulado') return null;
  if (r.estado === 'terminado') return { texto: `Terminado hace ${tiempoCorto(ahora - ms(r.terminadoEn))}`, resaltar: null };
  const s = semaforo(r, ahora);
  if (r.estado === 'verificado') return { texto: s?.estado === 'fuera_de_tiempo' ? 'Resuelto tarde' : 'Resuelto a tiempo', resaltar: null };
  if (r.estado === 'en_espera') return { texto: /^repuesto/i.test(r.esperaMotivo || '') ? 'Espera repuesto' : 'En espera', resaltar: null };
  if (s.restante <= 0) return { texto: `Venció hace ${tiempoCorto(s.restante)}`, resaltar: 'vencido' };
  return { texto: `Vence en ${tiempoCorto(s.restante)}`, resaltar: s.restante < DIA ? 'pronto' : null };
}

/** §5.3 Lo que se puede pedir en Filtros además del motel y la urgencia. Lo aplican igual la pantalla y el PDF. */
const enCurso = (r) => PENDIENTES.includes(r.estado);
export const SOLO = {
  sin: { t: 'Sin asignar', si: (r) => enCurso(r) && !r.responsableId },
  vencidos: { t: 'Vencidos', si: (r, ahora) => enCurso(r) && r.estado !== 'en_espera' && semaforo(r, ahora)?.estado === 'vencido' },
  espera: { t: 'En espera', si: (r) => r.estado === 'en_espera' },
  repuesto: { t: 'Esperando repuesto', si: (r) => r.estado === 'en_espera' && /repuesto|material/i.test(r.esperaMotivo || '') },
  fuera: { t: 'Fuera de servicio', si: (r) => !!r.fueraDeServicio },
};
/** `solo`: claves separadas por coma; el pendiente debe cumplirlas todas. */
export const cumpleSolo = (r, solo, ahora = Date.now()) => String(solo || '').split(',').every((k) => !SOLO[k] || SOLO[k].si(r, ahora));

// ---------- Aprobar el arreglo: a quién se le pregunta y cuándo se le recuerda
/** Horas de espera en que se avisa de nuevo: a las 4 se suman Recepción y el Administrador; a las 12 y 24, recordatorio. */
export const HORAS_REVISION = [4, 12, 24];
/** Desde cuándo espera revisión. Un cierre hecho sin señal cuenta desde que llegó, no desde que se hizo. */
export const revisionDesde = (r) => ms(r.recibidoEn ?? r.terminadoEn);
/** Cuántos avisos ya corresponden: 0 (solo quien reportó), 1, 2 o 3. */
export const etapaRevision = (r, ahora = Date.now()) => HORAS_REVISION.filter((h) => ahora - revisionDesde(r) >= h * HORA).length;

/** Cuánto dura «Deshacer» después de Tomar, Iniciar, Reanudar o Terminar, y el margen del servidor por la señal lenta. */
export const SEGUNDOS_DESHACER = 10;
export const MARGEN_DESHACER = 50;
export const ACCIONES_DESHACER = ['tomar', 'iniciar', 'reanudar', 'terminar'];
/** Minutos para deshacer el envío de un reporte que nadie ha tomado. */
export const MINUTOS_DESHACER_ENVIO = 10;

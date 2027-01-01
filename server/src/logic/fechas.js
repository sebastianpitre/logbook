// Fechas en hora de Colombia (America/Bogota, UTC−5 todo el año, sin horario de verano).
export const ZONA = 'America/Bogota';
const DESFASE = 5 * 3600e3;
export const HORA = 3600e3;
export const DIA = 24 * HORA;

export const ms = (v) => (v == null ? null : typeof v === 'number' ? v : new Date(v).getTime());

/** 'AAAA-MM-DD' del instante en Colombia. */
export function fechaBogota(v = Date.now()) {
  return new Date(ms(v) - DESFASE).toISOString().slice(0, 10);
}
export const hoyBogota = () => fechaBogota(Date.now());

/** Inicio del día 'AAAA-MM-DD' (00:00 Colombia) en milisegundos. */
export const inicioDia = (f) => Date.parse(`${f}T00:00:00Z`) + DESFASE;
/** Fin del día (00:00 del día siguiente). */
export const finDia = (f) => inicioDia(f) + DIA;

export const esFechaValida = (f) => /^\d{4}-\d{2}-\d{2}$/.test(f || '') && !Number.isNaN(Date.parse(`${f}T00:00:00Z`)) && new Date(`${f}T00:00:00Z`).toISOString().slice(0, 10) === f;

export function sumarDias(f, n) {
  const d = new Date(`${f}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Suma meses conservando el día (31 de enero + 1 mes = 28 o 29 de febrero). */
export function sumarMeses(f, n) {
  const [a, m, d] = f.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  const na = Math.floor(total / 12), nm = total % 12;
  const ultimo = new Date(Date.UTC(na, nm + 1, 0)).getUTCDate();
  return `${na}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

/** Lunes de la semana de la fecha. */
export function lunesDe(f) {
  const d = new Date(`${f}T00:00:00Z`).getUTCDay();
  return sumarDias(f, d === 0 ? -6 : 1 - d);
}
export const mesDe = (f) => f.slice(0, 7);
export const primeroDeMes = (f) => `${f.slice(0, 7)}-01`;

/** Siguiente fecha de una tarea que se repite cada `n` días, semanas o meses. */
export function siguienteFecha(f, n, unidad) {
  const k = Math.max(1, Number(n) || 1);
  if (unidad === 'meses') return sumarMeses(f, k);
  if (unidad === 'semanas') return sumarDias(f, 7 * k);
  return sumarDias(f, k);
}

const pad = (n) => String(n).padStart(2, '0');

/** dd/mm/aaaa */
export function formatoFecha(v) {
  if (v == null || v === '') return '';
  const f = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fechaBogota(v);
  return `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
}

/** 3:05 p. m. */
export function formatoHora(v) {
  const d = new Date(ms(v) - DESFASE);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${h % 12 || 12}:${pad(m)}\u00a0${h < 12 ? 'a.\u00a0m.' : 'p.\u00a0m.'}`; // sin cortes de línea dentro de la hora
}

/** dd/mm/aaaa 3:05 p. m. */
export const formatoFechaHora = (v) => (v == null ? '' : `${formatoFecha(v)} ${formatoHora(v)}`);

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** «28 dic»: para las tarjetas. */
export const diaMes = (f) => (f ? `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1].slice(0, 3)}` : '');
export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Duración legible: «45 min», «3 h 20 min», «2 d 4 h». */
export function duracion(milis) {
  if (milis == null || Number.isNaN(milis)) return '';
  const neg = milis < 0;
  const t = Math.abs(milis);
  const min = Math.floor(t / 60000);
  let s;
  if (min < 1) s = 'menos de 1 min';
  else if (min < 60) s = `${min} min`;
  else if (min < 24 * 60) { const h = Math.floor(min / 60), m = min % 60; s = m ? `${h} h ${m} min` : `${h} h`; }
  else { const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60); s = h ? `${d} d ${h} h` : `${d} d`; }
  return neg ? `-${s}` : s;
}

/** «hace 5 min», «hace 2 d». */
export const hace = (v, ahora = Date.now()) => `hace ${duracion(ahora - ms(v))}`;

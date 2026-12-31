// Orden de lugares igual en todo el sistema: por motel, habitaciones antes que áreas y en orden numérico (1, 1A, 1B, 2, 2A).
import { quitarTildes } from './busqueda.js';

const partes = (n) => { const m = /^\s*(\d+)\s*(.*)$/.exec(String(n ?? '')); return m ? [Number(m[1]), quitarTildes(m[2])] : [Infinity, quitarTildes(n)]; };
export function compararNombres(a, b) {
  const [na, ta] = partes(a), [nb, tb] = partes(b);
  if (na !== nb) return na < nb ? -1 : 1;
  return ta.localeCompare(tb, 'es', { numeric: true });
}
/** Ubicaciones ({ clase, nombre }) de un mismo motel. */
export const compararLugares = (a, b) => (a.clase === b.clase ? compararNombres(a.nombre, b.nombre) : a.clase === 'habitacion' ? -1 : 1);

/** Quita la sigla o el nombre del motel repetidos en el nombre de la habitación: «HOL 29» → «29». */
export function sinSigla(nombre, unidad) {
  const n = String(nombre ?? '').trim();
  for (const x of [unidad?.sigla, unidad?.nombre].filter(Boolean)) {
    const m = new RegExp(`^${String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s·_-]+(\\S.*)$`, 'i').exec(n);
    if (m) return m[1];
  }
  return n;
}

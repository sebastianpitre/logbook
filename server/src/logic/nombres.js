// §11.6 Un solo nombre para cada cosa: habitaciones sin ceros a la izquierda, marcas sin variantes y las dudas aparte del dato.
import { quitarTildes } from './busqueda.js';

/** «05» → «5», «01A» → «1A», «Hab. 02» → «2». Las habitaciones con nombre propio quedan igual. */
export function nombreHabitacion(nombre) {
  const t = String(nombre ?? '').trim().replace(/\s+/g, ' ');
  const n = t.replace(/^(habitaci[oó]n|hab\.?)\s*#?\s*(?=\d)/i, '');
  return n.replace(/^0+(?=\d)/, '');
}
/** En el nombre de un activo: «Aire hab. 01» → «Aire hab. 1». */
export const sinCeros = (texto) => String(texto ?? '').replace(/\b(habitaci[oó]n|hab\.?)(\s*#?\s*)0+(?=\d)/gi, '$1$2');

/** Lo que identifica una marca: «Comfort-Fresh», «COMFORT FRESH» y «ComfortFresh» son la misma. */
export const claveMarca = (m) => quitarTildes(m).replace(/[^a-z0-9]+/g, '');

/** Cuántas letras hay que cambiar para pasar de una palabra a la otra (hasta `tope`). */
export function distancia(a, b, tope = 3) {
  if (Math.abs(a.length - b.length) >= tope) return tope;
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const n = [i];
    for (let j = 1; j <= b.length; j++) n[j] = Math.min(fila[j] + 1, n[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    fila = n;
  }
  return Math.min(tope, fila[b.length]);
}
/**
 * Marcas que parecen la misma mal escrita («Confortfresh» y «ComfortFresh»), para que una persona decida.
 * lista: [{ nombre, activos }]. Devuelve [[de, a]] con la menos usada primero.
 */
export function marcasParecidas(lista) {
  const l = lista.map((x) => ({ ...x, k: claveMarca(x.nombre) })).filter((x) => x.k.length >= 5);
  const out = [];
  for (let i = 0; i < l.length; i++) {
    for (let j = i + 1; j < l.length; j++) {
      const d = distancia(l[i].k, l[j].k, 3);
      if (d > (Math.min(l[i].k.length, l[j].k.length) >= 8 ? 2 : 1)) continue;
      const [a, b] = l[i].activos <= l[j].activos ? [l[i], l[j]] : [l[j], l[i]];
      out.push([a.nombre, b.nombre]);
    }
  }
  return out;
}

const DUDA = /dud(a|os)|verificar|confirmar|ilegible|borros|no se (lee|ve|alcanza)|poco clar|aproximad|parcial|incomplet[ao]/i;
/**
 * Separa del dato las notas como «lectura dudosa». Devuelve { valor, duda }.
 * «MZ0245 (lectura dudosa)» → MZ0245 y «lectura dudosa»; «12AB45?» → 12AB45 y «lectura dudosa»; «ilegible» → sin dato.
 */
export function separarDuda(texto) {
  let t = String(texto ?? '').trim();
  if (!t) return { valor: null, duda: null };
  const dudas = [];
  t = t.replace(/[([]([^)\]]*)[)\]]/g, (m, x) => { if (!DUDA.test(x) && x.trim() !== '?') return m; dudas.push(x.trim() === '?' ? 'lectura dudosa' : x.trim()); return ' '; });
  const partes = t.split(/\s*[,;·|]\s*|\s+[-–—]+\s+/);
  const buenas = partes.filter((p) => { if (!DUDA.test(p)) return true; dudas.push(p.trim()); return false; });
  if (buenas.length !== partes.length) t = buenas.join(' ');
  if (/\?/.test(t)) { t = t.replace(/\s*\?+/g, ''); if (!dudas.length) dudas.push('lectura dudosa'); }
  t = t.replace(/\s+/g, ' ').replace(/[\s,;·|–—-]+$/, '').trim();
  return dudas.length ? { valor: t || null, duda: [...new Set(dudas)].join(', ').slice(0, 200) } : { valor: String(texto).trim(), duda: null };
}
/** Une la duda de cada campo a lo que ya había por confirmar, sin repetir. */
export function juntarDudas(actual, dudas) {
  const l = String(actual || '').split(' · ').map((x) => x.trim()).filter(Boolean);
  for (const [campo, d] of dudas) if (d) { const x = `${campo}: ${d}`; if (!l.includes(x)) l.push(x); }
  return l.join(' · ').slice(0, 300) || null;
}

// Rutinas: el trabajo repetitivo (piscinas, plantas, filtros…) va aparte de los daños, con su numeración y su lista de verificación.
import { quitarTildes } from './busqueda.js';
import { siguienteFecha, sumarDias } from './fechas.js';

export const ESTADOS_RUTINA = ['pendiente', 'hecha', 'no_realizada'];
export const NOMBRE_ESTADO_RUTINA = { pendiente: 'Por hacer', hecha: 'Hecha', no_realizada: 'No realizada' };
export const codigoRutina = (sigla, n) => `RUT-${sigla}-${String(n).padStart(4, '0')}`;

/** Lista de verificación de las piscinas (cloro, pH, nivel, limpieza y foto). */
export const LISTA_PISCINA = [
  { clave: 'cloro', texto: 'Cloro', tipo: 'numero', unidad: 'ppm' },
  { clave: 'ph', texto: 'pH', tipo: 'numero', unidad: '' },
  { clave: 'nivel', texto: 'Nivel del agua', tipo: 'si' },
  { clave: 'limpieza', texto: 'Limpieza', tipo: 'si' },
  { clave: 'foto', texto: 'Foto', tipo: 'foto' },
];
const LISTA_GENERAL = [{ clave: 'realizada', texto: 'Trabajo realizado', tipo: 'si' }];

/** Lista de una rutina: la propia o, si no tiene, la que corresponde por el nombre. */
export function listaDe(titulo, propia) {
  if (Array.isArray(propia) && propia.length) return propia;
  return /piscina/.test(quitarTildes(titulo)) ? LISTA_PISCINA : LISTA_GENERAL;
}
/** Limpia una lista escrita por la persona. */
export function limpiarLista(l) {
  if (!Array.isArray(l)) return null;
  const vistas = new Set();
  const out = l.map((x, i) => {
    const texto = String(x?.texto || '').trim().slice(0, 80);
    let clave = String(x?.clave || quitarTildes(texto).replace(/[^a-z0-9]+/g, '_').slice(0, 30) || `p${i + 1}`);
    while (vistas.has(clave)) clave += '_';
    vistas.add(clave);
    return { clave, texto, tipo: ['si', 'numero', 'foto'].includes(x?.tipo) ? x.tipo : 'si', ...(x?.unidad ? { unidad: String(x.unidad).trim().slice(0, 12) } : {}) };
  }).filter((x) => x.texto).slice(0, 15);
  return out.length ? out : null;
}

/** Último día en que se puede hacer: el día anterior a la siguiente (una rutina diaria vence el mismo día). */
export const hastaDe = (fecha, cada, unidadTiempo) => sumarDias(siguienteFecha(fecha, cada, unidadTiempo), -1);

/**
 * Revisa el cierre: todos los puntos marcados, los números escritos y la foto tomada.
 * respuestas: { [clave]: true | false | número }. «false» (no quedó bien) pide escribir una observación.
 */
export function validarCierre(lista, respuestas = {}, fotos = [], observaciones = '') {
  const out = [];
  let hayMalo = false;
  for (const p of lista) {
    const v = respuestas?.[p.clave];
    if (p.tipo === 'foto') {
      if (!fotos.length) return { error: 'Tome la foto para cerrar la rutina.' };
      out.push({ ...p, valor: fotos.length });
    } else if (p.tipo === 'numero') {
      const n = typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(',', '.') || NaN);
      if (!Number.isFinite(n) || n < 0 || n > 1e6) return { error: `Escriba el valor de ${p.texto}.` };
      out.push({ ...p, valor: n });
    } else {
      if (typeof v !== 'boolean') return { error: `Marque «${p.texto}».` };
      if (!v) hayMalo = true;
      out.push({ ...p, valor: v });
    }
  }
  if (hayMalo && String(observaciones || '').trim().length < 3) return { error: 'Escriba qué no quedó bien (o repórtelo como daño).' };
  return { lista: out };
}

/** Cumplimiento de las rutinas de un periodo (las que siguen por hacer no cuentan todavía). */
export function cumplimientoRutinas(filas) {
  const calc = (l) => {
    const hechas = l.filter((x) => x.estado === 'hecha').length, no = l.filter((x) => x.estado === 'no_realizada').length;
    return { hechas, noRealizadas: no, porHacer: l.length - hechas - no, pct: hechas + no ? Math.round((1000 * hechas) / (hechas + no)) / 10 : null };
  };
  const grupos = new Map();
  for (const f of filas) { const k = `${f.unidadId}|${f.ubicacionId}|${f.titulo}`; grupos.set(k, [...(grupos.get(k) || []), f]); }
  return { ...calc(filas), total: filas.length,
    detalle: [...grupos.values()].map((l) => ({ titulo: l[0].titulo, unidad: l[0].unidad, unidadId: l[0].unidadId, ubicacion: l[0].ubicacion, ...calc(l) }))
      .sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || String(a.titulo).localeCompare(String(b.titulo), 'es')) };
}

// Color de cada motel y nombres cortos para mostrarlo siempre igual. Lo usan el servidor (PDF, avisos) y la web.
import { quitarTildes } from './busqueda.js';

/**
 * Colores permitidos. No hay rojo, naranja, amarillo ni verde vivo: esos ya significan prioridad y estado.
 * `claro` es la versión para el tema oscuro.
 */
export const COLORES_UNIDAD = [
  { color: '#6D4AE0', claro: '#B7A4FA', nombre: 'Violeta', motel: /aladdin|aladino/ },
  { color: '#1F66D6', claro: '#8DB8F7', nombre: 'Azul', motel: /avenida/ },
  { color: '#0B7A8C', claro: '#6FCBD9', nombre: 'Turquesa', motel: /capri/ },
  { color: '#8A5A2B', claro: '#D9AE82', nombre: 'Café', motel: /doral/ },
  { color: '#B8327F', claro: '#F093C6', nombre: 'Magenta', motel: /hollywood/ },
  { color: '#4A5A1E', claro: '#B4C67E', nombre: 'Oliva', motel: /luna roja/ },
  { color: '#4B5B70', claro: '#A9B8CC', nombre: 'Pizarra' },
  { color: '#2F3E9E', claro: '#A3AEF2', nombre: 'Índigo' },
  { color: '#7A2E72', claro: '#D79BD0', nombre: 'Ciruela' },
  { color: '#1E4A63', claro: '#8FBCD6', nombre: 'Azul noche' },
  { color: '#5B4636', claro: '#C4AC98', nombre: 'Tabaco' },
  { color: '#3D3D45', claro: '#BDBDC9', nombre: 'Grafito' },
];
export const colorUnidadValido = (c) => COLORES_UNIDAD.some((x) => x.color === String(c || '').toUpperCase());
/** Versión clara del color, para el tema oscuro. */
export const colorClaro = (c) => COLORES_UNIDAD.find((x) => x.color === String(c || '').toUpperCase())?.claro || '#A9B8CC';

/** Color para una unidad que todavía no tiene: el suyo por nombre o el primero que nadie esté usando. */
export function colorInicial(nombre, usados = []) {
  const n = quitarTildes(nombre);
  const propio = COLORES_UNIDAD.find((x) => x.motel?.test(n));
  if (propio) return propio.color;
  const libres = [...COLORES_UNIDAD.filter((x) => !x.motel), ...COLORES_UNIDAD.filter((x) => x.motel)];
  return (libres.find((x) => !usados.includes(x.color)) || libres[usados.length % libres.length]).color;
}

/** «Hab. 29» o «Lavandería». Acepta la forma de la web y la de la base. */
export const lugarCorto = (r) => ((r.ubicacionClase ?? r.ubicacion_clase ?? r.clase) === 'habitacion' ? `Hab. ${r.ubicacion ?? r.nombre}` : r.ubicacion ?? r.nombre ?? '');

/** Título de un aviso: primero el motel, luego el lugar y el daño: «HOLLYWOOD · Hab. 29 · Fuga en el lavamanos». */
export const tituloAviso = (r) => [String(r.unidad || '').toUpperCase(), lugarCorto(r), r.titulo].filter(Boolean).join(' · ');

/**
 * Quién reportó, sin repetir: «Jenny · Recepción» y no «Recepción Hollywood Jenny (Recepcion Hollywood)».
 * `cuenta`: nombre de la cuenta compartida; `rol`: nombre del rol.
 */
export function personaCorta(nombre, cuenta, rol) {
  let n = String(nombre || '').trim().replace(/\s+/g, ' ');
  if (cuenta) {
    const a = quitarTildes(n), b = quitarTildes(cuenta).replace(/\s+/g, ' ');
    if (a !== b && a.startsWith(`${b} `)) n = n.slice(b.length).trim();
    else if (a !== b && a.endsWith(` ${b}`)) n = n.slice(0, n.length - b.length).trim();
  }
  n = n.replace(/^[\s·,.-]+|[\s·,-]+$/g, '');
  if (!n) return cuenta || null;
  return rol && quitarTildes(n) !== quitarTildes(rol) ? `${n} · ${rol}` : n;
}

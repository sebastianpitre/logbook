// Búsqueda sin tildes ni mayúsculas, con varias palabras en cualquier orden. La misma regla en el servidor (SQL) y en la web.

/** Minúsculas y sin tildes (la ñ cuenta como n). */
export const quitarTildes = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// Palabras que la gente usa para lo mismo
const SINONIMOS = [
  ['tv', 'televisor', 'television', 'tele'],
  ['aire', 'ac', 'aa'],
  ['hab', 'habitacion', 'habitaciones', 'cuarto', 'pieza'],
  ['bombillo', 'bombilla', 'foco'],
  ['nevera', 'minibar', 'refrigerador'],
];
const HAB = SINONIMOS[2];
const singular = (p) => (p.length > 4 && p.endsWith('es') && !/[aeiou]es$/.test(p) ? p.slice(0, -2) : p.length > 3 && p.endsWith('s') ? p.slice(0, -1) : p);

/**
 * Convierte lo escrito en condiciones: cada una es una expresión regular (en texto) que debe cumplirse.
 * «hab 29» exige la habitación 29; «1b» exige la palabra completa; las letras sirven por el comienzo de la palabra
 * y, desde 4 letras, en cualquier parte.
 */
export function condiciones(consulta) {
  const palabras = quitarTildes(consulta).slice(0, 80).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8);
  const out = [];
  for (let i = 0; i < palabras.length; i++) {
    const p = palabras[i];
    if (HAB.includes(p) && /^\d/.test(palabras[i + 1] || '')) {
      out.push(`(^|[^a-z0-9])habitacion 0*${palabras[++i].replace(/^0+(?=\d)/, '')}([^a-z0-9]|$)`);
    } else if (/^\d+[a-z]?$/.test(p)) out.push(`(^|[^a-z0-9])0*${p.replace(/^0+(?=\d)/, '')}([^a-z0-9]|$)`);
    else {
      const s = singular(p);
      const grupo = SINONIMOS.find((g) => g.includes(p) || g.includes(s) || g.some((x) => s.length >= 4 && x.startsWith(s)));
      // Los sinónimos cortos («ac», «tv») solo cuentan como palabra completa: si no, «tv» encontraría cualquier cosa
      const opciones = [...new Set([s, ...(grupo || [])])].map((x) => (x === s ? (x.length >= 4 ? x : `(^|[^a-z0-9])${x}`) : x.length >= 4 ? `(^|[^a-z0-9])${x}` : `(^|[^a-z0-9])${x}([^a-z0-9]|$)`));
      out.push(opciones.length > 1 ? `(${opciones.join('|')})` : opciones[0]);
    }
  }
  return out;
}

/**
 * ¿Lo escrito nombra esta clase? «television» y «tv 1b» nombran la clase TV, no «Mueble para TV»: sirve para mostrar
 * primero los televisores y después lo demás que también dice «TV».
 */
export function nombraClase(consulta) {
  const exp = condiciones(consulta).filter((c) => !/\d/.test(c.replace(/a-z0-9/g, '').replace(/0\*/g, ''))).map((c) => new RegExp(c));
  return (clase) => { const t = quitarTildes(clase); return !!t && exp.some((e) => e.exec(t)?.index === 0); };
}

/** Texto donde se busca: partes sin tildes separadas por « | ». Las habitaciones van como «habitacion 29». */
export const textoBusqueda = (...partes) => partes.flat().filter((x) => x != null && x !== '').map(quitarTildes).join(' | ');
export const textoLugar = (clase, nombre) => (clase === 'habitacion' ? `habitacion ${nombre}` : nombre);

/** ¿El texto (ya pasado por textoBusqueda) cumple lo escrito? Sin nada escrito, todo cumple. */
export function buscador(consulta) {
  const exp = condiciones(consulta).map((c) => new RegExp(c));
  return (texto) => exp.every((e) => e.test(texto));
}

/** Expresión SQL equivalente a textoBusqueda para columnas dadas. */
export const SQL_TEXTO = (columnas) => `translate(lower(concat_ws(' | ', ${columnas.join(', ')})), 'áéíóúüñàèìòùâêîôûäëïö', 'aeiouunaeiouaeiouaeio')`;
export const SQL_LUGAR = (alias) => `case when ${alias}.clase = 'habitacion' then 'habitacion ' || ${alias}.nombre else ${alias}.nombre end`;

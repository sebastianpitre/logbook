// Lógica pura de la sección 7 (WhatsApp, Alfil, venta perdida). Sin base de datos: se prueba con Vitest.

/**
 * Número para WhatsApp en formato internacional sin «+» (lo que pide la API de Meta).
 * Celular colombiano de 10 dígitos (3xx…) → 57 + número. Con indicativo (+57…, +1…) se respeta.
 */
export function telefonoWhatsapp(t) {
  const crudo = String(t || '').trim();
  const d = crudo.replace(/\D/g, '');
  if (/^3\d{9}$/.test(d)) return `57${d}`;
  if (/^573\d{9}$/.test(d)) return d;
  if (crudo.startsWith('+') && /^[1-9]\d{7,14}$/.test(d)) return d;
  return null;
}

/** Nombre para comparar personas entre sistemas: sin tildes, minúsculas y espacios simples. */
export const normalizarNombre = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const soloDigitos = (s) => String(s || '').replace(/\D/g, '');

/**
 * Cruza los usuarios de Logbook con los turnos de trabajo de Alfil (7.6).
 * Coincide primero por cédula y, si el usuario no tiene cédula, por nombre completo normalizado.
 * turnos: [{ cedula, nombre, motel, turno, inicio, fin }]. Devuelve Map(usuarioId → turno).
 */
export function cruzarTurnos(usuarios, turnos) {
  const porCedula = new Map(), porNombre = new Map();
  for (const t of turnos || []) {
    if (soloDigitos(t.cedula)) porCedula.set(soloDigitos(t.cedula), t);
    if (normalizarNombre(t.nombre)) porNombre.set(normalizarNombre(t.nombre), t);
  }
  const out = new Map();
  for (const u of usuarios) {
    const t = (soloDigitos(u.cedula) && porCedula.get(soloDigitos(u.cedula))) || porNombre.get(normalizarNombre(u.nombre));
    if (t) out.set(u.id, t);
  }
  return out;
}

/** Ordena responsables: primero los que están de turno, luego el orden que traían. */
export function ordenarPorTurno(lista) {
  return lista.map((x, i) => [x, i]).sort((a, b) => (b[0].enTurno ? 1 : 0) - (a[0].enTurno ? 1 : 0) || a[1] - b[1]).map(([x]) => x);
}

/** Texto corto del turno para mostrar junto al nombre: «De turno · Mañana 6:00–14:00». */
export function textoTurno(t) {
  if (!t) return null;
  const h = (x) => (x ? String(x).slice(0, 5).replace(/^0/, '') : '');
  return `De turno · ${t.turno || 'Turno'}${t.inicio ? ` ${h(t.inicio)}–${h(t.fin)}` : ''}`;
}

/** ¿El turno está corriendo a esta hora ('HH:MM' en Colombia)? Sin horas registradas vale todo el día; puede pasar de medianoche. */
export function enTurnoAhora(t, hora) {
  const i = /^\d{1,2}:\d{2}/.exec(t?.inicio || '')?.[0].padStart(5, '0'), f = /^\d{1,2}:\d{2}/.exec(t?.fin || '')?.[0].padStart(5, '0');
  if (!t) return false;
  if (!i || !f || i === f) return true;
  return i < f ? hora >= i && hora < f : hora >= i || hora < f;
}

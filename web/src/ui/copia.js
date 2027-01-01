// §13 Lo último que se vio en una lista, guardado en este equipo: al abrir se muestra enseguida y se actualiza por detrás.
// Es de una sola persona: se borra al salir, al vencerse la sesión o si entra otra.
const PREFIJO = 'logbook:copia:';
const TOPE = 700_000; // ~700 mil letras: lo que pesa más no se guarda
const DIAS = 7;

/** `k`: la consulta exacta. Devuelve { d, t } o null. */
export function leerCopia(usuarioId, pantalla, k) {
  try {
    const x = JSON.parse(localStorage.getItem(PREFIJO + pantalla));
    return x && x.u === usuarioId && x.k === k && Date.now() - x.t < DIAS * 864e5 ? x : null;
  } catch { return null; }
}
export function guardarCopia(usuarioId, pantalla, k, d) {
  // Cuando el equipo esté libre: guardar no puede demorar lo que se está viendo
  const f = () => { try { const s = JSON.stringify({ u: usuarioId, k, t: Date.now(), d }); if (s.length < TOPE) localStorage.setItem(PREFIJO + pantalla, s); } catch { /* sin espacio */ } };
  if (window.requestIdleCallback) window.requestIdleCallback(f, { timeout: 2000 }); else setTimeout(f, 200);
}
export function borrarCopias() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIJO)) localStorage.removeItem(k); } catch { /* sin almacenamiento */ }
  try { window.caches?.delete('logbook-fotos').catch(() => {}); } catch { /* sin caché */ }
}

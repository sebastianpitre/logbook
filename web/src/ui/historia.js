// §16.4 «Atrás» del celular o del navegador: con una ventana o un formulario abierto, solo cierra eso.
// Mientras haya algo abierto se agrega una entrada al historial; al cerrarlo se quita. También guarda por dónde iba cada lista.
const pila = [];
let volviendo = false;
let programado = null;
let espera = [];

const soltar = () => { const l = espera; espera = []; setTimeout(() => l.forEach((f) => f()), 0); };
function ajustar() {
  clearTimeout(programado);
  programado = setTimeout(() => {
    if (volviendo) return;
    const enCapa = !!window.history.state?.capa;
    if (pila.length && !enCapa) window.history.pushState({ ...window.history.state, capa: true }, '');
    else if (!pila.length && enCapa) { volviendo = true; window.history.back(); } else if (!pila.length) soltar();
  }, 0);
}

let bloqueos = 0;
/**
 * La página de atrás no se desplaza mientras haya una ficha o un formulario encima: queda una sola barra. Se cuentan, porque
 * no siempre se cierran en el orden en que se abrieron (el buscador se cierra después de abrir la ficha). Devuelve cómo soltarla.
 */
export function bloquearPagina() {
  bloqueos += 1;
  document.documentElement.classList.add('pagina-quieta');
  let suelta = false;
  return () => { if (suelta) return; suelta = true; bloqueos -= 1; if (!bloqueos) document.documentElement.classList.remove('pagina-quieta'); };
}

/** Registra algo abierto. `cerrar` es lo que hace «Atrás». Devuelve la función para quitarlo. */
export function abrirCapa(cerrar) {
  const c = { cerrar };
  pila.push(c);
  ajustar();
  return () => { const i = pila.indexOf(c); if (i >= 0) pila.splice(i, 1); ajustar(); };
}
export const hayCapa = () => pila.length > 0;
/** Cierra todo lo que esté abierto (por ejemplo, antes de ir a otra pantalla desde un formulario). */
export const cerrarCapas = () => [...pila].reverse().forEach((c) => c.cerrar(true));
/** Hace algo con la dirección cuando ya no quede nada abierto (enseguida, si no hay nada). */
export function alLiberar(fn) {
  if (!pila.length && !volviendo && !window.history.state?.capa) fn();
  else { espera.push(fn); ajustar(); }
}

// ---------- Lugar de cada página (para volver a la misma altura)
const alturas = new Map();
const claveActual = () => window.history.state?.key || 'inicio';
let parar = null;
export function recordarAltura(clave) { return alturas.get(clave === 'default' ? 'inicio' : clave) || 0; }
/** Vuelve a la altura guardada; espera a que la lista cargue. Si la persona ya se está moviendo, no la interrumpe. */
export function volverA(y) {
  parar?.();
  if (!y) return;
  const fin = Date.now() + 4000;
  let vivo = true;
  parar = () => { vivo = false; window.removeEventListener('wheel', parar); window.removeEventListener('touchstart', parar); };
  window.addEventListener('wheel', parar, { passive: true }); window.addEventListener('touchstart', parar, { passive: true });
  const paso = () => {
    if (!vivo) return;
    if (document.documentElement.scrollHeight >= y + window.innerHeight - 4 || Date.now() > fin) { window.scrollTo(0, y); parar(); } else requestAnimationFrame(paso);
  };
  paso();
}

if (typeof window !== 'undefined') {
  window.history.scrollRestoration = 'manual';
  window.addEventListener('scroll', () => { alturas.set(claveActual(), window.scrollY); }, { passive: true });
  window.addEventListener('popstate', () => {
    if (volviendo) { volviendo = false; soltar(); ajustar(); return; }
    const enCapa = !!window.history.state?.capa;
    // Entrada que quedó de un formulario ya cerrado: se salta, para que baste un solo «Atrás»
    if (enCapa && !pila.length) { volviendo = true; window.history.back(); return; }
    // §3.4 Al fondo del historial: avisa y espera otro «Atrás». Si no llega, vuelve a su sitio
    if (!enCapa && !pila.length && window.history.state?.salida) {
      window.dispatchEvent(new CustomEvent('logbook:salir'));
      setTimeout(() => { if (window.history.state?.salida && !pila.length) window.history.forward(); }, 2500);
      return;
    }
    if (!enCapa && pila.length) { pila[pila.length - 1].cerrar(); ajustar(); }
  });
}

/** §3.4 App instalada: «Atrás» en la primera pantalla no saca de una vez. Se llama al arrancar, antes del enrutador. */
export function protegerSalida() {
  const app = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  const e = window.history.state;
  if (!app || e?.idx > 0 || e?.protegida || e?.salida) return;
  const base = { ...e, idx: 0, key: e?.key || 'inicio', capa: undefined };
  window.history.replaceState({ ...base, salida: true }, '');
  window.history.pushState({ ...base, protegida: true }, '');
}

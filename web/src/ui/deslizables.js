// 13.2 / 13.4 / 13.5 Filas horizontales que se deslizan (pestañas, filtros, segmentados): si algo queda oculto a un lado,
// se difumina ese borde; al tocar una opción se desliza hasta verla completa, y al abrir la página se muestra la activa.
const SELECTOR = '.chips, .segmentado, .pestanas, .barra-filtros-desliza';
const ACTIVA = '[aria-pressed="true"], [aria-selected="true"], [aria-checked="true"], .activo';

function medir(el) {
  const hay = el.scrollWidth - el.clientWidth > 2;
  el.classList.toggle('sombra-izq', hay && el.scrollLeft > 2);
  el.classList.toggle('sombra-der', hay && el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
}

function mostrarActiva(el) {
  if (el.dataset.vistaActiva) return;
  const a = el.querySelector(ACTIVA);
  if (!a || el.scrollWidth <= el.clientWidth) return;
  el.dataset.vistaActiva = '1';
  el.scrollLeft = Math.max(0, a.offsetLeft - el.clientWidth / 2 + a.offsetWidth / 2);
}

let pendiente = false;
function revisar() {
  if (pendiente) return;
  pendiente = true;
  requestAnimationFrame(() => {
    pendiente = false;
    document.querySelectorAll(SELECTOR).forEach((el) => { mostrarActiva(el); medir(el); });
  });
}

export function iniciarDeslizables() {
  if (typeof document === 'undefined') return;
  document.addEventListener('scroll', (e) => { if (e.target instanceof Element && e.target.matches(SELECTOR)) medir(e.target); }, true);
  document.addEventListener('click', (e) => {
    const op = e.target instanceof Element && e.target.closest('button, a');
    const fila = op && op.parentElement?.closest(SELECTOR);
    if (fila && fila.scrollWidth > fila.clientWidth) op.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
  });
  window.addEventListener('resize', revisar);
  new MutationObserver(revisar).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'class'] });
  revisar();
}

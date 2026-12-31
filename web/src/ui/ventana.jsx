// §16.2 La ficha (activo, pendiente, habitación o herramienta) se abre en una ventana sobre la lista, que no se vuelve a cargar.
// Cada ficha conserva su propia dirección: compartida o leída de un QR se abre como página completa.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { alLiberar, cerrarCapas, hayCapa } from './historia.js';

const Ctx = createContext(null);
export const useVentana = () => useContext(Ctx);

/** Devuelve abrir(ruta, serie): `serie` son las rutas de la lista filtrada, para «Anterior» y «Siguiente». */
export function useAbrir() {
  const nav = useNavigate();
  const loc = useLocation();
  return useCallback((ruta, serie = null) => {
    const e = loc.state || {};
    const fondo = e.fondo || { pathname: loc.pathname, search: loc.search, hash: loc.hash, key: loc.key };
    cerrarCapas();
    alLiberar(() => nav(ruta, { state: { fondo, prof: (e.fondo ? e.prof || 1 : 0) + 1, serie: serie?.length > 1 ? serie : null } }));
  }, [nav, loc]);
}

/** Enlace que abre la ficha en ventana. Con Ctrl, clic central o «abrir en otra pestaña» se comporta como un enlace normal. */
export function Enlace({ to, serie, onClick, children, ...resto }) {
  const abrir = useAbrir();
  return (
    <Link to={to} data-ir={to} {...resto} onClick={(e) => {
      onClick?.(e);
      e.stopPropagation();
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      abrir(to, serie);
    }}>{children}</Link>
  );
}

/** Marca un momento la fila que se acababa de ver. */
function senalar(ruta) {
  const el = [...document.querySelectorAll(`[data-ir="${CSS.escape(ruta)}"]`)].find((x) => x.offsetParent !== null);
  if (!el) return;
  const fila = el.closest('tr') || el;
  fila.scrollIntoView({ block: 'nearest' });
  fila.classList.add('visto');
  setTimeout(() => fila.classList.remove('visto'), 2500);
}

export function Ventana({ children }) {
  const nav = useNavigate();
  const loc = useLocation();
  const ref = useRef(null);
  const { prof = 1, serie = null } = loc.state || {};
  const actual = useRef({});
  const cerrar = useCallback(() => nav(-(actual.current.prof || 1)), [nav]);
  // La fila que se señala al volver es la última vista de la lista (no un enlace abierto desde la ficha)
  if (prof === 1) actual.current.ruta = loc.pathname;
  actual.current.prof = prof;
  useEffect(() => {
    const previo = document.body.style.overflow;
    const foco = document.activeElement;
    const datos = actual.current;
    document.body.style.overflow = 'hidden';
    const tecla = (e) => { if (e.key === 'Escape' && !hayCapa() && !document.querySelector('.visor')) { e.stopPropagation(); cerrar(); } };
    window.addEventListener('keydown', tecla, true);
    return () => {
      window.removeEventListener('keydown', tecla, true);
      document.body.style.overflow = previo;
      foco?.focus?.({ preventScroll: true });
      setTimeout(() => senalar(datos.ruta), 30);
    };
  }, [cerrar]);
  useEffect(() => { ref.current?.scrollTo?.(0, 0); ref.current?.focus({ preventScroll: true }); }, [loc.pathname]);
  const i = serie ? serie.indexOf(loc.pathname) : -1;
  const ir = useCallback((d) => nav(serie[i + d], { replace: true, state: loc.state }), [nav, serie, i, loc.state]);
  const valor = useMemo(() => ({ cerrar, volver: prof > 1 ? () => nav(-1) : null, i, total: serie?.length || 0,
    anterior: i > 0 ? () => ir(-1) : null, siguiente: i >= 0 && i < serie.length - 1 ? () => ir(1) : null }), [cerrar, prof, nav, i, serie, ir]);
  return (
    <div className="velo-ventana" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <div className="ventana" role="dialog" aria-modal="true" aria-label="Ficha" ref={ref} tabIndex={-1}>
        <Ctx.Provider value={valor}>{children}</Ctx.Provider>
      </div>
    </div>
  );
}

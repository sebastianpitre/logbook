// §16.4 Borrador de un formulario: lo escrito no se pierde si se cierra por error o se va la app.
import { useCallback, useEffect, useRef } from 'react';
import { leerLocal, guardarLocal, useApp } from '../estado.jsx';

/** leer(): lo guardado (menos de 7 días; con `siempre`, tenga la edad que tenga) · guardar(datos) · borrar(). Uno por persona y formulario. */
export function useBorrador(nombre, siempre = false) {
  const { usuario } = useApp();
  const clave = `logbook:borrador:${nombre}:${usuario?.id}`;
  const espera = useRef(null);
  const leer = useCallback(() => { const b = leerLocal(clave); return b && (siempre || Date.now() - b.t < 7 * 864e5) ? b.d : null; }, [clave, siempre]);
  const ultimo = useRef(null);
  const escribir = useCallback(() => { clearTimeout(espera.current); if (ultimo.current) guardarLocal(clave, { t: Date.now(), d: ultimo.current }); ultimo.current = null; }, [clave]);
  const guardar = useCallback((d) => { ultimo.current = d; clearTimeout(espera.current); espera.current = setTimeout(escribir, 300); }, [escribir]);
  // Si entra una llamada o se cierra la app, lo último alcanza a quedar guardado
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'hidden') escribir(); };
    document.addEventListener('visibilitychange', f); window.addEventListener('pagehide', escribir);
    return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('pagehide', escribir); escribir(); };
  }, [escribir]);
  const borrar = useCallback(() => { clearTimeout(espera.current); ultimo.current = null; try { localStorage.removeItem(clave); } catch { /* sin almacenamiento */ } }, [clave]);
  return { leer, guardar, borrar };
}

/** Deja un borrador desde otra pantalla. Si ya hay uno, no lo toca y devuelve false. */
export function dejarBorrador(usuarioId, nombre, d) {
  const clave = `logbook:borrador:${nombre}:${usuarioId}`;
  if (leerLocal(clave)) return false;
  guardarLocal(clave, { t: Date.now(), d });
  return true;
}

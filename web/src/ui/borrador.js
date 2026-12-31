// §16.4 Borrador de un formulario: lo escrito no se pierde si se cierra por error o se va la app.
import { useCallback, useRef } from 'react';
import { leerLocal, guardarLocal, useApp } from '../estado.jsx';

/** leer(): lo guardado (menos de 7 días) · guardar(datos) · borrar(). Uno por persona y formulario. */
export function useBorrador(nombre) {
  const { usuario } = useApp();
  const clave = `logbook:borrador:${nombre}:${usuario?.id}`;
  const espera = useRef(null);
  const leer = useCallback(() => { const b = leerLocal(clave); return b && Date.now() - b.t < 7 * 864e5 ? b.d : null; }, [clave]);
  const guardar = useCallback((d) => { clearTimeout(espera.current); espera.current = setTimeout(() => guardarLocal(clave, { t: Date.now(), d }), 300); }, [clave]);
  const borrar = useCallback(() => { clearTimeout(espera.current); try { localStorage.removeItem(clave); } catch { /* sin almacenamiento */ } }, [clave]);
  return { leer, guardar, borrar };
}

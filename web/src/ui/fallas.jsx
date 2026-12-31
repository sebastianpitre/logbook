// §13 Registro de errores: lo que se rompe en la pantalla queda anotado en Logbook (lo ve el Superadministrador), sin datos escritos por la persona.
import { Component } from 'react';
import { ErrorApi, api } from '../api.js';

const vistos = new Set();
const RUIDO = /ResizeObserver|Script error|AbortError|The play\(\) request|extension:\/\//i;
// Una versión nueva cambió el nombre de los archivos: no es una falla, se recarga una vez
const VIEJA = /dynamically imported module|Importing a module script failed|error loading dynamically|Unable to preload CSS/i;

export function reportarFalla(e) {
  const mensaje = String(e?.message || e || '').slice(0, 1000);
  if (!mensaje || e instanceof ErrorApi || e?.name === 'AbortError' || RUIDO.test(`${mensaje} ${e?.stack || ''}`) || VIEJA.test(mensaje)) return;
  if (import.meta.env.DEV || vistos.has(mensaje) || vistos.size >= 5 || !navigator.onLine) return;
  vistos.add(mensaje);
  api.post('/api/errores', { mensaje, pila: e?.stack ? String(e.stack).slice(0, 6000) : null, pantalla: location.pathname, version: import.meta.env.VITE_VERSION || null }).catch(() => {});
}
/** Recarga para traer la versión nueva. Máximo una vez por minuto, y nunca sin señal. */
function recargar() {
  try {
    if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem('logbook:recarga') || 0) < 60000) return false;
    sessionStorage.setItem('logbook:recarga', String(Date.now()));
  } catch { return false; }
  location.reload();
  return true;
}
export function vigilarFallas() {
  window.addEventListener('error', (e) => { if (e.error || e.message) reportarFalla(e.error || e.message); });
  window.addEventListener('unhandledrejection', (e) => reportarFalla(e.reason));
}

export class Fallas extends Component {
  state = { e: null };
  static getDerivedStateFromError(e) { return { e }; }
  componentDidCatch(e) { if (VIEJA.test(e?.message || '')) recargar(); else reportarFalla(e); }
  render() {
    if (!this.state.e) return this.props.children;
    const sinSenal = VIEJA.test(this.state.e.message || '');
    return (
      <div className="contenido"><div className="panel panel-cuerpo pila" role="alert">
        <h2>{sinSenal ? 'Esta pantalla no se pudo descargar' : 'Algo falló en esta pantalla'}</h2>
        <p>{sinSenal ? 'Revise la señal e intente de nuevo.' : 'El error quedó anotado. Lo que ya estaba guardado no se pierde.'}</p>
        <div className="fila envolver"><button className="btn btn-primario" onClick={() => location.reload()}>Recargar</button><button className="btn" onClick={() => location.assign('/')}>Ir al inicio</button></div>
      </div></div>
    );
  }
}

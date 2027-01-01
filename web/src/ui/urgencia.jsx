// §5.1 La urgencia a simple vista: la misma etiqueta con barras y nombre en todas las pantallas, y el tiempo en palabras.
import { useApp } from '../estado.jsx';
import Icon from './Icon.jsx';
import { tiempoEnPalabras, urgencia } from '@logica/urgencia.js';

/** Barras de 1 a 4: se reconoce sin depender del color. */
const Barras = ({ nivel }) => <span className="barras-urgencia" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} className={n <= nivel ? 'si' : ''} />)}</span>;
export const estiloUrgencia = (codigo) => { const u = urgencia(codigo); return { '--uf': u.fondo, '--ul': u.letra, '--ub': u.borde }; };

export function EtiquetaUrgencia({ codigo, className = '' }) {
  const { prioridad } = useApp();
  const u = urgencia(codigo);
  return <span className={`urgencia ${className}`} style={estiloUrgencia(codigo)}><Barras nivel={u.nivel} /><span className="nombre-urgencia">{prioridad(codigo)?.nombre || u.nombre}</span></span>;
}

/** «Vence en 22 h», «Venció hace 3 h», «Repuesto: venció 28 dic». Solo se resalta lo que vence en menos de 24 horas o ya venció. */
export function Tiempo({ r, className = '' }) {
  const { ahora } = useApp();
  const t = tiempoEnPalabras(r, ahora);
  return t && <span className={`tiempo ${t.resaltar || ''} ${className}`}>{t.texto}</span>;
}

/** Franja de lado a lado con la urgencia y el tiempo: encabeza el pendiente. */
export function FranjaUrgencia({ r }) {
  const { prioridad, ahora } = useApp();
  const u = urgencia(r.prioridad);
  return (
    <div className="franja-urgencia" style={estiloUrgencia(r.prioridad)}>
      <strong><Barras nivel={u.nivel} />{prioridad(r.prioridad)?.nombre || u.nombre}</strong><span>{tiempoEnPalabras(r, ahora)?.texto}</span>
    </div>
  );
}

/** Las cuatro opciones, cada una con su etiqueta y cuándo usarla. `nota(p)`: cambia el texto de abajo. */
export function OpcionesUrgencia({ valor, onCambio, nota = (p) => p.uso }) {
  const { catalogo } = useApp();
  return (
    <div className="opciones-urgencia" role="radiogroup" aria-label="¿Qué tan urgente es?">
      {catalogo.prioridades.map((p) => (
        <button key={p.codigo} type="button" role="radio" aria-checked={valor === p.codigo} onClick={() => onCambio(p.codigo)}>
          <EtiquetaUrgencia codigo={p.codigo} /><small>{nota(p)}</small>{valor === p.codigo && <Icon n="check" t={20} />}
        </button>
      ))}
    </div>
  );
}

/** «Sigue dañado»: volvió al mismo técnico y va de primero en su lista. */
export const PillDevuelto = ({ r }) => (r.devuelto && r.estado !== 'terminado' ? <span className="pill devuelto"><Icon n="deshacer" t={12} />Devuelto</span> : null);

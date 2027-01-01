// §2 El motel a simple vista: el mismo color y el nombre completo en todas las pantallas. Nunca solo el color.
import { useApp } from '../estado.jsx';
import Icon from './Icon.jsx';
import { colorClaro } from '@logica/unidades.js';
import { plural } from '@logica/texto.js';

/** Variables de color del motel. El tema decide si usa el color o su versión clara. */
export const estiloMotel = (color) => ({ '--uc': color || '#4B5B70', '--uo': colorClaro(color) });
export const useMotel = () => { const { unidad } = useApp(); return (id) => unidad(id) || {}; };

/** Etiqueta con el nombre completo. Acepta el id de la unidad o `nombre` y `color`. */
export function PillMotel({ id, nombre, color, className = '' }) {
  const u = useMotel()(id);
  const n = nombre || u.nombre;
  if (!n) return null;
  return <span className={`motel con-motel ${className}`} style={estiloMotel(color || u.color)}>{n}</span>;
}
/** Nombre del motel con su punto de color (tablas). */
export function NombreMotel({ id, nombre }) {
  const u = useMotel()(id);
  return <span className="nombre-motel con-motel" style={estiloMotel(u.color)}>{u.nombre || nombre}</span>;
}

/** Botones de un toque: Todas 7 · HOLLYWOOD 6 · ALADDIN 1. `conteos`: Map de id → número. `soloCon`: solo los moteles que tienen algo. */
export function ChipsMotel({ valor, onCambio, conteos = null, todas = 'Todas', unidades = null, soloCon = false }) {
  const { unidadesActivas } = useApp();
  const l = unidades || unidadesActivas;
  if (l.length <= 1) return null;
  const total = conteos && [...conteos.values()].reduce((a, b) => a + b, 0);
  if (soloCon && conteos && !total && !valor) return null;
  return (
    <div className="chips chips-motel" role="group" aria-label="Motel">
      {todas && <button type="button" className="chip" aria-pressed={!valor} onClick={() => onCambio(null)}>{todas}{conteos && <span className="cuenta">{total}</span>}</button>}
      {l.filter((u) => !soloCon || !conteos || conteos.get(u.id) || u.id === valor).map((u) => (
        <button type="button" key={u.id} className="chip chip-motel con-motel" style={estiloMotel(u.color)} aria-pressed={valor === u.id} onClick={() => onCambio(u.id)}>
          <i className="punto-motel" aria-hidden="true" />{u.nombre}{conteos && <span className="cuenta">{conteos.get(u.id) || 0}</span>}
        </button>
      ))}
    </div>
  );
}

/** Franja que recuerda que la pantalla está filtrada: «Viendo solo ALADDIN · Ver todas». */
export function FranjaMotel({ valor, onCambio, otros = 0, cosa = ['pendiente', 'pendientes'] }) {
  const { unidadesActivas } = useApp();
  const u = unidadesActivas.find((x) => x.id === valor);
  if (!u || unidadesActivas.length <= 1) return null;
  return (
    <div className="franja-motel con-motel" style={estiloMotel(u.color)} role="status">
      <span>Viendo solo <strong>{u.nombre}</strong></span>
      <button type="button" onClick={() => onCambio(null)}>Ver todas</button>
      {otros > 0 && <span className="franja-otros">{plural(otros, `${cosa[0]} más`, `${cosa[1]} más`)} en otros moteles</span>}
    </div>
  );
}

/** Agrupa por motel con encabezado y total. Con un solo motel (o ya filtrado) muestra la lista sin encabezados. */
export function GruposMotel({ filas, agrupar = true, texto = (n) => n, children }) {
  const { unidadesActivas } = useApp();
  if (!agrupar || unidadesActivas.length <= 1) return children(filas);
  const grupos = new Map();
  for (const f of filas) { if (!grupos.has(f.unidadId)) grupos.set(f.unidadId, []); grupos.get(f.unidadId).push(f); }
  const orden = [...grupos.keys()].sort((a, b) => unidadesActivas.findIndex((u) => u.id === a) - unidadesActivas.findIndex((u) => u.id === b));
  return orden.map((id) => (
    <section key={id} className="grupo-motel">
      <TituloMotel id={id} nota={texto(grupos.get(id).length)} />
      {children(grupos.get(id))}
    </section>
  ));
}
export function TituloMotel({ id, nota }) {
  const u = useMotel()(id);
  return <h2 className="titulo-motel con-motel" style={estiloMotel(u.color)}><span>{u.nombre}</span>{nota != null && <small>{nota}</small>}</h2>;
}

/** Elegir motel: botones grandes con su color. Ninguno viene marcado. */
export function BotonesMotel({ valor = null, onCambio }) {
  const { unidadesActivas } = useApp();
  return (
    <div className="botones-motel" role="radiogroup" aria-label="Motel">
      {unidadesActivas.map((u) => (
        <button type="button" key={u.id} role="radio" aria-checked={valor === u.id} className="con-motel" style={estiloMotel(u.color)} onClick={() => onCambio(u.id)}>
          {valor === u.id && <Icon n="check" t={18} />}{u.nombre}
        </button>
      ))}
    </div>
  );
}

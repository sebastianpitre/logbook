// §5 Mis tareas: motel → habitación → sus daños juntos, para resolverlos en una sola visita. Botón pequeño en cada daño.
import { useApp } from '../estado.jsx';
import Icon from './Icon.jsx';
import { Enlace } from './ventana.jsx';
import { Deslizar } from './piezas.jsx';
import { ICONO_ACCION, nombreBoton } from './acciones.jsx';
import { estiloMotel, useMotel } from './motel.jsx';
import { EtiquetaUrgencia, PillDevuelto, Tiempo } from './urgencia.jsx';
import { lugarCorto } from '@logica/unidades.js';
import { MESES, hoyBogota } from '@logica/fechas.js';

const diaMes = (f) => (f ? `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1].slice(0, 3)}` : '');
/** Conserva el orden en que llegan (lo devuelto, la urgencia y lo que vence antes) y junta lo del mismo lugar. */
function porLugar(filas) {
  const m = new Map();
  for (const r of filas) { const k = r.ubicacionId || r.id; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m.values()];
}

/** `accionDe(r)`: la acción del botón (o null). `porEnviar`: cierres que esperan señal (Map por número de pendiente). */
export function ListaTareas({ filas, conTitulo, accionDe, onAccion, serie, porEnviar = null }) {
  const { catalogo } = useApp();
  const ids = [...new Set(filas.map((r) => r.unidadId))].sort((a, b) => catalogo.unidades.findIndex((u) => u.id === a) - catalogo.unidades.findIndex((u) => u.id === b));
  return ids.map((id) => <GrupoMotel key={id} id={id} filas={filas.filter((r) => r.unidadId === id)} {...{ conTitulo, accionDe, onAccion, serie, porEnviar }} />);
}

function GrupoMotel({ id, filas, conTitulo, accionDe, onAccion, serie, porEnviar }) {
  const u = useMotel()(id);
  return (
    <section className="grupo-motel con-motel" style={estiloMotel(u.color)}>
      {conTitulo && <h3 className="grupo-texto"><span>{u.nombre}</span><small>{filas.length}</small></h3>}
      <div className="lista-tarjetas">
        {porLugar(filas).map((l) => (
          <article key={l[0].id} className="tarjeta-lugar">
            <header><strong className="lugar cortar">{lugarCorto(l[0])}</strong>{l.some((r) => r.fueraDeServicio) && <span className="pill fuera"><Icon n="bloqueo" t={12} />Fuera de servicio</span>}</header>
            {l.map((r) => <Dano key={r.id} r={r} accion={porEnviar?.has(r.id) ? null : accionDe(r)} enviar={porEnviar?.get(r.id)} onAccion={onAccion} serie={serie} />)}
          </article>
        ))}
      </div>
    </section>
  );
}

function Dano({ r, accion, enviar, onAccion, serie }) {
  const cuerpo = (
    <div className="dano">
      <Enlace to={`/pendiente/${r.id}`} serie={serie}>
        <span className="dano-titulo">{r.titulo}</span>
        {enviar ? <small><span className="pill por-enviar"><Icon n="nube" t={12} />Por enviar</span> {enviar.error || 'Terminado. Se manda solo al volver la señal.'}</small> : <small>{r.estado === 'en_espera'
          ? <span className={r.esperaCompromiso && r.esperaCompromiso < hoyBogota() ? 'texto-alta' : ''}>Espera {(r.esperaMotivo || '').replace(/^Repuesto: /, '').toLowerCase()}{r.esperaCompromiso ? ` hasta el ${diaMes(r.esperaCompromiso)}` : ''}</span>
          : <Tiempo r={r} />}{r.estado === 'terminado' && r.revisa && <> · Espera a {r.revisa}</>}</small>}
        <span className="linea-datos"><EtiquetaUrgencia codigo={r.prioridad} /><PillDevuelto r={r} /></span>
      </Enlace>
      {accion && <button className="btn" onClick={() => onAccion(accion, r)}><Icon n={ICONO_ACCION[accion]} t={16} />{nombreBoton(accion, r)}</button>}
    </div>
  );
  return accion ? <Deslizar texto={nombreBoton(accion, r)} onAccion={() => onAccion(accion, r)}>{cuerpo}</Deslizar> : cuerpo;
}

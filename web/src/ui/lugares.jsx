// §16.1 Un solo selector de habitación o área para todo el sistema: primero el motel (con su color), luego solo sus
// habitaciones, sin repetir la sigla y en orden numérico. Muestra cuántos activos tiene cada una y si les faltan datos.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import Icon from './Icon.jsx';
import { Modal } from './componentes.jsx';
import { ChipsMotel, PillMotel, TituloMotel } from './motel.jsx';
import { compararLugares, sinSigla } from '@logica/orden.js';
import { buscador, textoBusqueda, textoLugar } from '@logica/busqueda.js';
import { plural } from '@logica/texto.js';

let cache = { t: 0, m: null };
/** Activos por ubicación: Map de id → { activos, incompletos }. Null si la persona no ve activos. */
function useConteos() {
  const { puede } = useApp();
  const ve = puede('activos');
  const [m, setM] = useState(cache.m);
  useEffect(() => {
    if (!ve || Date.now() - cache.t < 60000) return;
    api.get('/api/ubicaciones/conteos').then((l) => { cache = { t: Date.now(), m: new Map(l.map((x) => [x.ubicacionId, x])) }; setM(cache.m); }).catch(() => {});
  }, [ve]);
  return ve ? m : null;
}

export const nombreLugar = (u, unidad) => (u.clase === 'habitacion' ? `Hab. ${sinSigla(u.nombre, unidad)}` : sinSigla(u.nombre, unidad));

/**
 * Rejilla de lugares. `valor`: id o lista de ids. `fijo`: el motel no se puede cambiar.
 * `extra(u)`: { clase, nota, titulo } para marcar un lugar (lo usa la lista de chequeo).
 */
export function RejillaLugares({ unidadId = null, onUnidad = null, fijo = false, valor = null, onElegir, excluir = null, multiple = false, onTodas = null, extra = null, soloHabitaciones = false, filtro = null, sinNotas = false }) {
  const { catalogo, unidadesActivas } = useApp();
  const conteos = useConteos();
  const [propia, setPropia] = useState(unidadId);
  const [q, setQ] = useState('');
  const motel = onUnidad || fijo ? unidadId : propia;
  const elegidos = multiple ? valor || [] : valor ? [valor] : [];
  const todos = useMemo(() => catalogo.ubicaciones.filter((u) => u.activa && u.id !== excluir && (!soloHabitaciones || u.clase === 'habitacion') && (!filtro || filtro(u))), [catalogo.ubicaciones, excluir, soloHabitaciones, filtro]);
  const nHab = useMemo(() => { const m = new Map(); for (const u of todos) if (u.clase === 'habitacion') m.set(u.unidadId, (m.get(u.unidadId) || 0) + 1); return m; }, [todos]);
  const moteles = unidadesActivas.filter((x) => !motel || x.id === motel);
  const cumple = buscador(q);
  const bloques = moteles.map((un) => {
    const l = todos.filter((u) => u.unidadId === un.id && (!q.trim() || cumple(textoBusqueda(textoLugar(u.clase, u.nombre), u.tipo, un.nombre, un.sigla)))).sort(compararLugares);
    return { un, habs: l.filter((u) => u.clase === 'habitacion'), areas: l.filter((u) => u.clase === 'area') };
  }).filter((b) => b.habs.length || b.areas.length);
  const boton = (u, un) => {
    const c = conteos?.get(u.id), x = extra?.(u);
    const nota = x?.nota ?? (c && !sinNotas ? plural(c.activos, 'activo', 'activos') : null);
    const titulo = [un.nombre, u.tipo, u.fueraDeServicio && 'Fuera de servicio', c?.incompletos && `${plural(c.incompletos, 'activo', 'activos')} con datos por completar`, x?.titulo].filter(Boolean).join(' · ');
    return (
      <button type="button" key={u.id} className={`${u.clase === 'area' ? 'area' : ''} ${x?.clase || ''}`} aria-pressed={elegidos.includes(u.id)} title={titulo} onClick={() => onElegir(u.id, u)}>
        {sinSigla(u.nombre, un)}{nota && <small>{nota}</small>}
        {u.fueraDeServicio && <span className="marca-fs" />}{c?.incompletos > 0 && !sinNotas && <span className="marca-falta" aria-label="Faltan datos" />}
      </button>
    );
  };
  return (
    <div className="pila lugares">
      {!fijo && <ChipsMotel valor={motel} onCambio={(id) => { setPropia(id); onUnidad?.(id); }} conteos={nHab} unidades={unidadesActivas} />}
      <input className="entrada" type="search" placeholder="Buscar habitación o área" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar habitación o área" />
      {bloques.map(({ un, habs, areas }) => (
        <section key={un.id} className="bloque-lugares">
          {!motel && unidadesActivas.length > 1 && <TituloMotel id={un.id} nota={plural(habs.length, 'habitación', 'habitaciones')} />}
          {habs.length > 0 && <>
            {onTodas && <div className="fila-entre"><strong className="peq">Habitaciones</strong><button type="button" className="btn btn-chico btn-fantasma" onClick={() => onTodas(habs.map((u) => u.id))}>Elegir todas</button></div>}
            <div className="rejilla-botones" aria-label="Habitaciones">{habs.map((u) => boton(u, un))}</div></>}
          {areas.length > 0 && <>
            <div className="fila-entre"><strong className="peq">Áreas</strong>{onTodas && <button type="button" className="btn btn-chico btn-fantasma" onClick={() => onTodas(areas.map((u) => u.id))}>Elegir todas</button>}</div>
            <div className="rejilla-botones rejilla-areas" aria-label="Áreas">{areas.map((u) => boton(u, un))}</div></>}
        </section>
      ))}
      {!bloques.length && <p className="tenue">No hay lugares que coincidan.</p>}
    </div>
  );
}

/** Botón que muestra el lugar elegido y abre la rejilla. `onCambio(id, ubicacion)`. */
export function SelectorUbicacion({ unidadId = null, valor, onCambio, vacio = 'Sin ubicación fija', excluir = null, libre = false }) {
  const { catalogo, unidad } = useApp();
  const [abierto, setAbierto] = useState(false);
  const u = catalogo.ubicaciones.find((x) => x.id === Number(valor));
  const elegir = (id, x) => { setAbierto(false); onCambio(id, x); };
  return (
    <>
      <button type="button" className="entrada boton-lugar" aria-haspopup="dialog" onClick={() => setAbierto(true)}>
        <Icon n={u?.clase === 'area' ? 'puerta' : 'cama'} t={18} />
        <span className="crece cortar">{u ? nombreLugar(u, unidad(u.unidadId)) : <span className="tenue">{vacio}</span>}</span>
        {u && libre && <PillMotel id={u.unidadId} />}<Icon n="der" t={16} />
      </button>
      {abierto && (
        <Modal ancho titulo="¿Dónde?" onCerrar={() => setAbierto(false)} sinPreguntar
          pie={u ? <button type="button" className="btn" onClick={() => elegir(null, null)}>{vacio}</button> : null}>
          <RejillaLugares unidadId={Number(unidadId) || null} fijo={!!unidadId && !libre} valor={u?.id} onElegir={elegir} excluir={excluir} />
        </Modal>
      )}
    </>
  );
}

/** 12.5.1 Elegir varias habitaciones o áreas a la vez, de uno o varios moteles. */
export function ElegirUbicaciones({ unidadId = null, valor = [], onCambio, vacio = 'Todas las ubicaciones' }) {
  const { catalogo, unidad } = useApp();
  const [abierto, setAbierto] = useState(false);
  const [sel, setSel] = useState(valor);
  const elegidas = catalogo.ubicaciones.filter((u) => valor.includes(u.id)).sort(compararLugares);
  const nombre = (u) => nombreLugar(u, unidad(u.unidadId));
  const resumen = !elegidas.length ? vacio : `${elegidas.slice(0, 2).map(nombre).join(', ')}${elegidas.length > 2 ? ` +${elegidas.length - 2}` : ''}`;
  return (
    <>
      <button type="button" className="btn" onClick={() => { setSel(valor); setAbierto(true); }} aria-haspopup="dialog"><Icon n="cama" />{resumen}</button>
      {abierto && (
        <Modal ancho titulo="Habitaciones y áreas" descripcion="Elija una o varias." onCerrar={() => setAbierto(false)} sinPreguntar
          pie={<><button className="btn" onClick={() => setSel([])}>Limpiar</button><button className="btn btn-primario" onClick={() => { setAbierto(false); onCambio(sel); }}>{sel.length ? `Ver ${plural(sel.length, 'lugar', 'lugares')}` : 'Ver todas'}</button></>}>
          <RejillaLugares unidadId={unidadId} multiple valor={sel} onElegir={(id) => setSel((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))}
            onTodas={(ids) => setSel((l) => (ids.every((i) => l.includes(i)) ? l.filter((x) => !ids.includes(x)) : [...new Set([...l, ...ids])]))} />
        </Modal>
      )}
    </>
  );
}

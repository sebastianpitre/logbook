// Cronograma anual de mantenimientos por unidad: vista anual (Gantt por meses o semanas), lista por fechas y
// calendario mensual; planes, cumplimiento, exportación a Excel y PDF (por unidad o consolidado).
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApp, useEvento, useUnidadPantalla } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { BotonDocumento } from '../ui/documentos.jsx';
import { Cargando, Modal, Vacio, useAvisos, useEscritorio, pesos } from '../ui/componentes.jsx';
import { Avance, FormPlan, Leyenda, PillTarea, cuandoTexto, exportarCronogramaExcel } from '../ui/cronograma.jsx';
import { ChipsMotel, NombreMotel, estiloMotel } from '../ui/motel.jsx';
import { GRUPOS_LISTA, NOMBRE_ESTADO_TAREA, semanaDelAnio } from '@logica/cronograma.js';
import { formatoFecha, hoyBogota, MESES, DIAS, sumarDias } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

// §9.1 Lista primero (y por defecto en el celular); la vista anual queda para el computador
const VISTAS = [{ k: 'lista', t: 'Lista', i: 'lista' }, { k: 'anual', t: 'Anual', i: 'gantt', soloPc: true }, { k: 'calendario', t: 'Calendario', i: 'calendario' }, { k: 'planes', t: 'Planes', i: 'repetir' },
  // 10.2.1 Preventivo ya no es un menú aparte: es una vista más del Cronograma
  { k: 'preventivos', t: 'Rutinas', i: 'herramienta', permiso: 'preventivo' }];
const SIN_FILTROS = ['planes', 'preventivos'];
const Preventivo = lazy(() => import('./Preventivo.jsx'));
const mesCorto = (k) => MESES[k][0].toUpperCase() + MESES[k].slice(1, 3);

const VACIOS = { clase: '', responsable: '', estado: '', desde: '', hasta: '' };
const PasoAnio = ({ anio, onCambio }) => (
  <div className="fila" role="group" aria-label="Año"><button className="btn btn-icono btn-fantasma" onClick={() => onCambio(anio - 1)} aria-label="Año anterior"><Icon n="izq" /></button><strong className="num">{anio}</strong>
    <button className="btn btn-icono btn-fantasma" onClick={() => onCambio(anio + 1)} aria-label="Año siguiente"><Icon n="der" /></button></div>
);

/** §9.2 Lo de un motel de un vistazo: vencidas, las de este mes y la próxima fecha. */
function ResumenMotel({ r }) {
  return (<>
    <span className={r.vencidas ? 'texto-alta' : ''}>{r.vencidas ? plural(r.vencidas, 'vencida', 'vencidas') : 'Sin vencidas'}</span>
    <span>Este mes: {r.delMes}{r.proximos > 0 && ` · próximos 30 días: ${r.proximos}`}</span>
    <span>{r.proxima ? `Próxima: ${formatoFecha(r.proxima)}` : 'Sin fechas programadas'}</span>
  </>);
}

/** §9.1 Lo que viene, agrupado: Vencidas, Esta semana, Este mes y Después (de corrido, aunque cambie el año). */
function ListaAgrupada({ lista, conMotel = false, filtro = () => true }) {
  const l = lista.tareas.filter(filtro);
  if (!l.length) return <div className="panel"><Vacio icono="calendario" titulo="Nada programado" texto="No hay mantenimientos pendientes con esos filtros." /></div>;
  return GRUPOS_LISTA.map(([k, t]) => {
    const g = l.filter((x) => x.grupo === k);
    return g.length > 0 && (
      <section key={k} className="pila-chica">
        <h2 className={`seccion-titulo ${k === 'vencidas' ? 'texto-alta' : ''}`}>{t} <span className="cuenta-seccion">{g.length}</span></h2>
        <div className="panel">{g.map((x) => <FilaTarea key={x.id} t={x} hoy={lista.hoy} conMotel={conMotel} />)}</div>
      </section>
    );
  });
}
function FilaTarea({ t, hoy, conMotel }) {
  return (
    <Link to={`/cronograma/tarea/${t.id}`} className="tarea-fila">
      <span className="dia"><strong>{t.fecha.slice(8, 10)}</strong><small>{mesCorto(Number(t.fecha.slice(5, 7)) - 1)}{t.fecha.slice(0, 4) !== hoy.slice(0, 4) && <><br />{t.fecha.slice(0, 4)}</>}</small></span>
      <span style={{ minWidth: 0 }} className="pila-chica">
        {conMotel && <NombreMotel id={t.unidadId} nombre={t.unidad} />}
        <strong style={{ display: 'block' }}>{t.nombre.replace(` – ${t.unidad}`, '')}</strong>
        <span className="peq tenue" style={{ display: 'block' }}>{t.estadoVisible === 'vencida' ? <span className="texto-alta">{cuandoTexto(t, hoy)}</span> : cuandoTexto(t, hoy)} · {t.marcados ? `${t.marcados} de ${t.total}` : plural(t.total, 'activo', 'activos')}{t.responsable ? ` · ${t.responsable}` : ''}</span>
        {t.marcados > 0 && <Avance marcados={t.marcados} total={t.total} />}
      </span>
      <Icon n="der" t={16} />
    </Link>
  );
}

export default function Cronograma() {
  const [unidadSel] = useUnidadPantalla();
  const { unidadesActivas, puede, catalogo } = useApp();
  const avisar = useAvisos();
  const [p, setP] = useSearchParams();
  const hoy = hoyBogota();
  const escritorio = useEscritorio();
  const vistas = VISTAS.filter((v) => (!v.permiso || puede(v.permiso)) && (!v.soloPc || escritorio));
  const vista = vistas.find((v) => v.k === p.get('vista'))?.k || (escritorio ? 'anual' : 'lista');
  // «Todas» junta los moteles en la lista; las demás vistas son de un motel
  const todas = p.get('todas') === '1' && unidadesActivas.length > 1;
  const anio = Number(p.get('anio')) || Number(hoy.slice(0, 4));
  const unidad = unidadSel || (unidadesActivas.length === 1 ? unidadesActivas[0].id : null);
  const [f, setF] = useState(VACIOS);
  const [d, setD] = useState(null);
  const [plan, setPlan] = useState(null);
  const [semanas, setSemanas] = useState(false);
  const [dialogo, setDialogo] = useState(null);
  const [lista, setLista] = useState(null);
  const [verFiltros, setVerFiltros] = useState(false);
  const cambiar = (cambios) => setP((x) => { const n = new URLSearchParams(x); for (const [k, v] of Object.entries(cambios)) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });
  const filtrosQs = qs({ clase: f.clase, responsable: f.responsable, estado: f.estado, desde: f.desde, hasta: f.hasta });
  const cargar = useCallback(() => {
    api.get(`/api/cronograma/lista${unidad ? `?unidad=${unidad}` : ''}`).then(setLista).catch((e) => avisar(e.message, 'error'));
    if (!unidad) return;
    api.get(`/api/cronograma?unidad=${unidad}&anio=${anio}&${filtrosQs}`).then(setD).catch((e) => avisar(e.message, 'error'));
  }, [unidad, anio, filtrosQs, avisar]);
  useEffect(() => { setD(null); setLista(null); cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'cronograma', cargar);
  const unidadObj = catalogo.unidades.find((u) => u.id === unidad);
  const responsables = useMemo(() => {
    const m = new Map();
    for (const x of d?.planes || []) if (x.responsable) m.set(x.responsableTipo === 'externo' ? `p${x.proveedorId}` : String(x.responsableId), x.responsable);
    return [...m.entries()];
  }, [d]);
  const textoFiltros = [f.clase && catalogo.clasesActivo.find((c) => c.id === Number(f.clase))?.nombre, f.responsable && responsables.find(([k]) => k === f.responsable)?.[1],
    f.estado && NOMBRE_ESTADO_TAREA[f.estado], f.desde && `desde ${formatoFecha(f.desde)}`, f.hasta && `hasta ${formatoFecha(f.hasta)}`].filter(Boolean).join(' · ');

  const elegirMotel = (id) => cambiar({ unidad: id, todas: id ? '' : '1' });
  if (!unidad) {
    return (
      <>
        <Cabecera titulo="Cronograma" sub={todas ? 'Todos los moteles' : '¿De qué motel?'} />
        <div className="contenido">
          {todas && <ChipsMotel valor={null} onCambio={elegirMotel} />}
          {!lista ? <Cargando /> : todas ? <ListaAgrupada lista={lista} conMotel /> : (
            <div className="unidades-crono">
              <button className="unidad-crono" onClick={() => elegirMotel(null)}><strong>Todas</strong><ResumenMotel r={lista.proximos30} /></button>
              {lista.unidades.map((u) => <button key={u.id} className="unidad-crono con-motel" style={estiloMotel(catalogo.unidades.find((x) => x.id === u.id)?.color)} onClick={() => elegirMotel(u.id)}><strong>{u.nombre}</strong><ResumenMotel r={u} /></button>)}
            </div>
          )}
        </div>
      </>
    );
  }
  const excel = async (todas) => {
    try {
      const datos = todas ? await api.get(`/api/cronograma?unidad=todas&anio=${anio}&${filtrosQs}`) : d;
      const us = todas ? unidadesActivas : [unidadObj];
      await exportarCronogramaExcel({ anio, planes: datos.planes, tareas: datos.tareas, unidades: us });
    } catch (e) { avisar(e.message, 'error'); }
  };
  const urlPdf = (todas) => `/api/cronograma/pdf?${qs({ unidad: todas ? 'todas' : unidad, anio, ...f, filtros: textoFiltros })}`;
  const tareasPlan = (id) => (d?.tareas || []).filter((t) => t.planId === id);

  return (
    <>
      <Cabecera titulo="Cronograma" sub={<NombreMotel id={unidad} />}
        principal={puede('crearPlanes') && vista !== 'preventivos' ? { t: 'Nuevo plan', i: 'mas', onClick: () => setPlan({ unidadId: unidad }) } : null}
        mas={[
          (puede('exportarCronograma') || puede('formatosPdf')) && { i: 'descargar', t: 'Descargar Excel o PDF', onClick: () => setDialogo('exportar') },
          puede('editarPlanes') && { i: 'calendario', t: `Generar las fechas de ${anio + 1}`, onClick: () => setDialogo('generar') },
          puede('editarPlanes') && unidadesActivas.length > 1 && { i: 'copiar', t: 'Copiar los planes a otro motel', onClick: () => setDialogo('copiar') },
        ]} />
      <div className="contenido">
        <ChipsMotel valor={unidad} onCambio={elegirMotel} />
        <nav className="pestanas" aria-label="Vistas">
          {vistas.map((v) => <a key={v.k} href={`?vista=${v.k}&anio=${anio}&unidad=${unidad}`} className={v.k === vista ? 'activo' : ''} onClick={(e) => { e.preventDefault(); cambiar({ vista: v.k }); }}>{v.t}</a>)}
        </nav>
        {!SIN_FILTROS.includes(vista) && (
          <div className="fila envolver">
            {vista !== 'lista' && <PasoAnio anio={anio} onCambio={(a) => cambiar({ anio: a })} />}
            <button className="btn" onClick={() => setVerFiltros(true)}><Icon n="filtro" />Filtros{textoFiltros && ` (${Object.values(f).filter(Boolean).length})`}</button>
            {textoFiltros && <button className="btn btn-fantasma" onClick={() => setF(VACIOS)}>Quitar filtros</button>}
          </div>
        )}
        {vista === 'planes' && <PasoAnio anio={anio} onCambio={(a) => cambiar({ anio: a })} />}
        {!d ? <Cargando /> : (
          <>
            {vista !== 'lista' && !SIN_FILTROS.includes(vista) && (
              <p className="linea-numeros">
                <span>Cumplimiento {anio}: <strong className={d.cumplimiento.pct != null && d.cumplimiento.pct < 80 ? 'texto-alta' : ''}>{d.cumplimiento.pct == null ? 'sin datos todavía' : `${String(d.cumplimiento.pct).replace('.', ',')} %`}</strong>{d.cumplimiento.total > 0 && ` (${d.cumplimiento.aTiempo} de ${d.cumplimiento.total} a tiempo)`}</span>
                <span>{plural(d.tareas.length, 'tarea', 'tareas')} de {plural(d.planes.length, 'plan', 'planes')}</span>
                {lista && <span>{plural(lista.proximos30.vencidas, 'vencida', 'vencidas')}</span>}
                {lista && <span>Próximos 30 días: {lista.proximos30.proximos}{lista.proximos30.activosProximos > 0 && ` (${plural(lista.proximos30.activosProximos, 'activo', 'activos')})`}</span>}
              </p>
            )}
            {vista === 'anual' && <VistaAnual d={d} anio={anio} semanas={semanas} setSemanas={setSemanas} tareasPlan={tareasPlan} hoy={hoy} onPlan={puede('editarPlanes') ? setPlan : null} />}
            {vista === 'lista' && <VistaLista tareas={d.tareas} hoy={hoy} anio={anio} lista={lista} f={f} onAnio={(a) => cambiar({ anio: a })} />}
            {vista === 'calendario' && <VistaCalendario tareas={d.tareas} anio={anio} hoy={hoy} />}
            {vista === 'preventivos' && <Suspense fallback={<Cargando />}><Preventivo embebido unidad={unidad} /></Suspense>}
            {vista === 'planes' && <VistaPlanes d={d} anio={anio} tareasPlan={tareasPlan} onPlan={puede('editarPlanes') ? setPlan : null} />}
          </>
        )}
      </div>
      {verFiltros && (
        <Modal titulo="Filtros" sinPreguntar onCerrar={() => setVerFiltros(false)} pie={<><button className="btn" onClick={() => setF(VACIOS)}>Limpiar</button><button className="btn btn-primario" onClick={() => setVerFiltros(false)}>Ver resultado</button></>}>
          <label className="campo"><span>Tipo de activo</span><select className="entrada" value={f.clase} onChange={(e) => setF({ ...f, clase: e.target.value })}>
            <option value="">Todos</option>{catalogo.clasesActivo.filter((c) => (d?.planes || []).some((x) => x.claseId === c.id) || String(c.id) === f.clase).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
          <label className="campo"><span>Responsable</span><select className="entrada" value={f.responsable} onChange={(e) => setF({ ...f, responsable: e.target.value })}>
            <option value="">Todos</option>{responsables.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <label className="campo"><span>Estado</span><select className="entrada" value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}>
            <option value="">Todos</option>{['programada', 'en_ejecucion', 'vencida', 'terminada', 'verificada'].map((e) => <option key={e} value={e}>{NOMBRE_ESTADO_TAREA[e]}</option>)}</select></label>
          <div className="rejilla-campos">
            <label className="campo"><span>Desde</span><input className="entrada" type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} /></label>
            <label className="campo"><span>Hasta</span><input className="entrada" type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} /></label>
          </div>
        </Modal>
      )}
      {plan && <FormPlan d0={plan} onCerrar={() => setPlan(null)} onListo={() => { setPlan(null); cargar(); }} />}
      {dialogo === 'exportar' && (
        <Modal titulo="Exportar cronograma" descripcion={textoFiltros ? `Con los filtros: ${textoFiltros}` : `${unidadObj?.nombre} · ${anio}`} onCerrar={() => setDialogo(null)}
          pie={<button className="btn" onClick={() => setDialogo(null)}>Cerrar</button>}>
          <div className="pila-chica">
            {puede('exportarCronograma') && <>
            <button className="btn btn-grande" onClick={() => excel(false)}><Icon n="tabla" />Excel de {unidadObj?.nombre} (cuadro anual y detalle)</button>
            <BotonDocumento className="btn btn-grande" ruta={urlPdf(false)} modo="descargar" texto={`PDF horizontal de ${unidadObj?.nombre}, listo para firmar`} />
            </>}
            {puede('exportarCronograma') && unidadesActivas.length > 1 && <>
              <button className="btn" onClick={() => excel(true)}><Icon n="tabla" />Excel consolidado (todas las unidades)</button>
              <BotonDocumento ruta={urlPdf(true)} modo="descargar" texto="PDF consolidado (una página por motel)" />
            </>}
            {puede('formatosPdf') && <>
            <hr style={{ border: 0, borderTop: '1px solid var(--linea)', margin: '.5rem 0' }} />
            <p className="peq tenue">Registros ejecutados de {unidadObj?.nombre} para entes de control, {f.desde || f.hasta ? 'en el rango del filtro' : `del año ${anio}`}{f.clase ? ', solo la clase filtrada' : ''}:</p>
            <BotonDocumento ruta={`/api/formatos/pdf?${qs({ unidad, clase: f.clase, desde: f.desde || `${anio}-01-01`, hasta: f.hasta || `${anio}-12-31` })}`} modo="descargar" icono="documento" texto="Registros consolidados del periodo" />
            <BotonDocumento ruta={`/api/formatos/pdf?${qs({ unidad, clase: f.clase, desde: f.desde || `${anio}-01-01`, hasta: f.hasta || `${anio}-12-31`, tipo: 'activos' })}`} modo="descargar" icono="documento" texto="Un registro por activo, del periodo" />
            </>}
          </div>
        </Modal>
      )}
      {dialogo === 'copiar' && <DialogoCopiar desde={unidad} onCerrar={() => setDialogo(null)} />}
      {dialogo === 'generar' && <DialogoGenerar unidad={unidad} anio={anio} onCerrar={() => setDialogo(null)} onListo={() => { setDialogo(null); cambiar({ anio: anio + 1 }); }} />}
    </>
  );
}

function VistaAnual({ d, anio, semanas, setSemanas, tareasPlan, hoy, onPlan }) {
  const mesHoy = hoy.slice(0, 4) === String(anio) ? Number(hoy.slice(5, 7)) - 1 : -1;
  const semHoy = hoy.slice(0, 4) === String(anio) ? semanaDelAnio(hoy) : -1;
  if (!d.planes.length) return <div className="panel"><Vacio icono="gantt" titulo="Sin planes" texto="Cree el primer plan (por ejemplo, aires acondicionados trimestral) y el sistema genera todas las fechas del año." /></div>;
  const cols = semanas ? Array.from({ length: 53 }, (_, i) => i + 1) : Array.from({ length: 12 }, (_, i) => i);
  const delCol = (ts, k) => ts.filter((t) => (semanas ? semanaDelAnio(t.fecha) === k && t.fecha.slice(0, 4) === String(anio) : Number(t.fecha.slice(5, 7)) - 1 === k));
  return (
    <section className="panel">
      <div className="panel-cab"><Leyenda /><div className="segmentado"><button aria-pressed={!semanas} onClick={() => setSemanas(false)}>12 meses</button><button aria-pressed={semanas} onClick={() => setSemanas(true)}>52 semanas</button></div></div>
      <div className="gantt-envoltura">
        <table className={`gantt ${semanas ? 'semanas' : ''}`}>
          <thead><tr><th className="col-plan">Mantenimiento</th>{cols.map((k) => <th key={k} className={(semanas ? k === semHoy : k === mesHoy) ? 'actual' : ''}>{semanas ? k : mesCorto(k)}</th>)}</tr></thead>
          <tbody>
            {d.planes.map((p) => {
              const ts = tareasPlan(p.id);
              return (
                <tr key={p.id}>
                  <td className="col-plan">
                    {onPlan ? <button className="btn-texto" onClick={() => onPlan(p)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'inherit' }}><strong>{p.nombre}</strong></button> : <strong>{p.nombre}</strong>}
                    <small>{p.nombreFrecuencia} · {plural(p.nActivos, 'activo', 'activos')}{p.responsable ? ` · ${p.responsable}` : ''}</small>
                  </td>
                  {cols.map((k) => (
                    <td key={k} className={`mes ${(semanas ? k === semHoy : k === mesHoy) ? 'actual' : ''}`}>
                      {delCol(ts, k).map((t) => <Link key={t.id} to={`/cronograma/tarea/${t.id}`} className={`marca-tarea t-${t.estadoVisible}`}
                        title={`${t.nombre} · ${formatoFecha(t.fecha)} · ${NOMBRE_ESTADO_TAREA[t.estadoVisible]} (${t.marcados} de ${t.total})`}>{Number(t.fecha.slice(8, 10))}</Link>)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function VistaLista({ tareas, hoy, anio, lista, f, onAnio }) {
  const [modo, setModo] = useState('viene');
  // Con filtro de estado o de fechas se busca en el año; si no, lo que viene va de corrido
  const deAnio = modo === 'anio' || !!(f.estado || f.desde || f.hasta);
  const cumple = (t) => (!f.clase || String(t.claseId) === f.clase) && (!f.responsable || f.responsable === (t.proveedorId ? `p${t.proveedorId}` : String(t.responsableId)));
  return (<>
    <div className="fila envolver">
      <div className="segmentado" role="radiogroup" aria-label="Qué ver"><button aria-pressed={!deAnio} onClick={() => setModo('viene')}>Lo que viene</button><button aria-pressed={deAnio} onClick={() => setModo('anio')}>Todo el año</button></div>
      {deAnio && <PasoAnio anio={anio} onCambio={onAnio} />}
    </div>
    {!deAnio ? (lista ? <ListaAgrupada lista={lista} filtro={cumple} /> : <Cargando />) : (
      <section className="panel">
        {tareas.length > 0 && <div className="solo-escritorio-bloque"><TablaTareas l={tareas} hoy={hoy} /></div>}
        {!tareas.length ? <Vacio icono="calendario" titulo="Nada en este año" texto="No hay tareas con esos filtros." /> : <div className="solo-movil-bloque">{tareas.map((t) => <FilaTarea key={t.id} t={t} hoy={hoy} />)}</div>}
      </section>
    )}
  </>);
}

/** 7.7 En escritorio, las tareas en tabla ordenable (fecha, avance, responsable, costo, estado). */
function TablaTareas({ l, hoy }) {
  const nav = useNavigate();
  const [orden, setOrden] = useState({ k: 'fecha', asc: true });
  const COLS = [
    { k: 'fecha', t: 'Fecha', v: (t) => t.fecha }, { k: 'codigo', t: 'Código', v: (t) => t.codigo }, { k: 'nombre', t: 'Tarea', v: (t) => t.nombre },
    { k: 'avance', t: 'Avance', v: (t) => (t.total ? t.marcados / t.total : 0) }, { k: 'responsable', t: 'Responsable', v: (t) => t.responsable || '~' },
    { k: 'costo', t: 'Costo', v: (t) => t.costo || 0, der: true }, { k: 'estado', t: 'Estado', v: (t) => t.estadoVisible },
  ];
  const col = COLS.find((c) => c.k === orden.k);
  const filas = [...l].sort((a, b) => { const x = col.v(a), y = col.v(b); const c = typeof x === 'string' ? x.localeCompare(y, 'es', { numeric: true }) : x - y; return (orden.asc ? c : -c) || a.fecha.localeCompare(b.fecha); });
  return (
    <div className="tabla-envoltura">
      <table className="tabla tabla-pendientes">
        <thead><tr>{COLS.map((c) => (
          <th key={c.k} className={c.der ? 'der' : ''} aria-sort={orden.k === c.k ? (orden.asc ? 'ascending' : 'descending') : 'none'}>
            <button className="enlace" style={{ color: 'inherit' }} onClick={() => setOrden({ k: c.k, asc: orden.k === c.k ? !orden.asc : true })}>{c.t}{orden.k === c.k ? (orden.asc ? ' ▲' : ' ▼') : ''}</button>
          </th>))}</tr></thead>
        <tbody>{filas.map((t) => (
          <tr key={t.id} onClick={() => nav(`/cronograma/tarea/${t.id}`)} style={{ cursor: 'pointer' }}>
            <td>{formatoFecha(t.fecha)}</td><td><Link className="codigo" to={`/cronograma/tarea/${t.id}`} onClick={(e) => e.stopPropagation()}>{t.codigo}</Link></td>
            <td className="ancho" title={t.nombre}><span className="cortar" style={{ display: 'block' }}>{t.nombre}</span><span className="tenue mini">{cuandoTexto(t, hoy)}</span></td>
            <td style={{ minWidth: 120 }}><Avance marcados={t.marcados} total={t.total} /><span className="tenue mini">{t.marcados} de {t.total}</span></td>
            <td>{t.responsable || <span className="tenue">Sin asignar</span>}</td>
            <td className="der num">{t.costo ? pesos(t.costo) : <span className="tenue">—</span>}</td>
            <td><PillTarea estado={t.estadoVisible} /></td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

function VistaCalendario({ tareas, anio, hoy }) {
  const [mes, setMes] = useState(() => (hoy.slice(0, 4) === String(anio) ? Number(hoy.slice(5, 7)) - 1 : 0));
  const primero = `${anio}-${String(mes + 1).padStart(2, '0')}-01`;
  const desfase = (new Date(`${primero}T12:00:00Z`).getUTCDay() + 6) % 7;
  const dias = Array.from({ length: 42 }, (_, i) => sumarDias(primero, i - desfase));
  return (
    <section className="panel">
      <div className="panel-cab">
        <button className="btn btn-icono" disabled={mes === 0} onClick={() => setMes(mes - 1)} aria-label="Mes anterior"><Icon n="izq" /></button>
        <h2 style={{ textTransform: 'capitalize' }}>{MESES[mes]} {anio}</h2>
        <button className="btn btn-icono" disabled={mes === 11} onClick={() => setMes(mes + 1)} aria-label="Mes siguiente"><Icon n="der" /></button>
      </div>
      <div className="calendario">
        {['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((x) => <div key={x} className="cab">{x}</div>)}
        {dias.map((f) => {
          const ts = tareas.filter((t) => t.fecha === f);
          return (
            <div key={f} className={`${Number(f.slice(5, 7)) - 1 !== mes ? 'fuera-mes' : ''} ${f === hoy ? 'hoy' : ''}`} aria-label={`${DIAS[new Date(`${f}T12:00:00Z`).getUTCDay()]} ${formatoFecha(f)}: ${plural(ts.length, 'tarea', 'tareas')}`}>
              <span className="num">{Number(f.slice(8, 10))}</span>
              {ts.map((t) => <Link key={t.id} to={`/cronograma/tarea/${t.id}`} className={`marca-tarea t-${t.estadoVisible}`} style={{ justifyContent: 'flex-start', margin: 0 }} title={t.nombre}>{t.plan}</Link>)}
            </div>
          );
        })}
      </div>
      <div className="panel-cuerpo"><Leyenda /></div>
    </section>
  );
}

function VistaPlanes({ d, anio, tareasPlan, onPlan }) {
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Planes de mantenimiento</h2><p>Cada plan genera sus fechas del año. Nada se borra: un plan se desactiva.</p></div></div>
      {!d.planes.length ? <Vacio icono="repetir" titulo="Sin planes" /> : (
        <div className="tabla-envoltura"><table className="tabla">
          <thead><tr><th>Mantenimiento</th><th>Tipo de activo</th><th>Frecuencia</th><th>Responsable</th><th className="der">Activos</th><th className="der">Fechas {anio}</th><th className="der">Costo estimado</th><th /></tr></thead>
          <tbody>{d.planes.map((p) => {
            const n = tareasPlan(p.id).filter((t) => !t.reprogramacionDe).length;
            return (
              <tr key={p.id} className={p.activo ? '' : 'inactivo'}>
                <td><strong>{p.nombre}</strong>{p.formatoCodigo && <span className="tenue mini" style={{ display: 'block' }}>{p.formatoCodigo}</span>}</td>
                <td>{p.clase || 'Selección'}</td><td>{p.nombreFrecuencia}</td><td>{p.responsable || '—'}</td><td className="der">{p.nActivos}</td><td className="der">{n}</td>
                <td className="der">{p.costoEstimado ? pesos(p.costoEstimado * p.nActivos * n) : '—'}</td>
                <td>{onPlan && <button className="btn btn-chico" onClick={() => onPlan(p)}><Icon n="editar" t={14} />Editar</button>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </section>
  );
}

function DialogoCopiar({ desde, onCerrar }) {
  const { unidadesActivas } = useApp();
  const avisar = useAvisos();
  const [a, setA] = useState(unidadesActivas.find((u) => u.id !== desde)?.id || '');
  const copiar = async () => {
    try { const r = await api.post('/api/cronograma/copiar', { deUnidad: desde, aUnidad: Number(a) }); avisar(`Se copiaron ${plural(r.planes, 'plan', 'planes')}.`); onCerrar(); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo="Copiar el cronograma a otra unidad" descripcion="Se copian los planes activos. En la otra unidad incluyen todos los activos de cada tipo y quedan sin persona asignada." onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!a} onClick={copiar}>Copiar</button></>}>
      <label className="campo"><span>A la unidad</span><select className="entrada" value={a} onChange={(e) => setA(e.target.value)}>
        {unidadesActivas.filter((u) => u.id !== desde).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>
    </Modal>
  );
}

function DialogoGenerar({ unidad, anio, onCerrar, onListo }) {
  const avisar = useAvisos();
  const generar = async () => {
    try { const r = await api.post('/api/cronograma/generar', { unidadId: unidad, anio: anio + 1 }); avisar(r.tareas ? `${plural(r.tareas, 'fecha nueva', 'fechas nuevas')} en ${anio + 1}.` : `El ${anio + 1} ya estaba generado.`); onListo(); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo={`Generar el cronograma ${anio + 1}`} descripcion="Crea las fechas del año siguiente con los mismos planes (desde noviembre se hace solo)." onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" onClick={generar}>Generar</button></>}>
      <p className="suave">Las fechas que ya existen no se duplican.</p>
    </Modal>
  );
}

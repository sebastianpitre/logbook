// Cronograma anual de mantenimientos por unidad: vista anual (Gantt por meses o semanas), lista por fechas y
// calendario mensual; planes, cumplimiento, exportación a Excel y PDF (por unidad o consolidado).
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Indicador, Modal, Vacio, useAvisos, pesos } from '../ui/componentes.jsx';
import { Avance, FormPlan, Leyenda, PillTarea, cuandoTexto, exportarCronogramaExcel } from '../ui/cronograma.jsx';
import { NOMBRE_ESTADO_TAREA, semanaDelAnio } from '@logica/cronograma.js';
import { formatoFecha, hoyBogota, MESES, DIAS, sumarDias } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

const VISTAS = [{ k: 'anual', t: 'Anual', i: 'gantt' }, { k: 'lista', t: 'Lista', i: 'lista' }, { k: 'calendario', t: 'Calendario', i: 'calendario' }, { k: 'planes', t: 'Planes', i: 'repetir' },
  // 10.2.1 Preventivo ya no es un menú aparte: es una vista más del Cronograma
  { k: 'preventivos', t: 'Repetitivos', i: 'herramienta', permiso: 'preventivo' }];
const SIN_FILTROS = ['planes', 'preventivos'];
const Preventivo = lazy(() => import('./Preventivo.jsx'));
const mesCorto = (k) => MESES[k][0].toUpperCase() + MESES[k].slice(1, 3);

export default function Cronograma() {
  const { unidadSel, setUnidadSel, unidadesActivas, puede, catalogo } = useApp();
  const avisar = useAvisos();
  const [p, setP] = useSearchParams();
  const hoy = hoyBogota();
  const vista = VISTAS.find((v) => v.k === p.get('vista') && (!v.permiso || puede(v.permiso)))?.k || 'anual';
  const anio = Number(p.get('anio')) || Number(hoy.slice(0, 4));
  const unidad = unidadSel || (unidadesActivas.length === 1 ? unidadesActivas[0].id : null);
  const [f, setF] = useState({ clase: '', responsable: '', estado: '', desde: '', hasta: '' });
  const [d, setD] = useState(null);
  const [plan, setPlan] = useState(null);
  const [semanas, setSemanas] = useState(false);
  const [dialogo, setDialogo] = useState(null);
  const cambiar = (cambios) => setP((x) => { const n = new URLSearchParams(x); for (const [k, v] of Object.entries(cambios)) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });
  const filtrosQs = qs({ clase: f.clase, responsable: f.responsable, estado: f.estado, desde: f.desde, hasta: f.hasta });
  const cargar = useCallback(() => {
    if (!unidad) return;
    api.get(`/api/cronograma?unidad=${unidad}&anio=${anio}&${filtrosQs}`).then(setD).catch((e) => avisar(e.message, 'error'));
  }, [unidad, anio, filtrosQs, avisar]);
  useEffect(() => { setD(null); cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'cronograma', cargar);
  const unidadObj = catalogo.unidades.find((u) => u.id === unidad);
  const responsables = useMemo(() => {
    const m = new Map();
    for (const x of d?.planes || []) if (x.responsable) m.set(x.responsableTipo === 'externo' ? `p${x.proveedorId}` : String(x.responsableId), x.responsable);
    return [...m.entries()];
  }, [d]);
  const textoFiltros = [f.clase && catalogo.clasesActivo.find((c) => c.id === Number(f.clase))?.nombre, f.responsable && responsables.find(([k]) => k === f.responsable)?.[1],
    f.estado && NOMBRE_ESTADO_TAREA[f.estado], f.desde && `desde ${formatoFecha(f.desde)}`, f.hasta && `hasta ${formatoFecha(f.hasta)}`].filter(Boolean).join(' · ');

  if (!unidad) {
    return (
      <>
        <Cabecera titulo="Cronograma" sub="Elija la unidad de negocio" />
        <div className="contenido estrecho">
          <div className="rejilla-botones" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
            {unidadesActivas.map((u) => <button key={u.id} className="area" style={{ minHeight: 72 }} onClick={() => setUnidadSel(u.id)}>{u.nombre}</button>)}
          </div>
        </div>
      </>
    );
  }
  const excel = async (todas) => {
    try {
      const datos = todas ? await api.get(`/api/cronograma?unidad=todas&anio=${anio}&${filtrosQs}`) : d;
      const us = todas ? unidadesActivas : [unidadObj];
      exportarCronogramaExcel({ anio, planes: datos.planes, tareas: datos.tareas, unidades: us });
    } catch (e) { avisar(e.message, 'error'); }
  };
  const urlPdf = (todas) => `/api/cronograma/pdf?${qs({ unidad: todas ? 'todas' : unidad, anio, ...f, filtros: textoFiltros })}`;
  const tareasPlan = (id) => (d?.tareas || []).filter((t) => t.planId === id);

  return (
    <>
      <Cabecera titulo="Cronograma" sub={`${unidadObj?.nombre || ''} · ${anio}`}>
        {unidadesActivas.length > 1 && (
          <select className="entrada" style={{ width: 'auto', fontWeight: 700, maxWidth: '40vw' }} value={unidad} onChange={(e) => setUnidadSel(Number(e.target.value))} aria-label="Unidad">
            {unidadesActivas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
        )}
        <div className="segmentado" role="group" aria-label="Año">
          <button onClick={() => cambiar({ anio: anio - 1 })} aria-label="Año anterior"><Icon n="izq" t={15} /></button>
          <button aria-pressed="true" style={{ pointerEvents: 'none' }}>{anio}</button>
          <button onClick={() => cambiar({ anio: anio + 1 })} aria-label="Año siguiente"><Icon n="der" t={15} /></button>
        </div>
        {(puede('exportarCronograma') || puede('formatosPdf')) && <button className="btn btn-icono" onClick={() => setDialogo('exportar')} title="Exportar" aria-label="Exportar a Excel o PDF"><Icon n="descargar" /></button>}
        {puede('crearPlanes') && <button className="btn btn-primario" onClick={() => setPlan({ unidadId: unidad })}><Icon n="mas" /><span className="solo-escritorio">Nuevo plan</span></button>}
      </Cabecera>
      <div className="contenido">
        <nav className="pestanas" aria-label="Vistas">
          {VISTAS.filter((v) => !v.permiso || puede(v.permiso)).map((v) => <a key={v.k} href={`?vista=${v.k}&anio=${anio}`} className={v.k === vista ? 'activo' : ''} onClick={(e) => { e.preventDefault(); cambiar({ vista: v.k === 'anual' ? '' : v.k }); }}><Icon n={v.i} t={15} /> {v.t}</a>)}
        </nav>
        {!SIN_FILTROS.includes(vista) && (
          <div className="fila envolver">
            <select className="entrada" style={{ width: 'auto' }} value={f.clase} onChange={(e) => setF({ ...f, clase: e.target.value })} aria-label="Tipo de activo">
              <option value="">Todos los tipos de activo</option>{catalogo.clasesActivo.filter((c) => (d?.planes || []).some((x) => x.claseId === c.id) || String(c.id) === f.clase).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
            <select className="entrada" style={{ width: 'auto' }} value={f.responsable} onChange={(e) => setF({ ...f, responsable: e.target.value })} aria-label="Responsable">
              <option value="">Todos los responsables</option>{responsables.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            <select className="entrada" style={{ width: 'auto' }} value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })} aria-label="Estado">
              <option value="">Todos los estados</option>{['programada', 'en_ejecucion', 'vencida', 'terminada', 'verificada'].map((e) => <option key={e} value={e}>{NOMBRE_ESTADO_TAREA[e]}</option>)}</select>
            <label className="fila peq"><span className="tenue">Desde</span><input className="entrada" type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} style={{ width: 'auto' }} /></label>
            <label className="fila peq"><span className="tenue">Hasta</span><input className="entrada" type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} style={{ width: 'auto' }} /></label>
            {textoFiltros && <button className="btn btn-chico btn-fantasma" onClick={() => setF({ clase: '', responsable: '', estado: '', desde: '', hasta: '' })}><Icon n="cerrar" t={14} />Quitar filtros</button>}
          </div>
        )}
        {!d ? <Cargando /> : (
          <>
            {!SIN_FILTROS.includes(vista) && (
              <div className="indicadores">
                <Indicador etiqueta="Cumplimiento del año" valor={d.cumplimiento.pct == null ? '—' : `${String(d.cumplimiento.pct).replace('.', ',')} %`}
                  nota={d.cumplimiento.total ? `${d.cumplimiento.aTiempo} de ${d.cumplimiento.total} a tiempo` : 'Aún no hay tareas por vencer'} estado={d.cumplimiento.pct != null && d.cumplimiento.pct < 80 ? 'malo' : ''} />
                <Indicador etiqueta="Tareas programadas" valor={d.tareas.length} nota={plural(d.planes.length, 'plan', 'planes')} />
                <Indicador etiqueta="Vencidas" valor={d.tareas.filter((t) => t.estadoVisible === 'vencida').length} estado={d.tareas.some((t) => t.estadoVisible === 'vencida') ? 'malo' : ''} />
                <Indicador etiqueta="Próximos 30 días" valor={d.tareas.filter((t) => ['programada', 'en_ejecucion'].includes(t.estadoVisible) && t.fecha <= sumarDias(hoy, 30)).length} />
              </div>
            )}
            {vista === 'anual' && <VistaAnual d={d} anio={anio} semanas={semanas} setSemanas={setSemanas} tareasPlan={tareasPlan} hoy={hoy} onPlan={puede('editarPlanes') ? setPlan : null} />}
            {vista === 'lista' && <VistaLista tareas={d.tareas} hoy={hoy} />}
            {vista === 'calendario' && <VistaCalendario tareas={d.tareas} anio={anio} hoy={hoy} />}
            {vista === 'preventivos' && <Suspense fallback={<Cargando />}><Preventivo embebido /></Suspense>}
            {vista === 'planes' && <VistaPlanes d={d} anio={anio} tareasPlan={tareasPlan} onPlan={puede('editarPlanes') ? setPlan : null} onCopiar={() => setDialogo('copiar')} onGenerar={() => setDialogo('generar')} />}
          </>
        )}
      </div>
      {plan && <FormPlan d0={plan} onCerrar={() => setPlan(null)} onListo={() => { setPlan(null); cargar(); }} />}
      {dialogo === 'exportar' && (
        <Modal titulo="Exportar cronograma" descripcion={textoFiltros ? `Con los filtros: ${textoFiltros}` : `${unidadObj?.nombre} · ${anio}`} onCerrar={() => setDialogo(null)}
          pie={<button className="btn" onClick={() => setDialogo(null)}>Cerrar</button>}>
          <div className="pila-chica">
            {puede('exportarCronograma') && <>
            <button className="btn btn-grande" onClick={() => excel(false)}><Icon n="tabla" />Excel de {unidadObj?.sigla} (cuadro anual y detalle)</button>
            <a className="btn btn-grande" href={urlPdf(false)} target="_blank" rel="noreferrer"><Icon n="imprimir" />PDF horizontal de {unidadObj?.sigla}, listo para firmar</a>
            </>}
            {puede('exportarCronograma') && unidadesActivas.length > 1 && <>
              <button className="btn" onClick={() => excel(true)}><Icon n="tabla" />Excel consolidado (todas las unidades)</button>
              <a className="btn" href={urlPdf(true)} target="_blank" rel="noreferrer"><Icon n="imprimir" />PDF consolidado (una página por motel)</a>
            </>}
            {puede('formatosPdf') && <>
            <hr style={{ border: 0, borderTop: '1px solid var(--linea)', margin: '.5rem 0' }} />
            <p className="peq tenue">Registros ejecutados de {unidadObj?.sigla} para entes de control, {f.desde || f.hasta ? 'en el rango del filtro' : `del año ${anio}`}{f.clase ? ', solo la clase filtrada' : ''}:</p>
            <a className="btn" href={`/api/formatos/pdf?${qs({ unidad, clase: f.clase, desde: f.desde || `${anio}-01-01`, hasta: f.hasta || `${anio}-12-31` })}`} target="_blank" rel="noreferrer"><Icon n="documento" />Registros consolidados del periodo</a>
            <a className="btn" href={`/api/formatos/pdf?${qs({ unidad, clase: f.clase, desde: f.desde || `${anio}-01-01`, hasta: f.hasta || `${anio}-12-31`, tipo: 'activos' })}`} target="_blank" rel="noreferrer"><Icon n="documento" />Un registro por activo, del periodo</a>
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

function VistaLista({ tareas, hoy }) {
  const [todas, setTodas] = useState(false);
  const l = todas ? tareas : tareas.filter((t) => ['programada', 'en_ejecucion', 'vencida'].includes(t.estadoVisible));
  return (
    <section className="panel">
      <div className="panel-cab"><h2>{todas ? 'Todas las tareas' : 'Pendientes por fecha'}</h2>
        <div className="segmentado"><button aria-pressed={!todas} onClick={() => setTodas(false)}>Pendientes</button><button aria-pressed={todas} onClick={() => setTodas(true)}>Todas</button></div></div>
      {l.length > 0 && <div className="solo-escritorio-bloque"><TablaTareas l={l} hoy={hoy} /></div>}
      {!l.length ? <Vacio titulo="Nada pendiente" texto="No hay tareas programadas con esos filtros." /> : l.map((t) => (
        <Link key={t.id} to={`/cronograma/tarea/${t.id}`} className="tarea-fila solo-movil-bloque">
          <span className="dia"><strong>{t.fecha.slice(8, 10)}</strong><small>{mesCorto(Number(t.fecha.slice(5, 7)) - 1)}</small></span>
          <span style={{ minWidth: 0 }} className="pila-chica">
            <strong className="cortar">{t.nombre}</strong>
            <Avance marcados={t.marcados} total={t.total} />
            <span className="peq tenue">{t.marcados} de {t.total} · {cuandoTexto(t, hoy)}{t.responsable ? ` · ${t.responsable}` : ''}{t.costo ? ` · ${pesos(t.costo)}` : ''}</span>
          </span>
          <PillTarea estado={t.estadoVisible} />
        </Link>
      ))}
    </section>
  );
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
            <button className="enlace" style={{ color: 'inherit', fontWeight: 700 }} onClick={() => setOrden({ k: c.k, asc: orden.k === c.k ? !orden.asc : true })}>{c.t}{orden.k === c.k ? (orden.asc ? ' ▲' : ' ▼') : ''}</button>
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

function VistaPlanes({ d, anio, tareasPlan, onPlan, onCopiar, onGenerar }) {
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Planes de mantenimiento</h2><p>Cada plan genera sus fechas del año. Nada se borra: un plan se desactiva.</p></div>
        {onPlan && <div className="fila envolver"><button className="btn btn-chico" onClick={onGenerar}><Icon n="calendario" t={15} />Generar {anio + 1}</button><button className="btn btn-chico" onClick={onCopiar}><Icon n="copiar" t={15} />Copiar a otra unidad</button></div>}</div>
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

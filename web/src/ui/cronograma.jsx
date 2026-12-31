// Piezas del cronograma: estado de una tarea, leyenda, avance, formulario de plan, tareas próximas y Excel.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import Icon from './Icon.jsx';
import { NombreMotel, estiloMotel } from './motel.jsx';
import { Modal, pesos, useAvisos } from './componentes.jsx';
import { excelEstandar } from './exportar.js';
import { FRECUENCIAS, NOMBRE_FRECUENCIA, NOMBRE_ESTADO_TAREA, fechasDelAnio, diasHasta } from '@logica/cronograma.js';
import { formatoFecha, hoyBogota, MESES } from '@logica/fechas.js';
import { GRUPOS_ACTIVO, NOMBRE_GRUPO } from '@logica/activos.js';
import { plural } from '@logica/texto.js';

export const PillTarea = ({ estado }) => <span className={`pill t-${estado}`}>{NOMBRE_ESTADO_TAREA[estado] || estado}</span>;

export function Leyenda() {
  return (
    <div className="leyenda" aria-label="Convenciones">
      {['programada', 'en_ejecucion', 'terminada', 'verificada', 'vencida'].map((e) => <span key={e}><i className={`marca-tarea t-${e}`} style={{ minWidth: 14, width: 14, height: 14, padding: 0, margin: 0 }} />{NOMBRE_ESTADO_TAREA[e]}</span>)}
    </div>
  );
}

export function Avance({ marcados, total, grande = false }) {
  const pct = total ? Math.round((100 * marcados) / total) : 0;
  return <div className={`avance ${grande ? 'grande' : ''}`} role="progressbar" aria-valuenow={marcados} aria-valuemin={0} aria-valuemax={total} aria-label={`${marcados} de ${total}`}><span style={{ width: `${pct}%` }} /></div>;
}

/** «Faltan 3 días», «Hoy», «Vencida hace 2 días». */
export function cuandoTexto(t, hoy = hoyBogota()) {
  if (t.estadoVisible === 'vencida') { const d = -diasHasta(t.fechaLimite, hoy); return `Vencida hace ${plural(d, 'día', 'días')}`; }
  if (['terminada', 'verificada'].includes(t.estadoVisible)) return t.terminadaEn ? `Terminada el ${formatoFecha(t.terminadaEn)}` : 'Terminada';
  const d = diasHasta(t.fecha, hoy);
  if (d < 0) return t.duracionDias > 1 ? `En curso hasta el ${formatoFecha(t.fechaLimite)}` : 'Hoy';
  return d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : `Faltan ${d} días`;
}

/** Tareas del cronograma que ya se ven en el tablero (X días antes) o vencidas. */
export function TareasProximas({ unidad = null }) {
  const { puede, unidad: unidadDe } = useApp();
  const [l, setL] = useState([]);
  const ve = puede('cronograma');
  const cargar = useCallback(() => { if (ve) api.get(`/api/tareas/proximas${unidad ? `?unidad=${unidad}` : ''}`).then(setL).catch(() => {}); }, [unidad, ve]);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'cronograma', cargar);
  if (!l.length) return null;
  return (
    <section className="pila-chica">
      <div className="fila-entre"><h2 className="seccion-titulo" style={{ margin: 0 }}><Icon n="gantt" t={18} /> Mantenimientos programados</h2><Link className="btn btn-chico btn-fantasma" to="/cronograma">Cronograma</Link></div>
      <div className="proximas-tareas">
        {l.map((t) => (
          <Link key={t.id} to={`/cronograma/tarea/${t.id}`} className={`proxima-tarea con-motel borde-motel ${t.estadoVisible === 'vencida' ? 'vencida' : ''}`} style={estiloMotel(unidadDe(t.unidadId)?.color)}>
            {!unidad && <NombreMotel id={t.unidadId} nombre={t.unidad} />}
            <span className="fila-entre"><PillTarea estado={t.estadoVisible} /><span className="peq tenue">{formatoFecha(t.fecha)}</span></span>
            <strong className="cortar">{t.nombre}</strong>
            <Avance marcados={t.marcados} total={t.total} />
            <span className="peq tenue">{t.marcados} de {t.total} · {cuandoTexto(t)}{t.responsable ? ` · ${t.responsable}` : ''}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

const vacioPlan = (unidadId) => ({ unidadId, nombre: '', claseId: '', alcance: 'todos', activos: [], frecuencia: 'trimestral', inicio: hoyBogota(), cadaDias: 30, fechasManual: [],
  duracionDias: 1, responsableTipo: 'interno', responsableId: null, proveedorId: null, plantillaId: null, actividades: [], mediciones: [], campos: [], fotos: 'opcionales',
  materiales: '', costoEstimado: '', diasAviso: 7, activo: true });

/** Formulario de un plan de mantenimiento (sección 2.1 del documento). */
export function FormPlan({ d0, onCerrar, onListo }) {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState(() => ({ ...vacioPlan(d0.unidadId), ...d0, materiales: d0.materiales || '', costoEstimado: d0.costoEstimado || '' }));
  const [aux, setAux] = useState({ plantillas: [], responsables: [], proveedores: [], activos: [] });
  const [fechaNueva, setFechaNueva] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    Promise.all([api.get('/api/plantillas'), api.get(`/api/responsables?unidad=${d.unidadId}`), api.get('/api/proveedores'), api.get(`/api/activos?unidad=${d.unidadId}`)])
      .then(([plantillas, responsables, proveedores, activos]) => setAux({ plantillas: plantillas.filter((p) => p.activa), responsables, proveedores: proveedores.filter((p) => p.activo), activos }))
      .catch((e) => avisar(e.message, 'error'));
  }, [d.unidadId, avisar]);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const elegirPlantilla = (id) => {
    const p = aux.plantillas.find((x) => x.id === Number(id));
    setD((x) => ({ ...x, plantillaId: p?.id || null, ...(p ? { actividades: p.actividades, mediciones: p.mediciones, campos: p.campos, fotos: p.fotos,
      claseId: x.claseId || p.claseId || '', nombre: x.nombre || p.nombre } : {}) }));
  };
  const anio = Number(hoyBogota().slice(0, 4));
  const vista = useMemo(() => fechasDelAnio({ frecuencia: d.frecuencia, inicio: d.inicio, cadaDias: d.cadaDias, fechasManual: d.fechasManual }, anio), [d.frecuencia, d.inicio, d.cadaDias, d.fechasManual, anio]);
  const activosClase = aux.activos.filter((a) => !d.claseId || a.claseId === Number(d.claseId));
  const nActivos = d.alcance === 'seleccion' ? d.activos.length : activosClase.length;
  const valido = d.nombre.trim().length >= 3 && (d.alcance === 'seleccion' ? d.activos.length > 0 : !!d.claseId)
    && (d.frecuencia === 'manual' ? d.fechasManual.length > 0 : !!d.inicio) && (d.responsableTipo === 'externo' ? !!d.proveedorId : true)
    && d.actividades.every((a) => a.texto.trim()) && d.mediciones.every((m) => m.nombre.trim());
  const guardar = async () => {
    setEnviando(true);
    const cuerpo = { unidadId: d.unidadId, nombre: d.nombre.trim(), claseId: d.claseId ? Number(d.claseId) : null, alcance: d.alcance, activos: d.alcance === 'seleccion' ? d.activos : [],
      frecuencia: d.frecuencia, inicio: d.frecuencia === 'manual' ? null : d.inicio, cadaDias: d.frecuencia === 'dias' ? Number(d.cadaDias) : null, fechasManual: d.frecuencia === 'manual' ? d.fechasManual : [],
      duracionDias: Number(d.duracionDias) || 1, responsableTipo: d.responsableTipo, responsableId: d.responsableTipo === 'interno' ? d.responsableId || null : null,
      proveedorId: d.responsableTipo === 'externo' ? d.proveedorId : null, plantillaId: d.plantillaId || null,
      actividades: d.actividades.map((a, i) => ({ clave: a.clave || `a${i + 1}`, texto: a.texto.trim() })), mediciones: d.mediciones.map((m, i) => ({ ...m, clave: m.clave || `m${i + 1}`, nombre: m.nombre.trim() })),
      campos: d.campos, fotos: d.fotos, materiales: d.materiales.trim() || null, costoEstimado: Number(d.costoEstimado) || 0, diasAviso: Number(d.diasAviso) || 0 };
    try {
      const r = d0.id ? await api.put(`/api/planes/${d0.id}`, { ...cuerpo, activo: d.activo }) : await api.post('/api/planes', cuerpo);
      avisar(d0.id ? 'Plan guardado. Las fechas futuras se actualizaron.' : `Plan creado: ${plural(r.tareas, 'tarea programada', 'tareas programadas')}.`);
      onListo(r);
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  const nuevaActividad = () => set('actividades', [...d.actividades, { clave: `a${Date.now().toString(36)}`, texto: '' }]);
  const nuevaMedicion = () => set('mediciones', [...d.mediciones, { clave: `m${Date.now().toString(36)}`, nombre: '', unidad: '', obligatoria: false }]);
  return (
    <Modal ancho titulo={d0.id ? 'Editar plan' : 'Nuevo plan de mantenimiento'} descripcion={catalogo.unidades.find((u) => u.id === d.unidadId)?.nombre} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!valido || enviando} onClick={guardar}>{enviando ? 'Guardando…' : 'Guardar'}</button></>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Formato (plantilla)</span>
          <select className="entrada" value={d.plantillaId ?? ''} onChange={(e) => elegirPlantilla(e.target.value)}>
            <option value="">Sin formato</option>{aux.plantillas.map((p) => <option key={p.id} value={p.id}>{p.nombre} ({p.codigo})</option>)}</select>
          <small>Trae las actividades y mediciones; luego se pueden ajustar.</small></label>
        <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre} onChange={(e) => set('nombre', e.target.value)} maxLength={100} placeholder="Mantenimiento preventivo de aires" /></label>
      </div>
      <div className="grupo-datos"><h3>Qué se mantiene</h3>
        <div className="rejilla-campos">
          <label className="campo"><span>Tipo de activo</span>
            <select className="entrada" value={d.claseId ?? ''} onChange={(e) => setD({ ...d, claseId: e.target.value ? Number(e.target.value) : '', activos: [] })}>
              <option value="">Elegir…</option>
              {GRUPOS_ACTIVO.map((g) => <optgroup key={g} label={NOMBRE_GRUPO[g]}>{catalogo.clasesActivo.filter((c) => c.grupo === g && c.activa).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</optgroup>)}
            </select></label>
          <div className="campo"><span>Activos incluidos</span>
            <div className="segmentado"><button aria-pressed={d.alcance === 'todos'} onClick={() => set('alcance', 'todos')}>Todos los de ese tipo</button><button aria-pressed={d.alcance === 'seleccion'} onClick={() => set('alcance', 'seleccion')}>Elegir</button></div>
            <small>{plural(nActivos, 'activo', 'activos')}{d.alcance === 'todos' ? ' (los que se agreguen después también entran)' : ''}</small></div>
        </div>
        {d.alcance === 'seleccion' && (
          <div className="campos-clase" style={{ maxHeight: 220, overflow: 'auto' }}>
            {!activosClase.length && <p className="tenue peq">No hay activos de ese tipo en la unidad.</p>}
            {activosClase.map((a) => (
              <label key={a.id} className="casilla-check peq"><input type="checkbox" checked={d.activos.includes(a.id)} onChange={(e) => set('activos', e.target.checked ? [...d.activos, a.id] : d.activos.filter((x) => x !== a.id))} />
                <span className="codigo-activo">{a.codigo}</span> {a.nombre}</label>
            ))}
          </div>
        )}
      </div>
      <div className="grupo-datos"><h3>Cuándo</h3>
        <div className="rejilla-campos">
          <label className="campo"><span>Frecuencia</span><select className="entrada" value={d.frecuencia} onChange={(e) => set('frecuencia', e.target.value)}>{FRECUENCIAS.map((f) => <option key={f} value={f}>{NOMBRE_FRECUENCIA[f]}</option>)}</select></label>
          {d.frecuencia !== 'manual' && <label className="campo"><span>Primera fecha</span><input className="entrada" type="date" value={d.inicio || ''} onChange={(e) => set('inicio', e.target.value)} /></label>}
          {d.frecuencia === 'dias' && <label className="campo"><span>Cada cuántos días</span><input className="entrada" type="number" min="1" max="730" value={d.cadaDias} onChange={(e) => set('cadaDias', e.target.value)} /></label>}
          <label className="campo"><span>Duración (días para terminarla)</span><input className="entrada" type="number" min="1" max="120" value={d.duracionDias} onChange={(e) => set('duracionDias', e.target.value)} /></label>
          <label className="campo"><span>Aparece en el tablero (días antes)</span><input className="entrada" type="number" min="0" max="90" value={d.diasAviso} onChange={(e) => set('diasAviso', e.target.value)} /></label>
        </div>
        {d.frecuencia === 'manual' && (
          <div className="pila-chica">
            <div className="fila envolver">
              <input className="entrada" type="date" value={fechaNueva} onChange={(e) => setFechaNueva(e.target.value)} style={{ width: 'auto' }} />
              <button className="btn" disabled={!fechaNueva} onClick={() => { set('fechasManual', [...new Set([...d.fechasManual, fechaNueva.slice(5)])].sort()); setFechaNueva(''); }}><Icon n="mas" t={15} />Agregar fecha</button>
            </div>
            <div className="nombres-rapidos">{d.fechasManual.map((f) => <button key={f} className="chip" onClick={() => set('fechasManual', d.fechasManual.filter((x) => x !== f))}>{f.split('-').reverse().join('/')}<Icon n="cerrar" t={12} /></button>)}</div>
            <small className="tenue">Se repiten cada año (día y mes).</small>
          </div>
        )}
        <p className="peq suave"><Icon n="calendario" t={14} style={{ verticalAlign: '-2px' }} /> {anio}: {vista.length ? vista.slice(0, 14).map((f) => formatoFecha(f).slice(0, 5)).join(', ') + (vista.length > 14 ? ` y ${vista.length - 14} más` : '') : 'ninguna fecha este año'}</p>
      </div>
      <div className="grupo-datos"><h3>Quién</h3>
        <div className="rejilla-campos">
          <div className="campo"><span>Responsable</span>
            <div className="segmentado"><button aria-pressed={d.responsableTipo === 'interno'} onClick={() => set('responsableTipo', 'interno')}>Interno</button><button aria-pressed={d.responsableTipo === 'externo'} onClick={() => set('responsableTipo', 'externo')}>Proveedor externo</button></div></div>
          {d.responsableTipo === 'interno' ? (
            <label className="campo"><span>Persona</span><select className="entrada" value={d.responsableId ?? ''} onChange={(e) => set('responsableId', e.target.value ? Number(e.target.value) : null)}>
              <option value="">Sin asignar (lo ve todo mantenimiento)</option>{aux.responsables.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.enTurno ? ' · de turno hoy' : ''}</option>)}</select></label>
          ) : (
            <label className="campo"><span>Proveedor</span><select className="entrada" value={d.proveedorId ?? ''} onChange={(e) => set('proveedorId', e.target.value ? Number(e.target.value) : null)}>
              <option value="">Elegir…</option>{aux.proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.especialidad ? ` · ${p.especialidad}` : ''}</option>)}</select>
              <small>Al terminar se adjunta su informe o certificado.</small></label>
          )}
        </div>
      </div>
      <div className="grupo-datos"><h3>Actividades en cada activo</h3>
        <div className="pila-chica">
          {d.actividades.map((a, i) => (
            <div key={a.clave} className="fila"><span className="tenue peq" style={{ width: 18 }}>{i + 1}.</span>
              <input className="entrada crece" value={a.texto} onChange={(e) => set('actividades', d.actividades.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x)))} maxLength={150} placeholder="Ej.: Lavado de filtros" />
              <button className="btn btn-icono btn-fantasma" onClick={() => set('actividades', d.actividades.filter((_, j) => j !== i))} aria-label="Quitar actividad"><Icon n="cerrar" /></button></div>
          ))}
          <button className="btn btn-chico" onClick={nuevaActividad}><Icon n="mas" t={15} />Agregar actividad</button>
        </div>
      </div>
      <div className="grupo-datos"><h3>Mediciones</h3>
        <div className="pila-chica">
          {d.mediciones.map((m, i) => (
            <div key={m.clave} className="fila envolver">
              <input className="entrada crece" value={m.nombre} onChange={(e) => set('mediciones', d.mediciones.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))} maxLength={80} placeholder="Presión del refrigerante" style={{ minWidth: 150 }} />
              <input className="entrada" value={m.unidad} onChange={(e) => set('mediciones', d.mediciones.map((x, j) => (j === i ? { ...x, unidad: e.target.value } : x)))} maxLength={12} placeholder="psi" style={{ width: 80 }} />
              <label className="casilla-check peq"><input type="checkbox" checked={!!m.obligatoria} onChange={(e) => set('mediciones', d.mediciones.map((x, j) => (j === i ? { ...x, obligatoria: e.target.checked } : x)))} />Obligatoria</label>
              <button className="btn btn-icono btn-fantasma" onClick={() => set('mediciones', d.mediciones.filter((_, j) => j !== i))} aria-label="Quitar medición"><Icon n="cerrar" /></button>
            </div>
          ))}
          <button className="btn btn-chico" onClick={nuevaMedicion}><Icon n="mas" t={15} />Agregar medición</button>
        </div>
      </div>
      <div className="rejilla-campos">
        <label className="campo"><span>Fotos antes y después</span><select className="entrada" value={d.fotos} onChange={(e) => set('fotos', e.target.value)}>
          <option value="opcionales">Opcionales</option><option value="obligatorias">Obligatorias</option><option value="no">No se piden</option></select></label>
        <label className="campo"><span>Costo estimado por activo</span><input className="entrada" type="number" min="0" step="1000" value={d.costoEstimado} onChange={(e) => set('costoEstimado', e.target.value)} />
          {Number(d.costoEstimado) > 0 && <small>Año: {pesos(Number(d.costoEstimado) * nActivos * vista.length)} ({plural(vista.length, 'fecha', 'fechas')} × {plural(nActivos, 'activo', 'activos')})</small>}</label>
      </div>
      <label className="campo"><span>Materiales</span><textarea className="entrada" rows={2} value={d.materiales} onChange={(e) => set('materiales', e.target.value)} maxLength={1000} placeholder="Gas refrigerante, filtros…" /></label>
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activo} onChange={(e) => set('activo', e.target.checked)} />Activo (al desactivarlo se cancelan las fechas futuras que nadie ha empezado; nada se borra)</label>}
    </Modal>
  );
}

/** Excel del cronograma: hoja con el cuadro anual (P = programado, E = ejecutado) y hoja con el detalle de cada tarea. Una pareja por unidad. */
export async function exportarCronogramaExcel({ anio, planes, tareas, unidades }) {
  const hojas = [];
  for (const u of unidades) {
    const ps = planes.filter((p) => p.unidadId === u.id);
    const ts = tareas.filter((t) => t.unidadId === u.id);
    const sufijo = unidades.length > 1 ? ` ${u.sigla}` : '';
    const cuadro = [['N.º', 'Mantenimiento', 'Tipo de activo', 'Activos', 'Frecuencia', 'Responsable', '', ...MESES.map((m) => m[0].toUpperCase() + m.slice(1, 3))]];
    ps.forEach((p, i) => {
      const delPlan = ts.filter((t) => t.planId === p.id);
      const porMes = (k, f) => delPlan.filter((t) => Number(t.fecha.slice(5, 7)) === k + 1).map(f).filter(Boolean).join(', ');
      cuadro.push([i + 1, p.nombre, p.clase || 'Selección', p.nActivos, p.nombreFrecuencia, p.responsable || '', 'P', ...MESES.map((_, k) => porMes(k, (t) => Number(t.fecha.slice(8, 10))))]);
      cuadro.push(['', '', '', '', '', '', 'E', ...MESES.map((_, k) => porMes(k, (t) => (['terminada', 'verificada'].includes(t.estado) ? Number(String(t.terminadaDia || '').slice(8, 10)) : t.estadoVisible === 'vencida' ? 'Vencida' : '')))]);
    });
    const detalle = [['Código', 'Tarea', 'Mantenimiento', 'Fecha programada', 'Fecha límite', 'Fecha real (terminada)', 'Estado', 'Responsable', 'Activos atendidos', 'Activos incluidos', 'No realizados', 'Costo', 'Fecha movida (motivo)']];
    for (const t of ts) detalle.push([t.codigo, t.nombre, t.plan, t.fecha, t.fechaLimite, t.terminadaDia || '', NOMBRE_ESTADO_TAREA[t.estadoVisible],
      t.responsable || '', t.marcados, t.total, t.noRealizados, t.costo, t.fecha !== t.fechaOriginal ? `${t.fechaOriginal} → ${t.fecha}: ${t.motivoCambio || ''}` : '']);
    hojas.push({ nombre: `Cronograma${sufijo}`.slice(0, 31), filas: cuadro }, { nombre: `Detalle${sufijo}`.slice(0, 31), filas: detalle });
  }
  await excelEstandar(hojas, { titulo: `Cronograma anual de mantenimiento ${anio}`, unidad: unidades.map((u) => u.nombre).join(', '),
    rango: 'P = programado (día del mes) · E = ejecutado (día en que se terminó)', archivo: `Cronograma ${unidades.length === 1 ? unidades[0].sigla : 'consolidado'} ${anio}` });
}

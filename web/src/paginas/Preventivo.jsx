// Mantenimiento preventivo programado: tareas que se repiten; el sistema crea el pendiente en la fecha.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Modal, PillEstado, Vacio, useAvisos, useConfirmar } from '../ui/componentes.jsx';
import { formatoFecha, hoyBogota, sumarDias } from '@logica/fechas.js';

const UNIDAD = { dias: ['día', 'días'], semanas: ['semana', 'semanas'], meses: ['mes', 'meses'] };
export const frecuencia = (cada, u) => (cada === 1 ? `Cada ${UNIDAD[u][0]}` : `Cada ${cada} ${UNIDAD[u][1]}`);

/** Mantenimiento preventivo por ubicación y categoría (crea pendientes que se repiten). Desde 10.2.1 es una vista del Cronograma. */
export default function Preventivo({ embebido = false }) {
  const { catalogo, unidadSel } = useApp();
  const avisar = useAvisos();
  const [confirmar, nodoConfirmar] = useConfirmar();
  const [lista, setLista] = useState(null);
  const [editar, setEditar] = useState(null);
  const cargar = useCallback(() => api.get('/api/preventivos').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const hoy = hoyBogota();
  const filas = (lista || []).filter((p) => !unidadSel || p.unidadId === unidadSel);
  const generar = async (p) => {
    if (!(await confirmar('Crear el pendiente ahora', `Se creará ya el pendiente «${p.titulo}». La próxima fecha programada no cambia.`, 'Crear ahora'))) return;
    try { const r = await api.post(`/api/preventivos/${p.id}/generar`); avisar(`Creado ${r.codigo}.`); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const nuevo = () => setEditar({ ubicacionId: '', categoriaId: '', equipoId: '', titulo: '', descripcion: '', prioridad: 'normal', cada: 1, unidadTiempo: 'meses', proxima: sumarDias(hoy, 1), responsableId: '', activo: true, unidadId: unidadSel || catalogo.unidades[0]?.id });
  return (
    <>
      {!embebido && (
        <Cabecera titulo="Mantenimiento preventivo" sub="Tareas que se repiten">
          <button className="btn btn-primario" onClick={nuevo}><Icon n="mas" /><span className="solo-escritorio">Nueva tarea</span></button>
        </Cabecera>
      )}
      <div className={embebido ? 'pila' : 'contenido'}>
        <div className="fila-entre envolver">
          <p className="suave peq" style={{ maxWidth: 720 }}>Pendientes que se repiten por habitación o área (filtros de la campana, bomba del jacuzzi…). Cada día, a primera hora, Logbook crea el pendiente de las que llegan a su fecha (asignado si tiene responsable) y calcula la siguiente. Los mantenimientos por tipo de activo, con formato y firmas, van en «Planes».</p>
          {embebido && <button className="btn btn-primario" onClick={nuevo}><Icon n="mas" />Nueva tarea repetitiva</button>}
        </div>
        {!lista ? <Cargando /> : !filas.length ? <div className="panel"><Vacio icono="repetir" titulo="Sin tareas programadas" texto="Programe lo que se repite: filtros de aires cada mes, jacuzzis, motobombas, calentadores, extintores." accion={<button className="btn btn-primario" onClick={nuevo}><Icon n="mas" />Nueva tarea</button>} /></div> : (
          <div className="lista-tarjetas">
            {filas.map((p) => (
              <div key={p.id} className="panel panel-cuerpo pila-chica" style={{ opacity: p.activo ? 1 : 0.6 }}>
                <div className="fila-entre">
                  <strong>{p.titulo}</strong>
                  <button className="btn btn-chico btn-icono" onClick={() => setEditar({ ...p, equipoId: p.equipoId || '', responsableId: p.responsableId || '', descripcion: p.descripcion || '' })} aria-label="Editar"><Icon n="editar" t={15} /></button>
                </div>
                <div className="peq suave">{p.ubicacionClase === 'habitacion' ? `Hab. ${p.ubicacion}` : p.ubicacion} · {p.unidad}{p.equipo ? ` · ${p.equipo}` : ''}</div>
                <div className="fila envolver">
                  <span className="pill"><Icon n="repetir" t={12} />{frecuencia(p.cada, p.unidadTiempo)}</span>
                  <span className={`pill ${p.proxima <= hoy ? 'estado-reabierto' : ''}`}><Icon n="calendario" t={12} />Próxima: {formatoFecha(p.proxima)}</span>
                  {!p.activo && <span className="pill">Pausada</span>}
                </div>
                <div className="peq tenue"><Icon n="persona" t={13} /> {p.responsable || 'Sin responsable (queda sin asignar)'}</div>
                {p.ultimoReporte && <div className="peq">Último: <Link to={`/pendiente/${p.ultimoReporte.id}`} className="codigo">{p.ultimoReporte.codigo}</Link> <PillEstado estado={p.ultimoReporte.estado} /></div>}
                {p.activo && <div><button className="btn btn-chico" onClick={() => generar(p)}><Icon n="play" t={14} />Crear ahora</button></div>}
              </div>
            ))}
          </div>
        )}
      </div>
      {editar && <FormPreventivo d0={editar} onCerrar={() => setEditar(null)} onListo={() => { setEditar(null); cargar(); }} />}
      {nodoConfirmar}
    </>
  );
}

function FormPreventivo({ d0, onCerrar, onListo }) {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState(d0);
  const [equipos, setEquipos] = useState([]);
  const [responsables, setResponsables] = useState([]);
  const unidadId = Number(d.unidadId) || null;
  useEffect(() => {
    if (!unidadId) return;
    api.get(`/api/activos?unidad=${unidadId}`).then(setEquipos).catch(() => setEquipos([]));
    api.get(`/api/responsables?unidad=${unidadId}`).then(setResponsables).catch(() => setResponsables([]));
  }, [unidadId]);
  const ubicaciones = catalogo.ubicaciones.filter((u) => u.activa && u.unidadId === unidadId);
  const valido = d.ubicacionId && d.categoriaId && d.titulo.trim().length >= 3 && Number(d.cada) >= 1 && d.proxima;
  const guardar = async () => {
    const cuerpo = { ubicacionId: Number(d.ubicacionId), categoriaId: Number(d.categoriaId), equipoId: d.equipoId ? Number(d.equipoId) : null, titulo: d.titulo.trim(),
      descripcion: d.descripcion?.trim() || null, prioridad: d.prioridad, cada: Number(d.cada), unidadTiempo: d.unidadTiempo, proxima: d.proxima,
      responsableId: d.responsableId ? Number(d.responsableId) : null };
    try {
      if (d0.id) await api.put(`/api/preventivos/${d0.id}`, { ...cuerpo, activo: d.activo }); else await api.post('/api/preventivos', cuerpo);
      avisar('Tarea guardada.'); onListo();
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo={d0.id ? 'Editar tarea preventiva' : 'Nueva tarea preventiva'} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!valido} onClick={guardar}>Guardar</button></>}>
      <label className="campo"><span>Qué hay que hacer</span><input className="entrada" value={d.titulo} onChange={(e) => setD({ ...d, titulo: e.target.value })} maxLength={80} placeholder="Ej.: Limpiar filtros de los aires" /></label>
      <div className="rejilla-campos">
        {catalogo.unidades.length > 1 && <label className="campo"><span>Unidad</span>
          <select className="entrada" value={d.unidadId || ''} onChange={(e) => setD({ ...d, unidadId: Number(e.target.value), ubicacionId: '', equipoId: '', responsableId: '' })}>
            {catalogo.unidades.filter((u) => u.activa).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
        <label className="campo"><span>Ubicación</span>
          <select className="entrada" value={d.ubicacionId} onChange={(e) => setD({ ...d, ubicacionId: e.target.value })}><option value="">Elija…</option>
            {ubicaciones.map((u) => <option key={u.id} value={u.id}>{u.clase === 'habitacion' ? `Hab. ${u.nombre}` : u.nombre}</option>)}</select></label>
        <label className="campo"><span>Categoría</span>
          <select className="entrada" value={d.categoriaId} onChange={(e) => setD({ ...d, categoriaId: e.target.value })}><option value="">Elija…</option>
            {catalogo.categorias.filter((c) => c.activa).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label className="campo"><span>Equipo (opcional)</span>
          <select className="entrada" value={d.equipoId} onChange={(e) => setD({ ...d, equipoId: e.target.value })}><option value="">Ninguno</option>
            {equipos.map((q) => <option key={q.id} value={q.id}>{q.codigo} · {q.nombre}</option>)}</select></label>
        <label className="campo"><span>Cada</span><input className="entrada" type="number" min="1" max="365" value={d.cada} onChange={(e) => setD({ ...d, cada: e.target.value })} /></label>
        <label className="campo"><span>Periodo</span>
          <select className="entrada" value={d.unidadTiempo} onChange={(e) => setD({ ...d, unidadTiempo: e.target.value })}><option value="dias">días</option><option value="semanas">semanas</option><option value="meses">meses</option></select></label>
        <label className="campo"><span>Próxima fecha</span><input className="entrada" type="date" value={d.proxima} onChange={(e) => setD({ ...d, proxima: e.target.value })} /></label>
        <label className="campo"><span>Prioridad</span>
          <select className="entrada" value={d.prioridad} onChange={(e) => setD({ ...d, prioridad: e.target.value })}>{catalogo.prioridades.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}</select></label>
        <label className="campo"><span>Responsable</span>
          <select className="entrada" value={d.responsableId} onChange={(e) => setD({ ...d, responsableId: e.target.value })}><option value="">Sin asignar</option>
            {responsables.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.enTurno ? ' · de turno hoy' : ''}</option>)}</select></label>
      </div>
      <label className="campo"><span>Instrucciones (opcional)</span><textarea className="entrada" rows={2} maxLength={1000} value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} /></label>
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} />Activa (pausada no crea pendientes)</label>}
    </Modal>
  );
}

// Rutinas programadas: lo que se repite; el sistema crea la rutina en su fecha, con su lista de verificación (§7).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Modal, Vacio, useAvisos, useConfirmar } from '../ui/componentes.jsx';
import { ChipsMotel, NombreMotel, estiloMotel } from '../ui/motel.jsx';
import { SelectorUbicacion } from '../ui/lugares.jsx';
import { PillRutina } from '../ui/rutinas.jsx';
import { Enlace } from '../ui/ventana.jsx';
import { listaDe } from '@logica/rutinas.js';
import { formatoFecha, hoyBogota, sumarDias } from '@logica/fechas.js';

const UNIDAD = { dias: ['día', 'días'], semanas: ['semana', 'semanas'], meses: ['mes', 'meses'] };
export const frecuencia = (cada, u) => (cada === 1 ? `Cada ${UNIDAD[u][0]}` : `Cada ${cada} ${UNIDAD[u][1]}`);

/** Mantenimiento preventivo por ubicación y categoría (crea rutinas). Desde 10.2.1 es una vista del Cronograma. */
export default function Preventivo({ embebido = false, unidad: fija = null }) {
  const { unidadesActivas } = useApp();
  const [elegida, setElegida] = useState(null);
  const unidadSel = fija || elegida;
  const avisar = useAvisos();
  const [confirmar, nodoConfirmar] = useConfirmar();
  const [lista, setLista] = useState(null);
  const [editar, setEditar] = useState(null);
  const cargar = useCallback(() => api.get('/api/preventivos').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const hoy = hoyBogota();
  const filas = (lista || []).filter((p) => !unidadSel || p.unidadId === unidadSel);
  const generar = async (p) => {
    if (!(await confirmar('Crear la rutina ahora', `Se creará ya la rutina «${p.titulo}». La próxima fecha programada no cambia.`, 'Crear ahora'))) return;
    try { const r = await api.post(`/api/preventivos/${p.id}/generar`); avisar(`Creado ${r.codigo}.`); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const nuevo = () => setEditar({ ubicacionId: '', categoriaId: '', equipoId: '', titulo: '', descripcion: '', prioridad: 'normal', cada: 1, unidadTiempo: 'meses', proxima: sumarDias(hoy, 1), responsableId: '', activo: true, lista: null, unidadId: unidadSel || (unidadesActivas.length === 1 ? unidadesActivas[0].id : '') });
  return (
    <>
      {!embebido && (
        <Cabecera titulo="Rutinas programadas" sub="Lo que se repite">
          <button className="btn btn-primario" onClick={nuevo}><Icon n="mas" /><span className="solo-escritorio">Nueva rutina</span></button>
        </Cabecera>
      )}
      <div className={embebido ? 'pila' : 'contenido'}>
        <div className="fila-entre envolver">
          <p className="suave peq" style={{ maxWidth: 720 }}>Lo que se repite por habitación o área: piscinas, plantas, filtros… Cada día, a primera hora, Logbook crea la rutina de lo que toca y aparece en «Rutinas de hoy» de quien la hace, con su lista de verificación. Si no se hace, queda como «No realizada» y no se acumula. Los mantenimientos por tipo de activo, con formato y firmas, van en «Planes».</p>
          {embebido && <button className="btn btn-primario" onClick={nuevo}><Icon n="mas" />Nueva rutina</button>}
        </div>
        {!fija && <ChipsMotel valor={elegida} onCambio={setElegida} />}
        {!lista ? <Cargando /> : !filas.length ? <div className="panel"><Vacio icono="repetir" titulo="Sin rutinas programadas" texto="Programe lo que se repite: filtros de aires cada mes, jacuzzis, motobombas, calentadores, extintores." accion={<button className="btn btn-primario" onClick={nuevo}><Icon n="mas" />Nueva rutina</button>} /></div> : (
          <div className="lista-tarjetas">
            {filas.map((p) => (
              <div key={p.id} className="panel panel-cuerpo pila-chica con-motel borde-motel" style={{ opacity: p.activo ? 1 : 0.6, ...estiloMotel(unidadesActivas.find((u) => u.id === p.unidadId)?.color) }}>
                <div className="fila-entre">
                  <div>{!fija && <NombreMotel id={p.unidadId} nombre={p.unidad} />}<strong className="lugar">{p.ubicacionClase === 'habitacion' ? `Hab. ${p.ubicacion}` : p.ubicacion}</strong><strong>{p.titulo}</strong></div>
                  <button className="btn btn-chico btn-icono" onClick={() => setEditar({ ...p, equipoId: p.equipoId || '', responsableId: p.responsableId || '', descripcion: p.descripcion || '' })} aria-label="Editar"><Icon n="editar" t={15} /></button>
                </div>
                {p.equipo && <div className="peq suave">{p.equipo}</div>}
                <div className="peq suave"><Icon n="lista" t={13} /> {listaDe(p.titulo, p.lista).map((x) => x.texto).join(', ')}</div>
                <div className="fila envolver">
                  <span className="pill"><Icon n="repetir" t={12} />{frecuencia(p.cada, p.unidadTiempo)}</span>
                  <span className={`pill ${p.proxima <= hoy ? 'estado-reabierto' : ''}`}><Icon n="calendario" t={12} />Próxima: {formatoFecha(p.proxima)}</span>
                  {!p.activo && <span className="pill">Pausada</span>}
                </div>
                <div className="peq tenue"><Icon n="persona" t={13} /> {p.responsable || 'Sin responsable (la ve todo el equipo del motel)'}</div>
                {p.ultimaRutina && <div className="peq">Última: <Enlace to={`/rutina/${p.ultimaRutina.id}`} className="codigo">{p.ultimaRutina.codigo}</Enlace> <PillRutina estado={p.ultimaRutina.estado} /></div>}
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
  const puntos = d.lista || listaDe(d.titulo, null);
  const fijarPuntos = (l) => setD({ ...d, lista: l });
  const valido = d.ubicacionId && d.categoriaId && d.titulo.trim().length >= 3 && Number(d.cada) >= 1 && d.proxima && puntos.length > 0 && puntos.every((x) => x.texto.trim());
  const guardar = async () => {
    const cuerpo = { ubicacionId: Number(d.ubicacionId), categoriaId: Number(d.categoriaId), equipoId: d.equipoId ? Number(d.equipoId) : null, titulo: d.titulo.trim(),
      descripcion: d.descripcion?.trim() || null, prioridad: d.prioridad, cada: Number(d.cada), unidadTiempo: d.unidadTiempo, proxima: d.proxima,
      responsableId: d.responsableId ? Number(d.responsableId) : null, lista: d.lista ? d.lista.map(({ clave, texto, tipo, unidad }) => ({ ...(clave ? { clave } : {}), texto: texto.trim(), tipo, ...(unidad ? { unidad } : {}) })) : null };
    try {
      if (d0.id) await api.put(`/api/preventivos/${d0.id}`, { ...cuerpo, activo: d.activo }); else await api.post('/api/preventivos', cuerpo);
      avisar('Rutina guardada.'); onListo();
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo={d0.id ? 'Editar rutina' : 'Nueva rutina'} onCerrar={onCerrar} sucio={d !== d0}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!valido} onClick={guardar}>Guardar</button></>}>
      <label className="campo"><span>Qué hay que hacer</span><input className="entrada" value={d.titulo} onChange={(e) => setD({ ...d, titulo: e.target.value })} maxLength={80} placeholder="Ej.: Revisar la piscina" /></label>
      <div className="rejilla-campos">
        <div className="campo"><span>Habitación o área</span><SelectorUbicacion libre={!d0.id} unidadId={unidadId} valor={d.ubicacionId} vacio="Elegir…"
          onCambio={(v, u) => setD({ ...d, ubicacionId: v || '', ...(u && u.unidadId !== unidadId ? { unidadId: u.unidadId, equipoId: '', responsableId: '' } : {}) })} /></div>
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
      <div className="grupo-datos"><h3>Lista de verificación</h3>
        {puntos.map((x, i) => (
          <div key={x.clave || i} className="fila" style={{ marginBottom: '.4rem' }}>
            <input className="entrada crece" value={x.texto} maxLength={80} aria-label={`Punto ${i + 1}`} onChange={(e) => fijarPuntos(puntos.map((y, k) => (k === i ? { ...y, texto: e.target.value } : y)))} />
            <select className="entrada" style={{ width: 'auto' }} value={x.tipo} aria-label={`Tipo del punto ${i + 1}`} onChange={(e) => fijarPuntos(puntos.map((y, k) => (k === i ? { ...y, tipo: e.target.value } : y)))}>
              <option value="si">Bien o mal</option><option value="numero">Número</option><option value="foto">Foto</option></select>
            <button type="button" className="btn btn-icono" disabled={puntos.length === 1} onClick={() => fijarPuntos(puntos.filter((_, k) => k !== i))} aria-label={`Quitar ${x.texto}`}><Icon n="cerrar" t={16} /></button>
          </div>
        ))}
        {puntos.length < 15 && <button type="button" className="btn btn-chico" onClick={() => fijarPuntos([...puntos, { clave: `n${Date.now()}`, texto: '', tipo: 'si' }])}><Icon n="mas" t={15} />Agregar punto</button>}
      </div>
      <label className="campo"><span>Instrucciones (opcional)</span><textarea className="entrada" rows={2} maxLength={1000} value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} /></label>
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} />Activa (pausada no crea rutinas)</label>}
    </Modal>
  );
}

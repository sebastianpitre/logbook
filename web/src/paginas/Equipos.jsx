// Hoja de vida de equipos: aires, TV, motobombas, calentadores y jacuzzis con marca, compra, garantía y todos sus arreglos.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { Cabecera, SelectorUnidad } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Indicador, Modal, PillEstado, Vacio, normalizar, pesos, useAvisos } from '../ui/componentes.jsx';
import { formatoFecha, hoyBogota } from '@logica/fechas.js';
import { frecuencia } from './Preventivo.jsx';

const garantia = (g) => {
  if (!g) return null;
  return g >= hoyBogota() ? { t: `En garantía hasta ${formatoFecha(g)}`, c: 'estado-terminado' } : { t: `Garantía vencida (${formatoFecha(g)})`, c: '' };
};

export default function Equipos() {
  const { id } = useParams();
  return id ? <HojaDeVida id={id} /> : <ListaEquipos />;
}

function ListaEquipos() {
  const { unidadSel, setUnidadSel, puede } = useApp();
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [buscar, setBuscar] = useState('');
  const [inactivos, setInactivos] = useState(false);
  const [editar, setEditar] = useState(null);
  const cargar = useCallback(() => api.get(`/api/equipos${inactivos ? '?todos=1' : ''}`).then(setLista).catch((e) => avisar(e.message, 'error')), [avisar, inactivos]);
  useEffect(() => { cargar(); }, [cargar]);
  const filas = useMemo(() => (lista || []).filter((e) => (!unidadSel || e.unidadId === unidadSel)
    && (!buscar || normalizar(`${e.tipo} ${e.nombre} ${e.marca} ${e.ubicacion}`).includes(normalizar(buscar)))), [lista, unidadSel, buscar]);
  const porTipo = useMemo(() => { const m = new Map(); for (const e of filas) m.set(e.tipo, [...(m.get(e.tipo) || []), e]); return [...m.entries()]; }, [filas]);
  return (
    <>
      <Cabecera titulo="Equipos" sub="Hoja de vida">
        <SelectorUnidad valor={unidadSel} onCambio={setUnidadSel} compacto />
        {puede('editarEquipos') && <button className="btn btn-primario" onClick={() => setEditar({ unidadId: unidadSel || '', ubicacionId: '', tipo: '', nombre: '', marca: '', modelo: '', serie: '', fechaCompra: '', garantiaHasta: '', notas: '', activo: true })}><Icon n="mas" /><span className="solo-escritorio">Nuevo equipo</span></button>}
      </Cabecera>
      <div className="contenido">
        <div className="fila envolver">
          <input className="entrada crece" type="search" placeholder="Buscar por tipo, nombre, marca o ubicación" value={buscar} onChange={(e) => setBuscar(e.target.value)} style={{ minWidth: 200 }} />
          <label className="casilla-check peq"><input type="checkbox" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} />Ver dados de baja</label>
        </div>
        {!lista ? <Cargando /> : !filas.length ? <div className="panel"><Vacio icono="caja" titulo="Sin equipos" texto="Registre aires, TV, motobombas, calentadores y jacuzzis para llevar su hoja de vida." /></div> : porTipo.map(([tipo, l]) => (
          <section key={tipo} className="panel">
            <div className="panel-cab"><h2>{tipo} <span className="tenue peq">({l.length})</span></h2></div>
            <ul className="lista-simple panel-cuerpo">
              {l.map((e) => {
                const g = garantia(e.garantiaHasta);
                return (
                  <li key={e.id} className={e.activo ? '' : 'inactivo'}>
                    <Icon n="caja" />
                    <Link to={`/equipos/${e.id}`} className="crece" style={{ textDecoration: 'none', color: 'inherit' }}>
                      <strong>{e.nombre || e.tipo}</strong>
                      <span className="tenue peq" style={{ display: 'block' }}>{[e.ubicacion && (e.ubicacionClase === 'habitacion' ? `Hab. ${e.ubicacion}` : e.ubicacion), e.unidad, e.marca].filter(Boolean).join(' · ')}</span>
                    </Link>
                    {e.abiertos > 0 && <span className="pill estado-reabierto">{e.abiertos} abierto{e.abiertos > 1 ? 's' : ''}</span>}
                    <span className="pill" title="Arreglos registrados"><Icon n="herramienta" t={12} />{e.arreglos}</span>
                    {g && <span className={`pill ${g.c} solo-escritorio`}>{g.t}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {editar && <FormEquipo d0={editar} onCerrar={() => setEditar(null)} onListo={() => { setEditar(null); cargar(); }} />}
    </>
  );
}

function HojaDeVida({ id }) {
  const { puede } = useApp();
  const [e, setE] = useState(null);
  const [error, setError] = useState('');
  const [editar, setEditar] = useState(false);
  const cargar = useCallback(() => api.get(`/api/equipos/${id}`).then(setE).catch((x) => setError(x.message)), [id]);
  useEffect(() => { cargar(); }, [cargar]);
  if (error) return <><Cabecera titulo="Equipo" volver="/equipos" /><div className="contenido"><div className="banda peligro">{error}</div></div></>;
  if (!e) return <><Cabecera titulo="Equipo" volver="/equipos" /><Cargando /></>;
  const g = garantia(e.garantiaHasta);
  return (
    <>
      <Cabecera titulo={e.nombre || e.tipo} sub={`${e.tipo} · ${e.unidad}`} volver="/equipos">
        {puede('editarEquipos') && <button className="btn" onClick={() => setEditar(true)}><Icon n="editar" /><span className="solo-escritorio">Editar</span></button>}
      </Cabecera>
      <div className="contenido estrecho">
        <section className="panel panel-cuerpo pila">
          <div className="datos">
            <div><span>Ubicación</span><strong>{e.ubicacionId ? <Link to={`/ubicacion/${e.ubicacionId}`}>{e.ubicacionClase === 'habitacion' ? `Habitación ${e.ubicacion}` : e.ubicacion}</Link> : '—'}</strong></div>
            <div><span>Marca</span><strong>{e.marca || '—'}</strong></div>
            <div><span>Modelo</span><strong>{e.modelo || '—'}</strong></div>
            <div><span>Serie</span><strong>{e.serie || '—'}</strong></div>
            <div><span>Compra</span><strong>{e.fechaCompra ? formatoFecha(e.fechaCompra) : '—'}</strong></div>
            <div><span>Garantía</span><strong>{e.garantiaHasta ? formatoFecha(e.garantiaHasta) : '—'}</strong></div>
          </div>
          {g && <span className={`pill ${g.c}`} style={{ alignSelf: 'flex-start' }}>{g.t}</span>}
          {!e.activo && <div className="banda">Dado de baja</div>}
          {e.notas && <p className="suave" style={{ whiteSpace: 'pre-wrap' }}>{e.notas}</p>}
        </section>
        <div className="indicadores">
          <Indicador etiqueta="Arreglos" valor={e.arreglos} />
          <Indicador etiqueta="Abiertos" valor={e.abiertos} estado={e.abiertos ? 'regular' : ''} />
          {puede('informes') && <Indicador etiqueta="Costo acumulado" valor={pesos(e.costo)} />}
        </div>
        {e.preventivos.length > 0 && (
          <section className="panel"><div className="panel-cab"><h2>Mantenimiento programado</h2></div>
            <ul className="lista-simple panel-cuerpo">{e.preventivos.map((p) => <li key={p.id}><Icon n="repetir" /><span className="crece">{p.titulo}<span className="tenue peq" style={{ display: 'block' }}>{frecuencia(p.cada, p.unidadTiempo)} · próxima {formatoFecha(p.proxima)}</span></span></li>)}</ul>
          </section>
        )}
        <section className="panel">
          <div className="panel-cab"><h2>Arreglos</h2></div>
          {!e.reportes.length ? <div className="panel-cuerpo tenue">Sin arreglos registrados.</div> : (
            <div className="tabla-envoltura"><table className="tabla">
              <thead><tr><th>Número</th><th>Daño</th><th>Fecha</th><th>Estado</th><th className="der">Costo</th></tr></thead>
              <tbody>{e.reportes.map((r) => <tr key={r.id}><td><Link to={`/pendiente/${r.id}`} className="codigo">{r.codigo}</Link></td><td>{r.titulo}{r.notaCierre && <span className="tenue mini" style={{ display: 'block' }}>{r.notaCierre}</span>}</td>
                <td>{formatoFecha(r.creado)}</td><td><PillEstado estado={r.estado} /></td><td className="der">{r.costo ? pesos(r.costo) : '—'}</td></tr>)}</tbody>
            </table></div>
          )}
        </section>
      </div>
      {editar && <FormEquipo d0={{ ...e, ubicacionId: e.ubicacionId || '', fechaCompra: e.fechaCompra || '', garantiaHasta: e.garantiaHasta || '', nombre: e.nombre || '', marca: e.marca || '', modelo: e.modelo || '', serie: e.serie || '', notas: e.notas || '' }}
        onCerrar={() => setEditar(false)} onListo={() => { setEditar(false); cargar(); }} />}
    </>
  );
}

function FormEquipo({ d0, onCerrar, onListo }) {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState({ ...d0, unidadId: d0.unidadId || catalogo.unidades[0]?.id });
  const ubicaciones = catalogo.ubicaciones.filter((u) => u.activa && u.unidadId === Number(d.unidadId));
  const campo = (k, t, extra = {}) => <label className="campo"><span>{t}</span><input className="entrada" value={d[k] ?? ''} onChange={(e) => setD({ ...d, [k]: e.target.value })} {...extra} /></label>;
  const guardar = async () => {
    const cuerpo = { unidadId: Number(d.unidadId), ubicacionId: d.ubicacionId ? Number(d.ubicacionId) : null, tipo: d.tipo.trim(), nombre: d.nombre || null, marca: d.marca || null, modelo: d.modelo || null,
      serie: d.serie || null, fechaCompra: d.fechaCompra || null, garantiaHasta: d.garantiaHasta || null, notas: d.notas || null };
    try {
      if (d0.id) await api.put(`/api/equipos/${d0.id}`, { ...cuerpo, activo: d.activo }); else await api.post('/api/equipos', cuerpo);
      avisar('Equipo guardado.'); onListo();
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo={d0.id ? 'Editar equipo' : 'Nuevo equipo'} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!d.tipo?.trim() || !d.unidadId} onClick={guardar}>Guardar</button></>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Tipo</span><input className="entrada" list="tipos-equipo" value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })} maxLength={40} />
          <datalist id="tipos-equipo">{catalogo.tiposEquipo.map((t) => <option key={t} value={t} />)}</datalist></label>
        {campo('nombre', 'Nombre o identificación', { placeholder: 'Ej.: Aire hab. 101', maxLength: 60 })}
        {catalogo.unidades.length > 1 && <label className="campo"><span>Unidad</span>
          <select className="entrada" value={d.unidadId} onChange={(e) => setD({ ...d, unidadId: Number(e.target.value), ubicacionId: '' })}>{catalogo.unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
        <label className="campo"><span>Ubicación</span>
          <select className="entrada" value={d.ubicacionId} onChange={(e) => setD({ ...d, ubicacionId: e.target.value })}><option value="">Sin ubicación fija</option>
            {ubicaciones.map((u) => <option key={u.id} value={u.id}>{u.clase === 'habitacion' ? `Hab. ${u.nombre}` : u.nombre}</option>)}</select></label>
        {campo('marca', 'Marca', { maxLength: 60 })}
        {campo('modelo', 'Modelo', { maxLength: 60 })}
        {campo('serie', 'Serie', { maxLength: 60 })}
        {campo('fechaCompra', 'Fecha de compra', { type: 'date' })}
        {campo('garantiaHasta', 'Garantía hasta', { type: 'date' })}
      </div>
      <label className="campo"><span>Notas</span><textarea className="entrada" rows={2} maxLength={1000} value={d.notas} onChange={(e) => setD({ ...d, notas: e.target.value })} placeholder="Proveedor, capacidad, contacto del técnico…" /></label>
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} />Activo (desmarque para dar de baja; la hoja de vida se conserva)</label>}
    </Modal>
  );
}

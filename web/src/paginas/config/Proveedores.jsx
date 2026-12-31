// Directorio de proveedores y técnicos externos: contacto, especialidad y certificación con su vencimiento.
// Se eligen al poner un pendiente en espera (y luego en las tareas del cronograma).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import { BotonNuevo } from '../../ui/piezas.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, normalizar, useAvisos } from '../../ui/componentes.jsx';
import { formatoFecha, hoyBogota, sumarDias } from '@logica/fechas.js';

const VACIO = { nombre: '', especialidad: '', contacto: '', telefono: '', correo: '', documento: '', certificacion: '', certificacionVence: '', notas: '', activo: true };

export default function Proveedores() {
  const { puede } = useApp();
  const editable = puede('proveedores');
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [buscar, setBuscar] = useState('');
  const [editar, setEditar] = useState(null);
  const cargar = useCallback(() => api.get('/api/proveedores').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const filas = useMemo(() => (lista || []).filter((p) => !buscar || normalizar(`${p.nombre} ${p.especialidad || ''} ${p.contacto || ''}`).includes(normalizar(buscar))), [lista, buscar]);
  const hoy = hoyBogota();
  const guardar = async (d) => {
    const cuerpo = Object.fromEntries(Object.entries(d).filter(([k]) => k in VACIO).map(([k, v]) => [k, typeof v === 'string' ? (v.trim() || null) : v]));
    cuerpo.nombre = d.nombre.trim();
    try {
      if (d.id) await api.put(`/api/proveedores/${d.id}`, cuerpo); else await api.post('/api/proveedores', cuerpo);
      avisar('Proveedor guardado.'); setEditar(null); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Proveedores y técnicos externos</h2><p>Aires, jacuzzi, cerrajería, lavado de tanques, extintores… con su certificación y vencimiento.</p></div>
        {editable && <BotonNuevo t="Nuevo proveedor" onClick={() => setEditar({ ...VACIO })} />}</div>
      <div className="panel-cuerpo pila">
        <input className="entrada" type="search" placeholder="Buscar por nombre, especialidad o contacto" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        {!lista ? <Cargando /> : (
          <ul className="lista-simple">
            {filas.map((p) => {
              const vencida = p.certificacionVence && p.certificacionVence < hoy;
              const porVencer = p.certificacionVence && !vencida && p.certificacionVence <= sumarDias(hoy, 30);
              return (
                <li key={p.id} className={p.activo ? '' : 'inactivo'}>
                  <Icon n="caja" />
                  <span className="crece">
                    <strong>{p.nombre}</strong>{!p.activo && <span className="pill" style={{ marginLeft: 6 }}>Inactivo</span>}
                    {vencida && <span className="pill fuera" style={{ marginLeft: 6 }}>Certificación vencida</span>}
                    {porVencer && <span className="pill" style={{ marginLeft: 6 }}>Certificación vence {formatoFecha(p.certificacionVence)}</span>}
                    <span className="tenue peq" style={{ display: 'block' }}>{[p.especialidad, p.contacto, p.telefono].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</span>
                    {p.certificacion && <span className="tenue mini" style={{ display: 'block' }}>{p.certificacion}{p.certificacionVence ? ` · vence ${formatoFecha(p.certificacionVence)}` : ''}</span>}
                  </span>
                  {p.telefono && <a className="btn btn-icono" href={`tel:${p.telefono.replace(/\s/g, '')}`} aria-label={`Llamar a ${p.nombre}`}><Icon n="telefono" t={15} /></a>}
                  {editable && <button className="btn btn-icono" aria-label={`Editar ${p.nombre}`} title="Editar" onClick={() => setEditar({ ...VACIO, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ''])) })}><Icon n="editar" t={16} /></button>}
                </li>
              );
            })}
            {!filas.length && <li className="tenue">{lista.length ? 'No hay proveedores que coincidan.' : 'Aún no hay proveedores.'}</li>}
          </ul>
        )}
      </div>
      {editar && (
        <Modal titulo={editar.id ? 'Editar proveedor' : 'Nuevo proveedor'} onCerrar={() => setEditar(null)}
          pie={<><button className="btn" onClick={() => setEditar(null)}>Cancelar</button><button className="btn btn-primario" disabled={editar.nombre.trim().length < 2} onClick={() => guardar(editar)}>Guardar</button></>}>
          <div className="rejilla-campos">
            <label className="campo"><span>Nombre o razón social</span><input className="entrada" value={editar.nombre} onChange={(e) => setEditar({ ...editar, nombre: e.target.value })} maxLength={120} /></label>
            <label className="campo"><span>Especialidad</span><input className="entrada" value={editar.especialidad} onChange={(e) => setEditar({ ...editar, especialidad: e.target.value })} maxLength={120} placeholder="Aires acondicionados" /></label>
            <label className="campo"><span>Persona de contacto</span><input className="entrada" value={editar.contacto} onChange={(e) => setEditar({ ...editar, contacto: e.target.value })} maxLength={120} /></label>
            <label className="campo"><span>Teléfono / WhatsApp</span><input className="entrada" inputMode="tel" value={editar.telefono} onChange={(e) => setEditar({ ...editar, telefono: e.target.value })} maxLength={40} /></label>
            <label className="campo"><span>Correo</span><input className="entrada" type="email" value={editar.correo} onChange={(e) => setEditar({ ...editar, correo: e.target.value })} maxLength={120} /></label>
            <label className="campo"><span>NIT o cédula</span><input className="entrada" value={editar.documento} onChange={(e) => setEditar({ ...editar, documento: e.target.value })} maxLength={40} /></label>
            <label className="campo"><span>Certificación o tarjeta profesional</span><input className="entrada" value={editar.certificacion} onChange={(e) => setEditar({ ...editar, certificacion: e.target.value })} maxLength={200} /></label>
            <label className="campo"><span>Vence</span><input className="entrada" type="date" value={editar.certificacionVence} onChange={(e) => setEditar({ ...editar, certificacionVence: e.target.value })} /></label>
          </div>
          <label className="campo"><span>Notas</span><textarea className="entrada" rows={2} value={editar.notas} onChange={(e) => setEditar({ ...editar, notas: e.target.value })} maxLength={500} /></label>
          {editar.id && <label className="casilla-check"><input type="checkbox" checked={editar.activo} onChange={(e) => setEditar({ ...editar, activo: e.target.checked })} />Activo</label>}
        </Modal>
      )}
    </section>
  );
}

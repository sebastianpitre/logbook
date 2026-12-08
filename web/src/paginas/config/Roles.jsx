// Roles y permisos (9.4): roles en columnas, permisos en filas. El cambio aplica de inmediato a todos los usuarios del rol.
// Cada rol se puede renombrar, limitar (tope de usuarios), exigir dos pasos o bloquear con motivo. Solo el Superadministrador.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, useAvisos } from '../../ui/componentes.jsx';

export default function Roles() {
  const avisar = useAvisos();
  const [roles, setRoles] = useState(null);
  const [permisos, setPermisos] = useState([]);
  const [cambios, setCambios] = useState({}); // codigo → permisos nuevos
  const [editar, setEditar] = useState(null);
  const [bloquear, setBloquear] = useState(null);
  const cargar = useCallback(() => Promise.all([api.get('/api/roles'), api.get('/api/permisos')]).then(([r, p]) => { setRoles(r); setPermisos(p); setCambios({}); })
    .catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const modulos = useMemo(() => [...new Set(permisos.map((p) => p.modulo))], [permisos]);
  if (!roles) return <Cargando />;
  const permisosDe = (r) => cambios[r.codigo] || r.permisos;
  const alternar = (r, clave) => {
    const actual = permisosDe(r);
    setCambios({ ...cambios, [r.codigo]: actual.includes(clave) ? actual.filter((x) => x !== clave) : [...actual, clave] });
  };
  const pendientes = Object.keys(cambios).filter((c) => {
    const r = roles.find((x) => x.codigo === c);
    return [...cambios[c]].sort().join() !== [...r.permisos].sort().join();
  });
  const guardar = async () => {
    try {
      for (const c of pendientes) await api.put(`/api/roles/${c}`, { permisos: cambios[c] });
      avisar(`Permisos guardados (${pendientes.length} ${pendientes.length === 1 ? 'rol' : 'roles'}). Ya aplican a sus usuarios.`);
      cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const guardarRol = async (d) => {
    const cuerpo = { nombre: d.nombre.trim(), descripcion: d.descripcion?.trim() || null, todas: d.todas, unaUnidad: d.unaUnidad, soloAsignadas: d.soloAsignadas,
      tope: d.tope ? Number(d.tope) : null, topeUnidad: d.topeUnidad ? Number(d.topeUnidad) : null, dosPasos: d.dosPasos };
    try {
      if (d.codigo) await api.put(`/api/roles/${d.codigo}`, cuerpo);
      else await api.post('/api/roles', { ...cuerpo, copiarDe: d.copiarDe || undefined });
      avisar('Rol guardado.'); setEditar(null); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const cambiarBloqueo = async (r, bloqueado, motivo) => {
    try {
      await api.post(`/api/roles/${r.codigo}/bloqueo`, { bloqueado, motivo: motivo || null });
      avisar(bloqueado ? `${r.nombre}: bloqueado. Sus usuarios ya no pueden entrar.` : `${r.nombre}: desbloqueado.`);
      setBloquear(null); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };

  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Roles y permisos</h2><p>Cada fila es un permiso independiente. Lo que marque aquí aplica de inmediato a todos los usuarios del rol, sin que tengan que volver a entrar. Para una persona puntual, use su ficha en Usuarios.</p></div>
        <div className="fila">
          {pendientes.length > 0 && <button className="btn btn-primario" onClick={guardar}><Icon n="check" />Guardar cambios ({pendientes.length})</button>}
          <button className="btn" onClick={() => setEditar({ nombre: '', descripcion: '', copiarDe: 'operador', todas: false, unaUnidad: false, soloAsignadas: false, tope: '', topeUnidad: '', dosPasos: false })}><Icon n="mas" />Nuevo rol</button>
        </div></div>
      <div className="tabla-envoltura">
        <table className="tabla tabla-permisos">
          <thead>
            <tr><th>Permiso</th>{roles.map((r) => (
              <th key={r.codigo} className="centro">
                <button className="enlace" style={{ color: 'inherit', fontWeight: 700 }} onClick={() => setEditar({ ...r, tope: r.tope ?? '', topeUnidad: r.topeUnidad ?? '', descripcion: r.descripcion || '' })}>{r.nombre}</button>
                <span className="tenue mini" style={{ display: 'block', fontWeight: 500 }}>{r.usuarios} {r.usuarios === 1 ? 'usuario' : 'usuarios'}{r.tope ? ` · tope ${r.tope}` : ''}{r.topeUnidad ? ` · ${r.topeUnidad} por motel` : ''}</span>
                {r.bloqueado ? <button className="pill fuera mini" style={{ border: 0, cursor: 'pointer' }} onClick={() => cambiarBloqueo(r, false)} title={r.bloqueoMotivo}>Bloqueado · desbloquear</button>
                  : <button className="enlace mini" onClick={() => setBloquear(r)}>Bloquear</button>}
              </th>))}</tr>
          </thead>
          <tbody>
            {modulos.map((m) => [
              <tr key={m} className="fila-grupo"><td colSpan={roles.length + 1}>{m}</td></tr>,
              ...permisos.filter((p) => p.modulo === m).map((p) => (
                <tr key={p.clave}>
                  <td>{p.nombre}<span className="tenue mini" style={{ display: 'block' }}>{p.clave}</span></td>
                  {roles.map((r) => {
                    const si = permisosDe(r).includes(p.clave);
                    const cambiado = si !== r.permisos.includes(p.clave);
                    return (
                      <td key={r.codigo} className={`centro ${cambiado ? 'cambiada' : ''}`}>
                        <input type="checkbox" checked={si} onChange={() => alternar(r, p.clave)} aria-label={`${r.nombre}: ${p.nombre}`} />
                      </td>
                    );
                  })}
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
      <p className="panel-cuerpo peq tenue">La administración del sistema (usuarios, roles, permisos, empresa, unidades, catálogos, ajustes y auditoría) es solo del Superadministrador y nunca se delega. Los catálogos de la última sección sí se pueden delegar.</p>
      {editar && <FormRol d0={editar} roles={roles} onCerrar={() => setEditar(null)} onGuardar={guardarRol} />}
      {bloquear && <BloquearRol r={bloquear} onCerrar={() => setBloquear(null)} onBloquear={(motivo) => cambiarBloqueo(bloquear, true, motivo)} />}
    </section>
  );
}

function FormRol({ d0, roles, onCerrar, onGuardar }) {
  const [d, setD] = useState(d0);
  const set = (k, v) => setD({ ...d, [k]: v });
  return (
    <Modal titulo={d0.codigo ? `Rol: ${d0.nombre}` : 'Nuevo rol'} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={d.nombre.trim().length < 3} onClick={() => onGuardar(d)}>Guardar</button></>}>
      <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre} maxLength={60} onChange={(e) => set('nombre', e.target.value)} placeholder="Supervisor nocturno" /></label>
      <label className="campo"><span>Para quién (descripción)</span><input className="entrada" value={d.descripcion} maxLength={300} onChange={(e) => set('descripcion', e.target.value)} /></label>
      {!d0.codigo && (
        <label className="campo"><span>Empezar con los permisos de</span>
          <select className="entrada" value={d.copiarDe} onChange={(e) => set('copiarDe', e.target.value)}>
            <option value="">Ninguno (sin permisos)</option>{roles.map((r) => <option key={r.codigo} value={r.codigo}>{r.nombre}</option>)}</select></label>
      )}
      <div className="campo"><span>Alcance</span>
        <div className="segmentado">
          <button aria-pressed={!d.todas && !d.unaUnidad && !d.soloAsignadas} onClick={() => setD({ ...d, todas: false, unaUnidad: false, soloAsignadas: false })}>Sus unidades</button>
          <button aria-pressed={!!d.unaUnidad} onClick={() => setD({ ...d, todas: false, unaUnidad: true, soloAsignadas: false })}>Una unidad</button>
          <button aria-pressed={!!d.todas} onClick={() => setD({ ...d, todas: true, unaUnidad: false, soloAsignadas: false })}>Todas</button>
          <button aria-pressed={!!d.soloAsignadas} onClick={() => setD({ ...d, todas: false, unaUnidad: false, soloAsignadas: true })}>Solo lo asignado</button>
        </div>
      </div>
      <div className="rejilla-campos">
        <label className="campo"><span>Tope de usuarios activos</span><input className="entrada" type="number" min="1" value={d.tope} onChange={(e) => set('tope', e.target.value)} placeholder="Sin tope" /></label>
        <label className="campo"><span>Tope por motel</span><input className="entrada" type="number" min="1" value={d.topeUnidad} onChange={(e) => set('topeUnidad', e.target.value)} placeholder="Sin tope" /></label>
      </div>
      <small className="tenue">Los topes evitan que las cuentas de gestión se compartan (por ejemplo, 1 Gerencia y 1 Administrador por motel).</small>
      <label className="casilla-check"><input type="checkbox" checked={!!d.dosPasos} onChange={(e) => set('dosPasos', e.target.checked)} />Exigir verificación en dos pasos a todo el rol</label>
    </Modal>
  );
}

function BloquearRol({ r, onCerrar, onBloquear }) {
  const [motivo, setMotivo] = useState('');
  return (
    <Modal titulo={`Bloquear ${r.nombre}`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-peligro" disabled={motivo.trim().length < 5} onClick={() => onBloquear(motivo.trim())}><Icon n="bloqueo" />Bloquear</button></>}>
      <p>Los {r.usuarios} {r.usuarios === 1 ? 'usuario' : 'usuarios'} de este rol pierden el acceso de inmediato hasta que lo desbloquee. Queda en Auditoría.</p>
      <label className="campo"><span>Motivo</span><input className="entrada" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} autoFocus /></label>
    </Modal>
  );
}

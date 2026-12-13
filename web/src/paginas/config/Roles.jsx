// Roles y permisos (9.4): roles en columnas, permisos en filas. El cambio aplica de inmediato a todos los usuarios del rol.
// Cada rol se puede renombrar, limitar (tope de usuarios), exigir dos pasos o bloquear con motivo. Solo el Superadministrador.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, normalizar, useAvisos } from '../../ui/componentes.jsx';

/** Nombres cortos para que quepan los roles en la tabla (el completo sale al pasar el mouse). */
const CORTO = { gerencia: 'Gerencia', admin: 'Adm. motel', jefe: 'Jefe mtto.', operador: 'Técnico', recepcion: 'Recepción', hseq: 'HSEQ', contabilidad: 'Contab.', contratista: 'Contratista', consulta: 'Consulta' };

export default function Roles() {
  const avisar = useAvisos();
  const [roles, setRoles] = useState(null);
  const [permisos, setPermisos] = useState([]);
  const [cambios, setCambios] = useState({}); // codigo → permisos nuevos
  const [editar, setEditar] = useState(null);
  const [bloquear, setBloquear] = useState(null);
  // 13.2 En el celular la tabla no cabe: abre en «Por rol»
  const [vista, setVista] = useState(() => (window.matchMedia?.('(max-width: 760px)').matches ? 'rol' : 'tabla'));
  const [rolVista, setRolVista] = useState('');
  const [q, setQ] = useState('');
  const [plegados, setPlegados] = useState(() => new Set());
  const [col, setCol] = useState(null);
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

  const filtrados = permisos.filter((p) => !q.trim() || normalizar(`${p.nombre} ${p.clave} ${p.modulo}`).includes(normalizar(q.trim())));
  const modulosVisibles = modulos.filter((m) => filtrados.some((p) => p.modulo === m));
  const abierto = (m) => q.trim() || !plegados.has(m);
  const plegar = (m) => setPlegados((x) => { const n = new Set(x); if (n.has(m)) n.delete(m); else n.add(m); return n; });
  const rolSel = roles.find((r) => r.codigo === rolVista) || roles[0];

  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Roles y permisos</h2><p>Lo que marque aplica de inmediato a todos los usuarios del rol, sin que tengan que volver a entrar. Para una persona puntual, use su ficha en Usuarios.</p></div>
        <div className="fila">
          {pendientes.length > 0 && <button className="btn btn-primario" onClick={guardar}><Icon n="check" />Guardar cambios ({pendientes.length})</button>}
          <button className="btn" onClick={() => setEditar({ nombre: '', descripcion: '', copiarDe: 'operador', todas: false, unaUnidad: false, soloAsignadas: false, tope: '', topeUnidad: '', dosPasos: false })}><Icon n="mas" />Nuevo rol</button>
        </div></div>
      <div className="panel-cuerpo fila envolver barra-permisos">
        <div className="segmentado" role="tablist" aria-label="Vista">
          <button role="tab" aria-selected={vista === 'tabla'} className={vista === 'tabla' ? 'activo' : ''} onClick={() => setVista('tabla')}>Tabla</button>
          <button role="tab" aria-selected={vista === 'rol'} className={vista === 'rol' ? 'activo' : ''} onClick={() => setVista('rol')}>Por rol</button>
        </div>
        <input className="entrada crece" type="search" placeholder="Buscar permiso" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 160 }} aria-label="Buscar permiso" />
        {vista === 'tabla' && <button className="btn" onClick={() => setPlegados(plegados.size ? new Set() : new Set(modulos))}>{plegados.size ? 'Abrir todo' : 'Plegar todo'}</button>}
        {vista === 'rol' && <select className="entrada" style={{ width: 'auto' }} value={rolSel.codigo} onChange={(e) => setRolVista(e.target.value)} aria-label="Rol">{roles.map((r) => <option key={r.codigo} value={r.codigo}>{r.nombre}</option>)}</select>}
      </div>
      {vista === 'tabla' ? (
        <div className="tabla-permisos-caja" onMouseLeave={() => setCol(null)}>
          <table className="tabla tabla-permisos">
            <thead>
              <tr><th className="col-permiso">Permiso</th>{roles.map((r, i) => (
                <th key={r.codigo} className={`centro col-rol ${col === i ? 'col-activa' : ''}`} title={`${r.nombre} · ${r.usuarios} ${r.usuarios === 1 ? 'usuario' : 'usuarios'}${r.tope ? ` · tope ${r.tope}` : ''}${r.topeUnidad ? ` · ${r.topeUnidad} por motel` : ''}`}>
                  <button className="nombre-rol" onClick={() => setEditar({ ...r, tope: r.tope ?? '', topeUnidad: r.topeUnidad ?? '', descripcion: r.descripcion || '' })}>{CORTO[r.codigo] || r.nombre}</button>
                  <span className="mini tenue">{r.usuarios} {r.usuarios === 1 ? 'usuario' : 'usuarios'}</span>
                  {r.bloqueado ? <button className="pill fuera mini" style={{ border: 0, cursor: 'pointer' }} onClick={() => cambiarBloqueo(r, false)} title={`Bloqueado: ${r.bloqueoMotivo || ''}. Toque para desbloquear.`}>Bloqueado</button>
                    : <button className="btn btn-chico btn-fantasma btn-icono bloquear-rol" onClick={() => setBloquear(r)} title={`Bloquear ${r.nombre}`} aria-label={`Bloquear ${r.nombre}`}><Icon n="bloqueo" t={14} /></button>}
                </th>))}</tr>
            </thead>
            {modulosVisibles.map((m) => (
              <tbody key={m}>
                <tr className="fila-grupo"><th colSpan={roles.length + 1} scope="colgroup">
                  <button onClick={() => plegar(m)} aria-expanded={!!abierto(m)}><Icon n={abierto(m) ? 'abajo' : 'der'} t={14} />{m}<span className="tenue mini">{filtrados.filter((p) => p.modulo === m).length}</span></button>
                </th></tr>
                {abierto(m) && filtrados.filter((p) => p.modulo === m).map((p) => (
                  <tr key={p.clave}>
                    <td className="col-permiso" title={p.clave}>{p.nombre}</td>
                    {roles.map((r, i) => {
                      const si = permisosDe(r).includes(p.clave);
                      const cambiado = si !== r.permisos.includes(p.clave);
                      return (
                        <td key={r.codigo} className={`centro ${cambiado ? 'cambiada' : ''} ${col === i ? 'col-activa' : ''}`} onMouseEnter={() => setCol(i)}>
                          <label className="casilla-tabla"><input type="checkbox" checked={si} onChange={() => alternar(r, p.clave)} aria-label={`${r.nombre}: ${p.nombre}`} /></label>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      ) : (
        <div className="panel-cuerpo pila">
          <div className="fila envolver">
            <button className="btn" onClick={() => setEditar({ ...rolSel, tope: rolSel.tope ?? '', topeUnidad: rolSel.topeUnidad ?? '', descripcion: rolSel.descripcion || '' })}><Icon n="editar" />Datos del rol</button>
            {rolSel.bloqueado ? <button className="btn" onClick={() => cambiarBloqueo(rolSel, false)}>Desbloquear</button> : <button className="btn" onClick={() => setBloquear(rolSel)}><Icon n="bloqueo" />Bloquear</button>}
            <span className="tenue peq">{rolSel.usuarios} {rolSel.usuarios === 1 ? 'usuario' : 'usuarios'} · {permisosDe(rolSel).length} permisos</span>
          </div>
          {modulosVisibles.map((m) => (
            <div key={m} className="pila-chica">
              <h3 className="peq tenue" style={{ textTransform: 'uppercase', letterSpacing: '.04em' }}>{m}</h3>
              {filtrados.filter((p) => p.modulo === m).map((p) => {
                const si = permisosDe(rolSel).includes(p.clave);
                return (
                  <label key={p.clave} className={`interruptor ${si !== rolSel.permisos.includes(p.clave) ? 'cambiada' : ''}`}>
                    <span>{p.nombre}</span>
                    <input type="checkbox" checked={si} onChange={() => alternar(rolSel, p.clave)} aria-label={`${rolSel.nombre}: ${p.nombre}`} />
                  </label>
                );
              })}
            </div>
          ))}
        </div>
      )}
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

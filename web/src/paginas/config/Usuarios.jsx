// Usuarios: el usuario es un nombre libre (recepcion.aladdin); la cédula es opcional y solo para cuentas personales.
// Solo gerencia los administra (y el jefe de mantenimiento si gerencia lo habilita). La clave inicial se muestra
// una sola vez y se cambia al primer ingreso.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, normalizar, useAvisos } from '../../ui/componentes.jsx';
import { NOMBRE_ROL, ROLES, limpiarUsuario, usuarioValido, cedulaValida } from '@logica/constantes.js';
import { rolesQuePuedeCrear } from '@logica/permisos.js';
import { formatoFechaHora, formatoHora } from '@logica/fechas.js';

const sugerirUsuario = (nombre, rol, sigla) => {
  const base = normalizar(nombre).replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/).filter(Boolean);
  if (['recepcion', 'admin'].includes(rol) && sigla) return `${rol === 'recepcion' ? 'recepcion' : 'admin'}.${sigla.toLowerCase()}`;
  return base.length >= 2 ? `${base[0]}.${base[base.length - 1]}` : base[0] || '';
};

export default function Usuarios() {
  const { usuario, catalogo } = useApp();
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [buscar, setBuscar] = useState('');
  const [rol, setRol] = useState('');
  const [editar, setEditar] = useState(null);
  const [clave, setClave] = useState(null);
  const cargar = useCallback(() => api.get('/api/usuarios').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const creables = rolesQuePuedeCrear(usuario.rol, catalogo.ajustes);
  const filas = useMemo(() => (lista || []).filter((u) => (!rol || u.rol === rol) && (!buscar || normalizar(`${u.nombre} ${u.usuario} ${u.cedula || ''}`).includes(normalizar(buscar)))), [lista, rol, buscar]);
  const sigla = (id) => catalogo.unidades.find((x) => x.id === id)?.sigla;

  const guardar = async (d) => {
    try {
      const cuerpo = { usuario: d.usuario, nombre: d.nombre, cargo: d.cargo || null, rol: d.rol, unidades: d.unidades, todas: d.todas, compartido: d.compartido,
        cedula: d.compartido ? null : d.cedula || null, nombresFrecuentes: d.compartido ? d.nombresFrecuentes : [] };
      if (d.id) {
        await api.put(`/api/usuarios/${d.id}`, { ...cuerpo, activo: d.activo });
        avisar('Usuario guardado.');
      } else {
        const r = await api.post('/api/usuarios', cuerpo);
        setClave({ nombre: d.nombre, usuario: r.usuario, clave: r.clave, nuevo: true });
      }
      setEditar(null); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const restablecer = async (u) => {
    try { const r = await api.post(`/api/usuarios/${u.id}/clave`); setClave({ nombre: u.nombre, usuario: r.usuario, clave: r.clave }); setEditar(null); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const desbloquear = async (u) => {
    try { await api.post(`/api/usuarios/${u.id}/desbloquear`); avisar(`${u.nombre} puede volver a intentar.`); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const nuevo = () => setEditar({ usuario: '', cedula: '', nombre: '', cargo: '', rol: creables.includes('operador') ? 'operador' : creables[0], unidades: [], todas: false,
    compartido: false, activo: true, nombresFrecuentes: [] });

  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Usuarios</h2><p>Cada persona o cuenta compartida entra con su usuario. Desactivar quita el acceso y conserva el historial.</p></div>
        {creables.length > 0 && <button className="btn btn-primario" onClick={nuevo}><Icon n="mas" />Nuevo</button>}</div>
      <div className="panel-cuerpo pila">
        <div className="fila envolver">
          <input className="entrada crece" type="search" placeholder="Buscar por nombre, usuario o cédula" value={buscar} onChange={(e) => setBuscar(e.target.value)} style={{ minWidth: 180 }} />
          <select className="entrada" style={{ width: 'auto' }} value={rol} onChange={(e) => setRol(e.target.value)}>
            <option value="">Todos los roles</option>{ROLES.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
          </select>
        </div>
        {!lista ? <Cargando /> : (
          <ul className="lista-simple">
            {filas.map((u) => (
              <li key={u.id} className={u.activo ? '' : 'inactivo'}>
                <Icon n={u.compartido ? 'personas' : 'persona'} />
                <span className="crece">
                  <strong>{u.nombre}</strong>{!u.activo && <span className="pill" style={{ marginLeft: 6 }}>Inactivo</span>}
                  {u.debeCambiar && u.activo && <span className="pill" style={{ marginLeft: 6 }}>Clave inicial</span>}
                  {u.bloqueadoHasta && <span className="pill fuera" style={{ marginLeft: 6 }}><Icon n="bloqueo" t={12} />Bloqueado hasta {formatoHora(u.bloqueadoHasta)}</span>}
                  <span className="tenue peq" style={{ display: 'block' }}>{u.usuario} · {NOMBRE_ROL[u.rol]} · {u.todas ? 'Todas' : u.unidades.map(sigla).join(', ')}{u.compartido ? ' · compartida' : ''}{u.cargo ? ` · ${u.cargo}` : ''}</span>
                  <span className="tenue mini" style={{ display: 'block' }}>{u.ultimoIngreso ? `Último ingreso ${formatoFechaHora(u.ultimoIngreso)}` : 'Nunca ha ingresado'}</span>
                </span>
                {u.bloqueadoHasta && u.id !== usuario.id && <button className="btn btn-chico" onClick={() => desbloquear(u)}>Desbloquear</button>}
                {u.id !== usuario.id || usuario.rol === 'gerencia' ? <button className="btn btn-chico" onClick={() => setEditar({ ...u, cedula: u.cedula || '', cargo: u.cargo || '' })}><Icon n="editar" t={15} />Editar</button> : null}
              </li>
            ))}
            {!filas.length && <li className="tenue">No hay usuarios que coincidan.</li>}
          </ul>
        )}
      </div>
      {editar && <FormUsuario d0={editar} creables={editar.id && usuario.rol === 'gerencia' ? ROLES : creables} onCerrar={() => setEditar(null)} onGuardar={guardar} onClave={restablecer} />}
      {clave && (
        <Modal titulo={clave.nuevo ? 'Usuario creado' : 'Contraseña restablecida'} onCerrar={() => setClave(null)} pie={<button className="btn btn-primario" onClick={() => setClave(null)}>Listo</button>}>
          <p>Entréguele estos datos a <strong>{clave.nombre}</strong>. La clave se muestra <strong>solo esta vez</strong> y deberá cambiarla al entrar.</p>
          <div className="campo"><span>Usuario</span><div className="clave-mostrada">{clave.usuario}</div></div>
          <div className="campo"><span>Clave inicial</span><div className="clave-mostrada">{clave.clave}</div></div>
          <button className="btn" onClick={() => navigator.clipboard?.writeText(`Logbook\nUsuario: ${clave.usuario}\nClave inicial: ${clave.clave}\n${window.location.origin}`).then(() => {})}><Icon n="copiar" />Copiar para enviar</button>
        </Modal>
      )}
    </section>
  );
}

function FormUsuario({ d0, creables, onCerrar, onGuardar, onClave }) {
  const { catalogo, usuario } = useApp();
  const [d, setD] = useState(d0);
  const [tocadoUsuario, setTocadoUsuario] = useState(!!d0.id);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const unidadesPosibles = usuario.rol === 'gerencia' || usuario.todas ? catalogo.unidades : catalogo.unidades.filter((u) => usuario.unidades.includes(u.id));
  const puedeTodas = d.rol === 'jefe';
  const unaSola = d.rol === 'recepcion';
  const login = limpiarUsuario(d.usuario);
  const cedulaOk = d.compartido || !d.cedula.trim() || cedulaValida(d.cedula);
  const valido = usuarioValido(login) && cedulaOk && d.nombre.trim().length >= 3
    && (d.rol === 'gerencia' || (puedeTodas && d.todas) || (unaSola ? d.unidades.length === 1 : d.unidades.length > 0));
  const set = (cambios) => {
    const n = { ...d, ...cambios };
    if (!tocadoUsuario && ('nombre' in cambios || 'rol' in cambios || 'unidades' in cambios)) n.usuario = sugerirUsuario(n.nombre, n.rol, catalogo.unidades.find((u) => u.id === n.unidades[0])?.sigla);
    setD(n);
  };
  const cambiarUnidad = (id, si) => set({ unidades: unaSola ? (si ? [id] : []) : si ? [...d.unidades, id] : d.unidades.filter((x) => x !== id) });
  const agregarNombre = () => {
    const n = nombreNuevo.trim().replace(/\s+/g, ' ');
    if (n.length >= 2 && !d.nombresFrecuentes.includes(n)) setD({ ...d, nombresFrecuentes: [...d.nombresFrecuentes, n] });
    setNombreNuevo('');
  };
  return (
    <Modal titulo={d0.id ? 'Editar usuario' : 'Nuevo usuario'} onCerrar={onCerrar}
      pie={<>
        {d0.id && <button className="btn" onClick={() => onClave(d0)} style={{ marginRight: 'auto' }}><Icon n="llave" />Restablecer clave</button>}
        <button className="btn" onClick={onCerrar}>Cancelar</button>
        <button className="btn btn-primario" disabled={!valido} onClick={() => onGuardar({ ...d, usuario: login, todas: puedeTodas ? d.todas : d.rol === 'gerencia', unidades: d.rol === 'gerencia' || (puedeTodas && d.todas) ? [] : d.unidades })}>Guardar</button>
      </>}>
      <div className="campo"><span>Tipo de cuenta</span>
        <div className="segmentado">
          <button aria-pressed={!d.compartido} onClick={() => setD({ ...d, compartido: false })}><Icon n="persona" t={15} /> Personal</button>
          <button aria-pressed={d.compartido} onClick={() => setD({ ...d, compartido: true, cedula: '' })}><Icon n="personas" t={15} /> Compartida</button>
        </div>
        <small>{d.compartido ? 'Varias personas usan la misma cuenta (ej. Recepción Aladdin). Al entrar se pregunta quién la está usando y ese nombre queda en el historial.' : 'Una sola persona.'}</small>
      </div>
      <div className="rejilla-campos">
        <label className="campo"><span>{d.compartido ? 'Nombre de la cuenta' : 'Nombre completo'}</span>
          <input className="entrada" value={d.nombre} onChange={(e) => set({ nombre: e.target.value })} maxLength={80} placeholder={d.compartido ? 'Recepción Aladdin' : 'Nombre y apellido'} /></label>
        <label className="campo"><span>Usuario (para ingresar)</span>
          <input className="entrada" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={d.usuario} onChange={(e) => { setTocadoUsuario(true); setD({ ...d, usuario: e.target.value }); }} maxLength={40} placeholder="recepcion.aladdin" aria-invalid={!!d.usuario && !usuarioValido(login)} />
          <small>{d.usuario && !usuarioValido(login) ? 'De 3 a 40 letras minúsculas, números, punto o guion, sin espacios ni tildes.' : 'Texto libre y único: recepcion.aladdin, mtto.hollywood…'}</small></label>
      </div>
      {!d.compartido && (
        <div className="rejilla-campos">
          <label className="campo"><span>Cédula (opcional)</span><input className="entrada" inputMode="numeric" value={d.cedula} onChange={(e) => setD({ ...d, cedula: e.target.value })} maxLength={20} aria-invalid={!cedulaOk} />
            {!cedulaOk && <small className="texto-alta">Solo números, de 5 a 12 dígitos.</small>}</label>
          <label className="campo"><span>Cargo (opcional)</span><input className="entrada" value={d.cargo} onChange={(e) => setD({ ...d, cargo: e.target.value })} maxLength={80} placeholder="Técnico de mantenimiento" /></label>
        </div>
      )}
      <label className="campo"><span>Rol</span>
        <select className="entrada" value={d.rol} onChange={(e) => set({ rol: e.target.value, unidades: e.target.value === 'recepcion' ? d.unidades.slice(0, 1) : d.unidades })} disabled={creables.length <= 1}>
          {creables.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
        </select>
      </label>
      {d.rol !== 'gerencia' && (
        <div className="campo"><span>{unaSola ? 'Unidad' : 'Unidades'}</span>
          {puedeTodas && (usuario.rol === 'gerencia' || usuario.todas) && <label className="casilla-check"><input type="checkbox" checked={d.todas} onChange={(e) => setD({ ...d, todas: e.target.checked })} />Todas las unidades</label>}
          {!(puedeTodas && d.todas) && unidadesPosibles.map((u) => (
            <label key={u.id} className="casilla-check"><input type={unaSola ? 'radio' : 'checkbox'} name="unidades" checked={d.unidades.includes(u.id)} onChange={(e) => cambiarUnidad(u.id, e.target.checked)} />{u.nombre} ({u.sigla})</label>
          ))}
        </div>
      )}
      {d.compartido && (
        <div className="campo"><span>Nombres frecuentes (opcional)</span>
          <div className="nombres-rapidos">
            {d.nombresFrecuentes.map((n) => <button key={n} className="chip" onClick={() => setD({ ...d, nombresFrecuentes: d.nombresFrecuentes.filter((x) => x !== n) })} aria-label={`Quitar ${n}`}>{n}<Icon n="cerrar" t={12} /></button>)}
          </div>
          <div className="fila">
            <input className="entrada crece" value={nombreNuevo} onChange={(e) => setNombreNuevo(e.target.value)} maxLength={80} placeholder="Ej.: Laura"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregarNombre(); } }} />
            <button className="btn" onClick={agregarNombre} disabled={nombreNuevo.trim().length < 2}><Icon n="mas" t={16} />Agregar</button>
          </div>
          <small>Aparecen como botones al entrar, para elegir rápido quién usa la cuenta.</small>
        </div>
      )}
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} />Activo</label>}
    </Modal>
  );
}

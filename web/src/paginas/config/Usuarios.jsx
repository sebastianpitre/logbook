// Usuarios: la cédula es el usuario; la clave inicial se muestra una sola vez y se cambia al primer ingreso.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, normalizar, useAvisos } from '../../ui/componentes.jsx';
import { NOMBRE_ROL, ROLES } from '@logica/constantes.js';
import { rolesQuePuedeCrear } from '@logica/permisos.js';
import { formatoFechaHora } from '@logica/fechas.js';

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
  const creables = rolesQuePuedeCrear(usuario.rol);
  const filas = useMemo(() => (lista || []).filter((u) => (!rol || u.rol === rol) && (!buscar || normalizar(`${u.nombre} ${u.cedula}`).includes(normalizar(buscar)))), [lista, rol, buscar]);
  const sigla = (id) => catalogo.unidades.find((x) => x.id === id)?.sigla;

  const guardar = async (d) => {
    try {
      const cuerpo = { nombre: d.nombre, rol: d.rol, unidades: d.unidades, todas: d.todas, compartido: d.compartido };
      if (d.id) {
        await api.put(`/api/usuarios/${d.id}`, { ...cuerpo, activo: d.activo, cedula: d.cedula });
        avisar('Usuario guardado.');
      } else {
        const r = await api.post('/api/usuarios', { ...cuerpo, cedula: d.cedula });
        setClave({ nombre: d.nombre, cedula: r.cedula, clave: r.clave, nuevo: true });
      }
      setEditar(null); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const restablecer = async (u) => {
    try { const r = await api.post(`/api/usuarios/${u.id}/clave`); setClave({ nombre: u.nombre, cedula: u.cedula, clave: r.clave }); setEditar(null); } catch (e) { avisar(e.message, 'error'); }
  };

  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Usuarios</h2><p>{usuario.rol === 'admin' ? 'Usuarios de recepción de su motel.' : 'Usuario = número de cédula. Desactivar quita el acceso y conserva el historial.'}</p></div>
        <button className="btn btn-primario" onClick={() => setEditar({ cedula: '', nombre: '', rol: creables.includes('operador') ? 'operador' : creables[0], unidades: usuario.rol === 'admin' ? [usuario.unidades[0]] : [], todas: false, compartido: false, activo: true })}><Icon n="mas" />Nuevo</button></div>
      <div className="panel-cuerpo pila">
        <div className="fila envolver">
          <input className="entrada crece" type="search" placeholder="Buscar por nombre o cédula" value={buscar} onChange={(e) => setBuscar(e.target.value)} style={{ minWidth: 180 }} />
          {usuario.rol === 'gerencia' && (
            <select className="entrada" style={{ width: 'auto' }} value={rol} onChange={(e) => setRol(e.target.value)}>
              <option value="">Todos los roles</option>{ROLES.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
            </select>
          )}
        </div>
        {!lista ? <Cargando /> : (
          <ul className="lista-simple">
            {filas.map((u) => (
              <li key={u.id} className={u.activo ? '' : 'inactivo'}>
                <Icon n={u.compartido ? 'personas' : 'persona'} />
                <span className="crece">
                  <strong>{u.nombre}</strong>{!u.activo && <span className="pill" style={{ marginLeft: 6 }}>Inactivo</span>}{u.debeCambiar && u.activo && <span className="pill" style={{ marginLeft: 6 }}>Clave inicial</span>}
                  <span className="tenue peq" style={{ display: 'block' }}>{u.cedula} · {NOMBRE_ROL[u.rol]} · {u.todas ? 'Todas' : u.unidades.map(sigla).join(', ')}{u.compartido ? ' · compartido' : ''}</span>
                  <span className="tenue mini" style={{ display: 'block' }}>{u.ultimoIngreso ? `Último ingreso ${formatoFechaHora(u.ultimoIngreso)}` : 'Nunca ha ingresado'}</span>
                </span>
                <button className="btn btn-chico" onClick={() => setEditar({ ...u })}><Icon n="editar" t={15} />Editar</button>
              </li>
            ))}
            {!filas.length && <li className="tenue">No hay usuarios que coincidan.</li>}
          </ul>
        )}
      </div>
      {editar && <FormUsuario d0={editar} creables={editar.id ? (usuario.rol === 'gerencia' ? ROLES : ['recepcion']) : creables} onCerrar={() => setEditar(null)} onGuardar={guardar} onClave={restablecer} />}
      {clave && (
        <Modal titulo={clave.nuevo ? 'Usuario creado' : 'Contraseña restablecida'} onCerrar={() => setClave(null)} pie={<button className="btn btn-primario" onClick={() => setClave(null)}>Listo</button>}>
          <p>Entréguele estos datos a <strong>{clave.nombre}</strong>. La clave se muestra <strong>solo esta vez</strong> y deberá cambiarla al entrar.</p>
          <div className="campo"><span>Usuario (cédula)</span><div className="clave-mostrada">{clave.cedula}</div></div>
          <div className="campo"><span>Clave inicial</span><div className="clave-mostrada">{clave.clave}</div></div>
          <button className="btn" onClick={() => navigator.clipboard?.writeText(`Logbook\nUsuario: ${clave.cedula}\nClave inicial: ${clave.clave}\n${window.location.origin}`).then(() => {})}><Icon n="copiar" />Copiar para enviar</button>
        </Modal>
      )}
    </section>
  );
}

function FormUsuario({ d0, creables, onCerrar, onGuardar, onClave }) {
  const { catalogo, usuario } = useApp();
  const [d, setD] = useState(d0);
  const unidadesPosibles = usuario.rol === 'admin' ? catalogo.unidades.filter((u) => usuario.unidades.includes(u.id)) : catalogo.unidades;
  const puedeTodas = d.rol === 'jefe';
  const unaSola = d.rol === 'recepcion';
  const valido = /^[\d.\s]{5,20}$/.test(d.cedula) && d.nombre.trim().length >= 3 && (d.rol === 'gerencia' || (puedeTodas && d.todas) || (unaSola ? d.unidades.length === 1 : d.unidades.length > 0));
  const cambiarUnidad = (id, si) => setD({ ...d, unidades: unaSola ? (si ? [id] : []) : si ? [...d.unidades, id] : d.unidades.filter((x) => x !== id) });
  return (
    <Modal titulo={d0.id ? 'Editar usuario' : 'Nuevo usuario'} onCerrar={onCerrar}
      pie={<>
        {d0.id && <button className="btn" onClick={() => onClave(d0)} style={{ marginRight: 'auto' }}><Icon n="llave" />Restablecer clave</button>}
        <button className="btn" onClick={onCerrar}>Cancelar</button>
        <button className="btn btn-primario" disabled={!valido} onClick={() => onGuardar({ ...d, todas: puedeTodas ? d.todas : d.rol === 'gerencia', unidades: d.rol === 'gerencia' || (puedeTodas && d.todas) ? [] : d.unidades })}>Guardar</button>
      </>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Cédula (usuario)</span><input className="entrada" inputMode="numeric" value={d.cedula} onChange={(e) => setD({ ...d, cedula: e.target.value })} maxLength={20} disabled={usuario.rol !== 'gerencia' && !!d0.id} /></label>
        <label className="campo"><span>Nombre completo</span><input className="entrada" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} maxLength={80} /></label>
      </div>
      <label className="campo"><span>Rol</span>
        <select className="entrada" value={d.rol} onChange={(e) => setD({ ...d, rol: e.target.value, unidades: e.target.value === 'recepcion' ? d.unidades.slice(0, 1) : d.unidades })} disabled={creables.length <= 1}>
          {creables.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
        </select>
      </label>
      {d.rol !== 'gerencia' && (
        <div className="campo"><span>{unaSola ? 'Unidad' : 'Unidades'}</span>
          {puedeTodas && <label className="casilla-check"><input type="checkbox" checked={d.todas} onChange={(e) => setD({ ...d, todas: e.target.checked })} />Todas las unidades</label>}
          {!(puedeTodas && d.todas) && unidadesPosibles.map((u) => (
            <label key={u.id} className="casilla-check"><input type={unaSola ? 'radio' : 'checkbox'} name="unidades" checked={d.unidades.includes(u.id)} onChange={(e) => cambiarUnidad(u.id, e.target.checked)} />{u.nombre} ({u.sigla})</label>
          ))}
        </div>
      )}
      {['recepcion', 'admin'].includes(d.rol) && (
        <label className="casilla-check"><input type="checkbox" checked={d.compartido} onChange={(e) => setD({ ...d, compartido: e.target.checked })} />
          <span>Usuario compartido <span className="tenue peq">(varias personas usan el mismo; al reportar se pide el nombre)</span></span></label>
      )}
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} />Activo</label>}
    </Modal>
  );
}

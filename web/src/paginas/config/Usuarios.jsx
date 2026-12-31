// Usuarios (sección 9): solo el Superadministrador los administra. El usuario es un nombre libre (recepcion.aladdin);
// la cédula es opcional y solo para cuentas personales. La clave inicial se muestra una sola vez y se cambia al primer ingreso.
// En la ficha: rol y unidades, permisos personalizados, bloqueo temporal, verificación en dos pasos y sesiones abiertas.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import { BotonNuevo, MenuPuntos } from '../../ui/piezas.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, normalizar, useAvisos } from '../../ui/componentes.jsx';
import { limpiarUsuario, usuarioValido, cedulaValida } from '@logica/constantes.js';
import { formatoFechaHora, formatoHora, formatoFecha } from '@logica/fechas.js';
import { useSearchParams } from 'react-router-dom';
import { plural } from '@logica/texto.js';
import { NombreMotel } from '../../ui/motel.jsx';
import { CodigoQR } from '../CodigosQR.jsx';

const sugerirUsuario = (nombre, rol, sigla) => {
  const base = normalizar(nombre).replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/).filter(Boolean);
  if (['recepcion', 'admin'].includes(rol) && sigla) return `${rol === 'recepcion' ? 'recepcion' : 'admin'}.${sigla.toLowerCase()}`;
  return base.length >= 2 ? `${base[0]}.${base[base.length - 1]}` : base[0] || '';
};

// §11.8 Sin entrar ni usar la app en 30 días (cuenta desde la creación si nunca entró)
const SIN_USO = 30 * 864e5;
const ultimaVez = (u) => u.ultimoUso || u.ultimoIngreso;
const sinUsar = (u) => u.activo && Date.now() - Date.parse(ultimaVez(u) || u.creado) > SIN_USO;

export default function Usuarios() {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [roles, setRoles] = useState([]);
  const [permisos, setPermisos] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [params] = useSearchParams();
  const [buscar, setBuscar] = useState('');
  const [rol, setRol] = useState('');
  const [soloSinUso, setSoloSinUso] = useState(false);
  const [editar, setEditar] = useState(null);
  const [clave, setClave] = useState(null);
  const [enlace, setEnlace] = useState(null);
  const cargar = useCallback(() => api.get('/api/usuarios').then((l) => { setLista(l); return l; }).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => {
    cargar().then((l) => { const id = Number(params.get('id')); const u = id && l?.find((x) => x.id === id); if (u) setEditar(fichaDe(u)); });
    api.get('/api/roles').then(setRoles).catch(() => {});
    api.get('/api/permisos').then(setPermisos).catch(() => {});
    api.get('/api/proveedores').then(setProveedores).catch(() => {});
  }, [cargar, params]);
  const nombreRol = (c) => roles.find((r) => r.codigo === c)?.nombre || c;
  const filas = useMemo(() => (lista || []).filter((u) => (!soloSinUso || sinUsar(u)) && (!rol || u.rol === rol) && (!buscar || normalizar(`${u.nombre} ${u.usuario} ${u.cedula || ''}`).includes(normalizar(buscar)))), [lista, rol, buscar, soloSinUso]);
  const nSinUso = useMemo(() => (lista || []).filter(sinUsar).length, [lista]);
  // Los que ven todos los moteles no cuentan: el aviso es de moteles donde nadie propio puede reportar
  const sinUsuarios = useMemo(() => (lista ? catalogo.unidades.filter((x) => x.activa && !x.demostracion && !lista.some((u) => u.activo && u.unidades.includes(x.id))) : []), [lista, catalogo]);
  const sigla = (id) => catalogo.unidades.find((x) => x.id === id)?.sigla;

  const guardar = async (d) => {
    try {
      const cuerpo = { usuario: d.usuario, nombre: d.nombre, cargo: d.cargo || null, rol: d.rol, unidades: d.unidades, todas: d.todas, compartido: d.compartido,
        cedula: d.compartido ? null : d.cedula || null, nombresFrecuentes: d.compartido ? d.nombresFrecuentes : [],
        permisosMas: d.permisosMas, permisosMenos: d.permisosMenos, dosPasos: d.dosPasos, sesionesCelular: Number(d.sesionesCelular) || 1,
        sesionesComputador: Number(d.sesionesComputador) || 1, proveedorId: d.proveedorId ? Number(d.proveedorId) : null };
      if (d.id) {
        await api.put(`/api/usuarios/${d.id}`, { ...cuerpo, activo: d.activo });
        avisar('Usuario guardado.');
      } else {
        const r = await api.post('/api/usuarios', cuerpo);
        setClave({ id: r.id, nombre: d.nombre, usuario: r.usuario, clave: r.clave, nuevo: true });
      }
      setEditar(null); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const restablecer = async (u) => {
    try { const r = await api.post(`/api/usuarios/${u.id}/clave`); setClave({ nombre: u.nombre, usuario: r.usuario, clave: r.clave }); setEditar(null); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  // §12 Enlace o QR de un solo uso: la persona crea su propia contraseña en su celular
  const pedirEnlace = async (u) => {
    try { const r = await api.post(`/api/usuarios/${u.id}/enlace`); setClave(null); setEditar(null); setEnlace({ ...r, id: u.id }); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const desbloquear = async (u) => {
    try { await api.post(`/api/usuarios/${u.id}/desbloquear`); avisar(`${u.nombre} puede volver a intentar.`); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const nuevo = (unidadId = null) => setEditar({ usuario: '', cedula: '', nombre: '', cargo: '', rol: 'operador', unidades: unidadId ? [unidadId] : [], todas: false,
    compartido: false, activo: true, nombresFrecuentes: [], permisosMas: [], permisosMenos: [], dosPasos: false, sesionesCelular: 1, sesionesComputador: 1, proveedorId: '' });

  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Usuarios</h2><p>Cada persona o cuenta compartida entra con su usuario. Desactivar quita el acceso y conserva el historial.</p></div>
        <BotonNuevo t="Nuevo usuario" onClick={() => nuevo()} /></div>
      <div className="panel-cuerpo pila">
        <div className="fila envolver">
          <input className="entrada crece" type="search" placeholder="Buscar por nombre, usuario o cédula" value={buscar} onChange={(e) => setBuscar(e.target.value)} style={{ minWidth: 180 }} />
          <select className="entrada" style={{ width: 'auto' }} value={rol} onChange={(e) => setRol(e.target.value)}>
            <option value="">Todos los roles</option>{roles.map((r) => <option key={r.codigo} value={r.codigo}>{r.nombre}</option>)}
          </select>
          <button type="button" className="chip" aria-pressed={soloSinUso} onClick={() => setSoloSinUso(!soloSinUso)}>Sin usar hace 30 días<span className="cuenta">{nSinUso}</span></button>
        </div>
        {sinUsuarios.length > 0 && (
          <div className="banda alerta moteles-sin-usuarios"><Icon n="alerta" />
            <span className="crece">{sinUsuarios.length === 1 ? 'Este motel no tiene ningún usuario propio y nadie de allí puede reportar:' : 'Estos moteles no tienen ningún usuario propio y nadie de allí puede reportar:'}</span>
            <span className="fila envolver">{sinUsuarios.map((x) => <button key={x.id} type="button" className="btn btn-chico" onClick={() => nuevo(x.id)}><NombreMotel id={x.id} /><Icon n="mas" t={15} />Crear usuario</button>)}</span></div>
        )}
        {!lista ? <Cargando /> : (
          <ul className="lista-simple">
            {filas.map((u) => (
              <li key={u.id} className={u.activo ? '' : 'inactivo'}>
                <Icon n={u.compartido ? 'personas' : 'persona'} />
                <span className="crece">
                  <strong>{u.nombre}</strong>{!u.activo && <span className="pill" style={{ marginLeft: 6 }}>Inactivo</span>}
                  {u.debeCambiar && u.activo && <span className="pill" style={{ marginLeft: 6 }}>Clave inicial</span>}
                  {u.bloqueadoHasta && <span className="pill fuera" style={{ marginLeft: 6 }}><Icon n="bloqueo" t={12} />Bloqueado hasta {formatoHora(u.bloqueadoHasta)}</span>}
                  {u.suspendido && <span className="pill fuera" style={{ marginLeft: 6 }}><Icon n="bloqueo" t={12} />{u.suspendidoHasta ? `Bloqueado hasta ${formatoFecha(u.suspendidoHasta)}` : 'Bloqueado'}</span>}
                  {u.personalizados && <span className="pill estado-asignado" style={{ marginLeft: 6 }}>Permisos personalizados</span>}
                  {u.dosPasos && <span className="pill" style={{ marginLeft: 6 }}><Icon n="escudo" t={12} />Dos pasos</span>}
                  <span className="tenue peq" style={{ display: 'block' }}>{u.usuario} · {nombreRol(u.rol)} · {u.todas ? 'Todas' : u.unidades.map(sigla).join(', ')}{u.compartido ? ' · compartida' : ''}{u.cargo ? ` · ${u.cargo}` : ''}</span>
                  <span className="tenue mini" style={{ display: 'block' }}>{ultimaVez(u) ? `Último uso ${formatoFechaHora(ultimaVez(u))}` : 'Nunca ha ingresado'}</span>
                </span>
                {u.bloqueadoHasta && <button className="btn btn-chico" onClick={() => desbloquear(u)}>Desbloquear</button>}
                <button className="btn btn-chico" onClick={() => setEditar(fichaDe(u))}><Icon n="editar" t={15} />Editar</button>
              </li>
            ))}
            {!filas.length && <li className="tenue">{soloSinUso && !buscar && !rol ? 'Todos han usado Logbook en los últimos 30 días.' : 'No hay usuarios que coincidan.'}</li>}
          </ul>
        )}
      </div>
      <IngresosNuevos onAbrir={(id) => { const u = lista?.find((x) => x.id === id); if (u) setEditar(fichaDe(u)); }} />
      {editar && <FormUsuario d0={editar} roles={roles} permisos={permisos} proveedores={proveedores} onCerrar={() => setEditar(null)} onGuardar={guardar} onClave={restablecer} onEnlace={pedirEnlace} onCambio={cargar} />}
      {enlace && <DialogoEnlace e={enlace} onCerrar={() => setEnlace(null)} />}
      {clave && (
        <Modal titulo={clave.nuevo ? 'Usuario creado' : 'Contraseña restablecida'} onCerrar={() => setClave(null)} pie={<button className="btn btn-primario" onClick={() => setClave(null)}>Listo</button>}>
          {clave.nuevo && clave.id && <div className="banda info" style={{ flexWrap: 'wrap' }}><Icon n="qr" /><span className="crece">Más fácil: envíele un enlace por WhatsApp y que cree su propia contraseña.</span><button className="btn btn-chico btn-primario" onClick={() => pedirEnlace(clave)}>Crear enlace</button></div>}
          <p>Entréguele estos datos a <strong>{clave.nombre}</strong>. La clave se muestra <strong>solo esta vez</strong> y deberá cambiarla al entrar.</p>
          <div className="campo"><span>Usuario</span><div className="clave-mostrada">{clave.usuario}</div></div>
          <div className="campo"><span>Clave inicial</span><div className="clave-mostrada">{clave.clave}</div></div>
          <button className="btn" onClick={() => navigator.clipboard?.writeText(`Logbook\nUsuario: ${clave.usuario}\nClave inicial: ${clave.clave}\n${window.location.origin}`).then(() => {})}><Icon n="copiar" />Copiar para enviar</button>
        </Modal>
      )}
    </section>
  );
}

/** Enlace de primer ingreso: QR para escanear al lado o mensaje de WhatsApp para enviar. */
function DialogoEnlace({ e, onCerrar }) {
  const avisar = useAvisos();
  const mensaje = `Hola, ${e.nombre}. Este es su enlace para entrar a Logbook y crear su contraseña:\n${e.url}\nSu usuario es ${e.usuario}. Sirve una sola vez, hasta el ${formatoFechaHora(e.vence)}`;
  return (
    <Modal titulo={`Enlace para ${e.nombre}`} descripcion={`Sirve una sola vez, hasta el ${formatoFechaHora(e.vence)} La persona crea su contraseña en su celular; nadie más la conoce.`} onCerrar={onCerrar}
      pie={<button className="btn" onClick={onCerrar}>Listo</button>}>
      <div className="pila" style={{ alignItems: 'center' }}>
        <div className="qr-enlace"><CodigoQR texto={e.url} tam={210} /></div>
        <p className="tenue peq" style={{ textAlign: 'center' }}>Si está al lado, que lo escanee con la cámara. Si no, envíeselo:</p>
        <div className="fila envolver" style={{ justifyContent: 'center' }}>
          <a className="btn btn-primario" href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer"><Icon n="chat" />Enviar por WhatsApp</a>
          <button className="btn" onClick={() => navigator.clipboard?.writeText(mensaje).then(() => avisar('Mensaje copiado.')).catch(() => {})}><Icon n="copiar" />Copiar mensaje</button>
        </div>
      </div>
    </Modal>
  );
}

/** 12.9.1 Ingresos desde equipos nuevos de los últimos 30 días (ya no salen en Avisos). */
function IngresosNuevos({ onAbrir }) {
  const [filas, setFilas] = useState(null);
  useEffect(() => { api.get('/api/usuarios/ingresos-nuevos').then(setFilas).catch(() => setFilas([])); }, []);
  if (!filas?.length) return null;
  return (
    <div className="panel-cuerpo pila-chica" style={{ borderTop: '1px solid var(--linea)' }}>
      <strong>Ingresos desde equipos nuevos (30 días)</strong>
      <ul className="lista-simple">
        {filas.slice(0, 12).map((f) => (
          <li key={f.id}>
            <Icon n={f.noFuiYo ? 'alerta' : f.tipo === 'celular' ? 'celular' : 'monitor'} />
            <span className="crece"><strong>{f.nombre}</strong>{f.noFuiYo && <span className="pill fuera" style={{ marginLeft: 6 }}>No fui yo</span>}
              <span className="tenue peq" style={{ display: 'block' }}>{[f.dispositivo, f.ciudad && `cerca de ${f.ciudad}`, formatoFechaHora(f.creado)].filter(Boolean).join(' · ')}</span></span>
            <button className="btn btn-chico" onClick={() => onAbrir(f.usuarioId)}>Ver</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ficha editable a partir del usuario que da el servidor. */
const fichaDe = (u) => ({ ...u, cedula: u.cedula || '', cargo: u.cargo || '', todas: u.todasPropia, proveedorId: u.proveedorId || '', permisosMas: u.permisosMas || [], permisosMenos: u.permisosMenos || [] });

function FormUsuario({ d0, roles, permisos, proveedores, onCerrar, onGuardar, onClave, onEnlace, onCambio }) {
  const { catalogo } = useApp();
  const [d, setD] = useState(d0);
  const [pestana, setPestana] = useState('datos');
  const [tocadoUsuario, setTocadoUsuario] = useState(!!d0.id);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const rol = roles.find((r) => r.codigo === d.rol) || {};
  const unidadesPosibles = catalogo.unidades;
  const puedeTodas = !rol.todas && !rol.unaUnidad;
  const unaSola = !!rol.unaUnidad;
  const login = limpiarUsuario(d.usuario);
  const cedulaOk = d.compartido || !d.cedula.trim() || cedulaValida(d.cedula);
  const valido = usuarioValido(login) && cedulaOk && d.nombre.trim().length >= 3
    && (rol.todas || rol.soloAsignadas || (puedeTodas && d.todas) || (unaSola ? d.unidades.length === 1 : d.unidades.length > 0));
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
  // Permiso efectivo de una casilla: el del rol, salvo que a esta persona se le haya dado o quitado
  const delRol = (c) => (rol.permisos || []).includes(c);
  const efectivo = (c) => (delRol(c) || d.permisosMas.includes(c)) && !d.permisosMenos.includes(c);
  const alternar = (c) => {
    const quiere = !efectivo(c);
    const mas = d.permisosMas.filter((x) => x !== c), menos = d.permisosMenos.filter((x) => x !== c);
    if (quiere && !delRol(c)) mas.push(c);
    if (!quiere && delRol(c)) menos.push(c);
    setD({ ...d, permisosMas: mas, permisosMenos: menos });
  };
  const personalizados = d.permisosMas.length + d.permisosMenos.length;
  const modulos = [...new Set(permisos.map((p) => p.modulo))];
  return (
    <Modal titulo={d0.id ? 'Editar usuario' : 'Nuevo usuario'} onCerrar={onCerrar}
      pie={<>
        {d0.id && <span style={{ marginRight: 'auto' }}><MenuPuntos opciones={[d0.activo && d0.rol !== 'superadmin' && { t: 'Enlace para entrar', i: 'qr', onClick: () => onEnlace(d0) },
          { t: 'Restablecer clave', i: 'llave', onClick: () => onClave(d0) }]} /></span>}
        <button className="btn" onClick={onCerrar}>Cancelar</button>
        <button className="btn btn-primario" disabled={!valido} onClick={() => onGuardar({ ...d, usuario: login, todas: puedeTodas ? d.todas : false, unidades: rol.todas || (puedeTodas && d.todas) ? [] : d.unidades })}>Guardar</button>
      </>}>
      <div className="segmentado" role="tablist" aria-label="Secciones de la ficha" style={{ marginBottom: '.75rem', flexWrap: 'wrap', flexShrink: 0 }}>
        {[['datos', 'Datos y rol'], ['permisos', personalizados ? `Permisos (${personalizados})` : 'Permisos'], ...(d0.id ? [['seguridad', 'Seguridad y sesiones']] : [])].map(([k, t]) => (
          <button key={k} role="tab" aria-selected={pestana === k} aria-pressed={pestana === k} onClick={() => setPestana(k)}>{t}</button>))}
      </div>
      {pestana === 'permisos' && (
        <div className="pila">
          <p className="peq suave">Parten del rol <strong>{rol.nombre}</strong>. Lo que cambie aquí es solo para esta persona y queda marcado.</p>
          {personalizados > 0 && <div className="banda info"><Icon n="info" /><span className="crece">{plural(personalizados, 'permiso distinto', 'permisos distintos')} al rol.</span>
            <button className="btn btn-chico" onClick={() => setD({ ...d, permisosMas: [], permisosMenos: [] })}>Volver a los del rol</button></div>}
          {modulos.map((m) => {
            const grupo = permisos.filter((p) => p.modulo === m), distintos = grupo.filter((p) => efectivo(p.clave) !== delRol(p.clave)).length;
            return (
              <details key={m} className="grupo-permisos" open={distintos > 0 || undefined}>
                <summary><strong className="crece">{m}</strong>{distintos > 0 && <span className="pill estado-asignado">{plural(distintos, 'distinto', 'distintos')}</span>}
                  <span className="tenue peq num">{grupo.filter((p) => efectivo(p.clave)).length} de {grupo.length}</span><Icon n="der" t={16} /></summary>
                <div className="permisos-switches">
                  {grupo.map((p) => {
                    const si = efectivo(p.clave), cambio = si !== delRol(p.clave);
                    return (
                      <label key={p.clave} className={`interruptor compacto ${cambio ? 'cambiada' : ''}`}>
                        <span className="crece">{p.nombre}{cambio && <small>{si ? 'Se le dio: el rol no lo tiene' : 'Se le quitó: el rol sí lo tiene'}</small>}</span>
                        <input type="checkbox" role="switch" checked={si} onChange={() => alternar(p.clave)} />
                      </label>
                    );
                  })}
                </div>
              </details>
            );
          })}
        </div>
      )}
      {pestana === 'seguridad' && <SeguridadUsuario u={d0} d={d} setD={setD} onCambio={onCambio} />}
      {pestana === 'datos' && <>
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
        <select className="entrada" value={d.rol} onChange={(e) => { const r = roles.find((x) => x.codigo === e.target.value); set({ rol: e.target.value, unidades: r?.unaUnidad ? d.unidades.slice(0, 1) : d.unidades }); }}>
          {roles.map((r) => <option key={r.codigo} value={r.codigo}>{r.nombre}{r.bloqueado ? ' (bloqueado)' : ''}</option>)}
        </select>
        {rol.descripcion && <small>{rol.descripcion}</small>}
      </label>
      {rol.soloAsignadas && (
        <label className="campo"><span>Empresa contratista</span>
          <select className="entrada" value={d.proveedorId} onChange={(e) => setD({ ...d, proveedorId: e.target.value })}>
            <option value="">Elija el proveedor</option>{proveedores.filter((p) => p.activo).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
          <small>Verá solo las tareas del cronograma asignadas a esta empresa, mientras estén abiertas.</small></label>
      )}
      {rol.todas ? <p className="peq suave">Este rol ve todas las unidades.</p> : (
        <div className="campo"><span>{unaSola ? 'Unidad' : 'Unidades'}</span>
          {puedeTodas && <label className="casilla-check"><input type="checkbox" checked={d.todas} onChange={(e) => setD({ ...d, todas: e.target.checked })} />Todas las unidades</label>}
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
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} />Activo (desactivar quita el acceso para siempre y conserva el historial)</label>}
      </>}
    </Modal>
  );
}

/** Bloqueo temporal, verificación en dos pasos, cupos de sesiones y sesiones abiertas (9.4.5 y 9.6). */
function SeguridadUsuario({ u, d, setD, onCambio }) {
  const avisar = useAvisos();
  const [sesiones, setSesiones] = useState(null);
  const [bloqueo, setBloqueo] = useState({ motivo: '', hasta: '' });
  const [estado, setEstado] = useState(u);
  const cargar = useCallback(() => api.get(`/api/usuarios/${u.id}/sesiones`).then(setSesiones).catch(() => setSesiones([])), [u.id]);
  useEffect(() => { cargar(); }, [cargar]);
  const bloquear = async (si) => {
    try {
      const r = await api.post(`/api/usuarios/${u.id}/bloqueo`, si ? { bloqueado: true, motivo: bloqueo.motivo, hasta: bloqueo.hasta || null } : { bloqueado: false });
      setEstado(r); avisar(si ? 'Usuario bloqueado y sus sesiones cerradas.' : 'Usuario desbloqueado.'); onCambio?.(); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const cerrar = async (ref) => {
    try { await api.del(`/api/usuarios/${u.id}/sesiones/${ref}`); avisar('Sesión cerrada.'); cargar(); onCambio?.(); } catch (e) { avisar(e.message, 'error'); }
  };
  const reiniciar2p = async () => {
    try { await api.post(`/api/usuarios/${u.id}/dos-pasos/reiniciar`); avisar('La verificación en dos pasos se configurará de nuevo en el próximo ingreso.'); onCambio?.(); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <div className="pila">
      <div className="pila-chica">
        <h3 className="seccion-titulo">Bloqueo temporal</h3>
        {estado.suspendido ? (
          <div className="banda alerta"><Icon n="bloqueo" /><span className="crece">Bloqueado{estado.suspendidoHasta ? ` hasta el ${formatoFechaHora(estado.suspendidoHasta)}` : ''}: {estado.suspensionMotivo}</span>
            <button className="btn btn-chico" onClick={() => bloquear(false)}>Desbloquear</button></div>
        ) : (
          <div className="rejilla-campos">
            <label className="campo"><span>Motivo</span><input className="entrada" value={bloqueo.motivo} maxLength={300} onChange={(e) => setBloqueo({ ...bloqueo, motivo: e.target.value })} placeholder="Vacaciones, investigación…" /></label>
            <label className="campo"><span>Hasta (opcional)</span><input className="entrada" type="date" value={bloqueo.hasta} onChange={(e) => setBloqueo({ ...bloqueo, hasta: e.target.value })} /></label>
            <div className="campo" style={{ alignSelf: 'end' }}><button className="btn btn-peligro" disabled={bloqueo.motivo.trim().length < 5} onClick={() => bloquear(true)}><Icon n="bloqueo" />Bloquear</button></div>
          </div>
        )}
        <small className="tenue">Es temporal y distinto de desactivar: el usuario no puede entrar mientras dure, y se cierran sus sesiones.</small>
      </div>
      <div className="pila-chica">
        <h3 className="seccion-titulo">Verificación en dos pasos</h3>
        <label className="casilla-check"><input type="checkbox" checked={d.dosPasos} onChange={(e) => setD({ ...d, dosPasos: e.target.checked })} />Pedir código de una app autenticadora al entrar desde un equipo nuevo</label>
        {u.conDosPasos && <div><button className="btn btn-chico" onClick={reiniciar2p}>Reiniciar (celular perdido o cambiado)</button></div>}
      </div>
      <div className="pila-chica">
        <h3 className="seccion-titulo">Sesiones permitidas</h3>
        <div className="rejilla-campos">
          <label className="campo"><span>Celulares o tabletas</span><input className="entrada" type="number" min="1" max="5" value={d.sesionesCelular} onChange={(e) => setD({ ...d, sesionesCelular: e.target.value })} /></label>
          <label className="campo"><span>Computadores</span><input className="entrada" type="number" min="1" max="5" value={d.sesionesComputador} onChange={(e) => setD({ ...d, sesionesComputador: e.target.value })} /></label>
        </div>
        <small className="tenue">Si entra en otro equipo cuando ya tiene todas las permitidas, se cierra la más antigua del mismo tipo.</small>
      </div>
      <div className="pila-chica">
        <h3 className="seccion-titulo">Sesiones abiertas</h3>
        {!sesiones ? <Cargando /> : !sesiones.length ? <p className="peq tenue">Ninguna.</p> : (
          <ul className="lista-simple">
            {sesiones.map((x) => (
              <li key={x.ref || x.creado}>
                <Icon n={x.tipo === 'celular' ? 'telefono' : 'tablero'} />
                <span className="crece"><strong>{x.dispositivo || 'Equipo desconocido'}</strong>
                  <span className="tenue peq" style={{ display: 'block' }}>{x.tipo === 'celular' ? 'Celular' : 'Computador'} · IP {x.ip || '—'}{x.ciudad ? ` · ${x.ciudad}` : ''} · ingresó {formatoFechaHora(x.creado)} · último uso {formatoFechaHora(x.ultimaActividad)}</span></span>
                {x.ref && <button className="btn btn-chico" onClick={() => cerrar(x.ref)}>Cerrar</button>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

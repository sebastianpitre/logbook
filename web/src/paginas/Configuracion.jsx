// Configuración del sistema (sección 9): exclusiva del Superadministrador, salvo los catálogos que delegue a otro rol.
// «Mi cuenta» quedó en su propia página (/cuenta) para todos.
import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Navigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Modal, useAvisos } from '../ui/componentes.jsx';
import { FormClave } from './CambiarClave.jsx';
import { PillMotel, estiloMotel } from '../ui/motel.jsx';
import { IngresoRapido } from '../ui/ingresoRapido.jsx';
import { COLORES_UNIDAD } from '@logica/unidades.js';
import { estadoPush, activarPush, desactivarPush } from '../pwa.js';

const Usuarios = lazy(() => import('./config/Usuarios.jsx'));
const Roles = lazy(() => import('./config/Roles.jsx'));
const Ubicaciones = lazy(() => import('./config/Ubicaciones.jsx'));
const Importar = lazy(() => import('./config/Importar.jsx'));
const ClasesActivo = lazy(() => import('./config/ClasesActivo.jsx'));
const Empresa = lazy(() => import('./config/Empresa.jsx'));
const Tarifas = lazy(() => import('./config/Tarifas.jsx'));

const SECCIONES = [
  { k: 'usuarios', t: 'Usuarios', permiso: 'usuarios' },
  { k: 'roles', t: 'Roles y permisos', permiso: 'usuarios' },
  { k: 'empresa', t: 'Empresa', permiso: 'empresa' },
  { k: 'unidades', t: 'Unidades', permiso: 'unidades' },
  { k: 'ubicaciones', t: 'Habitaciones y áreas', permiso: 'ubicaciones' },
  { k: 'clases', t: 'Clases de activo', permiso: 'clasesActivo' },
  { k: 'categorias', t: 'Categorías', permiso: 'catalogos' },
  { k: 'tiempos', t: 'Tiempos y ajustes', permiso: 'catalogos' },
  { k: 'tarifas', t: 'Tarifas y venta perdida', permiso: 'tarifas' },
  { k: 'chequeo', t: 'Lista de chequeo', permiso: 'editarChequeo' },
  { k: 'importar', t: 'Importar Excel', permiso: 'catalogos' },
];

export default function Configuracion() {
  const { seccion } = useParams();
  const { puede } = useApp();
  const visibles = SECCIONES.filter((s) => !s.permiso || puede(s.permiso));
  // 9.4.7 Escribir la dirección a mano no abre nada que no tenga permitido
  if (!visibles.length) return <NoDisponible />;
  if (seccion === 'cuenta') return <Navigate to="/cuenta" replace />;
  if (['proveedores', 'repuestos', 'formatos'].includes(seccion)) return <Navigate to={`/${seccion}`} replace />;
  const actual = seccion ? visibles.find((s) => s.k === seccion) : visibles[0];
  if (!actual) return <NoDisponible />;
  const C = { roles: Roles, empresa: Empresa, unidades: Unidades, ubicaciones: Ubicaciones, usuarios: Usuarios, clases: ClasesActivo, tarifas: Tarifas, categorias: Categorias, tiempos: Tiempos, chequeo: ItemsChequeo, importar: Importar }[actual.k];
  return (
    <>
      <Cabecera titulo="Configuración" sub={actual.t} />
      <div className={`contenido ${visibles.length > 1 ? 'config-marco' : ''}`}>
        {visibles.length > 1 && (
          // 13.2 En pantalla ancha es un menú lateral (no se corta ningún nombre); en el celular, pestañas que se deslizan
          <nav className="pestanas config-nav" aria-label="Secciones">
            {visibles.map((s) => <NavLink key={s.k} to={`/configuracion/${s.k}`} end className={() => (s.k === actual.k ? 'activo' : '')}>{s.t}</NavLink>)}
          </nav>
        )}
        <div className="config-cuerpo"><Suspense fallback={<Cargando />}><C /></Suspense></div>
      </div>
    </>
  );
}

/** Página que no existe para este usuario (no se revela qué hay detrás). */
export function NoDisponible() {
  return (
    <>
      <Cabecera titulo="No disponible" />
      <div className="contenido estrecho"><section className="panel panel-cuerpo"><p className="tenue">Esta página no existe o no está disponible para su usuario.</p></section></div>
    </>
  );
}

export function Cuenta() {
  const { usuario, nombreRol, tema, setTema } = useApp();
  const avisar = useAvisos();
  const [push, setPush] = useState(null);
  useEffect(() => { estadoPush().then(setPush); }, []);
  const cambiarPush = async () => {
    try {
      if (push?.estado === 'activo') { await desactivarPush(); avisar('Avisos desactivados en este dispositivo.'); }
      else { await activarPush(); avisar('Avisos activados en este dispositivo.'); }
      setPush(await estadoPush());
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <div className="rejilla-informe">
      <section className="panel panel-cuerpo pila">
        <div><h2>{usuario.nombre}</h2><p className="tenue">{nombreRol} · usuario {usuario.usuario}{usuario.cedula ? ` · cédula ${usuario.cedula}` : ''}{usuario.compartido ? ' · cuenta compartida' : ''}</p>
          <p className="peq suave" style={{ marginTop: 4 }}>{usuario.todas || usuario.todasUnidades ? 'Todas las unidades' : usuario.unidadesDetalle?.map((u) => u.nombre).join(', ')}</p></div>
        <div className="fila envolver">
          <span className="negrita peq">Tema</span>
          <div className="segmentado">
            <button aria-pressed={tema === 'claro'} onClick={() => setTema('claro')}><Icon n="sol" t={15} /> Claro</button>
            <button aria-pressed={tema === 'oscuro'} onClick={() => setTema('oscuro')}><Icon n="luna" t={15} /> Oscuro</button>
          </div>
        </div>
        <div className="pila-chica">
          <span className="negrita peq">Avisos en este dispositivo</span>
          {!push ? null : push.estado === 'no-soportado' ? <p className="peq suave">{push.motivo}</p>
            : push.estado === 'bloqueado' ? <p className="peq suave">Bloqueados en el navegador. Actívelos en los permisos del sitio.</p>
              : <button className={`btn ${push.estado === 'activo' ? '' : 'btn-primario'}`} onClick={cambiarPush}><Icon n="campana" />{push.estado === 'activo' ? 'Desactivar avisos' : 'Activar avisos'}</button>}
        </div>
      </section>
      <section className="panel panel-cuerpo pila">
        <h2>Cambiar contraseña</h2>
        <FormClave />
      </section>
      <IngresoRapido />
      {!usuario.compartido && <AvisosWhatsapp />}
    </div>
  );
}

// 7.1 Avisos por WhatsApp: solo si el servidor tiene la cuenta de WhatsApp configurada. Cada quien decide y da su número.
function AvisosWhatsapp() {
  const { usuario, cargarSesion } = useApp();
  const avisar = useAvisos();
  const [activo, setActivo] = useState(null);
  const [tel, setTel] = useState(usuario.telefono ? usuario.telefono.replace(/^57/, '') : '');
  const [si, setSi] = useState(!!usuario.avisosWhatsapp);
  useEffect(() => { api.get('/api/integraciones').then((x) => setActivo(x.whatsapp)).catch(() => setActivo(false)); }, []);
  if (!activo) return null;
  const guardar = async () => {
    try {
      const r = await api.put('/api/auth/whatsapp', { telefono: tel.trim() || null, avisos: si });
      avisar(r.avisosWhatsapp ? 'Recibirá los avisos importantes por WhatsApp.' : 'Avisos por WhatsApp desactivados.');
      cargarSesion?.();
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <section className="panel panel-cuerpo pila">
      <h2>Avisos por WhatsApp</h2>
      <p className="peq suave">Solo los importantes: asignaciones, muy urgentes, vencidos, tareas del cronograma y alertas de gerencia. Lo demás sigue llegando a la campanita.</p>
      <label className="campo"><span>Celular</span><input className="entrada" type="tel" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="300 123 4567" maxLength={20} /></label>
      <label className="interruptor"><span><strong>Quiero recibir avisos por WhatsApp</strong></span><input type="checkbox" checked={si} onChange={(e) => setSi(e.target.checked)} /></label>
      <div><button className="btn btn-primario" onClick={guardar}>Guardar</button></div>
    </section>
  );
}

function Unidades() {
  const { catalogo, cargarCatalogo } = useApp();
  const avisar = useAvisos();
  const [editar, setEditar] = useState(null);
  const guardar = async (u) => {
    try {
      if (u.id) await api.put(`/api/unidades/${u.id}`, { nombre: u.nombre, sigla: u.sigla, activa: u.activa, color: u.color });
      else await api.post('/api/unidades', { nombre: u.nombre, sigla: u.sigla, ...(u.color ? { color: u.color } : {}) });
      avisar(u.id ? 'Unidad guardada.' : 'Unidad creada con sus áreas comunes.');
      setEditar(null); cargarCatalogo();
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Unidades de negocio</h2><p>Cada motel tiene su color, que se ve en todo el sistema, y su sigla: los pendientes se numeran ALD-0001, HOL-0001…</p></div>
        <button className="btn btn-primario" onClick={() => setEditar({ nombre: '', sigla: '', activa: true })}><Icon n="mas" />Nueva</button></div>
      <ul className="lista-simple panel-cuerpo">
        {catalogo.unidades.map((u) => (
          <li key={u.id} className={u.activa ? '' : 'inactivo'}>
            <span className="codigo" style={{ minWidth: '3.5rem' }}>{u.sigla}</span><span className="crece"><PillMotel id={u.id} nombre={u.nombre} /></span>
            {!u.activa && <span className="pill">Inactiva</span>}
            <button className="btn btn-chico" onClick={() => setEditar(u)}><Icon n="editar" t={15} />Editar</button>
          </li>
        ))}
        {!catalogo.unidades.length && <li className="tenue">Todavía no hay unidades. Cree la primera.</li>}
      </ul>
      {editar && <FormUnidad u={editar} onCerrar={() => setEditar(null)} onGuardar={guardar} />}
    </section>
  );
}

function FormUnidad({ u, onCerrar, onGuardar }) {
  const [d, setD] = useState(u);
  const { catalogo } = useApp();
  const usados = new Map(catalogo.unidades.filter((x) => x.id !== u.id && x.activa).map((x) => [x.color, x.nombre]));
  return (
    <Modal titulo={u.id ? 'Editar unidad' : 'Nueva unidad'} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={d.nombre.trim().length < 2 || !/^[A-Za-z0-9]{2,5}$/.test(d.sigla)} onClick={() => onGuardar(d)}>Guardar</button></>}>
      <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="Motel Aladdin" maxLength={80} /></label>
      <label className="campo"><span>Sigla</span><input className="entrada" value={d.sigla} onChange={(e) => setD({ ...d, sigla: e.target.value.toUpperCase() })} placeholder="ALD" maxLength={5} style={{ textTransform: 'uppercase' }} />
        <small>2 a 5 letras o números. {u.id ? 'Si la cambia, los números ya creados conservan la sigla anterior.' : ''}</small></label>
      <div className="campo"><span>Color del motel</span>
        <div className="paleta" role="radiogroup" aria-label="Color del motel">
          {COLORES_UNIDAD.map((c) => (
            <button type="button" key={c.color} role="radio" aria-checked={d.color === c.color} className="con-motel" style={estiloMotel(c.color)} title={usados.has(c.color) ? `${c.nombre} (lo usa ${usados.get(c.color)})` : c.nombre}
              onClick={() => setD({ ...d, color: c.color })}>{d.color === c.color && <Icon n="check" t={18} />}<small>{usados.has(c.color) ? usados.get(c.color) : c.nombre}</small></button>
          ))}
        </div>
        <small>No hay rojo, naranja, amarillo ni verde: esos significan prioridad o estado.</small></div>
      {u.id && <label className="casilla-check"><input type="checkbox" checked={d.activa} onChange={(e) => setD({ ...d, activa: e.target.checked })} />Activa (desactivarla la oculta de los formularios; el historial se conserva)</label>}
    </Modal>
  );
}

function Categorias() {
  const { catalogo, cargarCatalogo } = useApp();
  const avisar = useAvisos();
  const [editar, setEditar] = useState(null);
  const guardar = async (c) => {
    try {
      if (c.id) await api.put(`/api/categorias/${c.id}`, { nombre: c.nombre, icono: c.icono, activa: c.activa });
      else await api.post('/api/categorias', { nombre: c.nombre, icono: c.icono });
      setEditar(null); cargarCatalogo(); avisar('Categoría guardada.');
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <section className="panel">
      <div className="panel-cab"><h2>Categorías de daño</h2><button className="btn btn-primario" onClick={() => setEditar({ nombre: '', icono: 'mas', activa: true })}><Icon n="mas" />Nueva</button></div>
      <ul className="lista-simple panel-cuerpo">
        {catalogo.categorias.map((c) => (
          <li key={c.id} className={c.activa ? '' : 'inactivo'}><Icon n={c.icono} /><span className="crece negrita">{c.nombre}</span>{!c.activa && <span className="pill">Inactiva</span>}
            <button className="btn btn-chico" onClick={() => setEditar(c)}><Icon n="editar" t={15} />Editar</button></li>
        ))}
      </ul>
      {editar && (
        <FormCategoria c={editar} iconos={catalogo.iconos} onCerrar={() => setEditar(null)} onGuardar={guardar} />
      )}
    </section>
  );
}
function FormCategoria({ c, iconos, onCerrar, onGuardar }) {
  const [d, setD] = useState(c);
  return (
    <Modal titulo={c.id ? 'Editar categoría' : 'Nueva categoría'} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={d.nombre.trim().length < 2} onClick={() => onGuardar(d)}>Guardar</button></>}>
      <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} maxLength={50} /></label>
      <div className="campo"><span>Ícono</span>
        <div className="categorias" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(52px, 1fr))' }}>
          {iconos.map((i) => <button key={i} aria-pressed={d.icono === i} style={{ minHeight: 52 }} onClick={() => setD({ ...d, icono: i })} aria-label={i}><Icon n={i} t={24} /></button>)}
        </div>
      </div>
      {c.id && <label className="casilla-check"><input type="checkbox" checked={d.activa} onChange={(e) => setD({ ...d, activa: e.target.checked })} />Activa</label>}
    </Modal>
  );
}

function Tiempos() {
  const { catalogo, cargarCatalogo } = useApp();
  const avisar = useAvisos();
  const [horas, setHoras] = useState(() => Object.fromEntries(catalogo.prioridades.map((p) => [p.codigo, p.horasObjetivo])));
  const [auto, setAuto] = useState(catalogo.ajustes.horasVerificacionAuto ?? 48);
  const [chequeoDias, setChequeoDias] = useState(catalogo.ajustes.chequeoCadaDias ?? 0);
  const [diasHerr, setDiasHerr] = useState(catalogo.ajustes.herramientasDiasAviso ?? 7);
  const [diasCal, setDiasCal] = useState(catalogo.ajustes.calibracionDiasAviso ?? 15);
  const guardar = async () => {
    try {
      for (const p of catalogo.prioridades) if (Number(horas[p.codigo]) !== p.horasObjetivo) await api.put(`/api/prioridades/${p.codigo}`, { horasObjetivo: Number(horas[p.codigo]) });
      if (Number(auto) !== catalogo.ajustes.horasVerificacionAuto) await api.put('/api/ajustes', { horasVerificacionAuto: Number(auto) });
      if (Number(chequeoDias) !== (catalogo.ajustes.chequeoCadaDias ?? 0)) await api.put('/api/ajustes', { chequeoCadaDias: Math.max(0, Math.round(Number(chequeoDias) || 0)) });
      if (Number(diasHerr) !== (catalogo.ajustes.herramientasDiasAviso ?? 7) || Number(diasCal) !== (catalogo.ajustes.calibracionDiasAviso ?? 15)) {
        await api.put('/api/ajustes', { herramientasDiasAviso: Math.max(1, Math.round(Number(diasHerr) || 7)), calibracionDiasAviso: Math.max(1, Math.round(Number(diasCal) || 15)) });
      }
      await cargarCatalogo(); avisar('Ajustes guardados. Los tiempos aplican a los pendientes que se reporten desde ahora.');
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Tiempos objetivo y ajustes</h2><p>En horas corridas desde el reporte, sin contar el tiempo en espera. Cambiarlos no altera los pendientes ya reportados.</p></div></div>
      <div className="panel-cuerpo pila">
        {catalogo.prioridades.map((p) => (
          <label key={p.codigo} className="fila-entre" style={{ borderLeft: `5px solid ${p.color}`, paddingLeft: '.7rem' }}>
            <span><strong>{p.nombre}</strong><span className="tenue peq" style={{ display: 'block' }}>{p.uso}</span></span>
            <span className="fila"><input className="entrada" type="number" min="0.5" max="8760" step="0.5" style={{ width: 96 }} value={horas[p.codigo]} onChange={(e) => setHoras({ ...horas, [p.codigo]: e.target.value })} />h</span>
          </label>
        ))}
        <label className="fila-entre" style={{ borderTop: '1px solid var(--linea)', paddingTop: '.9rem' }}>
          <span><strong>Verificación automática</strong><span className="tenue peq" style={{ display: 'block' }}>Si nadie verifica un trabajo terminado en este tiempo, se verifica solo y queda anotado.</span></span>
          <span className="fila"><input className="entrada" type="number" min="1" max="720" style={{ width: 96 }} value={auto} onChange={(e) => setAuto(e.target.value)} />h</span>
        </label>
        <label className="fila-entre" style={{ borderTop: '1px solid var(--linea)', paddingTop: '.9rem' }}>
          <span><strong>Chequeo programado de habitaciones</strong><span className="tenue peq" style={{ display: 'block' }}>Cada cuántos días debe revisarse cada habitación con la lista de chequeo. Cada mañana el jefe y el administrador reciben las que se pasaron. 0 = sin programa.</span></span>
          <span className="fila"><input className="entrada" type="number" min="0" max="365" style={{ width: 96 }} value={chequeoDias} onChange={(e) => setChequeoDias(e.target.value)} />días</span>
        </label>
        <label className="fila-entre" style={{ borderTop: '1px solid var(--linea)', paddingTop: '.9rem' }}>
          <span><strong>Herramientas sin devolver</strong><span className="tenue peq" style={{ display: 'block' }}>Después de cuántos días con una herramienta prestada se avisa al jefe y a quien la tiene.</span></span>
          <span className="fila"><input className="entrada" type="number" min="1" max="365" style={{ width: 96 }} value={diasHerr} onChange={(e) => setDiasHerr(e.target.value)} />días</span>
        </label>
        <label className="fila-entre" style={{ borderTop: '1px solid var(--linea)', paddingTop: '.9rem' }}>
          <span><strong>Aviso de calibración</strong><span className="tenue peq" style={{ display: 'block' }}>Con cuántos días de anticipación se avisa la próxima calibración o revisión de un equipo de medición.</span></span>
          <span className="fila"><input className="entrada" type="number" min="1" max="120" style={{ width: 96 }} value={diasCal} onChange={(e) => setDiasCal(e.target.value)} />días</span>
        </label>
        <div><button className="btn btn-primario" onClick={guardar}>Guardar ajustes</button></div>
      </div>
    </section>
  );
}

function ItemsChequeo() {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [items, setItems] = useState(null);
  const [editar, setEditar] = useState(null);
  const cargar = () => api.get('/api/chequeo/items').then(setItems).catch((e) => avisar(e.message, 'error'));
  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const guardar = async (d) => {
    const cuerpo = { nombre: d.nombre.trim(), categoriaId: Number(d.categoriaId), prioridad: d.prioridad, clase: d.clase };
    try {
      if (d.id) await api.put(`/api/chequeo/items/${d.id}`, { ...cuerpo, activo: d.activo }); else await api.post('/api/chequeo/items', cuerpo);
      setEditar(null); cargar(); avisar('Ítem guardado.');
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Lista de chequeo</h2><p>Lo que se revisa en cada habitación. Cada ítem malo crea un pendiente con esta categoría y prioridad.</p></div>
        <button className="btn btn-primario" onClick={() => setEditar({ nombre: '', categoriaId: catalogo.categorias[0]?.id, prioridad: 'normal', clase: 'habitacion', activo: true })}><Icon n="mas" />Nuevo ítem</button></div>
      {!items ? <Cargando /> : (
        <ul className="lista-simple panel-cuerpo">
          {items.map((i) => (
            <li key={i.id} className={i.activo ? '' : 'inactivo'}><Icon n="check" /><span className="crece"><strong>{i.nombre}</strong>
              <span className="tenue peq" style={{ display: 'block' }}>{i.categoria} · {catalogo.prioridades.find((p) => p.codigo === i.prioridad)?.nombre} · {{ habitacion: 'Habitaciones', area: 'Áreas', ambas: 'Habitaciones y áreas' }[i.clase]}</span></span>
              <button className="btn btn-chico btn-icono" onClick={() => setEditar({ ...i })} aria-label={`Editar ${i.nombre}`}><Icon n="editar" t={15} /></button></li>
          ))}
        </ul>
      )}
      {editar && (
        <Modal titulo={editar.id ? 'Editar ítem' : 'Nuevo ítem'} onCerrar={() => setEditar(null)}
          pie={<><button className="btn" onClick={() => setEditar(null)}>Cancelar</button><button className="btn btn-primario" disabled={editar.nombre.trim().length < 2} onClick={() => guardar(editar)}>Guardar</button></>}>
          <label className="campo"><span>Qué se revisa</span><input className="entrada" value={editar.nombre} onChange={(e) => setEditar({ ...editar, nombre: e.target.value })} maxLength={80} /></label>
          <div className="rejilla-campos">
            <label className="campo"><span>Categoría</span><select className="entrada" value={editar.categoriaId} onChange={(e) => setEditar({ ...editar, categoriaId: e.target.value })}>{catalogo.categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            <label className="campo"><span>Prioridad si está malo</span><select className="entrada" value={editar.prioridad} onChange={(e) => setEditar({ ...editar, prioridad: e.target.value })}>{catalogo.prioridades.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}</select></label>
            <label className="campo"><span>Aplica a</span><select className="entrada" value={editar.clase} onChange={(e) => setEditar({ ...editar, clase: e.target.value })}><option value="habitacion">Habitaciones</option><option value="area">Áreas</option><option value="ambas">Ambas</option></select></label>
          </div>
          {editar.id && <label className="casilla-check"><input type="checkbox" checked={editar.activo} onChange={(e) => setEditar({ ...editar, activo: e.target.checked })} />Activo</label>}
        </Modal>
      )}
    </section>
  );
}

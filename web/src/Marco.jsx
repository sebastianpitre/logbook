import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useApp, cuentasDelDispositivo } from './estado.jsx';
import { api } from './api.js';
import Icon from './ui/Icon.jsx';
import { Modal, useAvisos } from './ui/componentes.jsx';
import { AvisoActualizarApp } from './ui/apk.jsx';
import { enviarCola, iniciarEnvioAutomatico, listarCola, quitarDeCola } from './ui/cola.js';

// Menú según los permisos del usuario (@logica/permisos.js). Solo se ve lo que cada quien puede hacer (9.4.7).
const ENLACES = [
  { a: '/', n: 'tablero', t: 'Tablero', fin: true, permiso: 'tablero' },
  { a: '/mis-tareas', n: 'tareas', t: 'Mis tareas', permiso: 'misTareas' },
  { a: '/reportar', n: 'camara', t: 'Reportar daño', permiso: 'reportar' },
  { a: '/fuera-de-servicio', n: 'bloqueo', t: 'Fuera de servicio', permiso: 'tablero' },
  { a: '/informes', n: 'informes', t: 'Informes', permiso: 'informes' },
  { a: '/chequeo', n: 'lista', t: 'Lista de chequeo', permiso: (p) => p('chequeo') || p('resultadosChequeo') },
  { a: '/cronograma', n: 'gantt', t: 'Cronograma', permiso: 'cronograma' },
  { a: '/activos', n: 'activo', t: 'Activos', permiso: 'activos' },
  { a: '/proveedores', n: 'personas', t: 'Proveedores', permiso: (p) => p('verProveedores') || p('proveedores') },
  { a: '/repuestos', n: 'caja', t: 'Repuestos', permiso: (p) => p('verRepuestos') || p('repuestos') || p('movimientosRepuestos') },
  { a: '/herramientas', n: 'martillo', t: 'Herramientas', permiso: 'verHerramientas' },
  { a: '/formatos', n: 'documento', t: 'Formatos', permiso: 'plantillas' },
  { a: '/qr', n: 'qr', t: 'Códigos QR', permiso: 'qr' },
  { a: '/notificaciones', n: 'campana', t: 'Avisos' },
  { sep: true },
  // Configuración: la administración del sistema, o quien tenga algún catálogo delegado
  { a: '/configuracion', n: 'ajustes', t: 'Configuración', permiso: (p) => p('sistema') || p('ubicaciones') || p('editarChequeo') || p('clasesActivo') || p('tarifas') },
  { a: '/auditoria', n: 'escudo', t: 'Auditoría', permiso: 'auditoria' },
  { a: '/cuenta', n: 'persona', t: 'Mi cuenta' },
  { a: '/ayuda', n: 'ayuda', t: 'Ayuda' },
];
const permitido = (e, puede) => e.sep || !e.permiso || (typeof e.permiso === 'function' ? e.permiso(puede) : puede(e.permiso));

/** Logo nuevo (12.1). `v`: icono | horizontal | horizontal-oscuro | vertical. `alto` en px. Nunca se deforma ni se recolorea. */
const PROPORCION = { icono: 1, horizontal: 722 / 208, 'horizontal-oscuro': 722 / 208, vertical: 402 / 375 };
export function Logo({ v = 'icono', alto = 36, alt = '' }) {
  return <img className={`logo-${v}`} src={`/marca/${v === 'icono' ? 'icono' : `logo-${v}`}.svg`} height={alto} width={Math.round(alto * PROPORCION[v])} alt={alt} />;
}

function Menu({ alNavegar }) {
  const { usuario, nombreRol, puede, tema, setTema, setUsuario, noLeidas } = useApp();
  const nav = useNavigate();
  const avisar = useAvisos();
  const salir = async () => {
    await api.post('/api/auth/logout').catch(() => {});
    setUsuario(null); nav('/ingresar'); avisar('Sesión cerrada.');
  };
  return (
    <>
      <NavLink to="/" className="marca" onClick={alNavegar}>
        <Logo v="horizontal-oscuro" alto={44} alt="Logbook" />
      </NavLink>
      <nav className="nav" aria-label="Menú principal">
        {ENLACES.filter((e) => permitido(e, puede)).map((e, i) => (e.sep ? <div key={i} className="nav-sep" /> : (
          <NavLink key={e.a} to={e.a} end={e.fin} onClick={alNavegar} className={({ isActive }) => (isActive ? 'activo' : '')}>
            <Icon n={e.n} />{e.t}
            {e.a === '/notificaciones' && noLeidas > 0 && <span className="cuenta">{noLeidas}</span>}
          </NavLink>
        )))}
      </nav>
      <div className="barra-pie">
        <div className="quien">{usuario.nombre}</div>
        {usuario.compartido && (
          <div className="persona-actual"><Icon n="persona" t={14} /><span>Usando: <strong>{usuario.persona || 'sin indicar'}</strong></span>
            <button onClick={() => { alNavegar?.(); window.dispatchEvent(new CustomEvent('logbook:elegir-persona')); }}>Cambiar</button></div>
        )}
        <div className="rol">{nombreRol}{usuario.unidadesDetalle?.length && !usuario.todas ? ` · ${usuario.unidadesDetalle.map((u) => u.sigla).join(', ')}` : ''}</div>
        <div className="fila" style={{ marginTop: '.75rem' }}>
          <button className="btn btn-chico" onClick={() => setTema(tema === 'oscuro' ? 'claro' : 'oscuro')} aria-label={tema === 'oscuro' ? 'Usar tema claro' : 'Usar tema oscuro'}>
            <Icon n={tema === 'oscuro' ? 'sol' : 'luna'} t={15} />{tema === 'oscuro' ? 'Claro' : 'Oscuro'}
          </button>
          <button className="btn btn-chico" onClick={salir}><Icon n="salir" t={15} />Salir</button>
        </div>
      </div>
    </>
  );
}

export default function Marco() {
  const { puede, noLeidas, enLinea } = useApp();
  const [cajon, setCajon] = useState(false);
  const loc = useLocation();
  useEffect(() => { setCajon(false); window.scrollTo?.(0, 0); }, [loc.pathname]);
  const segundo = puede('misTareas') ? { a: '/mis-tareas', n: 'tareas', t: 'Mis tareas' } : puede('tablero') ? { a: '/fuera-de-servicio', n: 'bloqueo', t: 'F. de servicio' } : { a: '/ayuda', n: 'ayuda', t: 'Ayuda' };

  return (
    <div className="marco">
      <aside className="barra"><Menu /></aside>
      <main className="principal">
        {!enLinea && <div className="sin-senal" role="status"><Icon n="sinsenal" t={16} />Sin señal: lo que reporte se guarda en el celular</div>}
        <AvisoActualizarApp />
        <ColaSinSenal />
        <Outlet context={{ abrirMenu: () => setCajon(true) }} />
      </main>
      <nav className="abajo" aria-label="Navegación">
        {puede('tablero') ? <NavLink to="/" end className={({ isActive }) => (isActive ? 'activo' : '')}><Icon n="tablero" t={22} />Tablero</NavLink>
          : <NavLink to="/ayuda" className={({ isActive }) => (isActive ? 'activo' : '')}><Icon n="ayuda" t={22} />Ayuda</NavLink>}
        <NavLink to={segundo.a} className={({ isActive }) => (isActive ? 'activo' : '')}><Icon n={segundo.n} t={22} />{segundo.t}</NavLink>
        {puede('reportar') ? <NavLink to="/reportar" className="reportar" aria-label="Reportar daño"><span className="circulo"><Icon n="camara" t={28} /></span><span className="texto">Reportar daño</span></NavLink>
          : <NavLink to="/cuenta" className={({ isActive }) => (isActive ? 'activo' : '')}><Icon n="persona" t={22} />Mi cuenta</NavLink>}
        <NavLink to="/notificaciones" className={({ isActive }) => (isActive ? 'activo' : '')}>
          <Icon n="campana" t={22} />Avisos{noLeidas > 0 && <span className="burbuja">{noLeidas > 99 ? '99+' : noLeidas}</span>}
        </NavLink>
        <button onClick={() => setCajon(true)} aria-label="Más opciones"><Icon n="menu" t={22} />Más</button>
      </nav>
      <ElegirPersona />
      {cajon && (
        <div className="cajon" onClick={(e) => { if (e.target === e.currentTarget) setCajon(false); }}>
          <div className="cajon-panel" role="dialog" aria-label="Menú"><Menu alNavegar={() => setCajon(false)} /></div>
        </div>
      )}
    </div>
  );
}

/**
 * Cuenta compartida (p. ej. recepcion.aladdin): al entrar se pregunta quién la está usando. Ese nombre queda en
 * la sesión de este dispositivo y en el historial de todo lo que haga («Laura (Recepción Aladdin)»).
 */
function ElegirPersona() {
  const { usuario, cambiarPersona } = useApp();
  const avisar = useAvisos();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState('');
  const [enviando, setEnviando] = useState(false);
  const falta = !!usuario?.compartido && !usuario.persona && !usuario.sinConexion && !usuario.debeCambiar;
  useEffect(() => {
    const abrir = () => { setNombre(''); setAbierto(true); };
    window.addEventListener('logbook:elegir-persona', abrir);
    return () => window.removeEventListener('logbook:elegir-persona', abrir);
  }, []);
  if (!usuario?.compartido || (!falta && !abierto)) return null;
  const locales = cuentasDelDispositivo().find((c) => c.usuario === usuario.usuario)?.nombres || [];
  const frecuentes = [...new Set([...locales, ...(usuario.nombresFrecuentes || [])])].slice(0, 12);
  const guardar = async (n) => {
    const v = (n ?? nombre).trim();
    if (v.length < 2) return;
    setEnviando(true);
    try { await cambiarPersona(v); setAbierto(false); avisar(`Listo: ${v} está usando la cuenta.`); } catch (e) { avisar(e.message, 'error'); } finally { setEnviando(false); }
  };
  return (
    <Modal titulo="¿Quién está usando la cuenta?" descripcion={`${usuario.nombre} es una cuenta compartida. Su nombre queda en lo que reporte y verifique.`}
      sinCerrar={falta} onCerrar={() => setAbierto(false)}
      pie={<button className="btn btn-primario" disabled={enviando || nombre.trim().length < 2} onClick={() => guardar()}>Continuar</button>}>
      {frecuentes.length > 0 && (
        <div className="pila-chica">
          <span className="negrita peq">Elegir rápido</span>
          <div className="nombres-rapidos">
            {frecuentes.map((n) => <button key={n} className="chip" disabled={enviando} onClick={() => guardar(n)}><Icon n="persona" t={14} />{n}</button>)}
          </div>
        </div>
      )}
      <label className="campo"><span>{frecuentes.length ? 'U otro nombre' : 'Su nombre'}</span>
        <input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} autoComplete="off" placeholder="Nombre y apellido"
          onKeyDown={(e) => { if (e.key === 'Enter') guardar(); }} />
      </label>
    </Modal>
  );
}

/** Encabezado de cada pantalla: título, selector de unidad, acciones y campanita (computador). */
export function Cabecera({ titulo, sub, children, volver }) {
  const nav = useNavigate();
  const { noLeidas } = useApp();
  return (
    <header className="cabecera">
      {volver && <button className="btn btn-fantasma btn-icono" onClick={() => (window.history.length > 1 ? nav(-1) : nav(volver))} aria-label="Volver"><Icon n="izq" /></button>}
      <div className="crece">
        <h1>{titulo}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="acciones">
        {children}
        <NavLink to="/notificaciones" className="btn btn-icono btn-fantasma campanita solo-escritorio" aria-label={`Avisos${noLeidas ? `: ${noLeidas} sin leer` : ''}`}>
          <Icon n="campana" />{noLeidas > 0 && <span className="punto-rojo">{noLeidas > 99 ? '99+' : noLeidas}</span>}
        </NavLink>
      </div>
    </header>
  );
}

/** Selector de unidad (motel): una o todas. */
export function SelectorUnidad({ valor, onCambio, todas = true, compacto = false }) {
  const { unidadesActivas } = useApp();
  if (unidadesActivas.length <= 1) return null;
  return (
    <label className="fila">
      <span className="oculto-visual">Unidad</span>
      <select className="entrada" style={{ width: 'auto', fontWeight: 700, minHeight: compacto ? 38 : 44, maxWidth: '46vw' }} value={valor ?? ''} onChange={(e) => onCambio(e.target.value ? Number(e.target.value) : null)}>
        {todas && <option value="">{compacto ? 'Todas' : 'Todas las unidades'}</option>}
        {unidadesActivas.map((u) => <option key={u.id} value={u.id}>{compacto ? u.sigla : u.nombre}</option>)}
      </select>
    </label>
  );
}

/** Reportes guardados sin señal: se envían solos; aquí se ven y se pueden enviar o descartar. */
function ColaSinSenal() {
  const { enLinea, usuario } = useApp();
  const avisar = useAvisos();
  const [cola, setCola] = useState([]);
  const [ver, setVer] = useState(false);
  useEffect(() => {
    const leer = () => listarCola().then(setCola);
    const enviado = (e) => { avisar(e.detail.cronograma ? `Se envió lo guardado sin señal: ${e.detail.codigo}.` : `Se envió el reporte guardado sin señal: ${e.detail.codigo}.`); leer(); };
    leer();
    window.addEventListener('logbook:cola', leer);
    window.addEventListener('logbook:cola-enviado', enviado);
    const detener = usuario?.sinConexion ? () => {} : iniciarEnvioAutomatico();
    return () => { window.removeEventListener('logbook:cola', leer); window.removeEventListener('logbook:cola-enviado', enviado); detener(); };
  }, [avisar, usuario?.sinConexion]);
  if (!cola.length) return null;
  const conError = cola.filter((x) => x.error);
  return (
    <div className="banda alerta" style={{ borderRadius: 0, flexWrap: 'wrap' }} role="status">
      <Icon n="nube" />
      <span className="crece">{cola.length} {cola.length > 1 ? 'registros guardados' : 'registro guardado'} en el celular{conError.length ? `, ${conError.length} con problema` : cola.length > 1 ? ': se enviarán solos al volver la señal' : ': se enviará solo al volver la señal'}.</span>
      {enLinea && <button className="btn btn-chico" onClick={() => enviarCola().then(() => listarCola().then(setCola))}>Enviar ahora</button>}
      <button className="btn btn-chico btn-fantasma" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Ver'}</button>
      {ver && (
        <ul className="lista-simple" style={{ width: '100%', fontWeight: 400 }}>
          {cola.map((x) => (
            <li key={x.id}>
              <span className="crece">{x.etiqueta}<span className="mini tenue" style={{ display: 'block' }}>{new Date(x.creado).toLocaleString('es-CO', { timeZone: 'America/Bogota' })}{x.error ? ` · ${x.error}` : ''}</span></span>
              {x.error && <button className="btn btn-chico btn-peligro" onClick={() => quitarDeCola(x.id)}>Descartar</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

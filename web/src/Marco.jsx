import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useApp, cuentasDelDispositivo } from './estado.jsx';
import { api } from './api.js';
import Icon from './ui/Icon.jsx';
import { Modal, useAvisos } from './ui/componentes.jsx';
import { AvisoActualizarApp } from './ui/apk.jsx';
import { recordarAltura, volverA } from './ui/historia.js';
import { useVentana } from './ui/ventana.jsx';
import { enviarCola, iniciarEnvioAutomatico, listarCola, quitarDeCola } from './ui/cola.js';

// Menú según los permisos del usuario (@logica/permisos.js). Solo se ve lo que cada quien puede hacer (9.4.7).
const ENLACES = [
  { a: '/', n: 'tablero', t: 'Tablero', fin: true, permiso: 'tablero', g: 'Operación' },
  { a: '/mis-tareas', n: 'tareas', t: 'Mis tareas', permiso: 'misTareas', g: 'Operación' },
  { a: '/reportar', n: 'camara', t: 'Reportar daño', permiso: 'reportar', g: 'Operación' },
  { a: '/fuera-de-servicio', n: 'bloqueo', t: 'Fuera de servicio', permiso: 'tablero', g: 'Operación' },
  { a: '/informes', n: 'informes', t: 'Informes', permiso: 'informes', g: 'Informes' },
  { a: '/chequeo', n: 'lista', t: 'Lista de chequeo', permiso: (p) => p('chequeo') || p('resultadosChequeo'), g: 'Operación' },
  { a: '/cronograma', n: 'gantt', t: 'Cronograma', permiso: 'cronograma', g: 'Operación' },
  { a: '/activos', n: 'activo', t: 'Activos', permiso: 'activos', g: 'Operación' },
  { a: '/proveedores', n: 'personas', t: 'Proveedores', permiso: (p) => p('verProveedores') || p('proveedores'), g: 'Inventarios' },
  { a: '/repuestos', n: 'caja', t: 'Repuestos', permiso: (p) => p('verRepuestos') || p('repuestos') || p('movimientosRepuestos'), g: 'Inventarios' },
  { a: '/herramientas', n: 'martillo', t: 'Herramientas', permiso: 'verHerramientas', g: 'Inventarios' },
  { a: '/formatos', n: 'documento', t: 'Formatos', permiso: 'plantillas', g: 'Informes' },
  { a: '/qr', n: 'qr', t: 'Códigos QR', permiso: 'qr', g: 'Informes' },
  { a: '/notificaciones', n: 'campana', t: 'Avisos', g: 'Operación' },
  { sep: true },
  // Configuración: la administración del sistema, o quien tenga algún catálogo delegado
  { a: '/configuracion', n: 'ajustes', t: 'Configuración', permiso: (p) => p('sistema') || p('ubicaciones') || p('editarChequeo') || p('clasesActivo') || p('tarifas'), g: 'Configuración y cuenta' },
  { a: '/auditoria', n: 'escudo', t: 'Auditoría', permiso: 'auditoria', g: 'Informes' },
  { a: '/cuenta', n: 'persona', t: 'Mi cuenta', g: 'Configuración y cuenta' },
  { a: '/ayuda', n: 'ayuda', t: 'Ayuda', g: 'Configuración y cuenta' },
];
const permitido = (e, puede) => e.sep || !e.permiso || (typeof e.permiso === 'function' ? e.permiso(puede) : puede(e.permiso));

/** Logo nuevo (12.1). `v`: icono | horizontal | horizontal-oscuro | vertical. `alto` en px. Nunca se deforma ni se recolorea. */
const PROPORCION = { icono: 1, horizontal: 722 / 208, 'horizontal-oscuro': 722 / 208, vertical: 402 / 375, 'vertical-oscuro': 402 / 375 };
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
        <div className="rol">{nombreRol}{usuario.unidadesDetalle?.length && !usuario.todas && !usuario.todasUnidades ? ` · ${usuario.unidadesDetalle.map((u) => u.sigla).join(', ')}` : ''}</div>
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

// 13.3 Barra inferior del celular según el rol. El centro es «Reportar» (si no tiene ese permiso, queda vacío y las otras
// cuatro se reparten el ancho). Una opción que el usuario no puede usar se cambia por la siguiente que sí.
function opcionesBarra(rol, puede, usuario) {
  const O = {
    inicio: { a: '/', n: 'tablero', t: 'Inicio', ok: puede('tablero'), activa: (l) => l.pathname === '/' && !/vista=verificar|reportadoPor=/.test(l.search) },
    bloqueadas: { a: '/fuera-de-servicio', n: 'bloqueo', t: 'Bloqueadas', ok: puede('tablero') },
    tareas: { a: '/mis-tareas', n: 'tareas', t: 'Mis tareas', ok: puede('misTareas') },
    cronograma: { a: '/cronograma', n: 'gantt', t: 'Cronograma', ok: puede('cronograma') },
    misReportes: { a: `/?reportadoPor=${usuario.id}`, n: 'lista', t: 'Mis reportes', ok: puede('tablero'), activa: (l) => l.pathname === '/' && l.search.includes(`reportadoPor=${usuario.id}`) },
    verificar: { a: '/?vista=verificar', n: 'doblecheck', t: 'Por verificar', ok: puede('tablero') && puede('verificar'), activa: (l) => l.pathname === '/' && l.search.includes('vista=verificar') },
    cuenta: { a: '/cuenta', n: 'persona', t: 'Mi cuenta', ok: true },
    ayuda: { a: '/ayuda', n: 'ayuda', t: 'Ayuda', ok: true },
  };
  const pref = ['operador', 'jefe', 'contratista'].includes(rol) ? ['tareas', 'cronograma'] : rol === 'recepcion' ? ['misReportes', 'verificar'] : ['inicio', 'bloqueadas'];
  const elegidas = [...pref, 'inicio', 'tareas', 'bloqueadas', 'cronograma', 'cuenta', 'ayuda'].filter((k, i, arr) => arr.indexOf(k) === i && O[k].ok).slice(0, 2);
  return elegidas.map((k) => O[k]);
}

function ItemBarra({ o, loc }) {
  const activa = o.activa ? o.activa(loc) : loc.pathname === o.a || loc.pathname.startsWith(`${o.a}/`);
  return (
    <NavLink to={o.a} className={activa ? 'activo' : ''} aria-current={activa ? 'page' : undefined}>
      <span className="icono-abajo"><Icon n={o.n} t={24} /></span><span className="etiqueta">{o.t}</span>
    </NavLink>
  );
}

export default function Marco() {
  const { puede, noLeidas, enLinea, rol, usuario } = useApp();
  const [mas, setMas] = useState(false);
  const loc = useLocation();
  // §16.4 Al volver con «Atrás», la lista queda a la misma altura; al abrir otra pantalla, arriba
  const tipo = useNavigationType();
  const antes = useRef({});
  useEffect(() => {
    if (antes.current.clave === loc.key) return;
    const cambioPagina = antes.current.ruta !== loc.pathname;
    antes.current = { clave: loc.key, ruta: loc.pathname };
    setMas(false);
    if (tipo === 'POP') volverA(recordarAltura(loc.key));
    else if (tipo === 'PUSH' || cambioPagina) window.scrollTo?.(0, 0);
  }, [loc.key, loc.pathname, tipo]);
  const [o1, o2] = opcionesBarra(rol, puede, usuario);
  const avisosActiva = loc.pathname.startsWith('/notificaciones');

  return (
    <div className="marco">
      <aside className="barra"><Menu /></aside>
      <main className="principal">
        {!enLinea && <div className="sin-senal" role="status"><Icon n="sinsenal" t={16} />Sin señal: lo que reporte se guarda en el celular</div>}
        {usuario.demo && <div className="banda-presentacion" role="note"><Icon n="info" t={16} />Modo presentación: datos de prueba. Nada de lo que haga aquí se ve en la operación real.</div>}
        <AvisoActualizarApp />
        <ColaSinSenal />
        <Outlet context={{ abrirMenu: () => setMas(true) }} />
      </main>
      <nav className="abajo" aria-label="Navegación">
        {o1 && <ItemBarra o={o1} loc={loc} />}
        {o2 && <ItemBarra o={o2} loc={loc} />}
        {puede('reportar') && (
          <NavLink to="/reportar" className={({ isActive }) => `reportar ${isActive ? 'activo' : ''}`} aria-label="Reportar daño">
            <span className="circulo"><Icon n="camara" t={26} /></span><span className="icono-abajo" /><span className="etiqueta">Reportar</span>
          </NavLink>
        )}
        <NavLink to="/notificaciones" className={avisosActiva ? 'activo' : ''}>
          <span className="icono-abajo"><Icon n="campana" t={24} /></span><span className="etiqueta">Avisos</span>
          {noLeidas > 0 && <span className="burbuja" aria-label={`${noLeidas} sin leer`}>{noLeidas > 99 ? '99+' : noLeidas}</span>}
        </NavLink>
        <button onClick={() => setMas(true)} className={mas ? 'activo' : ''} aria-label="Más opciones" aria-expanded={mas}>
          <span className="icono-abajo"><Icon n="menu" t={24} /></span><span className="etiqueta">Más</span>
        </button>
      </nav>
      <ElegirPersona />
      {mas && <MenuMas onCerrar={() => setMas(false)} />}
    </div>
  );
}

/** 13.3 Menú «Más» del celular, por secciones, con la unidad activa y el usuario arriba. */
function MenuMas({ onCerrar }) {
  const { usuario, nombreRol, puede, tema, setTema, setUsuario, noLeidas } = useApp();
  const nav = useNavigate();
  const avisar = useAvisos();
  const loc = useLocation();
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onCerrar]);
  const salir = async () => {
    await api.post('/api/auth/logout').catch(() => {});
    setUsuario(null); nav('/ingresar'); avisar('Sesión cerrada.');
  };
  const visibles = ENLACES.filter((e) => !e.sep && permitido(e, puede));
  const grupos = ['Operación', 'Inventarios', 'Informes', 'Configuración y cuenta'];
  const iniciales = usuario.nombre.split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  return (
    <div className="hoja-mas" onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="hoja-mas-panel" role="dialog" aria-modal="true" aria-label="Más opciones">
        <div className="agarre" />
        <div className="hoja-mas-quien">
          <span className="avatar" aria-hidden="true">{iniciales}</span>
          <span className="crece"><strong>{usuario.compartido && usuario.persona ? `${usuario.persona} (${usuario.nombre})` : usuario.nombre}</strong><small className="tenue">{nombreRol}</small></span>
          <button className="btn btn-icono btn-fantasma" onClick={onCerrar} aria-label="Cerrar"><Icon n="cerrar" /></button>
        </div>
        {grupos.map((g) => {
          const items = visibles.filter((e) => e.g === g);
          if (!items.length && g !== 'Configuración y cuenta') return null;
          return (
            <section key={g}>
              <h3>{g}</h3>
              <div className="hoja-mas-rejilla">
                {items.map((e) => {
                  const activa = e.fin ? loc.pathname === '/' : loc.pathname.startsWith(e.a);
                  return (
                    <NavLink key={e.a} to={e.a} end={e.fin} onClick={onCerrar} className={activa ? 'activo' : ''}>
                      <Icon n={e.n} t={22} />{e.t}{e.a === '/notificaciones' && noLeidas > 0 && <span className="cuenta">{noLeidas}</span>}
                    </NavLink>
                  );
                })}
                {g === 'Configuración y cuenta' && <>
                  {usuario.compartido && <button onClick={() => { onCerrar(); window.dispatchEvent(new CustomEvent('logbook:elegir-persona')); }}><Icon n="persona" t={22} />Cambiar persona</button>}
                  <button onClick={() => setTema(tema === 'oscuro' ? 'claro' : 'oscuro')}><Icon n={tema === 'oscuro' ? 'sol' : 'luna'} t={22} />{tema === 'oscuro' ? 'Tema claro' : 'Tema oscuro'}</button>
                  <button onClick={salir}><Icon n="salir" t={22} />Salir</button>
                </>}
              </div>
            </section>
          );
        })}
      </div>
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
export function Cabecera({ titulo, sub, children, volver, marca = null }) {
  const nav = useNavigate();
  const { noLeidas } = useApp();
  const ventana = useVentana();
  // 13.5 La altura de la cabecera queda en --alto-cab para que los filtros principales se peguen justo debajo al bajar
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const donde = el.closest('.ventana') || document.documentElement;
    const ro = new ResizeObserver(() => donde.style.setProperty('--alto-cab', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <header className="cabecera" ref={ref}>
      {ventana ? ventana.volver && <button className="btn btn-fantasma btn-icono" onClick={ventana.volver} aria-label="Volver"><Icon n="izq" /></button>
        : volver && <button className="btn btn-fantasma btn-icono" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav(volver))} aria-label="Volver"><Icon n="izq" /></button>}
      <div className="crece">
        <h1>{titulo}{marca}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="acciones">
        {children}
        {ventana ? (
          <span className="ventana-nav">
            {ventana.i >= 0 && <span className="tenue peq num ventana-cuenta">{ventana.i + 1} de {ventana.total}</span>}
            {ventana.i >= 0 && <button className="btn" disabled={!ventana.anterior} onClick={ventana.anterior} aria-label="Anterior"><Icon n="izq" t={17} /><span className="solo-escritorio">Anterior</span></button>}
            {ventana.i >= 0 && <button className="btn" disabled={!ventana.siguiente} onClick={ventana.siguiente} aria-label="Siguiente"><span className="solo-escritorio">Siguiente</span><Icon n="der" t={17} /></button>}
            <button className="btn btn-icono btn-fantasma" onClick={ventana.cerrar} aria-label="Cerrar"><Icon n="cerrar" /></button>
          </span>
        ) : <NavLink to="/notificaciones" className="btn btn-icono btn-fantasma campanita solo-escritorio" aria-label={`Avisos${noLeidas ? `: ${noLeidas} sin leer` : ''}`}>
          <Icon n="campana" />{noLeidas > 0 && <span className="punto-rojo">{noLeidas > 99 ? '99+' : noLeidas}</span>}
        </NavLink>}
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
        {todas && <option value="">Todos los moteles</option>}
        {unidadesActivas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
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

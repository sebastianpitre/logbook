import { Fragment, startTransition, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useApp, cuentasDelDispositivo } from './estado.jsx';
import { api } from './api.js';
import Icon from './ui/Icon.jsx';
import { Modal, fechaHora, useAvisos } from './ui/componentes.jsx';
import { MenuPuntos, useCapa } from './ui/piezas.jsx';
import { BuscadorGeneral, abrirBuscador } from './ui/buscador.jsx';
import { AvisoActualizarApp } from './ui/apk.jsx';
import { alLiberar, recordarAltura, volverA } from './ui/historia.js';
import { useVentana } from './ui/ventana.jsx';
import { enviarCola, iniciarEnvioAutomatico, listarCola, quitarDeCola, reintentarDeCola } from './ui/cola.js';
import { plural } from '@logica/texto.js';

// Menú según los permisos del usuario (@logica/permisos.js). Solo se ve lo que cada quien puede hacer (9.4.7).
// §17.4.1 Tres grupos, los mismos en el computador y en «Más» del celular; lo de la persona va bajo su nombre.
const GRUPOS_MENU = ['Trabajo', 'Inventario', 'Control'];
const ENLACES = [
  { a: '/', n: 'tablero', t: 'Tablero', fin: true, permiso: 'tablero', g: 'Trabajo' },
  { a: '/mis-tareas', n: 'tareas', t: 'Mis tareas', permiso: (p) => p('misTareas') && !p('tablero'), g: 'Trabajo' }, // solo quien no ve el Tablero (contratista)
  { a: '/reportar', n: 'camara', t: 'Reportar daño', permiso: 'reportar', g: 'Trabajo' },
  { a: '/cronograma', n: 'gantt', t: 'Cronograma', permiso: 'cronograma', g: 'Trabajo' },
  { a: '/chequeo', n: 'lista', t: 'Lista de chequeo', permiso: (p) => p('chequeo') || p('resultadosChequeo'), g: 'Trabajo' },
  { a: '/fuera-de-servicio', n: 'bloqueo', t: 'Fuera de servicio', permiso: 'tablero', g: 'Trabajo' },
  { a: '/notificaciones', n: 'campana', t: 'Avisos', g: 'Trabajo' },
  { a: '/activos', n: 'activo', t: 'Activos', permiso: 'activos', g: 'Inventario' },
  { a: '/repuestos', n: 'caja', t: 'Repuestos', permiso: (p) => p('verRepuestos') || p('repuestos') || p('movimientosRepuestos'), g: 'Inventario' },
  { a: '/herramientas', n: 'martillo', t: 'Herramientas', permiso: 'verHerramientas', g: 'Inventario' },
  { a: '/proveedores', n: 'personas', t: 'Proveedores', permiso: (p) => p('verProveedores') || p('proveedores'), g: 'Inventario' },
  { a: '/qr', n: 'qr', t: 'Códigos QR', permiso: 'qr', g: 'Inventario' },
  { a: '/informes', n: 'informes', t: 'Informes', permiso: 'informes', g: 'Control' },
  { a: '/formatos', n: 'documento', t: 'Formatos', permiso: 'plantillas', g: 'Control' },
  { a: '/auditoria', n: 'escudo', t: 'Auditoría', permiso: 'auditoria', g: 'Control' },
  // Configuración: la administración del sistema, o quien tenga algún catálogo delegado
  { a: '/configuracion', n: 'ajustes', t: 'Configuración', permiso: (p) => p('sistema') || p('ubicaciones') || p('editarChequeo') || p('clasesActivo') || p('tarifas'), g: 'Control' },
];
const permitido = (e, puede) => !e.permiso || (typeof e.permiso === 'function' ? e.permiso(puede) : puede(e.permiso));

/** Logo nuevo (12.1). `v`: icono | horizontal | horizontal-oscuro | vertical. `alto` en px. Nunca se deforma ni se recolorea. */
const PROPORCION = { icono: 1, horizontal: 722 / 208, 'horizontal-oscuro': 722 / 208, vertical: 402 / 375, 'vertical-oscuro': 402 / 375 };
export function Logo({ v = 'icono', alto = 36, alt = '' }) {
  return <img className={`logo-${v}`} src={`/marca/${v === 'icono' ? 'icono' : `logo-${v}`}.svg`} height={alto} width={Math.round(alto * PROPORCION[v])} alt={alt} />;
}

const iniciales = (n) => n.split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
function useSalir() {
  const { setUsuario } = useApp();
  const nav = useNavigate();
  const avisar = useAvisos();
  // Primero al inicio: así el próximo ingreso abre ahí y no en la última página que vio quien salió. Las dos cosas van juntas
  // (el enrutador cambia de página en una transición; si no, la sesión se iría antes que la página)
  return async () => { await api.post('/api/auth/logout').catch(() => {}); nav('/', { replace: true }); startTransition(() => setUsuario(null)); avisar('Sesión cerrada.'); };
}
const otraPersona = () => window.dispatchEvent(new CustomEvent('logbook:elegir-persona'));

function Menu() {
  const { usuario, nombreRol, puede, noLeidas } = useApp();
  const salir = useSalir();
  return (
    <>
      <NavLink to="/" className="marca"><Logo v="horizontal-oscuro" alto={44} alt="Logbook" /></NavLink>
      <nav className="nav" aria-label="Menú principal">
        {GRUPOS_MENU.map((g) => {
          const l = ENLACES.filter((e) => e.g === g && permitido(e, puede));
          return l.length > 0 && <Fragment key={g}><h3>{g}</h3>
            {l.map((e) => (
              <NavLink key={e.a} to={e.a} end={e.fin} className={({ isActive }) => (isActive ? 'activo' : '')}>
                <Icon n={e.n} />{e.t}{e.a === '/notificaciones' && noLeidas > 0 && <span className="cuenta">{noLeidas}</span>}
              </NavLink>
            ))}</Fragment>;
        })}
      </nav>
      <div className="barra-pie">
        <MenuPuntos titulo="Mi cuenta, ayuda, tema y salir" className="boton-usuario" extra={<ElegirTema />}
          boton={<><span className="avatar" aria-hidden="true">{iniciales(usuario.nombre)}</span><span className="crece"><span className="cortar" style={{ display: 'block' }}>{usuario.compartido && usuario.persona ? usuario.persona : usuario.nombre}</span>
            <small>{nombreRol}{usuario.unidadesDetalle?.length && !usuario.todas && !usuario.todasUnidades ? ` · ${usuario.unidadesDetalle.map((u) => u.sigla).join(', ')}` : ''}</small></span><Icon n="arriba" t={16} /></>}
          opciones={[{ i: 'persona', t: 'Mi cuenta', a: '/cuenta' }, usuario.compartido && { i: 'personas', t: 'Cambiar persona', onClick: otraPersona }, { i: 'ayuda', t: 'Ayuda', a: '/ayuda' }, { i: 'salir', t: 'Salir', onClick: salir }]} />
      </div>
    </>
  );
}

/** §17.4.10 El tema sigue al del teléfono, y cada quien lo puede fijar. */
export function ElegirTema() {
  const { temaElegido, setTema } = useApp();
  return (
    <div className="elegir-tema"><span className="tenue peq">Tema</span>
      <div className="segmentado" role="radiogroup" aria-label="Tema">
        {[['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']].map(([k, t]) => <button key={k} role="radio" aria-checked={temaElegido === k} onClick={() => setTema(k)}>{t}</button>)}
      </div></div>
  );
}

// 13.3 Barra inferior del celular según el rol. El centro es «Reportar» (si no tiene ese permiso, queda vacío y las otras
// cuatro se reparten el ancho). Una opción que el usuario no puede usar se cambia por la siguiente que sí.
function opcionesBarra(rol, puede, usuario) {
  const taller = ['operador', 'jefe'].includes(rol); // mantenimiento: el Tablero es su inicio y ahí mismo están «Míos» y lo que falta revisar
  const O = {
    inicio: { a: '/', n: 'tablero', t: taller ? 'Tablero' : 'Inicio', ok: puede('tablero'), activa: (l) => l.pathname === '/' && (taller || !/vista=verificar|reportadoPor=/.test(l.search)) },
    bloqueadas: { a: '/fuera-de-servicio', n: 'bloqueo', t: 'Bloqueadas', ok: puede('tablero') },
    tareas: { a: '/mis-tareas', n: 'tareas', t: 'Mis tareas', ok: puede('misTareas') && !puede('tablero') },
    cronograma: { a: '/cronograma', n: 'gantt', t: 'Cronograma', ok: puede('cronograma') },
    misReportes: { a: `/?reportadoPor=${usuario.id}`, n: 'lista', t: 'Mis reportes', ok: puede('tablero'), activa: (l) => l.pathname === '/' && l.search.includes(`reportadoPor=${usuario.id}`) },
    verificar: { a: '/?vista=verificar', n: 'doblecheck', t: 'Por revisar', ok: puede('tablero') && puede('verificar'), activa: (l) => l.pathname === '/' && l.search.includes('vista=verificar') },
    cuenta: { a: '/cuenta', n: 'persona', t: 'Mi cuenta', ok: true },
    ayuda: { a: '/ayuda', n: 'ayuda', t: 'Ayuda', ok: true },
  };
  const pref = taller ? ['inicio', 'cronograma'] : rol === 'contratista' ? ['tareas', 'cronograma'] : rol === 'recepcion' ? ['misReportes', 'verificar'] : ['inicio', 'bloqueadas'];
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
  const { puede, noLeidas, rol, usuario } = useApp();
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
  const avisar = useAvisos();
  useEffect(() => { const f = () => avisar('Toque «Atrás» otra vez para salir.'); window.addEventListener('logbook:salir', f); return () => window.removeEventListener('logbook:salir', f); }, [avisar]);
  const [o1, o2] = opcionesBarra(rol, puede, usuario);
  const avisosActiva = loc.pathname.startsWith('/notificaciones');

  return (
    <div className="marco">
      <aside className="barra"><Menu /></aside>
      <main className="principal">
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
      <BuscadorGeneral />
      {mas && <MenuMas onCerrar={() => setMas(false)} />}
    </div>
  );
}

/** 13.3 Menú «Más» del celular, con los mismos grupos del computador y el usuario arriba. */
function MenuMas({ onCerrar }) {
  const { usuario, nombreRol, puede, noLeidas } = useApp();
  const loc = useLocation();
  const nav = useNavigate();
  const salir = useSalir();
  useCapa(onCerrar);
  // Al ir a otra pantalla primero se cierra la hoja: así «Atrás» vuelve a la pantalla de antes, no a la hoja
  const ir = (e, a) => { e.preventDefault(); onCerrar(); alLiberar(() => nav(a)); };
  const boton = (a, n, t, cuenta) => {
    const activa = a === '/' ? loc.pathname === '/' : loc.pathname.startsWith(a);
    return <a key={a} href={a} onClick={(e) => ir(e, a)} className={activa ? 'activo' : ''}><Icon n={n} t={22} />{t}{cuenta > 0 && <span className="cuenta">{cuenta}</span>}</a>;
  };
  return (
    <div className="hoja-mas" onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="hoja-mas-panel" role="dialog" aria-modal="true" aria-label="Más opciones">
        <div className="agarre" />
        <div className="hoja-mas-quien">
          <span className="avatar" aria-hidden="true">{iniciales(usuario.nombre)}</span>
          <span className="crece"><strong>{usuario.compartido && usuario.persona ? `${usuario.persona} (${usuario.nombre})` : usuario.nombre}</strong><small className="tenue">{nombreRol}</small></span>
          <button className="btn btn-icono btn-fantasma" onClick={onCerrar} aria-label="Cerrar"><Icon n="cerrar" /></button>
        </div>
        {GRUPOS_MENU.map((g) => {
          const l = ENLACES.filter((e) => e.g === g && permitido(e, puede));
          return l.length > 0 && <section key={g}><h3>{g}</h3><div className="hoja-mas-rejilla">{l.map((e) => boton(e.a, e.n, e.t, e.a === '/notificaciones' ? noLeidas : 0))}</div></section>;
        })}
        <section><h3>Usted</h3>
          <div className="hoja-mas-rejilla">
            {boton('/cuenta', 'persona', 'Mi cuenta')}{boton('/ayuda', 'ayuda', 'Ayuda')}
            {usuario.compartido && <button onClick={() => { onCerrar(); otraPersona(); }}><Icon n="personas" t={22} />Cambiar persona</button>}
            <button onClick={() => { onCerrar(); alLiberar(salir); }}><Icon n="salir" t={22} />Salir</button>
          </div>
          <ElegirTema />
        </section>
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

/**
 * Encabezado de cada pantalla: título en una línea y, en el celular, máximo dos íconos (buscar y ⋯).
 * `principal`: la acción de la pantalla { t, i, onClick | a, clase, off, enviando }: arriba en el computador y fija abajo en el
 * celular. `mas`: lo demás, con su nombre, en ⋯. `sinBarra`: la pantalla ya tiene su propia barra de acción.
 */
export function Cabecera({ titulo, sub, children, volver, marca = null, principal = null, mas = [], sinBarra = false, sinBuscar = false }) {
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
  const p = principal && (principal.a
    ? <Link to={principal.a} className={`btn ${principal.clase || 'btn-primario'}`}>{principal.i && <Icon n={principal.i} />}{principal.t}</Link>
    : <button className={`btn ${principal.clase || 'btn-primario'}`} onClick={principal.onClick} disabled={!!principal.off}>{principal.i && <Icon n={principal.i} />}{principal.t}</button>);
  return (<>
    <header className="cabecera" ref={ref}>
      {ventana ? ventana.volver && <button className="btn btn-fantasma btn-icono" onClick={ventana.volver} aria-label="Volver"><Icon n="izq" /></button>
        : volver && <button className="btn btn-fantasma btn-icono" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav(volver))} aria-label="Volver"><Icon n="izq" /></button>}
      <div className="crece">
        <h1>{titulo}{marca}</h1>
        {sub && <div className="sub cortar">{sub}</div>}
      </div>
      <div className="acciones">
        {children}
        {p && <span className="solo-escritorio">{p}</span>}
        {!ventana && !sinBuscar && <button className="btn btn-icono btn-fantasma" onClick={abrirBuscador} aria-label="Buscar en todo Logbook" title="Buscar en todo Logbook (Ctrl + K)"><Icon n="buscar" /></button>}
        <MenuPuntos opciones={mas} className="btn btn-icono btn-fantasma" />
        {ventana ? (
          <span className="ventana-nav">
            {ventana.i >= 0 && <span className="tenue peq num ventana-cuenta">{ventana.i + 1} de {ventana.total}</span>}
            {ventana.i >= 0 && <button className="btn btn-fantasma solo-escritorio" disabled={!ventana.anterior} onClick={ventana.anterior} aria-label="Anterior"><Icon n="izq" t={17} />Anterior</button>}
            {ventana.i >= 0 && <button className="btn btn-fantasma solo-escritorio" disabled={!ventana.siguiente} onClick={ventana.siguiente} aria-label="Siguiente">Siguiente<Icon n="der" t={17} /></button>}
            <button className="btn btn-icono btn-fantasma" onClick={ventana.cerrar} aria-label="Cerrar"><Icon n="cerrar" /></button>
          </span>
        ) : <NavLink to="/notificaciones" className="btn btn-icono btn-fantasma campanita solo-escritorio" aria-label={`Avisos${noLeidas ? `: ${noLeidas} sin leer` : ''}`}>
          <Icon n="campana" />{noLeidas > 0 && <span className="punto-rojo">{noLeidas > 99 ? '99+' : noLeidas}</span>}
        </NavLink>}
      </div>
    </header>
    {p && !sinBarra && <div className="solo-movil barra-accion con-nav"><div className="barra-accion-fila">{p}</div></div>}
  </>);
}

/** Selector de unidad (motel): una o todas. */
export function SelectorUnidad({ valor, onCambio, todas = true, compacto = false }) {
  const { unidadesActivas } = useApp();
  if (unidadesActivas.length <= 1) return null;
  return (
    <label className="fila">
      <span className="oculto-visual">Unidad</span>
      <select className="entrada" style={{ width: 'auto', minHeight: compacto ? 38 : 44, maxWidth: '46vw' }} value={valor ?? ''} onChange={(e) => onCambio(e.target.value ? Number(e.target.value) : null)}>
        {todas && <option value="">Todos los moteles</option>}
        {unidadesActivas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
      </select>
    </label>
  );
}

/** §3.8 Conexión siempre a la vista: «Sin señal · 2 reportes por enviar», con la lista y el botón Reintentar. */
function ColaSinSenal() {
  const { enLinea, usuario } = useApp();
  const avisar = useAvisos();
  const [cola, setCola] = useState([]);
  const [ver, setVer] = useState(false);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    const leer = () => listarCola().then(setCola);
    const enviado = (e) => { avisar(e.detail.cierre ? `Se envió el trabajo terminado sin señal: ${e.detail.codigo}.` : e.detail.cronograma || e.detail.chequeo ? `Se envió lo guardado sin señal: ${e.detail.codigo}.` : `Se envió el reporte guardado sin señal: ${e.detail.codigo}.`); leer(); };
    leer();
    window.addEventListener('logbook:cola', leer);
    window.addEventListener('logbook:cola-enviado', enviado);
    const detener = usuario?.sinConexion ? () => {} : iniciarEnvioAutomatico();
    return () => { window.removeEventListener('logbook:cola', leer); window.removeEventListener('logbook:cola-enviado', enviado); detener(); };
  }, [avisar, usuario?.sinConexion]);
  if (enLinea && !cola.length) return null;
  const reportes = cola.every((x) => !x.tipo || x.tipo === 'reporte');
  const porEnviar = cola.length ? `${plural(cola.length, reportes ? 'reporte' : 'registro', reportes ? 'reportes' : 'registros')} por enviar` : 'puede reportar: se envía al volver la conexión';
  const reintentar = async () => {
    setEnviando(true);
    try {
      for (const x of cola) if (x.error) await reintentarDeCola(x.id);
      const n = await enviarCola(true);
      const quedan = await listarCola();
      setCola(quedan);
      if (!n && quedan.length) avisar(quedan.some((x) => x.error) ? 'El servidor no aceptó uno de los registros: véalo en la lista.' : 'Todavía no hay conexión con el servidor.', 'error');
    } finally { setEnviando(false); }
  };
  return (<>
    <div className="sin-senal" role="status">
      <Icon n={enLinea ? 'nube' : 'sinsenal'} t={18} />
      <span className="crece">{enLinea ? porEnviar[0].toUpperCase() + porEnviar.slice(1) : `Sin señal · ${porEnviar}`}</span>
      {cola.length > 0 && <button className="btn btn-fantasma" onClick={() => setVer(!ver)} aria-expanded={ver}>{ver ? 'Ocultar' : 'Ver'}</button>}
      {cola.length > 0 && <button className="btn" onClick={reintentar} disabled={enviando} aria-busy={enviando}>{enviando ? 'Enviando…' : 'Reintentar'}</button>}
    </div>
    {ver && cola.length > 0 && (
      <ul className="lista-simple sin-senal-lista">
        {cola.map((x) => (
          <li key={x.id}>
            <span className="crece">{x.etiqueta}<span className="mini tenue" style={{ display: 'block' }}>{fechaHora(x.creado)}{x.error ? ` · ${x.error}` : ''}</span></span>
            {x.error && <button className="btn btn-peligro" onClick={() => quitarDeCola(x.id)}>Descartar</button>}
          </li>
        ))}
      </ul>
    )}
  </>);
}

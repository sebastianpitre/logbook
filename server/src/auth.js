import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NOMBRE_ROL, NOMBRE_SISTEMA, MINUTOS_INACTIVIDAD_SUPER, limpiarUsuario, INTENTOS_BLOQUEO, MINUTOS_BLOQUEO } from './logic/constantes.js';
import { dispositivo } from './logic/texto.js';
import { formatoFecha, formatoHora } from './logic/fechas.js';
import { veUnidad, permisosEfectivos, SUPERADMIN, esSuper } from './logic/permisos.js';
import { auditar } from './auditoria.js';
import { ErrorHttp, prohibido, noEncontrado, invalido } from './errores.js';
import { nuevoSecreto, verificarTotp, uriTotp } from './totp.js';

export const COOKIE = 'logbook_sesion';
/** Identificador de este equipo (celular o computador): sirve para reconocer dispositivos y no pedir el código cada vez. */
export const COOKIE_EQUIPO = 'logbook_equipo';
const DIEZ_ANIOS_MS = 10 * 365 * 24 * 3600 * 1000; // 9.6: las sesiones de la empresa no vencen
const SUPER_MS = 12 * 3600 * 1000; // el Superadministrador además se cierra por inactividad

const HASH_FALSO = bcrypt.hashSync('clave-inexistente', 11);
export const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export const tokenAleatorio = (n = 24) => crypto.randomBytes(n).toString('base64url');
export const hashClave = (c) => bcrypt.hash(c, 11);

/** Clave inicial fácil de dictar: sin letras que se confundan (0/O, 1/l). */
export function claveInicial(n = 8) {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(n);
  return Array.from(b, (x) => letras[x % letras.length]).join('');
}

export { ErrorHttp, prohibido, noEncontrado, invalido };

/** Exige un permiso del catálogo (logic/permisos.js). */
export function exigirPermiso(req, permiso) {
  if (!req.usuario || !(esSuper(req.usuario) || req.usuario.permisos.includes(permiso))) throw prohibido();
}
export function exigirSuper(req) {
  if (!esSuper(req.usuario)) throw noEncontrado(); // ni siquiera se revela que la ruta existe
}
export function exigirRol(req, ...roles) {
  if (!roles.includes(req.usuario?.rol)) throw prohibido();
}
export function exigirUnidad(req, unidadId) {
  if (veUnidad(req.usuario, unidadId)) return;
  // §11.9 Quien ve todos los moteles no puede quedar «sin acceso»: lo que no alcanza a ver son los datos de la presentación
  // (o un motel que ya no está). Para esa persona no existe, y así se le dice.
  if (req.usuario?.todasUnidades && !req.usuario.demo) throw noEncontrado('No existe o fue eliminado.');
  throw prohibido('No tiene acceso a esta unidad.');
}
/** Condición SQL para limitar a las unidades del usuario. Devuelve [sql, valor] para usar con $n. */
export const filtroUnidades = (u) => (u.todas ? null : u.unidades);

/** Celular o tableta frente a computador (9.6.1). La app de Android cuenta como celular. */
export const tipoEquipo = (ua) => (/Mobi|Android|iPhone|iPad|iPod|Tablet|Silk|Kindle/i.test(String(ua || '')) ? 'celular' : 'computador');

/** Ciudad aproximada que agrega Cloudflare (si el dominio tiene activas las cabeceras de ubicación). */
function ciudadDe(headers = {}) {
  const partes = [headers['cf-ipcity'], headers['cf-region'], headers['cf-ipcountry']].map((x) => (x ? decodeURIComponent(String(x)).slice(0, 40) : null)).filter(Boolean);
  return partes.length ? partes.join(', ') : null;
}

// Mientras deba cambiar la clave, solo puede usar estas rutas
const RUTAS_CAMBIO_CLAVE = [/^GET \/api\/auth\/yo$/, /^PUT \/api\/auth\/clave$/, /^POST \/api\/auth\/logout$/, /^PUT \/api\/auth\/persona$/];

/** Mensaje que ve el equipo cuya sesión se cerró (9.6.4). */
export function mensajeSesionCerrada(motivo, detalle = {}) {
  switch (motivo) {
    case 'otro_dispositivo': return `Su sesión se cerró porque ingresó en otro dispositivo el ${formatoFecha(detalle.fecha)} a las ${formatoHora(detalle.fecha)}`.replace(/\.?$/, '.');
    case 'cerrada_admin': return 'La administración del sistema cerró esta sesión.';
    case 'cerrada_usuario': return 'Usted cerró esta sesión desde otro dispositivo.';
    case 'no_fui_yo': return 'Esta sesión se cerró porque se reportó un ingreso no reconocido.';
    case 'inactividad': return 'Su sesión se cerró por inactividad.';
    case 'enlace_vencido': return 'El enlace del documento venció. Vuelva a descargarlo desde Logbook.';
    case 'rol_bloqueado': return 'Su acceso está bloqueado temporalmente. Consulte con la administración.';
    case 'suspendido': return detalle.hasta ? `Su usuario está bloqueado hasta el ${formatoFecha(detalle.hasta)} a las ${formatoHora(detalle.hasta)}`.replace(/\.?$/, '.') : 'Su usuario está bloqueado. Consulte con la administración.';
    default: return 'Inicie sesión para continuar.';
  }
}

const SQL_USUARIO = `select u.id, u.usuario, u.cedula, u.nombre, u.cargo, u.rol, u.compartido, u.debe_cambiar_clave, u.todas_unidades, u.activo, u.nombres_frecuentes,
       u.telefono, u.avisos_whatsapp, u.permisos_mas, u.permisos_menos, u.suspendido, u.suspendido_hasta, u.suspension_motivo, u.dos_pasos, u.totp_secreto is not null as con_totp,
       u.proveedor_id, r.nombre as nombre_rol, r.permisos as permisos_rol, r.todas_unidades as rol_todas, r.solo_asignadas, r.bloqueado as rol_bloqueado, r.dos_pasos as rol_dos_pasos,
       coalesce(array_agg(uu.unidad_id order by uu.unidad_id) filter (where uu.unidad_id is not null), '{}') as unidades, u.demostracion,
       array(select id from unidades where demostracion order by id) as ids_demo, array(select id from unidades where not demostracion order by id) as ids_reales
  from usuarios u left join roles r on r.codigo = u.rol left join usuario_unidades uu on uu.usuario_id = u.id`;

export async function cargarUsuario(db, where, valor) {
  const { rows } = await db.query(`${SQL_USUARIO} where ${where} group by u.id, r.codigo`, [valor]);
  const u = rows[0];
  if (!u) return null;
  const sup = u.rol === SUPERADMIN;
  const mas = u.permisos_mas || [], menos = u.permisos_menos || [];
  // Presentación: el usuario de prueba solo ve sus unidades de prueba; los demás nunca las ven (ni con «todas las unidades»)
  const demo = !!u.demostracion;
  const todasReal = !demo && (sup || !!u.rol_todas || u.todas_unidades);
  const hayDemo = u.ids_demo.length > 0;
  const unidades = demo ? u.unidades.filter((x) => u.ids_demo.includes(x)) : todasReal && hayDemo ? u.ids_reales : u.unidades.filter((x) => !u.ids_demo.includes(x));
  const todas = todasReal && !hayDemo;
  return {
    id: u.id, usuario: u.usuario, cedula: u.cedula, nombre: sup ? NOMBRE_SISTEMA : u.nombre, cargo: u.cargo, rol: u.rol, compartido: u.compartido, activo: u.activo,
    debeCambiar: u.debe_cambiar_clave, todas, todasUnidades: todasReal, demo, unidades, nombresFrecuentes: u.nombres_frecuentes || [],
    telefono: u.telefono || null, avisosWhatsapp: !!u.avisos_whatsapp,
    nombreRol: sup ? NOMBRE_SISTEMA : u.nombre_rol || NOMBRE_ROL[u.rol] || u.rol,
    permisos: permisosEfectivos({ rol: u.rol, permisosRol: u.permisos_rol || [], mas, menos }),
    personalizados: mas.length > 0 || menos.length > 0,
    soloAsignadas: !!u.solo_asignadas, proveedorId: u.proveedor_id,
    dosPasos: sup || u.dos_pasos || !!u.rol_dos_pasos, conDosPasos: u.con_totp,
    // Para el control de acceso (no se envían a la web)
    _rolBloqueado: !sup && !!u.rol_bloqueado,
    _suspendido: !sup && u.suspendido && (!u.suspendido_hasta || new Date(u.suspendido_hasta) > new Date()),
    _suspendidoHasta: u.suspendido_hasta,
  };
}

/** Lo que la web recibe del usuario (sin los campos internos). */
export const usuarioPublico = (u) => Object.fromEntries(Object.entries(u).filter(([k]) => !k.startsWith('_')));

/**
 * Nombre de la persona que actúa. En una cuenta compartida es quien la está usando: el nombre que se escribió
 * en la acción o, si no, el que se indicó al ingresar («¿Quién está usando la cuenta?»). En cuentas personales, null.
 */
export function nombreActor(u, dado) {
  if (!u?.compartido) return null;
  return (typeof dado === 'string' && dado.trim() ? dado.trim().slice(0, 80) : null) || u.persona || null;
}

/** Límite de intentos: por IP y usuario (en un motel, varias personas entran desde el mismo wifi). */
export const claveLimite = (req) => `${req.ip}|${limpiarUsuario(req.body?.usuario).slice(0, 40)}`;

export const mensajeBloqueado = (hasta) => `Bloqueado hasta las ${formatoHora(hasta)} Pida ayuda a su administrador.`;
const mensajeFallo = (quedan) => `Usuario o contraseña incorrectos. ${quedan === 1 ? 'Le queda 1 intento' : `Le quedan ${quedan} intentos`}.`;

export function rutasAuth(app, { db, seguro, intentosIngreso = 8, notificar = null, correo = null, correoSuper = null, dosPasosSuper = true }) {
  const opcionesCookie = { path: '/', httpOnly: true, sameSite: 'strict', secure: seguro };
  const reqDe = (req, usuarioId) => ({ ip: req.ip, headers: req.headers, usuario: { id: usuarioId }, log: req.log });

  async function cerrarSesiones(ids, motivo, detalle = {}) {
    if (!ids.length) return;
    const { rows } = await db.query('delete from sesiones where id = any($1) returning id, usuario_id', [ids]);
    for (const s of rows) {
      await db.query('insert into sesiones_cerradas (id, usuario_id, motivo, detalle) values ($1, $2, $3, $4) on conflict (id) do update set motivo = excluded.motivo, detalle = excluded.detalle, cerrada = now()',
        [s.id, s.usuario_id, motivo, JSON.stringify(detalle)]);
    }
  }

  // 12.4 Enlaces firmados para descargar documentos (PDF) sin depender de la cookie: la app instalada en iPhone abre
  // los archivos en Safari, que no comparte la sesión, y el APK los abre en Chrome. Valen 10 minutos y solo para esa
  // dirección exacta (con sus filtros), y solo en rutas de documentos.
  const claveEnlaces = crypto.randomBytes(32);
  const RUTA_DOCUMENTO = /^\/api\/[a-z0-9/._-]*(pdf|etiquetas|qr)[a-z0-9/._-]*(\?|$)/i;
  const sinDl = (url) => { const [ruta, q = ''] = url.split('?'); const p = new URLSearchParams(q); p.delete('dl'); const t = p.toString(); return t ? `${ruta}?${t}` : ruta; };
  const firmaEnlace = (txt) => crypto.createHmac('sha256', claveEnlaces).update(txt).digest('base64url').slice(0, 32);
  app.post('/api/descargas/enlace', async (req) => {
    const ruta = String(req.body?.ruta || '');
    if (!req.usuario || !RUTA_DOCUMENTO.test(ruta) || ruta.length > 1500) throw invalido('Ese documento no se puede descargar así.');
    const base = sinDl(ruta);
    const datos = Buffer.from(JSON.stringify({ u: req.usuario.id, e: Date.now() + 10 * 60000 })).toString('base64url');
    return { url: `${base}${base.includes('?') ? '&' : '?'}dl=${datos}.${firmaEnlace(`${datos}|${base}`)}` };
  });

  // Sesión en cada petición a /api
  app.addHook('onRequest', async (req) => {
    req.usuario = null;
    req.sesionCerrada = null;
    if (!req.url.startsWith('/api/')) return;
    const t = req.cookies?.[COOKIE];
    if (!t && req.method === 'GET' && req.url.includes('dl=')) {
      const dl = new URLSearchParams(req.url.split('?')[1] || '').get('dl') || '';
      const [datos, firma] = dl.split('.');
      const base = sinDl(req.url);
      if (!datos || !firma || !RUTA_DOCUMENTO.test(base)) return;
      const esperada = firmaEnlace(`${datos}|${base}`);
      if (firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return;
      let x;
      try { x = JSON.parse(Buffer.from(datos, 'base64url').toString()); } catch { return; }
      if (!(x.e > Date.now())) { req.sesionCerrada = { motivo: 'enlace_vencido' }; return; }
      const u = await cargarUsuario(db, 'u.activo and u.id = $1', x.u);
      if (u && !u._rolBloqueado && !u._suspendido) { u.porEnlace = true; req.usuario = u; }
      return;
    }
    if (!t) return;
    const id = sha(t);
    const { rows: [ses] } = await db.query(`select usuario_id, persona, ref, ultima_actividad, ultima_actividad < now() - interval '1 minute' as viejo
      from sesiones where id = $1 and expira > now()`, [id]);
    if (!ses) {
      const { rows: [c] } = await db.query('select motivo, detalle from sesiones_cerradas where id = $1', [id]);
      if (c) req.sesionCerrada = c;
      return;
    }
    const u = await cargarUsuario(db, 'u.activo and u.id = $1', ses.usuario_id);
    if (!u) return;
    if (u._rolBloqueado) { req.sesionCerrada = { motivo: 'rol_bloqueado' }; return; }
    if (u._suspendido) { req.sesionCerrada = { motivo: 'suspendido', detalle: { hasta: u._suspendidoHasta } }; return; }
    // 9.6.10 Solo el Superadministrador se cierra por inactividad
    if (esSuper(u) && new Date(ses.ultima_actividad) < new Date(Date.now() - MINUTOS_INACTIVIDAD_SUPER * 60000)) {
      await cerrarSesiones([id], 'inactividad');
      req.sesionCerrada = { motivo: 'inactividad' };
      return;
    }
    if (ses.viejo) await db.query('update sesiones set ultima_actividad = now() where id = $1', [id]);
    u.persona = u.compartido ? ses.persona || null : null;
    u.sesionRef = ses.ref;
    req.usuario = u;
  });

  // Protección CSRF (toda escritura lleva la cabecera propia de la app) y rutas que piden sesión
  app.addHook('onRequest', async (req) => {
    const ruta = req.url.split('?')[0];
    if (!ruta.startsWith('/api/')) return;
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers['x-logbook'] !== '1') throw prohibido('Petición rechazada.');
    const publica = ['/api/auth/login', '/api/auth/dos-pasos', '/api/salud', '/api/auth/enlace/ver', '/api/auth/enlace/usar', '/api/auth/pin/entrar', '/api/auth/huella/opciones',
      '/api/auth/huella/entrar'].includes(ruta) || (req.method === 'GET' && ruta.startsWith('/api/publico/'));
    if (publica) return;
    if (!req.usuario) {
      const e = new ErrorHttp(401, req.sesionCerrada ? mensajeSesionCerrada(req.sesionCerrada.motivo, req.sesionCerrada.detalle || {}) : 'Inicie sesión para continuar.');
      if (req.sesionCerrada) e.codigo = 'sesion_cerrada';
      throw e;
    }
    if (req.usuario.debeCambiar && !RUTAS_CAMBIO_CLAVE.some((r) => r.test(`${req.method} ${ruta}`))) {
      throw new ErrorHttp(428, 'Debe cambiar su contraseña antes de continuar.');
    }
  });

  /** Equipo de esta petición (cookie propia, larga). Lo crea si no existe. */
  function equipoDe(req, reply) {
    let e = req.cookies?.[COOKIE_EQUIPO];
    if (!e || !/^[A-Za-z0-9_-]{20,60}$/.test(e)) {
      e = tokenAleatorio(24);
    }
    // Se renueva en cada ingreso: los navegadores borran las cookies que pasan de 400 días
    reply.setCookie(COOKIE_EQUIPO, e, { path: '/', httpOnly: true, sameSite: 'lax', secure: seguro, maxAge: 5 * 365 * 24 * 3600 });
    return sha(`equipo:${e}`);
  }

  /** Abre la sesión respetando los cupos por tipo de equipo (9.6) y avisa si el equipo es nuevo. */
  async function abrirSesion(req, reply, u, equipo) {
    const ua = req.headers['user-agent'];
    const tipo = tipoEquipo(ua);
    const disp = dispositivo(ua);
    const sup = u.rol === SUPERADMIN;
    const cupo = sup ? 1 : Math.max(1, tipo === 'celular' ? u.sesiones_celular : u.sesiones_computador);
    // El mismo equipo vuelve a entrar: reemplaza su sesión sin contar como «otro dispositivo»
    await db.query('delete from sesiones where usuario_id = $1 and equipo = $2', [u.id, equipo]);
    const { rows: abiertas } = await db.query('select id, dispositivo from sesiones where usuario_id = $1 and tipo = $2 order by creado desc', [u.id, tipo]);
    const sobran = abiertas.slice(Math.max(0, cupo - 1));
    if (sobran.length) {
      await cerrarSesiones(sobran.map((s) => s.id), 'otro_dispositivo', { fecha: new Date().toISOString(), dispositivo: disp, tipo });
      await auditar(db, reqDe(req, u.id), 'sesion_cerrada_otro_dispositivo', { tipo, cerradas: sobran.length, anteriores: sobran.map((s) => s.dispositivo).filter(Boolean), nuevo: disp });
    }
    const token = tokenAleatorio(32);
    const ref = tokenAleatorio(9);
    const ciudad = ciudadDe(req.headers);
    await db.query(`insert into sesiones (id, usuario_id, expira, ip, dispositivo, ref, tipo, equipo, ciudad, navegador)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [sha(token), u.id, new Date(Date.now() + (sup ? SUPER_MS : DIEZ_ANIOS_MS)), req.ip, disp, ref, tipo, equipo, ciudad, String(ua || '').slice(0, 300)]);
    await db.query('update usuarios set ultimo_ingreso = now(), intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [u.id]);
    await resolverBloqueo(db, u.id);
    await db.query(`delete from sesiones where expira < now()`);
    await db.query(`delete from sesiones_cerradas where cerrada < now() - interval '60 days'`);
    await db.query(`delete from retos_ingreso where expira < now()`);
    // Equipo nuevo: alerta con «No fui yo» (9.6.5). El primer equipo de la cuenta no genera alerta.
    const { rows: [conocido] } = await db.query('select 1 from equipos_conocidos where usuario_id = $1 and equipo = $2', [u.id, equipo]);
    const { rows: [otros] } = await db.query('select count(*)::int as n from equipos_conocidos where usuario_id = $1', [u.id]);
    await db.query(`insert into equipos_conocidos (usuario_id, equipo) values ($1, $2) on conflict (usuario_id, equipo) do update set ultimo = now()`, [u.id, equipo]);
    const nuevo = !conocido;
    await auditar(db, reqDe(req, u.id), nuevo ? 'ingreso_dispositivo_nuevo' : 'ingreso', { dispositivo: disp, tipo, ciudad });
    const hora = `${formatoFecha(new Date())} a las ${formatoHora(new Date())}`;
    if (nuevo && otros.n > 0 && notificar && !sup) {
      await notificar({ usuarios: [u.id], tipo: 'ingreso_nuevo', titulo: 'Ingreso desde un dispositivo nuevo',
        texto: `${disp || 'Dispositivo desconocido'} (${tipo})${ciudad ? `, cerca de ${ciudad}` : ''}, el ${hora}. Si no fue usted, toque para cerrarla.`, enlace: `/cuenta?nofui=${ref}` }).catch(() => {});
    }
    if (sup && correo) await correo(correoSuper, 'Logbook: ingreso del Superadministrador', `Ingreso el ${hora} desde ${disp || 'dispositivo desconocido'} (${tipo}), IP ${req.ip}${ciudad ? `, cerca de ${ciudad}` : ''}.\nSi no fue usted, cambie la clave y la verificación en dos pasos con logbook.sh superadmin.`);
    reply.setCookie(COOKIE, token, { ...opcionesCookie, maxAge: Math.floor((sup ? SUPER_MS : DIEZ_ANIOS_MS) / 1000) });
    return { ok: true, compartido: u.compartido, nuevo };
  }

  app.post('/api/auth/login', {
    config: { rateLimit: { max: intentosIngreso, timeWindow: '5 minutes', keyGenerator: claveLimite } },
    schema: { body: { type: 'object', required: ['usuario', 'clave'], additionalProperties: false,
      properties: { usuario: { type: 'string', minLength: 1, maxLength: 60 }, clave: { type: 'string', minLength: 1, maxLength: 200 } } } },
  }, async (req, reply) => {
    const login = limpiarUsuario(req.body.usuario).slice(0, 40);
    const disp = dispositivo(req.headers['user-agent']);
    const { rows: [u] } = await db.query(`select u.id, u.rol, u.clave_hash, u.activo, u.compartido, u.bloqueado_hasta, u.suspendido, u.suspendido_hasta, u.dos_pasos, u.totp_secreto,
        u.sesiones_celular, u.sesiones_computador, u.usuario, r.bloqueado as rol_bloqueado, r.dos_pasos as rol_dos_pasos
      from usuarios u left join roles r on r.codigo = u.rol where lower(u.usuario) = $1`, [login]);
    const fallo = async (motivo) => {
      await auditar(db, req, 'ingreso_fallido', { usuario: login.slice(0, 30), motivo, dispositivo: disp });
    };
    // §12.4 Un usuario que no existe (o está inactivo) cuenta sus intentos y se bloquea igual: la respuesta no dice si existe
    const real = !!u?.activo;
    const { rows: [fantasma] } = real ? { rows: [] } : await db.query('select bloqueado_hasta from intentos_ingreso where usuario = $1', [login]);
    const bloqueadoHasta = real ? u.bloqueado_hasta : fantasma?.bloqueado_hasta;
    // Bloqueo temporal: no se revisa la clave hasta que pase el tiempo (o la administración lo desbloquee)
    if (bloqueadoHasta && new Date(bloqueadoHasta) > new Date()) {
      await fallo(real ? 'usuario bloqueado' : 'usuario no existe');
      throw new ErrorHttp(423, mensajeBloqueado(bloqueadoHasta));
    }
    // Se compara siempre para no revelar por el tiempo de respuesta si el usuario existe
    const ok = await bcrypt.compare(req.body.clave, u?.clave_hash || HASH_FALSO);
    if (!u || !u.activo || !ok) {
      await fallo(!u ? 'usuario no existe' : !u.activo ? 'usuario inactivo' : 'contraseña incorrecta');
      let b;
      if (real) {
        ({ rows: [b] } = await db.query(`update usuarios set intentos_fallidos = case when intentos_fallidos + 1 >= $2 then 0 else intentos_fallidos + 1 end,
            bloqueado_hasta = case when intentos_fallidos + 1 >= $2 then now() + make_interval(mins => $3) else bloqueado_hasta end
          where id = $1 returning intentos_fallidos as intentos, bloqueado_hasta, bloqueado_hasta > now() as bloqueado`, [u.id, INTENTOS_BLOQUEO, MINUTOS_BLOQUEO]));
        if (b.bloqueado) {
          await auditar(db, reqDe(req, u.id), 'usuario_bloqueado', { usuario: login, intentos: INTENTOS_BLOQUEO, minutos: MINUTOS_BLOQUEO });
          await avisarBloqueo(u.id, b.bloqueado_hasta);
        }
      } else {
        await db.query(`delete from intentos_ingreso where actualizado < now() - interval '1 day'`);
        ({ rows: [b] } = await db.query(`insert into intentos_ingreso (usuario, intentos) values ($1, 1) on conflict (usuario) do update set
            intentos = case when intentos_ingreso.intentos + 1 >= $2 then 0 else intentos_ingreso.intentos + 1 end,
            bloqueado_hasta = case when intentos_ingreso.intentos + 1 >= $2 then now() + make_interval(mins => $3) else intentos_ingreso.bloqueado_hasta end, actualizado = now()
          returning intentos, bloqueado_hasta, bloqueado_hasta > now() as bloqueado`, [login, INTENTOS_BLOQUEO, MINUTOS_BLOQUEO]));
      }
      if (b.bloqueado) throw new ErrorHttp(423, mensajeBloqueado(b.bloqueado_hasta));
      throw new ErrorHttp(401, mensajeFallo(INTENTOS_BLOQUEO - b.intentos));
    }
    await revisarAcceso(req, u);
    const equipo = equipoDe(req, reply);
    const paso2 = await dosPasos(u, equipo);
    return paso2 || abrirSesion(req, reply, u, equipo);
  });

  /** Rol bloqueado o usuario suspendido: no entra por ningún camino (contraseña, enlace, PIN o huella). */
  async function revisarAcceso(req, u) {
    const sup = u.rol === SUPERADMIN;
    const fallo = (motivo) => auditar(db, req, 'ingreso_fallido', { usuario: u.usuario, motivo });
    if (!sup && u.rol_bloqueado) { await fallo('rol bloqueado'); throw new ErrorHttp(423, mensajeSesionCerrada('rol_bloqueado')); }
    if (!sup && u.suspendido && (!u.suspendido_hasta || new Date(u.suspendido_hasta) > new Date())) {
      await fallo('usuario suspendido');
      throw new ErrorHttp(423, mensajeSesionCerrada('suspendido', { hasta: u.suspendido_hasta }));
    }
    if (u.suspendido) await db.query('update usuarios set suspendido = false, suspendido_hasta = null, suspension_motivo = null where id = $1', [u.id]); // venció el bloqueo
  }

  /** §12.6 Le avisa al Superadministrador que alguien quedó bloqueado (en Avisos sale con el botón «Desbloquear»). */
  async function avisarBloqueo(usuarioId, hasta) {
    if (!notificar) return;
    const { rows: [b] } = await db.query('select nombre, usuario from usuarios where id = $1', [usuarioId]);
    const { rows: sa } = await db.query('select id from usuarios where rol = $1 and activo and id <> $2', [SUPERADMIN, usuarioId]);
    if (sa.length) {
      await notificar({ usuarios: sa.map((x) => x.id), tipo: 'usuario_bloqueado', titulo: `Bloqueado: ${b.nombre}`,
        texto: `${b.usuario} falló la contraseña ${INTENTOS_BLOQUEO} veces. Bloqueado hasta las ${formatoHora(hasta)}`, enlace: `/configuracion/usuarios?id=${usuarioId}` }).catch(() => {});
    }
  }

  /** Devuelve el reto del segundo paso si hace falta, o null. */
  async function dosPasos(u, equipo) {
    const sup = u.rol === SUPERADMIN;
    // Verificación en dos pasos: obligatoria para el Superadministrador; opcional por usuario o por rol.
    // En equipos ya reconocidos no se vuelve a pedir (salvo al Superadministrador).
    const pide = (sup && dosPasosSuper) || u.dos_pasos || u.rol_dos_pasos;
    if (pide) {
      const { rows: [conocido] } = await db.query('select 1 from equipos_conocidos where usuario_id = $1 and equipo = $2', [u.id, equipo]);
      if (sup || !conocido || !u.totp_secreto) {
        const reto = tokenAleatorio(24);
        const secreto = u.totp_secreto ? null : nuevoSecreto();
        await db.query(`insert into retos_ingreso (id, usuario_id, secreto_nuevo, expira) values ($1, $2, $3, now() + interval '10 minutes')`, [sha(reto), u.id, secreto]);
        if (secreto) return { dosPasos: 'configurar', reto, secreto, uri: uriTotp({ secreto, cuenta: u.usuario }) };
        return { dosPasos: 'codigo', reto };
      }
    }
    return null;
  }

  // Segundo paso: el código de la app autenticadora (y, la primera vez, deja configurado el secreto)
  app.post('/api/auth/dos-pasos', {
    config: { rateLimit: { max: 10, timeWindow: '5 minutes' } },
    schema: { body: { type: 'object', required: ['reto', 'codigo'], additionalProperties: false,
      properties: { reto: { type: 'string', maxLength: 80 }, codigo: { type: 'string', maxLength: 12 } } } },
  }, async (req, reply) => {
    const { rows: [r] } = await db.query(`select r.*, u.totp_secreto, u.usuario, u.suspendido, u.suspendido_hasta, ro.bloqueado as rol_bloqueado, u.rol, u.compartido, u.sesiones_celular, u.sesiones_computador, u.activo
      from retos_ingreso r join usuarios u on u.id = r.usuario_id left join roles ro on ro.codigo = u.rol where r.id = $1 and r.expira > now()`, [sha(req.body.reto)]);
    if (!r || !r.activo) throw new ErrorHttp(401, 'El ingreso venció. Escriba de nuevo su usuario y contraseña.');
    await revisarAcceso(req, { ...r, id: r.usuario_id });
    const secreto = r.secreto_nuevo || r.totp_secreto;
    if (!verificarTotp(secreto, req.body.codigo)) {
      const { rows: [x] } = await db.query('update retos_ingreso set intentos = intentos + 1 where id = $1 returning intentos', [r.id]);
      await auditar(db, reqDe(req, r.usuario_id), 'ingreso_fallido', { motivo: 'código de verificación incorrecto' });
      if (x.intentos >= 5) { await db.query('delete from retos_ingreso where id = $1', [r.id]); throw new ErrorHttp(401, 'Demasiados códigos incorrectos. Ingrese de nuevo.'); }
      throw invalido('El código no coincide. Revise que la hora del celular esté al día.');
    }
    await db.query('delete from retos_ingreso where id = $1', [r.id]);
    if (r.secreto_nuevo) {
      await db.query('update usuarios set totp_secreto = $2 where id = $1', [r.usuario_id, r.secreto_nuevo]);
      await auditar(db, reqDe(req, r.usuario_id), 'dos_pasos_configurado', {});
    }
    return abrirSesion(req, reply, { id: r.usuario_id, rol: r.rol, compartido: r.compartido, sesiones_celular: r.sesiones_celular, sesiones_computador: r.sesiones_computador }, equipoDe(req, reply));
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const t = req.cookies?.[COOKIE];
    if (t) await db.query('delete from sesiones where id = $1', [sha(t)]);
    reply.clearCookie(COOKIE, opcionesCookie);
    return { ok: true };
  });

  app.get('/api/auth/yo', async (req) => {
    const { rows } = await db.query('select id, nombre, sigla, color from unidades where ($1::boolean or id = any($2)) order by nombre', [req.usuario.todas, req.usuario.unidades]);
    return { usuario: { ...usuarioPublico(req.usuario), unidadesDetalle: rows } };
  });

  // Sesiones abiertas de la cuenta (y cerrar las de otros equipos)
  const mapSesion = (s, actual) => ({ ref: s.ref, tipo: s.tipo, dispositivo: s.dispositivo, ip: s.ip, ciudad: s.ciudad, creado: s.creado, ultimaActividad: s.ultima_actividad, actual: s.ref === actual });
  app.get('/api/auth/sesiones', async (req) => {
    const { rows } = await db.query('select * from sesiones where usuario_id = $1 and expira > now() order by creado desc', [req.usuario.id]);
    return rows.map((s) => mapSesion(s, req.usuario.sesionRef));
  });
  app.delete('/api/auth/sesiones/:ref', async (req) => {
    if (req.params.ref === req.usuario.sesionRef) throw invalido('Para cerrar esta sesión use «Salir».');
    const { rows: [s] } = await db.query('select id from sesiones where ref = $1 and usuario_id = $2', [req.params.ref, req.usuario.id]);
    if (!s) throw noEncontrado('Esa sesión ya no está abierta.');
    await cerrarSesiones([s.id], 'cerrada_usuario');
    await auditar(db, req, 'sesion_cerrada_usuario', {});
    return { ok: true };
  });

  // 9.6.5 «No fui yo»: cierra esa sesión, bloquea la cuenta y avisa al Superadministrador
  app.post('/api/auth/no-fui-yo', { schema: { body: { type: 'object', required: ['ref'], additionalProperties: false, properties: { ref: { type: 'string', maxLength: 40 } } } } }, async (req) => {
    const u = req.usuario;
    if (req.body.ref === u.sesionRef) throw invalido('Esa es la sesión de este equipo.');
    const { rows: [s] } = await db.query('select id, dispositivo, ip from sesiones where ref = $1 and usuario_id = $2', [req.body.ref, u.id]);
    if (s) await cerrarSesiones([s.id], 'no_fui_yo');
    await db.query(`update usuarios set suspendido = true, suspendido_hasta = null, suspension_motivo = 'Reportó un ingreso que no reconoce («No fui yo»)' where id = $1`, [u.id]);
    const { rows: otras } = await db.query('select id from sesiones where usuario_id = $1', [u.id]);
    await cerrarSesiones(otras.map((x) => x.id), 'suspendido');
    await olvidarEquipos(db, u.id);
    await auditar(db, req, 'no_fui_yo', { dispositivo: s?.dispositivo || null, ip: s?.ip || null });
    const { rows: sa } = await db.query(`select id from usuarios where rol = $1 and activo`, [SUPERADMIN]);
    if (notificar && sa.length) {
      await notificar({ usuarios: sa.map((x) => x.id), tipo: 'no_fui_yo', titulo: `«No fui yo»: ${u.nombre}`,
        texto: `${u.nombre} (${u.usuario}) reportó un ingreso que no reconoce${s?.dispositivo ? ` desde ${s.dispositivo}` : ''}. La cuenta quedó bloqueada.`, enlace: `/configuracion/usuarios?id=${u.id}` }).catch(() => {});
    }
    if (correo && correoSuper) await correo(correoSuper, `Logbook: «No fui yo» de ${u.usuario}`, `${u.nombre} reportó un ingreso que no reconoce. La cuenta quedó bloqueada hasta que usted la desbloquee.`);
    return { ok: true };
  });

  // Cuenta compartida: quién la está usando en este dispositivo. Queda en la sesión y en cada acción del historial.
  app.put('/api/auth/persona', { schema: { body: { type: 'object', required: ['persona'], additionalProperties: false,
    properties: { persona: { type: 'string', minLength: 2, maxLength: 80 } } } } }, async (req) => {
    if (!req.usuario.compartido) throw invalido('Esta cuenta es personal.');
    const persona = req.body.persona.trim().replace(/\s+/g, ' ');
    if (persona.length < 2) throw invalido('Escriba el nombre.');
    await db.query('update sesiones set persona = $2 where id = $1', [sha(req.cookies?.[COOKIE] || ''), persona]);
    await auditar(db, req, 'persona_cuenta', { persona });
    return { ok: true, persona };
  });

  app.put('/api/auth/clave', {
    schema: { body: { type: 'object', required: ['actual', 'nueva'], additionalProperties: false,
      properties: { actual: { type: 'string', maxLength: 200 }, nueva: { type: 'string', minLength: 8, maxLength: 200 } } } },
  }, async (req) => {
    const { rows } = await db.query('select clave_hash from usuarios where id = $1', [req.usuario.id]);
    if (!(await bcrypt.compare(req.body.actual, rows[0].clave_hash))) throw invalido('La contraseña actual no coincide.');
    if (req.body.actual === req.body.nueva) throw invalido('La nueva contraseña debe ser distinta de la actual.');
    if (req.body.nueva === req.usuario.cedula) throw invalido('La contraseña no puede ser su cédula.');
    if (req.body.nueva.toLowerCase() === String(req.usuario.usuario).toLowerCase()) throw invalido('La contraseña no puede ser igual al usuario.');
    if (esSuper(req.usuario) && !claveFuerte(req.body.nueva)) throw invalido('La clave del Superadministrador debe tener al menos 14 caracteres, con mayúsculas, minúsculas, números y un símbolo.');
    await db.query('update usuarios set clave_hash = $1, debe_cambiar_clave = false where id = $2', [await hashClave(req.body.nueva), req.usuario.id]);
    const t = req.cookies?.[COOKIE];
    await db.query('delete from sesiones where usuario_id = $1 and id <> $2', [req.usuario.id, sha(t)]);
    await olvidarEquipos(db, req.usuario.id); // el PIN y la huella de los celulares se vuelven a activar
    await auditar(db, req, 'cambio_clave', {});
    return { ok: true };
  });

  return { cerrarSesiones, abrirSesion, equipoDe, revisarAcceso, dosPasos };
}

/** El aviso de bloqueo se resuelve cuando la persona entra o la desbloquean. */
export const resolverBloqueo = (db, usuarioId) => db.query(`update notificaciones set resuelta = true, leida = true, actualizado = now() where tipo = 'usuario_bloqueado' and not resuelta and enlace = $1`,
  [`/configuracion/usuarios?id=${usuarioId}`]);
/** Quita el PIN y las huellas de una persona en todos sus equipos. */
export async function olvidarEquipos(db, usuarioId) {
  await db.query('delete from pines where usuario_id = $1', [usuarioId]);
  await db.query('delete from llaves_huella where usuario_id = $1', [usuarioId]);
}

/** Clave fuerte (la del Superadministrador): 14+ caracteres con mayúscula, minúscula, número y símbolo. */
export const claveFuerte = (c) => String(c).length >= 14 && /[a-z]/.test(c) && /[A-Z]/.test(c) && /\d/.test(c) && /[^A-Za-z0-9]/.test(c);

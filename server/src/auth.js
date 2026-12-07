import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NOMBRE_ROL, limpiarUsuario, INTENTOS_BLOQUEO, MINUTOS_BLOQUEO } from './logic/constantes.js';
import { dispositivo } from './logic/texto.js';
import { formatoHora } from './logic/fechas.js';
import { veUnidad } from './logic/permisos.js';
import { auditar } from './auditoria.js';
import { ErrorHttp, prohibido, noEncontrado, invalido } from './errores.js';

export const COOKIE = 'logbook_sesion';
const DURACION_MS = 30 * 24 * 3600 * 1000; // 30 días: en el celular no se pide la clave a cada rato

const HASH_FALSO = bcrypt.hashSync('clave-inexistente', 11);
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
export const tokenAleatorio = (n = 24) => crypto.randomBytes(n).toString('base64url');
export const hashClave = (c) => bcrypt.hash(c, 11);

/** Clave inicial fácil de dictar: sin letras que se confundan (0/O, 1/l). */
export function claveInicial(n = 8) {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(n);
  return Array.from(b, (x) => letras[x % letras.length]).join('');
}

export { ErrorHttp, prohibido, noEncontrado, invalido };

export function exigirRol(req, ...roles) {
  if (!roles.includes(req.usuario?.rol)) throw prohibido();
}
export function exigirUnidad(req, unidadId) {
  if (!veUnidad(req.usuario, unidadId)) throw prohibido('No tiene acceso a esta unidad.');
}
/** Condición SQL para limitar a las unidades del usuario. Devuelve [sql, valor] para usar con $n. */
export const filtroUnidades = (u) => (u.todas ? null : u.unidades);

// Mientras deba cambiar la clave, solo puede usar estas rutas
const RUTAS_CAMBIO_CLAVE = [/^GET \/api\/auth\/yo$/, /^PUT \/api\/auth\/clave$/, /^POST \/api\/auth\/logout$/, /^PUT \/api\/auth\/persona$/];

export async function cargarUsuario(db, where, valor) {
  const { rows } = await db.query(
    `select u.id, u.usuario, u.cedula, u.nombre, u.cargo, u.rol, u.compartido, u.debe_cambiar_clave, u.todas_unidades, u.activo, u.nombres_frecuentes, u.telefono, u.avisos_whatsapp,
            coalesce(array_agg(uu.unidad_id order by uu.unidad_id) filter (where uu.unidad_id is not null), '{}') as unidades
       from usuarios u left join usuario_unidades uu on uu.usuario_id = u.id
      where ${where} group by u.id`, [valor]);
  const u = rows[0];
  if (!u) return null;
  return {
    id: u.id, usuario: u.usuario, cedula: u.cedula, nombre: u.nombre, cargo: u.cargo, rol: u.rol, compartido: u.compartido, activo: u.activo,
    debeCambiar: u.debe_cambiar_clave, todas: u.rol === 'gerencia' || u.todas_unidades, unidades: u.unidades, nombresFrecuentes: u.nombres_frecuentes || [],
    telefono: u.telefono || null, avisosWhatsapp: !!u.avisos_whatsapp,
  };
}

/**
 * Nombre de la persona que actúa. En una cuenta compartida es quien la está usando: el nombre que se escribió
 * en la acción o, si no, el que se indicó al ingresar («¿Quién está usando la cuenta?»). En cuentas personales, null.
 */
export function nombreActor(u, dado) {
  if (!u?.compartido) return null;
  return (typeof dado === 'string' && dado.trim() ? dado.trim().slice(0, 80) : null) || u.persona || null;
}

/** Límite de intentos: por IP y usuario (en un motel, varias personas entran desde el mismo wifi). */
const claveLimite = (req) => `${req.ip}|${String(req.body?.usuario || '').trim().toLowerCase().slice(0, 30)}`;

export function rutasAuth(app, { db, seguro, intentosIngreso = 8 }) {
  const opcionesCookie = { path: '/', httpOnly: true, sameSite: 'strict', secure: seguro };

  // Sesión en cada petición a /api
  app.addHook('onRequest', async (req) => {
    req.usuario = null;
    if (!req.url.startsWith('/api/')) return;
    const t = req.cookies?.[COOKIE];
    if (!t) return;
    const { rows: [ses] } = await db.query('select usuario_id, persona from sesiones where id = $1 and expira > now()', [sha(t)]);
    if (!ses) return;
    const u = await cargarUsuario(db, 'u.activo and u.id = $1', ses.usuario_id);
    if (u) u.persona = u.compartido ? ses.persona || null : null;
    req.usuario = u;
  });

  // Protección CSRF (toda escritura lleva la cabecera propia de la app) y rutas que piden sesión
  app.addHook('onRequest', async (req) => {
    const ruta = req.url.split('?')[0];
    if (!ruta.startsWith('/api/')) return;
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers['x-logbook'] !== '1') throw prohibido('Petición rechazada.');
    const publica = ruta === '/api/auth/login' || ruta === '/api/salud' || (req.method === 'GET' && ruta.startsWith('/api/publico/'));
    if (publica) return;
    if (!req.usuario) throw new ErrorHttp(401, 'Inicie sesión para continuar.');
    if (req.usuario.debeCambiar && !RUTAS_CAMBIO_CLAVE.some((r) => r.test(`${req.method} ${ruta}`))) {
      throw new ErrorHttp(428, 'Debe cambiar su contraseña antes de continuar.');
    }
  });

  app.post('/api/auth/login', {
    config: { rateLimit: { max: intentosIngreso, timeWindow: '5 minutes', keyGenerator: claveLimite } },
    schema: { body: { type: 'object', required: ['usuario', 'clave'], additionalProperties: false,
      properties: { usuario: { type: 'string', minLength: 1, maxLength: 60 }, clave: { type: 'string', minLength: 1, maxLength: 200 } } } },
  }, async (req, reply) => {
    const login = limpiarUsuario(req.body.usuario).slice(0, 40);
    const disp = dispositivo(req.headers['user-agent']);
    const { rows: [u] } = await db.query('select id, clave_hash, activo, compartido, bloqueado_hasta from usuarios where lower(usuario) = $1', [login]);
    const fallo = async (motivo) => {
      await auditar(db, req, 'ingreso_fallido', { usuario: login.slice(0, 30), motivo, dispositivo: disp });
    };
    // Bloqueo temporal: no se revisa la clave hasta que pase el tiempo (o gerencia restablezca la clave)
    if (u?.activo && u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) {
      await fallo('usuario bloqueado');
      throw new ErrorHttp(423, `Usuario bloqueado por intentos fallidos hasta las ${formatoHora(u.bloqueado_hasta)}. Espere o pida a gerencia que restablezca la contraseña.`);
    }
    // Se compara siempre para no revelar por el tiempo de respuesta si el usuario existe
    const ok = await bcrypt.compare(req.body.clave, u?.clave_hash || HASH_FALSO);
    if (!u || !u.activo || !ok) {
      await fallo(!u ? 'usuario no existe' : !u.activo ? 'usuario inactivo' : 'contraseña incorrecta');
      if (u?.activo) {
        const { rows: [b] } = await db.query(`update usuarios set intentos_fallidos = case when intentos_fallidos + 1 >= $2 then 0 else intentos_fallidos + 1 end,
            bloqueado_hasta = case when intentos_fallidos + 1 >= $2 then now() + make_interval(mins => $3) else bloqueado_hasta end
          where id = $1 returning bloqueado_hasta, bloqueado_hasta > now() as bloqueado`, [u.id, INTENTOS_BLOQUEO, MINUTOS_BLOQUEO]);
        if (b.bloqueado) {
          await auditar(db, { ip: req.ip, headers: req.headers, usuario: { id: u.id }, log: req.log }, 'usuario_bloqueado', { usuario: login, intentos: INTENTOS_BLOQUEO, minutos: MINUTOS_BLOQUEO });
          throw new ErrorHttp(423, `Demasiados intentos fallidos: el usuario quedó bloqueado ${MINUTOS_BLOQUEO} minutos.`);
        }
      }
      throw new ErrorHttp(401, 'Usuario o contraseña incorrectos.');
    }
    const token = tokenAleatorio(32);
    await db.query('insert into sesiones (id, usuario_id, expira, ip, dispositivo) values ($1, $2, $3, $4, $5)', [sha(token), u.id, new Date(Date.now() + DURACION_MS), req.ip, disp]);
    await db.query('update usuarios set ultimo_ingreso = now(), intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [u.id]);
    await db.query('delete from sesiones where expira < now()');
    await auditar(db, { ip: req.ip, headers: req.headers, usuario: { id: u.id }, log: req.log }, 'ingreso', { dispositivo: disp });
    reply.setCookie(COOKIE, token, { ...opcionesCookie, maxAge: DURACION_MS / 1000 });
    return { ok: true, compartido: u.compartido };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const t = req.cookies?.[COOKIE];
    if (t) await db.query('delete from sesiones where id = $1', [sha(t)]);
    reply.clearCookie(COOKIE, opcionesCookie);
    return { ok: true };
  });

  app.get('/api/auth/yo', async (req) => {
    const { rows } = await db.query('select id, nombre, sigla from unidades where ($1::boolean or id = any($2)) order by nombre', [req.usuario.todas, req.usuario.unidades]);
    return { usuario: { ...req.usuario, nombreRol: NOMBRE_ROL[req.usuario.rol], unidadesDetalle: rows } };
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
    await db.query('update usuarios set clave_hash = $1, debe_cambiar_clave = false where id = $2', [await hashClave(req.body.nueva), req.usuario.id]);
    const t = req.cookies?.[COOKIE];
    await db.query('delete from sesiones where usuario_id = $1 and id <> $2', [req.usuario.id, sha(t)]);
    await auditar(db, req, 'cambio_clave', {});
    return { ok: true };
  });
}

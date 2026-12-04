import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NOMBRE_ROL, limpiarCedula } from './logic/constantes.js';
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
const RUTAS_CAMBIO_CLAVE = [/^GET \/api\/auth\/yo$/, /^PUT \/api\/auth\/clave$/, /^POST \/api\/auth\/logout$/];

export async function cargarUsuario(db, where, valor) {
  const { rows } = await db.query(
    `select u.id, u.cedula, u.nombre, u.rol, u.compartido, u.debe_cambiar_clave, u.todas_unidades, u.activo,
            coalesce(array_agg(uu.unidad_id order by uu.unidad_id) filter (where uu.unidad_id is not null), '{}') as unidades
       from usuarios u left join usuario_unidades uu on uu.usuario_id = u.id
      where ${where} group by u.id`, [valor]);
  const u = rows[0];
  if (!u) return null;
  return {
    id: u.id, cedula: u.cedula, nombre: u.nombre, rol: u.rol, compartido: u.compartido, activo: u.activo,
    debeCambiar: u.debe_cambiar_clave, todas: u.rol === 'gerencia' || u.todas_unidades, unidades: u.unidades,
  };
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
    const u = await cargarUsuario(db, `u.activo and u.id = (select usuario_id from sesiones where id = $1 and expira > now())`, sha(t));
    req.usuario = u;
  });

  // Protección CSRF (toda escritura lleva la cabecera propia de la app) y rutas que piden sesión
  app.addHook('onRequest', async (req) => {
    const ruta = req.url.split('?')[0];
    if (!ruta.startsWith('/api/')) return;
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers['x-logbook'] !== '1') throw prohibido('Petición rechazada.');
    const publica = ruta === '/api/auth/login' || ruta === '/api/salud';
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
    const texto = req.body.usuario.trim();
    const cedula = /^[\d.\s,-]+$/.test(texto) ? limpiarCedula(texto) : texto.toLowerCase();
    const { rows } = await db.query('select id, clave_hash from usuarios where lower(cedula) = $1 and activo', [cedula]);
    const u = rows[0];
    // Se compara siempre para no revelar por el tiempo de respuesta si el usuario existe
    const ok = await bcrypt.compare(req.body.clave, u?.clave_hash || HASH_FALSO);
    if (!u || !ok) {
      await auditar(db, req, 'ingreso_fallido', { usuario: cedula.slice(0, 20) });
      throw new ErrorHttp(401, 'Usuario o contraseña incorrectos.');
    }
    const token = tokenAleatorio(32);
    await db.query('insert into sesiones (id, usuario_id, expira) values ($1, $2, $3)', [sha(token), u.id, new Date(Date.now() + DURACION_MS)]);
    await db.query('update usuarios set ultimo_ingreso = now() where id = $1', [u.id]);
    await db.query('delete from sesiones where expira < now()');
    await auditar(db, { ...req, usuario: { id: u.id } }, 'ingreso', {});
    reply.setCookie(COOKIE, token, { ...opcionesCookie, maxAge: DURACION_MS / 1000 });
    return { ok: true };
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

  app.put('/api/auth/clave', {
    schema: { body: { type: 'object', required: ['actual', 'nueva'], additionalProperties: false,
      properties: { actual: { type: 'string', maxLength: 200 }, nueva: { type: 'string', minLength: 8, maxLength: 200 } } } },
  }, async (req) => {
    const { rows } = await db.query('select clave_hash from usuarios where id = $1', [req.usuario.id]);
    if (!(await bcrypt.compare(req.body.actual, rows[0].clave_hash))) throw invalido('La contraseña actual no coincide.');
    if (req.body.actual === req.body.nueva) throw invalido('La nueva contraseña debe ser distinta de la actual.');
    if (/^\d+$/.test(req.body.nueva) && req.body.nueva === req.usuario.cedula) throw invalido('La contraseña no puede ser su cédula.');
    await db.query('update usuarios set clave_hash = $1, debe_cambiar_clave = false where id = $2', [await hashClave(req.body.nueva), req.usuario.id]);
    const t = req.cookies?.[COOKIE];
    await db.query('delete from sesiones where usuario_id = $1 and id <> $2', [req.usuario.id, sha(t)]);
    await auditar(db, req, 'cambio_clave', {});
    return { ok: true };
  });
}

// §12 Ingreso sin trabas: enlace de primer ingreso (un solo uso), PIN de 6 dígitos y huella o rostro (WebAuthn) en el celular.
// El PIN y la huella solo sirven en el equipo donde se activaron: van ligados a su cookie, que la página no puede leer.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ErrorHttp, invalido, noEncontrado, prohibido, exigirSuper, hashClave, sha, tokenAleatorio, tipoEquipo, claveLimite, mensajeBloqueado, COOKIE_EQUIPO, olvidarEquipos } from './auth.js';
import { auditar } from './auditoria.js';
import { urlPublica } from './comun.js';
import { HORAS_ENLACE, INTENTOS_PIN, limpiarUsuario, pinValido } from './logic/constantes.js';
import { SUPERADMIN, esSuper } from './logic/permisos.js';

const SQL_ACCESO = `select u.id, u.usuario, u.nombre, u.cedula, u.rol, u.activo, u.compartido, u.bloqueado_hasta, u.suspendido, u.suspendido_hasta, u.dos_pasos, u.totp_secreto,
    u.sesiones_celular, u.sesiones_computador, u.debe_cambiar_clave, r.bloqueado as rol_bloqueado, r.dos_pasos as rol_dos_pasos
  from usuarios u left join roles r on r.codigo = u.rol`;
const equipoActual = (req) => { const e = req.cookies?.[COOKIE_EQUIPO]; return e ? sha(`equipo:${e}`) : null; };
const b64 = (t) => Buffer.from(String(t || ''), 'base64url');

/** Comprueba lo que firmó el celular: reto, origen, dominio y que la persona se identificó (huella, rostro o bloqueo de pantalla). */
export function revisarFirma({ clientDataJSON, authenticatorData, reto, tipo, rpId }) {
  let cd;
  try { cd = JSON.parse(b64(clientDataJSON).toString('utf8')); } catch { return 'Respuesta inválida.'; }
  if (cd.type !== tipo || cd.challenge !== reto) return 'La solicitud venció.';
  let host;
  try { const o = new URL(cd.origin); host = o.hostname; if (o.protocol !== 'https:' && host !== 'localhost') return 'Origen inválido.'; } catch { return 'Origen inválido.'; }
  if (host !== rpId) return 'Origen inválido.';
  const ad = b64(authenticatorData);
  if (ad.length < 37 || !crypto.timingSafeEqual(ad.subarray(0, 32), crypto.createHash('sha256').update(rpId).digest())) return 'Dominio inválido.';
  if ((ad[32] & 0x05) !== 0x05) return 'Falta confirmar con la huella, el rostro o el bloqueo del celular.';
  return null;
}
export function firmaValida({ clavePublica, clientDataJSON, authenticatorData, signature }) {
  try {
    const llave = crypto.createPublicKey({ key: b64(clavePublica), format: 'der', type: 'spki' });
    const datos = Buffer.concat([b64(authenticatorData), crypto.createHash('sha256').update(b64(clientDataJSON)).digest()]);
    return crypto.verify('sha256', datos, llave, b64(signature));
  } catch { return false; }
}

export function rutasAcceso(app, { db, abrirSesion, equipoDe, revisarAcceso, dosPasos, cerrarSesiones }) {
  const usuarioPor = async (where, v) => (await db.query(`${SQL_ACCESO} where ${where}`, [v])).rows[0] || null;
  const rpDe = (req) => new URL(urlPublica(req)).hostname;
  const reqDe = (req, id) => ({ ip: req.ip, headers: req.headers, usuario: { id }, log: req.log });

  // ---------- Enlace o QR de primer ingreso
  app.post('/api/usuarios/:id/enlace', async (req) => {
    exigirSuper(req);
    const u = await usuarioPor('u.id = $1', Number(req.params.id) || 0);
    if (!u || u.rol === SUPERADMIN) throw noEncontrado('Ese usuario no existe.');
    if (!u.activo) throw invalido('El usuario está inactivo.');
    const token = tokenAleatorio(32);
    // Solo sirve el último enlace que se creó
    await db.query('delete from enlaces_acceso where usuario_id = $1 and usado_en is null', [u.id]);
    const { rows: [e] } = await db.query('insert into enlaces_acceso (id, usuario_id, creado_por, vence) values ($1, $2, $3, now() + make_interval(hours => $4)) returning vence', [sha(token), u.id, req.usuario.id, HORAS_ENLACE]);
    await auditar(db, req, 'enlace_creado', { id: u.id, usuario: u.usuario, nombre: u.nombre });
    // Va después de «#»: así el token no llega a los registros del servidor ni se consume con la vista previa de WhatsApp
    return { url: `${urlPublica(req)}/entrar#${token}`, vence: e.vence, usuario: u.usuario, nombre: u.nombre };
  });

  const esquemaToken = { token: { type: 'string', minLength: 20, maxLength: 80 } };
  const limite = { config: { rateLimit: { max: 20, timeWindow: '5 minutes' } } };
  const enlaceVigente = async (token) => (await db.query('select e.id, e.usuario_id from enlaces_acceso e join usuarios u on u.id = e.usuario_id and u.activo where e.id = $1 and e.usado_en is null and e.vence > now()', [sha(token)])).rows[0];
  const VENCIDO = 'Este enlace ya se usó o venció. Pida uno nuevo a su administrador.';

  app.post('/api/auth/enlace/ver', { ...limite, schema: { body: { type: 'object', required: ['token'], additionalProperties: false, properties: esquemaToken } } }, async (req) => {
    const e = await enlaceVigente(req.body.token);
    if (!e) throw new ErrorHttp(410, VENCIDO);
    const u = await usuarioPor('u.id = $1', e.usuario_id);
    return { nombre: u.nombre, usuario: u.usuario };
  });

  app.post('/api/auth/enlace/usar', { ...limite, schema: { body: { type: 'object', required: ['token', 'clave'], additionalProperties: false,
    properties: { ...esquemaToken, clave: { type: 'string', minLength: 8, maxLength: 200 } } } } }, async (req, reply) => {
    const e = await enlaceVigente(req.body.token);
    if (!e) throw new ErrorHttp(410, VENCIDO);
    const u = await usuarioPor('u.id = $1', e.usuario_id);
    await revisarAcceso(req, u);
    const clave = req.body.clave;
    if (clave === u.cedula) throw invalido('La contraseña no puede ser su cédula.');
    if (clave.toLowerCase() === u.usuario.toLowerCase()) throw invalido('La contraseña no puede ser igual al usuario.');
    const hash = await hashClave(clave);
    // Un solo uso, aunque se abra dos veces al tiempo
    const { rowCount } = await db.query('update enlaces_acceso set usado_en = now() where id = $1 and usado_en is null', [e.id]);
    if (!rowCount) throw new ErrorHttp(410, VENCIDO);
    await db.query('update usuarios set clave_hash = $2, debe_cambiar_clave = false, intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [u.id, hash]);
    const { rows } = await db.query('select id from sesiones where usuario_id = $1', [u.id]);
    await cerrarSesiones(rows.map((x) => x.id), 'cerrada_admin');
    await olvidarEquipos(db, u.id);
    await auditar(db, reqDe(req, u.id), 'enlace_usado', {});
    const equipo = equipoDe(req, reply);
    return (await dosPasos(u, equipo)) || abrirSesion(req, reply, u, equipo);
  });

  // ---------- Con qué puede entrar cada cuenta en este celular (solo se ve desde ese mismo equipo)
  app.get('/api/publico/equipo', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const eq = equipoActual(req);
    if (!eq) return { cuentas: [] };
    const { rows } = await db.query(`select u.usuario, u.nombre, p.usuario_id is not null as pin, exists (select 1 from llaves_huella l where l.usuario_id = u.id and l.equipo = $1) as huella
      from usuarios u left join pines p on p.usuario_id = u.id and p.equipo = $1
      where u.activo and u.rol <> 'superadmin' and (p.usuario_id is not null or exists (select 1 from llaves_huella l where l.usuario_id = u.id and l.equipo = $1)) order by u.nombre`, [eq]);
    return { cuentas: rows };
  });

  /** Quién puede activar PIN o huella: cualquiera menos el Superadministrador, desde su celular. */
  function exigirCelular(req) {
    if (esSuper(req.usuario)) throw prohibido('La cuenta del Superadministrador siempre entra con contraseña y código.');
    if (tipoEquipo(req.headers['user-agent']) !== 'celular') throw invalido('El PIN y la huella se activan en el celular.');
  }

  // ---------- PIN
  app.get('/api/auth/rapido', async (req) => {
    const eq = equipoActual(req);
    const { rows: [x] } = await db.query(`select exists (select 1 from pines where usuario_id = $1 and equipo = $2) as pin, exists (select 1 from llaves_huella where usuario_id = $1 and equipo = $2) as huella`, [req.usuario.id, eq]);
    return { ...x, disponible: !esSuper(req.usuario) && tipoEquipo(req.headers['user-agent']) === 'celular' };
  });
  app.put('/api/auth/pin', { schema: { body: { type: 'object', required: ['pin'], additionalProperties: false, properties: { pin: { type: 'string', maxLength: 6 } } } } }, async (req, reply) => {
    exigirCelular(req);
    if (!pinValido(req.body.pin)) throw invalido('El PIN debe tener 6 números y no puede ser fácil de adivinar (111111, 123456…).');
    const eq = equipoDe(req, reply);
    await db.query('insert into pines (usuario_id, equipo, pin_hash) values ($1, $2, $3) on conflict (usuario_id, equipo) do update set pin_hash = excluded.pin_hash, intentos = 0, creado = now()',
      [req.usuario.id, eq, await hashClave(req.body.pin)]);
    await auditar(db, req, 'pin_creado', {});
    return { ok: true };
  });
  app.delete('/api/auth/pin', async (req) => {
    await db.query('delete from pines where usuario_id = $1 and equipo = $2', [req.usuario.id, equipoActual(req)]);
    await auditar(db, req, 'pin_quitado', {});
    return { ok: true };
  });

  async function cuentaDelEquipo(req, login) {
    const eq = equipoActual(req);
    const u = eq && await usuarioPor(`u.activo and u.rol <> 'superadmin' and lower(u.usuario) = $1`, limpiarUsuario(login).slice(0, 40));
    if (!u) return { eq, u: null };
    if (u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) throw new ErrorHttp(423, mensajeBloqueado(u.bloqueado_hasta));
    return { eq, u };
  }
  const SIN_PIN = 'Este celular ya no tiene PIN. Entre con su contraseña.';
  app.post('/api/auth/pin/entrar', { config: { rateLimit: { max: 10, timeWindow: '5 minutes', keyGenerator: claveLimite } }, schema: { body: { type: 'object', required: ['usuario', 'pin'], additionalProperties: false,
    properties: { usuario: { type: 'string', maxLength: 60 }, pin: { type: 'string', maxLength: 6 } } } } }, async (req, reply) => {
    const { eq, u } = await cuentaDelEquipo(req, req.body.usuario);
    // El intento se descuenta antes de comparar: varias peticiones a la vez no ganan intentos de más
    const { rows: [p] } = u ? await db.query('update pines set intentos = intentos + 1 where usuario_id = $1 and equipo = $2 and intentos < $3 returning pin_hash, intentos', [u.id, eq, INTENTOS_PIN]) : { rows: [] };
    if (!p) throw new ErrorHttp(401, SIN_PIN);
    if (!(await bcrypt.compare(req.body.pin, p.pin_hash))) {
      const quedan = INTENTOS_PIN - p.intentos;
      await auditar(db, reqDe(req, u.id), 'ingreso_fallido', { usuario: u.usuario, motivo: 'PIN incorrecto' });
      if (quedan <= 0) {
        await db.query('delete from pines where usuario_id = $1 and equipo = $2', [u.id, eq]);
        await auditar(db, reqDe(req, u.id), 'pin_borrado', { intentos: INTENTOS_PIN });
        throw new ErrorHttp(401, `PIN incorrecto ${INTENTOS_PIN} veces: se borró de este celular. Entre con su contraseña.`);
      }
      throw invalido(`PIN incorrecto. ${quedan === 1 ? 'Le queda 1 intento' : `Le quedan ${quedan} intentos`}.`);
    }
    await db.query('update pines set intentos = 0 where usuario_id = $1 and equipo = $2', [u.id, eq]);
    await revisarAcceso(req, u);
    return (await dosPasos(u, eq)) || abrirSesion(req, reply, u, eq);
  });

  // ---------- Huella o rostro
  async function nuevoReto(usuarioId, equipo, tipo) {
    const reto = tokenAleatorio(32);
    await db.query('delete from retos_huella where expira < now()');
    await db.query(`insert into retos_huella (id, usuario_id, equipo, tipo, expira) values ($1, $2, $3, $4, now() + interval '5 minutes')`, [reto, usuarioId, equipo, tipo]);
    return reto;
  }
  /** Gasta el reto que viene dentro de la respuesta: cada uno sirve una sola vez. */
  async function gastarReto(clientDataJSON, equipo, tipo) {
    let reto = '';
    try { reto = String(JSON.parse(b64(clientDataJSON).toString('utf8')).challenge || ''); } catch { /* respuesta dañada */ }
    const { rows: [r] } = await db.query('delete from retos_huella where id = $1 and equipo = $2 and tipo = $3 and expira > now() returning id, usuario_id', [reto, equipo, tipo]);
    return r || null;
  }
  const texto = (n) => ({ type: 'string', minLength: 1, maxLength: n });

  app.post('/api/auth/huella/preparar', async (req, reply) => {
    exigirCelular(req);
    const eq = equipoDe(req, reply);
    return { reto: await nuevoReto(req.usuario.id, eq, 'crear'), rpId: rpDe(req), usuario: { id: Buffer.from(sha(`logbook:${req.usuario.id}`).slice(0, 32)).toString('base64url'), nombre: req.usuario.usuario, visible: req.usuario.nombre } };
  });
  app.post('/api/auth/huella/crear', { schema: { body: { type: 'object', required: ['id', 'clientDataJSON', 'authenticatorData', 'clavePublica'], additionalProperties: false,
    properties: { id: texto(400), clientDataJSON: texto(4000), authenticatorData: texto(4000), clavePublica: texto(2000) } } } }, async (req) => {
    exigirCelular(req);
    const eq = equipoActual(req), b = req.body;
    const r = await gastarReto(b.clientDataJSON, eq, 'crear');
    if (!r || r.usuario_id !== req.usuario.id) throw invalido('La solicitud venció. Intente de nuevo.');
    const error = revisarFirma({ ...b, reto: r.id, tipo: 'webauthn.create', rpId: rpDe(req) });
    if (error) throw invalido(error);
    try { if (!['ec', 'rsa'].includes(crypto.createPublicKey({ key: b64(b.clavePublica), format: 'der', type: 'spki' }).asymmetricKeyType)) throw new Error(); } catch { throw invalido('Este celular no se puede registrar así. Use el PIN.'); }
    await db.query('delete from llaves_huella where usuario_id = $1 and equipo = $2', [req.usuario.id, eq]);
    const { rowCount } = await db.query('insert into llaves_huella (id, usuario_id, equipo, clave_publica, contador) values ($1, $2, $3, $4, $5) on conflict (id) do nothing',
      [b.id, req.usuario.id, eq, b.clavePublica, b64(b.authenticatorData).readUInt32BE(33)]);
    if (!rowCount) throw invalido('Esa huella ya está registrada.');
    await auditar(db, req, 'huella_creada', {});
    return { ok: true };
  });
  app.delete('/api/auth/huella', async (req) => {
    await db.query('delete from llaves_huella where usuario_id = $1 and equipo = $2', [req.usuario.id, equipoActual(req)]);
    await auditar(db, req, 'huella_quitada', {});
    return { ok: true };
  });

  const limiteHuella = { rateLimit: { max: 20, timeWindow: '5 minutes', keyGenerator: claveLimite } };
  app.post('/api/auth/huella/opciones', { config: limiteHuella, schema: { body: { type: 'object', required: ['usuario'], additionalProperties: false, properties: { usuario: texto(60) } } } }, async (req) => {
    const { eq, u } = await cuentaDelEquipo(req, req.body.usuario);
    const { rows } = u ? await db.query('select id from llaves_huella where usuario_id = $1 and equipo = $2', [u.id, eq]) : { rows: [] };
    if (!rows.length) throw invalido('Este celular no tiene huella activada. Entre con su contraseña.');
    return { reto: await nuevoReto(u.id, eq, 'entrar'), rpId: rpDe(req), llaves: rows.map((x) => x.id) };
  });
  app.post('/api/auth/huella/entrar', { config: { rateLimit: { max: 20, timeWindow: '5 minutes' } }, schema: { body: { type: 'object', required: ['id', 'clientDataJSON', 'authenticatorData', 'signature'], additionalProperties: false,
    properties: { id: texto(400), clientDataJSON: texto(4000), authenticatorData: texto(4000), signature: texto(2000) } } } }, async (req, reply) => {
    const eq = equipoActual(req), b = req.body;
    const r = eq && await gastarReto(b.clientDataJSON, eq, 'entrar');
    const { rows: [l] } = r ? await db.query('select * from llaves_huella where id = $1 and usuario_id = $2 and equipo = $3', [b.id, r.usuario_id, eq]) : { rows: [] };
    const falla = () => new ErrorHttp(401, 'No se pudo confirmar. Intente de nuevo o entre con su contraseña.');
    if (!l || revisarFirma({ ...b, reto: r.id, tipo: 'webauthn.get', rpId: rpDe(req) }) || !firmaValida({ ...b, clavePublica: l.clave_publica })) throw falla();
    const n = b64(b.authenticatorData).readUInt32BE(33);
    if ((n || l.contador) && n <= l.contador) throw falla(); // llave copiada
    const u = await usuarioPor('u.activo and u.id = $1', l.usuario_id);
    if (!u) throw falla();
    if (u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) throw new ErrorHttp(423, mensajeBloqueado(u.bloqueado_hasta));
    await revisarAcceso(req, u);
    await db.query('update llaves_huella set contador = $2 where id = $1', [l.id, n]);
    return (await dosPasos(u, eq)) || abrirSesion(req, reply, u, eq);
  });
}

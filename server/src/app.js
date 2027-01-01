import path from 'node:path';
import fs from 'node:fs';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import fstatic from '@fastify/static';
import { crearPool, migrar } from './db.js';
import { rutasAuth, ErrorHttp, hashClave } from './auth.js';
import { rutasAcceso } from './acceso.js';
import { rutasAuditoria } from './auditoria.js';
import { rutasCatalogo } from './catalogo.js';
import { rutasReportes, leerReporte } from './reportes.js';
import { rutasFotos } from './fotos.js';
import { crearEventos } from './eventos.js';
import { crearNotificador, prepararVapid, resolverAvisos, rutasNotificaciones } from './notificaciones.js';
import { crearTareas } from './tareas.js';
import { crearRevision } from './revision.js';
import { rutasRutinas, vencerRutinas } from './rutinas.js';
import { rutasInformes } from './informes.js';
import { rutasExtras, generarPreventivos, sembrarChequeo } from './extras.js';
import { rutasActivos, prepararActivos } from './activos.js';
import { rutasCronograma, sembrarPlantillas } from './cronograma.js';
import { rutasEmpresa } from './empresa.js';
import { rutasHojas } from './hojas.js';
import { rutasCompras } from './compras.js';
import { rutasBuscar } from './buscar.js';
import { avisarRespaldos, crearRegistroErrores, rutasErrores } from './erroresApp.js';
import { hoyBogota } from './logic/fechas.js';
import { rutasInventario } from './inventario.js';
import { rutasMejoras } from './mejoras.js';
import { rutasUsuarios, sembrarRoles } from './usuarios.js';
import { crearCorreo } from './correo.js';
import { crearCanalWhatsapp } from './whatsapp.js';
import { crearClienteAlfil } from './alfil.js';
import { rutasFormatos } from './formatos.js';
import { veUnidad } from './logic/permisos.js';
import { CATEGORIAS_INICIALES, PRIORIDADES_INICIALES, AJUSTES_POR_DEFECTO, NOMBRE_SISTEMA, limpiarUsuario } from './logic/constantes.js';

/**
 * §13 Qué puede cargar la página: solo lo de Logbook. `wasm-unsafe-eval` y los `blob:` son para el lector de placas, las fotos
 * recién tomadas y los PDF; los estilos en línea son los del color de cada motel.
 */
const CSP = ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "connect-src 'self' data: blob:", "frame-src 'self' blob:", "object-src 'self' blob:", "media-src 'self' blob:", "manifest-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
/** Cámara y micrófono (dictado) solo para Logbook; lo demás, cerrado. */
const PERMISOS_NAVEGADOR = 'camera=(self), microphone=(self), publickey-credentials-get=(self), publickey-credentials-create=(self), fullscreen=(self), clipboard-write=(self), geolocation=(), payment=(), usb=(), serial=(), midi=(), display-capture=()';

/** Datos iniciales: categorías, prioridades, ajustes y el usuario de gerencia. No toca lo que ya existe. */
export async function sembrar(db, log, { usuario, clave }) {
  for (const p of PRIORIDADES_INICIALES) {
    await db.query('insert into prioridades (codigo, nombre, color, horas_objetivo, orden, uso) values ($1,$2,$3,$4,$5,$6) on conflict (codigo) do nothing',
      [p.codigo, p.nombre, p.color, p.horas, p.orden, p.uso]);
  }
  const { rows: [c] } = await db.query('select count(*)::int as n from categorias');
  if (!c.n) for (const [i, x] of CATEGORIAS_INICIALES.entries()) await db.query('insert into categorias (nombre, icono, orden) values ($1, $2, $3)', [x.nombre, x.icono, i + 1]);
  await db.query(`insert into ajustes (clave, valor) values ('general', $1) on conflict (clave) do nothing`, [JSON.stringify(AJUSTES_POR_DEFECTO)]);
  await sembrarChequeo(db);
  await prepararActivos(db);
  await sembrarPlantillas(db);
  await sembrarRoles(db);
  // Instalación nueva: el primer usuario es el Superadministrador (lo administra el ingeniero; ver logbook.sh superadmin)
  const { rows: [u] } = await db.query('select count(*)::int as n from usuarios');
  if (!u.n) {
    const clave0 = clave || Math.random().toString(36).slice(2, 12);
    await db.query(`insert into usuarios (usuario, nombre, rol, clave_hash, todas_unidades, debe_cambiar_clave) values ($1, $2, 'superadmin', $3, true, true)`,
      [limpiarUsuario(usuario || 'admin.sistema'), NOMBRE_SISTEMA, await hashClave(clave0)]);
    if (!clave) log.warn(`Superadministrador creado: ${usuario || 'admin.sistema'} / ${clave0} (debe cambiarla al ingresar).`);
  }
}

export async function crearApp({
  databaseUrl, seguro = false, logger = true, webDir = null, admin = {}, detrasDeProxy = false,
  dirFotos = '/datos/fotos', tareas = true, push = true, vapid = {}, intentosIngreso = 8, whatsapp = {}, alfil: alfilCfg = {},
  dosPasosSuper = true, smtp = {},
} = {}) {
  const app = Fastify({
    logger: logger && { redact: ['req.headers.cookie', 'res.headers["set-cookie"]'], serializers: { req: (r) => ({ method: r.method, url: r.url, ip: r.ip }) } },
    // Detrás del nginx del servidor: nginx reemplaza X-Forwarded-For por la IP real (CF-Connecting-IP de Cloudflare).
    // Sin proxy no se confía en esa cabecera, para que nadie la falsifique.
    trustProxy: detrasDeProxy,
    bodyLimit: 1024 * 1024,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: 'array', allErrors: false } },
  });
  fs.mkdirSync(dirFotos, { recursive: true });
  const db = crearPool(databaseUrl);
  const eventos = crearEventos();
  await migrar(db);
  await sembrar(db, app.log, admin);
  const claves = await prepararVapid(db, vapid);
  const { notificar, agregarCanal } = crearNotificador({ db, eventos, log: app.log, vapid: claves, push });
  const canalWhatsapp = crearCanalWhatsapp({ db, log: app.log, ...whatsapp });
  if (canalWhatsapp) agregarCanal(canalWhatsapp);
  const errores = crearRegistroErrores({ db, log: app.log, notificar });
  const alfil = crearClienteAlfil({ ...alfilCfg, log: app.log });

  app.decorate('db', db);
  app.decorate('eventos', eventos);
  app.decorate('notificar', notificar);
  app.decorate('agregarCanal', agregarCanal);

  await app.register(cookie);
  await app.register(rateLimit, { global: false, hook: 'preHandler', errorResponseBuilder: () => new ErrorHttp(429, 'Demasiados intentos. Espere unos minutos e intente de nuevo.') });
  await app.register(multipart, { limits: { fileSize: 8 * 1024 * 1024, files: 2, fields: 4, parts: 6 } });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', PERMISOS_NAVEGADOR);
    // Un año solo por HTTPS. Sin includeSubDomains: los demás sistemas del dominio deciden lo suyo
    if (seguro) reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (!req.url.startsWith('/api/')) reply.header('Content-Security-Policy', CSP);
    if (req.url.startsWith('/api/') && !reply.getHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
    // El service worker y el manifiesto nunca se guardan en caché: así las actualizaciones llegan enseguida
    if (/^\/(sw\.js|manifest\.webmanifest)(\?|$)/.test(req.url)) reply.header('Cache-Control', 'no-cache');
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err.validation) return reply.code(400).send({ error: 'Datos inválidos: revise los campos enviados.', detalle: err.validation.map((v) => `${v.instancePath || 'cuerpo'} ${v.message}`) });
    if (err instanceof ErrorHttp || (err.statusCode && err.statusCode < 500)) {
      return reply.code(err.statusCode).send({ error: err.statusCode === 413 ? 'El archivo es demasiado grande.' : err.message, ...(err.codigo && { codigo: err.codigo }) });
    }
    req.log.error(err);
    errores.registrar({ origen: 'servidor', mensaje: `${req.method} ${req.routeOptions?.url || ''}: ${err.message}`, pila: err.stack, pantalla: req.routeOptions?.url, usuarioId: req.usuario?.id, ua: req.headers['user-agent'] });
    return reply.code(500).send({ error: 'Ocurrió un error inesperado. Intente de nuevo.' });
  });

  app.get('/api/salud', async () => ({ ok: true }));
  const correo = crearCorreo({ url: smtp.url, de: smtp.de, log: app.log });
  const { cerrarSesiones, abrirSesion, equipoDe, revisarAcceso, dosPasos } = rutasAuth(app, { db, seguro, intentosIngreso, notificar, correo, correoSuper: smtp.superadmin, dosPasosSuper });
  rutasUsuarios(app, { db, eventos, cerrarSesiones });
  rutasAcceso(app, { db, abrirSesion, equipoDe, revisarAcceso, dosPasos, cerrarSesiones });
  rutasAuditoria(app, { db });
  rutasCatalogo(app, { db, eventos, alfil });
  rutasFotos(app, { db, dirFotos });
  const revision = crearRevision({ db, notificar, alfil, leer: leerReporte });
  rutasReportes(app, { db, eventos, notificar, revision });
  rutasNotificaciones(app, { db, vapid: claves });
  rutasInformes(app, { db });
  rutasExtras(app, { db, eventos, notificar });
  rutasRutinas(app, { db, eventos });
  const activos = rutasActivos(app, { db, eventos, dirFotos, notificar });
  const cronograma = rutasCronograma(app, { db, eventos, dirFotos, notificar });
  rutasEmpresa(app, { db, dirFotos });
  rutasFormatos(app, { db, dirFotos });
  const mejoras = rutasMejoras(app, { db, notificar });
  const { avisarVuelta } = rutasCompras(app, { db, eventos, notificar, leerReporte, resolverAvisos });
  const inventario = rutasInventario(app, { db, eventos, dirFotos, notificar, avisarVuelta });
  rutasBuscar(app, { db });
  rutasErrores(app, { db, errores });
  rutasHojas(app, { db, dirFotos });
  app.get('/api/integraciones', async () => ({ whatsapp: !!canalWhatsapp, alfil: !!alfil }));

  // Eventos en vivo: cada quien recibe solo lo de sus unidades y sus propias notificaciones
  app.get('/api/eventos', (req, reply) => {
    const u = req.usuario;
    eventos.abrir(req, reply, (e) => (e.tipo === 'notificacion' ? e.usuarioId === u.id : e.unidadId == null || veUnidad(u, e.unidadId)));
  });

  const programadas = crearTareas({ db, eventos, notificar, revision, log: app.log, dirFotos,
    extras: [
      async () => ({ rutinasNoRealizadas: await vencerRutinas(db, eventos) }),
      async () => ({ preventivos: (await generarPreventivos(db, { eventos })).length }),
      async () => ({ garantias: await activos.avisarGarantias() }),
      () => cronograma.tareasDelCronograma(),
      async () => ({ certificaciones: await mejoras.avisarCertificaciones(), chequeos: await mejoras.avisarChequeos(), ...(await inventario.avisos()) }),
      async () => ({ respaldos: await avisarRespaldos(db, notificar, hoyBogota()) }),
    ] });
  app.decorate('tareas', programadas);
  app.decorate('cronograma', cronograma);
  app.decorate('mejoras', mejoras);
  app.decorate('inventario', inventario);
  if (tareas) programadas.iniciar();
  app.addHook('onClose', async () => { programadas.detener(); await db.end(); });

  // 11. App de Android: el APK, su ficha (versión y fecha) y el Digital Asset Links que confirma que el dominio es de la app
  const dirDescargas = process.env.DESCARGAS_DIR || path.join(path.dirname(dirFotos), 'descargas');
  const DESCARGAS = { 'logbook.apk': 'application/vnd.android.package-archive', 'app.json': 'application/json' };
  app.get('/descargas/:archivo', async (req, reply) => {
    const tipo = DESCARGAS[req.params.archivo];
    const f = tipo && path.join(dirDescargas, req.params.archivo);
    if (!f || !fs.existsSync(f)) return reply.code(404).send({ error: 'No encontrado.' });
    reply.header('Cache-Control', 'no-cache').type(tipo);
    if (req.params.archivo.endsWith('.apk')) reply.header('Content-Disposition', 'attachment; filename="logbook.apk"');
    return reply.send(fs.createReadStream(f));
  });
  app.get('/.well-known/assetlinks.json', async (req, reply) => {
    const f = path.join(dirDescargas, 'assetlinks.json');
    if (!fs.existsSync(f)) return reply.code(404).send([]);
    return reply.header('Cache-Control', 'no-cache').type('application/json').send(fs.readFileSync(f));
  });

  // Compartir una foto hacia Logbook la recibe el service worker; si aún no está activo, se abre el reporte sin la foto
  app.post('/compartir', async (req, reply) => reply.redirect('/reportar', 303));

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || !webDir) return reply.code(404).send({ error: 'No encontrado.' });
    // Un archivo que no existe (/favicon.png, /icono.svg…) responde 404, no la página: si no, el navegador guarda HTML como ícono
    if (/\.[a-z0-9]{2,5}$/i.test(req.url.split('?')[0])) return reply.code(404).type('text/plain').send('No existe.');
    return reply.header('Cache-Control', 'no-cache').type('text/html').sendFile('index.html', { maxAge: 0, immutable: false });
  });
  if (webDir && fs.existsSync(webDir)) {
    // 13.1 Solo lo que lleva huella en el nombre (/assets/…) se guarda para siempre; el resto (íconos, manifiesto, sw.js,
    // logos) se revalida en cada visita, para que un cambio de ícono se vea sin esperar una semana
    await app.register(fstatic, { root: path.resolve(webDir), wildcard: false, index: false, cacheControl: false,
      setHeaders: (res, ruta) => (res.setHeader ? res.setHeader.bind(res) : res.header.bind(res))('Cache-Control', /[\\/]assets[\\/]/.test(ruta) ? 'public, max-age=31536000, immutable' : 'no-cache') });

  }
  return app;
}

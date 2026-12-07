import path from 'node:path';
import fs from 'node:fs';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import fstatic from '@fastify/static';
import { crearPool, migrar } from './db.js';
import { rutasAuth, ErrorHttp, hashClave } from './auth.js';
import { rutasAuditoria } from './auditoria.js';
import { rutasCatalogo } from './catalogo.js';
import { rutasReportes } from './reportes.js';
import { rutasFotos } from './fotos.js';
import { crearEventos } from './eventos.js';
import { crearNotificador, prepararVapid, rutasNotificaciones } from './notificaciones.js';
import { crearTareas } from './tareas.js';
import { rutasInformes } from './informes.js';
import { rutasExtras, generarPreventivos, sembrarChequeo } from './extras.js';
import { rutasActivos, prepararActivos } from './activos.js';
import { rutasCronograma, sembrarPlantillas } from './cronograma.js';
import { rutasEmpresa } from './empresa.js';
import { rutasMejoras } from './mejoras.js';
import { crearCanalWhatsapp } from './whatsapp.js';
import { crearClienteAlfil } from './alfil.js';
import { rutasFormatos } from './formatos.js';
import { veUnidad } from './logic/permisos.js';
import { CATEGORIAS_INICIALES, PRIORIDADES_INICIALES, AJUSTES_POR_DEFECTO, limpiarUsuario } from './logic/constantes.js';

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
  const { rows: [u] } = await db.query('select count(*)::int as n from usuarios');
  if (!u.n) {
    const clave0 = clave || Math.random().toString(36).slice(2, 12);
    await db.query(`insert into usuarios (usuario, nombre, rol, clave_hash, todas_unidades, debe_cambiar_clave) values ($1, 'Gerencia', 'gerencia', $2, true, true)`,
      [limpiarUsuario(usuario || 'gerencia'), await hashClave(clave0)]);
    if (!clave) log.warn(`Usuario inicial creado: ${usuario || 'gerencia'} / ${clave0} (debe cambiarla al ingresar).`);
  }
}

export async function crearApp({
  databaseUrl, seguro = false, logger = true, webDir = null, admin = {}, detrasDeProxy = false,
  dirFotos = '/datos/fotos', tareas = true, push = true, vapid = {}, intentosIngreso = 8, whatsapp = {}, alfil: alfilCfg = {},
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
    if (req.url.startsWith('/api/') && !reply.getHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
    // El service worker y el manifiesto nunca se guardan en caché: así las actualizaciones llegan enseguida
    if (/^\/(sw\.js|manifest\.webmanifest)(\?|$)/.test(req.url)) reply.header('Cache-Control', 'no-cache');
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err.validation) return reply.code(400).send({ error: 'Datos inválidos: revise los campos enviados.', detalle: err.validation.map((v) => `${v.instancePath || 'cuerpo'} ${v.message}`) });
    if (err instanceof ErrorHttp || (err.statusCode && err.statusCode < 500)) {
      return reply.code(err.statusCode).send({ error: err.statusCode === 413 ? 'El archivo es demasiado grande.' : err.message });
    }
    req.log.error(err);
    return reply.code(500).send({ error: 'Ocurrió un error inesperado. Intente de nuevo.' });
  });

  app.get('/api/salud', async () => ({ ok: true }));
  rutasAuth(app, { db, seguro, intentosIngreso });
  rutasAuditoria(app, { db });
  rutasCatalogo(app, { db, eventos, alfil });
  rutasFotos(app, { db, dirFotos });
  rutasReportes(app, { db, eventos, notificar });
  rutasNotificaciones(app, { db, vapid: claves });
  rutasInformes(app, { db });
  rutasExtras(app, { db, eventos, notificar });
  const activos = rutasActivos(app, { db, eventos, dirFotos, notificar });
  const cronograma = rutasCronograma(app, { db, eventos, dirFotos, notificar });
  rutasEmpresa(app, { db, dirFotos });
  rutasFormatos(app, { db, dirFotos });
  const mejoras = rutasMejoras(app, { db, notificar });
  app.get('/api/integraciones', async () => ({ whatsapp: !!canalWhatsapp, alfil: !!alfil }));

  // Eventos en vivo: cada quien recibe solo lo de sus unidades y sus propias notificaciones
  app.get('/api/eventos', (req, reply) => {
    const u = req.usuario;
    eventos.abrir(req, reply, (e) => (e.tipo === 'notificacion' ? e.usuarioId === u.id : e.unidadId == null || veUnidad(u, e.unidadId)));
  });

  const programadas = crearTareas({ db, eventos, notificar, log: app.log, dirFotos,
    extras: [
      async () => ({ preventivos: (await generarPreventivos(db, { eventos, notificar })).length }),
      async () => ({ garantias: await activos.avisarGarantias() }),
      () => cronograma.tareasDelCronograma(),
      async () => ({ certificaciones: await mejoras.avisarCertificaciones(), repuestos: await mejoras.avisarRepuestos(), chequeos: await mejoras.avisarChequeos() }),
    ] });
  app.decorate('tareas', programadas);
  app.decorate('cronograma', cronograma);
  app.decorate('mejoras', mejoras);
  if (tareas) programadas.iniciar();
  app.addHook('onClose', async () => { programadas.detener(); await db.end(); });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || !webDir) return reply.code(404).send({ error: 'No encontrado.' });
    return reply.header('Cache-Control', 'no-cache').type('text/html').sendFile('index.html', { maxAge: 0, immutable: false });
  });
  if (webDir && fs.existsSync(webDir)) {
    await app.register(fstatic, { root: path.resolve(webDir), wildcard: false, index: false, maxAge: '7d', immutable: true });

  }
  return app;
}

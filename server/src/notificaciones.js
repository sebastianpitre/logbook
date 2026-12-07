// Notificaciones: campanita dentro de la app + push de la PWA (Web Push con claves VAPID).
import webpush from 'web-push';
import { invalido } from './auth.js';

/** Claves VAPID: las del .env (las crea logbook.sh instalar); si faltan, se generan una vez y se guardan en la base. */
export async function prepararVapid(db, { publica, privada, contacto }) {
  let claves = publica && privada ? { publicKey: publica, privateKey: privada } : null;
  if (!claves) {
    const { rows } = await db.query(`select valor from ajustes where clave = 'vapid'`);
    claves = rows[0]?.valor || null;
    if (!claves) {
      claves = webpush.generateVAPIDKeys();
      await db.query(`insert into ajustes (clave, valor) values ('vapid', $1) on conflict (clave) do nothing`, [JSON.stringify(claves)]);
      const { rows: r2 } = await db.query(`select valor from ajustes where clave = 'vapid'`);
      claves = r2[0].valor;
    }
  }
  return { publica: claves.publicKey, privada: claves.privateKey, contacto: contacto || 'https://logbook.ocloudev.lat' };
}

export function crearNotificador({ db, eventos, log, vapid, push = true }) {
  const opciones = vapid ? { vapidDetails: { subject: vapid.contacto, publicKey: vapid.publica, privateKey: vapid.privada }, TTL: 6 * 3600 } : null;

  async function enviarPush(usuarioId, datos) {
    if (!push || !opciones) return;
    const { rows } = await db.query('select id, endpoint, p256dh, auth from suscripciones_push where usuario_id = $1', [usuarioId]);
    await Promise.all(rows.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(datos), opciones);
      } catch (e) {
        if ([404, 410].includes(e.statusCode)) await db.query('delete from suscripciones_push where id = $1', [s.id]).catch(() => {});
        else log?.warn?.({ err: e.message, status: e.statusCode }, 'push no enviado');
      }
    }));
  }

  /**
   * Crea la notificación para cada usuario (sin repetir y sin avisarle a quien hizo la acción),
   * la envía en vivo a la campanita y como push al celular.
   */
  async function notificar({ usuarios, excepto = null, reporte, tipo, titulo, texto, enlace = null }) {
    const ids = [...new Set(usuarios.map((u) => (typeof u === 'object' ? u.id : u)))].filter((id) => id && id !== excepto);
    const url = reporte ? `/pendiente/${reporte.id}` : enlace || '/';
    for (const id of ids) {
      const { rows } = await db.query('insert into notificaciones (usuario_id, reporte_id, tipo, titulo, texto, enlace) values ($1, $2, $3, $4, $5, $6) returning id',
        [id, reporte?.id ?? null, tipo, titulo, texto, reporte ? null : enlace]);
      eventos.emitir({ tipo: 'notificacion', usuarioId: id, id: rows[0].id });
      enviarPush(id, { titulo, texto, url, etiqueta: reporte ? `r${reporte.id}-${tipo}` : `${tipo}-${enlace || ''}` })
        .catch((e) => log?.warn?.(e));
      for (const extra of extras) extra({ usuarioId: id, tipo, titulo, texto, url, reporte }).catch((e) => log?.warn?.(e));
    }
    return ids.length;
  }
  /** Otros canales (por ejemplo WhatsApp) se enganchan aquí. */
  const extras = [];
  const agregarCanal = (fn) => extras.push(fn);

  return { notificar, agregarCanal };
}

export function rutasNotificaciones(app, { db, vapid }) {
  app.get('/api/notificaciones', async (req) => {
    const { rows } = await db.query(
      `select n.id, n.reporte_id, n.enlace, n.tipo, n.titulo, n.texto, n.leida, n.creado from notificaciones n
        where n.usuario_id = $1 order by n.id desc limit 60`, [req.usuario.id]);
    const { rows: [c] } = await db.query('select count(*)::int as n from notificaciones where usuario_id = $1 and not leida', [req.usuario.id]);
    return { noLeidas: c.n, filas: rows.map((r) => ({ id: r.id, reporteId: r.reporte_id, enlace: r.enlace, tipo: r.tipo, titulo: r.titulo, texto: r.texto, leida: r.leida, creado: r.creado })) };
  });

  app.post('/api/notificaciones/leer', {
    schema: { body: { type: 'object', additionalProperties: false, properties: { ids: { type: 'array', items: { type: 'integer' }, maxItems: 200 } } } },
  }, async (req) => {
    if (req.body.ids?.length) await db.query('update notificaciones set leida = true where usuario_id = $1 and id = any($2)', [req.usuario.id, req.body.ids]);
    else await db.query('update notificaciones set leida = true where usuario_id = $1 and not leida', [req.usuario.id]);
    return { ok: true };
  });

  app.get('/api/push/clave', async () => ({ clave: vapid?.publica || null }));

  app.post('/api/push/suscribir', {
    schema: { body: { type: 'object', required: ['endpoint', 'keys'], properties: {
      endpoint: { type: 'string', minLength: 10, maxLength: 1000 },
      keys: { type: 'object', required: ['p256dh', 'auth'], properties: { p256dh: { type: 'string', maxLength: 200 }, auth: { type: 'string', maxLength: 100 } } },
    } } },
  }, async (req) => {
    if (!/^https:\/\//.test(req.body.endpoint)) throw invalido('Suscripción inválida.');
    await db.query(`insert into suscripciones_push (usuario_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)
      on conflict (endpoint) do update set usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    [req.usuario.id, req.body.endpoint, req.body.keys.p256dh, req.body.keys.auth]);
    return { ok: true };
  });

  app.post('/api/push/desuscribir', {
    schema: { body: { type: 'object', required: ['endpoint'], properties: { endpoint: { type: 'string', maxLength: 1000 } } } },
  }, async (req) => {
    await db.query('delete from suscripciones_push where endpoint = $1 and usuario_id = $2', [req.body.endpoint, req.usuario.id]);
    return { ok: true };
  });
}

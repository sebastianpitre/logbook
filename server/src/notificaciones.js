// Notificaciones: campanita dentro de la app + push de la PWA (Web Push con claves VAPID).
import webpush from 'web-push';
import { invalido } from './auth.js';
import { entero } from './comun.js';
import { tituloAviso, colorInicial } from './logic/unidades.js';

/** 12.9 Tipos que se ven en la lista de Avisos (lo operativo). Los demás llegan solo al celular. */
export const TIPOS_LISTA = new Set(['muy_urgente', 'asignado', 'vencido', 'sin_asignar', 'terminado', 'reabierto', 'devuelto', 'compromiso',
  'tarea_proxima', 'tarea_vencida', 'tarea_terminada', 'repuesto_bajo', 'herramienta_sin_devolver', 'calibracion', 'usuario_bloqueado', 'error_app', 'respaldo']);
/** Grupos del filtro por tipo. */
export const GRUPOS_AVISO = {
  pendientes: ['muy_urgente', 'asignado', 'vencido', 'sin_asignar', 'terminado', 'reabierto', 'devuelto', 'compromiso'],
  cronograma: ['tarea_proxima', 'tarea_vencida', 'tarea_terminada'],
  inventario: ['repuesto_bajo', 'herramienta_sin_devolver', 'calibracion'],
};

/** Quita el punto doble que quedaba al cerrar una frase con «p. m.» («p. m..»). */
export const limpiarTexto = (t) => (t == null ? t : String(t).replace(/\b([ap])\. m\.\./g, '$1. m.').replace(/\.{2}(?=\s|$)/g, '.'));

/**
 * 12.9.4 Marca como resueltos (y leídos) los avisos cuyo motivo ya pasó: el pendiente se cerró, ya tiene responsable,
 * salió de la espera, ya se verificó… Sin `reporteId` revisa todos (lo corren las tareas programadas).
 */
export async function resolverAvisos(db, reporteId = null) {
  const { rowCount } = await db.query(`update notificaciones n set resuelta = true, leida = true, actualizado = now()
    from reportes r where r.id = n.reporte_id and not n.resuelta and ($1::int is null or r.id = $1)
      and (
        (n.tipo in ('muy_urgente', 'asignado', 'vencido', 'reabierto', 'devuelto', 'sin_asignar', 'compromiso') and r.estado in ('terminado', 'verificado', 'anulado'))
        or (n.tipo in ('sin_asignar', 'devuelto') and r.responsable_id is not null)
        -- Si lo devolvió a disponibles (o se reasignó), deja de ser suyo
        or (n.tipo in ('asignado', 'reabierto') and r.responsable_id is distinct from n.usuario_id)
        -- §9.4 Vencido y sin responsable es un solo aviso, con los dos motivos
        or (n.tipo = 'vencido' and r.responsable_id is null and exists (select 1 from notificaciones o where o.usuario_id = n.usuario_id and o.reporte_id = n.reporte_id and o.tipo = 'sin_asignar' and not o.resuelta))
        or (n.tipo = 'compromiso' and r.estado <> 'en_espera')
        or (n.tipo = 'terminado' and r.estado <> 'terminado')
      )`, [reporteId]);
  let n2 = 0;
  if (reporteId == null) {
    // Mantenimientos del cronograma: el aviso de próximo o vencido se resuelve cuando la tarea se termina
    ({ rowCount: n2 } = await db.query(`update notificaciones n set resuelta = true, leida = true, actualizado = now()
      from tareas_programadas t where not n.resuelta and n.reporte_id is null and n.tipo in ('tarea_proxima', 'tarea_vencida', 'tarea_terminada')
        and n.enlace = '/cronograma/tarea/' || t.id
        and (t.estado in ('terminada', 'verificada', 'cancelada') and (n.tipo <> 'tarea_terminada' or t.estado <> 'terminada'))`));
  }
  return rowCount + n2;
}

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

/** Trabajos asignados a la persona que todavía no ha iniciado. */
export async function sinIniciar(db, usuarioId) {
  const { rows: [r] } = await db.query(`select count(*)::int as n from reportes where responsable_id = $1 and estado in ('asignado', 'reabierto')`, [usuarioId]);
  return r.n;
}

export function crearNotificador({ db, eventos, log, vapid, push = true }) {
  const opciones = vapid ? { vapidDetails: { subject: vapid.contacto, publicKey: vapid.publica, privateKey: vapid.privada }, TTL: 6 * 3600 } : null;

  async function enviarPush(usuarioId, datos) {
    if (!push || !opciones) return;
    const { rows } = await db.query('select id, endpoint, p256dh, auth from suscripciones_push where usuario_id = $1', [usuarioId]);
    if (!rows.length) return;
    datos = { ...datos, insignia: await sinIniciar(db, usuarioId) };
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
   * Crea el aviso para cada usuario (sin repetir y sin avisarle a quien hizo la acción), lo envía en vivo a la campanita
   * y como push al celular. 12.9: en la lista de Avisos solo queda lo operativo (TIPOS_LISTA); lo demás va solo al
   * celular (push y WhatsApp). Un aviso por pendiente y tipo: si ya existe, se actualiza y vuelve a quedar sin leer.
   */
  async function notificar({ usuarios, excepto = null, reporte, tipo, titulo, texto, motivo = null, detalle = null, enlace = null, unidadId = null }) {
    const ids = [...new Set(usuarios.map((u) => (typeof u === 'object' ? u.id : u)))].filter((id) => id && id !== excepto);
    const url = reporte ? `/pendiente/${reporte.id}` : enlace || '/';
    // §2.6 El motel primero: «HOLLYWOOD · Hab. 29 · Fuga en el lavamanos»; el motivo y el código van en la segunda línea
    if (reporte && motivo) {
      titulo = tituloAviso(reporte);
      texto = [motivo, detalle, reporte.codigo].filter(Boolean).join(' · ');
    } else if (unidadId) {
      const { rows: [un] } = await db.query('select nombre from unidades where id = $1', [unidadId]);
      if (un && !titulo.toLowerCase().includes(un.nombre.toLowerCase())) titulo = `${un.nombre.toUpperCase()} · ${titulo}`;
    }
    titulo = limpiarTexto(titulo);
    texto = limpiarTexto(texto);
    const enLista = TIPOS_LISTA.has(tipo);
    for (const id of ids) {
      if (enLista) {
        let fila = null;
        if (reporte) {
          ({ rows: [fila] } = await db.query(`update notificaciones set titulo = $4, texto = $5, leida = false, resuelta = false, actualizado = now(), veces = veces + 1
            where id = (select id from notificaciones where usuario_id = $1 and reporte_id = $2 and tipo = $3 order by id desc limit 1) returning id`, [id, reporte.id, tipo, titulo, texto]));
        } else if (enlace) {
          ({ rows: [fila] } = await db.query(`update notificaciones set titulo = $4, texto = $5, leida = false, resuelta = false, actualizado = now(), veces = veces + 1
            where id = (select id from notificaciones where usuario_id = $1 and reporte_id is null and enlace = $2 and tipo = $3 and not resuelta order by id desc limit 1) returning id`, [id, enlace, tipo, titulo, texto]));
        }
        if (!fila) {
          ({ rows: [fila] } = await db.query('insert into notificaciones (usuario_id, reporte_id, tipo, titulo, texto, enlace, unidad_id) values ($1, $2, $3, $4, $5, $6, $7) returning id',
            [id, reporte?.id ?? null, tipo, titulo, texto, reporte ? null : enlace, reporte?.unidadId ?? unidadId ?? null]));
        }
        eventos.emitir({ tipo: 'notificacion', usuarioId: id, id: fila.id });
      }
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
    const tipos = GRUPOS_AVISO[req.query.grupo] || [...TIPOS_LISTA];
    const unidad = entero(req.query.unidad);
    // 13.4 La lista y el contador salen de la misma consulta: «N sin leer» siempre coincide con lo que se ve. `noLeidas`
    // (la campana) cuenta todo lo de la lista sin filtros; `noLeidasVista`, lo mismo pero con el tipo y la unidad elegidos.
    // §9.5 «activas» es la lista principal; lo que ya se resolvió pasa al Historial
    const vista = { activas: false, historial: true }[req.query.vista] ?? null;
    const { rows } = await db.query(
      `with base as (
         select n.*, (n.tipo = any($2) and ($3::int is null or n.unidad_id = $3)) as en_vista
           from notificaciones n where n.usuario_id = $1 and n.tipo = any($5))
       select b.id, b.reporte_id, b.enlace, b.tipo, b.titulo, b.texto, b.leida, b.resuelta, b.creado, coalesce(b.actualizado, b.creado) as actualizado, b.veces,
          un.nombre as unidad, un.sigla, un.color, b.unidad_id, b.en_vista, (select r.prioridad from reportes r where r.id = b.reporte_id) as prioridad,
          (select count(*)::int from base where not leida and not resuelta) as total_no_leidas,
          (select count(*)::int from base where not leida and not resuelta and en_vista) as vista_no_leidas
        from base b left join unidades un on un.id = b.unidad_id
        where b.en_vista and ($4::boolean is false or not b.leida) and ($6::boolean is null or b.resuelta = $6)
        order by (case when $6::boolean is null then b.leida end), coalesce(b.actualizado, b.creado) desc limit 80`, [req.usuario.id, tipos, unidad, req.query.noLeidas === '1', [...TIPOS_LISTA], vista]);
    let c = rows[0] ? { n: rows[0].total_no_leidas, v: rows[0].vista_no_leidas } : null;
    if (!c) {
      const { rows: [x] } = await db.query(`select count(*) filter (where true)::int as n, count(*) filter (where tipo = any($3) and ($4::int is null or unidad_id = $4))::int as v
        from notificaciones where usuario_id = $1 and not leida and not resuelta and tipo = any($2)`, [req.usuario.id, [...TIPOS_LISTA], tipos, unidad]);
      c = x;
    }
    const { rows: unidades } = await db.query(`select distinct un.id, un.sigla, un.nombre from notificaciones n join unidades un on un.id = n.unidad_id where n.usuario_id = $1 order by un.nombre`, [req.usuario.id]);
    return { noLeidas: c.n, noLeidasVista: c.v, unidades, filas: rows.map((r) => ({ id: r.id, reporteId: r.reporte_id, enlace: r.enlace, tipo: r.tipo, titulo: r.titulo, texto: limpiarTexto(r.texto),
      leida: r.leida, resuelta: r.resuelta, creado: r.creado, actualizado: r.actualizado, veces: r.veces, prioridad: r.prioridad, unidadId: r.unidad_id, unidad: r.unidad, sigla: r.sigla, color: r.color || (r.unidad ? colorInicial(r.unidad) : null) })) };
  });

  // §3.9 Número del ícono de la app: trabajos asignados sin iniciar
  app.get('/api/insignia', async (req) => {
    const [n, { rows: [x] }] = await Promise.all([sinIniciar(db, req.usuario.id),
      db.query('select count(*)::int as n from notificaciones where usuario_id = $1 and not leida and not resuelta and tipo = any($2)', [req.usuario.id, [...TIPOS_LISTA]])]);
    return { n, noLeidas: x.n };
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

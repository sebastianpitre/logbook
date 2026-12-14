// Sección 7 del documento de mejoras: repuestos (7.3), tarifas para venta perdida (7.2), certificaciones de proveedores por vencer (7.4),
// chequeo programado (7.5) y la preferencia de avisos por WhatsApp de cada usuario (7.1).
import { tx } from './db.js';
import { invalido, prohibido, exigirUnidad } from './auth.js';
import { auditar } from './auditoria.js';
import { entero, leerAjustes, usuariosDeUnidad } from './comun.js';
import { formatoFecha, hoyBogota, sumarDias } from './logic/fechas.js';
import { P } from './logic/permisos.js';
import { plural } from './logic/texto.js';
import { telefonoWhatsapp } from './logic/mejoras.js';

export function rutasMejoras(app, { db, notificar }) {
  // ---------- 7.2 Tarifas por hora (solo gerencia): la de la unidad y, si alguna habitación es distinta, la suya
  app.get('/api/tarifas', async (req) => {
    if (!P.tarifas(req.usuario)) throw prohibido();
    const { rows: u } = await db.query('select id, tarifa_hora from unidades order by nombre');
    const { rows: h } = await db.query(`select id, tarifa_hora from ubicaciones where clase = 'habitacion' and tarifa_hora is not null`);
    return { unidades: u.map((x) => ({ id: x.id, tarifaHora: x.tarifa_hora == null ? null : Number(x.tarifa_hora) })),
      ubicaciones: h.map((x) => ({ id: x.id, tarifaHora: Number(x.tarifa_hora) })) };
  });
  const tarifa = { type: ['number', 'null'], minimum: 0, maximum: 1e9 };
  app.put('/api/tarifas', { schema: { body: { type: 'object', additionalProperties: false, properties: {
    unidades: { type: 'array', maxItems: 100, items: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: { type: 'integer' }, tarifaHora: tarifa } } },
    ubicaciones: { type: 'array', maxItems: 2000, items: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: { type: 'integer' }, tarifaHora: tarifa } } } } } } }, async (req) => {
    if (!P.tarifas(req.usuario)) throw prohibido();
    await tx(db, async (c) => {
      for (const x of req.body.unidades || []) await c.query('update unidades set tarifa_hora = $2 where id = $1', [x.id, x.tarifaHora || null]);
      for (const x of req.body.ubicaciones || []) await c.query(`update ubicaciones set tarifa_hora = $2 where id = $1 and clase = 'habitacion'`, [x.id, x.tarifaHora || null]);
    });
    await auditar(db, req, 'tarifas_editadas', { unidades: (req.body.unidades || []).length, habitaciones: (req.body.ubicaciones || []).length });
    return { ok: true };
  });

  // ---------- 7.5 Chequeo programado: habitaciones sin chequeo en los últimos N días
  app.get('/api/chequeos/pendientes', async (req) => {
    const u = req.usuario;
    if (!P.chequeo(u) && !P.resultadosChequeo(u)) throw prohibido();
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    const { chequeoCadaDias } = await leerAjustes(db);
    if (!chequeoCadaDias) return { dias: 0, filas: [] };
    return { dias: chequeoCadaDias, filas: await habitacionesSinChequeo(db, { todas: u.todas, unidades: u.unidades, unidad, dias: chequeoCadaDias }) };
  });

  // ---------- 7.1 Avisos por WhatsApp: cada persona da su número y acepta (no se activa a nadie sin su consentimiento)
  app.put('/api/auth/whatsapp', { schema: { body: { type: 'object', required: ['avisos'], additionalProperties: false, properties: {
    telefono: { type: ['string', 'null'], maxLength: 20 }, avisos: { type: 'boolean' } } } } }, async (req) => {
    if (req.usuario.compartido) throw invalido('Las cuentas compartidas no reciben avisos por WhatsApp.');
    const tel = req.body.telefono ? telefonoWhatsapp(req.body.telefono) : null;
    if (req.body.telefono && !tel) throw invalido('Escriba un celular colombiano de 10 dígitos (ej. 300 123 4567) o el número con indicativo (+57…).');
    if (req.body.avisos && !tel) throw invalido('Para recibir avisos escriba su celular.');
    await db.query('update usuarios set telefono = $2, avisos_whatsapp = $3 where id = $1', [req.usuario.id, tel, !!req.body.avisos && !!tel]);
    await auditar(db, req, 'whatsapp_editado', { avisos: !!req.body.avisos && !!tel });
    return { telefono: tel, avisosWhatsapp: !!req.body.avisos && !!tel };
  });

  // ---------- Avisos diarios (corren con las tareas programadas)
  async function avisarCertificaciones() {
    const hoy = hoyBogota();
    const { rows } = await db.query(`update proveedores set aviso_certificacion_en = certificacion_vence
      where activo and certificacion_vence between $1::date and $2::date and aviso_certificacion_en is distinct from certificacion_vence
      returning id, nombre, certificacion, certificacion_vence`, [hoy, sumarDias(hoy, 30)]);
    if (!rows.length) return 0;
    const { rows: a } = await db.query(`select id from usuarios where activo and not demostracion and rol in ('gerencia','jefe')`);
    for (const p of rows) {
      await notificar({ usuarios: a, tipo: 'certificacion', titulo: `Certificación por vencer: ${p.nombre}`,
        texto: `${p.certificacion || 'Certificación'} vence el ${formatoFecha(p.certificacion_vence)}. Pida la renovación antes de su próximo trabajo.`, enlace: '/configuracion/proveedores' });
    }
    return rows.length;
  }
  async function avisarChequeos() {
    const { chequeoCadaDias } = await leerAjustes(db);
    if (!chequeoCadaDias) return 0;
    const hoy = hoyBogota();
    const { rows: [m] } = await db.query(`select valor from ajustes where clave = 'aviso_chequeo'`);
    if (m?.valor?.fecha === hoy) return 0;
    await db.query(`insert into ajustes (clave, valor) values ('aviso_chequeo', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify({ fecha: hoy })]);
    const filas = await habitacionesSinChequeo(db, { todas: true, unidades: [], dias: chequeoCadaDias });
    const porUnidad = new Map();
    for (const f of filas) porUnidad.set(f.unidadId, [...(porUnidad.get(f.unidadId) || []), f]);
    for (const [unidadId, l] of porUnidad) {
      await notificar({ usuarios: await usuariosDeUnidad(db, unidadId, ['jefe', 'admin']), tipo: 'chequeo_pendiente',
        titulo: `${plural(l.length, 'habitación', 'habitaciones')} sin chequeo · ${l[0].unidad}`,
        texto: `Llevan más de ${chequeoCadaDias} días sin revisar: ${l.slice(0, 12).map((x) => x.ubicacion).join(', ')}${l.length > 12 ? '…' : ''}`, enlace: `/chequeo?pendientes=${unidadId}` });
    }
    return filas.length;
  }
  return { avisarCertificaciones, avisarChequeos };
}

/** Habitaciones activas cuyo último chequeo es de hace más de `dias` días (o nunca), de la más atrasada a la menos. */
export async function habitacionesSinChequeo(db, { todas, unidades, unidad = null, dias }) {
  const { rows } = await db.query(`select ub.id, ub.nombre, ub.unidad_id, un.nombre as unidad, un.sigla, ch.ultimo
      from ubicaciones ub join unidades un on un.id = ub.unidad_id
      left join lateral (select max(creado) as ultimo from chequeos where ubicacion_id = ub.id) ch on true
     where ub.activa and un.activa and ub.clase = 'habitacion' and ($1::boolean or ub.unidad_id = any($2)) and ($3::int is null or ub.unidad_id = $3)
       and (ch.ultimo is null or ch.ultimo < now() - make_interval(days => $4))
     order by ch.ultimo nulls first, un.nombre, ub.orden, ub.nombre`, [todas, unidades, unidad, dias]);
  return rows.map((r) => ({ ubicacionId: r.id, ubicacion: r.nombre, unidadId: r.unidad_id, unidad: r.unidad, sigla: r.sigla, ultimo: r.ultimo,
    dias: r.ultimo ? Math.floor((Date.now() - new Date(r.ultimo).getTime()) / 864e5) : null }));
}

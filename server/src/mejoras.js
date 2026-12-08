// Sección 7 del documento de mejoras: repuestos (7.3), tarifas para venta perdida (7.2), certificaciones de proveedores por vencer (7.4),
// chequeo programado (7.5) y la preferencia de avisos por WhatsApp de cada usuario (7.1).
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad, nombreActor } from './auth.js';
import { auditar } from './auditoria.js';
import { entero, leerAjustes, usuariosDeUnidad } from './comun.js';
import { formatoFecha, hoyBogota, sumarDias } from './logic/fechas.js';
import { P } from './logic/permisos.js';
import { plural } from './logic/texto.js';
import { telefonoWhatsapp } from './logic/mejoras.js';

const mapRepuesto = (r) => ({ id: r.id, nombre: r.nombre, unidadMedida: r.unidad_medida, existencia: Number(r.existencia), minimo: Number(r.minimo),
  valorUnitario: Number(r.valor_unitario), activo: r.activo, bajo: Number(r.minimo) > 0 && Number(r.existencia) <= Number(r.minimo) });

/**
 * Descuenta del inventario lo que cambió entre los materiales anteriores y los nuevos de un pendiente.
 * Se llama dentro de la transacción que guarda los materiales. Devuelve los repuestos que quedaron bajos.
 */
export async function moverInventario(c, { reporteId, usuarioId, antes, despues }) {
  const suma = (l) => { const m = new Map(); for (const x of l) if (x.repuestoId) m.set(x.repuestoId, (m.get(x.repuestoId) || 0) + Number(x.cantidad)); return m; };
  const a = suma(antes), d = suma(despues);
  for (const id of new Set([...a.keys(), ...d.keys()])) {
    const delta = (d.get(id) || 0) - (a.get(id) || 0);
    if (!delta) continue;
    await c.query('update repuestos set existencia = existencia - $2, aviso_minimo_en = case when existencia - $2 > minimo then null else aviso_minimo_en end where id = $1', [id, delta]);
    await c.query('insert into repuesto_movimientos (repuesto_id, cantidad, motivo, reporte_id, usuario_id) values ($1, $2, $3, $4, $5)',
      [id, -delta, delta > 0 ? 'consumo' : 'devolucion', reporteId, usuarioId]);
  }
}

export function rutasMejoras(app, { db, notificar }) {
  // ---------- 7.3 Repuestos (inventario opcional: si no se crea ninguno, nada cambia)
  app.get('/api/repuestos', async (req) => {
    if (!P.materiales(req.usuario) && !P.verRepuestos(req.usuario) && !P.repuestos(req.usuario)) throw prohibido();
    const { rows } = await db.query('select * from repuestos where ($1::boolean or activo) order by activo desc, nombre', [req.query.todos === '1']);
    return rows.map(mapRepuesto);
  });
  const esquemaRepuesto = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 120 }, unidadMedida: { type: 'string', minLength: 1, maxLength: 12 }, minimo: { type: 'number', minimum: 0, maximum: 1e6 },
    valorUnitario: { type: 'number', minimum: 0, maximum: 1e10 }, existencia: { type: 'number', minimum: 0, maximum: 1e7 }, activo: { type: 'boolean' } } };
  app.post('/api/repuestos', { schema: { body: { ...esquemaRepuesto, required: ['nombre'] } } }, async (req) => {
    if (!P.repuestos(req.usuario)) throw prohibido();
    const b = req.body;
    const r = await tx(db, async (c) => {
      const { rows: [x] } = await c.query('insert into repuestos (nombre, unidad_medida, minimo, valor_unitario, existencia) values ($1, $2, $3, $4, $5) returning *',
        [b.nombre.trim(), b.unidadMedida?.trim() || 'und', b.minimo || 0, b.valorUnitario || 0, b.existencia || 0])
        .catch((e) => { if (e.code === '23505') throw invalido(`Ya existe el repuesto «${b.nombre.trim()}».`); throw e; });
      if (x.existencia > 0) await c.query(`insert into repuesto_movimientos (repuesto_id, cantidad, motivo, usuario_id, nombre_actor) values ($1, $2, 'inicial', $3, $4)`,
        [x.id, x.existencia, req.usuario.id, nombreActor(req.usuario)]);
      return x;
    });
    await auditar(db, req, 'repuesto_creado', { id: r.id, nombre: r.nombre, existencia: Number(r.existencia) });
    return mapRepuesto(r);
  });
  app.put('/api/repuestos/:id', { schema: { body: esquemaRepuesto } }, async (req) => {
    if (!P.repuestos(req.usuario)) throw prohibido();
    const b = req.body;
    if ('existencia' in b) throw invalido('La existencia cambia con una entrada o un ajuste.');
    const { rows: [r] } = await db.query(`update repuestos set nombre = coalesce($2, nombre), unidad_medida = coalesce($3, unidad_medida), minimo = coalesce($4, minimo),
      valor_unitario = coalesce($5, valor_unitario), activo = coalesce($6, activo) where id = $1 returning *`,
    [Number(req.params.id) || 0, b.nombre?.trim() ?? null, b.unidadMedida?.trim() ?? null, b.minimo ?? null, b.valorUnitario ?? null, b.activo ?? null])
      .catch((e) => { if (e.code === '23505') throw invalido('Ya existe un repuesto con ese nombre.'); throw e; });
    if (!r) throw noEncontrado();
    await auditar(db, req, 'repuesto_editado', { id: r.id, nombre: r.nombre, cambios: b });
    return mapRepuesto(r);
  });
  // Entrada (compra) o ajuste por conteo físico
  app.post('/api/repuestos/:id/movimientos', { schema: { body: { type: 'object', required: ['tipo', 'cantidad'], additionalProperties: false, properties: {
    tipo: { enum: ['entrada', 'ajuste'] }, cantidad: { type: 'number', minimum: 0, maximum: 1e7 }, valorUnitario: { type: ['number', 'null'], minimum: 0, maximum: 1e10 },
    nota: { type: ['string', 'null'], maxLength: 200 } } } } }, async (req) => {
    if (!P.movimientosRepuestos(req.usuario)) throw prohibido();
    const b = req.body;
    const r = await tx(db, async (c) => {
      const { rows: [x] } = await c.query('select * from repuestos where id = $1 for update', [Number(req.params.id) || 0]);
      if (!x) throw noEncontrado();
      if (b.tipo === 'entrada' && !(b.cantidad > 0)) throw invalido('La cantidad debe ser mayor que cero.');
      const delta = b.tipo === 'entrada' ? b.cantidad : b.cantidad - Number(x.existencia);
      const { rows: [y] } = await c.query(`update repuestos set existencia = existencia + $2, valor_unitario = coalesce($3, valor_unitario),
        aviso_minimo_en = case when existencia + $2 > minimo then null else aviso_minimo_en end where id = $1 returning *`, [x.id, delta, b.valorUnitario ?? null]);
      await c.query('insert into repuesto_movimientos (repuesto_id, cantidad, motivo, usuario_id, nombre_actor) values ($1, $2, $3, $4, $5)',
        [x.id, delta, b.nota?.trim() ? `${b.tipo}: ${b.nota.trim()}` : b.tipo, req.usuario.id, nombreActor(req.usuario)]);
      return y;
    });
    await auditar(db, req, 'repuesto_movimiento', { id: r.id, nombre: r.nombre, tipo: b.tipo, cantidad: b.cantidad, existencia: Number(r.existencia) });
    return mapRepuesto(r);
  });
  app.get('/api/repuestos/:id/movimientos', async (req) => {
    if (!P.verRepuestos(req.usuario) && !P.repuestos(req.usuario)) throw prohibido();
    const { rows } = await db.query(`select m.*, coalesce(m.nombre_actor, u.nombre) as actor, r.codigo as reporte
      from repuesto_movimientos m left join usuarios u on u.id = m.usuario_id left join reportes r on r.id = m.reporte_id
      where m.repuesto_id = $1 order by m.id desc limit 100`, [Number(req.params.id) || 0]);
    return rows.map((m) => ({ id: m.id, cantidad: Number(m.cantidad), motivo: m.motivo, reporteId: m.reporte_id, reporte: m.reporte, actor: m.actor, creado: m.creado }));
  });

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
    const { rows: a } = await db.query(`select id from usuarios where activo and rol in ('gerencia','jefe')`);
    for (const p of rows) {
      await notificar({ usuarios: a, tipo: 'certificacion', titulo: `Certificación por vencer: ${p.nombre}`,
        texto: `${p.certificacion || 'Certificación'} vence el ${formatoFecha(p.certificacion_vence)}. Pida la renovación antes de su próximo trabajo.`, enlace: '/configuracion/proveedores' });
    }
    return rows.length;
  }
  async function avisarRepuestos() {
    const { rows } = await db.query(`update repuestos set aviso_minimo_en = now() where activo and minimo > 0 and existencia <= minimo and aviso_minimo_en is null
      returning nombre, existencia, minimo, unidad_medida`);
    if (!rows.length) return 0;
    const { rows: a } = await db.query(`select id from usuarios where activo and rol in ('gerencia','jefe')`);
    await notificar({ usuarios: a, tipo: 'repuesto_bajo', titulo: rows.length === 1 ? `Repuesto por agotarse: ${rows[0].nombre}` : `${rows.length} repuestos por agotarse`,
      texto: rows.map((r) => `${r.nombre}: quedan ${Number(r.existencia)} ${r.unidad_medida} (mínimo ${Number(r.minimo)})`).join(' · ').slice(0, 300), enlace: '/configuracion/repuestos' });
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
  return { avisarCertificaciones, avisarRepuestos, avisarChequeos };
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

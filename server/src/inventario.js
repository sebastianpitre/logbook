// Inventario de mantenimiento: repuestos estructurados y ligados a los trabajos (12.8) y herramientas (12.7).
// Repuestos: existencia por unidad de negocio (cada motel es una bodega), movimientos tipificados (entrada por compra,
// salida por uso ligada al pendiente o a la tarea y al activo, ajuste por conteo, traslado), costo promedio ponderado,
// reservas para pendientes en espera, kardex, lista de compras e informes de consumo.
// Herramientas: ficha con código HER-0001, entrega y devolución a técnicos, préstamos vencidos, calibración y QR.
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad, nombreActor } from './auth.js';
import { auditar } from './auditoria.js';
import { enviarFoto } from './miniaturas.js';
import { entero, leerAjustes, leerEmpresa, urlPublica, usuariosDeUnidad } from './comun.js';
import { esJpeg, quitarMetadatos } from './logic/jpeg.js';
import { esFechaValida, formatoFecha, hoyBogota, sumarDias, inicioDia, finDia } from './logic/fechas.js';
import { P, veUnidad } from './logic/permisos.js';
import { TIPOS_HERRAMIENTA, ESTADOS_HERRAMIENTA, ESTADOS_DEVOLUCION, CATEGORIAS_REPUESTO, UNIDADES_MEDIDA, TIPOS_MOVIMIENTO, codigoConsecutivo, costoPromedio, diasDesde, cantidadTexto } from './logic/inventario.js';
import { documentoEstandar, pdfEtiquetas, pesos } from './pdf.js';
import { comprasDe, entroRepuesto } from './compras.js';
import { registrarDocumento, quienGenera, nombreArchivo } from './formatos.js';

const num = (v) => (v == null ? null : Number(v));

// ====================================================================================================
// Repuestos: movimientos
// ====================================================================================================

/**
 * Registra un movimiento de un repuesto en una bodega y deja el saldo. `cantidad` con signo: + entra, − sale.
 * Una entrada con costo recalcula el costo promedio ponderado del repuesto. Las salidas usan el costo promedio vigente.
 * Devuelve { saldo, costoUnitario }. Se llama dentro de una transacción.
 */
export async function registrarMovimiento(c, { repuestoId, unidadId, tipo, cantidad, costoUnitario = null, motivo = null, proveedorId = null, factura = null,
  reporteId = null, tareaActivoId = null, tareaId = null, equipoId = null, instalado = false, otraUnidadId = null, usuarioId = null, nombre = null }) {
  const { rows: [r] } = await c.query('select id, nombre, unidad_medida, valor_unitario, minimo from repuestos where id = $1 for update', [repuestoId]);
  if (!r) throw invalido('El repuesto no existe.');
  await c.query('insert into repuesto_existencias (repuesto_id, unidad_id) values ($1, $2) on conflict do nothing', [repuestoId, unidadId]);
  const { rows: [e] } = await c.query('select cantidad from repuesto_existencias where repuesto_id = $1 and unidad_id = $2 for update', [repuestoId, unidadId]);
  const antes = Number(e.cantidad);
  const saldo = Math.round((antes + Number(cantidad)) * 1000) / 1000;
  if (saldo < 0 && tipo !== 'ajuste') {
    const { rows: [u] } = await c.query('select nombre from unidades where id = $1', [unidadId]);
    throw invalido(`Solo hay ${cantidadTexto(antes)} ${r.unidad_medida} de «${r.nombre}» en ${u?.nombre || 'esa bodega'}.`);
  }
  if (saldo < 0) throw invalido('El conteo no puede quedar negativo.');
  let promedio = Number(r.valor_unitario) || 0;
  if (tipo === 'entrada' && cantidad > 0 && costoUnitario != null) {
    const { rows: [t] } = await c.query('select coalesce(sum(cantidad), 0) as total from repuesto_existencias where repuesto_id = $1', [repuestoId]);
    promedio = costoPromedio({ existencia: Number(t.total), promedio, cantidad, costo: costoUnitario });
    await c.query('update repuestos set valor_unitario = $2 where id = $1', [repuestoId, promedio]);
  }
  const costo = tipo === 'entrada' && costoUnitario != null ? Number(costoUnitario) : promedio;
  await c.query(`update repuesto_existencias set cantidad = $3::numeric, aviso_minimo_en = case when $3::numeric > $4::numeric then null else aviso_minimo_en end where repuesto_id = $1 and unidad_id = $2`,
    [repuestoId, unidadId, saldo, Number(r.minimo) || 0]);
  await c.query('update repuestos set existencia = (select coalesce(sum(cantidad), 0) from repuesto_existencias where repuesto_id = $1) where id = $1', [repuestoId]);
  await c.query(`insert into repuesto_movimientos (repuesto_id, unidad_id, tipo, cantidad, costo_unitario, saldo, costo_promedio, motivo, proveedor_id, factura,
      reporte_id, tarea_activo_id, tarea_id, equipo_id, instalado, otra_unidad_id, usuario_id, nombre_actor)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
  [repuestoId, unidadId, tipo, cantidad, costo, saldo, promedio, motivo || tipo, proveedorId, factura, reporteId, tareaActivoId, tareaId, equipoId, !!instalado, otraUnidadId, usuarioId, nombre]);
  return { saldo, costoUnitario: costo };
}

/**
 * Uso de repuestos en un trabajo (12.8.4): compara lo que había registrado con lo nuevo y mueve la diferencia.
 * Lo que aumenta sale de la bodega de la unidad (si alcanza, sin tocar lo reservado para otros pendientes); lo que
 * disminuye vuelve al inventario. Las reservas del mismo pendiente se dan por usadas.
 * antes / despues: [{ repuestoId, cantidad, instalado }].
 */
export async function moverInventario(c, { unidadId, reporteId = null, tareaActivoId = null, tareaId = null, equipoId = null, usuarioId = null, nombre = null, antes = [], despues = [] }) {
  const suma = (l) => { const m = new Map(); for (const x of l) if (x.repuestoId) m.set(x.repuestoId, (m.get(x.repuestoId) || 0) + Number(x.cantidad)); return m; };
  const a = suma(antes), d = suma(despues);
  const instalados = new Set(despues.filter((x) => x.repuestoId && x.instalado).map((x) => x.repuestoId));
  for (const id of new Set([...a.keys(), ...d.keys()])) {
    const delta = Math.round(((d.get(id) || 0) - (a.get(id) || 0)) * 1000) / 1000;
    if (!delta) continue;
    if (delta > 0) {
      const { rows: [x] } = await c.query(`select coalesce((select cantidad from repuesto_existencias where repuesto_id = $1 and unidad_id = $2), 0) as hay,
          coalesce((select sum(cantidad) from repuesto_reservas where repuesto_id = $1 and unidad_id = $2 and liberada is null and ($3::int is null or reporte_id <> $3)), 0) as reservada,
          (select nombre from repuestos where id = $1) as nombre, (select unidad_medida from repuestos where id = $1) as um`, [id, unidadId, reporteId]);
      const libre = Number(x.hay) - Number(x.reservada);
      if (delta > libre) {
        throw invalido(Number(x.reservada) > 0 && Number(x.hay) >= delta
          ? `De «${x.nombre}» quedan ${cantidadTexto(libre)} ${x.um} libres: el resto está reservado para otros pendientes.`
          : `Solo hay ${cantidadTexto(Math.max(0, libre))} ${x.um} de «${x.nombre}» en esta unidad. Registre la entrada o use «Material comprado aparte».`);
      }
    }
    await registrarMovimiento(c, { repuestoId: id, unidadId, tipo: delta > 0 ? 'salida' : 'reverso', cantidad: -delta, motivo: delta > 0 ? 'uso' : 'devolución',
      reporteId, tareaActivoId, tareaId, equipoId, instalado: instalados.has(id), usuarioId, nombre });
    if (reporteId && delta > 0) {
      await c.query(`update repuesto_reservas set liberada = now(), motivo_liberada = 'usada' where reporte_id = $1 and repuesto_id = $2 and liberada is null`, [reporteId, id]);
    }
  }
}

/** Libera las reservas de un pendiente (al verificarlo o anularlo). */
export async function liberarReservas(c, reporteId, motivo) {
  await c.query(`update repuesto_reservas set liberada = now(), motivo_liberada = $2 where reporte_id = $1 and liberada is null`, [reporteId, motivo]);
}

/**
 * Valor unitario de las líneas que vienen del inventario: el costo promedio vigente; si la línea ya estaba registrada
 * con el mismo repuesto, conserva el valor con que se registró. Las líneas «comprado aparte» llevan el valor escrito.
 */
export async function valorarMateriales(c, lista, previos = []) {
  const ids = [...new Set(lista.filter((m) => m.repuestoId).map((m) => m.repuestoId))];
  if (!ids.length) return lista;
  const { rows } = await c.query('select id, nombre, valor_unitario, activo from repuestos where id = any($1)', [ids]);
  const rep = new Map(rows.map((r) => [r.id, r]));
  const previo = new Map(previos.filter((m) => m.repuestoId).map((m) => [m.repuestoId, Number(m.valorUnitario)]));
  return lista.map((m) => {
    if (!m.repuestoId) return m;
    const r = rep.get(m.repuestoId);
    if (!r) return { ...m, repuestoId: null };
    return { ...m, descripcion: r.nombre, valorUnitario: previo.has(m.repuestoId) ? previo.get(m.repuestoId) : Number(r.valor_unitario) || 0 };
  });
}

/** Repuestos usados en un activo (para su hoja de vida, 12.4 y 12.8.8). */
export async function repuestosDeActivo(db, equipoId) {
  const { rows } = await db.query(`select m.*, r.nombre as repuesto, r.unidad_medida, coalesce(m.nombre_actor, u.nombre) as actor, rp.codigo as reporte, t.codigo as tarea
    from repuesto_movimientos m join repuestos r on r.id = m.repuesto_id left join usuarios u on u.id = m.usuario_id
      left join reportes rp on rp.id = m.reporte_id left join tareas_programadas t on t.id = m.tarea_id
    where m.equipo_id = $1 and m.tipo in ('salida', 'reverso') order by m.creado desc`, [equipoId]);
  return rows.map((m) => ({ creado: m.creado, repuesto: m.repuesto, unidadMedida: m.unidad_medida, cantidad: -Number(m.cantidad), costo: -Number(m.cantidad) * Number(m.costo_unitario || 0),
    usuario: m.actor, origen: [m.reporte && `Pendiente ${m.reporte}`, m.tarea && `Tarea ${m.tarea}`, m.instalado && 'instalado como parte del activo'].filter(Boolean).join(' · '),
    // El costo ya está en el costo del pendiente o de la tarea: en la hoja de vida no se suma dos veces
    incluidoEn: m.reporte || m.tarea || null, instalado: m.instalado }));
}

const mapRepuesto = (r, existencias = []) => {
  const ex = existencias.filter((e) => e.repuesto_id === r.id);
  return {
    id: r.id, codigo: r.codigo, nombre: r.nombre, categoria: r.categoria, unidadMedida: r.unidad_medida, marca: r.marca, proveedorId: r.proveedor_id, proveedor: r.proveedor || null,
    foto: r.foto ? `/api/inventario/fotos/${path.basename(r.foto)}` : null, ubicacionBodega: r.ubicacion_bodega, minimo: Number(r.minimo), valorUnitario: Number(r.valor_unitario),
    compatiblesClases: r.compatibles_clases || [], compatiblesActivos: r.compatibles_activos || [], activo: r.activo,
    existencias: Object.fromEntries(ex.map((e) => [e.unidad_id, { cantidad: Number(e.cantidad), reservada: Number(e.reservada || 0) }])),
    existencia: ex.reduce((s, e) => s + Number(e.cantidad), 0),
  };
};

// ====================================================================================================
// Rutas
// ====================================================================================================
export function rutasInventario(app, { db, eventos, dirFotos, notificar, avisarVuelta }) {
  const dirInv = path.join(dirFotos, 'inventario');
  const unidadesDe = (u) => (u.todas ? null : u.unidades);
  // Presentación: los repuestos de la prueba solo los ve y mueve el usuario de prueba, y los reales solo los usuarios reales
  async function exigirMismoMundo(u, repuestoId) {
    const { rows: [x] } = await db.query('select demostracion from repuestos where id = $1', [repuestoId]);
    if (x && x.demostracion !== !!u.demo) throw noEncontrado('El repuesto no existe o fue eliminado.');
  }
  const avisarCambio = (unidadId = null) => eventos.emitir({ tipo: 'inventario', unidadId });

  // ---------- Fotos de repuestos y herramientas
  app.post('/api/inventario/fotos', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (req) => {
    const u = req.usuario;
    if (!P.repuestos(u) && !P.herramientas(u)) throw prohibido();
    if (!req.isMultipart()) throw invalido('Envíe la foto.');
    let buf = null;
    for await (const parte of req.parts()) if (parte.type === 'file') { const b = await parte.toBuffer(); if (parte.fieldname === 'archivo') buf = b; }
    if (!buf || !esJpeg(buf)) throw invalido('La foto debe ser JPEG.');
    await fsp.mkdir(dirInv, { recursive: true });
    const archivo = `inventario/${crypto.randomUUID()}.jpg`;
    await fsp.writeFile(path.join(dirFotos, archivo), quitarMetadatos(buf));
    return { archivo };
  });
  app.get('/api/inventario/fotos/:archivo', async (req, reply) => {
    if (!P.verRepuestos(req.usuario) && !P.materiales(req.usuario) && !P.verHerramientas(req.usuario)) throw prohibido();
    const n = path.basename(String(req.params.archivo));
    if (!/^[0-9a-f-]{36}\.jpg$/.test(n)) throw noEncontrado('La foto no existe.');
    if (req.query.m === '1') return enviarFoto(reply, dirFotos, `inventario/${n}`);
    try { const b = await fsp.readFile(path.join(dirInv, n)); return reply.type('image/jpeg').header('Cache-Control', 'private, max-age=31536000, immutable').send(b); } catch { throw noEncontrado('La foto no existe.'); }
  });
  const fotoValida = (f) => (f == null || f === '' ? null : /^inventario\/[0-9a-f-]{36}\.jpg$/.test(f) ? f : (() => { throw invalido('Foto inválida.'); })());

  // ---------- Repuestos
  const puedeVerRepuestos = (u) => P.verRepuestos(u) || P.repuestos(u) || P.materiales(u) || P.movimientosRepuestos(u);
  app.get('/api/repuestos', async (req) => {
    const u = req.usuario;
    if (!puedeVerRepuestos(u)) throw prohibido();
    const { rows } = await db.query(`select r.*, pv.nombre as proveedor from repuestos r left join proveedores pv on pv.id = r.proveedor_id
      where ($1::boolean or r.activo) and r.demostracion = $2 order by r.activo desc, r.nombre`, [req.query.todos === '1', !!u.demo]);
    const { rows: ex } = await db.query(`select e.repuesto_id, e.unidad_id, e.cantidad,
        coalesce((select sum(s.cantidad) from repuesto_reservas s where s.repuesto_id = e.repuesto_id and s.unidad_id = e.unidad_id and s.liberada is null), 0) as reservada
      from repuesto_existencias e where ($1::int[] is null or e.unidad_id = any($1))`, [unidadesDe(u)]);
    return rows.map((r) => mapRepuesto(r, ex));
  });

  const esquemaRepuesto = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 120 }, categoria: { type: ['string', 'null'], maxLength: 40 }, unidadMedida: { type: 'string', minLength: 1, maxLength: 12 },
    marca: { type: ['string', 'null'], maxLength: 80 }, proveedorId: { type: ['integer', 'null'] }, foto: { type: ['string', 'null'], maxLength: 80 },
    ubicacionBodega: { type: ['string', 'null'], maxLength: 80 }, minimo: { type: 'number', minimum: 0, maximum: 1e6 }, valorUnitario: { type: 'number', minimum: 0, maximum: 1e10 },
    compatiblesClases: { type: 'array', maxItems: 50, items: { type: 'integer' } }, compatiblesActivos: { type: 'array', maxItems: 200, items: { type: 'integer' } },
    activo: { type: 'boolean' },
    // Existencia inicial al crearlo (en una unidad)
    existencia: { type: 'number', minimum: 0, maximum: 1e7 }, unidadId: { type: ['integer', 'null'] } } };
  const t = (v, n = 120) => (v == null ? null : String(v).trim().slice(0, n) || null);

  app.post('/api/repuestos', { schema: { body: { ...esquemaRepuesto, required: ['nombre'] } } }, async (req) => {
    const u = req.usuario;
    if (!P.repuestos(u)) throw prohibido();
    const b = req.body;
    if (b.existencia > 0) { if (!b.unidadId) throw invalido('Elija la unidad donde queda la existencia inicial.'); exigirUnidad(req, b.unidadId); }
    const r = await tx(db, async (c) => {
      const { rows: [x] } = await c.query(`insert into repuestos (nombre, categoria, unidad_medida, marca, proveedor_id, foto, ubicacion_bodega, minimo, valor_unitario,
          compatibles_clases, compatibles_activos, existencia, demostracion) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,$12) returning *`,
      [b.nombre.trim(), t(b.categoria, 40), t(b.unidadMedida, 12) || 'und', t(b.marca, 80), b.proveedorId || null, fotoValida(b.foto), t(b.ubicacionBodega, 80), b.minimo || 0,
        b.valorUnitario || 0, b.compatiblesClases || [], b.compatiblesActivos || [], !!u.demo])
        .catch((e) => { if (e.code === '23505') throw invalido(`Ya existe el repuesto «${b.nombre.trim()}».`); throw e; });
      const { rows: [y] } = await c.query(`update repuestos set codigo = $2 where id = $1 returning *`, [x.id, codigoConsecutivo(u.demo ? 'PRU-REP' : 'REP', x.id)]);
      if (b.existencia > 0) {
        await registrarMovimiento(c, { repuestoId: y.id, unidadId: b.unidadId, tipo: 'inicial', cantidad: b.existencia, costoUnitario: b.valorUnitario || 0,
          motivo: 'existencia inicial', usuarioId: u.id, nombre: nombreActor(u) });
      }
      return y;
    });
    await auditar(db, req, 'repuesto_creado', { id: r.id, codigo: r.codigo, nombre: r.nombre });
    avisarCambio();
    return { id: r.id, codigo: r.codigo };
  });

  app.put('/api/repuestos/:id', { schema: { body: esquemaRepuesto } }, async (req) => {
    if (!P.repuestos(req.usuario)) throw prohibido();
    const b = req.body;
    const has = (k) => Object.hasOwn(b, k);
    await exigirMismoMundo(req.usuario, Number(req.params.id) || 0);
    const { rows: [r0] } = await db.query('select * from repuestos where id = $1', [Number(req.params.id) || 0]);
    if (!r0) throw noEncontrado('El repuesto no existe o fue eliminado.');
    const { rows: [r] } = await db.query(`update repuestos set nombre = $2, categoria = $3, unidad_medida = $4, marca = $5, proveedor_id = $6, foto = $7, ubicacion_bodega = $8,
        minimo = $9, valor_unitario = $10, compatibles_clases = $11, compatibles_activos = $12, activo = $13 where id = $1 returning *`,
    [r0.id, has('nombre') ? b.nombre.trim() : r0.nombre, has('categoria') ? t(b.categoria, 40) : r0.categoria, has('unidadMedida') ? t(b.unidadMedida, 12) || 'und' : r0.unidad_medida,
      has('marca') ? t(b.marca, 80) : r0.marca, has('proveedorId') ? b.proveedorId || null : r0.proveedor_id, has('foto') ? fotoValida(b.foto) : r0.foto,
      has('ubicacionBodega') ? t(b.ubicacionBodega, 80) : r0.ubicacion_bodega, has('minimo') ? b.minimo : r0.minimo,
      // El costo se puede corregir a mano solo si no hay movimientos; después lo lleva el promedio de las compras
      has('valorUnitario') ? b.valorUnitario : r0.valor_unitario, has('compatiblesClases') ? b.compatiblesClases : r0.compatibles_clases,
      has('compatiblesActivos') ? b.compatiblesActivos : r0.compatibles_activos, has('activo') ? b.activo : r0.activo])
      .catch((e) => { if (e.code === '23505') throw invalido('Ya existe un repuesto con ese nombre.'); throw e; });
    await auditar(db, req, 'repuesto_editado', { id: r.id, codigo: r.codigo, cambios: Object.keys(b) });
    avisarCambio();
    return { ok: true };
  });

  // Movimientos manuales: entrada por compra, ajuste por conteo físico (con motivo) y traslado entre bodegas.
  // La salida por uso solo se registra desde un pendiente o una tarea del cronograma (siempre ligada al trabajo y al activo).
  app.post('/api/repuestos/:id/movimientos', { schema: { body: { type: 'object', required: ['tipo', 'unidadId'], additionalProperties: false, properties: {
    tipo: { enum: ['entrada', 'ajuste', 'traslado'] }, unidadId: { type: 'integer' }, cantidad: { type: 'number', minimum: 0, maximum: 1e7 }, conteo: { type: 'number', minimum: 0, maximum: 1e7 },
    costoUnitario: { type: ['number', 'null'], minimum: 0, maximum: 1e10 }, proveedorId: { type: ['integer', 'null'] }, factura: { type: ['string', 'null'], maxLength: 60 },
    motivo: { type: ['string', 'null'], maxLength: 300 }, destinoId: { type: ['integer', 'null'] } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.movimientosRepuestos(u)) throw prohibido();
    const b = req.body;
    const id = Number(req.params.id) || 0;
    exigirUnidad(req, b.unidadId);
    if (b.destinoId) exigirUnidad(req, b.destinoId);
    await exigirMismoMundo(u, id);
    const nombre = nombreActor(u);
    const r = await tx(db, async (c) => {
      if (b.tipo === 'entrada') {
        if (!(b.cantidad > 0)) throw invalido('Escriba la cantidad que entra.');
        if (b.costoUnitario == null) throw invalido('Escriba el costo unitario de la compra.');
        const m = await registrarMovimiento(c, { repuestoId: id, unidadId: b.unidadId, tipo: 'entrada', cantidad: b.cantidad, costoUnitario: b.costoUnitario, proveedorId: b.proveedorId || null,
          factura: t(b.factura, 60), motivo: 'compra', usuarioId: u.id, nombre });
        // §5.6 Lo que estaba esperando este repuesto vuelve solo a «Para hacer», con el repuesto apartado
        return { ...m, vuelven: await entroRepuesto(c, { repuestoId: id, unidadId: b.unidadId, cantidad: b.cantidad, usuarioId: u.id, nombre }) };
      }
      if (b.tipo === 'ajuste') {
        if (b.conteo == null) throw invalido('Escriba lo que contó en la bodega.');
        if (!b.motivo?.trim()) throw invalido('Escriba el motivo del ajuste.');
        const { rows: [e] } = await c.query('select coalesce((select cantidad from repuesto_existencias where repuesto_id = $1 and unidad_id = $2), 0) as hay', [id, b.unidadId]);
        const delta = Math.round((b.conteo - Number(e.hay)) * 1000) / 1000;
        if (!delta) throw invalido('El conteo es igual a la existencia: no hay nada que ajustar.');
        return registrarMovimiento(c, { repuestoId: id, unidadId: b.unidadId, tipo: 'ajuste', cantidad: delta, motivo: b.motivo.trim(), usuarioId: u.id, nombre });
      }
      if (!b.destinoId || b.destinoId === b.unidadId) throw invalido('Elija la unidad de destino.');
      if (!(b.cantidad > 0)) throw invalido('Escriba la cantidad a trasladar.');
      exigirUnidad(req, b.destinoId);
      await registrarMovimiento(c, { repuestoId: id, unidadId: b.unidadId, tipo: 'traslado_salida', cantidad: -b.cantidad, otraUnidadId: b.destinoId, motivo: b.motivo?.trim() || 'traslado', usuarioId: u.id, nombre });
      const m = await registrarMovimiento(c, { repuestoId: id, unidadId: b.destinoId, tipo: 'traslado_entrada', cantidad: b.cantidad, otraUnidadId: b.unidadId, motivo: b.motivo?.trim() || 'traslado', usuarioId: u.id, nombre });
      return { ...m, vuelven: await entroRepuesto(c, { repuestoId: id, unidadId: b.destinoId, cantidad: b.cantidad, usuarioId: u.id, nombre }) };
    });
    await auditar(db, req, 'repuesto_movimiento', { id, tipo: b.tipo, unidadId: b.unidadId, cantidad: b.cantidad ?? b.conteo, destinoId: b.destinoId || null });
    if (r.vuelven?.length) await avisarVuelta(r.vuelven, u.id);
    avisarCambio(b.unidadId);
    return { ok: true, saldo: r.saldo, vuelven: r.vuelven?.length || 0 };
  });

  // Kardex (12.8.6): entradas, salidas, saldo y costo promedio, por bodega o de todas
  app.get('/api/repuestos/:id/kardex', async (req) => {
    const u = req.usuario;
    if (!P.verRepuestos(u) && !P.repuestos(u)) throw prohibido();
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    await exigirMismoMundo(u, Number(req.params.id) || 0);
    const { rows: [r] } = await db.query('select * from repuestos where id = $1', [Number(req.params.id) || 0]);
    if (!r) throw noEncontrado('El repuesto no existe o fue eliminado.');
    const { rows } = await db.query(`select m.*, coalesce(m.nombre_actor, us.nombre) as actor, un.sigla, ou.sigla as otra, rp.codigo as reporte, t.codigo as tarea, e.codigo as activo, pv.nombre as proveedor
      from repuesto_movimientos m left join usuarios us on us.id = m.usuario_id left join unidades un on un.id = m.unidad_id left join unidades ou on ou.id = m.otra_unidad_id
        left join reportes rp on rp.id = m.reporte_id left join tareas_programadas t on t.id = m.tarea_id left join equipos e on e.id = m.equipo_id left join proveedores pv on pv.id = m.proveedor_id
      where m.repuesto_id = $1 and ($2::int is null or m.unidad_id = $2) and ($3::int[] is null or m.unidad_id = any($3)) order by m.creado, m.id`, [r.id, unidad, unidadesDe(u)]);
    // Saldo acumulado de lo que se ve (una bodega o la suma de las visibles)
    let saldo = 0;
    const filas = rows.map((m) => {
      saldo = unidad ? Number(m.saldo) : Math.round((saldo + Number(m.cantidad)) * 1000) / 1000;
      const q = Number(m.cantidad);
      return { id: m.id, fecha: m.creado, tipo: m.tipo, nombreTipo: TIPOS_MOVIMIENTO[m.tipo] || m.tipo, unidad: m.sigla, otraUnidad: m.otra, entrada: q > 0 ? q : 0, salida: q < 0 ? -q : 0,
        saldo, costoUnitario: num(m.costo_unitario), costoPromedio: num(m.costo_promedio), valor: Math.abs(q) * Number(m.costo_unitario || 0),
        detalle: [m.reporte && `Pendiente ${m.reporte}`, m.tarea && `Tarea ${m.tarea}`, m.activo && `Activo ${m.activo}`, m.proveedor, m.factura && `Factura ${m.factura}`,
          m.instalado && 'Instalado en el activo', !['salida', 'reverso', 'entrada'].includes(m.tipo) || m.tipo === 'entrada' ? (m.motivo !== m.tipo && m.motivo !== 'compra' ? m.motivo : null) : null].filter(Boolean).join(' · '),
        reporteId: m.reporte_id, tareaId: m.tarea_id, equipoId: m.equipo_id, actor: m.actor };
    });
    return { repuesto: mapRepuesto(r), filas: filas.reverse(), totales: { entradas: filas.reduce((s, f) => s + f.entrada, 0), salidas: filas.reduce((s, f) => s + f.salida, 0), saldo } };
  });

  // Reservas (12.8.5): un repuesto apartado para un pendiente (normalmente en espera) no se puede usar en otro
  app.get('/api/repuestos/reservas', async (req) => {
    const u = req.usuario;
    if (!puedeVerRepuestos(u)) throw prohibido();
    const reporte = entero(req.query.reporte);
    const { rows } = await db.query(`select s.*, r.nombre, r.codigo, r.unidad_medida, rp.codigo as reporte, rp.titulo, un.sigla, coalesce(us.nombre, '') as usuario
      from repuesto_reservas s join repuestos r on r.id = s.repuesto_id join reportes rp on rp.id = s.reporte_id join unidades un on un.id = s.unidad_id left join usuarios us on us.id = s.usuario_id
      where s.liberada is null and ($1::int is null or s.reporte_id = $1) and ($2::int[] is null or s.unidad_id = any($2)) order by s.creado desc`, [reporte, unidadesDe(u)]);
    return rows.map((s) => ({ id: s.id, repuestoId: s.repuesto_id, repuesto: s.nombre, codigo: s.codigo, unidadMedida: s.unidad_medida, cantidad: Number(s.cantidad),
      reporteId: s.reporte_id, reporte: s.reporte, titulo: s.titulo, unidad: s.sigla, usuario: s.usuario, creado: s.creado }));
  });
  app.post('/api/reportes/:id/reservas', { schema: { body: { type: 'object', required: ['repuestoId', 'cantidad'], additionalProperties: false, properties: {
    repuestoId: { type: 'integer' }, cantidad: { type: 'number', exclusiveMinimum: 0, maximum: 1e6 } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.materiales(u) && !P.movimientosRepuestos(u)) throw prohibido();
    const b = req.body;
    const res = await tx(db, async (c) => {
      const { rows: [rp] } = await c.query('select id, unidad_id, estado, codigo from reportes where id = $1', [Number(req.params.id) || 0]);
      if (!rp) throw noEncontrado('El pendiente no existe o fue eliminado.');
      exigirUnidad(req, rp.unidad_id);
      if (['terminado', 'verificado', 'anulado'].includes(rp.estado)) throw invalido('Ese pendiente ya está cerrado.');
      await exigirMismoMundo(u, b.repuestoId);
      const { rows: [x] } = await c.query(`select r.nombre, r.unidad_medida, coalesce((select cantidad from repuesto_existencias where repuesto_id = r.id and unidad_id = $2), 0) as hay,
          coalesce((select sum(cantidad) from repuesto_reservas where repuesto_id = r.id and unidad_id = $2 and liberada is null), 0) as reservada
        from repuestos r where r.id = $1 for update`, [b.repuestoId, rp.unidad_id]);
      if (!x) throw invalido('El repuesto no existe.');
      const libre = Number(x.hay) - Number(x.reservada);
      if (b.cantidad > libre) throw invalido(`Solo hay ${cantidadTexto(Math.max(0, libre))} ${x.unidad_medida} libres de «${x.nombre}» en esta unidad.`);
      const { rows: [s] } = await c.query('insert into repuesto_reservas (repuesto_id, unidad_id, reporte_id, cantidad, usuario_id) values ($1, $2, $3, $4, $5) returning id',
        [b.repuestoId, rp.unidad_id, rp.id, b.cantidad, u.id]);
      return { id: s.id, rp, x };
    });
    await auditar(db, req, 'repuesto_reservado', { reporte: res.rp.codigo, repuesto: res.x.nombre, cantidad: b.cantidad });
    avisarCambio(res.rp.unidad_id);
    return { id: res.id };
  });
  app.delete('/api/repuestos/reservas/:id', async (req) => {
    const u = req.usuario;
    if (!P.materiales(u) && !P.movimientosRepuestos(u)) throw prohibido();
    const { rows: [s] } = await db.query('select * from repuesto_reservas where id = $1 and liberada is null', [Number(req.params.id) || 0]);
    if (!s) throw noEncontrado('La reserva ya no existe.');
    exigirUnidad(req, s.unidad_id);
    await db.query(`update repuesto_reservas set liberada = now(), motivo_liberada = 'liberada a mano' where id = $1`, [s.id]);
    await auditar(db, req, 'reserva_liberada', { id: s.id });
    avisarCambio(s.unidad_id);
    return { ok: true };
  });

  // Lista de compras (12.8.6): lo que está en el mínimo o por debajo, por bodega, con lo que falta para volver al mínimo
  async function listaCompras(u, unidad) {
    const { rows } = await db.query(`select r.id, r.codigo, r.nombre, r.categoria, r.unidad_medida, r.minimo, r.valor_unitario, r.marca, pv.nombre as proveedor,
        un.id as unidad_id, un.nombre as unidad, un.sigla, coalesce(e.cantidad, 0) as cantidad
      from repuestos r cross join unidades un left join repuesto_existencias e on e.repuesto_id = r.id and e.unidad_id = un.id left join proveedores pv on pv.id = r.proveedor_id
      where r.activo and un.activa and r.demostracion = un.demostracion and r.minimo > 0 and coalesce(e.cantidad, 0) <= r.minimo and ($1::int is null or un.id = $1) and ($2::int[] is null or un.id = any($2))
        and (e.repuesto_id is not null or exists (select 1 from repuesto_movimientos m where m.repuesto_id = r.id and m.unidad_id = un.id))
      order by un.nombre, r.categoria nulls last, r.nombre`, [unidad, unidadesDe(u)]);
    return rows.map((r) => {
      const sugerido = Math.max(Number(r.minimo) * 2 - Number(r.cantidad), Number(r.minimo) - Number(r.cantidad), 1);
      return { id: r.id, codigo: r.codigo, nombre: r.nombre, categoria: r.categoria, unidadMedida: r.unidad_medida, marca: r.marca, proveedor: r.proveedor, unidadId: r.unidad_id,
        unidad: r.unidad, sigla: r.sigla, existencia: Number(r.cantidad), minimo: Number(r.minimo), sugerido, costoEstimado: sugerido * Number(r.valor_unitario) };
    });
  }
  app.get('/api/repuestos/compras', async (req) => {
    if (!P.verRepuestos(req.usuario) && !P.repuestos(req.usuario)) throw prohibido();
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    return listaCompras(req.usuario, unidad);
  });
  app.get('/api/repuestos/compras/pdf', async (req, reply) => {
    const u = req.usuario;
    if (!P.verRepuestos(u) && !P.repuestos(u)) throw prohibido();
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    const filas = await listaCompras(u, unidad);
    const pedidos = await comprasDe(db, { unidad, unidades: unidadesDe(u) });
    const empresa = await leerEmpresa(db, dirFotos);
    const nUnidad = unidad ? filas[0]?.unidad || (await db.query('select nombre from unidades where id = $1', [unidad])).rows[0]?.nombre : 'Todas las unidades';
    const qr = await registrarDocumento(db, req, { tipo: 'compras', titulo: 'Lista de compras de repuestos', unidad: nUnidad });
    const ctx = documentoEstandar({ titulo: 'Lista de compras de repuestos', generadoPor: quienGenera(u), qr,
      cab: { empresa, unidad: nUnidad, titulo: 'Lista de compras de repuestos', codigo: 'FMT-MTO-REP-02', version: '01', fecha: formatoFecha(hoyBogota()) } });
    ctx.pagina();
    ctx.parrafo('Repuestos en la existencia mínima o por debajo. La cantidad sugerida deja la bodega en el doble del mínimo.');
    const w = ctx.ancho;
    ctx.tabla({ columnas: [{ t: 'Unidad', w: 44 }, { t: 'Código', w: 58 }, { t: 'Repuesto', w: w - 44 - 58 - 70 - 52 - 52 - 58 - 70 }, { t: 'Proveedor', w: 70 },
      { t: 'Hay', w: 52, al: 'right' }, { t: 'Mínimo', w: 52, al: 'right' }, { t: 'Comprar', w: 58, al: 'right' }, { t: 'Costo est.', w: 70, al: 'right' }],
    filas: filas.map((r) => [r.sigla, r.codigo, [r.nombre, r.marca].filter(Boolean).join(' · '), r.proveedor || { tenue: 'Sin dato' }, `${cantidadTexto(r.existencia)} ${r.unidadMedida}`,
      cantidadTexto(r.minimo), { fuerte: `${cantidadTexto(r.sugerido)} ${r.unidadMedida}` }, pesos(r.costoEstimado)]),
    total: [null, null, null, null, null, null, 'Total', pesos(filas.reduce((s, r) => s + r.costoEstimado, 0))] });
    if (pedidos.length) {
      ctx.parrafo('Pedidos de pendientes que están en espera por repuesto. Cuando el repuesto llega, el pendiente vuelve a «Para hacer».');
      ctx.tabla({ columnas: [{ t: 'Unidad', w: 44 }, { t: 'Pendiente', w: 64 }, { t: 'Repuesto', w: w - 44 - 64 - 120 - 62 - 70 }, { t: 'Proveedor', w: 120 }, { t: 'Comprar', w: 62, al: 'right' }, { t: 'Para el', w: 70 }],
        filas: pedidos.map((p) => [p.sigla, p.reporte, p.descripcion, p.proveedor || { tenue: 'Sin dato' }, { fuerte: `${cantidadTexto(p.cantidad)} ${p.unidadMedida}` }, p.compromiso ? formatoFecha(p.compromiso) : '']) });
    }
    ctx.firmas([{ titulo: 'Solicitó (jefe de mantenimiento)' }, { titulo: 'Aprobó (compras o gerencia)' }]);
    const pdf = await ctx.cerrar();
    nombreArchivo(reply, `Lista de compras ${nUnidad}.pdf`, { descargar: req.query.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });

  // Informes de consumo (12.8.7): por mes, por motel, por activo, por categoría y los más usados
  app.get('/api/repuestos/informe', async (req) => {
    const u = req.usuario;
    if (!P.verRepuestos(u) && !P.repuestos(u) && !P.informes(u)) throw prohibido();
    const desde = esFechaValida(req.query.desde) ? req.query.desde : sumarDias(hoyBogota(), -365);
    const hasta = esFechaValida(req.query.hasta) ? req.query.hasta : hoyBogota();
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    const { rows } = await db.query(`select m.repuesto_id, r.codigo, r.nombre, coalesce(r.categoria, 'Sin categoría') as categoria, r.unidad_medida, un.nombre as unidad, un.sigla,
        to_char(m.creado at time zone 'America/Bogota', 'YYYY-MM') as mes, e.codigo as activo, e.nombre as activo_nombre, -m.cantidad as cantidad, -m.cantidad * coalesce(m.costo_unitario, 0) as costo
      from repuesto_movimientos m join repuestos r on r.id = m.repuesto_id join unidades un on un.id = m.unidad_id left join equipos e on e.id = m.equipo_id
      where m.tipo in ('salida', 'reverso') and m.creado >= $1 and m.creado < $2 and ($3::int is null or m.unidad_id = $3) and ($4::int[] is null or m.unidad_id = any($4))`,
    [new Date(inicioDia(desde)), new Date(finDia(hasta)), unidad, unidadesDe(u)]);
    const agrupar = (clave, etiqueta = clave) => {
      const m = new Map();
      for (const f of rows) {
        const k = f[clave] || 'Sin activo';
        const x = m.get(k) || { clave: k, nombre: typeof etiqueta === 'function' ? etiqueta(f) : f[etiqueta] || k, cantidad: 0, costo: 0 };
        x.cantidad += Number(f.cantidad); x.costo += Number(f.costo); m.set(k, x);
      }
      return [...m.values()].map((x) => ({ ...x, cantidad: Math.round(x.cantidad * 1000) / 1000, costo: Math.round(x.costo) }));
    };
    return {
      desde, hasta, total: Math.round(rows.reduce((s, f) => s + Number(f.costo), 0)),
      porMes: agrupar('mes').sort((a, b) => a.clave.localeCompare(b.clave)),
      porUnidad: agrupar('sigla', 'unidad').sort((a, b) => b.costo - a.costo),
      porActivo: agrupar('activo', (f) => (f.activo ? `${f.activo} · ${f.activo_nombre}` : 'Sin activo')).sort((a, b) => b.costo - a.costo).slice(0, 20),
      porCategoria: agrupar('categoria').sort((a, b) => b.costo - a.costo),
      masUsados: agrupar('codigo', (f) => `${f.nombre} (${f.unidad_medida})`).sort((a, b) => b.cantidad - a.cantidad).slice(0, 15),
    };
  });

  // ====================================================================================================
  // Herramientas (12.7)
  // ====================================================================================================
  const SQL_HERR = `select h.*, un.nombre as unidad, un.sigla, us.nombre as prestada_a_nombre, rp.codigo as prestada_reporte, tp.codigo as prestada_tarea
    from herramientas h join unidades un on un.id = h.unidad_id left join usuarios us on us.id = h.prestada_a
      left join reportes rp on rp.id = h.prestada_reporte_id left join tareas_programadas tp on tp.id = h.prestada_tarea_id`;
  const mapHerr = (h, u) => ({
    id: h.id, codigo: h.codigo, nombre: h.nombre, tipo: h.tipo, nombreTipo: TIPOS_HERRAMIENTA[h.tipo], marca: h.marca, modelo: h.modelo, serie: h.serie,
    unidadId: h.unidad_id, unidad: h.unidad, sigla: h.sigla, bodega: h.bodega, estado: h.estado, nombreEstado: ESTADOS_HERRAMIENTA[h.estado], fechaCompra: h.fecha_compra,
    valor: u && P.valoresActivo(u) ? num(h.valor) : null, foto: h.foto ? `/api/inventario/fotos/${path.basename(h.foto)}` : null, fotoArchivo: h.foto, notas: h.notas,
    prestadaA: h.prestada_a, prestadaANombre: h.prestada_a_nombre, prestadaDesde: h.prestada_desde, diasPrestada: h.prestada_desde ? diasDesde(h.prestada_desde) : null,
    prestadaReporteId: h.prestada_reporte_id, prestadaReporte: h.prestada_reporte, prestadaTareaId: h.prestada_tarea_id, prestadaTarea: h.prestada_tarea,
    ultimaCalibracion: h.ultima_calibracion, proximaCalibracion: h.proxima_calibracion, creado: h.creado,
  });
  const verH = (u) => { if (!P.verHerramientas(u)) throw prohibido(); };
  const cargarH = async (req, ref) => {
    const porCodigo = !/^\d+$/.test(String(ref));
    const { rows: [h] } = await db.query(`${SQL_HERR} where ${porCodigo ? 'upper(h.codigo) = upper($1)' : 'h.id = $1'}`, [porCodigo ? String(ref) : Number(ref)]);
    if (!h) throw noEncontrado('La herramienta no existe o fue eliminada.');
    exigirUnidad(req, h.unidad_id);
    return h;
  };
  const movH = (c, h, tipo, u, extra = {}) => c.query(`insert into herramienta_movimientos (herramienta_id, tipo, tecnico_id, reporte_id, tarea_id, estado_devolucion, nota, usuario_id, nombre_actor)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [h.id, tipo, extra.tecnicoId || null, extra.reporteId || null, extra.tareaId || null, extra.estadoDevolucion || null, extra.nota || null, u.id, nombreActor(u)]);

  app.get('/api/herramientas', async (req) => {
    const u = req.usuario;
    verH(u);
    const q = req.query;
    const cond = ['($1::int[] is null or h.unidad_id = any($1))'];
    const val = [unidadesDe(u)];
    const add = (sql, v) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };
    if (entero(q.unidad)) add('h.unidad_id = ?', entero(q.unidad));
    if (q.tipo && TIPOS_HERRAMIENTA[q.tipo]) add('h.tipo = ?', q.tipo);
    if (q.estado && ESTADOS_HERRAMIENTA[q.estado]) add('h.estado = ?', q.estado);
    else if (q.estado !== 'todas') cond.push(`h.estado <> 'de_baja'`);
    if (q.vista === 'prestadas') cond.push(`h.estado = 'prestada'`);
    if (q.vista === 'calibracion') cond.push(`h.proxima_calibracion is not null and h.estado <> 'de_baja'`);
    const texto = String(q.q || '').trim().slice(0, 60);
    if (texto) { val.push(`%${texto.replace(/[%_\\]/g, (m) => `\\${m}`)}%`); cond.push(`(h.codigo ilike $${val.length} or h.nombre ilike $${val.length} or coalesce(h.marca, '') ilike $${val.length} or coalesce(h.serie, '') ilike $${val.length})`); }
    const orden = q.vista === 'prestadas' ? 'h.prestada_desde' : q.vista === 'calibracion' ? 'h.proxima_calibracion' : 'h.codigo';
    const { rows } = await db.query(`${SQL_HERR} where ${cond.join(' and ')} order by ${orden} limit 2000`, val);
    const { diasAviso } = { diasAviso: (await leerAjustes(db)).herramientasDiasAviso };
    return { diasAviso, filas: rows.map((h) => mapHerr(h, u)) };
  });

  app.get('/api/herramientas/:ref', async (req) => {
    const u = req.usuario;
    verH(u);
    const h = await cargarH(req, req.params.ref);
    const { rows: movs } = await db.query(`select m.*, t.nombre as tecnico, coalesce(m.nombre_actor, us.nombre) as actor, rp.codigo as reporte, tp.codigo as tarea
      from herramienta_movimientos m left join usuarios t on t.id = m.tecnico_id left join usuarios us on us.id = m.usuario_id
        left join reportes rp on rp.id = m.reporte_id left join tareas_programadas tp on tp.id = m.tarea_id where m.herramienta_id = $1 order by m.creado desc, m.id desc`, [h.id]);
    return { ...mapHerr(h, u), historial: movs.map((m) => ({ id: m.id, tipo: m.tipo, tecnico: m.tecnico, actor: m.actor, reporteId: m.reporte_id, reporte: m.reporte, tareaId: m.tarea_id,
      tarea: m.tarea, estadoDevolucion: m.estado_devolucion, nombreDevolucion: ESTADOS_DEVOLUCION[m.estado_devolucion] || null, nota: m.nota, creado: m.creado })),
    acciones: { editar: P.herramientas(u), prestar: P.prestarHerramientas(u) && h.estado === 'disponible', recibir: P.prestarHerramientas(u) && h.estado === 'prestada',
      baja: P.bajaHerramientas(u) && h.estado !== 'de_baja' && h.estado !== 'prestada', reactivar: P.bajaHerramientas(u) && h.estado === 'de_baja',
      calibrar: P.herramientas(u) && h.estado !== 'de_baja', reparada: P.herramientas(u) && h.estado === 'en_reparacion' } };
  });

  const esquemaH = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 120 }, tipo: { enum: Object.keys(TIPOS_HERRAMIENTA) }, marca: { type: ['string', 'null'], maxLength: 60 },
    modelo: { type: ['string', 'null'], maxLength: 60 }, serie: { type: ['string', 'null'], maxLength: 60 }, unidadId: { type: 'integer' }, bodega: { type: ['string', 'null'], maxLength: 80 },
    fechaCompra: { type: ['string', 'null'], maxLength: 10 }, valor: { type: ['number', 'null'], minimum: 0, maximum: 1e10 }, foto: { type: ['string', 'null'], maxLength: 80 },
    notas: { type: ['string', 'null'], maxLength: 1000 }, ultimaCalibracion: { type: ['string', 'null'], maxLength: 10 }, proximaCalibracion: { type: ['string', 'null'], maxLength: 10 } } };
  const fecha = (v, campo) => { if (v == null || v === '') return null; if (!esFechaValida(v)) throw invalido(`Revise la ${campo}.`); return v; };

  async function crearHerramienta(c, b, u) {
    // Las herramientas de la presentación llevan su propia numeración (PRU-HER-0001) y no gastan números reales
    const { rows: [d] } = await c.query('select demostracion from unidades where id = $1', [b.unidadId]);
    const prefijo = d?.demostracion ? 'PRU-HER' : 'HER';
    const { rows: [n] } = await c.query(`select coalesce(max(nullif(substring(codigo from $1), '')::int), 0) + 1 as n from herramientas`, [`^${prefijo}-0*([0-9]+)$`]);
    const codigo = codigoConsecutivo(prefijo, n.n);
    const { rows: [h] } = await c.query(`insert into herramientas (codigo, nombre, tipo, marca, modelo, serie, unidad_id, bodega, fecha_compra, valor, foto, notas, ultima_calibracion, proxima_calibracion)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`,
    [codigo, b.nombre.trim(), b.tipo || 'manual', t(b.marca, 60), t(b.modelo, 60), t(b.serie, 60), b.unidadId, t(b.bodega, 80), fecha(b.fechaCompra, 'fecha de compra'),
      b.valor ?? null, fotoValida(b.foto), t(b.notas, 1000), fecha(b.ultimaCalibracion, 'fecha de calibración'), fecha(b.proximaCalibracion, 'próxima calibración')]);
    await movH(c, h, 'creada', u, { nota: `Registrada como ${codigo}` });
    return h;
  }

  app.post('/api/herramientas', { schema: { body: { ...esquemaH, required: ['nombre', 'unidadId'] } } }, async (req) => {
    const u = req.usuario;
    if (!P.herramientas(u)) throw prohibido();
    exigirUnidad(req, req.body.unidadId);
    const h = await tx(db, (c) => crearHerramienta(c, req.body, u));
    await auditar(db, req, 'herramienta_creada', { id: h.id, codigo: h.codigo, nombre: h.nombre });
    avisarCambio(h.unidad_id);
    return { id: h.id, codigo: h.codigo };
  });

  app.put('/api/herramientas/:id', { schema: { body: esquemaH } }, async (req) => {
    const u = req.usuario;
    if (!P.herramientas(u)) throw prohibido();
    const h = await cargarH(req, Number(req.params.id) || 0);
    const b = req.body;
    const has = (k) => Object.hasOwn(b, k);
    if (has('unidadId')) exigirUnidad(req, b.unidadId);
    await tx(db, async (c) => {
      await c.query(`update herramientas set nombre = $2, tipo = $3, marca = $4, modelo = $5, serie = $6, unidad_id = $7, bodega = $8, fecha_compra = $9, valor = $10, foto = $11,
          notas = $12, ultima_calibracion = $13, proxima_calibracion = $14, aviso_calibracion_en = case when $14::date is distinct from proxima_calibracion then null else aviso_calibracion_en end,
          actualizado = now() where id = $1`,
      [h.id, has('nombre') ? b.nombre.trim() : h.nombre, has('tipo') ? b.tipo : h.tipo, has('marca') ? t(b.marca, 60) : h.marca, has('modelo') ? t(b.modelo, 60) : h.modelo,
        has('serie') ? t(b.serie, 60) : h.serie, has('unidadId') ? b.unidadId : h.unidad_id, has('bodega') ? t(b.bodega, 80) : h.bodega,
        has('fechaCompra') ? fecha(b.fechaCompra, 'fecha de compra') : h.fecha_compra, has('valor') && P.valoresActivo(u) ? b.valor : h.valor, has('foto') ? fotoValida(b.foto) : h.foto,
        has('notas') ? t(b.notas, 1000) : h.notas, has('ultimaCalibracion') ? fecha(b.ultimaCalibracion, 'fecha de calibración') : h.ultima_calibracion,
        has('proximaCalibracion') ? fecha(b.proximaCalibracion, 'próxima calibración') : h.proxima_calibracion]);
      await movH(c, h, 'editada', u, { nota: has('unidadId') && b.unidadId !== h.unidad_id ? 'Cambió de unidad' : null });
    });
    await auditar(db, req, 'herramienta_editada', { id: h.id, codigo: h.codigo, cambios: Object.keys(b) });
    avisarCambio(h.unidad_id);
    return { ok: true };
  });

  // Entrega a un técnico (12.7.2): quién, cuándo y, si aplica, para qué pendiente o tarea
  app.post('/api/herramientas/:id/entregar', { schema: { body: { type: 'object', required: ['tecnicoId'], additionalProperties: false, properties: {
    tecnicoId: { type: 'integer' }, reporteId: { type: ['integer', 'null'] }, tareaId: { type: ['integer', 'null'] }, nota: { type: ['string', 'null'], maxLength: 300 } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.prestarHerramientas(u)) throw prohibido();
    const h = await cargarH(req, Number(req.params.id) || 0);
    if (h.estado !== 'disponible') throw invalido(`La herramienta está ${ESTADOS_HERRAMIENTA[h.estado].toLowerCase()}: no se puede entregar.`);
    const b = req.body;
    const { rows: [tec] } = await db.query(`select id, nombre from usuarios where id = $1 and activo and rol <> 'superadmin'`, [b.tecnicoId]);
    if (!tec) throw invalido('Elija a quién se entrega.');
    await tx(db, async (c) => {
      await c.query(`update herramientas set estado = 'prestada', prestada_a = $2, prestada_desde = now(), prestada_reporte_id = $3, prestada_tarea_id = $4, aviso_prestamo_en = null, actualizado = now()
        where id = $1`, [h.id, tec.id, b.reporteId || null, b.tareaId || null]);
      await movH(c, h, 'entrega', u, { tecnicoId: tec.id, reporteId: b.reporteId, tareaId: b.tareaId, nota: t(b.nota, 300) });
    });
    await auditar(db, req, 'herramienta_entregada', { codigo: h.codigo, a: tec.nombre });
    avisarCambio(h.unidad_id);
    return { ok: true };
  });

  // Devolución: estado en que vuelve; si vuelve dañada queda «En reparación» (y desde ahí se puede reportar el daño)
  app.post('/api/herramientas/:id/recibir', { schema: { body: { type: 'object', required: ['estadoDevolucion'], additionalProperties: false, properties: {
    estadoDevolucion: { enum: Object.keys(ESTADOS_DEVOLUCION) }, nota: { type: ['string', 'null'], maxLength: 300 } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.prestarHerramientas(u)) throw prohibido();
    const h = await cargarH(req, Number(req.params.id) || 0);
    if (h.estado !== 'prestada') throw invalido('La herramienta no está prestada.');
    const b = req.body;
    if (b.estadoDevolucion !== 'bien' && !b.nota?.trim()) throw invalido('Describa en qué estado vuelve.');
    const estado = b.estadoDevolucion === 'danada' ? 'en_reparacion' : 'disponible';
    await tx(db, async (c) => {
      await c.query(`update herramientas set estado = $2, prestada_a = null, prestada_desde = null, prestada_reporte_id = null, prestada_tarea_id = null, aviso_prestamo_en = null,
        actualizado = now() where id = $1`, [h.id, estado]);
      await movH(c, h, 'devolucion', u, { tecnicoId: h.prestada_a, reporteId: h.prestada_reporte_id, tareaId: h.prestada_tarea_id, estadoDevolucion: b.estadoDevolucion, nota: t(b.nota, 300) });
    });
    await auditar(db, req, 'herramienta_recibida', { codigo: h.codigo, estado: b.estadoDevolucion });
    avisarCambio(h.unidad_id);
    return { ok: true, estado };
  });

  // Cambios de estado: reparada (vuelve a disponible), baja (con motivo) y reactivar
  app.post('/api/herramientas/:id/estado', { schema: { body: { type: 'object', required: ['accion'], additionalProperties: false, properties: {
    accion: { enum: ['reparada', 'reparacion', 'baja', 'reactivar'] }, motivo: { type: ['string', 'null'], maxLength: 300 } } } } }, async (req) => {
    const u = req.usuario;
    const h = await cargarH(req, Number(req.params.id) || 0);
    const { accion, motivo } = req.body;
    const reglas = {
      reparada: [P.herramientas(u), h.estado === 'en_reparacion', 'disponible'],
      reparacion: [P.herramientas(u), h.estado === 'disponible', 'en_reparacion'],
      baja: [P.bajaHerramientas(u), !['de_baja', 'prestada'].includes(h.estado), 'de_baja'],
      reactivar: [P.bajaHerramientas(u), h.estado === 'de_baja', 'disponible'],
    }[accion];
    if (!reglas[0]) throw prohibido();
    if (!reglas[1]) throw invalido('Ese cambio no aplica al estado actual de la herramienta.');
    if (['baja', 'reparacion'].includes(accion) && !motivo?.trim()) throw invalido('Escriba el motivo.');
    await tx(db, async (c) => {
      await c.query('update herramientas set estado = $2, actualizado = now() where id = $1', [h.id, reglas[2]]);
      await movH(c, h, accion, u, { nota: t(motivo, 300) });
    });
    await auditar(db, req, `herramienta_${accion}`, { codigo: h.codigo, motivo: motivo || null });
    avisarCambio(h.unidad_id);
    return { ok: true };
  });

  // Calibración o revisión (12.7.4): fecha en que se hizo y próxima
  app.post('/api/herramientas/:id/calibracion', { schema: { body: { type: 'object', required: ['fecha'], additionalProperties: false, properties: {
    fecha: { type: 'string', maxLength: 10 }, proxima: { type: ['string', 'null'], maxLength: 10 }, nota: { type: ['string', 'null'], maxLength: 300 } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.herramientas(u)) throw prohibido();
    const h = await cargarH(req, Number(req.params.id) || 0);
    const b = req.body;
    const f = fecha(b.fecha, 'fecha de la calibración'), p = fecha(b.proxima, 'próxima calibración');
    if (!f) throw invalido('Escriba la fecha de la calibración.');
    if (p && p <= f) throw invalido('La próxima calibración debe ser posterior.');
    await tx(db, async (c) => {
      await c.query('update herramientas set ultima_calibracion = $2, proxima_calibracion = $3, aviso_calibracion_en = null, actualizado = now() where id = $1', [h.id, f, p]);
      await movH(c, h, 'calibracion', u, { nota: [`Calibrada el ${formatoFecha(f)}`, p && `próxima ${formatoFecha(p)}`, t(b.nota, 200)].filter(Boolean).join(' · ') });
    });
    await auditar(db, req, 'herramienta_calibrada', { codigo: h.codigo, fecha: f, proxima: p });
    avisarCambio(h.unidad_id);
    return { ok: true };
  });

  // Importación desde Excel (12.7.6): la web lee el archivo y envía las filas; primero se revisan, luego se crean
  app.post('/api/herramientas/importar', { schema: { body: { type: 'object', required: ['filas'], additionalProperties: false, properties: {
    filas: { type: 'array', maxItems: 2000, items: { type: 'object' } }, confirmar: { type: 'boolean' } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.herramientas(u)) throw prohibido();
    const { rows: unidades } = await db.query('select id, sigla, nombre from unidades where activa');
    const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
    const tipoDe = (s) => { const n = norm(s); if (!n) return 'manual'; return Object.entries(TIPOS_HERRAMIENTA).find(([k, v]) => norm(v) === n || k === n)?.[0] || null; };
    const errores = [], validas = [];
    req.body.filas.forEach((f0, i) => {
      const f = Object.fromEntries(Object.entries(f0).map(([k, v]) => [norm(k), v]));
      const fila = i + 2;
      const nombre = String(f.nombre ?? f.herramienta ?? f.descripcion ?? '').trim();
      const un = unidades.find((x) => norm(x.sigla) === norm(f.unidad ?? f.motel ?? f.sigla) || norm(x.nombre) === norm(f.unidad ?? f.motel));
      const tipo = tipoDe(f.tipo);
      const v = f.valor ?? f['valor de compra'];
      const fc = f['fecha de compra'] ?? f.compra;
      const pc = f['proxima calibracion'] ?? f.calibracion;
      const fechaTexto = (x) => (x == null || x === '' ? null : /^\d{4}-\d{2}-\d{2}$/.test(String(x)) ? String(x) : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.test(String(x)) ? String(x).replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (m, d, mm, a) => `${a}-${mm.padStart(2, '0')}-${d.padStart(2, '0')}`) : 'x');
      const fcN = fechaTexto(fc), pcN = fechaTexto(pc);
      if (nombre.length < 2) errores.push({ fila, error: 'Falta el nombre.' });
      else if (!un) errores.push({ fila, error: 'La unidad no existe (use la sigla, por ejemplo ALD).' });
      else if (!tipo) errores.push({ fila, error: 'Tipo desconocido: use Manual, Eléctrica, Medición o Seguridad.' });
      else if (v != null && v !== '' && !(Number(String(v).replace(/[$.\s]/g, '').replace(',', '.')) >= 0)) errores.push({ fila, error: 'Revise el valor.' });
      else if ((fcN && !esFechaValida(fcN)) || (pcN && !esFechaValida(pcN))) errores.push({ fila, error: 'Revise las fechas (dd/mm/aaaa).' });
      else if (!un || !veUnidad(u, un.id)) errores.push({ fila, error: 'No tiene acceso a esa unidad.' });
      else validas.push({ nombre: nombre.slice(0, 120), tipo, marca: f.marca || null, modelo: f.modelo || null, serie: f.serie ?? f.serial ?? null, unidadId: un.id, bodega: f.bodega || null,
        fechaCompra: fcN, valor: v == null || v === '' ? null : Number(String(v).replace(/[$.\s]/g, '').replace(',', '.')), proximaCalibracion: pcN, notas: f.notas || null });
    });
    if (!req.body.confirmar || errores.length) return { validas: validas.length, errores };
    await tx(db, async (c) => { for (const b of validas) await crearHerramienta(c, b, u); });
    await auditar(db, req, 'herramientas_importadas', { cantidad: validas.length });
    avisarCambio();
    return { creadas: validas.length, errores: [] };
  });

  // Etiquetas QR (12.7.5): el mismo diseño de las de activos; al escanearlas se abre la ficha
  app.get('/api/herramientas/etiquetas/pdf', async (req, reply) => {
    const u = req.usuario;
    verH(u);
    const ids = String(req.query.ids || '').split(',').map(Number).filter((x) => x > 0).slice(0, 500);
    const unidad = entero(req.query.unidad);
    const { rows } = await db.query(`${SQL_HERR} where h.estado <> 'de_baja' and ($1::int[] is null or h.unidad_id = any($1)) and ($2::int is null or h.unidad_id = $2)
      and (cardinality($3::int[]) = 0 or h.id = any($3)) order by h.codigo`, [unidadesDe(u), unidad, ids]);
    const empresa = await leerEmpresa(db, dirFotos);
    const base = urlPublica(req);
    const tam = String(req.query.tam || '5x3').split('x').map(Number);
    const pdf = await pdfEtiquetas({ activos: rows.map((h) => ({ codigo: h.codigo, nombre: h.nombre, clase: TIPOS_HERRAMIENTA[h.tipo], unidad: h.unidad, color: empresa.colores[h.unidad], ubicacion: h.bodega || '' })),
      url: (codigo) => `${base}/herramienta/${encodeURIComponent(codigo)}`, ancho: tam[0] || 5, alto: tam[1] || 3, logo: empresa.logo, empresa: empresa.nombreCorto });
    nombreArchivo(reply, 'Etiquetas de herramientas.pdf', { descargar: req.query.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });

  // Inventario de herramientas en PDF (12.7.6, estándar 12.6)
  app.get('/api/herramientas/lista/pdf', async (req, reply) => {
    const u = req.usuario;
    verH(u);
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    const prestadas = req.query.vista === 'prestadas';
    const { rows } = await db.query(`${SQL_HERR} where ($1::int[] is null or h.unidad_id = any($1)) and ($2::int is null or h.unidad_id = $2) and h.estado <> 'de_baja'
      and ($3::boolean is false or h.estado = 'prestada') order by h.unidad_id, h.codigo`, [unidadesDe(u), unidad, prestadas]);
    const empresa = await leerEmpresa(db, dirFotos);
    const nUnidad = unidad ? rows[0]?.unidad || '' : 'Todas las unidades';
    const titulo = prestadas ? 'Herramientas prestadas' : 'Inventario de herramientas';
    const qr = await registrarDocumento(db, req, { tipo: 'herramientas', titulo, unidad: nUnidad });
    const ctx = documentoEstandar({ titulo, generadoPor: quienGenera(u), qr, horizontal: true,
      cab: { empresa, unidad: nUnidad, titulo, codigo: 'FMT-MTO-HER-01', version: '01', fecha: formatoFecha(hoyBogota()) } });
    ctx.pagina();
    const w = ctx.ancho;
    ctx.tabla({ columnas: [{ t: 'Código', w: 62 }, { t: 'Herramienta', w: w - 62 - 64 - 120 - 110 - 44 - 92 - 150 }, { t: 'Tipo', w: 64 }, { t: 'Marca y modelo', w: 120 }, { t: 'Serie', w: 110 },
      { t: 'Unidad', w: 44 }, { t: 'Estado', w: 92 }, { t: prestadas ? 'En poder de' : 'Prestada a / calibración', w: 150 }],
    filas: rows.map((h) => [h.codigo, h.nombre, TIPOS_HERRAMIENTA[h.tipo], [h.marca, h.modelo].filter(Boolean).join(' ') || { tenue: 'Sin dato' }, h.serie || { tenue: 'Sin dato' }, h.sigla,
      { pastilla: ESTADOS_HERRAMIENTA[h.estado], clave: h.estado === 'de_baja' ? 'de_baja' : h.estado },
      h.estado === 'prestada' ? `${h.prestada_a_nombre} · ${diasDesde(h.prestada_desde)} días` : h.proxima_calibracion ? `Calibrar el ${formatoFecha(h.proxima_calibracion)}` : '']) });
    ctx.parrafo(`${rows.length} herramientas · ${rows.filter((h) => h.estado === 'prestada').length} prestadas · ${rows.filter((h) => h.estado === 'en_reparacion').length} en reparación`, { tam: 8 });
    ctx.firmas([{ titulo: 'Revisó (jefe de mantenimiento)' }, { titulo: 'Aprobó (administración)' }]);
    const pdf = await ctx.cerrar();
    nombreArchivo(reply, `${titulo} ${nUnidad}.pdf`, { descargar: req.query.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });

  // ---------- Avisos diarios: repuestos en el mínimo (por bodega), herramientas sin devolver y calibraciones próximas
  async function avisos() {
    const r = { repuestos: 0, herramientas: 0, calibraciones: 0 };
    const { rows: bajos } = await db.query(`update repuesto_existencias e set aviso_minimo_en = now() from repuestos r
      where r.id = e.repuesto_id and r.activo and r.minimo > 0 and e.cantidad <= r.minimo and e.aviso_minimo_en is null
      returning e.unidad_id, r.nombre, e.cantidad, r.minimo, r.unidad_medida`);
    for (const unidadId of new Set(bajos.map((b) => b.unidad_id))) {
      const l = bajos.filter((b) => b.unidad_id === unidadId);
      await notificar({ usuarios: await usuariosDeUnidad(db, unidadId, ['jefe', 'gerencia', 'contabilidad']), tipo: 'repuesto_bajo', unidadId,
        titulo: l.length === 1 ? `Repuesto en el mínimo: ${l[0].nombre}` : `${l.length} repuestos en el mínimo`,
        texto: l.map((x) => `${x.nombre}: quedan ${cantidadTexto(x.cantidad)} ${x.unidad_medida} (mínimo ${cantidadTexto(x.minimo)})`).join(' · ').slice(0, 300), enlace: `/repuestos?vista=compras&unidad=${unidadId}` });
      r.repuestos += l.length;
    }
    const aj = await leerAjustes(db);
    const hoy = hoyBogota();
    const { rows: largas } = await db.query(`update herramientas h set aviso_prestamo_en = $2 where h.estado = 'prestada' and h.prestada_desde < now() - make_interval(days => $1)
      and (h.aviso_prestamo_en is null or h.aviso_prestamo_en < $2) returning h.id, h.codigo, h.nombre, h.unidad_id, h.prestada_a, h.prestada_desde,
        (select nombre from usuarios where id = h.prestada_a) as tecnico`, [aj.herramientasDiasAviso, hoy]);
    for (const h of largas) {
      const dias = diasDesde(h.prestada_desde);
      await notificar({ usuarios: [...await usuariosDeUnidad(db, h.unidad_id, ['jefe']), h.prestada_a], tipo: 'herramienta_sin_devolver', unidadId: h.unidad_id,
        titulo: `Herramienta sin devolver: ${h.codigo}`, texto: `${h.nombre} lleva ${dias} días en poder de ${h.tecnico}.`, enlace: `/herramienta/${h.codigo}` });
      r.herramientas += 1;
    }
    const { rows: cal } = await db.query(`update herramientas set aviso_calibracion_en = $1 where estado <> 'de_baja' and proxima_calibracion is not null
      and proxima_calibracion <= $2::date and aviso_calibracion_en is null returning id, codigo, nombre, unidad_id, proxima_calibracion`, [hoy, sumarDias(hoy, aj.calibracionDiasAviso)]);
    for (const h of cal) {
      await notificar({ usuarios: await usuariosDeUnidad(db, h.unidad_id, ['jefe', 'hseq']), tipo: 'calibracion', unidadId: h.unidad_id,
        titulo: `Calibración ${h.proxima_calibracion < hoy ? 'vencida' : 'próxima'}: ${h.codigo}`, texto: `${h.nombre} · ${h.proxima_calibracion < hoy ? 'venció' : 'vence'} el ${formatoFecha(h.proxima_calibracion)}.`, enlace: `/herramienta/${h.codigo}` });
      r.calibraciones += 1;
    }
    return r;
  }

  return { avisos };
}

export { CATEGORIAS_REPUESTO, UNIDADES_MEDIDA };

// §5.6 Lista de compras: lo que pide un pendiente «En espera por repuesto». Cada pedido es una fila ligada al pendiente;
// cuando el repuesto llega (entrada a la bodega o «Ya llegó»), el pendiente vuelve solo a «Para hacer».
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad, nombreActor } from './auth.js';
import { auditar } from './auditoria.js';
import { entero, PERMISO_SQL, UNIDAD_SQL } from './comun.js';
import { P } from './logic/permisos.js';

const num = Number;
const SQL = `select s.*, un.nombre as unidad, un.sigla, rp.codigo as reporte, rp.titulo, rp.estado as reporte_estado, ub.nombre as ubicacion, ub.clase as ubicacion_clase,
    r.codigo as repuesto_codigo, r.unidad_medida as um, r.valor_unitario, pv.nombre as proveedor, pv.telefono as proveedor_telefono, coalesce(s.nombre_actor, us.nombre) as pidio
  from compras_pedidas s join unidades un on un.id = s.unidad_id join reportes rp on rp.id = s.reporte_id join ubicaciones ub on ub.id = rp.ubicacion_id
    left join repuestos r on r.id = s.repuesto_id left join proveedores pv on pv.id = coalesce(s.proveedor_id, r.proveedor_id) left join usuarios us on us.id = s.usuario_id`;
const mapCompra = (s) => ({ id: s.id, unidadId: s.unidad_id, unidad: s.unidad, sigla: s.sigla, reporteId: s.reporte_id, reporte: s.reporte, titulo: s.titulo, ubicacion: s.ubicacion,
  ubicacionClase: s.ubicacion_clase, repuestoId: s.repuesto_id, codigo: s.repuesto_codigo, descripcion: s.descripcion, cantidad: num(s.cantidad), unidadMedida: s.um || 'unidad',
  proveedor: s.proveedor, telefono: s.proveedor_telefono, compromiso: s.compromiso, estado: s.estado, pidio: s.pidio, creado: s.creado, cerrada: s.cerrada_en,
  costoEstimado: s.valor_unitario == null ? null : num(s.valor_unitario) * num(s.cantidad) });

export async function comprasDe(db, { reporteId = null, unidad = null, unidades = null, soloAbiertas = true }) {
  const { rows } = await db.query(`${SQL} where ($1::int is null or s.reporte_id = $1) and ($2::int is null or s.unidad_id = $2) and ($3::int[] is null or s.unidad_id = any($3))
    and ($4::boolean = false or s.estado = 'pedida') order by un.nombre, s.compromiso nulls last, s.id`, [reporteId, unidad, unidades, soloAbiertas]);
  return rows.map(mapCompra);
}

/** Crea la fila de la Lista de compras (dentro de la transacción que pone el pendiente en espera). */
export async function pedirCompra(c, { reporte, repuesto, proveedorId, compromiso, usuarioId, nombre }) {
  let descripcion = String(repuesto.descripcion || '').trim().slice(0, 120), repuestoId = null;
  if (repuesto.repuestoId) {
    const { rows: [r] } = await c.query('select r.id, r.nombre from repuestos r join unidades u on u.id = $2 where r.id = $1 and r.activo and r.demostracion = u.demostracion', [repuesto.repuestoId, reporte.unidad_id]);
    if (!r) throw invalido('El repuesto no existe.');
    repuestoId = r.id; descripcion = r.nombre;
  }
  if (descripcion.length < 2) throw invalido('Elija el repuesto o escriba cuál falta.');
  const cantidad = Number(repuesto.cantidad) || 1;
  if (!(cantidad > 0) || cantidad > 1e6) throw invalido('Revise la cantidad del repuesto.');
  await c.query(`insert into compras_pedidas (unidad_id, reporte_id, repuesto_id, descripcion, cantidad, proveedor_id, compromiso, usuario_id, nombre_actor) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [reporte.unidad_id, reporte.id, repuestoId, descripcion, cantidad, proveedorId || null, compromiso, usuarioId, nombre]);
  return { repuestoId, descripcion, cantidad };
}

/** El pendiente siguió (se reanudó, se terminó o se anuló) sin esperar la compra: el pedido sale de la lista. */
export const cerrarPedidos = (c, reporteId, usuarioId) =>
  c.query(`update compras_pedidas set estado = 'cancelada', cerrada_en = now(), cerrada_por = $2 where reporte_id = $1 and estado = 'pedida'`, [reporteId, usuarioId]);

/** Marca un pedido como recibido. Si era lo último que esperaba, el pendiente vuelve a «Para hacer». Devuelve el id del pendiente que volvió. */
async function recibir(c, s, usuarioId, nombre) {
  await c.query(`update compras_pedidas set estado = 'recibida', cerrada_en = now(), cerrada_por = $2 where id = $1`, [s.id, usuarioId]);
  const { rows: [r] } = await c.query('select * from reportes where id = $1 for update', [s.reporte_id]);
  const { rows: [q] } = await c.query(`select count(*)::int as n from compras_pedidas where reporte_id = $1 and estado = 'pedida'`, [s.reporte_id]);
  if (r.estado !== 'en_espera' || q.n) return null;
  const a = r.responsable_id ? 'asignado' : 'reportado';
  await c.query(`update reportes set estado = $2, actualizado = now(), espera_desde = null,
    segundos_espera = segundos_espera + coalesce(extract(epoch from now() - espera_desde)::int, 0) where id = $1`, [r.id, a]);
  await c.query(`insert into reporte_historial (reporte_id, usuario_id, nombre_actor, accion, de_estado, a_estado, comentario, datos) values ($1,$2,$3,'llego_repuesto','en_espera',$4,$5,'{}')`,
    [r.id, usuarioId, nombre, a, `Llegó el repuesto: ${s.descripcion}.`]);
  return r.id;
}

/**
 * Entró un repuesto a la bodega: atiende los pedidos de ese repuesto en ese motel, del más viejo al más nuevo, mientras
 * alcance lo que entró, y lo aparta para esos pendientes (así nadie más lo usa). Devuelve los pendientes que volvieron.
 */
export async function entroRepuesto(c, { repuestoId, unidadId, cantidad, usuarioId, nombre }) {
  const { rows } = await c.query(`select * from compras_pedidas where repuesto_id = $1 and unidad_id = $2 and estado = 'pedida' order by id for update`, [repuestoId, unidadId]);
  let queda = Number(cantidad);
  const vuelven = [];
  for (const s of rows) {
    if (Number(s.cantidad) > queda) continue;
    queda -= Number(s.cantidad);
    await c.query('insert into repuesto_reservas (repuesto_id, unidad_id, reporte_id, cantidad, usuario_id) values ($1,$2,$3,$4,$5)', [repuestoId, unidadId, s.reporte_id, s.cantidad, usuarioId]);
    const id = await recibir(c, s, usuarioId, nombre);
    if (id) vuelven.push({ id, descripcion: s.descripcion });
  }
  return vuelven;
}

/** Quién consigue los repuestos de un motel: los que registran entradas (jefe, compras) y el Administrador del motel. */
export async function quienConsigue(db, unidadId) {
  const { rows } = await db.query(`select u.id from usuarios u where u.activo and ${UNIDAD_SQL(1)} and (${PERMISO_SQL('repuestos.movimientos')} or (u.rol = 'admin' and not u.suspendido))`, [unidadId]);
  return rows.map((x) => x.id);
}

export function rutasCompras(app, { db, eventos, notificar, leerReporte, resolverAvisos }) {
  const ver = (u) => P.verRepuestos(u) || P.repuestos(u) || P.movimientosRepuestos(u);

  /** Avisa en vivo y al responsable que su pendiente volvió a «Para hacer». */
  async function avisarVuelta(vuelven, actorId) {
    for (const v of vuelven) {
      const rep = await leerReporte(db, v.id);
      eventos.emitir({ tipo: 'reporte', unidadId: rep.unidadId, id: rep.id });
      await resolverAvisos(db, rep.id);
      if (rep.responsableId) await notificar({ usuarios: [rep.responsableId], excepto: actorId, reporte: rep, tipo: 'asignado', motivo: 'Llegó el repuesto', detalle: v.descripcion });
    }
  }

  app.get('/api/compras', async (req) => {
    const u = req.usuario;
    if (!ver(u)) throw prohibido();
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    return comprasDe(db, { unidad, unidades: u.todas ? null : u.unidades });
  });

  app.post('/api/compras/:id/:accion', async (req) => {
    const u = req.usuario;
    const { accion } = req.params;
    if (!['llego', 'quitar'].includes(accion)) throw noEncontrado('Acción desconocida.');
    if (!P.movimientosRepuestos(u)) throw prohibido();
    const r = await tx(db, async (c) => {
      const { rows: [s] } = await c.query('select * from compras_pedidas where id = $1 for update', [Number(req.params.id) || 0]);
      if (!s) throw noEncontrado('Ese pedido no existe.');
      exigirUnidad(req, s.unidad_id);
      if (s.estado !== 'pedida') throw invalido('Ese pedido ya se cerró.');
      if (accion === 'llego') return { s, id: await recibir(c, s, u.id, nombreActor(u)) };
      await c.query(`update compras_pedidas set estado = 'cancelada', cerrada_en = now(), cerrada_por = $2 where id = $1`, [s.id, u.id]);
      return { s, id: null };
    });
    await auditar(db, req, accion === 'llego' ? 'compra_recibida' : 'compra_quitada', { id: r.s.id, descripcion: r.s.descripcion });
    if (r.id) await avisarVuelta([{ id: r.id, descripcion: r.s.descripcion }], u.id);
    eventos.emitir({ tipo: 'inventario', unidadId: r.s.unidad_id });
    return { ok: true, volvio: r.id };
  });

  return { avisarVuelta };
}

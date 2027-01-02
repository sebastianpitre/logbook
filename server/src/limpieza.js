// 12.10 Eliminar datos de prueba: pendientes de ejemplo (con fotos, comentarios, historial y avisos) y, si Gerencia lo
// confirma, activos de ejemplo. Queda en Auditoría. La numeración vuelve al último pendiente que queda en cada unidad.
import { tx } from './db.js';
import { invalido } from './errores.js';
import { borrarFoto } from './miniaturas.js';

/** Normaliza «ald-1», «ALD-0001» → «ALD-0001». */
export function normalizarCodigo(texto) {
  const m = /^\s*([A-Za-z0-9]{2,5})-0*(\d{1,9})\s*$/.exec(String(texto || ''));
  return m ? `${m[1].toUpperCase()}-${m[2].padStart(4, '0')}` : null;
}

// La unidad de presentación (PRU) tiene sus propios datos ficticios y su propio comando: aquí no se toca
const DE_LA_OPERACION = 'not exists (select 1 from unidades x where x.id = r.unidad_id and x.demostracion)';

/** Lo que se borraría con «todos»: { total, ultimo, unidades: [{ nombre, sigla, n, desde, hasta, fotos }], filas: [{ codigo, creado, lugar, titulo }] }. No cambia nada. */
export async function resumenReportes(db) {
  const { rows: unidades } = await db.query(`select u.nombre, u.sigla, count(*)::int as n, min(r.creado) as desde, max(r.creado) as hasta, max(r.id) as ultimo,
      coalesce(sum((select count(*) from reporte_fotos f where f.reporte_id = r.id)), 0)::int as fotos
    from reportes r join unidades u on u.id = r.unidad_id where ${DE_LA_OPERACION} group by u.id order by u.nombre`);
  const { rows: filas } = await db.query(`select r.codigo, r.creado, ub.nombre as lugar, r.titulo from reportes r join ubicaciones ub on ub.id = r.ubicacion_id
    where ${DE_LA_OPERACION} order by r.creado desc`);
  return { total: filas.length, ultimo: Math.max(0, ...unidades.map((u) => u.ultimo)), unidades, filas };
}

/**
 * Borra los pendientes pedidos por código, o todos los de la operación con `{ todos: true, hasta }` (`hasta`: el último id que la
 * persona vio en el resumen; lo que llegue después no se borra). Devuelve { borrados: [códigos], noEncontrados: [códigos], consecutivos: [{ sigla, siguiente }] }.
 * `actor`: { usuarioId?, nombre } para Auditoría.
 */
export async function eliminarReportes(db, pedido, { dirFotos = null, actor = { nombre: 'Ingeniero (consola del servidor)' } } = {}) {
  const todos = !Array.isArray(pedido) && pedido?.todos === true;
  if (todos && !(Number(pedido.hasta) > 0)) throw invalido('Falta decir hasta cuál reporte se borra.');
  const pedidos = todos ? [] : [...new Set(pedido.map(normalizarCodigo))];
  if (pedidos.includes(null)) throw invalido('Hay un código mal escrito. Use el formato ALD-0001.');
  const archivos = [];
  const r = await tx(db, async (c) => {
    const { rows } = todos
      ? await c.query(`select id, codigo, unidad_id, equipo_id from reportes r where id <= $1 and ${DE_LA_OPERACION} order by id for update`, [Number(pedido.hasta)])
      : await c.query('select id, codigo, unidad_id, equipo_id from reportes where upper(codigo) = any($1) for update', [pedidos]);
    const ids = rows.map((x) => x.id);
    if (!ids.length) return { rows, ids };
    // Lo que se descontó del inventario vuelve a la existencia
    const { rows: usados } = await c.query(`select repuesto_id, unidad_id, sum(cantidad) as n from repuesto_movimientos where reporte_id = any($1) group by repuesto_id, unidad_id`, [ids]);
    for (const u of usados) {
      await c.query('update repuesto_existencias set cantidad = cantidad - $3 where repuesto_id = $1 and unidad_id = $2', [u.repuesto_id, u.unidad_id, u.n]);
      await c.query('update repuestos set existencia = (select coalesce(sum(cantidad), 0) from repuesto_existencias where repuesto_id = $1) where id = $1', [u.repuesto_id]);
    }
    await c.query('delete from repuesto_movimientos where reporte_id = any($1)', [ids]);
    await c.query('delete from repuesto_reservas where reporte_id = any($1)', [ids]);
    await c.query('update herramientas set prestada_reporte_id = null where prestada_reporte_id = any($1)', [ids]);
    for (const t of ['notificaciones', 'materiales', 'bloqueos', 'reporte_historial']) await c.query(`delete from ${t} where reporte_id = any($1)`, [ids]);
    const { rows: fotos } = await c.query('delete from reporte_fotos where reporte_id = any($1) returning archivo, miniatura', [ids]);
    archivos.push(...fotos.flatMap((f) => [f.archivo, f.miniatura]).filter(Boolean));
    await c.query('delete from comentarios where reporte_id = any($1)', [ids]);
    await c.query('update tarea_activos set reporte_id = null where reporte_id = any($1)', [ids]);
    await c.query(`update chequeos set reportes = (select coalesce(array_agg(x), '{}') from unnest(reportes) x where x <> all($1)) where reportes && $1`, [ids]);
    await c.query(`delete from activo_historial where (datos->>'reporteId')::int = any($1)`, [ids]);
    await c.query('delete from reportes where id = any($1)', [ids]);
    // Numeración: el siguiente es el último que queda + 1 (si no queda ninguno, vuelve a 0001)
    await c.query(`update unidades u set consecutivo = coalesce((select max(numero) from reportes r where r.unidad_id = u.id), 0) where u.id = any($1)`,
      [[...new Set(rows.map((x) => x.unidad_id))]]);
    // Los activos que estaban «En reparación» por esos daños vuelven a «Operativo» si ya no tienen otros abiertos
    await c.query(`update equipos e set estado = 'operativo' where e.id = any($1) and e.estado = 'en_reparacion' and e.estado_auto
      and not exists (select 1 from reportes r where r.equipo_id = e.id and r.estado = any('{reportado,asignado,en_proceso,en_espera,reabierto}'))`,
    [rows.map((x) => x.equipo_id).filter(Boolean)]);
    // En la hoja de vida tampoco quedan los cambios de estado que hizo el sistema solo por esos daños
    if (todos) await c.query(`delete from activo_historial where tipo = 'estado' and datos->>'automatico' = 'true' and equipo_id = any($1)
      and not exists (select 1 from reportes r where r.equipo_id = activo_historial.equipo_id)`, [rows.map((x) => x.equipo_id).filter(Boolean)]);
    await c.query('insert into auditoria (usuario_id, accion, detalle) values ($1, $2, $3)',
      [actor.usuarioId ?? null, 'datos_prueba_eliminados', JSON.stringify({ ...(todos ? { todos: true, cuantos: rows.length } : {}), pendientes: rows.map((x) => x.codigo), por: actor.nombre })]);
    return { rows, ids };
  });
  if (dirFotos) for (const rel of archivos) await borrarFoto(dirFotos, rel);
  const borrados = r.rows.map((x) => x.codigo);
  const { rows: cons } = await db.query('select sigla, consecutivo from unidades where id = any($1) order by sigla', [[...new Set(r.rows.map((x) => x.unidad_id))]]);
  return {
    borrados,
    noEncontrados: pedidos.filter((p) => !borrados.some((b) => b.toUpperCase() === p)),
    consecutivos: cons.map((u) => ({ sigla: u.sigla, siguiente: `${u.sigla}-${String(u.consecutivo + 1).padStart(4, '0')}` })),
  };
}

/** Borra un activo de prueba (solo si nada más lo usa: pendientes, cronograma o repuestos). */
export async function eliminarActivo(db, codigo, { dirFotos = null, actor = { nombre: 'Ingeniero (consola del servidor)' } } = {}) {
  const archivos = [];
  const res = await tx(db, async (c) => {
    const { rows: [e] } = await c.query('select id, codigo, nombre from equipos where upper(codigo) = upper($1) for update', [codigo.trim()]);
    if (!e) return null;
    const { rows: [uso] } = await c.query(`select (select count(*) from reportes where equipo_id = $1)::int as pendientes,
      (select count(*) from tarea_activos where equipo_id = $1)::int as tareas`, [e.id]);
    if (uso.pendientes || uso.tareas) throw invalido(`${e.codigo} tiene ${uso.pendientes} pendiente(s) y ${uso.tareas} mantenimiento(s) registrados: no se borra. Elimine primero esos pendientes o dé el activo de baja.`);
    const { rows: docs } = await c.query('delete from activo_documentos where equipo_id = $1 returning archivo', [e.id]);
    archivos.push(...docs.map((d) => d.archivo));
    await c.query('delete from activo_historial where equipo_id = $1', [e.id]);
    await c.query('delete from equipos where id = $1', [e.id]);
    await c.query('insert into auditoria (usuario_id, accion, detalle) values ($1, $2, $3)',
      [actor.usuarioId ?? null, 'datos_prueba_eliminados', JSON.stringify({ activo: e.codigo, nombre: e.nombre, por: actor.nombre })]);
    return e;
  });
  if (dirFotos) for (const rel of archivos) await borrarFoto(dirFotos, rel);
  return res;
}

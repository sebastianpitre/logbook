// 12.10 Eliminar datos de prueba: pendientes de ejemplo (con fotos, comentarios, historial y avisos) y, si Gerencia lo
// confirma, activos de ejemplo. Queda en Auditoría. La numeración vuelve al último pendiente que queda en cada unidad.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { tx } from './db.js';
import { invalido } from './errores.js';

/** Normaliza «ald-1», «ALD-0001» → «ALD-0001». */
export function normalizarCodigo(texto) {
  const m = /^\s*([A-Za-z0-9]{2,5})-0*(\d{1,9})\s*$/.exec(String(texto || ''));
  return m ? `${m[1].toUpperCase()}-${m[2].padStart(4, '0')}` : null;
}

/**
 * Borra los pendientes pedidos por código. Devuelve { borrados: [códigos], noEncontrados: [códigos], consecutivos: [{ sigla, siguiente }] }.
 * `actor`: { usuarioId?, nombre } para Auditoría.
 */
export async function eliminarReportes(db, codigos, { dirFotos = null, actor = { nombre: 'Ingeniero (consola del servidor)' } } = {}) {
  const pedidos = [...new Set(codigos.map(normalizarCodigo))];
  if (pedidos.includes(null)) throw invalido('Hay un código mal escrito. Use el formato ALD-0001.');
  const archivos = [];
  const r = await tx(db, async (c) => {
    const { rows } = await c.query('select id, codigo, unidad_id, equipo_id from reportes where upper(codigo) = any($1) for update', [pedidos]);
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
    [rows.map((x) => x.equipo_id).filter(Boolean)]).catch(() => {});
    await c.query('insert into auditoria (usuario_id, accion, detalle) values ($1, $2, $3)',
      [actor.usuarioId ?? null, 'datos_prueba_eliminados', JSON.stringify({ pendientes: rows.map((x) => x.codigo), por: actor.nombre })]);
    return { rows, ids };
  });
  if (dirFotos) for (const rel of archivos) await fsp.rm(path.join(dirFotos, rel), { force: true }).catch(() => {});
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
  if (dirFotos) for (const rel of archivos) await fsp.rm(path.join(dirFotos, rel), { force: true }).catch(() => {});
  return res;
}

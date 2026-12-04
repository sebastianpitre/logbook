// Bitácora de auditoría: ingresos y cambios de configuración y usuarios.
import { esFechaValida, inicioDia, finDia } from './logic/fechas.js';
import { prohibido } from './errores.js';

export async function auditar(db, req, accion, detalle = {}) {
  try {
    await db.query('insert into auditoria (usuario_id, ip, accion, detalle) values ($1, $2, $3, $4)',
      [req?.usuario?.id ?? null, req?.ip ?? null, accion, JSON.stringify(detalle)]);
  } catch (e) {
    req?.log?.error?.(e);
  }
}

export const NOMBRE_ACCION = {
  ingreso: 'Ingresó',
  ingreso_fallido: 'Intento de ingreso fallido',
  cambio_clave: 'Cambió su contraseña',
  usuario_creado: 'Creó un usuario',
  usuario_editado: 'Editó un usuario',
  clave_restablecida: 'Restableció una contraseña',
  unidad_creada: 'Creó una unidad',
  unidad_editada: 'Editó una unidad',
  ubicacion_creada: 'Creó una habitación o área',
  ubicacion_editada: 'Editó una habitación o área',
  categoria_creada: 'Creó una categoría',
  categoria_editada: 'Editó una categoría',
  prioridad_editada: 'Cambió un tiempo objetivo',
  ajustes_editados: 'Cambió los ajustes',
  importacion: 'Importó desde Excel',
  preventivo_creado: 'Creó un mantenimiento preventivo',
  preventivo_editado: 'Editó un mantenimiento preventivo',
  equipo_creado: 'Creó un equipo',
  equipo_editado: 'Editó un equipo',
  chequeo_item: 'Cambió la lista de chequeo',
};

export function rutasAuditoria(app, { db }) {
  app.get('/api/auditoria', async (req) => {
    if (req.usuario.rol !== 'gerencia') throw prohibido();
    const { desde, hasta, accion, usuario, pagina = '1' } = req.query;
    const cond = [], val = [];
    if (esFechaValida(desde)) { val.push(new Date(inicioDia(desde))); cond.push(`a.creado >= $${val.length}`); }
    if (esFechaValida(hasta)) { val.push(new Date(finDia(hasta))); cond.push(`a.creado < $${val.length}`); }
    if (accion) { val.push(accion); cond.push(`a.accion = $${val.length}`); }
    if (usuario) { val.push(Number(usuario)); cond.push(`a.usuario_id = $${val.length}`); }
    const p = Math.max(1, Number(pagina) || 1);
    val.push(100, (p - 1) * 100);
    const { rows } = await db.query(
      `select a.id, a.accion, a.detalle, a.ip, a.creado, u.nombre as usuario, u.cedula
         from auditoria a left join usuarios u on u.id = a.usuario_id
        ${cond.length ? `where ${cond.join(' and ')}` : ''}
        order by a.id desc limit $${val.length - 1} offset $${val.length}`, val);
    return { pagina: p, filas: rows.map((r) => ({ ...r, nombreAccion: NOMBRE_ACCION[r.accion] || r.accion })), acciones: NOMBRE_ACCION };
  });
}

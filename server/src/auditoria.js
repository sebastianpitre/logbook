// Bitácora de auditoría: ingresos y cambios de configuración y usuarios.
import { esFechaValida, inicioDia, finDia } from './logic/fechas.js';
import { noEncontrado } from './errores.js';
import { dispositivo } from './logic/texto.js';

/**
 * Registra un evento. `req` es la petición de Fastify (o un objeto con ip, headers, usuario y log).
 * Ojo: no pasar `{ ...req }`: la IP de Fastify es un getter y se pierde al copiar (por eso los ingresos no la mostraban).
 */
export async function auditar(db, req, accion, detalle = {}) {
  try {
    await db.query('insert into auditoria (usuario_id, ip, dispositivo, accion, detalle) values ($1, $2, $3, $4, $5)',
      [req?.usuario?.id ?? null, req?.ip ?? null, dispositivo(req?.headers?.['user-agent']), accion, JSON.stringify(detalle)]);
  } catch (e) {
    req?.log?.error?.(e);
  }
}

export const NOMBRE_ACCION = {
  ingreso: 'Ingresó',
  ingreso_fallido: 'Intento de ingreso fallido',
  usuario_bloqueado: 'Usuario bloqueado por intentos fallidos',
  usuario_desbloqueado: 'Desbloqueó un usuario',
  persona_cuenta: 'Indicó quién usa la cuenta compartida',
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
  proveedor_creado: 'Creó un proveedor',
  empresa_editada: 'Cambió los datos de la empresa',
  activo_creado: 'Creó un activo',
  activo_editado: 'Editó un activo',
  activo_baja: 'Dio de baja un activo',
  activos_importados: 'Importó activos desde Excel',
  clase_activo_creada: 'Creó una clase de activo',
  clase_activo_editada: 'Editó una clase de activo',
  plantilla_creada: 'Creó una plantilla de formato',
  plantilla_editada: 'Editó una plantilla de formato',
  plan_creado: 'Creó un plan de mantenimiento',
  plan_editado: 'Editó un plan de mantenimiento',
  tarea_movida: 'Movió la fecha de un mantenimiento',
  tarea_terminada: 'Terminó un mantenimiento programado',
  tarea_verificada: 'Verificó un mantenimiento programado',
  tarea_reabierta: 'Reabrió un mantenimiento programado',
  cronograma_generado: 'Generó un cronograma',
  cronograma_copiado: 'Copió un cronograma a otra unidad',
  proveedor_editado: 'Editó un proveedor',
  rutina_hecha: 'Cerró una rutina',
  enlace_creado: 'Creó un enlace de primer ingreso',
  enlace_usado: 'Creó su contraseña con el enlace',
  pin_creado: 'Activó el PIN en un celular',
  pin_quitado: 'Quitó el PIN de un celular',
  pin_borrado: 'PIN borrado por intentos fallidos',
  huella_creada: 'Activó la huella o el rostro en un celular',
  huella_quitada: 'Quitó la huella o el rostro de un celular',
};

export function rutasAuditoria(app, { db }) {
  app.get('/api/auditoria', async (req) => {
    if (req.usuario.rol !== 'superadmin') throw noEncontrado();
    const { desde, hasta, accion, usuario, pagina = '1' } = req.query;
    const cond = [], val = [];
    if (esFechaValida(desde)) { val.push(new Date(inicioDia(desde))); cond.push(`a.creado >= $${val.length}`); }
    if (esFechaValida(hasta)) { val.push(new Date(finDia(hasta))); cond.push(`a.creado < $${val.length}`); }
    if (accion) { val.push(accion); cond.push(`a.accion = $${val.length}`); }
    if (usuario) { val.push(Number(usuario)); cond.push(`a.usuario_id = $${val.length}`); }
    const p = Math.max(1, Number(pagina) || 1);
    val.push(100, (p - 1) * 100);
    const { rows } = await db.query(
      `select a.id, a.accion, a.detalle, a.ip, a.dispositivo, a.creado, u.nombre as usuario, u.usuario as login
         from auditoria a left join usuarios u on u.id = a.usuario_id
        ${cond.length ? `where ${cond.join(' and ')}` : ''}
        order by a.id desc limit $${val.length - 1} offset $${val.length}`, val);
    return { pagina: p, filas: rows.map((r) => ({ ...r, nombreAccion: NOMBRE_ACCION[r.accion] || r.accion })), acciones: NOMBRE_ACCION };
  });
}

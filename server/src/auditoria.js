// Bitácora de auditoría: ingresos y cambios de configuración y usuarios.
import { esFechaValida, inicioDia, finDia } from './logic/fechas.js';
import { noEncontrado } from './errores.js';
import { dispositivo } from './logic/texto.js';
import { NOMBRE_ACCION, TIPOS_AUDITORIA, accionesDeTipo, describirAuditoria, loginSinCedula, nombreAccion } from './logic/auditoria.js';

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

export { NOMBRE_ACCION };

/** Motel del registro: el que trae el detalle, la sigla del código (ALD-AA-0012) o, si la persona tiene uno solo, el suyo. */
const SQL_MOTEL = `coalesce(
  (select un.id from unidades un where un.id::text = coalesce(a.detalle->>'unidadId', a.detalle->>'aUnidad') limit 1),
  (select un.id from unidades un where a.accion in ('unidad_creada', 'unidad_editada') and un.id::text = a.detalle->>'id' limit 1),
  (select un.id from unidades un where un.sigla = upper(split_part(coalesce(a.detalle->>'codigo', a.detalle->>'reporte', ''), '-', 1)) limit 1),
  (select min(x.unidad_id) from usuario_unidades x where x.usuario_id = coalesce(a.usuario_id, 0) having count(*) = 1))`;

export function rutasAuditoria(app, { db }) {
  app.get('/api/auditoria', async (req) => {
    if (req.usuario.rol !== 'superadmin') throw noEncontrado();
    const { desde, hasta, accion, tipo, usuario, unidad, pagina = '1' } = req.query;
    const cond = [], val = [];
    const add = (sql, v) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };
    if (esFechaValida(desde)) add('a.creado >= ?', new Date(inicioDia(desde)));
    if (esFechaValida(hasta)) add('a.creado < ?', new Date(finDia(hasta)));
    if (accion) add('a.accion = ?', String(accion));
    else if (tipo) add('a.accion = any(?)', accionesDeTipo(tipo));
    if (Number(usuario)) add('a.usuario_id = ?', Number(usuario));
    if (Number(unidad)) add(`${SQL_MOTEL} = ?`, Number(unidad));
    const p = Math.max(1, Number(pagina) || 1);
    val.push(101, (p - 1) * 100);
    const [{ rows }, unidades, roles, prioridades, personas] = await Promise.all([
      db.query(`select a.id, a.accion, a.detalle, a.ip, a.dispositivo, a.creado, a.usuario_id, u.nombre as usuario, u.usuario as login, ${SQL_MOTEL} as unidad_id
         from auditoria a left join usuarios u on u.id = a.usuario_id
        ${cond.length ? `where ${cond.join(' and ')}` : ''}
        order by a.id desc limit $${val.length - 1} offset $${val.length}`, val),
      db.query('select id, nombre from unidades'), db.query('select codigo, nombre from roles'), db.query('select codigo, nombre from prioridades'),
      db.query('select id, nombre from usuarios u where not demostracion and exists (select 1 from auditoria a where a.usuario_id = u.id) order by nombre'),
    ]);
    const nombre = (r, k = 'id') => { const m = new Map(r.rows.map((x) => [x[k], x.nombre])); return (v) => m.get(v); };
    const ctx = { unidad: nombre(unidades), rol: nombre(roles, 'codigo'), prioridad: nombre(prioridades, 'codigo') };
    // El detalle crudo no se envía: podía traer cédulas y nombres internos
    return { pagina: p, hayMas: rows.length > 100, tipos: TIPOS_AUDITORIA.map((g) => ({ k: g.k, t: g.t, acciones: Object.entries(g.acciones) })), personas: personas.rows,
      filas: rows.slice(0, 100).map((r) => ({ id: r.id, creado: r.creado, accion: r.accion, nombreAccion: nombreAccion(r.accion), detalle: describirAuditoria(r.accion, r.detalle, ctx),
        usuarioId: r.usuario_id, usuario: r.usuario, login: loginSinCedula(r.login), unidadId: r.unidad_id, ip: r.ip, dispositivo: r.dispositivo })) };
  });
}

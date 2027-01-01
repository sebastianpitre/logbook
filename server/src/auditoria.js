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

/** Lo que hizo el sistema solo (al actualizar o cada noche): sin persona y sin conexión. Un ingreso fallido sí trae su IP. */
const AUTOMATICO = '(a.usuario_id is null and a.ip is null)';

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
    if (usuario === 'auto') cond.push(AUTOMATICO);
    else if (Number(usuario)) add('a.usuario_id = ?', Number(usuario));
    if (Number(unidad)) add(`${SQL_MOTEL} = ?`, Number(unidad));
    const p = Math.max(1, Number(pagina) || 1);
    val.push(101, (p - 1) * 100);
    const [{ rows }, unidades, roles, prioridades, personas] = await Promise.all([
      // Lo que el sistema hizo solo y seguido queda en una sola línea (se abre para ver cada cambio); la página cuenta líneas
      db.query(`with f as (select a.*, ${SQL_MOTEL} as unidad_id, ${AUTOMATICO} as automatico from auditoria a ${cond.length ? `where ${cond.join(' and ')}` : ''}),
          x as (select f.*, lag(automatico) over (order by id desc) as anterior from f),
          g as (select x.*, sum(case when automatico and anterior then 0 else 1 end) over (order by id desc) as linea from x)
        select a.id, a.accion, a.detalle, a.ip, a.dispositivo, a.creado, a.usuario_id, a.unidad_id, a.automatico, a.linea::int, u.nombre as usuario, u.usuario as login
          from g a left join usuarios u on u.id = a.usuario_id
         where a.linea > $${val.length} and a.linea <= $${val.length} + $${val.length - 1} order by a.id desc limit 5000`, val),
      db.query('select id, nombre from unidades'), db.query('select codigo, nombre from roles'), db.query('select codigo, nombre from prioridades'),
      db.query('select id, nombre from usuarios u where not demostracion and exists (select 1 from auditoria a where a.usuario_id = u.id) order by nombre'),
    ]);
    const nombre = (r, k = 'id') => { const m = new Map(r.rows.map((x) => [x[k], x.nombre])); return (v) => m.get(v); };
    const ctx = { unidad: nombre(unidades), rol: nombre(roles, 'codigo'), prioridad: nombre(prioridades, 'codigo') };
    // El detalle crudo no se envía: podía traer cédulas y nombres internos
    const fila = (r) => ({ id: r.id, creado: r.creado, accion: r.accion, nombreAccion: nombreAccion(r.accion), detalle: describirAuditoria(r.accion, r.detalle, ctx), automatico: r.automatico,
      usuarioId: r.usuario_id, usuario: r.usuario, login: loginSinCedula(r.login), unidadId: r.unidad_id, ip: r.ip, dispositivo: r.dispositivo });
    const filas = [];
    for (const r of rows.filter((x) => x.linea <= p * 100)) {
      const ultima = filas.at(-1);
      if (ultima?.linea === r.linea) ultima.cambios.push(fila(r));
      else filas.push({ linea: r.linea, ...fila(r), cambios: [fila(r)] });
    }
    return { pagina: p, hayMas: rows.some((x) => x.linea > p * 100), tipos: TIPOS_AUDITORIA.map((g) => ({ k: g.k, t: g.t, acciones: Object.entries(g.acciones) })), personas: personas.rows,
      filas: filas.map(({ linea: _l, cambios, ...r }) => (cambios.length > 1 ? { ...r, unidadId: new Set(cambios.map((c) => c.unidadId)).size === 1 ? r.unidadId : null, cambios } : r)) };
  });
}

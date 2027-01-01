// §10 Buscador general: una sola caja encuentra pendientes, habitaciones y áreas, activos, repuestos y personas.
// Solo devuelve lo que el usuario puede abrir: su motel y sus permisos.
import { SQL_REPORTE, mapReporte, TODAS_SQL } from './comun.js';
import { condiciones, nombraClase, SQL_TEXTO, SQL_LUGAR } from './logic/busqueda.js';
import { ABIERTOS } from './logic/constantes.js';
import { P } from './logic/permisos.js';

export function rutasBuscar(app, { db }) {
  app.get('/api/buscar', async (req) => {
    const u = req.usuario;
    const exp = condiciones(String(req.query.q || ''));
    const vacio = { lugares: [], pendientes: [], activos: [], repuestos: [], personas: [] };
    if (!exp.length) return vacio;
    const base = [u.todas, u.unidades];
    const donde = (columnas, desde) => exp.map((_, i) => `${SQL_TEXTO(columnas)} ~ $${desde + i}`).join(' and ');
    const consulta = (si, sql, val) => (si ? db.query(sql, val).then((r) => r.rows) : Promise.resolve([]));
    // «television»: primero los televisores, después lo demás que también dice «TV»
    const nombra = nombraClase(String(req.query.q));
    const deClase = P.activos(u) ? (await db.query('select id, nombre from clases_activo')).rows.filter((c) => nombra(c.nombre)).map((c) => c.id) : [];
    const natural = (a) => `nullif(substring(${a}.nombre from '^[0-9]+'), '')::numeric nulls last, ${a}.nombre`;
    const [lugares, pendientes, activos, repuestos, personas] = await Promise.all([
      consulta(P.tablero(u) || P.reportar(u), `select ub.id, ub.nombre, ub.clase, ub.unidad_id, un.nombre as unidad, un.sigla,
          (select count(*)::int from reportes r where r.ubicacion_id = ub.id and r.estado = any($3)) as abiertos
        from ubicaciones ub join unidades un on un.id = ub.unidad_id where ub.activa and un.activa and ($1::boolean or ub.unidad_id = any($2))
          and ${donde(['un.nombre', 'un.sigla', SQL_LUGAR('ub'), 'ub.tipo'], 4)} order by un.nombre, ub.clase desc, ${natural('ub')} limit 12`, [...base, ABIERTOS, ...exp]),
      consulta(P.tablero(u) || P.misTareas(u), `${SQL_REPORTE} where ($1::boolean or r.unidad_id = any($2)) and r.estado <> 'anulado'
          and ${donde(['u.nombre', 'u.sigla', SQL_LUGAR('ub'), 'r.codigo', 'r.titulo', 'c.nombre', 'resp.nombre'], 4)}
        order by (r.estado = any($3)) desc, r.creado desc limit 12`, [...base, ABIERTOS, ...exp]),
      consulta(P.activos(u), `select e.id, e.codigo, e.nombre, e.marca, e.serie, e.estado, ca.nombre as clase, un.nombre as unidad, un.sigla, e.unidad_id, ub.nombre as ubicacion, ub.clase as ubicacion_clase
        from equipos e join unidades un on un.id = e.unidad_id left join ubicaciones ub on ub.id = e.ubicacion_id left join clases_activo ca on ca.id = e.clase_id
        where ($1::boolean or e.unidad_id = any($2)) and e.estado <> 'dado_de_baja'
          and ${donde(['un.nombre', 'un.sigla', SQL_LUGAR('ub'), 'e.codigo', 'e.nombre', 'e.serie', 'e.marca', 'e.modelo', 'ca.nombre'], 3)} order by (ca.id = any($${3 + exp.length})) desc nulls last, e.codigo limit 12`, [...base, ...exp, deClase]),
      consulta(P.verRepuestos(u) || P.repuestos(u), `select r.id, r.codigo, r.nombre, r.marca, r.unidad_medida,
          (select coalesce(sum(x.cantidad), 0) from repuesto_existencias x where x.repuesto_id = r.id and ($1::boolean or x.unidad_id = any($2))) as hay
        from repuestos r where r.activo and r.demostracion = $3 and ${donde(['r.codigo', 'r.nombre', 'r.marca', 'r.categoria'], 4)} order by r.nombre limit 12`, [...base, !!u.demo, ...exp]),
      // Personas: solo las que comparten motel con quien busca, y nunca las del sistema
      consulta(P.tablero(u), `select p.id, p.nombre, rl.nombre as rol from usuarios p join roles rl on rl.codigo = p.rol
        where p.activo and p.rol <> 'superadmin' and p.demostracion = $3 and ($1::boolean or ${TODAS_SQL('p')} or exists (select 1 from usuario_unidades x where x.usuario_id = p.id and x.unidad_id = any($2)))
          and ${donde(['p.nombre', 'rl.nombre'], 4)} order by p.nombre limit 8`, [...base, !!u.demo, ...exp]),
    ]);
    return {
      lugares: lugares.map((x) => ({ id: x.id, nombre: x.nombre, clase: x.clase, unidadId: x.unidad_id, unidad: x.unidad, sigla: x.sigla, abiertos: x.abiertos })),
      pendientes: pendientes.map(mapReporte).map((r) => ({ id: r.id, codigo: r.codigo, titulo: r.titulo, estado: r.estado, unidadId: r.unidadId, unidad: r.unidad, sigla: r.sigla, ubicacion: r.ubicacion, ubicacionClase: r.ubicacionClase, prioridad: r.prioridad })),
      activos: activos.map((x) => ({ id: x.id, codigo: x.codigo, nombre: x.nombre, marca: x.marca, serie: x.serie, estado: x.estado, unidadId: x.unidad_id, unidad: x.unidad, sigla: x.sigla, ubicacion: x.ubicacion, ubicacionClase: x.ubicacion_clase })),
      repuestos: repuestos.map((x) => ({ id: x.id, codigo: x.codigo, nombre: x.nombre, marca: x.marca, hay: Number(x.hay), unidadMedida: x.unidad_medida })),
      personas: personas.map((x) => ({ id: x.id, nombre: x.nombre, rol: x.rol })),
    };
  });
}

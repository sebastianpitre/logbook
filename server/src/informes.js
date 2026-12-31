// Informes de gestión: los números los calcula la lógica pura (logic/indicadores.js) sobre los pendientes del rango.
import { prohibido, invalido, exigirUnidad } from './auth.js';
import { SQL_REPORTE, mapReporte, entero } from './comun.js';
import { calcularIndicadores, pendientesDe, periodoAnterior } from './logic/indicadores.js';
import { CERRADOS } from './logic/constantes.js';
import { esFechaValida, finDia, hoyBogota, inicioDia, sumarDias } from './logic/fechas.js';
import { P } from './logic/permisos.js';
import { cumplimientoRutinas } from './logic/rutinas.js';

export function rutasInformes(app, { db }) {
  /** Los pendientes que entran en el informe con sus filtros (la misma consulta para los números y para la lista que los forma). */
  async function leerInforme(req, rango = null) {
    const u = req.usuario;
    if (!P.informes(u)) throw prohibido();
    const q = req.query;
    const hasta = rango?.hasta || (esFechaValida(q.hasta) ? q.hasta : hoyBogota());
    const desde = rango?.desde || (esFechaValida(q.desde) ? q.desde : sumarDias(hasta, -29));
    if (desde > hasta) throw invalido('La fecha inicial es posterior a la final.');
    if (inicioDia(hasta) - inicioDia(desde) > 3 * 366 * 864e5) throw invalido('El rango máximo es de tres años.');
    const unidad = entero(q.unidad);
    if (unidad) exigirUnidad(req, unidad);
    const D = new Date(inicioDia(desde)), H = new Date(finDia(hasta));

    const cond = ['($1::boolean or r.unidad_id = any($2))', 'r.creado < $3',
      '(r.estado <> all($4) or r.creado >= $5 or r.verificado_en >= $5 or r.terminado_en >= $5)'];
    const val = [u.todas, u.unidades, H, CERRADOS, D];
    const add = (sql, v) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };
    if (unidad) add('r.unidad_id = ?', unidad);
    if (entero(q.categoria)) add('r.categoria_id = ?', entero(q.categoria));
    if (q.prioridad) add('r.prioridad = ?', String(q.prioridad));
    if (entero(q.operador)) add('r.responsable_id = ?', entero(q.operador));
    const { rows } = await db.query(`${SQL_REPORTE} where ${cond.join(' and ')}`, val);
    return { u, q, desde, hasta, unidad, D, H, reportes: rows.map(mapReporte) };
  }
  const agrupacionDe = (q) => (['dia', 'semana', 'mes'].includes(q.agrupacion) ? q.agrupacion : undefined);

  // §10 Cada número y cada barra abre la lista de pendientes que lo forman
  app.get('/api/informes/lista', async (req) => {
    const { q, desde, hasta, reportes } = await leerInforme(req);
    const lista = pendientesDe({ reportes, desde, hasta, grupo: q.grupo, clave: q.clave == null || q.clave === '' ? null : String(q.clave), agrupacion: agrupacionDe(q) });
    if (!lista) throw invalido('No se reconoce esa parte del informe.');
    return { total: lista.length, filas: lista.slice(0, 300).map((r) => (P.costos(req.usuario) ? r : { ...r, costo: 0 })) };
  });

  app.get('/api/informes', async (req) => {
    const { u, q, desde, hasta, unidad, D, H, reportes } = await leerInforme(req);

    const { rows: bloqueos } = await db.query(
      `select b.ubicacion_id, b.desde, b.hasta, ub.nombre as ubicacion, un.nombre as unidad, ub.unidad_id, coalesce(ub.tarifa_hora, un.tarifa_hora) as tarifa
         from bloqueos b join ubicaciones ub on ub.id = b.ubicacion_id join unidades un on un.id = ub.unidad_id
         join reportes r on r.id = b.reporte_id
        where ($1::boolean or ub.unidad_id = any($2)) and ($3::int is null or ub.unidad_id = $3)
          and b.desde < $4 and (b.hasta is null or b.hasta >= $5)
          and ($6::int is null or r.categoria_id = $6) and ($7::text is null or r.prioridad = $7) and ($8::int is null or r.responsable_id = $8)`,
      [u.todas, u.unidades, unidad, H, D, entero(q.categoria), q.prioridad || null, entero(q.operador)]);
    const { rows: prioridades } = await db.query('select codigo, nombre, color, orden, horas_objetivo from prioridades order by orden');
    const { rows: operadores } = await db.query(
      `select distinct p.id, p.nombre from usuarios p join reportes r on r.responsable_id = p.id
        where ($1::boolean or r.unidad_id = any($2)) order by p.nombre`, [u.todas, u.unidades]);

    // Mantenimientos del cronograma con costo (no tienen categoría, prioridad ni operador de pendiente: solo cuentan sin esos filtros)
    const sinFiltrosDePendiente = !entero(q.categoria) && !q.prioridad && !entero(q.operador);
    const { rows: cron } = sinFiltrosDePendiente ? await db.query(
      `select x.costo, x.registrado_en as creado, t.unidad_id, un.nombre as unidad, e.id as equipo_id, e.codigo, e.nombre as activo, e.ubicacion_id, ub.nombre as ubicacion
         from tarea_activos x join tareas_programadas t on t.id = x.tarea_id join unidades un on un.id = t.unidad_id
         join equipos e on e.id = x.equipo_id left join ubicaciones ub on ub.id = e.ubicacion_id
        where x.costo > 0 and x.registrado_en >= $1 and x.registrado_en < $2 and ($3::boolean or t.unidad_id = any($4)) and ($5::int is null or t.unidad_id = $5)`,
      [D, H, u.todas, u.unidades, unidad]) : { rows: [] };
    const idsActivos = [...new Set(reportes.map((r) => r.equipoId).filter(Boolean))];
    const { rows: eqs } = idsActivos.length ? await db.query('select id, codigo, nombre from equipos where id = any($1)', [idsActivos]) : { rows: [] };
    const activos = Object.fromEntries([...eqs, ...cron.map((c) => ({ id: c.equipo_id, codigo: c.codigo, nombre: c.activo }))].map((e) => [e.id, `${e.codigo} · ${e.nombre}`]));
    const { rows: unidades } = unidad ? { rows: [] } : await db.query('select id, nombre from unidades where activa and ($1::boolean or id = any($2)) order by nombre', [u.todas, u.unidades]);

    const indicadores = calcularIndicadores({
      reportes, prioridades: prioridades.map((p) => ({ ...p, horasObjetivo: Number(p.horas_objetivo) })), desde, hasta, ahora: Date.now(),
      conTarifas: P.costos(u), activos, unidades,
      costosCronograma: cron.map((c) => ({ fecha: c.creado, costo: Number(c.costo), unidadId: c.unidad_id, unidad: c.unidad, ubicacionId: c.ubicacion_id, ubicacion: c.ubicacion || 'Sin ubicación', equipoId: c.equipo_id, activo: `${c.codigo} · ${c.activo}` })),
      bloqueos: bloqueos.map((b) => ({ ubicacionId: b.ubicacion_id, ubicacion: b.ubicacion, unidadId: b.unidad_id, unidad: b.unidad, desde: b.desde, hasta: b.hasta, tarifa: Number(b.tarifa) || 0 })),
      agrupacion: agrupacionDe(q),
    });
    // §7.4 Las rutinas van en su propio bloque: no suman en fallas, categorías ni tiempos
    if (sinFiltrosDePendiente) {
      const { rows: ru } = await db.query(`select r.titulo, r.estado, r.unidad_id, r.ubicacion_id, un.nombre as unidad, ub.nombre as ubicacion, ub.clase as ubicacion_clase
        from rutinas r join unidades un on un.id = r.unidad_id join ubicaciones ub on ub.id = r.ubicacion_id
        where r.fecha >= $1 and r.fecha <= $2 and ($3::boolean or r.unidad_id = any($4)) and ($5::int is null or r.unidad_id = $5)`, [desde, hasta, u.todas, u.unidades, unidad]);
      indicadores.rutinas = cumplimientoRutinas(ru.map((x) => ({ titulo: x.titulo, estado: x.estado, unidadId: x.unidad_id, ubicacionId: x.ubicacion_id, unidad: x.unidad, ubicacion: x.ubicacion_clase === 'habitacion' ? `Hab. ${x.ubicacion}` : x.ubicacion })));
    } else indicadores.rutinas = null;
    // §11.3 Lo mismo del periodo anterior, para saber si va mejor o peor. Solo lo que pasa en un periodo: abiertos y vencidos son la foto de hoy
    const antes = periodoAnterior(desde, hasta);
    const previo = calcularIndicadores({ reportes: (await leerInforme(req, antes)).reportes, prioridades, desde: antes.desde, hasta: antes.hasta, unidades });
    const parte = (x) => ({ reportados: x.reportados, cerrados: x.cerrados, cumplimiento: x.cumplimiento, promedioSolucion: x.promedioSolucion });
    indicadores.anterior = { ...antes, resumen: parte(previo.resumen), porMotel: Object.fromEntries(previo.comparativo.map((x) => [x.unidadId, parte(x)])) };
    // Sin «Ver costos y venta perdida» los informes no llevan plata
    if (!P.costos(u)) {
      indicadores.costos = null;
      indicadores.comparativo = indicadores.comparativo.map((x) => ({ ...x, costo: null, ventaPerdida: null }));
    }
    return { ...indicadores, puedeExportar: P.exportarInformes(u), operadoresFiltro: operadores, filtros: { desde, hasta, unidad, categoria: entero(q.categoria), prioridad: q.prioridad || null, operador: entero(q.operador) } };
  });
}

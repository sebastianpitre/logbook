// §7 Rutinas: el trabajo repetitivo (piscinas, plantas…) con numeración propia, lista corta de verificación y cumplimiento aparte.
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad, nombreActor } from './auth.js';
import { auditar } from './auditoria.js';
import { entero, quien } from './comun.js';
import { ESTADOS_RUTINA, codigoRutina, validarCierre } from './logic/rutinas.js';
import { esFechaValida, hoyBogota, sumarDias } from './logic/fechas.js';
import { P, tiene } from './logic/permisos.js';

const SQL = `select r.*, u.nombre as unidad, u.sigla, u.color, ub.nombre as ubicacion, ub.clase as ubicacion_clase, resp.nombre as responsable,
    hz.nombre as hecha_por_nombre, rl.nombre as hecha_rol, ro.codigo as reporte_origen, p.cada, p.unidad_tiempo,
    array(select f.id from reporte_fotos f where f.rutina_id = r.id order by f.id) as fotos,
    (select coalesce(json_agg(json_build_object('id', x.id, 'codigo', x.codigo, 'titulo', x.titulo, 'estado', x.estado) order by x.id), '[]') from reportes x where x.rutina_id = r.id) as danos
  from rutinas r join unidades u on u.id = r.unidad_id join ubicaciones ub on ub.id = r.ubicacion_id left join preventivos p on p.id = r.preventivo_id
  left join usuarios resp on resp.id = r.responsable_id left join usuarios hz on hz.id = r.hecha_por left join roles rl on rl.codigo = hz.rol
  left join reportes ro on ro.id = r.reporte_origen_id`;

const mapRutina = (r) => ({ id: r.id, codigo: r.codigo, unidadId: r.unidad_id, unidad: r.unidad, sigla: r.sigla, ubicacionId: r.ubicacion_id, ubicacion: r.ubicacion,
  ubicacionClase: r.ubicacion_clase, equipoId: r.equipo_id, categoriaId: r.categoria_id, preventivoId: r.preventivo_id, titulo: r.titulo, descripcion: r.descripcion, fecha: r.fecha, hasta: r.hasta,
  estado: r.estado, lista: r.lista || [], observaciones: r.observaciones, responsableId: r.responsable_id, responsable: r.responsable, hechaEn: r.hecha_en,
  hechaPor: quien(r.nombre_actor, r.hecha_por_nombre, r.hecha_rol), fotos: r.fotos || [], danos: r.danos || [], reporteOrigenId: r.reporte_origen_id, reporteOrigen: r.reporte_origen,
  cada: r.cada, unidadTiempo: r.unidad_tiempo });

export async function leerRutina(db, id) {
  const { rows: [r] } = await db.query(`${SQL} where r.id = $1`, [id]);
  return r ? mapRutina(r) : null;
}

/** Crea la rutina dentro de una transacción (el número por motel sale de un update con bloqueo de fila). */
export async function crearRutina(c, d) {
  const { rows: [un] } = await c.query('update unidades set consecutivo_rutina = consecutivo_rutina + 1 where id = $1 returning consecutivo_rutina as n, sigla', [d.unidadId]);
  const { rows: [r] } = await c.query(`insert into rutinas (codigo, numero, unidad_id, ubicacion_id, equipo_id, categoria_id, preventivo_id, titulo, descripcion, fecha, hasta, lista, responsable_id)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
  [codigoRutina(un.sigla, un.n), un.n, d.unidadId, d.ubicacionId, d.equipoId || null, d.categoriaId || null, d.preventivoId || null, d.titulo, d.descripcion || null, d.fecha, d.hasta,
    JSON.stringify(d.lista), d.responsableId || null]);
  return { id: r.id };
}

/** Las que no se hicieron en su día quedan «No realizada». Sin avisos y sin acumularse. */
export async function vencerRutinas(db, eventos) {
  const { rows } = await db.query(`update rutinas set estado = 'no_realizada' where estado = 'pendiente' and hasta < $1 returning id, unidad_id`, [hoyBogota()]);
  for (const r of rows) eventos.emitir({ tipo: 'rutina', unidadId: r.unidad_id, id: r.id });
  return rows.length;
}

export function rutasRutinas(app, { db, eventos }) {
  const verRutinas = (u) => P.tablero(u) || P.misTareas(u);
  /** La hace cualquiera del equipo de mantenimiento del motel (o su responsable). */
  const puedeHacer = (u, r) => tiene(u, 'pendientes.trabajar') && r.estado === 'pendiente' && r.hasta >= hoyBogota() && (!u.soloAsignadas || r.responsableId === u.id);

  // Lo que toca hoy: por hacer y lo que ya se hizo hoy
  app.get('/api/rutinas/hoy', async (req) => {
    const u = req.usuario;
    if (!P.misTareas(u)) return [];
    const hoy = hoyBogota();
    const { rows } = await db.query(`${SQL} where ($1::boolean or r.unidad_id = any($2)) and ((r.estado = 'pendiente' and r.fecha <= $3 and r.hasta >= $3) or (r.estado = 'hecha' and (r.hecha_en at time zone 'America/Bogota')::date = $3))
      and ($4::boolean = false or r.responsable_id = $5) order by u.nombre, (r.responsable_id = $5) desc nulls last, r.estado desc, r.titulo, r.id`, [u.todas, u.unidades, hoy, !!u.soloAsignadas, u.id]);
    return rows.map(mapRutina).map((r) => ({ ...r, puedeHacer: puedeHacer(u, r) }));
  });

  app.get('/api/rutinas', async (req) => {
    const u = req.usuario, q = req.query;
    if (!verRutinas(u)) throw prohibido();
    const hasta = esFechaValida(q.hasta) ? q.hasta : hoyBogota();
    const desde = esFechaValida(q.desde) ? q.desde : sumarDias(hasta, -30);
    const { rows } = await db.query(`${SQL} where ($1::boolean or r.unidad_id = any($2)) and r.fecha between $3 and $4 and ($5::int is null or r.unidad_id = $5)
      and ($6::text is null or r.estado = $6) and ($7::int is null or r.preventivo_id = $7) and ($8::int is null or r.ubicacion_id = $8) order by r.fecha desc, r.id desc limit 500`,
    [u.todas, u.unidades, desde, hasta, entero(q.unidad), ESTADOS_RUTINA.includes(q.estado) ? q.estado : null, entero(q.preventivo), entero(q.ubicacion)]);
    return rows.map(mapRutina);
  });

  async function cargar(req) {
    const r = await leerRutina(db, Number(req.params.id) || 0);
    if (!r) throw noEncontrado('La rutina no existe o fue eliminada.');
    exigirUnidad(req, r.unidadId);
    return r;
  }
  app.get('/api/rutinas/:id', async (req) => {
    if (!verRutinas(req.usuario)) throw prohibido();
    const r = await cargar(req);
    return { ...r, puedeHacer: puedeHacer(req.usuario, r), puedeReportar: P.reportar(req.usuario) };
  });

  // Cerrar la rutina con su lista
  app.post('/api/rutinas/:id/hacer', { schema: { body: { type: 'object', required: ['respuestas'], additionalProperties: false, properties: {
    respuestas: { type: 'object' }, fotos: { type: 'array', items: { type: 'integer' }, maxItems: 3 }, observaciones: { type: ['string', 'null'], maxLength: 500 },
    nombre: { type: ['string', 'null'], maxLength: 80 } } } } }, async (req) => {
    const u = req.usuario, b = req.body;
    if (!tiene(u, 'pendientes.trabajar')) throw prohibido('No tiene permiso para cerrar rutinas.');
    const antes = await cargar(req);
    if (u.soloAsignadas && antes.responsableId !== u.id) throw prohibido('Esta rutina está asignada a otra persona.');
    const nombre = nombreActor(u, b.nombre);
    if (u.compartido && !nombre) throw invalido('Escriba su nombre.');
    await tx(db, async (c) => {
      const { rows: [r] } = await c.query('select * from rutinas where id = $1 for update', [antes.id]);
      if (r.estado === 'hecha') throw invalido('Esta rutina ya está cerrada.');
      if (r.estado !== 'pendiente' || r.hasta < hoyBogota()) throw invalido('Esta rutina ya pasó y quedó como «No realizada».');
      const v = validarCierre(r.lista, b.respuestas, b.fotos || [], b.observaciones);
      if (v.error) throw invalido(v.error);
      if (b.fotos?.length) {
        const ids = [...new Set(b.fotos)];
        const { rowCount } = await c.query('update reporte_fotos set rutina_id = $1 where id = any($2) and reporte_id is null and tarea_activo_id is null and rutina_id is null and subido_por = $3', [r.id, ids, u.id]);
        if (rowCount !== ids.length) throw invalido('Alguna foto no es válida o ya se usó. Tómela de nuevo.');
      }
      await c.query(`update rutinas set estado = 'hecha', lista = $2, observaciones = $3, hecha_por = $4, nombre_actor = $5, hecha_en = now() where id = $1`,
        [r.id, JSON.stringify(v.lista), b.observaciones?.trim() || null, u.id, nombre]);
    });
    await auditar(db, req, 'rutina_hecha', { id: antes.id, codigo: antes.codigo });
    eventos.emitir({ tipo: 'rutina', unidadId: antes.unidadId, id: antes.id });
    return leerRutina(db, antes.id);
  });
}

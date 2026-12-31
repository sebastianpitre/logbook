// Mantenimiento preventivo programado y lista de chequeo de habitación. (La hoja de vida de los activos está en activos.js.)
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad, nombreActor } from './auth.js';
import { auditar } from './auditoria.js';
import { crearReporte, leerReporte, avisarNuevo } from './reportes.js';
import { crearRutina, leerRutina } from './rutinas.js';
import { hastaDe, limpiarLista, listaDe } from './logic/rutinas.js';
import { adjuntarFotos } from './fotos.js';
import { ABIERTOS } from './logic/constantes.js';
import { esFechaValida, hoyBogota, siguienteFecha } from './logic/fechas.js';
import { P } from './logic/permisos.js';
import { PERMISO_SQL, UNIDAD_SQL } from './comun.js';

export const ITEMS_CHEQUEO = [
  ['Luces y lámparas', 'Eléctrico', 'normal'],
  ['Tomas e interruptores', 'Eléctrico', 'normal'],
  ['Aire acondicionado y control', 'Aire acondicionado', 'urgente'],
  ['TV, control y señal', 'TV y señal', 'normal'],
  ['Ducha: presión y agua caliente', 'Plomería', 'urgente'],
  ['Sanitario y lavamanos sin fugas', 'Plomería', 'urgente'],
  ['Jacuzzi (si tiene)', 'Jacuzzi o sauna', 'normal'],
  ['Puerta, cerradura y seguro', 'Cerrajería', 'urgente'],
  ['Cama y mesas de noche', 'Mobiliario', 'normal'],
  ['Espejos y cortinas', 'Mobiliario', 'normal'],
  ['Paredes y pintura', 'Pintura', 'puede_esperar'],
];

/** Lista de chequeo inicial (solo si no hay ninguna). */
export async function sembrarChequeo(db) {
  const { rows: [n] } = await db.query('select count(*)::int as n from listas_chequeo');
  if (n.n) return;
  for (const [i, [nombre, cat, prioridad]] of ITEMS_CHEQUEO.entries()) {
    await db.query(`insert into listas_chequeo (nombre, categoria_id, prioridad, orden) values ($1, (select id from categorias where nombre = $2), $3, $4)`, [nombre, cat, prioridad, i]);
  }
}

/**
 * Crea las rutinas de los repetitivos que tocan hoy o antes y avanza la próxima fecha. §7: es una rutina (RUT-HOL-0001),
 * no un daño, y si el servidor estuvo apagado varios días solo queda la más reciente: no se acumulan.
 */
export async function generarPreventivos(db, { eventos }, { soloId = null, forzar = false } = {}) {
  const hoy = hoyBogota();
  const { rows } = await db.query(
    `select p.id from preventivos p join unidades u on u.id = p.unidad_id join ubicaciones ub on ub.id = p.ubicacion_id
      where p.activo and u.activa and ub.activa and ($2::boolean or p.proxima <= $1) and ($3::int is null or p.id = $3)`, [hoy, forzar, soloId]);
  const creados = [];
  for (const { id } of rows) {
    const nuevo = await tx(db, async (c) => {
      const { rows: [x] } = await c.query('select * from preventivos where id = $1 and activo and ($3::boolean or proxima <= $2) for update skip locked', [id, hoy, forzar]);
      if (!x) return null;
      const { rows: [resp] } = x.responsable_id ? await c.query('select id from usuarios where id = $1 and activo', [x.responsable_id]) : { rows: [] };
      let proxima = x.proxima, fecha = hoy, hasta = hoy;
      if (!forzar) {
        while (proxima <= hoy) { fecha = proxima; proxima = siguienteFecha(proxima, x.cada, x.unidad_tiempo); }
        hasta = hastaDe(fecha, x.cada, x.unidad_tiempo);
        await c.query(`update rutinas set estado = 'no_realizada' where preventivo_id = $1 and estado = 'pendiente'`, [x.id]);
      }
      const r = await crearRutina(c, { unidadId: x.unidad_id, ubicacionId: x.ubicacion_id, categoriaId: x.categoria_id, equipoId: x.equipo_id, titulo: x.titulo,
        descripcion: x.descripcion, preventivoId: x.id, responsableId: resp?.id || null, fecha, hasta, lista: listaDe(x.titulo, x.lista) });
      if (!forzar) {
        await c.query('update preventivos set proxima = $2, ultima_generacion = $3 where id = $1', [x.id, proxima, x.proxima]);
      } else await c.query('update preventivos set ultima_generacion = $2 where id = $1', [x.id, hoy]);
      return r.id;
    });
    if (nuevo) {
      const rut = await leerRutina(db, nuevo);
      eventos.emitir({ tipo: 'rutina', unidadId: rut.unidadId, id: rut.id });
      creados.push(rut);
    }
  }
  return creados;
}

const mapPreventivo = (r) => ({
  id: r.id, unidadId: r.unidad_id, unidad: r.unidad, ubicacionId: r.ubicacion_id, ubicacion: r.ubicacion, ubicacionClase: r.ubicacion_clase,
  equipoId: r.equipo_id, equipo: r.equipo, categoriaId: r.categoria_id, categoria: r.categoria, titulo: r.titulo, descripcion: r.descripcion,
  prioridad: r.prioridad, cada: r.cada, unidadTiempo: r.unidad_tiempo, proxima: r.proxima, responsableId: r.responsable_id, responsable: r.responsable,
  activo: r.activo, ultimaGeneracion: r.ultima_generacion, lista: listaDe(r.titulo, r.lista), ultimaRutina: r.ultimo_id ? { id: r.ultimo_id, codigo: r.ultimo_codigo, estado: r.ultimo_estado } : null,
});

export function rutasExtras(app, { db, eventos, notificar }) {

  // ---------- Mantenimiento preventivo
  const SQL_PREV = `select p.*, u.nombre as unidad, ub.nombre as ubicacion, ub.clase as ubicacion_clase, c.nombre as categoria, us.nombre as responsable,
      concat_ws(' · ', e.tipo, e.nombre) as equipo, ult.id as ultimo_id, ult.codigo as ultimo_codigo, ult.estado as ultimo_estado
    from preventivos p join unidades u on u.id = p.unidad_id join ubicaciones ub on ub.id = p.ubicacion_id join categorias c on c.id = p.categoria_id
    left join usuarios us on us.id = p.responsable_id left join equipos e on e.id = p.equipo_id
    left join lateral (select id, codigo, estado from rutinas r where r.preventivo_id = p.id order by r.id desc limit 1) ult on true`;

  app.get('/api/preventivos', async (req) => {
    if (!P.preventivo(req.usuario)) throw prohibido();
    const { rows } = await db.query(`${SQL_PREV} where ($1::boolean or p.unidad_id = any($2)) order by p.activo desc, p.proxima, p.titulo`, [req.usuario.todas, req.usuario.unidades]);
    return rows.map(mapPreventivo);
  });

  const esquemaPrev = { type: 'object', additionalProperties: false, properties: {
    ubicacionId: { type: 'integer' }, equipoId: { type: ['integer', 'null'] }, categoriaId: { type: 'integer' }, titulo: { type: 'string', minLength: 3, maxLength: 80 },
    descripcion: { type: ['string', 'null'], maxLength: 1000 }, prioridad: { type: 'string', maxLength: 20 }, cada: { type: 'integer', minimum: 1, maximum: 365 },
    unidadTiempo: { enum: ['dias', 'semanas', 'meses'] }, proxima: { type: 'string', maxLength: 10 }, responsableId: { type: ['integer', 'null'] }, activo: { type: 'boolean' },
    lista: { type: ['array', 'null'], maxItems: 15, items: { type: 'object', additionalProperties: false, properties: { clave: { type: 'string', maxLength: 40 }, texto: { type: 'string', maxLength: 80 }, tipo: { enum: ['si', 'numero', 'foto'] }, unidad: { type: 'string', maxLength: 12 } } } } } };
  const listaJson = (l) => { const x = limpiarLista(l); return x ? JSON.stringify(x) : null; };

  async function validarPrev(req, b, actual = {}) {
    const ubicacionId = b.ubicacionId ?? actual.ubicacion_id;
    const { rows: [ub] } = await db.query('select id, unidad_id from ubicaciones where id = $1', [ubicacionId]);
    if (!ub) throw invalido('Elija la ubicación.');
    exigirUnidad(req, ub.unidad_id);
    if (b.proxima != null && !esFechaValida(b.proxima)) throw invalido('Fecha inválida.');
    if (b.categoriaId && !(await db.query('select 1 from categorias where id = $1', [b.categoriaId])).rowCount) throw invalido('Categoría inválida.');
    if (b.prioridad && !(await db.query('select 1 from prioridades where codigo = $1', [b.prioridad])).rowCount) throw invalido('Prioridad inválida.');
    const equipoId = b.equipoId === undefined ? actual.equipo_id : b.equipoId;
    if (equipoId) {
      const { rows: [e] } = await db.query('select unidad_id from equipos where id = $1', [equipoId]);
      if (!e || e.unidad_id !== ub.unidad_id) throw invalido('El equipo no es de esa unidad.');
    }
    const resp = b.responsableId === undefined ? actual.responsable_id : b.responsableId;
    if (resp) {
      const { rows: [u] } = await db.query(`select 1 from usuarios p where p.id = $1 and p.activo and ${PERMISO_SQL('pendientes.trabajar', 'p')} and ${UNIDAD_SQL(2, 'p')}`, [resp, ub.unidad_id]);
      if (!u) throw invalido('Ese responsable no trabaja en esa unidad.');
    }
    return ub;
  }

  app.post('/api/preventivos', { schema: { body: { ...esquemaPrev, required: ['ubicacionId', 'categoriaId', 'titulo', 'prioridad', 'cada', 'unidadTiempo', 'proxima'] } } }, async (req) => {
    if (!P.preventivo(req.usuario)) throw prohibido();
    const b = req.body;
    const ub = await validarPrev(req, b);
    const { rows: [p] } = await db.query(`insert into preventivos (unidad_id, ubicacion_id, equipo_id, categoria_id, titulo, descripcion, prioridad, cada, unidad_tiempo, proxima, responsable_id, lista)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
    [ub.unidad_id, ub.id, b.equipoId || null, b.categoriaId, b.titulo.trim(), b.descripcion?.trim() || null, b.prioridad, b.cada, b.unidadTiempo, b.proxima, b.responsableId || null, listaJson(b.lista)]);
    await auditar(db, req, 'preventivo_creado', { id: p.id, titulo: b.titulo });
    return mapPreventivo((await db.query(`${SQL_PREV} where p.id = $1`, [p.id])).rows[0]);
  });

  app.put('/api/preventivos/:id', { schema: { body: esquemaPrev } }, async (req) => {
    if (!P.preventivo(req.usuario)) throw prohibido();
    const { rows: [actual] } = await db.query('select * from preventivos where id = $1', [Number(req.params.id) || 0]);
    if (!actual) throw noEncontrado();
    exigirUnidad(req, actual.unidad_id);
    const b = req.body;
    const ub = await validarPrev(req, b, actual);
    await db.query(`update preventivos set unidad_id = $2, ubicacion_id = $3, equipo_id = $4, categoria_id = coalesce($5, categoria_id), titulo = coalesce($6, titulo),
      descripcion = case when $7::boolean then $8 else descripcion end, prioridad = coalesce($9, prioridad), cada = coalesce($10, cada), unidad_tiempo = coalesce($11, unidad_tiempo),
      proxima = coalesce($12, proxima), responsable_id = $13, activo = coalesce($14, activo), lista = case when $15::boolean then $16 else lista end where id = $1`,
    [actual.id, ub.unidad_id, ub.id, b.equipoId === undefined ? actual.equipo_id : b.equipoId, b.categoriaId ?? null, b.titulo?.trim() ?? null, 'descripcion' in b,
      b.descripcion?.trim() || null, b.prioridad ?? null, b.cada ?? null, b.unidadTiempo ?? null, b.proxima ?? null,
      b.responsableId === undefined ? actual.responsable_id : b.responsableId, b.activo ?? null, 'lista' in b, listaJson(b.lista)]);
    await auditar(db, req, 'preventivo_editado', { id: actual.id, cambios: b });
    return mapPreventivo((await db.query(`${SQL_PREV} where p.id = $1`, [actual.id])).rows[0]);
  });

  // Crear ya una rutina para hoy (sin mover la programación)
  app.post('/api/preventivos/:id/generar', async (req) => {
    if (!P.preventivo(req.usuario)) throw prohibido();
    const { rows: [p] } = await db.query('select unidad_id, activo from preventivos where id = $1', [Number(req.params.id) || 0]);
    if (!p) throw noEncontrado();
    exigirUnidad(req, p.unidad_id);
    if (!p.activo) throw invalido('La tarea está desactivada.');
    const { rows: [ya] } = await db.query(`select codigo from rutinas where preventivo_id = $1 and estado = 'pendiente' and hasta >= $2`, [Number(req.params.id), hoyBogota()]);
    if (ya) throw invalido(`Ya está por hacer (${ya.codigo}).`);
    const [rep] = await generarPreventivos(db, { eventos }, { soloId: Number(req.params.id), forzar: true });
    return rep;
  });

  // ---------- Lista de chequeo
  app.get('/api/chequeo/items', async () => {
    const { rows } = await db.query(`select l.*, c.nombre as categoria from listas_chequeo l left join categorias c on c.id = l.categoria_id order by l.orden, l.id`);
    return rows.map((r) => ({ id: r.id, nombre: r.nombre, categoriaId: r.categoria_id, categoria: r.categoria, prioridad: r.prioridad, clase: r.clase, orden: r.orden, activo: r.activo }));
  });

  const esquemaItem = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 80 }, categoriaId: { type: 'integer' }, prioridad: { type: 'string', maxLength: 20 },
    clase: { enum: ['habitacion', 'area', 'ambas'] }, orden: { type: 'integer' }, activo: { type: 'boolean' } } };
  app.post('/api/chequeo/items', { schema: { body: { ...esquemaItem, required: ['nombre', 'categoriaId'] } } }, async (req) => {
    if (!P.editarChequeo(req.usuario)) throw prohibido();
    const b = req.body;
    const { rows: [r] } = await db.query(`insert into listas_chequeo (nombre, categoria_id, prioridad, clase, orden) values ($1, $2, $3, $4, (select coalesce(max(orden), 0) + 1 from listas_chequeo)) returning id`,
      [b.nombre.trim(), b.categoriaId, b.prioridad || 'normal', b.clase || 'habitacion']);
    await auditar(db, req, 'chequeo_item', { id: r.id, nombre: b.nombre });
    return { id: r.id };
  });
  app.put('/api/chequeo/items/:id', { schema: { body: esquemaItem } }, async (req) => {
    if (!P.editarChequeo(req.usuario)) throw prohibido();
    const b = req.body;
    const r = await db.query(`update listas_chequeo set nombre = coalesce($2, nombre), categoria_id = coalesce($3, categoria_id), prioridad = coalesce($4, prioridad),
      clase = coalesce($5, clase), orden = coalesce($6, orden), activo = coalesce($7, activo) where id = $1`,
    [Number(req.params.id) || 0, b.nombre?.trim() ?? null, b.categoriaId ?? null, b.prioridad ?? null, b.clase ?? null, b.orden ?? null, b.activo ?? null]);
    if (!r.rowCount) throw noEncontrado();
    await auditar(db, req, 'chequeo_item', { id: Number(req.params.id), cambios: b });
    return { ok: true };
  });

  /** Guarda una revisión: cada ítem malo crea un pendiente (si ya hay uno abierto igual, no lo repite). */
  app.post('/api/chequeos', { schema: { body: { type: 'object', required: ['ubicacionId', 'resultados'], additionalProperties: false, properties: {
    ubicacionId: { type: 'integer' }, nombre: { type: ['string', 'null'], maxLength: 80 },
    resultados: { type: 'array', minItems: 1, maxItems: 60, items: { type: 'object', required: ['itemId', 'estado'], additionalProperties: false, properties: {
      itemId: { type: 'integer' }, estado: { enum: ['bien', 'malo', 'na'] }, nota: { type: ['string', 'null'], maxLength: 300 },
      fotos: { type: 'array', items: { type: 'integer' }, maxItems: 2 } } } } } } } }, async (req) => {
    const u = req.usuario;
    const b = req.body;
    if (!P.chequeo(u)) throw prohibido();
    const { rows: [ub] } = await db.query('select * from ubicaciones where id = $1 and activa', [b.ubicacionId]);
    if (!ub) throw invalido('La ubicación no existe o está desactivada.');
    exigirUnidad(req, ub.unidad_id);
    const nombre = nombreActor(u, b.nombre);
    if (u.compartido && !nombre) throw invalido('Escriba su nombre.');
    const { rows: items } = await db.query('select * from listas_chequeo where id = any($1)', [b.resultados.map((x) => x.itemId)]);
    const porId = new Map(items.map((x) => [x.id, x]));
    if (b.resultados.some((x) => !porId.has(x.itemId))) throw invalido('Hay un ítem que no existe.');
    const creados = [], existentes = [];
    const resultado = await tx(db, async (c) => {
      for (const x of b.resultados.filter((y) => y.estado === 'malo')) {
        const it = porId.get(x.itemId);
        const titulo = `${it.nombre}${x.nota?.trim() ? `: ${x.nota.trim()}` : ''}`.slice(0, 80);
        const { rows: [ya] } = await c.query(`select id, codigo from reportes where ubicacion_id = $1 and estado = any($2) and origen = 'chequeo' and titulo like $3 || '%' limit 1`,
          [ub.id, ABIERTOS, it.nombre]);
        if (ya) {
          existentes.push(ya);
          if (x.fotos?.length) {
            const { rows: [k] } = await c.query('insert into comentarios (reporte_id, usuario_id, nombre_actor, texto) values ($1, $2, $3, $4) returning id', [ya.id, u.id, nombre, `Sigue mal en la lista de chequeo${x.nota ? `: ${x.nota}` : ''}.`]);
            await adjuntarFotos(c, { ids: x.fotos, usuarioId: u.id, reporteId: ya.id, tipo: 'comentario', comentarioId: k.id });
          }
          continue;
        }
        const r = await crearReporte(c, {
          unidadId: ub.unidad_id, ubicacionId: ub.id, categoriaId: it.categoria_id || (await c.query(`select id from categorias where nombre = 'Otro'`)).rows[0]?.id,
          titulo, descripcion: 'Encontrado en la lista de chequeo de la habitación.', prioridad: it.prioridad, fotos: x.fotos || [], origen: 'chequeo', reportadoPor: u.id, nombreReportante: nombre,
        });
        creados.push(r);
      }
      const { rows: [ch] } = await c.query('insert into chequeos (ubicacion_id, usuario_id, nombre_actor, resultados, reportes) values ($1, $2, $3, $4, $5) returning id',
        [ub.id, u.id, nombre, JSON.stringify(b.resultados.map((x) => ({ itemId: x.itemId, item: porId.get(x.itemId).nombre, estado: x.estado, nota: x.nota || null }))), [...creados, ...existentes].map((x) => x.id)]);
      return ch.id;
    });
    for (const r of creados) {
      const rep = await leerReporte(db, r.id);
      eventos.emitir({ tipo: 'reporte', unidadId: rep.unidadId, id: rep.id });
      await avisarNuevo(db, notificar, rep, u.id);
    }
    return { id: resultado, creados, existentes };
  });
}

// Fase 3: mantenimiento preventivo programado, hoja de vida de equipos y lista de chequeo de habitación.
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad } from './auth.js';
import { auditar } from './auditoria.js';
import { SQL_REPORTE, mapReporte, entero } from './comun.js';
import { crearReporte, leerReporte, avisarNuevo } from './reportes.js';
import { adjuntarFotos } from './fotos.js';
import { ABIERTOS, TIPOS_EQUIPO } from './logic/constantes.js';
import { esFechaValida, hoyBogota, siguienteFecha } from './logic/fechas.js';
import { P } from './logic/permisos.js';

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

/** Crea los pendientes de las tareas preventivas que vencen hoy o antes. Avanza la próxima fecha. */
export async function generarPreventivos(db, { eventos, notificar }, { soloId = null, forzar = false } = {}) {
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
      const r = await crearReporte(c, {
        unidadId: x.unidad_id, ubicacionId: x.ubicacion_id, categoriaId: x.categoria_id, equipoId: x.equipo_id, titulo: x.titulo,
        descripcion: x.descripcion, prioridad: x.prioridad, fotos: [], origen: 'preventivo', preventivoId: x.id, reportadoPor: null, responsableId: resp?.id || null,
      });
      if (!forzar) {
        let proxima = x.proxima;
        while (proxima <= hoy) proxima = siguienteFecha(proxima, x.cada, x.unidad_tiempo);
        await c.query('update preventivos set proxima = $2, ultima_generacion = $3 where id = $1', [x.id, proxima, x.proxima]);
      } else await c.query('update preventivos set ultima_generacion = $2 where id = $1', [x.id, hoy]);
      return r.id;
    });
    if (nuevo) {
      const rep = await leerReporte(db, nuevo);
      eventos.emitir({ tipo: 'reporte', unidadId: rep.unidadId, id: rep.id });
      await avisarNuevo(db, notificar, rep, null);
      creados.push(rep);
    }
  }
  return creados;
}

const mapPreventivo = (r) => ({
  id: r.id, unidadId: r.unidad_id, unidad: r.unidad, ubicacionId: r.ubicacion_id, ubicacion: r.ubicacion, ubicacionClase: r.ubicacion_clase,
  equipoId: r.equipo_id, equipo: r.equipo, categoriaId: r.categoria_id, categoria: r.categoria, titulo: r.titulo, descripcion: r.descripcion,
  prioridad: r.prioridad, cada: r.cada, unidadTiempo: r.unidad_tiempo, proxima: r.proxima, responsableId: r.responsable_id, responsable: r.responsable,
  activo: r.activo, ultimaGeneracion: r.ultima_generacion, ultimoReporte: r.ultimo_id ? { id: r.ultimo_id, codigo: r.ultimo_codigo, estado: r.ultimo_estado } : null,
});

const mapEquipo = (r) => ({
  id: r.id, unidadId: r.unidad_id, unidad: r.unidad, ubicacionId: r.ubicacion_id, ubicacion: r.ubicacion, ubicacionClase: r.ubicacion_clase,
  tipo: r.tipo, nombre: r.nombre, marca: r.marca, modelo: r.modelo, serie: r.serie, fechaCompra: r.fecha_compra, garantiaHasta: r.garantia_hasta,
  notas: r.notas, activo: r.activo, arreglos: r.arreglos ?? 0, abiertos: r.abiertos ?? 0, costo: Number(r.costo ?? 0),
});

export function rutasExtras(app, { db, eventos, notificar }) {
  const avisoCambio = () => eventos.emitir({ tipo: 'catalogo' });

  // ---------- Mantenimiento preventivo
  const SQL_PREV = `select p.*, u.nombre as unidad, ub.nombre as ubicacion, ub.clase as ubicacion_clase, c.nombre as categoria, us.nombre as responsable,
      concat_ws(' · ', e.tipo, e.nombre) as equipo, ult.id as ultimo_id, ult.codigo as ultimo_codigo, ult.estado as ultimo_estado
    from preventivos p join unidades u on u.id = p.unidad_id join ubicaciones ub on ub.id = p.ubicacion_id join categorias c on c.id = p.categoria_id
    left join usuarios us on us.id = p.responsable_id left join equipos e on e.id = p.equipo_id
    left join lateral (select id, codigo, estado from reportes r where r.preventivo_id = p.id order by r.id desc limit 1) ult on true`;

  app.get('/api/preventivos', async (req) => {
    if (!P.preventivo(req.usuario.rol)) throw prohibido();
    const { rows } = await db.query(`${SQL_PREV} where ($1::boolean or p.unidad_id = any($2)) order by p.activo desc, p.proxima, p.titulo`, [req.usuario.todas, req.usuario.unidades]);
    return rows.map(mapPreventivo);
  });

  const esquemaPrev = { type: 'object', additionalProperties: false, properties: {
    ubicacionId: { type: 'integer' }, equipoId: { type: ['integer', 'null'] }, categoriaId: { type: 'integer' }, titulo: { type: 'string', minLength: 3, maxLength: 80 },
    descripcion: { type: ['string', 'null'], maxLength: 1000 }, prioridad: { type: 'string', maxLength: 20 }, cada: { type: 'integer', minimum: 1, maximum: 365 },
    unidadTiempo: { enum: ['dias', 'semanas', 'meses'] }, proxima: { type: 'string', maxLength: 10 }, responsableId: { type: ['integer', 'null'] }, activo: { type: 'boolean' } } };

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
      const { rows: [u] } = await db.query(`select 1 from usuarios p where p.id = $1 and p.activo and p.rol in ('operador','jefe')
        and (p.todas_unidades or exists (select 1 from usuario_unidades x where x.usuario_id = p.id and x.unidad_id = $2))`, [resp, ub.unidad_id]);
      if (!u) throw invalido('Ese responsable no trabaja en esa unidad.');
    }
    return ub;
  }

  app.post('/api/preventivos', { schema: { body: { ...esquemaPrev, required: ['ubicacionId', 'categoriaId', 'titulo', 'prioridad', 'cada', 'unidadTiempo', 'proxima'] } } }, async (req) => {
    if (!P.preventivo(req.usuario.rol)) throw prohibido();
    const b = req.body;
    const ub = await validarPrev(req, b);
    const { rows: [p] } = await db.query(`insert into preventivos (unidad_id, ubicacion_id, equipo_id, categoria_id, titulo, descripcion, prioridad, cada, unidad_tiempo, proxima, responsable_id)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [ub.unidad_id, ub.id, b.equipoId || null, b.categoriaId, b.titulo.trim(), b.descripcion?.trim() || null, b.prioridad, b.cada, b.unidadTiempo, b.proxima, b.responsableId || null]);
    await auditar(db, req, 'preventivo_creado', { id: p.id, titulo: b.titulo });
    return mapPreventivo((await db.query(`${SQL_PREV} where p.id = $1`, [p.id])).rows[0]);
  });

  app.put('/api/preventivos/:id', { schema: { body: esquemaPrev } }, async (req) => {
    if (!P.preventivo(req.usuario.rol)) throw prohibido();
    const { rows: [actual] } = await db.query('select * from preventivos where id = $1', [Number(req.params.id) || 0]);
    if (!actual) throw noEncontrado();
    exigirUnidad(req, actual.unidad_id);
    const b = req.body;
    const ub = await validarPrev(req, b, actual);
    await db.query(`update preventivos set unidad_id = $2, ubicacion_id = $3, equipo_id = $4, categoria_id = coalesce($5, categoria_id), titulo = coalesce($6, titulo),
      descripcion = case when $7::boolean then $8 else descripcion end, prioridad = coalesce($9, prioridad), cada = coalesce($10, cada), unidad_tiempo = coalesce($11, unidad_tiempo),
      proxima = coalesce($12, proxima), responsable_id = $13, activo = coalesce($14, activo) where id = $1`,
    [actual.id, ub.unidad_id, ub.id, b.equipoId === undefined ? actual.equipo_id : b.equipoId, b.categoriaId ?? null, b.titulo?.trim() ?? null, 'descripcion' in b,
      b.descripcion?.trim() || null, b.prioridad ?? null, b.cada ?? null, b.unidadTiempo ?? null, b.proxima ?? null,
      b.responsableId === undefined ? actual.responsable_id : b.responsableId, b.activo ?? null]);
    await auditar(db, req, 'preventivo_editado', { id: actual.id, cambios: b });
    return mapPreventivo((await db.query(`${SQL_PREV} where p.id = $1`, [actual.id])).rows[0]);
  });

  // Crear ya el pendiente (sin mover la programación)
  app.post('/api/preventivos/:id/generar', async (req) => {
    if (!P.preventivo(req.usuario.rol)) throw prohibido();
    const { rows: [p] } = await db.query('select unidad_id, activo from preventivos where id = $1', [Number(req.params.id) || 0]);
    if (!p) throw noEncontrado();
    exigirUnidad(req, p.unidad_id);
    if (!p.activo) throw invalido('La tarea está desactivada.');
    const [rep] = await generarPreventivos(db, { eventos, notificar }, { soloId: Number(req.params.id), forzar: true });
    return rep;
  });

  // ---------- Equipos (hoja de vida)
  const SQL_EQ = `select e.*, u.nombre as unidad, ub.nombre as ubicacion, ub.clase as ubicacion_clase,
      (select count(*) from reportes r where r.equipo_id = e.id and r.estado <> 'anulado')::int as arreglos,
      (select count(*) from reportes r where r.equipo_id = e.id and r.estado = any($3))::int as abiertos,
      (select coalesce(sum(r.costo_contratista), 0) + coalesce((select sum(m.cantidad * m.valor_unitario) from materiales m join reportes r2 on r2.id = m.reporte_id where r2.equipo_id = e.id and r2.estado <> 'anulado'), 0)
         from reportes r where r.equipo_id = e.id and r.estado <> 'anulado') as costo
    from equipos e join unidades u on u.id = e.unidad_id left join ubicaciones ub on ub.id = e.ubicacion_id
    where ($1::boolean or e.unidad_id = any($2))`;

  app.get('/api/equipos', async (req) => {
    const q = req.query;
    const val = [req.usuario.todas, req.usuario.unidades, ABIERTOS];
    let extra = '';
    if (entero(q.ubicacion)) { val.push(entero(q.ubicacion)); extra += ` and e.ubicacion_id = $${val.length} and e.activo`; }
    else if (!P.equipos(req.usuario.rol)) throw prohibido();
    if (entero(q.unidad)) { val.push(entero(q.unidad)); extra += ` and e.unidad_id = $${val.length}`; }
    if (q.todos !== '1' && !entero(q.ubicacion)) extra += ' and e.activo';
    const { rows } = await db.query(`${SQL_EQ}${extra} order by u.nombre, e.tipo, ub.nombre nulls first, e.nombre`, val);
    return rows.map(mapEquipo);
  });

  app.get('/api/equipos/:id', async (req) => {
    if (!P.equipos(req.usuario.rol)) throw prohibido();
    const { rows: [e] } = await db.query(`${SQL_EQ} and e.id = $4`, [req.usuario.todas, req.usuario.unidades, ABIERTOS, Number(req.params.id) || 0]);
    if (!e) throw noEncontrado('El equipo no existe o no es de sus unidades.');
    const { rows: reps } = await db.query(`${SQL_REPORTE} where r.equipo_id = $1 order by r.creado desc`, [e.id]);
    const { rows: prevs } = await db.query(`${SQL_PREV} where p.equipo_id = $1 order by p.proxima`, [e.id]);
    return { ...mapEquipo(e), reportes: reps.map(mapReporte), preventivos: prevs.map(mapPreventivo) };
  });

  const esquemaEq = { type: 'object', additionalProperties: false, properties: {
    unidadId: { type: 'integer' }, ubicacionId: { type: ['integer', 'null'] }, tipo: { type: 'string', minLength: 2, maxLength: 40 }, nombre: { type: ['string', 'null'], maxLength: 60 },
    marca: { type: ['string', 'null'], maxLength: 60 }, modelo: { type: ['string', 'null'], maxLength: 60 }, serie: { type: ['string', 'null'], maxLength: 60 },
    fechaCompra: { type: ['string', 'null'], maxLength: 10 }, garantiaHasta: { type: ['string', 'null'], maxLength: 10 }, notas: { type: ['string', 'null'], maxLength: 1000 }, activo: { type: 'boolean' } } };
  const fecha = (v) => { if (v == null || v === '') return null; if (!esFechaValida(v)) throw invalido('Fecha inválida.'); return v; };
  const txt = (v) => (v == null ? null : String(v).trim() || null);

  async function validarEq(req, b, actual = {}) {
    const unidadId = b.unidadId ?? actual.unidad_id;
    exigirUnidad(req, unidadId);
    const ubicacionId = b.ubicacionId === undefined ? actual.ubicacion_id : b.ubicacionId;
    if (ubicacionId) {
      const { rows: [ub] } = await db.query('select unidad_id from ubicaciones where id = $1', [ubicacionId]);
      if (!ub || ub.unidad_id !== unidadId) throw invalido('La ubicación no es de esa unidad.');
    }
    return { unidadId, ubicacionId: ubicacionId || null };
  }

  app.post('/api/equipos', { schema: { body: { ...esquemaEq, required: ['unidadId', 'tipo'] } } }, async (req) => {
    if (!P.editarEquipos(req.usuario.rol)) throw prohibido();
    const b = req.body;
    const v = await validarEq(req, b);
    const { rows: [e] } = await db.query(`insert into equipos (unidad_id, ubicacion_id, tipo, nombre, marca, modelo, serie, fecha_compra, garantia_hasta, notas)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`, [v.unidadId, v.ubicacionId, b.tipo.trim(), txt(b.nombre), txt(b.marca), txt(b.modelo), txt(b.serie), fecha(b.fechaCompra), fecha(b.garantiaHasta), txt(b.notas)]);
    await auditar(db, req, 'equipo_creado', { id: e.id, tipo: b.tipo, nombre: b.nombre });
    avisoCambio();
    return { id: e.id };
  });

  app.put('/api/equipos/:id', { schema: { body: esquemaEq } }, async (req) => {
    if (!P.editarEquipos(req.usuario.rol)) throw prohibido();
    const { rows: [actual] } = await db.query('select * from equipos where id = $1', [Number(req.params.id) || 0]);
    if (!actual) throw noEncontrado();
    exigirUnidad(req, actual.unidad_id);
    const b = req.body;
    const v = await validarEq(req, b, actual);
    const has = (k) => k in b;
    await db.query(`update equipos set unidad_id = $2, ubicacion_id = $3, tipo = coalesce($4, tipo),
      nombre = case when $5 then $6 else nombre end, marca = case when $7 then $8 else marca end, modelo = case when $9 then $10 else modelo end,
      serie = case when $11 then $12 else serie end, fecha_compra = case when $13 then $14::date else fecha_compra end,
      garantia_hasta = case when $15 then $16::date else garantia_hasta end, notas = case when $17 then $18 else notas end, activo = coalesce($19, activo) where id = $1`,
    [actual.id, v.unidadId, v.ubicacionId, txt(b.tipo), has('nombre'), txt(b.nombre), has('marca'), txt(b.marca), has('modelo'), txt(b.modelo), has('serie'), txt(b.serie),
      has('fechaCompra'), fecha(b.fechaCompra), has('garantiaHasta'), fecha(b.garantiaHasta), has('notas'), txt(b.notas), b.activo ?? null]);
    await auditar(db, req, 'equipo_editado', { id: actual.id, cambios: b });
    avisoCambio();
    return { ok: true };
  });

  app.get('/api/tipos-equipo', async () => TIPOS_EQUIPO);

  // ---------- Lista de chequeo
  app.get('/api/chequeo/items', async () => {
    const { rows } = await db.query(`select l.*, c.nombre as categoria from listas_chequeo l left join categorias c on c.id = l.categoria_id order by l.orden, l.id`);
    return rows.map((r) => ({ id: r.id, nombre: r.nombre, categoriaId: r.categoria_id, categoria: r.categoria, prioridad: r.prioridad, clase: r.clase, orden: r.orden, activo: r.activo }));
  });

  const esquemaItem = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 80 }, categoriaId: { type: 'integer' }, prioridad: { type: 'string', maxLength: 20 },
    clase: { enum: ['habitacion', 'area', 'ambas'] }, orden: { type: 'integer' }, activo: { type: 'boolean' } } };
  app.post('/api/chequeo/items', { schema: { body: { ...esquemaItem, required: ['nombre', 'categoriaId'] } } }, async (req) => {
    if (!P.editarChequeo(req.usuario.rol)) throw prohibido();
    const b = req.body;
    const { rows: [r] } = await db.query(`insert into listas_chequeo (nombre, categoria_id, prioridad, clase, orden) values ($1, $2, $3, $4, (select coalesce(max(orden), 0) + 1 from listas_chequeo)) returning id`,
      [b.nombre.trim(), b.categoriaId, b.prioridad || 'normal', b.clase || 'habitacion']);
    await auditar(db, req, 'chequeo_item', { id: r.id, nombre: b.nombre });
    return { id: r.id };
  });
  app.put('/api/chequeo/items/:id', { schema: { body: esquemaItem } }, async (req) => {
    if (!P.editarChequeo(req.usuario.rol)) throw prohibido();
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
    const { rows: [ub] } = await db.query('select * from ubicaciones where id = $1 and activa', [b.ubicacionId]);
    if (!ub) throw invalido('La ubicación no existe o está desactivada.');
    exigirUnidad(req, ub.unidad_id);
    const nombre = u.compartido ? (b.nombre?.trim() || null) : null;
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

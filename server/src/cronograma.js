// Cronograma anual de mantenimientos: planes que se repiten, tareas programadas que se generan solas, ejecución activo
// por activo (también sin señal), reprogramación de lo no realizado, verificación, exportación y avisos.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad, nombreActor } from './auth.js';
import { auditar } from './auditoria.js';
import { usuariosDeUnidad, leerEmpresa, entero, PERMISO_SQL, UNIDAD_SQL, quien } from './comun.js';
import { crearReporte, leerReporte, avisarNuevo } from './reportes.js';
import { nuevoCodigo, actualizarEstadoPorReportes } from './activos.js';
import { esJpeg } from './logic/jpeg.js';
import { esFechaValida, hoyBogota, sumarDias, fechaBogota } from './logic/fechas.js';
import { P } from './logic/permisos.js';
import {
  FRECUENCIAS, fechasDelAnio, generarSiguiente, nombreTarea, estadoTarea, fechaLimite, visibleDesde, cumplimientoCronograma, validarRegistro,
  PLANTILLAS_INICIALES, RESULTADOS, NOMBRE_FRECUENCIA, grupoLista, resumenLista } from './logic/cronograma.js';
import { validarCampos } from './logic/activos.js';
import { moverInventario, valorarMateriales } from './inventario.js';
import { registrarDocumento, quienGenera, nombreArchivo } from './formatos.js';
import { pdfCronograma } from './pdf.js';

const anioDe = (f) => Number(String(f).slice(0, 4));

// ---------- Plantillas iniciales (sección 4.3)
export async function sembrarPlantillas(db) {
  const { rows: [n] } = await db.query('select count(*)::int as n from plantillas');
  if (n.n) return;
  for (const [i, p] of PLANTILLAS_INICIALES.entries()) {
    await db.query(`insert into plantillas (nombre, codigo, clase_id, actividades, mediciones, campos, requiere_certificado, referencia, orden)
      values ($1, $2, (select id from clases_activo where sigla = $3), $4, $5, $6, $7, $8, $9)`,
    [p.nombre, p.codigo, p.clase, JSON.stringify(p.actividades), JSON.stringify(p.mediciones), JSON.stringify(p.campos || []), !!p.certificado, p.referencia, i + 1]);
  }
}

export const mapPlan = (r) => ({
  id: r.id, unidadId: r.unidad_id, unidad: r.unidad, sigla: r.sigla, nombre: r.nombre, claseId: r.clase_id, clase: r.clase, alcance: r.alcance, activos: r.activos || [],
  frecuencia: r.frecuencia, nombreFrecuencia: NOMBRE_FRECUENCIA[r.frecuencia], inicio: r.inicio, cadaDias: r.cada_dias, fechasManual: r.fechas_manual || [], duracionDias: r.duracion_dias,
  responsableTipo: r.responsable_tipo, responsableId: r.responsable_id, responsable: r.responsable_tipo === 'externo' ? r.proveedor : r.responsable, proveedorId: r.proveedor_id, proveedor: r.proveedor,
  plantillaId: r.plantilla_id, plantilla: r.plantilla, formatoCodigo: r.formato_codigo, actividades: r.actividades || [], mediciones: r.mediciones || [], campos: r.campos || [],
  fotos: r.fotos, materiales: r.materiales, costoEstimado: Number(r.costo_estimado || 0), diasAviso: r.dias_aviso, activo: r.activo, actualizado: r.actualizado,
  nActivos: r.n_activos ?? null, requiereCertificado: r.requiere_certificado ?? false,
});

const SQL_PLAN = `
select p.*, u.nombre as unidad, u.sigla, ca.nombre as clase, us.nombre as responsable, pv.nombre as proveedor, pl.nombre as plantilla, pl.codigo as formato_codigo,
       coalesce(pl.requiere_certificado, false) as requiere_certificado,
       (case when p.alcance = 'seleccion' then (select count(*) from equipos e where e.id = any(p.activos) and e.estado <> 'dado_de_baja')
             else (select count(*) from equipos e where e.unidad_id = p.unidad_id and e.clase_id = p.clase_id and e.estado <> 'dado_de_baja') end)::int as n_activos
  from planes p join unidades u on u.id = p.unidad_id left join clases_activo ca on ca.id = p.clase_id left join usuarios us on us.id = p.responsable_id
  left join proveedores pv on pv.id = p.proveedor_id left join plantillas pl on pl.id = p.plantilla_id`;

/** Activos que entran en una tarea del plan (los dados de baja no). */
async function activosDelPlan(c, plan) {
  const { rows } = plan.alcance === 'seleccion'
    ? await c.query(`select id from equipos where id = any($1) and unidad_id = $2 and estado <> 'dado_de_baja' order by id`, [plan.activos || [], plan.unidad_id])
    : await c.query(`select id from equipos where unidad_id = $1 and clase_id = $2 and estado <> 'dado_de_baja' order by id`, [plan.unidad_id, plan.clase_id]);
  return rows.map((r) => r.id);
}

async function subirVersion(c, unidadId, anio) {
  await c.query(`insert into cronogramas (unidad_id, anio) values ($1, $2)
    on conflict (unidad_id, anio) do update set version = cronogramas.version + 1, actualizado = now()`, [unidadId, anio]);
}

/**
 * Crea las tareas del año que falten y cancela las que ya no corresponden (solo las futuras que nadie ha tocado ni
 * movido). Idempotente. Devuelve el número de cambios.
 */
export async function generarTareas(c, planId, anio, hoy = hoyBogota()) {
  const { rows: [plan] } = await c.query('select p.*, u.nombre as unidad from planes p join unidades u on u.id = p.unidad_id where p.id = $1', [planId]);
  if (!plan) return 0;
  const fechas = plan.activo ? fechasDelAnio({ frecuencia: plan.frecuencia, inicio: plan.inicio, cadaDias: plan.cada_dias, fechasManual: plan.fechas_manual }, anio) : [];
  const { rows: existentes } = await c.query(`select t.*, (select count(*) from tarea_activos x where x.tarea_id = t.id)::int as marcados from tareas_programadas t
    where t.plan_id = $1 and t.reprogramacion_de is null and extract(year from t.fecha_original) = $2`, [planId, anio]);
  const porFecha = new Map(existentes.map((t) => [t.fecha_original, t]));
  let cambios = 0;
  for (const [i, f] of fechas.entries()) {
    const nombre = nombreTarea(plan.nombre, plan.frecuencia, plan.unidad, f, i + 1);
    const t = porFecha.get(f);
    if (!t) {
      if (f < hoy && anio === anioDe(hoy) && plan.creado && String(plan.creado.toISOString?.() ?? plan.creado).slice(0, 10) > f) continue; // no se crean tareas atrasadas de un plan nuevo
      const codigo = await nuevoCodigo(c, plan.unidad_id, 'MP');
      await c.query(`insert into tareas_programadas (plan_id, unidad_id, codigo, nombre, fecha, fecha_original) values ($1, $2, $3, $4, $5, $5)
        on conflict do nothing`, [planId, plan.unidad_id, codigo, nombre, f]);
      cambios++;
    } else if (t.estado === 'cancelada' && !t.marcados) {
      await c.query(`update tareas_programadas set estado = 'programada', nombre = $2, actualizado = now() where id = $1`, [t.id, nombre]); cambios++;
    } else if (t.estado === 'programada' && t.nombre !== nombre) {
      await c.query('update tareas_programadas set nombre = $2 where id = $1', [t.id, nombre]);
    }
  }
  const validas = new Set(fechas);
  for (const t of existentes) {
    if (!validas.has(t.fecha_original) && t.estado === 'programada' && !t.marcados && t.fecha >= hoy && t.fecha === t.fecha_original) {
      await c.query(`update tareas_programadas set estado = 'cancelada', actualizado = now() where id = $1`, [t.id]);
      cambios++;
    }
  }
  if (cambios) await subirVersion(c, plan.unidad_id, anio);
  return cambios;
}

/** Genera el año en curso y el siguiente: desde noviembre, o antes si ya se había generado a mano (para que los cambios del plan también le lleguen). */
export async function regenerarPlan(c, planId, hoy = hoyBogota()) {
  let n = await generarTareas(c, planId, anioDe(hoy), hoy);
  const siguiente = anioDe(hoy) + 1;
  const yaTiene = async () => (await c.query('select 1 from tareas_programadas where plan_id = $1 and extract(year from fecha_original) = $2 limit 1', [planId, siguiente])).rowCount > 0;
  if (generarSiguiente(hoy) || await yaTiene()) n += await generarTareas(c, planId, siguiente, hoy);
  return n;
}

export function mapTarea(t, hoy = hoyBogota()) {
  const base = { id: t.id, planId: t.plan_id, unidadId: t.unidad_id, unidad: t.unidad, sigla: t.sigla, codigo: t.codigo, nombre: t.nombre, fecha: t.fecha, fechaOriginal: t.fecha_original,
    motivoCambio: t.motivo_cambio, estado: t.estado, duracionDias: t.duracion_dias, diasAviso: t.dias_aviso, reprogramacionDe: t.reprogramacion_de, iniciadaEn: t.iniciada_en,
    terminadaEn: t.terminada_en, terminadaDia: t.terminada_en ? fechaBogota(t.terminada_en) : null, verificadaEn: t.verificada_en, nota: t.nota, plan: t.plan, claseId: t.clase_id, clase: t.clase, responsableTipo: t.responsable_tipo,
    responsableId: t.responsable_id, responsable: t.responsable_tipo === 'externo' ? t.proveedor : t.responsable, terminadaPor: t.terminada_por_nombre, verificadaPor: t.verificada_por_nombre,
    costo: Number(t.costo || 0), marcados: t.marcados ?? 0, noRealizados: t.no_realizados ?? 0 };
  base.total = t.activos ? t.activos.length : t.n_activos ?? 0;
  base.estadoVisible = estadoTarea(base, hoy);
  base.fechaLimite = fechaLimite(base);
  base.visibleDesde = visibleDesde(base);
  return base;
}

const SQL_TAREA = `
select t.*, u.nombre as unidad, u.sigla, p.nombre as plan, p.clase_id, ca.nombre as clase, p.duracion_dias, p.dias_aviso, p.responsable_tipo, p.responsable_id, p.alcance, p.proveedor_id as plan_proveedor_id,
       us.nombre as responsable, pv.nombre as proveedor, tp.nombre as terminada_por_nombre, vp.nombre as verificada_por_nombre,
       (select count(*) from tarea_activos x where x.tarea_id = t.id)::int as marcados,
       (select count(*) from tarea_activos x where x.tarea_id = t.id and x.resultado = 'no_realizado')::int as no_realizados,
       (select coalesce(sum(x.costo), 0) from tarea_activos x where x.tarea_id = t.id) as costo,
       (case when p.alcance = 'seleccion' then (select count(*) from equipos e where e.id = any(p.activos) and e.estado <> 'dado_de_baja')
             else (select count(*) from equipos e where e.unidad_id = p.unidad_id and e.clase_id = p.clase_id and e.estado <> 'dado_de_baja') end)::int as n_activos
  from tareas_programadas t join planes p on p.id = t.plan_id join unidades u on u.id = t.unidad_id left join clases_activo ca on ca.id = p.clase_id
  left join usuarios us on us.id = p.responsable_id left join proveedores pv on pv.id = p.proveedor_id
  left join usuarios tp on tp.id = t.terminada_por left join usuarios vp on vp.id = t.verificada_por`;

/** Lee las tareas de una o varias unidades y un año, con filtros. */
export async function leerCronograma(db, u, { unidades, anio, clase, responsable, estado, desde, hasta }) {
  const cond = ['t.unidad_id = any($1)', `t.estado <> 'cancelada'`];
  const val = [unidades];
  const add = (sql, v) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };
  if (anio) add('extract(year from t.fecha) = ?', anio);
  if (entero(clase)) add('p.clase_id = ?', entero(clase));
  if (responsable) {
    if (String(responsable).startsWith('p')) add(`p.responsable_tipo = 'externo' and p.proveedor_id = ?`, entero(String(responsable).slice(1)));
    else add(`p.responsable_tipo = 'interno' and p.responsable_id = ?`, entero(responsable));
  }
  if (esFechaValida(desde)) add('t.fecha >= ?', desde);
  if (esFechaValida(hasta)) add('t.fecha <= ?', hasta);
  const { rows } = await db.query(`${SQL_TAREA} where ${cond.join(' and ')} order by t.fecha, p.nombre`, val);
  const hoy = hoyBogota();
  let tareas = rows.map((t) => mapTarea(t, hoy));
  if (estado) tareas = tareas.filter((t) => t.estadoVisible === estado);
  const planIds = [...new Set(rows.map((r) => r.plan_id))];
  const { rows: planes } = await db.query(`${SQL_PLAN} where p.unidad_id = any($1) and (p.activo or p.id = any($2)) order by p.unidad_id, p.nombre`, [unidades, planIds]);
  const { rows: versiones } = await db.query('select unidad_id, version, actualizado from cronogramas where unidad_id = any($1) and anio = $2', [unidades, anio || anioDe(hoy)]);
  let lista = planes.map(mapPlan);
  if (entero(clase)) lista = lista.filter((p) => p.claseId === entero(clase));
  if (responsable) lista = lista.filter((p) => (String(responsable).startsWith('p') ? p.proveedorId === entero(String(responsable).slice(1)) : p.responsableId === entero(responsable)));
  if (estado) lista = lista.filter((p) => tareas.some((t) => t.planId === p.id));
  return { planes: lista, tareas, cumplimiento: cumplimientoCronograma(tareas, hoy), versiones: versiones.map((v) => ({ unidadId: v.unidad_id, version: v.version, actualizado: v.actualizado })) };
}

export function rutasCronograma(app, { db, eventos, dirFotos, notificar }) {
  const emitir = (unidadId, id = null) => eventos.emitir({ tipo: 'cronograma', unidadId, id });

  // ---------- Plantillas de formato
  const mapPlantilla = (r) => ({ id: r.id, nombre: r.nombre, codigo: r.codigo, version: r.version, fechaVersion: r.fecha_version, claseId: r.clase_id, actividades: r.actividades,
    mediciones: r.mediciones, campos: r.campos, fotos: r.fotos, requiereCertificado: r.requiere_certificado, referencia: r.referencia, activa: r.activa });
  app.get('/api/plantillas', async () => (await db.query('select * from plantillas order by activa desc, orden, nombre')).rows.map(mapPlantilla));
  const esquemaPlantilla = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 80 }, codigo: { type: 'string', minLength: 2, maxLength: 30 }, version: { type: 'string', minLength: 1, maxLength: 10 },
    fechaVersion: { type: 'string', maxLength: 10 }, claseId: { type: ['integer', 'null'] }, actividades: { type: 'array', maxItems: 40 }, mediciones: { type: 'array', maxItems: 20 },
    campos: { type: 'array', maxItems: 20 }, fotos: { enum: ['no', 'opcionales', 'obligatorias'] }, requiereCertificado: { type: 'boolean' },
    referencia: { type: ['string', 'null'], maxLength: 500 }, activa: { type: 'boolean' } } };
  const limpiarPlantilla = (b) => {
    const actividades = (b.actividades || []).map((a, i) => ({ clave: String(a.clave || `a${i + 1}`).slice(0, 20), texto: String(a.texto || '').trim().slice(0, 150) })).filter((a) => a.texto);
    const claves = new Set();
    for (const a of actividades) { if (claves.has(a.clave)) a.clave = `a${claves.size + 1}x`; claves.add(a.clave); }
    const mediciones = (b.mediciones || []).map((m, i) => ({ clave: String(m.clave || `m${i + 1}`).slice(0, 20), nombre: String(m.nombre || '').trim().slice(0, 80),
      unidad: String(m.unidad || '').trim().slice(0, 12), obligatoria: !!m.obligatoria })).filter((m) => m.nombre);
    const v = validarCampos(b.campos || []);
    if (v.error) throw invalido(v.error);
    if (b.fechaVersion && !esFechaValida(b.fechaVersion)) throw invalido('Fecha de la versión inválida.');
    return { actividades, mediciones, campos: v.campos };
  };
  app.post('/api/plantillas', { schema: { body: { ...esquemaPlantilla, required: ['nombre', 'codigo'] } } }, async (req) => {
    if (!P.plantillas(req.usuario)) throw prohibido();
    const b = req.body;
    const l = limpiarPlantilla(b);
    const { rows: [r] } = await db.query(`insert into plantillas (nombre, codigo, version, fecha_version, clase_id, actividades, mediciones, campos, fotos, requiere_certificado, referencia, orden)
      values ($1,$2,$3,coalesce($4::date, current_date),$5,$6,$7,$8,$9,$10,$11,(select coalesce(max(orden),0)+1 from plantillas)) returning *`,
    [b.nombre.trim(), b.codigo.trim().toUpperCase(), b.version || '01', b.fechaVersion || null, b.claseId || null, JSON.stringify(l.actividades), JSON.stringify(l.mediciones),
      JSON.stringify(l.campos), b.fotos || 'opcionales', !!b.requiereCertificado, b.referencia?.trim() || null]);
    await auditar(db, req, 'plantilla_creada', { id: r.id, nombre: r.nombre, codigo: r.codigo });
    return mapPlantilla(r);
  });
  app.put('/api/plantillas/:id', { schema: { body: esquemaPlantilla } }, async (req) => {
    if (!P.plantillas(req.usuario)) throw prohibido();
    const { rows: [a] } = await db.query('select * from plantillas where id = $1', [Number(req.params.id) || 0]);
    if (!a) throw noEncontrado();
    const b = { ...mapPlantilla(a), ...req.body };
    const l = limpiarPlantilla(b);
    const { rows: [r] } = await db.query(`update plantillas set nombre = $2, codigo = $3, version = $4, fecha_version = $5, clase_id = $6, actividades = $7, mediciones = $8, campos = $9,
      fotos = $10, requiere_certificado = $11, referencia = $12, activa = $13 where id = $1 returning *`,
    [a.id, b.nombre.trim(), b.codigo.trim().toUpperCase(), b.version, b.fechaVersion, b.claseId || null, JSON.stringify(l.actividades), JSON.stringify(l.mediciones), JSON.stringify(l.campos),
      b.fotos, !!b.requiereCertificado, b.referencia?.trim() || null, b.activa]);
    await auditar(db, req, 'plantilla_editada', { id: r.id, nombre: r.nombre, codigo: r.codigo, version: r.version });
    return mapPlantilla(r);
  });

  // ---------- Planes
  app.get('/api/planes', async (req) => {
    if (!P.cronograma(req.usuario)) throw prohibido();
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    const u = req.usuario;
    const { rows } = await db.query(`${SQL_PLAN} where ($1::boolean or p.unidad_id = any($2)) and ($3::int is null or p.unidad_id = $3) order by p.activo desc, p.nombre`,
      [u.todas, u.unidades, unidad]);
    return rows.map(mapPlan);
  });
  app.get('/api/planes/:id', async (req) => {
    const { rows: [r] } = await db.query(`${SQL_PLAN} where p.id = $1`, [Number(req.params.id) || 0]);
    if (!r) throw noEncontrado('El plan no existe o fue eliminado.');
    exigirUnidad(req, r.unidad_id);
    return mapPlan(r);
  });

  const esquemaPlan = { type: 'object', additionalProperties: false, properties: {
    unidadId: { type: 'integer' }, nombre: { type: 'string', minLength: 3, maxLength: 100 }, claseId: { type: ['integer', 'null'] }, alcance: { enum: ['todos', 'seleccion'] },
    activos: { type: 'array', items: { type: 'integer' }, maxItems: 2000 }, frecuencia: { enum: FRECUENCIAS }, inicio: { type: ['string', 'null'], maxLength: 10 },
    cadaDias: { type: ['integer', 'null'], minimum: 1, maximum: 730 }, fechasManual: { type: 'array', maxItems: 366, items: { type: 'string', maxLength: 10 } },
    duracionDias: { type: 'integer', minimum: 1, maximum: 120 }, responsableTipo: { enum: ['interno', 'externo'] }, responsableId: { type: ['integer', 'null'] },
    proveedorId: { type: ['integer', 'null'] }, plantillaId: { type: ['integer', 'null'] }, actividades: { type: 'array', maxItems: 40 }, mediciones: { type: 'array', maxItems: 20 },
    campos: { type: 'array', maxItems: 20 }, fotos: { enum: ['no', 'opcionales', 'obligatorias'] }, materiales: { type: ['string', 'null'], maxLength: 1000 },
    costoEstimado: { type: ['number', 'null'], minimum: 0, maximum: 1e10 }, diasAviso: { type: 'integer', minimum: 0, maximum: 90 }, activo: { type: 'boolean' } } };

  async function validarPlan(c, req, b) {
    exigirUnidad(req, b.unidadId);
    if (b.frecuencia === 'manual') {
      const malas = (b.fechasManual || []).filter((f) => !(/^\d{2}-\d{2}$/.test(f) && esFechaValida(`2028-${f}`)) && !esFechaValida(f));
      if (!(b.fechasManual || []).length) throw invalido('Escriba al menos una fecha.');
      if (malas.length) throw invalido(`Fecha inválida: ${malas[0]}.`);
    } else if (!esFechaValida(b.inicio)) throw invalido('Escriba la fecha de inicio (la primera fecha del plan).');
    if (b.frecuencia === 'dias' && !b.cadaDias) throw invalido('Escriba cada cuántos días.');
    if (b.alcance === 'seleccion') {
      if (!(b.activos || []).length) throw invalido('Elija los activos incluidos.');
      const { rows } = await c.query('select count(*)::int as n from equipos where id = any($1) and unidad_id = $2', [b.activos, b.unidadId]);
      if (rows[0].n !== new Set(b.activos).size) throw invalido('Algún activo no es de esa unidad.');
    } else if (!b.claseId) throw invalido('Elija el tipo de activo.');
    if (b.responsableTipo === 'externo') {
      if (!b.proveedorId) throw invalido('Elija el proveedor responsable.');
      const { rows } = await c.query('select 1 from proveedores where id = $1 and activo', [b.proveedorId]);
      if (!rows.length) throw invalido('El proveedor no existe o está inactivo.');
    } else if (b.responsableId) {
      const { rows } = await c.query(`select 1 from usuarios u where u.id = $1 and u.activo and ${PERMISO_SQL('cronograma.ejecutar')} and ${UNIDAD_SQL(2)}`, [b.responsableId, b.unidadId]);
      if (!rows.length) throw invalido('El responsable no trabaja en esa unidad.');
    }
    const l = limpiarPlantilla(b);
    return l;
  }
  const valoresPlan = (b, l) => [b.unidadId, b.nombre.trim(), b.alcance === 'seleccion' ? (b.claseId || null) : b.claseId, b.alcance || 'todos', b.alcance === 'seleccion' ? [...new Set(b.activos)] : [],
    b.frecuencia, b.frecuencia === 'manual' ? null : b.inicio, b.frecuencia === 'dias' ? b.cadaDias : null, b.frecuencia === 'manual' ? [...new Set(b.fechasManual)].sort() : [],
    b.duracionDias || 1, b.responsableTipo || 'interno', b.responsableTipo === 'externo' ? null : b.responsableId || null, b.responsableTipo === 'externo' ? b.proveedorId : null,
    b.plantillaId || null, JSON.stringify(l.actividades), JSON.stringify(l.mediciones), JSON.stringify(l.campos), b.fotos || 'opcionales', b.materiales?.trim() || null,
    b.costoEstimado || 0, b.diasAviso ?? 7];

  app.post('/api/planes', { schema: { body: { ...esquemaPlan, required: ['unidadId', 'nombre', 'frecuencia'] } } }, async (req) => {
    if (!P.crearPlanes(req.usuario)) throw prohibido();
    const b = req.body;
    const r = await tx(db, async (c) => {
      const l = await validarPlan(c, req, b);
      const { rows: [p] } = await c.query(`insert into planes (unidad_id, nombre, clase_id, alcance, activos, frecuencia, inicio, cada_dias, fechas_manual, duracion_dias, responsable_tipo,
          responsable_id, proveedor_id, plantilla_id, actividades, mediciones, campos, fotos, materiales, costo_estimado, dias_aviso, creado)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21, now() - interval '1 day') returning id`, valoresPlan(b, l));
      const tareas = await regenerarPlan(c, p.id);
      return { id: p.id, tareas };
    });
    await auditar(db, req, 'plan_creado', { id: r.id, nombre: b.nombre, unidadId: b.unidadId, frecuencia: b.frecuencia });
    emitir(b.unidadId);
    return r;
  });

  app.put('/api/planes/:id', { schema: { body: esquemaPlan } }, async (req) => {
    if (!P.editarPlanes(req.usuario)) throw prohibido();
    const { rows: [a] } = await db.query(`${SQL_PLAN} where p.id = $1`, [Number(req.params.id) || 0]);
    if (!a) throw noEncontrado();
    exigirUnidad(req, a.unidad_id);
    const b = { ...mapPlan(a), ...req.body, unidadId: a.unidad_id };
    const r = await tx(db, async (c) => {
      const l = await validarPlan(c, req, b);
      const v = valoresPlan(b, l);
      await c.query(`update planes set nombre = $2, clase_id = $3, alcance = $4, activos = $5, frecuencia = $6, inicio = $7, cada_dias = $8, fechas_manual = $9, duracion_dias = $10,
        responsable_tipo = $11, responsable_id = $12, proveedor_id = $13, plantilla_id = $14, actividades = $15, mediciones = $16, campos = $17, fotos = $18, materiales = $19,
        costo_estimado = $20, dias_aviso = $21, activo = $22, actualizado = now() where id = $1`, [a.id, ...v.slice(1), b.activo]);
      return { id: a.id, tareas: await regenerarPlan(c, a.id) };
    });
    await auditar(db, req, 'plan_editado', { id: a.id, unidadId: a.unidad_id, nombre: b.nombre, cambios: Object.keys(req.body) });
    emitir(a.unidad_id);
    return r;
  });

  // ---------- Cronograma de una unidad (o de todas las del usuario: consolidado)
  async function unidadesPedidas(req, q) {
    const u = req.usuario;
    if (q.unidad === 'todas' || q.consolidado === '1') {
      const { rows } = await db.query('select id from unidades where activa and ($1::boolean or id = any($2)) order by nombre', [u.todas, u.unidades]);
      return rows.map((r) => r.id);
    }
    const id = entero(q.unidad);
    if (!id) throw invalido('Elija la unidad de negocio.');
    exigirUnidad(req, id);
    return [id];
  }
  app.get('/api/cronograma', async (req) => {
    if (!P.cronograma(req.usuario)) throw prohibido();
    const q = req.query;
    const anio = entero(q.anio) || anioDe(hoyBogota());
    const unidades = await unidadesPedidas(req, q);
    return { anio, ...(await leerCronograma(db, req.usuario, { unidades, anio, clase: q.clase, responsable: q.responsable, estado: q.estado, desde: q.desde, hasta: q.hasta })) };
  });

  // §9.1 Lista para el celular: Vencidas, Esta semana, Este mes y Después, sin cortarse al cambiar de año;
  // con el resumen de cada motel (vencidas, las de este mes y la próxima fecha)
  app.get('/api/cronograma/lista', async (req) => {
    const u = req.usuario;
    if (!P.cronograma(u)) throw prohibido();
    const unidad = entero(req.query.unidad);
    if (unidad) exigirUnidad(req, unidad);
    const hoy = hoyBogota();
    const { rows } = await db.query(`${SQL_TAREA} where u.activa and ($1::boolean or t.unidad_id = any($2)) and t.estado in ('programada', 'en_ejecucion') and t.fecha <= $3::date order by t.fecha, p.nombre`,
      [u.todas, u.unidades, sumarDias(hoy, 366)]);
    const todas = rows.map((t) => mapTarea(t, hoy));
    const { rows: us } = await db.query('select id, nombre, sigla from unidades where activa and ($1::boolean or id = any($2)) order by nombre', [u.todas, u.unidades]);
    const tareas = unidad ? todas.filter((t) => t.unidadId === unidad) : todas;
    return { hoy, tareas: tareas.map((t) => ({ ...t, grupo: grupoLista(t, hoy) })), proximos30: resumenLista(tareas, hoy),
      unidades: us.map((x) => ({ id: x.id, nombre: x.nombre, sigla: x.sigla, ...resumenLista(todas.filter((t) => t.unidadId === x.id), hoy) })) };
  });

  app.get('/api/cronograma/pdf', async (req, reply) => {
    if (!P.exportarCronograma(req.usuario)) throw prohibido();
    const q = req.query;
    const anio = entero(q.anio) || anioDe(hoyBogota());
    const unidades = await unidadesPedidas(req, q);
    const { rows: us } = await db.query('select id, nombre, sigla from unidades where id = any($1) order by nombre', [unidades]);
    const empresa = await leerEmpresa(db, dirFotos);
    const datos = [];
    for (const un of us) {
      const d = await leerCronograma(db, req.usuario, { unidades: [un.id], anio, clase: q.clase, responsable: q.responsable, estado: q.estado, desde: q.desde, hasta: q.hasta });
      datos.push({ unidad: un, ...d, version: d.versiones[0] || null });
    }
    const qr = await registrarDocumento(db, req, { tipo: 'cronograma', titulo: `Cronograma anual de mantenimiento ${anio}`, unidad: us.map((x) => x.nombre).join(', ') });
    const pdf = await pdfCronograma({ anio, datos, empresa, filtros: q.filtros ? String(q.filtros).slice(0, 200) : '', generadoPor: quienGenera(req.usuario), qr });
    nombreArchivo(reply, `Cronograma ${us.length === 1 ? us[0].sigla : 'consolidado'} ${anio}.pdf`, { descargar: q.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });

  // Generar el año siguiente (o volver a generar uno) para todos los planes activos de una unidad
  app.post('/api/cronograma/generar', { schema: { body: { type: 'object', required: ['unidadId', 'anio'], additionalProperties: false, properties: {
    unidadId: { type: 'integer' }, anio: { type: 'integer', minimum: 2020, maximum: 2100 } } } } }, async (req) => {
    if (!P.crearPlanes(req.usuario)) throw prohibido();
    exigirUnidad(req, req.body.unidadId);
    const n = await tx(db, async (c) => {
      const { rows } = await c.query('select id from planes where unidad_id = $1 and activo', [req.body.unidadId]);
      let t = 0;
      for (const p of rows) t += await generarTareas(c, p.id, req.body.anio);
      return t;
    });
    await auditar(db, req, 'cronograma_generado', { unidadId: req.body.unidadId, anio: req.body.anio, tareas: n });
    emitir(req.body.unidadId);
    return { tareas: n };
  });

  // Copiar los planes de una unidad a otra (los activos elegidos a mano no se copian: pasa a «todos los de la clase»)
  app.post('/api/cronograma/copiar', { schema: { body: { type: 'object', required: ['deUnidad', 'aUnidad'], additionalProperties: false, properties: {
    deUnidad: { type: 'integer' }, aUnidad: { type: 'integer' }, planes: { type: 'array', items: { type: 'integer' }, maxItems: 500 } } } } }, async (req) => {
    if (!P.crearPlanes(req.usuario)) throw prohibido();
    const { deUnidad, aUnidad } = req.body;
    exigirUnidad(req, deUnidad); exigirUnidad(req, aUnidad);
    if (deUnidad === aUnidad) throw invalido('Elija otra unidad de destino.');
    const creados = await tx(db, async (c) => {
      const { rows } = await c.query(`select * from planes where unidad_id = $1 and activo and ($2::int[] is null or id = any($2))`, [deUnidad, req.body.planes?.length ? req.body.planes : null]);
      const ids = [];
      for (const p of rows) {
        const { rows: [n] } = await c.query(`insert into planes (unidad_id, nombre, clase_id, alcance, activos, frecuencia, inicio, cada_dias, fechas_manual, duracion_dias, responsable_tipo,
            responsable_id, proveedor_id, plantilla_id, actividades, mediciones, campos, fotos, materiales, costo_estimado, dias_aviso, creado)
          values ($1,$2,$3,'todos','{}',$4,$5,$6,$7,$8,$9,null,$10,$11,$12,$13,$14,$15,$16,$17,$18, now() - interval '1 day') returning id`,
        [aUnidad, p.nombre, p.clase_id, p.frecuencia, p.inicio, p.cada_dias, p.fechas_manual, p.duracion_dias, p.responsable_tipo, p.proveedor_id, p.plantilla_id,
          JSON.stringify(p.actividades), JSON.stringify(p.mediciones), JSON.stringify(p.campos), p.fotos, p.materiales, p.costo_estimado, p.dias_aviso]);
        if (p.clase_id) await regenerarPlan(c, n.id); else await c.query('update planes set activo = false where id = $1', [n.id]);
        ids.push(n.id);
      }
      return ids;
    });
    await auditar(db, req, 'cronograma_copiado', { deUnidad, aUnidad, planes: creados.length });
    emitir(aUnidad);
    return { planes: creados.length };
  });

  // ---------- Tareas
  async function cargarTarea(req, id) {
    const { rows: [t] } = await db.query(`${SQL_TAREA} where t.id = $1`, [Number(id) || 0]);
    if (!t) throw noEncontrado('La tarea no existe o fue eliminada.');
    // Contratista externo: solo las tareas de su empresa, y mientras estén abiertas
    if (req.usuario.soloAsignadas) {
      if (!(t.responsable_tipo === 'externo' && t.plan_proveedor_id && t.plan_proveedor_id === req.usuario.proveedorId && ['programada', 'en_ejecucion'].includes(t.estado))) {
        throw noEncontrado('La tarea no existe o ya se cerró.');
      }
      return t;
    }
    exigirUnidad(req, t.unidad_id);
    return t;
  }
  const veTareas = (u) => P.cronograma(u) || (u.soloAsignadas && P.ejecutarTareas(u));
  /** Activos de la tarea: los que quedaron fijados al empezar o, si aún no empieza, los que hoy entran en el plan. */
  async function activosDeTarea(c, t) {
    if (t.activos) return t.activos;
    const { rows: [p] } = await c.query('select * from planes where id = $1', [t.plan_id]);
    return activosDelPlan(c, p);
  }
  async function fijarActivos(c, t) {
    if (t.activos) return t.activos;
    const ids = await activosDeTarea(c, t);
    await c.query('update tareas_programadas set activos = $2 where id = $1 and activos is null', [t.id, ids]);
    return ids;
  }

  // Tareas que ya se ven en el tablero (X días antes) y las vencidas sin terminar
  app.get('/api/tareas/proximas', async (req) => {
    const u = req.usuario;
    if (!veTareas(u)) return [];
    const hoy = hoyBogota();
    const { rows } = u.soloAsignadas
      ? await db.query(`${SQL_TAREA} where p.responsable_tipo = 'externo' and p.proveedor_id = $1 and t.estado in ('programada', 'en_ejecucion')
          and t.fecha - p.dias_aviso <= $2::date order by t.fecha limit 100`, [u.proveedorId ?? 0, hoy])
      : await db.query(`${SQL_TAREA} where ($1::boolean or t.unidad_id = any($2)) and t.estado in ('programada', 'en_ejecucion')
      and t.fecha - p.dias_aviso <= $3::date and ($4::int is null or t.unidad_id = $4) order by t.fecha limit 100`, [u.todas, u.unidades, hoy, entero(req.query.unidad)]);
    return rows.map((t) => mapTarea(t, hoy));
  });

  app.get('/api/tareas/:id', async (req) => {
    if (!veTareas(req.usuario)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    const u = req.usuario;
    const ids = await activosDeTarea(db, t);
    const [plan, activos, registros, docs, fotos, reprog] = await Promise.all([
      db.query(`${SQL_PLAN} where p.id = $1`, [t.plan_id]),
      db.query(`select e.id, e.codigo, e.nombre, e.marca, e.modelo, e.serie, e.capacidad, e.refrigerante, e.estado, e.ubicacion_id, ub.nombre as ubicacion, ub.clase as ubicacion_clase, ub.orden
        from equipos e left join ubicaciones ub on ub.id = e.ubicacion_id where e.id = any($1)
        order by ub.clase desc nulls last, nullif(substring(coalesce(ub.nombre, '') from '^[0-9]+'), '')::numeric nulls last, ub.nombre, e.codigo`, [ids]),
      db.query(`select x.*, us.nombre as usuario from tarea_activos x left join usuarios us on us.id = x.usuario_id where x.tarea_id = $1`, [t.id]),
      db.query(`select id, nombre, mime, bytes, creado from tarea_documentos where tarea_id = $1 and activo order by id`, [t.id]),
      db.query(`select f.id, f.tipo, f.tarea_activo_id from reporte_fotos f join tarea_activos x on x.id = f.tarea_activo_id where x.tarea_id = $1 order by f.id`, [t.id]),
      db.query('select id, codigo, nombre, estado from tareas_programadas where reprogramacion_de = $1', [t.id]),
    ]);
    const porActivo = new Map(registros.rows.map((r) => [r.equipo_id, r]));
    const fotosDe = (id) => fotos.rows.filter((f) => f.tarea_activo_id === id);
    const tarea = mapTarea(t);
    tarea.total = ids.length;
    const esResponsable = t.responsable_tipo === 'interno' && t.responsable_id === u.id;
    return {
      ...tarea, plan: mapPlan(plan.rows[0]),
      activos: activos.rows.map((e) => {
        const r = porActivo.get(e.id);
        return { id: e.id, codigo: e.codigo, nombre: e.nombre, marca: e.marca, modelo: e.modelo, serie: e.serie, capacidad: e.capacidad, refrigerante: e.refrigerante, estado: e.estado,
          ubicacionId: e.ubicacion_id, ubicacion: e.ubicacion, ubicacionClase: e.ubicacion_clase,
          registro: r ? { resultado: r.resultado, motivo: r.motivo, actividades: r.actividades, mediciones: r.mediciones, datos: r.datos, materiales: r.materiales, costo: Number(r.costo),
            observaciones: r.observaciones, estadoFinal: r.estado_final, reporteId: r.reporte_id, usuario: quien(r.nombre_actor, r.usuario),
            registradoEn: r.registrado_en, fotosAntes: fotosDe(r.id).filter((f) => f.tipo === 'antes').map((f) => f.id), fotosDespues: fotosDe(r.id).filter((f) => f.tipo === 'despues').map((f) => f.id) } : null };
      }),
      documentos: docs.rows, reprogramaciones: reprog.rows,
      puede: {
        marcar: P.ejecutarTareas(u) && ['programada', 'en_ejecucion'].includes(t.estado),
        terminar: P.ejecutarTareas(u) && ['programada', 'en_ejecucion'].includes(t.estado) && (P.planes(u) || esResponsable || !t.responsable_id || t.responsable_tipo === 'externo'),
        verificar: P.verificarTareas(u) && t.estado === 'terminada',
        reabrir: P.verificarTareas(u) && ['terminada', 'verificada'].includes(t.estado),
        mover: P.moverTareas(u) && ['programada', 'en_ejecucion'].includes(t.estado),
      },
    };
  });

  // Mover una fecha puntual (el resto del plan no cambia). Queda en Auditoría con el motivo.
  app.post('/api/tareas/:id/mover', { schema: { body: { type: 'object', required: ['fecha', 'motivo'], additionalProperties: false, properties: {
    fecha: { type: 'string', maxLength: 10 }, motivo: { type: 'string', minLength: 3, maxLength: 300 } } } } }, async (req) => {
    if (!P.moverTareas(req.usuario)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    if (!['programada', 'en_ejecucion'].includes(t.estado)) throw invalido('Solo se mueve una tarea que no se ha terminado.');
    if (!esFechaValida(req.body.fecha)) throw invalido('Fecha inválida.');
    if (req.body.fecha === t.fecha) throw invalido('La tarea ya tiene esa fecha.');
    await tx(db, async (c) => {
      await c.query(`update tareas_programadas set fecha = $2, motivo_cambio = $3, aviso_en = null, aviso_vencida_en = null, actualizado = now() where id = $1`,
        [t.id, req.body.fecha, req.body.motivo.trim()]);
      await subirVersion(c, t.unidad_id, anioDe(req.body.fecha));
    });
    await auditar(db, req, 'tarea_movida', { id: t.id, unidadId: t.unidad_id, nombre: t.nombre, de: t.fecha, a: req.body.fecha, motivo: req.body.motivo.trim() });
    emitir(t.unidad_id, t.id);
    return { ok: true };
  });

  app.post('/api/tareas/:id/iniciar', async (req) => {
    if (!P.ejecutarTareas(req.usuario)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    if (t.estado !== 'programada') throw invalido('La tarea ya empezó o terminó.');
    await tx(db, async (c) => {
      await fijarActivos(c, t);
      await c.query(`update tareas_programadas set estado = 'en_ejecucion', iniciada_en = coalesce(iniciada_en, now()), actualizado = now(),
        formato = coalesce(formato, (select jsonb_build_object('codigo', pl.codigo, 'version', pl.version, 'fecha', pl.fecha_version, 'nombre', pl.nombre)
          from planes p join plantillas pl on pl.id = p.plantilla_id where p.id = tareas_programadas.plan_id)) where id = $1`, [t.id]);
    });
    emitir(t.unidad_id, t.id);
    return { ok: true };
  });

  // Registrar lo hecho en un activo (se puede corregir mientras la tarea no esté terminada)
  const esquemaRegistro = { type: 'object', required: ['resultado'], additionalProperties: false, properties: {
    resultado: { enum: RESULTADOS }, motivo: { type: ['string', 'null'], maxLength: 300 }, actividades: { type: 'object' }, mediciones: { type: 'object' }, datos: { type: 'object' },
    materiales: { type: 'array', maxItems: 30 }, observaciones: { type: ['string', 'null'], maxLength: 1000 }, estadoFinal: { type: ['string', 'null'], enum: ['operativo', 'observacion', 'fuera_de_servicio', null] },
    fotosAntes: { type: 'array', items: { type: 'integer' }, maxItems: 4 }, fotosDespues: { type: 'array', items: { type: 'integer' }, maxItems: 4 },
    nombre: { type: ['string', 'null'], maxLength: 80 }, capturadoEn: { type: ['string', 'null'], maxLength: 40 } } };
  const limpiarMateriales = (l) => (Array.isArray(l) ? l : []).map((m) => ({ descripcion: String(m.descripcion || '').trim().slice(0, 120), cantidad: Number(m.cantidad) || 0,
    valorUnitario: Number(m.valorUnitario) || 0, ...(Number.isInteger(m.repuestoId) && { repuestoId: m.repuestoId }), ...(m.instalado && { instalado: true }) })).filter((m) => m.descripcion && m.cantidad > 0 && m.cantidad < 1e6 && m.valorUnitario >= 0 && m.valorUnitario < 1e10);

  app.put('/api/tareas/:id/activos/:equipoId', { schema: { body: esquemaRegistro } }, async (req) => {
    const u = req.usuario;
    if (!P.ejecutarTareas(u)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    if (!['programada', 'en_ejecucion'].includes(t.estado)) throw invalido('La tarea ya se terminó.');
    const equipoId = Number(req.params.equipoId) || 0;
    const b = req.body;
    const r = await tx(db, async (c) => {
      const ids = await fijarActivos(c, t);
      if (!ids.includes(equipoId)) throw invalido('Ese activo no está incluido en esta tarea.');
      const { rows: [plan] } = await c.query('select * from planes where id = $1', [t.plan_id]);
      const { rows: [previo] } = await c.query('select id, materiales from tarea_activos where tarea_id = $1 and equipo_id = $2', [t.id, equipoId]);
      const { rows: fotosPrevias } = previo ? await c.query('select tipo from reporte_fotos where tarea_activo_id = $1', [previo.id]) : { rows: [] };
      const nAntes = (b.fotosAntes || []).length + fotosPrevias.filter((f) => f.tipo === 'antes').length;
      const nDespues = (b.fotosDespues || []).length + fotosPrevias.filter((f) => f.tipo === 'despues').length;
      const error = validarRegistro(b, { actividades: plan.actividades, mediciones: plan.mediciones, fotos: plan.fotos }, { fotosAntes: nAntes, fotosDespues: nDespues });
      if (error) throw invalido(error);
      // 12.8.4 Repuestos del inventario: a costo promedio, salen de la bodega de la unidad ligados a la tarea y al activo
      const matsPrevios = Array.isArray(previo?.materiales) ? previo.materiales : [];
      const mats = b.resultado === 'no_realizado' ? [] : await valorarMateriales(c, limpiarMateriales(b.materiales), matsPrevios);
      const costo = mats.reduce((s, m) => s + m.cantidad * m.valorUnitario, 0);
      const mediciones = Object.fromEntries(Object.entries(b.mediciones || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, Number(String(v).replace(',', '.'))]));
      let capturadoEn = null;
      if (b.capturadoEn) { const x = Date.parse(b.capturadoEn); if (!Number.isNaN(x) && x < Date.now() + 5 * 60e3 && x > Date.now() - 30 * 864e5) capturadoEn = new Date(x); }
      const { rows: [reg] } = await c.query(`insert into tarea_activos (tarea_id, equipo_id, resultado, motivo, actividades, mediciones, datos, materiales, costo, observaciones, estado_final,
          usuario_id, nombre_actor, registrado_en, capturado_en)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, coalesce($14, now()), $14)
        on conflict (tarea_id, equipo_id) do update set resultado = excluded.resultado, motivo = excluded.motivo, actividades = excluded.actividades, mediciones = excluded.mediciones,
          datos = excluded.datos, materiales = excluded.materiales, costo = excluded.costo, observaciones = excluded.observaciones, estado_final = excluded.estado_final,
          usuario_id = excluded.usuario_id, nombre_actor = excluded.nombre_actor, registrado_en = excluded.registrado_en, capturado_en = excluded.capturado_en returning id`,
      [t.id, equipoId, b.resultado, b.resultado === 'no_realizado' ? b.motivo.trim() : null, JSON.stringify(b.resultado === 'no_realizado' ? {} : b.actividades || {}),
        JSON.stringify(mediciones), JSON.stringify(b.datos || {}), JSON.stringify(mats), costo, b.observaciones?.trim() || null,
        b.estadoFinal || (b.resultado === 'observacion' ? 'observacion' : b.resultado === 'realizado' ? 'operativo' : null), u.id, nombreActor(u, b.nombre), capturadoEn]);
      await moverInventario(c, { unidadId: t.unidad_id, tareaActivoId: reg.id, tareaId: t.id, equipoId, usuarioId: u.id, nombre: nombreActor(u, b.nombre), antes: matsPrevios, despues: mats });
      for (const [tipo, l] of [['antes', b.fotosAntes], ['despues', b.fotosDespues]]) {
        const lista = [...new Set((l || []).map(Number))];
        if (!lista.length) continue;
        const { rowCount } = await c.query(`update reporte_fotos set tarea_activo_id = $1, tipo = $2 where id = any($3) and reporte_id is null and tarea_activo_id is null and rutina_id is null and subido_por = $4`,
          [reg.id, tipo, lista, u.id]);
        if (rowCount !== lista.length) throw invalido('Alguna foto no es válida o ya se usó. Tómela de nuevo.');
      }
      if (t.estado === 'programada') await c.query(`update tareas_programadas set estado = 'en_ejecucion', iniciada_en = coalesce(iniciada_en, now()), actualizado = now(),
        formato = coalesce(formato, (select jsonb_build_object('codigo', pl.codigo, 'version', pl.version, 'fecha', pl.fecha_version, 'nombre', pl.nombre)
          from planes p join plantillas pl on pl.id = p.plantilla_id where p.id = tareas_programadas.plan_id)) where id = $1`, [t.id]);
      return reg.id;
    });
    emitir(t.unidad_id, t.id);
    eventos.emitir({ tipo: 'activo', unidadId: t.unidad_id });
    return { id: r };
  });

  // Desde un activo con observación o daño: un pendiente correctivo normal, ya ligado al activo y a la tarea
  app.post('/api/tareas/:id/activos/:equipoId/pendiente', { schema: { body: { type: 'object', required: ['titulo', 'prioridad', 'categoriaId', 'fotos'], additionalProperties: false, properties: {
    titulo: { type: 'string', minLength: 3, maxLength: 80 }, descripcion: { type: ['string', 'null'], maxLength: 1000 }, prioridad: { type: 'string', maxLength: 20 },
    categoriaId: { type: 'integer' }, fotos: { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 3 }, fueraDeServicio: { type: 'boolean' },
    nombre: { type: ['string', 'null'], maxLength: 80 } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.ejecutarTareas(u)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    const b = req.body;
    const { rows: [e] } = await db.query('select e.*, ub.clase as ubicacion_clase from equipos e left join ubicaciones ub on ub.id = e.ubicacion_id where e.id = $1 and e.unidad_id = $2',
      [Number(req.params.equipoId) || 0, t.unidad_id]);
    if (!e) throw noEncontrado('El activo no existe o fue eliminado.');
    if (!e.ubicacion_id) throw invalido('El activo no tiene ubicación: asígnele una para poder reportar el daño.');
    const { rows: [pri] } = await db.query('select codigo from prioridades where codigo = $1', [b.prioridad]);
    if (!pri) throw invalido('Elija qué tan urgente es.');
    const fuera = !!b.fueraDeServicio && e.ubicacion_clase === 'habitacion';
    const creado = await tx(db, async (c) => {
      const r = await crearReporte(c, { unidadId: t.unidad_id, ubicacionId: e.ubicacion_id, categoriaId: b.categoriaId, equipoId: e.id, titulo: b.titulo.trim(), descripcion: b.descripcion?.trim(),
        prioridad: fuera ? 'muy_urgente' : b.prioridad, fotos: b.fotos, fueraDeServicio: fuera, reportadoPor: u.id, nombreReportante: nombreActor(u, b.nombre), origen: 'cronograma' });
      await c.query('update reportes set tarea_programada_id = $2 where id = $1', [r.id, t.id]);
      await c.query('update tarea_activos set reporte_id = $3 where tarea_id = $1 and equipo_id = $2', [t.id, e.id, r.id]);
      return r;
    });
    const rep = await leerReporte(db, creado.id);
    await actualizarEstadoPorReportes(db, e.id);
    eventos.emitir({ tipo: 'reporte', unidadId: rep.unidadId, id: rep.id });
    await avisarNuevo(db, notificar, rep, u.id);
    emitir(t.unidad_id, t.id);
    return rep;
  });

  // Terminar: todos los activos marcados (los no realizados pasan solos a una tarea de reprogramación)
  app.post('/api/tareas/:id/terminar', { schema: { body: { type: 'object', additionalProperties: false, properties: {
    nota: { type: ['string', 'null'], maxLength: 1000 }, nombre: { type: ['string', 'null'], maxLength: 80 }, fechaReprogramacion: { type: ['string', 'null'], maxLength: 10 } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.ejecutarTareas(u)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    if (!['programada', 'en_ejecucion'].includes(t.estado)) throw invalido('La tarea ya se terminó.');
    if (!P.planes(u) && t.responsable_tipo === 'interno' && t.responsable_id && t.responsable_id !== u.id) throw prohibido('Esta tarea está asignada a otra persona.');
    const hoy = hoyBogota();
    const fechaRep = esFechaValida(req.body?.fechaReprogramacion) && req.body.fechaReprogramacion >= hoy ? req.body.fechaReprogramacion : sumarDias(hoy, 1);
    const r = await tx(db, async (c) => {
      const ids = await fijarActivos(c, t);
      const { rows: regs } = await c.query('select equipo_id, resultado from tarea_activos where tarea_id = $1', [t.id]);
      const marcados = new Set(regs.map((x) => x.equipo_id));
      const faltan = ids.filter((id) => !marcados.has(id));
      if (faltan.length) throw invalido(`Faltan ${faltan.length === 1 ? '1 activo' : `${faltan.length} activos`} por marcar.`);
      const { rows: [plan] } = await c.query('select p.*, pl.requiere_certificado from planes p left join plantillas pl on pl.id = p.plantilla_id where p.id = $1', [t.plan_id]);
      if (plan.responsable_tipo === 'externo' || plan.requiere_certificado) {
        const { rows: [d] } = await c.query('select count(*)::int as n from tarea_documentos where tarea_id = $1 and activo', [t.id]);
        if (!d.n) throw invalido('Adjunte el informe o certificado del proveedor (PDF o foto) antes de terminar.');
      }
      await c.query(`update tareas_programadas set estado = 'terminada', terminada_en = now(), terminada_por = $2, nota = $3, actualizado = now() where id = $1`,
        [t.id, u.id, [req.body?.nota?.trim(), nombreActor(u, req.body?.nombre) ? `Terminó: ${nombreActor(u, req.body?.nombre)}` : null].filter(Boolean).join(' · ') || null]);
      const pendientes = regs.filter((x) => x.resultado === 'no_realizado').map((x) => x.equipo_id);
      let reprogramacion = null;
      if (pendientes.length) {
        const codigo = await nuevoCodigo(c, t.unidad_id, 'MP');
        const { rows: [n] } = await c.query(`insert into tareas_programadas (plan_id, unidad_id, codigo, nombre, fecha, fecha_original, activos, reprogramacion_de, motivo_cambio)
          values ($1, $2, $3, $4, $5, $5, $6, $7, $8) returning id, codigo`,
        [t.plan_id, t.unidad_id, codigo, `Reprogramación: ${t.nombre}`, fechaRep, pendientes, t.id, `No realizados en ${t.codigo}`]);
        reprogramacion = n;
        await subirVersion(c, t.unidad_id, anioDe(fechaRep));
      }
      return { reprogramacion, pendientes: pendientes.length };
    });
    await auditar(db, req, 'tarea_terminada', { id: t.id, unidadId: t.unidad_id, nombre: t.nombre, reprogramados: r.pendientes });
    emitir(t.unidad_id, t.id);
    await notificar({ usuarios: await usuariosDeUnidad(db, t.unidad_id, ['jefe', 'gerencia']), excepto: u.id, reporte: null, tipo: 'tarea_terminada',
      titulo: `Mantenimiento terminado: falta verificar`, texto: t.nombre, enlace: `/cronograma/tarea/${t.id}`, unidadId: t.unidad_id });
    return r;
  });

  app.post('/api/tareas/:id/verificar', async (req) => {
    if (!P.verificarTareas(req.usuario)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    if (t.estado !== 'terminada') throw invalido('Solo se verifica una tarea terminada.');
    await db.query(`update tareas_programadas set estado = 'verificada', verificada_en = now(), verificada_por = $2, actualizado = now() where id = $1`, [t.id, req.usuario.id]);
    await auditar(db, req, 'tarea_verificada', { id: t.id, unidadId: t.unidad_id, nombre: t.nombre });
    emitir(t.unidad_id, t.id);
    return { ok: true };
  });

  app.post('/api/tareas/:id/reabrir', { schema: { body: { type: 'object', required: ['motivo'], additionalProperties: false, properties: { motivo: { type: 'string', minLength: 3, maxLength: 300 } } } } }, async (req) => {
    if (!P.verificarTareas(req.usuario)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    if (!['terminada', 'verificada'].includes(t.estado)) throw invalido('La tarea no está terminada.');
    await db.query(`update tareas_programadas set estado = 'en_ejecucion', terminada_en = null, terminada_por = null, verificada_en = null, verificada_por = null,
      nota = concat_ws(' · ', nota, $2::text), actualizado = now() where id = $1`, [t.id, `Reabierta: ${req.body.motivo.trim()}`]);
    await auditar(db, req, 'tarea_reabierta', { id: t.id, unidadId: t.unidad_id, nombre: t.nombre, motivo: req.body.motivo.trim() });
    emitir(t.unidad_id, t.id);
    return { ok: true };
  });

  // Informe o certificado del proveedor (PDF o foto)
  const dirDocs = path.join(dirFotos, 'tareas');
  app.post('/api/tareas/:id/documentos', async (req) => {
    if (!P.ejecutarTareas(req.usuario)) throw prohibido();
    const t = await cargarTarea(req, req.params.id);
    if (!req.isMultipart()) throw invalido('Envíe el archivo.');
    let buf = null, nombre = null;
    for await (const parte of req.parts()) {
      if (parte.type === 'file') { const b = await parte.toBuffer(); if (parte.fieldname === 'archivo') { buf = b; nombre = nombre || parte.filename; } }
      else if (parte.fieldname === 'nombre') nombre = String(parte.value).trim().slice(0, 120) || nombre;
    }
    if (!buf) throw invalido('Falta el archivo.');
    const mime = esJpeg(buf) ? 'image/jpeg' : buf.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : buf[0] === 0x89 && buf[1] === 0x50 ? 'image/png' : null;
    if (!mime) throw invalido('El archivo debe ser PDF o foto.');
    const sub = hoyBogota().slice(0, 7).replace('-', '/');
    await fsp.mkdir(path.join(dirDocs, sub), { recursive: true });
    const archivo = `tareas/${sub}/${crypto.randomUUID()}.${mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg'}`;
    await fsp.writeFile(path.join(dirFotos, archivo), buf);
    const { rows: [d] } = await db.query('insert into tarea_documentos (tarea_id, nombre, archivo, mime, bytes, subido_por) values ($1,$2,$3,$4,$5,$6) returning id',
      [t.id, String(nombre || 'Certificado').replace(/[\r\n]/g, ' ').slice(0, 120), archivo, mime, buf.length, req.usuario.id]);
    emitir(t.unidad_id, t.id);
    return { id: d.id };
  });
  app.get('/api/tarea-documentos/:id', async (req, reply) => {
    const { rows: [d] } = await db.query('select d.*, t.unidad_id from tarea_documentos d join tareas_programadas t on t.id = d.tarea_id where d.id = $1', [Number(req.params.id) || 0]);
    if (!d) throw noEncontrado();
    exigirUnidad(req, d.unidad_id);
    const abs = path.resolve(dirFotos, d.archivo);
    if (!abs.startsWith(path.resolve(dirFotos) + path.sep) || !fs.existsSync(abs)) throw noEncontrado('El archivo no está en el servidor.');
    reply.header('Cache-Control', 'private, max-age=604800').type(d.mime).header('Content-Disposition', `inline; filename="${encodeURIComponent(d.nombre || `documento-${d.id}`)}"`);
    return reply.send(fs.createReadStream(abs));
  });

  // ---------- Tareas programadas dentro del servidor
  let ultimaGeneracion = '';
  async function tareasDelCronograma() {
    const hoy = hoyBogota();
    let generadas = 0;
    // Una vez al día: el año en curso y, desde noviembre, el siguiente
    if (ultimaGeneracion !== hoy) {
      const { rows } = await db.query('select id from planes where activo');
      for (const p of rows) generadas += await tx(db, (c) => regenerarPlan(c, p.id, hoy));
      ultimaGeneracion = hoy;
    }
    // Aparece en el tablero X días antes: aviso al responsable (o a jefes si es externo) y se fijan sus activos
    const { rows: visibles } = await db.query(`${SQL_TAREA} where t.estado = 'programada' and t.aviso_en is null and t.fecha - p.dias_aviso <= $1::date`, [hoy]);
    for (const t of visibles) {
      await tx(db, async (c) => { await fijarActivos(c, t); await c.query('update tareas_programadas set aviso_en = now() where id = $1', [t.id]); });
      const usuarios = t.responsable_tipo === 'interno' && t.responsable_id ? [t.responsable_id] : await usuariosDeUnidad(db, t.unidad_id, ['jefe']);
      await notificar({ usuarios, reporte: null, tipo: 'tarea_proxima', titulo: `Mantenimiento programado: ${t.fecha.split('-').reverse().join('/')}`, texto: t.nombre, enlace: `/cronograma/tarea/${t.id}`, unidadId: t.unidad_id });
      emitir(t.unidad_id, t.id);
    }
    // Vencidas sin terminar: un aviso a jefes y gerencia
    const { rows: vencidas } = await db.query(`${SQL_TAREA} where t.estado in ('programada', 'en_ejecucion') and t.aviso_vencida_en is null
      and t.fecha + (p.duracion_dias - 1) < $1::date`, [hoy]);
    for (const t of vencidas) {
      await db.query('update tareas_programadas set aviso_vencida_en = now() where id = $1', [t.id]);
      await notificar({ usuarios: await usuariosDeUnidad(db, t.unidad_id, ['jefe', 'gerencia']), reporte: null, tipo: 'tarea_vencida', titulo: 'Mantenimiento programado vencido',
        texto: t.nombre, enlace: `/cronograma/tarea/${t.id}`, unidadId: t.unidad_id });
    }
    return { cronograma: generadas, tareasAvisadas: visibles.length, tareasVencidas: vencidas.length };
  }
  return { tareasDelCronograma };
}

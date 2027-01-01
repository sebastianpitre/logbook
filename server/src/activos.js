// Activos: hoja de vida ampliada (equipos, mobiliario e instalaciones), clases con sus campos, código y QR propio,
// traslados, estados, bajas, mantenimientos sueltos, documentos, carga masiva por Excel y hoja de etiquetas en PDF.
// La tabla se sigue llamando «equipos» (y reportes.equipo_id) para no romper los datos que ya existen.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad, nombreActor } from './auth.js';
import { auditar } from './auditoria.js';
import { SQL_REPORTE, mapReporte, entero, leerEmpresa, urlPublica, usuariosDeUnidad, quien } from './comun.js';
import { esJpeg, quitarMetadatos } from './logic/jpeg.js';
import { PENDIENTES } from './logic/constantes.js';
import { esFechaValida, hoyBogota, sumarDias } from './logic/fechas.js';
import { P } from './logic/permisos.js';
import { normalizar } from './logic/importar.js';
import { condiciones, nombraClase, SQL_TEXTO, SQL_LUGAR } from './logic/busqueda.js';
import { lugarCorto } from './logic/unidades.js';
import { compararLugares } from './logic/orden.js';
import {
  CLASES_INICIALES, ESTADOS_ACTIVO, GRUPOS_ACTIVO, NOMBRE_ESTADO_ACTIVO, TIPOS_DOCUMENTO, codigoActivo, faltaIdentificar, faltantes, indicadoresActivo,
  limpiarDatosClase, siglaClaseValida, validarCampos, leerTablaActivos, validarActivos, CAMPOS_BASE, siglaNueva,
} from './logic/activos.js';
import { pdfEtiquetas } from './pdf.js';
import { repuestosDeActivo } from './inventario.js';
import { marcaCanonica, renombrarMarca, unirClases, unirMarcas } from './ordenar.js';
import { juntarDudas, marcasParecidas, separarDuda, sinCeros } from './logic/nombres.js';
import { enviarFoto } from './miniaturas.js';

/** §11.6 Por completar: le falta un dato importante o tiene uno por confirmar. */
const incompleto = (a) => a.faltantes?.length > 0 || !!a.porConfirmar;

const PEND = `(${PENDIENTES.map((e) => `'${e}'`).join(',')})`;

export const SQL_ACTIVO = `
select e.*, u.sigla as unidad_sigla, u.nombre as unidad_nombre, ub.nombre as ubicacion, ub.clase as ubicacion_clase,
       ca.nombre as clase_nombre, ca.sigla as clase_sigla, ca.grupo as clase_grupo, ca.campos as clase_campos, ca.obligatorios as clase_obligatorios,
       pv.nombre as proveedor, pv.telefono as proveedor_telefono,
       (select count(*) from reportes r where r.equipo_id = e.id and r.estado <> 'anulado')::int as fallas,
       (select count(*) from reportes r where r.equipo_id = e.id and r.estado in ${PEND})::int as abiertos,
       (select coalesce(sum(r.costo_contratista + r.costo_mano_obra), 0) + coalesce((select sum(m.cantidad * m.valor_unitario) from materiales m join reportes r2 on r2.id = m.reporte_id
          where r2.equipo_id = e.id and r2.estado <> 'anulado'), 0) from reportes r where r.equipo_id = e.id and r.estado <> 'anulado') as costo_danos,
       (select coalesce(sum(h.costo), 0) from activo_historial h where h.equipo_id = e.id)
         + (select coalesce(sum(x.costo), 0) from tarea_activos x where x.equipo_id = e.id) as costo_mantenimientos,
       (select d.id from activo_documentos d where d.equipo_id = e.id and d.activo and d.tipo = 'foto' and d.mime = 'image/jpeg' order by d.id limit 1) as foto_id
  from equipos e
  join unidades u on u.id = e.unidad_id
  left join ubicaciones ub on ub.id = e.ubicacion_id
  left join clases_activo ca on ca.id = e.clase_id
  left join proveedores pv on pv.id = e.proveedor_id`;

/**
 * §13 La misma fila sin las cuentas por activo: con cientos de activos, contar daños y costos de cada uno era lo que
 * demoraba la lista. Lo que hace falta se trae después, junto y solo para las filas que se van a mostrar (`completarFilas`).
 */
const SQL_LISTA = `
select e.*, u.sigla as unidad_sigla, u.nombre as unidad_nombre, ub.nombre as ubicacion, ub.clase as ubicacion_clase,
       ca.nombre as clase_nombre, ca.sigla as clase_sigla, ca.grupo as clase_grupo, ca.campos as clase_campos, ca.obligatorios as clase_obligatorios,
       pv.nombre as proveedor, pv.telefono as proveedor_telefono
  from equipos e
  join unidades u on u.id = e.unidad_id
  left join ubicaciones ub on ub.id = e.ubicacion_id
  left join clases_activo ca on ca.id = e.clase_id
  left join proveedores pv on pv.id = e.proveedor_id`;

async function completarFilas(db, filas, { costos = true } = {}) {
  if (!filas.length) return filas;
  const ids = filas.map((r) => r.id);
  const nada = { rows: [] };
  const [danos, fotos, mat, hist, crono] = await Promise.all([
    db.query(`select equipo_id as id, count(*)::int as fallas, count(*) filter (where estado in ${PEND})::int as abiertos, sum(costo_contratista + costo_mano_obra) as costo
      from reportes where equipo_id = any($1) and estado <> 'anulado' group by equipo_id`, [ids]),
    db.query(`select distinct on (equipo_id) equipo_id as id, id as foto_id from activo_documentos where equipo_id = any($1) and activo and tipo = 'foto' and mime = 'image/jpeg' order by equipo_id, id`, [ids]),
    costos ? db.query(`select r.equipo_id as id, sum(m.cantidad * m.valor_unitario) as costo from materiales m join reportes r on r.id = m.reporte_id
      where r.equipo_id = any($1) and r.estado <> 'anulado' group by r.equipo_id`, [ids]) : nada,
    costos ? db.query('select equipo_id as id, sum(costo) as costo from activo_historial where equipo_id = any($1) group by equipo_id', [ids]) : nada,
    costos ? db.query('select equipo_id as id, sum(costo) as costo from tarea_activos where equipo_id = any($1) group by equipo_id', [ids]) : nada,
  ]);
  const [d, f, m, h, c] = [danos, fotos, mat, hist, crono].map((x) => new Map(x.rows.map((r) => [r.id, r])));
  for (const r of filas) {
    r.fallas = d.get(r.id)?.fallas || 0; r.abiertos = d.get(r.id)?.abiertos || 0; r.foto_id = f.get(r.id)?.foto_id ?? null;
    r.costo_danos = Number(d.get(r.id)?.costo || 0) + Number(m.get(r.id)?.costo || 0);
    r.costo_mantenimientos = Number(h.get(r.id)?.costo || 0) + Number(c.get(r.id)?.costo || 0);
  }
  return filas;
}

/** Quien tiene «Ver hoja de vida» la ve completa; los demás (al escanear o reportar) ven los datos básicos. */
const completo = (u) => P.hojaActivo(u);
/** Sin «Ver valor de compra y facturas» se ocultan el valor, la factura y los documentos de compra. */
function sinValores(a) {
  const { valor, factura, ...resto } = a;
  void valor; void factura;
  return { ...resto, valor: null, factura: null, valoresOcultos: true,
    ...(a.documentos && { documentos: a.documentos.filter((d) => !['factura', 'compra'].includes(d.tipo)) }) };
}

export function mapActivo(r, { basico = false } = {}) {
  const clase = { sigla: r.clase_sigla, campos: r.clase_campos || [], obligatorios: r.clase_obligatorios || [] };
  const a = {
    id: r.id, codigo: r.codigo, nombre: r.nombre, claseId: r.clase_id, clase: r.clase_nombre || r.tipo, claseSigla: r.clase_sigla, grupo: r.clase_grupo,
    tipo: r.clase_nombre || r.tipo, unidadId: r.unidad_id, unidad: r.unidad_nombre, sigla: r.unidad_sigla, ubicacionId: r.ubicacion_id, ubicacion: r.ubicacion,
    ubicacionClase: r.ubicacion_clase, estado: r.estado, activo: r.activo, marca: r.marca, modelo: r.modelo, serie: r.serie, capacidad: r.capacidad,
    voltaje: r.voltaje, refrigerante: r.refrigerante, dimensiones: r.dimensiones, material: r.material, accesorios: r.accesorios || null, datos: r.datos || {},
    fallas: r.fallas ?? 0, abiertos: r.abiertos ?? 0, fotoId: r.foto_id ?? null, camposClase: clase.campos, porConfirmar: r.por_confirmar ?? null,
  };
  if (basico) return a;
  const out = {
    ...a, proveedorId: r.proveedor_id, proveedor: r.proveedor, proveedorTelefono: r.proveedor_telefono || null, fechaCompra: r.fecha_compra, factura: r.factura, valor: r.valor == null ? null : Number(r.valor),
    garantiaHasta: r.garantia_hasta, vidaUtilAnos: r.vida_util_anos == null ? null : Number(r.vida_util_anos), notas: r.notas, bajaMotivo: r.baja_motivo, bajaEn: r.baja_en,
    costo: Number(r.costo_danos || 0) + Number(r.costo_mantenimientos || 0), costoDanos: Number(r.costo_danos || 0), costoMantenimientos: Number(r.costo_mantenimientos || 0),
    creado: r.creado, estadoAuto: r.estado_auto,
  };
  out.faltantes = faltantes(out, clase);
  out.sinIdentificar = faltaIdentificar(out, clase);
  // Compatibilidad con pantallas viejas
  out.arreglos = out.fallas;
  return out;
}

/** Clases iniciales si no hay ninguna. */
export async function sembrarClases(db) {
  const { rows: [n] } = await db.query('select count(*)::int as n from clases_activo');
  if (n.n) return;
  for (const [i, c] of CLASES_INICIALES.entries()) {
    await db.query(`insert into clases_activo (nombre, sigla, grupo, campos, obligatorios, vida_util_anos, orden) values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`,
      [c.nombre, c.sigla, c.grupo, JSON.stringify(c.campos), c.obligatorios, c.vida, i + 1]);
  }
}

/** Siguiente código ALD-AA-0012. Dentro de una transacción: dos altas a la vez nunca reciben el mismo número. */
export async function nuevoCodigo(c, unidadId, siglaClase) {
  const { rows: [r] } = await c.query(`insert into consecutivos_activo (unidad_id, sigla, n) values ($1, $2, 1)
    on conflict (unidad_id, sigla) do update set n = consecutivos_activo.n + 1 returning n, (select sigla from unidades where id = $1) as unidad`, [unidadId, siglaClase]);
  return codigoActivo(r.unidad, siglaClase, r.n);
}

/** A los equipos que ya existían les asigna su clase (por el tipo) y su código. Idempotente. */
export async function prepararActivos(db) {
  await sembrarClases(db);
  const { rows: clases } = await db.query('select id, nombre, sigla from clases_activo');
  const otro = clases.find((c) => c.sigla === 'OT') || clases[0];
  const { rows: sinClase } = await db.query('select id, tipo from equipos where clase_id is null');
  for (const e of sinClase) {
    const c = clases.find((x) => normalizar(x.nombre) === normalizar(e.tipo)) || otro;
    await db.query('update equipos set clase_id = $2, vida_util_anos = coalesce(vida_util_anos, (select vida_util_anos from clases_activo where id = $2)) where id = $1', [e.id, c.id]);
  }
  const { rows: sinCodigo } = await db.query('select e.id, e.unidad_id, ca.sigla from equipos e join clases_activo ca on ca.id = e.clase_id where e.codigo is null order by e.id');
  for (const e of sinCodigo) {
    await tx(db, async (c) => {
      const codigo = await nuevoCodigo(c, e.unidad_id, e.sigla);
      await c.query('update equipos set codigo = $2 where id = $1 and codigo is null', [e.id, codigo]);
      await c.query(`insert into activo_historial (equipo_id, tipo, descripcion) values ($1, 'codigo', $2)`, [e.id, `Recibió el código ${codigo}`]);
    });
  }
}

export async function registrarHistorial(c, { equipoId, tipo, descripcion = null, datos = {}, costo = 0, usuarioId = null, nombre = null, creado = null }) {
  await c.query(`insert into activo_historial (equipo_id, tipo, descripcion, datos, costo, usuario_id, nombre_actor, creado) values ($1,$2,$3,$4,$5,$6,$7, coalesce($8, now()))`,
    [equipoId, tipo, descripcion, JSON.stringify(datos), Number(costo) || 0, usuarioId, nombre, creado]);
}

/**
 * El estado del activo sigue a sus daños: con un pendiente abierto pasa solo a «En reparación»; cuando se cierra el
 * último, vuelve a «Operativo» (solo si fue el sistema quien lo cambió). Un estado puesto a mano no se toca.
 */
export async function actualizarEstadoPorReportes(db, equipoId) {
  if (!equipoId) return;
  const { rows: [e] } = await db.query(`select e.id, e.estado, e.estado_auto, (select count(*) from reportes r where r.equipo_id = e.id and r.estado in ${PEND})::int as abiertos
    from equipos e where e.id = $1`, [equipoId]);
  if (!e || e.estado === 'dado_de_baja') return;
  let nuevo = null;
  if (e.abiertos > 0 && e.estado === 'operativo') nuevo = 'en_reparacion';
  else if (e.abiertos === 0 && e.estado === 'en_reparacion' && e.estado_auto) nuevo = 'operativo';
  if (!nuevo) return;
  await tx(db, async (c) => {
    await c.query('update equipos set estado = $2, estado_auto = true, actualizado = now() where id = $1', [e.id, nuevo]);
    await registrarHistorial(c, { equipoId: e.id, tipo: 'estado', descripcion: nuevo === 'en_reparacion' ? 'Pasó a «En reparación» por un daño reportado.' : 'Volvió a «Operativo»: se cerraron sus daños.',
      datos: { de: e.estado, a: nuevo, automatico: true } });
  });
}

/** Hoja de vida completa del activo (pantalla y PDF), según los permisos de `u`. `r`: fila de SQL_ACTIVO. */
export async function hojaDeVida(db, r, u) {
  const basico = !completo(u);
  const { rows: reps } = await db.query(`${SQL_REPORTE} where r.equipo_id = $1 order by r.creado desc`, [r.id]);
  const reportes = reps.map(mapReporte);
  const acciones = {
    reportar: r.estado !== 'dado_de_baja',
    editar: P.editarActivos(u),
    operar: P.operarActivos(u) && r.estado !== 'dado_de_baja',
    estado: P.editarActivos(u) && r.estado !== 'dado_de_baja',
    trasladar: P.trasladarActivos(u) && r.estado !== 'dado_de_baja',
    mantenimiento: P.mantenimientoActivo(u) && r.estado !== 'dado_de_baja',
    documentos: P.documentosActivo(u) && r.estado !== 'dado_de_baja',
    baja: P.bajaActivos(u) && r.estado !== 'dado_de_baja',
    reactivar: P.bajaActivos(u) && r.estado === 'dado_de_baja',
    pdf: P.hojaActivo(u),
  };
  if (basico) return { ...mapActivo(r, { basico: true }), reportes: reportes.filter((x) => PENDIENTES.includes(x.estado) || x.estado === 'terminado'), acciones, basico: true };
  const hoy = hoyBogota();
  const [hist, docs, prevs, crono, proximas] = await Promise.all([
    db.query(`select h.*, us.nombre as usuario from activo_historial h left join usuarios us on us.id = h.usuario_id where h.equipo_id = $1 order by h.creado desc, h.id desc`, [r.id]),
    db.query(`select d.id, d.tipo, d.nombre, d.mime, d.bytes, d.creado, us.nombre as usuario from activo_documentos d left join usuarios us on us.id = d.subido_por
      where d.equipo_id = $1 and d.activo order by d.tipo, d.id`, [r.id]),
    db.query(`select p.id, p.titulo, p.proxima, p.cada, p.unidad_tiempo, p.activo from preventivos p where p.equipo_id = $1 and p.activo order by p.proxima`, [r.id]),
    db.query(`select x.*, t.nombre as tarea, t.codigo as tarea_codigo, t.id as tarea_id, us.nombre as usuario, pl.codigo as formato
      from tarea_activos x join tareas_programadas t on t.id = x.tarea_id join planes p on p.id = t.plan_id left join plantillas pl on pl.id = p.plantilla_id
      left join usuarios us on us.id = x.usuario_id where x.equipo_id = $1 order by x.registrado_en desc`, [r.id]),
    // Tareas del cronograma que incluyen este activo (próximas o en curso)
    db.query(`select t.id, t.nombre, t.fecha, t.estado, p.dias_aviso, p.id as plan_id, p.nombre as plan, p.frecuencia from tareas_programadas t join planes p on p.id = t.plan_id
      where t.unidad_id = $1 and t.estado in ('programada', 'en_ejecucion') and p.activo
        and (case when t.activos is not null then $2 = any(t.activos) when p.alcance = 'seleccion' then $2 = any(p.activos) else p.clase_id = $3 end)
        and not exists (select 1 from tarea_activos x where x.tarea_id = t.id and x.equipo_id = $2)
      order by t.fecha limit 5`, [r.unidad_id, r.id, r.clase_id]),
  ]);
  const historial = [
    ...hist.rows.map((h) => ({ id: h.id, tipo: h.tipo, descripcion: h.descripcion, datos: h.datos, costo: Number(h.costo), creado: h.creado,
      usuario: quien(h.nombre_actor, h.usuario) })),
    // Mantenimientos del cronograma: quedan en la hoja de vida de cada activo atendido
    ...crono.rows.map((x) => ({ id: `t${x.id}`, tipo: 'cronograma', descripcion: x.tarea, costo: Number(x.costo), creado: x.registrado_en,
      datos: { tareaId: x.tarea_id, codigo: x.tarea_codigo, resultado: x.resultado, motivo: x.motivo, observaciones: x.observaciones, reporteId: x.reporte_id, formato: x.formato },
      usuario: quien(x.nombre_actor, x.usuario) })),
  ].sort((a, b) => new Date(b.creado) - new Date(a.creado));
  const indicadores = indicadoresActivo({
    reportes, mantenimientos: historial.filter((h) => h.tipo === 'mantenimiento' || h.tipo === 'cronograma'), valor: r.valor,
    estados: historial.filter((h) => h.tipo === 'estado' || h.tipo === 'baja').map((h) => ({ creado: h.creado, a: h.datos?.a || (h.tipo === 'baja' ? 'dado_de_baja' : null) })),
  });
  const candidatos = [
    ...prevs.rows.map((p) => ({ tipo: 'preventivo', id: p.id, titulo: p.titulo, fecha: p.proxima })),
    ...proximas.rows.filter((t) => t.fecha >= hoy || t.estado === 'en_ejecucion').map((t) => ({ tipo: 'cronograma', id: t.id, titulo: t.nombre, fecha: t.fecha, plan: t.plan, frecuencia: t.frecuencia })),
  ].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  const proximo = candidatos[0] || null;
  // Para marcarlo desde el QR: tareas ya visibles en el tablero que lo incluyen y aún no lo tienen marcado
  const tareasEnCurso = proximas.rows.filter((t) => t.estado === 'en_ejecucion' || sumarDias(t.fecha, -t.dias_aviso) <= hoy).map((t) => ({ id: t.id, nombre: t.nombre, fecha: t.fecha }));
  const repuestos = await repuestosDeActivo(db, r.id);
  const hoja = { ...mapActivo(r), reportes, historial, repuestos, documentos: docs.rows, preventivos: prevs.rows, indicadores, proximo, tareasEnCurso, acciones, basico: false };
  return P.valoresActivo(u) ? hoja : sinValores(hoja);
}

export function rutasActivos(app, { db, eventos, dirFotos, notificar }) {
  const avisoCambio = (unidadId) => eventos.emitir({ tipo: 'activo', unidadId });
  const dirDocs = path.join(dirFotos, 'documentos');

  // ---------- Clases de activo
  const mapClase = (r) => ({ id: r.id, nombre: r.nombre, sigla: r.sigla, grupo: r.grupo, campos: r.campos || [], obligatorios: r.obligatorios || [],
    vidaUtilAnos: r.vida_util_anos == null ? null : Number(r.vida_util_anos), activa: r.activa, orden: r.orden, activos: r.activos ?? undefined });
  app.get('/api/clases-activo', async (req) => {
    // Las clases y los activos de la presentación no se cuentan ni se ven fuera de ella
    const demo = !!req.usuario?.demo;
    const { rows } = await db.query(`select ca.*, (select count(*) from equipos e where e.clase_id = ca.id and e.estado <> 'dado_de_baja'
        and (e.unidad_id in (select id from unidades where demostracion)) = $1)::int as activos
      from clases_activo ca where ($1 or not ca.demostracion) `, [demo]);
    return rows.map(mapClase).sort((a, b) => Number(b.activa) - Number(a.activa) || a.nombre.localeCompare(b.nombre, 'es'));
  });
  const esquemaClase = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 60 }, sigla: { type: 'string', minLength: 2, maxLength: 4 }, grupo: { enum: GRUPOS_ACTIVO },
    campos: { type: 'array', maxItems: 30 }, obligatorios: { type: 'array', maxItems: 40, items: { type: 'string', maxLength: 40 } },
    vidaUtilAnos: { type: ['number', 'null'], minimum: 0, maximum: 100 }, activa: { type: 'boolean' }, orden: { type: 'integer' } } };
  function limpiarClase(b, actual = {}) {
    const sigla = b.sigla != null ? b.sigla.trim().toUpperCase() : actual.sigla;
    if (!siglaClaseValida(sigla)) throw invalido('La sigla de la clase debe tener de 2 a 4 letras o números (ej. AA).');
    const v = validarCampos(b.campos ?? actual.campos ?? []);
    if (v.error) throw invalido(v.error);
    const validos = new Set([...CAMPOS_BASE.map((c) => c.clave), ...v.campos.map((c) => `datos.${c.clave}`)]);
    const obligatorios = [...new Set((b.obligatorios ?? actual.obligatorios ?? []).filter((k) => validos.has(k)))];
    return { sigla, campos: v.campos, obligatorios };
  }
  app.post('/api/clases-activo', { schema: { body: { ...esquemaClase, required: ['nombre', 'sigla'] } } }, async (req) => {
    if (!P.clasesActivo(req.usuario)) throw prohibido();
    const b = req.body;
    const l = limpiarClase(b);
    const { rows: [r] } = await db.query(`insert into clases_activo (nombre, sigla, grupo, campos, obligatorios, vida_util_anos, orden)
      values ($1,$2,$3,$4,$5,$6,(select coalesce(max(orden), 0) + 1 from clases_activo)) returning *`,
    [b.nombre.trim(), l.sigla, b.grupo || 'equipos', JSON.stringify(l.campos), l.obligatorios, b.vidaUtilAnos ?? null])
      .catch((e) => { if (e.code === '23505') throw invalido('Ya existe una clase con ese nombre o sigla.'); throw e; });
    await auditar(db, req, 'clase_activo_creada', { id: r.id, nombre: r.nombre, sigla: r.sigla });
    eventos.emitir({ tipo: 'catalogo' });
    return mapClase(r);
  });
  app.put('/api/clases-activo/:id', { schema: { body: esquemaClase } }, async (req) => {
    if (!P.clasesActivo(req.usuario)) throw prohibido();
    const { rows: [actual] } = await db.query('select * from clases_activo where id = $1', [Number(req.params.id) || 0]);
    if (!actual) throw noEncontrado();
    const b = req.body;
    const l = limpiarClase(b, actual);
    const { rows: [r] } = await db.query(`update clases_activo set nombre = coalesce($2, nombre), sigla = $3, grupo = coalesce($4, grupo), campos = $5, obligatorios = $6,
      vida_util_anos = case when $7::boolean then $8 else vida_util_anos end, activa = coalesce($9, activa), orden = coalesce($10, orden) where id = $1 returning *`,
    [actual.id, b.nombre?.trim() ?? null, l.sigla, b.grupo ?? null, JSON.stringify(l.campos), l.obligatorios, 'vidaUtilAnos' in b, b.vidaUtilAnos ?? null, b.activa ?? null, b.orden ?? null])
      .catch((e) => { if (e.code === '23505') throw invalido('Ya existe una clase con ese nombre o sigla.'); throw e; });
    // El nombre de la clase también queda en «tipo» (compatibilidad con pantallas y reportes viejos)
    if (b.nombre) await db.query('update equipos set tipo = $2 where clase_id = $1', [actual.id, r.nombre]);
    await auditar(db, req, 'clase_activo_editada', { id: r.id, nombre: r.nombre, cambios: b });
    eventos.emitir({ tipo: 'catalogo' });
    return mapClase(r);
  });

  // §11.5 Unir dos clases que son la misma cosa
  app.post('/api/clases-activo/:id/unir', { schema: { body: { type: 'object', required: ['con'], additionalProperties: false, properties: { con: { type: 'integer' } } } } }, async (req) => {
    if (!P.clasesActivo(req.usuario)) throw prohibido();
    const de = Number(req.params.id) || 0;
    if (de === req.body.con) throw invalido('Elija otra clase.');
    const r = await tx(db, (c) => unirClases(c, de, req.body.con, req.usuario.id));
    if (!r) throw noEncontrado('La clase no existe o fue eliminada.');
    eventos.emitir({ tipo: 'catalogo' }); eventos.emitir({ tipo: 'activo' });
    return r;
  });

  // §11.6 Lista de marcas: las sugerencias al escribir y, para quien administra las clases, unir o corregir
  app.get('/api/marcas', async (req) => {
    if (!P.activos(req.usuario)) throw prohibido();
    const { rows } = await db.query(`select m.nombre, count(e.id)::int as activos from (select distinct nombre from marcas) m
      left join equipos e on e.marca = m.nombre and e.estado <> 'dado_de_baja' and (e.unidad_id in (select id from unidades where demostracion)) = $1 group by m.nombre`, [!!req.usuario.demo]);
    const marcas = rows.filter((m) => m.activos > 0 || !req.usuario.demo).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return { marcas, parecidas: P.clasesActivo(req.usuario) ? marcasParecidas(marcas.filter((m) => m.activos > 0)) : [] };
  });
  app.post('/api/marcas/unir', { schema: { body: { type: 'object', required: ['de', 'a'], additionalProperties: false, properties: {
    de: { type: 'string', minLength: 1, maxLength: 60 }, a: { type: 'string', minLength: 1, maxLength: 60 }, renombrar: { type: 'boolean' } } } } }, async (req) => {
    if (!P.clasesActivo(req.usuario)) throw prohibido();
    const { de, a, renombrar } = req.body;
    if (de === a.trim()) throw invalido('Elija otra marca.');
    const r = await tx(db, (c) => (renombrar ? renombrarMarca : unirMarcas)(c, de, a, req.usuario.id));
    eventos.emitir({ tipo: 'activo' });
    return r;
  });

  // ---------- Lista de activos
  async function listar(req, q, { detalle = true } = {}) {
    const u = req.usuario;
    const cond = ['($1::boolean or e.unidad_id = any($2))'];
    const val = [u.todas, u.unidades];
    const add = (sql, v) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };
    if (entero(q.unidad)) add('e.unidad_id = ?', entero(q.unidad));
    if (entero(q.ubicacion)) add('e.ubicacion_id = ?', entero(q.ubicacion));
    if (q.sinUbicacion === '1') cond.push('e.ubicacion_id is null');
    // 12.5.1 Varias ubicaciones a la vez: ?ubicaciones=1,2,3
    const varias = String(q.ubicaciones || '').split(',').map(Number).filter((x) => x > 0);
    if (varias.length) add('e.ubicacion_id = any(?)', varias.slice(0, 500));
    if (entero(q.clase)) add('e.clase_id = ?', entero(q.clase));
    if (q.grupo && GRUPOS_ACTIVO.includes(q.grupo)) add('ca.grupo = ?', q.grupo);
    if (ESTADOS_ACTIVO.includes(q.estado)) add('e.estado = ?', q.estado);
    else if (q.estado !== 'todos') cond.push(`e.estado <> 'dado_de_baja'`);
    if (q.ids) add('e.id = any(?)', String(q.ids).split(',').map(Number).filter(Number.isInteger).slice(0, 2000));
    const texto = String(q.q || '').trim().slice(0, 60);
    if (texto) {
      const donde = SQL_TEXTO(['u.nombre', 'u.sigla', SQL_LUGAR('ub'), 'e.codigo', 'e.nombre', 'e.serie', 'e.marca', 'e.modelo', 'ca.nombre']);
      for (const x of condiciones(texto)) add(`${donde} ~ ?`, x);
    }
    const { rows } = await db.query(`${SQL_LISTA} where ${cond.join(' and ')}
      order by u.nombre, lower(ca.nombre) nulls last, nullif(substring(coalesce(ub.nombre, '') from '^[0-9]+'), '')::numeric nulls last, lower(substring(ub.nombre from '^[0-9]*(.*)$')) nulls first, e.codigo limit 3000`, val);
    const basico = !completo(u);
    if (detalle) await completarFilas(db, rows);
    let lista = rows.map((r) => mapActivo(r, { basico }));
    if (q.faltantes === '1' && !basico) lista = lista.filter(incompleto);
    return P.valoresActivo(u) ? lista : lista.map((a) => ({ ...a, valor: null, factura: null }));
  }
  app.get('/api/activos', async (req) => {
    // Desde «Reportar daño» se piden los de una ubicación (cualquier rol); la lista completa es para mantenimiento y administración
    if (!entero(req.query.ubicacion) && !P.activos(req.usuario)) throw prohibido();
    return listar(req, req.query);
  });
  /**
   * §13 Lo que pinta la pantalla de Activos, en una sola consulta: 50 filas resumidas (el resto se pide al bajar), los ids
   * de todo lo que cumple el filtro (para «Anterior / Siguiente» y para elegir todos) y las cuentas por motel y por lugar.
   */
  app.get('/api/activos/lista', async (req) => {
    if (!P.activos(req.usuario)) throw prohibido();
    const q = req.query;
    const unidad = entero(q.unidad), desde = Math.max(0, entero(q.desde) || 0), limite = Math.min(500, Math.max(1, entero(q.limite) || 50));
    if (unidad) exigirUnidad(req, unidad);
    const todas = await listar(req, { ...q, unidad: null }, { detalle: false });
    const filas = unidad ? todas.filter((a) => a.unidadId === unidad) : todas;
    // En el celular y al elegir un lugar se agrupa por habitación: el orden es por lugar, no por clase
    if (q.orden === 'lugar') {
      filas.sort((a, b) => a.unidad.localeCompare(b.unidad, 'es') || Number(!a.ubicacionId) - Number(!b.ubicacionId)
        || (a.ubicacionId === b.ubicacionId ? 0 : compararLugares({ clase: a.ubicacionClase, nombre: a.ubicacion }, { clase: b.ubicacionClase, nombre: b.ubicacion })));
    }
    // «television» trae también muebles y controles de TV: primero lo que es de esa clase, después lo demás
    const esClase = q.q && !q.clase ? nombraClase(String(q.q)) : null;
    const primeros = esClase ? filas.filter((a) => esClase(a.clase)).length : 0;
    const conDivision = primeros > 0 && primeros < filas.length;
    if (conDivision) filas.sort((a, b) => Number(esClase(b.clase)) - Number(esClase(a.clase)));
    const pagina = await completarFilas(db, filas.slice(desde, desde + limite), { costos: false });
    const resumen = (a) => ({ id: a.id, codigo: a.codigo, nombre: a.nombre, claseId: a.claseId, clase: a.clase, unidadId: a.unidadId, unidad: a.unidad, ubicacionId: a.ubicacionId, ubicacion: a.ubicacion,
      ubicacionClase: a.ubicacionClase, estado: a.estado, marca: a.marca, modelo: a.modelo, serie: a.serie, abiertos: a.abiertos, fotoId: a.foto_id, faltantes: a.faltantes || [], porConfirmar: a.porConfirmar });
    const out = { total: filas.length, enTodos: todas.length, primeros: conDivision ? primeros : null, desde, filas: pagina.map(resumen) };
    if (desde > 0) return out;
    const porUnidad = {}, lugares = new Map();
    for (const a of todas) porUnidad[a.unidadId] = (porUnidad[a.unidadId] || 0) + 1;
    for (const a of filas) {
      const k = `${a.unidadId}|${a.ubicacionId || 0}`;
      const x = lugares.get(k) || { unidadId: a.unidadId, ubicacionId: a.ubicacionId || null, activos: 0, sinOperar: 0, incompletos: 0 };
      x.activos++; if (a.estado !== 'operativo') x.sinOperar++; if (a.sinIdentificar) x.incompletos++;
      lugares.set(k, x);
    }
    return { ...out, ids: filas.map((a) => a.id), porUnidad, incompletos: filas.filter(incompleto).length, lugares: [...lugares.values()] };
  });

  /** §11.4 Cambiar la marca, la clase o el estado de varios a la vez. Los que no se puedan se informan, los demás se guardan. */
  app.post('/api/activos/lote', { schema: { body: { type: 'object', required: ['ids', 'campo', 'valor'], additionalProperties: false, properties: {
    ids: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'integer' } }, campo: { enum: ['marca', 'clase', 'estado'] }, valor: { type: ['string', 'integer'] } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.editarActivos(u)) throw prohibido();
    const { campo } = req.body;
    const { rows } = await db.query('select id, unidad_id, codigo, estado, marca, clase_id, datos from equipos where id = any($1) order by id', [[...new Set(req.body.ids)]]);
    for (const id of new Set(rows.map((r) => r.unidad_id))) exigirUnidad(req, id);
    if (!rows.length) throw noEncontrado('No existen o fueron eliminados.');
    let clase = null, valor = req.body.valor;
    if (campo === 'clase') {
      ({ rows: [clase] } = await db.query('select * from clases_activo where id = $1 and activa', [entero(valor) || 0]));
      if (!clase) throw invalido('Elija una clase válida.');
    }
    if (campo === 'estado' && !['operativo', 'en_reparacion', 'fuera_de_servicio'].includes(valor)) throw invalido('Elija un estado. La baja se hace uno por uno, con motivo y foto.');
    if (campo === 'marca' && !String(valor).trim()) throw invalido('Escriba la marca.');
    const omitidos = [];
    let cambiados = 0;
    await tx(db, async (c) => {
      if (campo === 'marca') valor = await marcaCanonica(c, valor);
      for (const r of rows) {
        if (r.estado === 'dado_de_baja') { omitidos.push({ codigo: r.codigo, motivo: 'está dado de baja' }); continue; }
        if (campo === 'marca') {
          if (r.marca === valor) continue;
          await c.query('update equipos set marca = $2, actualizado = now() where id = $1', [r.id, valor]);
        } else if (campo === 'clase') {
          if (r.clase_id === clase.id) continue;
          // Los datos propios de la clase anterior no se pierden: los que no son de la nueva quedan en el historial
          const d = limpiarDatosClase(r.datos || {}, clase.campos || []);
          await c.query('update equipos set clase_id = $2, tipo = $3, datos = $4, actualizado = now() where id = $1', [r.id, clase.id, clase.nombre, JSON.stringify(d.datos || {})]);
        } else {
          if (r.estado === valor) continue;
          await c.query('update equipos set estado = $2, estado_auto = false, actualizado = now() where id = $1', [r.id, valor]);
        }
        cambiados++;
        const texto = { marca: `Marca: ${r.marca || 'vacía'} → ${valor}`, clase: `Clase: → ${clase?.nombre}`, estado: `${NOMBRE_ESTADO_ACTIVO[r.estado]} → ${NOMBRE_ESTADO_ACTIVO[valor]}` }[campo];
        await registrarHistorial(c, { equipoId: r.id, tipo: campo === 'estado' ? 'estado' : 'editado', descripcion: texto, usuarioId: u.id, nombre: nombreActor(u),
          datos: campo === 'estado' ? { de: r.estado, a: valor } : { campos: [campo], ...(campo === 'clase' && { antes: r.clase_id, datosAntes: r.datos }) } });
      }
    });
    await auditar(db, req, 'activos_lote', { campo, valor: clase?.nombre || (campo === 'estado' ? NOMBRE_ESTADO_ACTIVO[valor] : valor), cantidad: cambiados, unidadId: new Set(rows.map((r) => r.unidad_id)).size === 1 ? rows[0].unidad_id : undefined });
    for (const id of new Set(rows.map((r) => r.unidad_id))) avisoCambio(id);
    return { cambiados, omitidos };
  });

  // Ruta vieja (pantallas guardadas en el celular antes de actualizar)
  app.get('/api/equipos', async (req) => {
    if (!entero(req.query.ubicacion) && !P.activos(req.usuario)) throw prohibido();
    return listar(req, req.query);
  });

  // §16.1 Cuántos activos hay en cada habitación o área y a cuántos les falta la marca, el modelo o la serie (selector de lugares)
  app.get('/api/ubicaciones/conteos', async (req) => {
    if (!P.activos(req.usuario)) throw prohibido();
    const m = new Map();
    for (const a of await listar(req, {}, { detalle: false })) {
      if (!a.ubicacionId) continue;
      const x = m.get(a.ubicacionId) || { ubicacionId: a.ubicacionId, activos: 0, incompletos: 0 };
      x.activos++; if (a.sinIdentificar) x.incompletos++;
      m.set(a.ubicacionId, x);
    }
    return [...m.values()];
  });

  async function cargar(req, ref) {
    const porCodigo = !/^\d+$/.test(String(ref));
    const { rows: [r] } = await db.query(`${SQL_ACTIVO} where ${porCodigo ? 'upper(e.codigo) = upper($1)' : 'e.id = $1'}`, [porCodigo ? String(ref).slice(0, 30) : Number(ref)]);
    if (!r) throw noEncontrado('El activo no existe o fue eliminado.');
    exigirUnidad(req, r.unidad_id);
    return r;
  }

  // ---------- Hoja de vida (por id o por código: el QR lleva el código)
  app.get('/api/activos/:ref', async (req) => {
    const r = await cargar(req, req.params.ref);
    return hojaDeVida(db, r, req.usuario);
  });

  // ---------- Crear y editar
  const txt = (v, max = 120) => (v == null ? null : String(v).trim().slice(0, max) || null);
  const esquemaActivo = { type: 'object', additionalProperties: false, properties: {
    unidadId: { type: 'integer' }, claseId: { type: 'integer' }, ubicacionId: { type: ['integer', 'null'] }, nombre: { type: 'string', minLength: 2, maxLength: 80 },
    marca: { type: ['string', 'null'], maxLength: 60 }, modelo: { type: ['string', 'null'], maxLength: 60 }, serie: { type: ['string', 'null'], maxLength: 60 },
    capacidad: { type: ['string', 'null'], maxLength: 60 }, voltaje: { type: ['string', 'null'], maxLength: 40 }, refrigerante: { type: ['string', 'null'], maxLength: 40 },
    dimensiones: { type: ['string', 'null'], maxLength: 60 }, material: { type: ['string', 'null'], maxLength: 60 }, accesorios: { type: ['string', 'null'], maxLength: 300 }, datos: { type: 'object' },
    proveedorId: { type: ['integer', 'null'] }, fechaCompra: { type: ['string', 'null'], maxLength: 10 }, factura: { type: ['string', 'null'], maxLength: 60 },
    valor: { type: ['number', 'null'], minimum: 0, maximum: 1e11 }, garantiaHasta: { type: ['string', 'null'], maxLength: 10 },
    vidaUtilAnos: { type: ['number', 'null'], minimum: 0, maximum: 100 }, notas: { type: ['string', 'null'], maxLength: 1000 }, porConfirmar: { type: ['string', 'null'], maxLength: 300 } } };
  const fecha = (v, nombre) => { if (v == null || v === '') return null; if (!esFechaValida(v)) throw invalido(`${nombre}: fecha inválida.`); return v; };

  /** §11.6 «Lectura dudosa» y parecidos salen del dato y quedan en «Dato por confirmar». La marca, con el nombre de la lista. */
  async function ordenarDatos(c, b) {
    const dudas = [], out = { ...b };
    for (const [k, t] of [['marca', 'Marca'], ['modelo', 'Modelo'], ['serie', 'Serie']]) {
      if (!(k in b) || b[k] == null) continue;
      const s = separarDuda(b[k]);
      out[k] = s.valor;
      if (s.duda) dudas.push([t, s.duda]);
    }
    if (out.marca) out.marca = await marcaCanonica(c, out.marca);
    if (out.nombre) out.nombre = sinCeros(out.nombre);
    if (dudas.length) out.porConfirmar = juntarDudas(out.porConfirmar, dudas);
    return { out, dudas };
  }

  async function revisarSerie(c, serie, excepto = 0, unidadSerie = null) {
    if (!serie) return;
    const { rows: [d] } = await c.query(`select e.codigo from equipos e join unidades un on un.id = e.unidad_id where lower(e.serie) = lower($1) and e.id <> $2
      and un.demostracion = coalesce((select demostracion from unidades where id = $3), false) limit 1`, [serie, excepto, unidadSerie ?? null]);
    if (d) throw invalido(`Ya existe un activo con la serie ${serie} (${d.codigo}).`);
  }
  async function revisarUbicacion(c, ubicacionId, unidadId) {
    if (!ubicacionId) return null;
    const { rows: [ub] } = await c.query('select id, unidad_id, nombre, clase from ubicaciones where id = $1', [ubicacionId]);
    if (!ub || ub.unidad_id !== unidadId) throw invalido('La ubicación no es de esa unidad.');
    return ub;
  }
  const etiquetaUb = (ub) => (!ub ? 'Sin ubicación' : ub.clase === 'habitacion' ? `Hab. ${ub.nombre}` : ub.nombre);

  app.post('/api/activos', { schema: { body: { ...esquemaActivo, required: ['unidadId', 'claseId', 'nombre'] } } }, async (req) => {
    const u = req.usuario;
    if (!P.crearActivos(u)) throw prohibido();
    const b = req.body;
    exigirUnidad(req, b.unidadId);
    const { rows: [clase] } = await db.query('select * from clases_activo where id = $1 and activa', [b.claseId]);
    if (!clase) throw invalido('Elija una clase válida.');
    const d = limpiarDatosClase(b.datos, clase.campos);
    if (d.error) throw invalido(d.error);
    const nuevo = await tx(db, async (c) => {
      const b = (await ordenarDatos(c, req.body)).out;
      await revisarUbicacion(c, b.ubicacionId, b.unidadId);
      const serie = txt(b.serie, 60);
      await revisarSerie(c, serie, 0, b.unidadId);
      const codigo = await nuevoCodigo(c, b.unidadId, clase.sigla);
      const { rows: [e] } = await c.query(`insert into equipos (unidad_id, ubicacion_id, clase_id, tipo, codigo, nombre, marca, modelo, serie, capacidad, voltaje, refrigerante,
          dimensiones, material, datos, proveedor_id, fecha_compra, factura, valor, garantia_hasta, vida_util_anos, notas, accesorios, por_confirmar)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) returning id`,
      [b.unidadId, b.ubicacionId || null, clase.id, clase.nombre, codigo, b.nombre.trim(), txt(b.marca), txt(b.modelo), serie, txt(b.capacidad), txt(b.voltaje), txt(b.refrigerante),
        txt(b.dimensiones), txt(b.material), JSON.stringify(d.datos), b.proveedorId || null, fecha(b.fechaCompra, 'Fecha de compra'), txt(b.factura), b.valor ?? null,
        fecha(b.garantiaHasta, 'Fin de la garantía'), b.vidaUtilAnos ?? (clase.vida_util_anos == null ? null : Number(clase.vida_util_anos)), txt(b.notas, 1000), txt(b.accesorios, 300), txt(b.porConfirmar, 300)]);
      await registrarHistorial(c, { equipoId: e.id, tipo: 'creado', descripcion: `Registrado como ${codigo}`, usuarioId: u.id, nombre: nombreActor(u) });
      return { id: e.id, codigo };
    });
    await auditar(db, req, 'activo_creado', { id: nuevo.id, codigo: nuevo.codigo, nombre: b.nombre });
    avisoCambio(b.unidadId);
    return nuevo;
  });

  app.put('/api/activos/:id', { schema: { body: esquemaActivo } }, async (req) => {
    const u = req.usuario;
    if (!P.editarActivos(u)) throw prohibido();
    const r = await cargar(req, Number(req.params.id) || 0);
    const b = req.body;
    if (b.unidadId && b.unidadId !== r.unidad_id) exigirUnidad(req, b.unidadId);
    const claseId = b.claseId ?? r.clase_id;
    const { rows: [clase] } = await db.query('select * from clases_activo where id = $1', [claseId]);
    if (!clase) throw invalido('Elija una clase válida.');
    const d = limpiarDatosClase(b.datos ?? r.datos, clase.campos);
    if (d.error) throw invalido(d.error);
    await tx(db, async (c) => {
      const { out, dudas } = await ordenarDatos(c, req.body);
      const b = out;
      if (dudas.length && !('porConfirmar' in req.body)) b.porConfirmar = juntarDudas(r.por_confirmar, dudas);
      const has = (k) => k in b;
      const unidadId = b.unidadId ?? r.unidad_id;
      const ubicacionId = has('ubicacionId') ? b.ubicacionId : r.ubicacion_id;
      const ub = await revisarUbicacion(c, ubicacionId, unidadId);
      if (has('serie')) await revisarSerie(c, txt(b.serie, 60), r.id, unidadId);
      const v = (k, col, fn = txt) => (has(k) ? fn(b[k]) : r[col]);
      await c.query(`update equipos set unidad_id = $2, ubicacion_id = $3, clase_id = $4, tipo = $5, nombre = $6, marca = $7, modelo = $8, serie = $9, capacidad = $10,
          voltaje = $11, refrigerante = $12, dimensiones = $13, material = $14, datos = $15, proveedor_id = $16, fecha_compra = $17, factura = $18, valor = $19,
          garantia_hasta = $20, vida_util_anos = $21, notas = $22, accesorios = $23, por_confirmar = $24, actualizado = now(),
          aviso_garantia_en = case when $20::date is distinct from garantia_hasta then null else aviso_garantia_en end where id = $1`,
      [r.id, unidadId, ubicacionId || null, clase.id, clase.nombre, has('nombre') ? b.nombre.trim() : r.nombre, v('marca', 'marca'), v('modelo', 'modelo'),
        has('serie') ? txt(b.serie, 60) : r.serie, v('capacidad', 'capacidad'), v('voltaje', 'voltaje'), v('refrigerante', 'refrigerante'), v('dimensiones', 'dimensiones'),
        v('material', 'material'), JSON.stringify(d.datos), has('proveedorId') ? b.proveedorId || null : r.proveedor_id,
        has('fechaCompra') ? fecha(b.fechaCompra, 'Fecha de compra') : r.fecha_compra, v('factura', 'factura'), has('valor') ? b.valor : r.valor,
        has('garantiaHasta') ? fecha(b.garantiaHasta, 'Fin de la garantía') : r.garantia_hasta, has('vidaUtilAnos') ? b.vidaUtilAnos : r.vida_util_anos, v('notas', 'notas', (x) => txt(x, 1000)), v('accesorios', 'accesorios', (x) => txt(x, 300)), v('porConfirmar', 'por_confirmar', (x) => txt(x, 300))]);
      if ((ubicacionId || null) !== (r.ubicacion_id || null)) {
        await registrarHistorial(c, { equipoId: r.id, tipo: 'traslado', descripcion: `De ${etiquetaUb(r.ubicacion_id ? { nombre: r.ubicacion, clase: r.ubicacion_clase } : null)} a ${etiquetaUb(ub)}`,
          datos: { de: r.ubicacion_id, a: ubicacionId || null }, usuarioId: u.id, nombre: nombreActor(u) });
      }
      const cambios = Object.keys(b).filter((k) => !['ubicacionId'].includes(k));
      if (cambios.length) await registrarHistorial(c, { equipoId: r.id, tipo: 'editado', descripcion: 'Actualizó la hoja de vida', datos: { campos: cambios }, usuarioId: u.id, nombre: nombreActor(u) });
    });
    await auditar(db, req, 'activo_editado', { id: r.id, codigo: r.codigo, cambios: Object.keys(b) });
    avisoCambio(r.unidad_id);
    return { ok: true };
  });

  // ---------- Traslado entre habitaciones o áreas (el QR sigue siendo el mismo)
  app.post('/api/activos/:id/traslado', { schema: { body: { type: 'object', required: ['ubicacionId'], additionalProperties: false, properties: {
    ubicacionId: { type: 'integer' }, motivo: { type: ['string', 'null'], maxLength: 300 }, nombre: { type: ['string', 'null'], maxLength: 80 } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.trasladarActivos(u)) throw prohibido();
    const r = await cargar(req, Number(req.params.id) || 0);
    if (r.estado === 'dado_de_baja') throw invalido('El activo está dado de baja.');
    if (req.body.ubicacionId === r.ubicacion_id) throw invalido('El activo ya está en esa ubicación.');
    await tx(db, async (c) => {
      const ub = await revisarUbicacion(c, req.body.ubicacionId, r.unidad_id);
      await c.query('update equipos set ubicacion_id = $2, actualizado = now() where id = $1', [r.id, ub.id]);
      await registrarHistorial(c, { equipoId: r.id, tipo: 'traslado',
        descripcion: `De ${etiquetaUb(r.ubicacion_id ? { nombre: r.ubicacion, clase: r.ubicacion_clase } : null)} a ${etiquetaUb(ub)}${req.body.motivo?.trim() ? `: ${req.body.motivo.trim()}` : ''}`,
        datos: { de: r.ubicacion_id, a: ub.id }, usuarioId: u.id, nombre: nombreActor(u, req.body.nombre) });
    });
    avisoCambio(r.unidad_id);
    return { ok: true };
  });

  // ---------- Cambio de estado (operativo, en reparación, fuera de servicio). Dar de baja va aparte.
  app.post('/api/activos/:id/estado', { schema: { body: { type: 'object', required: ['estado'], additionalProperties: false, properties: {
    estado: { enum: ['operativo', 'en_reparacion', 'fuera_de_servicio'] }, motivo: { type: ['string', 'null'], maxLength: 300 }, nombre: { type: ['string', 'null'], maxLength: 80 } } } } }, async (req) => {
    const u = req.usuario;
    const r = await cargar(req, Number(req.params.id) || 0);
    if (r.estado === 'dado_de_baja' ? !P.bajaActivos(u) : !P.editarActivos(u) && !P.mantenimientoActivo(u)) throw prohibido();
    if (r.estado === req.body.estado) throw invalido('El activo ya está en ese estado.');
    const motivo = req.body.motivo?.trim() || null;
    if (r.estado === 'dado_de_baja' && !motivo) throw invalido('Escriba por qué se reactiva.');
    await tx(db, async (c) => {
      await c.query(`update equipos set estado = $2, estado_auto = false, activo = true, baja_motivo = case when $2 = 'dado_de_baja' then baja_motivo else null end,
        baja_en = case when $2 = 'dado_de_baja' then baja_en else null end, actualizado = now() where id = $1`, [r.id, req.body.estado]);
      await registrarHistorial(c, { equipoId: r.id, tipo: 'estado', descripcion: `${NOMBRE_ESTADO_ACTIVO[r.estado]} → ${NOMBRE_ESTADO_ACTIVO[req.body.estado]}${motivo ? `: ${motivo}` : ''}`,
        datos: { de: r.estado, a: req.body.estado }, usuarioId: u.id, nombre: nombreActor(u, req.body.nombre) });
    });
    avisoCambio(r.unidad_id);
    return { ok: true };
  });

  // ---------- Dar de baja: motivo y foto obligatorios. Sale del cronograma; la hoja de vida se conserva.
  app.post('/api/activos/:id/baja', { schema: { body: { type: 'object', required: ['motivo', 'documentoId'], additionalProperties: false, properties: {
    motivo: { type: 'string', minLength: 5, maxLength: 500 }, documentoId: { type: 'integer' } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.bajaActivos(u)) throw prohibido();
    const r = await cargar(req, Number(req.params.id) || 0);
    if (r.estado === 'dado_de_baja') throw invalido('El activo ya está dado de baja.');
    const { rows: [doc] } = await db.query(`select id from activo_documentos where id = $1 and equipo_id = $2 and activo and mime like 'image/%'`, [req.body.documentoId, r.id]);
    if (!doc) throw invalido('Agregue la foto del activo dado de baja.');
    await tx(db, async (c) => {
      await c.query(`update activo_documentos set tipo = 'baja' where id = $1`, [doc.id]);
      await c.query(`update equipos set estado = 'dado_de_baja', activo = false, baja_motivo = $2, baja_en = now(), estado_auto = false, actualizado = now() where id = $1`, [r.id, req.body.motivo.trim()]);
      await registrarHistorial(c, { equipoId: r.id, tipo: 'baja', descripcion: `Dado de baja: ${req.body.motivo.trim()}`, datos: { de: r.estado, a: 'dado_de_baja', documentoId: doc.id },
        usuarioId: u.id, nombre: nombreActor(u) });
      await c.query('update preventivos set activo = false where equipo_id = $1', [r.id]);
    });
    await auditar(db, req, 'activo_baja', { id: r.id, codigo: r.codigo, motivo: req.body.motivo.trim() });
    avisoCambio(r.unidad_id);
    return { ok: true };
  });

  // ---------- Mantenimiento registrado directamente en el activo (fuera del cronograma)
  app.post('/api/activos/:id/mantenimientos', { schema: { body: { type: 'object', required: ['descripcion'], additionalProperties: false, properties: {
    tipo: { enum: ['preventivo', 'correctivo'] }, descripcion: { type: 'string', minLength: 3, maxLength: 1000 }, materiales: { type: ['string', 'null'], maxLength: 500 },
    costo: { type: ['number', 'null'], minimum: 0, maximum: 1e10 }, ejecutor: { type: ['string', 'null'], maxLength: 120 }, fecha: { type: ['string', 'null'], maxLength: 10 },
    nombre: { type: ['string', 'null'], maxLength: 80 } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.mantenimientoActivo(u)) throw prohibido();
    const r = await cargar(req, Number(req.params.id) || 0);
    if (r.estado === 'dado_de_baja') throw invalido('El activo está dado de baja.');
    const b = req.body;
    if (b.fecha && (!esFechaValida(b.fecha) || b.fecha > hoyBogota())) throw invalido('La fecha del mantenimiento no puede ser futura.');
    await tx(db, (c) => registrarHistorial(c, { equipoId: r.id, tipo: 'mantenimiento', descripcion: b.descripcion.trim(), costo: b.costo || 0,
      datos: { tipo: b.tipo || 'preventivo', materiales: b.materiales?.trim() || null, ejecutor: b.ejecutor?.trim() || null, fecha: b.fecha || hoyBogota() },
      usuarioId: u.id, nombre: nombreActor(u, b.nombre), creado: b.fecha && b.fecha < hoyBogota() ? `${b.fecha}T12:00:00-05:00` : null }));
    avisoCambio(r.unidad_id);
    return { ok: true };
  });

  // ---------- Documentos: fotos del activo y de su placa, factura, manual, certificados, fichas técnicas (JPEG, PNG o PDF)
  const tipoArchivo = (b) => {
    if (esJpeg(b)) return { mime: 'image/jpeg', ext: 'jpg' };
    if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: 'image/png', ext: 'png' };
    if (b.length > 5 && b.subarray(0, 5).toString() === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
    return null;
  };
  // La importación con fotos sube cientos de fotos seguidas: por eso el límite es amplio
  app.post('/api/activos/:id/documentos', { config: { rateLimit: { max: 1500, timeWindow: '10 minutes' } } }, async (req) => {
    const u = req.usuario;
    if (!P.documentosActivo(u)) throw prohibido();
    const r = await cargar(req, Number(req.params.id) || 0);
    if (!req.isMultipart()) throw invalido('Envíe el archivo.');
    let buf = null, tipo = 'otro', nombre = null;
    for await (const parte of req.parts()) {
      if (parte.type === 'file') { if (parte.fieldname === 'archivo') { buf = await parte.toBuffer(); nombre = nombre || parte.filename; } else await parte.toBuffer(); }
      else if (parte.fieldname === 'tipo') tipo = String(parte.value);
      else if (parte.fieldname === 'nombre') nombre = String(parte.value).trim().slice(0, 120) || nombre;
    }
    if (!buf) throw invalido('Falta el archivo.');
    if (!TIPOS_DOCUMENTO.includes(tipo)) throw invalido('Tipo de documento desconocido.');
    const t = tipoArchivo(buf);
    if (!t) throw invalido('El archivo debe ser una foto (JPEG o PNG) o un PDF.');
    const contenido = t.mime === 'image/jpeg' ? quitarMetadatos(buf) : buf;
    const hoy = new Date();
    const sub = `${hoy.getUTCFullYear()}/${String(hoy.getUTCMonth() + 1).padStart(2, '0')}`;
    await fsp.mkdir(path.join(dirDocs, sub), { recursive: true });
    const archivo = `documentos/${sub}/${crypto.randomUUID()}.${t.ext}`;
    await fsp.writeFile(path.join(dirFotos, archivo), contenido);
    const { rows: [d] } = await db.query(`insert into activo_documentos (equipo_id, tipo, nombre, archivo, mime, bytes, subido_por) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [r.id, tipo, String(nombre || '').replace(/[\r\n]/g, ' ').slice(0, 120) || null, archivo, t.mime, contenido.length, u.id]);
    if (tipo !== 'baja') await tx(db, (c) => registrarHistorial(c, { equipoId: r.id, tipo: 'documento', descripcion: `Agregó ${nombre || tipo}`, datos: { documentoId: d.id, tipo }, usuarioId: u.id, nombre: nombreActor(u) }));
    avisoCambio(r.unidad_id);
    return { id: d.id, mime: t.mime };
  });

  app.get('/api/documentos/:id', async (req, reply) => {
    const { rows: [d] } = await db.query('select d.*, e.unidad_id from activo_documentos d join equipos e on e.id = d.equipo_id where d.id = $1', [Number(req.params.id) || 0]);
    if (!d) throw noEncontrado('El documento no existe.');
    exigirUnidad(req, d.unidad_id);
    if ((!completo(req.usuario) && !['foto', 'placa'].includes(d.tipo)) || (!P.valoresActivo(req.usuario) && ['factura', 'compra'].includes(d.tipo))) throw prohibido();
    const abs = path.resolve(dirFotos, d.archivo);
    if (!abs.startsWith(path.resolve(dirFotos) + path.sep) || !fs.existsSync(abs)) throw noEncontrado('El archivo no está en el servidor.');
    const nombre = (d.nombre || `documento-${d.id}`).replace(/["\\]/g, '');
    const ext = d.mime === 'application/pdf' ? '.pdf' : d.mime === 'image/png' ? '.png' : '.jpg';
    // §13 En las listas, la versión pequeña (se hace la primera vez que se pide y queda guardada)
    if (['1', '2'].includes(req.query.m) && d.mime.startsWith('image/')) return enviarFoto(reply, dirFotos, d.archivo, req.query.m);
    reply.header('Cache-Control', 'private, max-age=604800, immutable').type(d.mime)
      .header('Content-Disposition', `inline; filename="${encodeURIComponent(nombre.endsWith(ext) ? nombre : nombre + ext)}"`);
    return reply.send(fs.createReadStream(abs));
  });

  app.post('/api/documentos/:id/quitar', async (req) => {
    if (!P.documentosActivo(req.usuario)) throw prohibido();
    const { rows: [d] } = await db.query('select d.*, e.unidad_id from activo_documentos d join equipos e on e.id = d.equipo_id where d.id = $1', [Number(req.params.id) || 0]);
    if (!d) throw noEncontrado();
    exigirUnidad(req, d.unidad_id);
    if (d.tipo === 'baja') throw invalido('La foto de la baja no se puede quitar.');
    await db.query('update activo_documentos set activo = false where id = $1', [d.id]);
    await tx(db, (c) => registrarHistorial(c, { equipoId: d.equipo_id, tipo: 'documento', descripcion: `Quitó ${d.nombre || d.tipo}`, datos: { documentoId: d.id, quitado: true }, usuarioId: req.usuario.id }));
    return { ok: true };
  });

  // ---------- Carga masiva desde Excel (plantilla con la hoja «Activos»)
  app.post('/api/activos/importar', { bodyLimit: 6 * 1024 * 1024, schema: { body: { type: 'object', required: ['filas'], additionalProperties: false, properties: {
    filas: { type: 'array', maxItems: 6000 }, confirmar: { type: 'boolean' }, crearFaltantes: { type: 'boolean' }, actualizar: { type: 'boolean' } } } } }, async (req) => {
    const u = req.usuario;
    if (!P.crearActivos(u)) throw prohibido();
    const filas = req.body.filas.map((f) => (Array.isArray(f) ? f.slice(0, 40).map((v) => (v == null ? '' : String(v).slice(0, 300))) : []));
    const t = leerTablaActivos(filas);
    if (!t.encontrada) throw invalido(t.error);
    const [unidades, clases, ubicaciones, proveedores, series, existentes] = await Promise.all([
      db.query('select id, sigla, nombre from unidades where activa and ($1::boolean or id = any($2))', [u.todas, u.unidades]),
      db.query('select id, nombre, sigla, campos, vida_util_anos from clases_activo where activa and ($1 or not demostracion)', [!!u.demo]),
      db.query('select id, unidad_id, nombre, clase from ubicaciones where activa'),
      db.query('select id, nombre from proveedores where activo'),
      db.query(`select lower(e.serie) as s from equipos e join unidades un on un.id = e.unidad_id where e.serie is not null and e.serie <> '' and un.demostracion = $1`, [!!u.demo]),
      db.query(`select id, unidad_id, ubicacion_id, nombre, codigo, serie from equipos where estado <> 'dado_de_baja' and ($1::boolean or unidad_id = any($2))`, [u.todas, u.unidades]),
    ]);
    const v = validarActivos(t.datos, {
      unidades: unidades.rows, clases: clases.rows, ubicaciones: ubicaciones.rows.map((x) => ({ id: x.id, unidadId: x.unidad_id, nombre: x.nombre, clase: x.clase })),
      proveedores: proveedores.rows, seriesExistentes: new Set(series.rows.map((x) => normalizar(x.s))), actualizar: req.body.actualizar !== false,
      existentes: existentes.rows.map((x) => ({ id: x.id, unidadId: x.unidad_id, ubicacionId: x.ubicacion_id, nombre: x.nombre, codigo: x.codigo, serie: x.serie })),
      crearUbicaciones: !!req.body.crearFaltantes && P.ubicaciones(u), crearClases: !!req.body.crearFaltantes && P.clasesActivo(u),
    });
    const nAct = v.registros.filter((x) => x.actualizarId).length;
    const resumen = { nuevos: v.registros.length - nAct, actualizados: nAct, errores: v.errores.length, omitidos: v.avisos.filter((a) => /se omite/.test(a.mensaje)).length };
    if (!req.body.confirmar) return { ...v, resumen };
    if (v.errores.length) throw invalido('Corrija los errores del archivo antes de importar.');
    const creados = [];
    await tx(db, async (c) => {
      // Habitaciones, áreas y clases que no existían (solo si se pidió y el usuario tiene ese permiso)
      const ubNuevas = new Map(), claseNuevas = new Map();
      const { rows: siglas } = await c.query('select sigla from clases_activo');
      const usadas = new Set(siglas.map((x) => x.sigla));
      for (const x of v.registros) {
        if (x.ubicacionNueva) {
          const k = `${x.unidadId}|${normalizar(x.ubicacionNueva.nombre)}`;
          if (!ubNuevas.has(k)) {
            const { rows: [ub] } = await c.query(`insert into ubicaciones (unidad_id, clase, nombre) values ($1, $2, $3)
              on conflict (unidad_id, clase, lower(nombre)) do update set activa = true returning id`, [x.unidadId, x.ubicacionNueva.clase, x.ubicacionNueva.nombre]);
            ubNuevas.set(k, ub.id);
          }
          x.ubicacionId = ubNuevas.get(k);
        }
        if (x.claseNueva) {
          const k = normalizar(x.claseNueva);
          if (!claseNuevas.has(k)) {
            const sigla = siglaNueva(x.claseNueva, usadas);
            usadas.add(sigla);
            const { rows: [cl] } = await c.query(`insert into clases_activo (nombre, sigla, grupo, orden) values ($1, $2, 'otros', 900) returning id, nombre, sigla, vida_util_anos`, [x.claseNueva, sigla]);
            clases.rows.push(cl);
            claseNuevas.set(k, cl.id);
          }
          x.claseId = claseNuevas.get(k);
        }
      }
      for (const x of v.registros) {
        if (x.marca) x.marca = await marcaCanonica(c, x.marca);
        if (x.actualizarId) {
          // Solo se llenan o cambian los datos que trae la fila; lo vacío se deja como estaba. Las fotos se agregan.
          await c.query(`update equipos set marca = coalesce($2, marca), modelo = coalesce($3, modelo), serie = coalesce($4, serie), capacidad = coalesce($5, capacidad),
              voltaje = coalesce($6, voltaje), refrigerante = coalesce($7, refrigerante), dimensiones = coalesce($8, dimensiones), material = coalesce($9, material),
              proveedor_id = coalesce($10, proveedor_id), fecha_compra = coalesce($11, fecha_compra), factura = coalesce($12, factura), valor = coalesce($13, valor),
              garantia_hasta = coalesce($14, garantia_hasta), vida_util_anos = coalesce($15, vida_util_anos), notas = coalesce($16, notas), por_confirmar = coalesce($17, por_confirmar) where id = $1`,
          [x.actualizarId, x.marca, x.modelo, x.serie, x.capacidad, x.voltaje, x.refrigerante, x.dimensiones, x.material, x.proveedorId, x.fechaCompra, x.factura, x.valor,
            x.garantiaHasta, x.vidaUtilAnos, x.notas, x.porConfirmar]);
          await registrarHistorial(c, { equipoId: x.actualizarId, tipo: 'editado', descripcion: 'Datos actualizados desde Excel', usuarioId: u.id, nombre: nombreActor(u) });
          creados.push({ id: x.actualizarId, codigo: x.codigo, nombre: x.nombre, fila: x.fila, fotos: x.fotos, placas: x.placas, actualizado: true });
          continue;
        }
        const clase = clases.rows.find((k) => k.id === x.claseId);
        const codigo = await nuevoCodigo(c, x.unidadId, clase.sigla);
        const { rows: [e] } = await c.query(`insert into equipos (unidad_id, ubicacion_id, clase_id, tipo, codigo, nombre, marca, modelo, serie, capacidad, voltaje, refrigerante,
            dimensiones, material, proveedor_id, fecha_compra, factura, valor, garantia_hasta, vida_util_anos, notas, por_confirmar)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) returning id`,
        [x.unidadId, x.ubicacionId, clase.id, clase.nombre, codigo, x.nombre, x.marca, x.modelo, x.serie, x.capacidad, x.voltaje, x.refrigerante, x.dimensiones, x.material,
          x.proveedorId, x.fechaCompra, x.factura, x.valor, x.garantiaHasta, x.vidaUtilAnos ?? (clase.vida_util_anos == null ? null : Number(clase.vida_util_anos)), x.notas, x.porConfirmar]);
        await registrarHistorial(c, { equipoId: e.id, tipo: 'creado', descripcion: `Importado desde Excel como ${codigo}`, usuarioId: u.id });
        if (x.estado && x.estado !== 'operativo') {
          await c.query('update equipos set estado = $2 where id = $1', [e.id, x.estado]);
          await registrarHistorial(c, { equipoId: e.id, tipo: 'estado', descripcion: `Estado inicial: ${NOMBRE_ESTADO_ACTIVO[x.estado]}`, datos: { estado: x.estado }, usuarioId: u.id });
        }
        creados.push({ id: e.id, codigo, nombre: x.nombre, fila: x.fila, fotos: x.fotos, placas: x.placas });
      }
    });
    await auditar(db, req, 'activos_importados', { cantidad: creados.length - nAct, actualizados: nAct });
    for (const id of new Set(v.registros.map((x) => x.unidadId))) avisoCambio(id);
    return { ...v, resumen, importado: true, creados };
  });

  // ---------- Hoja de etiquetas QR en PDF (unidad, ubicación, clase o una lista de ids; tamaño en cm)
  app.get('/api/activos/etiquetas.pdf', async (req, reply) => {
    if (!P.etiquetasActivo(req.usuario)) throw prohibido();
    const q = req.query;
    const ancho = Math.min(15, Math.max(2.5, Number(q.ancho) || 5)), alto = Math.min(15, Math.max(1.5, Number(q.alto) || 3));
    const lista = await listar(req, { unidad: q.unidad, ubicacion: q.ubicacion, clase: q.clase, ids: q.ids, estado: q.estado, q: q.q });
    const empresa = await leerEmpresa(db, dirFotos);
    const base = urlPublica(req);
    const pdf = await pdfEtiquetas({
      activos: lista.map((a) => ({ codigo: a.codigo, nombre: a.nombre, clase: a.clase, unidad: a.unidad, color: empresa.colores[a.unidad], ubicacion: a.ubicacion ? lugarCorto(a) : '' })),
      url: (codigo) => `${base}/activo/${encodeURIComponent(codigo)}`, ancho, alto, logo: empresa.logo, empresa: empresa.nombreCorto,
    });
    reply.header('Content-Disposition', `${req.query.descargar === '1' ? 'attachment' : 'inline'}; filename="Etiquetas de activos ${hoyBogota()}.pdf"`).type('application/pdf');
    return reply.send(pdf);
  });

  /** Aviso antes de que venza la garantía (30 días), una sola vez por fecha de garantía. */
  async function avisarGarantias() {
    const hoy = hoyBogota();
    const { rows } = await db.query(`update equipos set aviso_garantia_en = now()
      where estado <> 'dado_de_baja' and garantia_hasta is not null and aviso_garantia_en is null and garantia_hasta between $1::date and $2::date
      returning id, unidad_id, codigo, nombre, garantia_hasta`, [hoy, sumarDias(hoy, 30)]);
    for (const e of rows) {
      await notificar({ usuarios: await usuariosDeUnidad(db, e.unidad_id, ['jefe', 'gerencia']), reporte: null, tipo: 'garantia',
        unidadId: e.unidad_id, titulo: `Garantía por vencer: ${e.codigo}`, texto: `${e.nombre} · vence el ${e.garantia_hasta.split('-').reverse().join('/')}`, enlace: `/activo/${e.codigo}` });
    }
    return rows.length;
  }

  return { avisarGarantias };
}

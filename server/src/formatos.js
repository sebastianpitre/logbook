// Formatos PDF para entes de control (sección 4): registro por activo, registro consolidado por tarea, hoja de vida del
// activo y todos los registros de una unidad en un rango de fechas. Encabezado controlado, firmas en blanco y un QR
// que lleva a la verificación pública en Logbook (la autoridad comprueba que el documento es auténtico).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { invalido, noEncontrado, prohibido, exigirUnidad } from './auth.js';
import { leerEmpresa, urlPublica, entero } from './comun.js';
import { P } from './logic/permisos.js';
import { esFechaValida, formatoFecha, formatoHora, fechaBogota, hoyBogota } from './logic/fechas.js';
import { NOMBRE_RESULTADO } from './logic/cronograma.js';
import { NOMBRE_ESTADO_ACTIVO, indicadoresActivo } from './logic/activos.js';
import { CM, MARGEN, COLOR, F, bloqueFirmas, campos, tabla as tablaEstandar, documentoEstandar, pesos, mayuscula, pastilla, dibujarQR } from './pdf.js';
import { SQL_ACTIVO, hojaDeVida } from './activos.js';
import { repuestosDeActivo } from './inventario.js';

const ESTADO_FINAL = { operativo: 'Operativo', observacion: 'Operativo con observación', fuera_de_servicio: 'Fuera de servicio' };
const lugar = (clase, nombre) => (!nombre ? 'Sin ubicación' : clase === 'habitacion' ? `Hab. ${nombre}` : nombre);

// ---------- Firma de verificación (HMAC con una clave propia guardada en la base)
export async function claveVerificacion(db) {
  const { rows } = await db.query(`select valor from ajustes where clave = 'verificacion'`);
  if (rows[0]?.valor?.clave) return rows[0].valor.clave;
  const clave = crypto.randomBytes(32).toString('base64url');
  await db.query(`insert into ajustes (clave, valor) values ('verificacion', $1) on conflict (clave) do nothing`, [JSON.stringify({ clave })]);
  return (await db.query(`select valor from ajustes where clave = 'verificacion'`)).rows[0].valor.clave;
}
export const firmar = (clave, tipo, id) => crypto.createHmac('sha256', clave).update(`${tipo}:${id}`).digest('base64url').slice(0, 16);

/** Quién genera el documento, como sale en el pie («Generado por Logbook el … por …»). */
export const quienGenera = (u) => (!u ? '' : u.rol === 'superadmin' ? 'Administración del sistema' : u.persona ? `${u.persona} (${u.nombre})` : u.nombre);

/** 12.6.7 Registra un documento generado y devuelve la dirección de verificación que va en el QR del pie. */
export async function registrarDocumento(db, req, { tipo, titulo, unidad = null }) {
  const { rows: [d] } = await db.query('insert into documentos_generados (tipo, titulo, unidad, usuario_id, generado_por) values ($1, $2, $3, $4, $5) returning id',
    [tipo, titulo, unidad, req.usuario?.id ?? null, quienGenera(req.usuario)]);
  const clave = await claveVerificacion(db);
  return `${urlPublica(req)}/verificar/d/${d.id}/${firmar(clave, 'd', d.id)}`;
}

/** Content-Disposition con nombre legible (tildes incluidas) para «Descargar» o «Imprimir» (abre en el visor). */
export function nombreArchivo(reply, nombre, { descargar = false } = {}) {
  const limpio = String(nombre).replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'documento.pdf';
  const ascii = limpio.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_');
  reply.header('Content-Disposition', `${descargar ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(limpio)}`);
  return reply;
}

// ---------- Dibujo: todo sale del estándar de documentos (pdf.js, sección 12.6)
const DIBUJO = { yInicio: MARGEN };

/** Tabla del estándar. columnas: [{ t, w, al, fuerte(v) }]; filas: [[...]]. Devuelve la nueva y. */
function tabla(doc, { x, y, columnas, filas, limite, nuevaPagina, tam = 8, titulo = null }) {
  const celdas = filas.map((f) => f.map((v, i) => {
    const c = columnas[i];
    if (c.pastilla) return { pastilla: v, clave: c.pastilla(v) };
    return c.fuerte?.(String(v ?? '')) ? { fuerte: v } : v;
  }));
  return tablaEstandar(doc, { x, y, columnas, filas: celdas, limite, tam, titulo, nuevaPagina: () => { nuevaPagina(); return DIBUJO.yInicio; } });
}

/** Campos «etiqueta / valor» del estándar (vacío → «Sin dato»). */
function datos(doc, { x, y, ancho, pares, cols = 3, titulo }) {
  return campos(doc, { x, y, ancho, pares, cols, titulo });
}

/** Contexto común de un documento: páginas con encabezado y pie estándar, y QR de verificación por página. */
function documento({ titulo, horizontal = false, generadoPor = '' }) {
  const e = documentoEstandar({ titulo, horizontal, generadoPor, cab: {} });
  const pagina = (cab, qr) => { const y = e.pagina(cab, qr); DIBUJO.yInicio = y; return y; };
  return { doc: e.doc, pagina, cerrar: e.cerrar, ancho: e.ancho, limite: e.limite, x: e.x, estandar: e };
}

function leerFoto(dirFotos, archivo) {
  try { const abs = path.resolve(dirFotos, archivo); if (abs.startsWith(path.resolve(dirFotos) + path.sep)) return fs.readFileSync(abs); } catch { /* sin foto */ }
  return null;
}

/** Datos de una tarea para sus formatos. */
async function cargarTareaFormato(db, id) {
  const { rows: [t] } = await db.query(`select t.*, u.nombre as unidad, u.sigla, p.nombre as plan, p.actividades, p.mediciones, p.campos, p.responsable_tipo, p.responsable_id,
      p.duracion_dias, us.nombre as responsable, us.cargo as responsable_cargo, us.cedula as responsable_cedula,
      pv.nombre as proveedor, pv.documento as proveedor_documento, pv.certificacion as proveedor_certificacion, pv.certificacion_vence, pv.contacto as proveedor_contacto,
      pl.nombre as formato_nombre, pl.codigo as formato_codigo, pl.version as formato_version, pl.fecha_version, ca.nombre as clase, tp.nombre as terminada_por_nombre, vp.nombre as verificada_por_nombre
    from tareas_programadas t join planes p on p.id = t.plan_id join unidades u on u.id = t.unidad_id left join usuarios us on us.id = p.responsable_id
      left join proveedores pv on pv.id = p.proveedor_id left join plantillas pl on pl.id = p.plantilla_id left join clases_activo ca on ca.id = p.clase_id
      left join usuarios tp on tp.id = t.terminada_por left join usuarios vp on vp.id = t.verificada_por where t.id = $1`, [id]);
  if (!t) return null;
  const { rows: regs } = await db.query(`select x.*, e.codigo, e.nombre, e.tipo, e.marca, e.modelo, e.serie, e.capacidad, e.refrigerante, ub.nombre as ubicacion, ub.clase as ubicacion_clase,
      ca.sigla as clase_sigla, us.nombre as usuario, us.cargo as usuario_cargo, us.cedula as usuario_cedula
    from tarea_activos x join equipos e on e.id = x.equipo_id left join ubicaciones ub on ub.id = e.ubicacion_id left join clases_activo ca on ca.id = e.clase_id
      left join usuarios us on us.id = x.usuario_id where x.tarea_id = $1
    order by ub.clase desc nulls last, nullif(substring(coalesce(ub.nombre, '') from '^[0-9]+'), '')::numeric nulls last, ub.nombre, e.codigo`, [id]);
  const { rows: fotos } = await db.query(`select f.tarea_activo_id, f.tipo, f.archivo from reporte_fotos f join tarea_activos x on x.id = f.tarea_activo_id where x.tarea_id = $1 order by f.id`, [id]);
  return { t, regs, fotos };
}

const nombreFormato = (t) => t.formato?.nombre || t.formato_nombre || null;

function cabeceraTarea(empresa, t, titulo) {
  return { empresa, unidad: t.unidad, direccion: empresa.unidades?.[t.unidad_id]?.direccion || empresa.direccion, titulo,
    // La versión con la que se ejecutó la tarea (si el formato sube de versión después, este registro no cambia)
    codigo: t.formato?.codigo || t.formato_codigo || 'FMT-MTO-GEN-01', version: t.formato?.version || t.formato_version || '01',
    fecha: t.formato?.fecha || t.fecha_version ? formatoFecha(t.formato?.fecha || t.fecha_version) : '' };
}

/** Ejecutor del mantenimiento: el proveedor externo o la persona que registró. */
function ejecutor(t, r) {
  if (t.responsable_tipo === 'externo') {
    return [['Ejecutor (empresa)', t.proveedor], ['Documento (NIT)', t.proveedor_documento], ['Certificación', [t.proveedor_certificacion, t.certificacion_vence ? `vence ${formatoFecha(t.certificacion_vence)}` : ''].filter(Boolean).join(' · ')],
      ['Contacto', t.proveedor_contacto], ['Registró en Logbook', r ? (r.nombre_actor ? `${r.nombre_actor} (${r.usuario})` : r.usuario) : t.terminada_por_nombre], ['', '']];
  }
  const nombre = r ? (r.nombre_actor || r.usuario) : t.responsable || t.terminada_por_nombre;
  return [['Ejecutor', nombre], ['Cargo', (r ? r.usuario_cargo : t.responsable_cargo) || 'Técnico de mantenimiento'], ['Documento', (r ? r.usuario_cedula : t.responsable_cedula) || '']];
}

function seccionesActivo(doc, ctx, { t, r, fotos, conFotos, dirFotos }) {
  const { x, ancho, limite } = ctx;
  let y = ctx.y;
  const nueva = () => { y = ctx.pagina(ctx.cab, ctx.qr); };
  ctx.pagina2 = nueva;
  const asegurar = (h) => { if (y + h > limite) nueva(); };
  y = datos(doc, { x, y, ancho, titulo: 'Datos del servicio', cols: 3, pares: [
    ['Tipo de mantenimiento', 'Preventivo'], ['Tarea N.º', `${t.codigo}${t.reprogramacion_de ? ' (reprogramación)' : ''}`], ['Mantenimiento', t.plan],
    ['Fecha programada', formatoFecha(t.fecha)], ['Fecha de ejecución', formatoFecha(r.registrado_en)], ['Hora de registro', formatoHora(r.registrado_en)]] });
  y = datos(doc, { x, y, ancho, titulo: 'Identificación del activo', cols: 4, pares: [
    ['Código interno', r.codigo], ['Tipo', r.tipo], ['Marca', r.marca], ['Modelo', r.modelo], ['Serie', r.serie], ['Capacidad', r.capacidad],
    ['Ubicación', lugar(r.ubicacion_clase, r.ubicacion)], ...(r.clase_sigla === 'AA' || r.refrigerante ? [['Refrigerante', r.refrigerante]] : [['Unidad', t.unidad]])] });
  const tablaCtx = { limite, nuevaPagina: nueva };
  if (r.resultado === 'no_realizado') {
    asegurar(40);
    doc.font(F.sb).fontSize(9).fillColor(COLOR.alta).text(`No realizado: ${r.motivo || 'sin motivo'}`, x, y, { width: ancho });
    y += 18;
  } else {
    const acts = t.actividades || [];
    if (acts.length) {
      const marca = (k, v) => (r.actividades?.[k] === v ? 'X' : '');
      y = tabla(doc, { x, y, titulo: 'Actividades', ...tablaCtx, columnas: [{ t: 'Actividad', w: ancho - 3 * 46 }, { t: 'Sí', w: 46, al: 'center', fuerte: () => true }, { t: 'No', w: 46, al: 'center', fuerte: () => true }, { t: 'No aplica', w: 46, al: 'center', fuerte: () => true }],
        filas: acts.map((a) => [a.texto, marca(a.clave, 'si'), marca(a.clave, 'no'), marca(a.clave, 'na')]) });
    }
    const meds = t.mediciones || [];
    if (meds.length) {
      asegurar(40);
      y = tabla(doc, { x, y, titulo: 'Mediciones', ...tablaCtx, columnas: [{ t: 'Medición', w: ancho - 160 }, { t: 'Valor', w: 90, al: 'right' }, { t: 'Unidad', w: 70 }],
        filas: meds.map((m) => [m.nombre, r.mediciones?.[m.clave] == null ? { tenue: 'Sin dato' } : String(r.mediciones[m.clave]).replace('.', ','), m.unidad || '']) });
    }
    const campos = (t.campos || []).filter((c) => r.datos?.[c.clave] != null && r.datos[c.clave] !== '');
    if (campos.length) { asegurar(40); y = datos(doc, { x, y, ancho, titulo: 'Datos adicionales', cols: 2, pares: campos.map((c) => [c.nombre, c.tipo === 'fecha' ? formatoFecha(r.datos[c.clave]) : r.datos[c.clave]]) }); }
    const mats = r.materiales || [];
    asegurar(36);
    y = mats.length
      ? tabla(doc, { x, y, titulo: 'Repuestos y materiales', ...tablaCtx, columnas: [{ t: 'Descripción', w: ancho - 200 }, { t: 'Cantidad', w: 80, al: 'right' }, { t: 'Valor', w: 120, al: 'right' }],
        filas: mats.map((m) => [m.descripcion, String(m.cantidad).replace('.', ','), pesos(m.cantidad * m.valorUnitario)]) })
      : datos(doc, { x, y, ancho, titulo: 'Repuestos y materiales', cols: 1, pares: [['Materiales', 'No se usaron repuestos ni materiales']] });
  }
  asegurar(60);
  const ef = r.estado_final || (r.resultado === 'realizado' ? 'operativo' : r.resultado === 'observacion' ? 'observacion' : null);
  doc.font(F.sb).fontSize(8.5).fillColor(COLOR.acento).text('Resultado y estado final del equipo', x, y, { lineBreak: false });
  y += 13;
  Object.entries(ESTADO_FINAL).forEach(([k, v], i) => {
    const cx = x + i * (ancho / 3);
    doc.save().lineWidth(0.7).strokeColor(COLOR.tinta).rect(cx, y, 9, 9).stroke().restore();
    if (ef === k) doc.font(F.sb).fontSize(9).fillColor(COLOR.tinta).text('X', cx + 1.6, y + 0.6, { lineBreak: false });
    doc.font(F.r).fontSize(8).fillColor(COLOR.tinta).text(v, cx + 14, y + 1, { lineBreak: false });
  });
  y += 15;
  doc.font(F.r).fontSize(8).fillColor(COLOR.tinta).text(`Resultado: ${NOMBRE_RESULTADO[r.resultado]}${r.observaciones ? ` · Observaciones: ${r.observaciones}` : ''}`, x, y, { width: ancho });
  y = doc.y + 8;
  if (conFotos) {
    const fs0 = fotos.filter((f) => f.tarea_activo_id === r.id);
    const antes = fs0.find((f) => f.tipo === 'antes'), despues = fs0.find((f) => f.tipo === 'despues');
    if (antes || despues) {
      const h = 4.6 * CM;
      asegurar(h + 20);
      [['Antes', antes], ['Después', despues]].forEach(([k, f], i) => {
        const cx = x + i * (ancho / 2 + 4), w = ancho / 2 - 4;
        doc.font(F.sb).fontSize(7.5).fillColor(COLOR.tenue).text(k, cx, y, { lineBreak: false });
        const img = f && leerFoto(dirFotos, f.archivo);
        if (img) { try { doc.image(img, cx, y + 10, { fit: [w, h], align: 'center', valign: 'center' }); } catch { /* foto dañada */ } } else doc.save().rect(cx, y + 10, w, h).lineWidth(0.4).stroke(COLOR.linea).restore();
      });
      y += h + 16;
    }
  }
  asegurar(50);
  y = datos(doc, { x, y, ancho, titulo: 'Ejecutor', cols: 3, pares: ejecutor(t, r) });
  asegurar(2.6 * CM);
  const tecnico = t.responsable_tipo === 'externo' ? t.proveedor : (r.nombre_actor || r.usuario);
  y = bloqueFirmas(doc, [{ titulo: 'Ejecutó (técnico)', nombre: tecnico }, { titulo: 'Revisó (jefe de mantenimiento)', nombre: t.verificada_por_nombre || '' }, { titulo: 'Aprobó (administración o gerencia)' }], x, y, ancho);
  ctx.y = y + 8;
}

export async function pdfRegistroPorActivo({ datos: lista, empresa, url, conFotos, dirFotos, generadoPor = '' }) {
  const ctx = documento({ titulo: 'Registro de mantenimiento por activo', generadoPor });
  const { doc } = ctx;
  let hay = false;
  for (const { t, regs, fotos } of lista) {
    for (const r of regs) {
      hay = true;
      ctx.cab = cabeceraTarea(empresa, t, `Registro de mantenimiento${nombreFormato(t) ? ` – ${nombreFormato(t)}` : ''}`);
      ctx.qr = url(t);
      ctx.y = ctx.pagina(ctx.cab, ctx.qr);
      seccionesActivo(doc, ctx, { t, r, fotos, conFotos, dirFotos });
    }
  }
  if (!hay) { ctx.pagina({ empresa, titulo: 'Registro de mantenimiento' }, null); doc.font(F.r).fontSize(10).fillColor(COLOR.tenue).text('No hay activos registrados con esos filtros.', ctx.x, DIBUJO.yInicio + 10); }
  return ctx.cerrar();
}

/** Registro consolidado: una tabla con todos los activos de la tarea y un solo bloque de firmas (carta horizontal). */
export async function pdfConsolidado({ datos: lista, empresa, url, generadoPor = '' }) {
  const ctx = documento({ titulo: 'Registro consolidado de mantenimiento', horizontal: true, generadoPor });
  const { doc, x, ancho, limite } = ctx;
  if (!lista.length) { ctx.pagina({ empresa, titulo: 'Registro consolidado de mantenimiento' }, null); doc.font(F.r).fontSize(10).fillColor(COLOR.tenue).text('No hay tareas con esos filtros.', x, DIBUJO.yInicio + 10); }
  for (const { t, regs } of lista) {
    const cab = cabeceraTarea(empresa, t, `Registro consolidado${nombreFormato(t) ? ` – ${nombreFormato(t)}` : ' de mantenimiento'}`);
    const qr = url(t);
    let y = ctx.pagina(cab, qr);
    const horas = regs.map((r) => new Date(r.registrado_en).getTime()).sort((a, b) => a - b);
    const ini = horas[0], fin = horas[horas.length - 1];
    y = datos(doc, { x, y, ancho, titulo: 'Datos del servicio', cols: 5, pares: [
      ['Tipo de mantenimiento', 'Preventivo'], ['Tarea N.º', `${t.codigo}${t.reprogramacion_de ? ' (reprogramación)' : ''}`], ['Mantenimiento', t.plan], ['Fecha programada', formatoFecha(t.fecha)],
      ['Ejecución', ini ? (fechaBogota(ini) === fechaBogota(fin) ? formatoFecha(ini) : `${formatoFecha(ini)} a ${formatoFecha(fin)}`) : ''],
      ['Hora de inicio', ini ? formatoHora(ini) : ''], ['Hora de fin', fin ? formatoHora(fin) : ''], ['Activos', `${regs.length} (${regs.filter((r) => r.resultado !== 'no_realizado').length} atendidos)`],
      ['Estado', t.estado === 'verificada' ? 'Verificada' : t.estado === 'terminada' ? 'Terminada' : 'En ejecución'], ['Tipo de activo', t.clase || 'Varios']] });
    const acts = t.actividades || [], meds = t.mediciones || [];
    const fijas = [{ t: 'N.º', w: 22, al: 'center' }, { t: 'Ubicación', w: 62 }, { t: 'Código', w: 72 }, { t: 'Serie', w: 70 }];
    const resto = ancho - fijas.reduce((s, c) => s + c.w, 0) - 88 - 150;
    const wa = acts.length ? Math.max(22, Math.min(34, (resto * 0.6) / acts.length)) : 0;
    const wm = meds.length ? Math.max(30, Math.min(48, (resto - wa * acts.length) / meds.length)) : 0;
    const extra = resto - wa * acts.length - wm * meds.length;
    const colRes = { t: 'Resultado', w: 88, pastilla: (v) => (String(v).startsWith('No') ? 'no_realizado' : String(v).includes('observación') ? 'observacion' : 'realizado') };
    const columnas = [...fijas, ...acts.map((a, i) => ({ t: `A${i + 1}`, w: wa, al: 'center' })), ...meds.map((m, i) => ({ t: `M${i + 1}${m.unidad ? ` (${m.unidad})` : ''}`, w: wm, al: 'right' })), colRes, { t: 'Observaciones', w: 150 + Math.max(0, extra) }];
    const corta = { si: 'Sí', no: 'No', na: 'N.A.' };
    y = tabla(doc, { x, y, limite, nuevaPagina: () => ctx.pagina(cab, qr), tam: 7, alto: 13, columnas,
      filas: regs.map((r, i) => [i + 1, lugar(r.ubicacion_clase, r.ubicacion), r.codigo, r.serie || { tenue: 'Sin dato' }, ...acts.map((a) => (r.resultado === 'no_realizado' ? '—' : corta[r.actividades?.[a.clave]] || '')),
        ...meds.map((m) => (r.mediciones?.[m.clave] == null ? '' : String(r.mediciones[m.clave]).replace('.', ','))), NOMBRE_RESULTADO[r.resultado],
        [r.motivo, r.observaciones, (r.materiales || []).length ? `Materiales: ${r.materiales.map((m) => `${m.descripcion} ×${String(m.cantidad).replace('.', ',')}`).join(', ')}` : ''].filter(Boolean).join(' · ')]) });
    const leyenda = [...acts.map((a, i) => `A${i + 1}: ${a.texto}`), ...meds.map((m, i) => `M${i + 1}: ${m.nombre}`)].join(' · ');
    if (y + 30 > limite) y = ctx.pagina(cab, qr);
    if (leyenda) { doc.font(F.r).fontSize(6.8).fillColor(COLOR.tinta2).text(leyenda, x, y, { width: ancho }); y = doc.y + 4; }
    const totalMat = regs.reduce((s, r) => s + Number(r.costo || 0), 0);
    doc.font(F.r).fontSize(7.5).fillColor(COLOR.tinta).text(`Realizados: ${regs.filter((r) => r.resultado === 'realizado').length} · Con observación: ${regs.filter((r) => r.resultado === 'observacion').length} · No realizados: ${regs.filter((r) => r.resultado === 'no_realizado').length}${totalMat ? ` · Materiales: ${pesos(totalMat)}` : ''}`, x, y, { width: ancho });
    y = doc.y + 6;
    if (y + 2.6 * CM + 46 > limite + 1.8 * CM) y = ctx.pagina(cab, qr);
    y = datos(doc, { x, y, ancho, titulo: 'Ejecutor', cols: 5, pares: ejecutor(t, null).slice(0, 5) });
    bloqueFirmas(doc, [{ titulo: 'Ejecutó (técnico)', nombre: t.responsable_tipo === 'externo' ? t.proveedor : t.responsable || t.terminada_por_nombre }, { titulo: 'Revisó (jefe de mantenimiento)', nombre: t.verificada_por_nombre || '' },
      { titulo: 'Aprobó (administración o gerencia)' }], x, y, ancho);
  }
  return ctx.cerrar();
}

/** Filas del historial de un activo (más reciente primero): mantenimientos, daños, traslados, estados y repuestos. */
export function historialActivo({ historial = [], reportes = [], repuestos = [] }) {
  const ESTADO_REP = { reportado: 'Reportado', asignado: 'Asignado', en_proceso: 'En proceso', en_espera: 'En espera', terminado: 'Terminado', verificado: 'Reparado', reabierto: 'Reabierto', anulado: 'Anulado' };
  const filas = historial.filter((h) => ['cronograma', 'mantenimiento', 'traslado', 'estado', 'baja', 'creado', 'reactivado'].includes(h.tipo)).map((h) => ({
    fecha: h.tipo === 'mantenimiento' && h.datos?.fecha ? `${h.datos.fecha}T12:00:00Z` : h.creado,
    tipo: { cronograma: 'Mantenimiento programado', mantenimiento: `Mantenimiento ${h.datos?.tipo || ''}`.trim(), traslado: 'Traslado', estado: 'Cambio de estado', baja: 'Baja', creado: 'Registro', reactivado: 'Reactivación' }[h.tipo],
    descripcion: h.tipo === 'cronograma' ? [h.datos?.codigo, h.descripcion, h.datos?.observaciones || h.datos?.motivo].filter(Boolean).join(' · ') : [h.descripcion, h.datos?.materiales && `Materiales: ${h.datos.materiales}`].filter(Boolean).join(' · '),
    estado: h.tipo === 'cronograma' && h.datos?.resultado ? { texto: NOMBRE_RESULTADO[h.datos.resultado], clave: h.datos.resultado } : null,
    responsable: h.usuario || 'Sistema', costo: Number(h.costo) || 0,
  }));
  for (const r of reportes.filter((x) => x.estado !== 'anulado')) {
    filas.push({ fecha: r.creado, tipo: 'Daño y reparación', descripcion: [r.codigo, r.titulo, r.notaCierre].filter(Boolean).join(' · '),
      estado: { texto: ESTADO_REP[r.estado] || mayuscula(r.estado), clave: r.estado }, responsable: r.responsable || r.reportadoPor || '', costo: Number(r.costo) || 0 });
  }
  for (const m of repuestos) {
    filas.push({ fecha: m.creado, tipo: 'Repuesto usado', descripcion: [`${String(m.cantidad).replace('.', ',')} ${m.unidadMedida || 'und'} de ${m.repuesto}`, m.origen].filter(Boolean).join(' · '),
      estado: null, responsable: m.usuario || '', costo: m.incluidoEn ? 0 : Number(m.costo) || 0, nota: m.incluidoEn ? 'incluido en el pendiente' : null });
  }
  return filas.sort((x, y) => new Date(y.fecha) - new Date(x.fecha));
}

/**
 * Hoja de vida del activo (12.4): encabezado estándar, fotos del activo y de la placa con el QR arriba a la derecha,
 * identificación, datos técnicos (con los de su clase), accesorios, compra y garantía, indicadores, historial completo
 * con costo por evento y total, y firmas Revisó y Aprobó. Vacío → «Sin dato».
 */
export async function pdfHojaDeVida({ a, historial, reportes, repuestos = [], empresa, url, qrActivo, fotos = {}, unidadDireccion, generadoPor = '', conValores = true, proximo = null }) {
  const cab = { empresa, unidad: a.unidad, direccion: unidadDireccion || empresa.direccion, titulo: 'Hoja de vida del activo', codigo: 'FMT-MTO-HV-01', version: '01', fecha: formatoFecha(hoyBogota()) };
  const ctx = documentoEstandar({ titulo: `Hoja de vida ${a.codigo} ${a.nombre || ''}`.trim(), cab, generadoPor, qr: url });
  const { doc, x, ancho } = ctx;
  let y = ctx.pagina();
  // Fotos (activo y placa) y QR del activo arriba a la derecha
  const alto = 3.9 * CM, wFoto = 3.9 * CM, qrTam = 2.7 * CM;
  const caja = (img, etiqueta, fx) => {
    doc.save().roundedRect(fx, y, wFoto, alto, 6).fill('#F2F5F6').restore();
    let ok = false;
    if (img) { try { doc.image(img, fx + 3, y + 3, { fit: [wFoto - 6, alto - 6], align: 'center', valign: 'center' }); ok = true; } catch { /* foto dañada */ } }
    if (!ok) doc.font(F.r).fontSize(8).fillColor(COLOR.vacio).text(`Sin ${etiqueta.toLowerCase()}`, fx, y + alto / 2 - 4, { width: wFoto, align: 'center', lineBreak: false });
    doc.font(F.r).fontSize(7).fillColor(COLOR.tenue).text(etiqueta, fx, y + alto + 3, { width: wFoto, align: 'center', lineBreak: false });
  };
  caja(fotos.activo, 'Foto del activo', x);
  caja(fotos.placa, 'Foto de la placa', x + wFoto + 8);
  const tx = x + 2 * wFoto + 22, tw = ancho - (tx - x) - qrTam - 12;
  doc.font(F.db).fontSize(17).fillColor(COLOR.tinta).text(a.codigo, tx, y + 2, { width: tw, lineBreak: false });
  doc.font(F.d).fontSize(11).fillColor(COLOR.tinta2).text(a.nombre || a.clase || '', tx, y + 24, { width: tw, height: 28, ellipsis: true });
  doc.font(F.r).fontSize(8.5).fillColor(COLOR.tenue).text([a.clase, lugar(a.ubicacionClase, a.ubicacion)].filter(Boolean).join(' · '), tx, doc.y + 3, { width: tw, lineBreak: false });
  pastilla(doc, NOMBRE_ESTADO_ACTIVO[a.estado] || mayuscula(a.estado), tx, doc.y + 6, a.estado === 'dado_de_baja' ? 'de_baja' : a.estado, { tam: 8 });
  dibujarQR(doc, qrActivo, x + ancho - qrTam, y, qrTam);
  doc.font(F.r).fontSize(6.5).fillColor(COLOR.tenue).text('Escanee para abrir el activo', x + ancho - qrTam - 10, y + qrTam + 2, { width: qrTam + 10, align: 'center', lineBreak: false });
  ctx.y = y + alto + 18;

  ctx.campos({ titulo: 'Identificación', cols: 4, pares: [['Código interno', a.codigo], ['Nombre', a.nombre], ['Clase', a.clase], ['Unidad de negocio', a.unidad],
    ['Ubicación', a.ubicacion ? lugar(a.ubicacionClase, a.ubicacion) : ''], ['Estado', NOMBRE_ESTADO_ACTIVO[a.estado]], ['Registrado el', a.creado ? formatoFecha(a.creado) : '']] });
  const propios = (a.camposClase || []).map((c) => [`${c.nombre}${c.unidad ? ` (${c.unidad})` : ''}`, a.datos?.[c.clave] == null || a.datos[c.clave] === '' ? '' : c.tipo === 'fecha' ? formatoFecha(a.datos[c.clave]) : a.datos[c.clave]]);
  ctx.campos({ titulo: 'Datos técnicos', cols: 4, pares: [['Marca', a.marca], ['Modelo', a.modelo], ['Serie', a.serie], ['Capacidad', a.capacidad], ['Voltaje', a.voltaje],
    ['Refrigerante', a.refrigerante], ['Dimensiones', a.dimensiones], ['Material', a.material], ...propios] });
  ctx.campos({ titulo: 'Accesorios', cols: 1, pares: [['Accesorios que acompañan al activo', a.accesorios]] });
  const garantia = a.garantiaHasta ? `${formatoFecha(a.garantiaHasta)} (${a.garantiaHasta >= hoyBogota() ? 'vigente' : 'vencida'})` : '';
  ctx.campos({ titulo: 'Compra y garantía', cols: 4, pares: [['Proveedor', a.proveedor], ['Fecha de compra', a.fechaCompra ? formatoFecha(a.fechaCompra) : ''],
    ...(conValores ? [['Factura', a.factura], ['Valor de compra', a.valor != null ? pesos(a.valor) : '']] : []),
    ['Fin de la garantía', garantia], ['Vida útil', a.vidaUtilAnos ? `${String(a.vidaUtilAnos).replace('.', ',')} años` : '']] });

  const filas = historialActivo({ historial, reportes, repuestos });
  const ind = indicadoresActivo({ reportes, mantenimientos: historial.filter((h) => ['mantenimiento', 'cronograma'].includes(h.tipo)), valor: a.valor,
    estados: historial.filter((h) => h.tipo === 'estado' || h.tipo === 'baja').map((h) => ({ creado: h.creado, a: h.datos?.a || (h.tipo === 'baja' ? 'dado_de_baja' : null) })) });
  const costoRepuestos = repuestos.filter((m) => !m.incluidoEn).reduce((t, m) => t + (Number(m.costo) || 0), 0);
  // Indicadores en tarjetas
  ctx.seccion('Indicadores');
  const tarjetas = [['Fallas registradas', String(ind.fallas)], ['Tiempo sin operar', `${String(ind.horasNoOperativo).replace('.', ',')} h`],
    ['Costo acumulado', pesos(ind.costoTotal + costoRepuestos)], ['Próximo mantenimiento', proximo ? `${formatoFecha(proximo.fecha)}` : '']];
  const wt = (ancho - 3 * 8) / 4;
  ctx.asegurar(44);
  tarjetas.forEach(([k, v], i) => {
    const cx = x + i * (wt + 8);
    doc.save().roundedRect(cx, ctx.y, wt, 40, 6).fill(COLOR.suave).restore();
    doc.font(F.r).fontSize(7.5).fillColor(COLOR.tinta2).text(k, cx + 8, ctx.y + 6, { width: wt - 16, lineBreak: false });
    if (v) doc.font(F.d).fontSize(13).fillColor(COLOR.tinta).text(v, cx + 8, ctx.y + 19, { width: wt - 16, lineBreak: false });
    else doc.font(F.r).fontSize(9).fillColor(COLOR.vacio).text('Sin dato', cx + 8, ctx.y + 21, { lineBreak: false });
  });
  ctx.y += 52;
  if (proximo?.titulo) { doc.font(F.r).fontSize(7.5).fillColor(COLOR.tenue).text(`Próximo mantenimiento: ${proximo.titulo}`, x, ctx.y - 8, { width: ancho, lineBreak: false }); ctx.y += 6; }

  const total = filas.reduce((t, f) => t + f.costo, 0);
  ctx.tabla({ titulo: 'Historial (más reciente primero)', tam: 8,
    columnas: [{ t: 'Fecha', w: 56 }, { t: 'Tipo', w: 92 }, { t: 'Descripción', w: ancho - 56 - 92 - 78 - 92 - 66 }, { t: 'Resultado', w: 78 }, { t: 'Responsable', w: 92 }, { t: 'Costo', w: 66, al: 'right' }],
    filas: filas.map((f) => [formatoFecha(f.fecha), f.tipo, f.descripcion || { tenue: 'Sin dato' }, f.estado ? { pastilla: f.estado.texto, clave: f.estado.clave } : '',
      f.responsable || { tenue: 'Sin dato' }, f.costo ? pesos(f.costo) : f.nota ? { tenue: f.nota } : '']),
    total: [null, null, null, null, 'Total', pesos(total)] });
  ctx.firmas([{ titulo: 'Revisó (jefe de mantenimiento)' }, { titulo: 'Aprobó (administración o gerencia)' }], ancho);
  return ctx.cerrar();
}

export function rutasFormatos(app, { db, dirFotos }) {
  const urlTarea = async (req) => { const clave = await claveVerificacion(db); const base = urlPublica(req); return (t) => `${base}/verificar/t/${t.id}/${firmar(clave, 't', t.id)}`; };

  // Un PDF de una tarea: ?tipo=consolidado (por defecto) | activos, &equipo=ID para un solo activo, &fotos=1
  app.get('/api/tareas/:id/pdf', async (req, reply) => {
    if (!P.formatosPdf(req.usuario)) throw prohibido();
    const d = await cargarTareaFormato(db, Number(req.params.id) || 0);
    if (!d) throw noEncontrado('La tarea no existe o fue eliminada.');
    exigirUnidad(req, d.t.unidad_id);
    const empresa = await leerEmpresa(db, dirFotos);
    const url = await urlTarea(req);
    const equipo = entero(req.query.equipo);
    if (equipo) d.regs = d.regs.filter((r) => r.equipo_id === equipo);
    const pdf = req.query.tipo === 'activos' || equipo
      ? await pdfRegistroPorActivo({ datos: [d], empresa, url, conFotos: req.query.fotos === '1', dirFotos, generadoPor: quienGenera(req.usuario) })
      : await pdfConsolidado({ datos: [d], empresa, url, generadoPor: quienGenera(req.usuario) });
    nombreArchivo(reply, `Registro ${d.t.codigo}${equipo ? ` ${d.regs[0]?.codigo || ''}` : ''}.pdf`, { descargar: req.query.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });

  // Todos los registros de una unidad en un rango (ej. todos los de aires de Aladdin en 2027)
  app.get('/api/formatos/pdf', async (req, reply) => {
    if (!P.formatosPdf(req.usuario)) throw prohibido();
    const q = req.query;
    const unidad = entero(q.unidad);
    if (!unidad) throw invalido('Elija la unidad.');
    exigirUnidad(req, unidad);
    const desde = esFechaValida(q.desde) ? q.desde : `${hoyBogota().slice(0, 4)}-01-01`, hasta = esFechaValida(q.hasta) ? q.hasta : hoyBogota();
    const { rows } = await db.query(`select t.id from tareas_programadas t join planes p on p.id = t.plan_id
      where t.unidad_id = $1 and t.estado in ('terminada', 'verificada', 'en_ejecucion') and t.fecha between $2 and $3 and ($4::int is null or p.clase_id = $4) and ($5::int is null or p.id = $5)
        and exists (select 1 from tarea_activos x where x.tarea_id = t.id) order by t.fecha limit 200`, [unidad, desde, hasta, entero(q.clase), entero(q.plan)]);
    const lista = [];
    for (const r of rows) lista.push(await cargarTareaFormato(db, r.id));
    const empresa = await leerEmpresa(db, dirFotos);
    const url = await urlTarea(req);
    const generadoPor = quienGenera(req.usuario);
    const pdf = q.tipo === 'activos' ? await pdfRegistroPorActivo({ datos: lista, empresa, url, conFotos: q.fotos === '1', dirFotos, generadoPor }) : await pdfConsolidado({ datos: lista, empresa, url, generadoPor });
    nombreArchivo(reply, `Registros de mantenimiento ${formatoFecha(desde).replace(/\//g, '-')} a ${formatoFecha(hasta).replace(/\//g, '-')}.pdf`, { descargar: q.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });

  // Hoja de vida del activo en PDF (12.4): para todo rol que vea activos; sin «valores» no salen valor ni factura.
  // ?descargar=1 → como archivo («Descargar hoja de vida»); sin él se abre en el visor (para «Imprimir»).
  app.get('/api/activos/:id/pdf', async (req, reply) => {
    const u = req.usuario;
    if (!P.hojaActivo(u)) throw prohibido();
    const { rows: [r] } = await db.query(`${SQL_ACTIVO} where e.id = $1`, [Number(req.params.id) || 0]);
    if (!r) throw noEncontrado('El activo no existe o fue eliminado.');
    exigirUnidad(req, r.unidad_id);
    const hoja = await hojaDeVida(db, r, u);
    const { rows: imgs } = await db.query(`select distinct on (tipo) tipo, archivo from activo_documentos where equipo_id = $1 and activo and tipo in ('foto', 'placa')
      and mime in ('image/jpeg', 'image/png') order by tipo, id`, [r.id]);
    const fotos = Object.fromEntries(imgs.map((d) => [d.tipo === 'foto' ? 'activo' : 'placa', leerFoto(dirFotos, d.archivo)]));
    const empresa = await leerEmpresa(db, dirFotos);
    const clave = await claveVerificacion(db);
    const base = urlPublica(req);
    const pdf = await pdfHojaDeVida({ a: hoja, historial: hoja.historial || [], reportes: hoja.reportes || [], repuestos: await repuestosDeActivo(db, r.id), empresa, fotos,
      url: `${base}/verificar/a/${r.id}/${firmar(clave, 'a', r.id)}`, qrActivo: `${base}/activo/${encodeURIComponent(r.codigo)}`,
      unidadDireccion: empresa.unidades?.[r.unidad_id]?.direccion, generadoPor: quienGenera(u), conValores: P.valoresActivo(u), proximo: hoja.proximo });
    nombreArchivo(reply, `Hoja de vida ${hoja.codigo} ${hoja.nombre || ''}`.trim() + '.pdf', { descargar: req.query.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });

  // Verificación pública (sin sesión): confirma que el documento salió de Logbook, con lo mínimo y sin datos personales
  app.get('/api/publico/verificar/:tipo/:id/:firma', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { tipo, firma } = req.params;
    const id = Number(req.params.id) || 0;
    const clave = await claveVerificacion(db);
    const esperada = firmar(clave, tipo, id);
    if (!['t', 'a', 'd'].includes(tipo) || firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) {
      return { valido: false };
    }
    const empresa = await leerEmpresa(db, dirFotos);
    if (tipo === 'd') {
      const { rows: [d] } = await db.query('select tipo, titulo, unidad, creado from documentos_generados where id = $1', [id]);
      if (!d) return { valido: false };
      return { valido: true, tipo: d.titulo, empresa: empresa.razonSocial || null, nit: empresa.nit || null, unidad: d.unidad, generado: d.creado };
    }
    if (tipo === 't') {
      const { rows: [t] } = await db.query(`select t.codigo, t.nombre, t.fecha, t.estado, t.terminada_en, t.verificada_en, u.nombre as unidad, coalesce(t.formato->>'codigo', pl.codigo) || ' v' || coalesce(t.formato->>'version', pl.version) as formato,
          (select count(*) from tarea_activos x where x.tarea_id = t.id)::int as activos,
          (select count(*) from tarea_activos x where x.tarea_id = t.id and x.resultado <> 'no_realizado')::int as atendidos
        from tareas_programadas t join unidades u on u.id = t.unidad_id join planes p on p.id = t.plan_id left join plantillas pl on pl.id = p.plantilla_id where t.id = $1`, [id]);
      if (!t) return { valido: false };
      return { valido: true, tipo: 'Registro de mantenimiento', empresa: empresa.razonSocial || null, nit: empresa.nit || null, unidad: t.unidad, codigo: t.codigo, nombre: t.nombre,
        formato: t.formato, fechaProgramada: t.fecha, terminada: t.terminada_en ? fechaBogota(t.terminada_en) : null, verificada: t.verificada_en ? fechaBogota(t.verificada_en) : null,
        estado: t.estado, activos: t.activos, atendidos: t.atendidos };
    }
    const { rows: [e] } = await db.query(`select e.codigo, e.nombre, e.estado, ca.nombre as clase, u.nombre as unidad,
        (select count(*) from tarea_activos x where x.equipo_id = e.id)::int as mantenimientos
      from equipos e join unidades u on u.id = e.unidad_id left join clases_activo ca on ca.id = e.clase_id where e.id = $1`, [id]);
    if (!e) return { valido: false };
    return { valido: true, tipo: 'Hoja de vida del activo', empresa: empresa.razonSocial || null, nit: empresa.nit || null, unidad: e.unidad, codigo: e.codigo, nombre: e.nombre,
      clase: e.clase, estado: NOMBRE_ESTADO_ACTIVO[e.estado], mantenimientos: e.mantenimientos };
  });
}

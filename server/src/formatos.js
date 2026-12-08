// Formatos PDF para entes de control (sección 4): registro por activo, registro consolidado por tarea, hoja de vida del
// activo y todos los registros de una unidad en un rango de fechas. Encabezado controlado, firmas en blanco y un QR
// que lleva a la verificación pública en Logbook (la autoridad comprueba que el documento es auténtico).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { invalido, noEncontrado, prohibido, exigirUnidad } from './auth.js';
import { leerEmpresa, urlPublica, entero, SQL_REPORTE, mapReporte } from './comun.js';
import { P } from './logic/permisos.js';
import { esFechaValida, formatoFecha, formatoHora, fechaBogota, hoyBogota } from './logic/fechas.js';
import { NOMBRE_RESULTADO } from './logic/cronograma.js';
import { NOMBRE_ESTADO_ACTIVO, indicadoresActivo } from './logic/activos.js';
import { crearPdf, CM, COLOR, cortar, encabezadoControlado, bloqueFirmas, pieControlado } from './pdf.js';
import { SQL_ACTIVO, mapActivo } from './activos.js';

const ESTADO_FINAL = { operativo: 'Operativo', observacion: 'Operativo con observación', fuera_de_servicio: 'Fuera de servicio' };
const lugar = (clase, nombre) => (!nombre ? 'Sin ubicación' : clase === 'habitacion' ? `Hab. ${nombre}` : nombre);
const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-CO')}`;

// ---------- Firma de verificación (HMAC con una clave propia guardada en la base)
export async function claveVerificacion(db) {
  const { rows } = await db.query(`select valor from ajustes where clave = 'verificacion'`);
  if (rows[0]?.valor?.clave) return rows[0].valor.clave;
  const clave = crypto.randomBytes(32).toString('base64url');
  await db.query(`insert into ajustes (clave, valor) values ('verificacion', $1) on conflict (clave) do nothing`, [JSON.stringify({ clave })]);
  return (await db.query(`select valor from ajustes where clave = 'verificacion'`)).rows[0].valor.clave;
}
export const firmar = (clave, tipo, id) => crypto.createHmac('sha256', clave).update(`${tipo}:${id}`).digest('base64url').slice(0, 16);

// ---------- Dibujo
const DIBUJO = { m: 1.3 * CM };

/** Tabla simple con bordes. columnas: [{ t, w, al }]; filas: [[...]]. Devuelve la nueva y (agrega página con `nuevaPagina` si no cabe). */
function tabla(doc, { x, y, columnas, filas, limite, nuevaPagina, tam = 7.5, alto = 13, titulo = null }) {
  const ancho = columnas.reduce((s, c) => s + c.w, 0);
  const cabecera = () => {
    doc.save().rect(x, y, ancho, alto).fill(COLOR.suave).restore();
    let cx = x;
    for (const c of columnas) { doc.font('Helvetica-Bold').fontSize(tam - 0.5).fillColor(COLOR.tinta).text(cortar(doc, c.t, c.w - 4), cx + 2, y + alto / 2 - 3.6, { width: c.w - 4, align: c.al || 'left', lineBreak: false }); cx += c.w; }
    doc.save().lineWidth(0.4).strokeColor(COLOR.linea).rect(x, y, ancho, alto).stroke().restore();
    y += alto;
  };
  if (titulo) { doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLOR.acento).text(titulo, x, y, { lineBreak: false }); y += 12; }
  cabecera();
  for (const f of filas) {
    doc.font('Helvetica').fontSize(tam);
    const altos = columnas.map((c, i) => doc.heightOfString(String(f[i] ?? ''), { width: c.w - 4 }));
    const h = Math.max(alto, Math.min(60, Math.max(...altos) + 5));
    if (y + h > limite) { nuevaPagina(); y = DIBUJO.yInicio; cabecera(); }
    let cx = x;
    columnas.forEach((c, i) => {
      const v = String(f[i] ?? '');
      const fuerte = c.fuerte?.(v);
      doc.font(fuerte ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam).fillColor(c.color?.(v) || COLOR.tinta).text(v, cx + 2, y + 2.5, { width: c.w - 4, height: h - 3, align: c.al || 'left', ellipsis: true });
      cx += c.w;
    });
    doc.save().lineWidth(0.4).strokeColor(COLOR.linea).rect(x, y, ancho, h).stroke();
    let lx = x; for (const c of columnas.slice(0, -1)) { lx += c.w; doc.moveTo(lx, y).lineTo(lx, y + h).stroke(); }
    doc.restore();
    y += h;
  }
  return y + 6;
}

/** Cuadrícula de datos «Etiqueta: valor» en `cols` columnas. */
function datos(doc, { x, y, ancho, pares, cols = 3, titulo }) {
  if (titulo) { doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLOR.acento).text(titulo, x, y, { lineBreak: false }); y += 12; }
  const w = ancho / cols, h = 21;
  pares.forEach(([k, v], i) => {
    const cx = x + (i % cols) * w, cy = y + Math.floor(i / cols) * h;
    doc.save().lineWidth(0.4).strokeColor(COLOR.linea).rect(cx, cy, w, h).stroke().restore();
    doc.font('Helvetica').fontSize(6.3).fillColor(COLOR.tenue).text(k, cx + 3, cy + 2.5, { width: w - 6, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(7.8).fillColor(COLOR.tinta).text(cortar(doc, v == null || v === '' ? '—' : String(v), w - 6), cx + 3, cy + 10.5, { width: w - 6, lineBreak: false });
  });
  return y + Math.ceil(pares.length / cols) * h + 7;
}

/** Contexto común de un documento: páginas con encabezado controlado, casilla de página y QR de verificación. */
function documento({ titulo, horizontal = false }) {
  const { doc, terminar } = crearPdf({ titulo, horizontal, margen: DIBUJO.m });
  const paginas = [];
  const W = horizontal ? 792 : 612, H = horizontal ? 612 : 792;
  const ancho = W - 2 * DIBUJO.m;
  const limite = H - DIBUJO.m - 2.3 * CM;
  let primera = true;
  const pagina = (cab, qr) => {
    if (!primera) doc.addPage({ size: 'LETTER', layout: horizontal ? 'landscape' : 'portrait', margin: DIBUJO.m });
    primera = false;
    const e = encabezadoControlado(doc, { ...cab, x: DIBUJO.m, y: DIBUJO.m, ancho });
    paginas.push({ casilla: e.casillaPagina, qr });
    DIBUJO.yInicio = e.y + 8;
    return e.y + 8;
  };
  const cerrar = () => { pieControlado(doc, { casillas: paginas.map((p) => p.casilla), qrs: paginas.map((p) => p.qr) }); return terminar(); };
  return { doc, pagina, cerrar, ancho, limite, x: DIBUJO.m };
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
    fecha: t.formato?.fecha || t.fecha_version ? formatoFecha(t.formato?.fecha || t.fecha_version) : '—' };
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
    doc.font('Helvetica-Bold').fontSize(9).fillColor(COLOR.alta).text(`NO REALIZADO: ${r.motivo || ''}`, x, y, { width: ancho });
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
        filas: meds.map((m) => [m.nombre, r.mediciones?.[m.clave] == null ? '—' : String(r.mediciones[m.clave]).replace('.', ','), m.unidad || '']) });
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
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLOR.acento).text('Resultado y estado final del equipo', x, y, { lineBreak: false });
  y += 13;
  Object.entries(ESTADO_FINAL).forEach(([k, v], i) => {
    const cx = x + i * (ancho / 3);
    doc.save().lineWidth(0.7).strokeColor(COLOR.tinta).rect(cx, y, 9, 9).stroke().restore();
    if (ef === k) doc.font('Helvetica-Bold').fontSize(9).fillColor(COLOR.tinta).text('X', cx + 1.6, y + 0.6, { lineBreak: false });
    doc.font('Helvetica').fontSize(8).fillColor(COLOR.tinta).text(v, cx + 14, y + 1, { lineBreak: false });
  });
  y += 15;
  doc.font('Helvetica').fontSize(8).fillColor(COLOR.tinta).text(`Resultado: ${NOMBRE_RESULTADO[r.resultado]}${r.observaciones ? ` · Observaciones: ${r.observaciones}` : ''}`, x, y, { width: ancho });
  y = doc.y + 8;
  if (conFotos) {
    const fs0 = fotos.filter((f) => f.tarea_activo_id === r.id);
    const antes = fs0.find((f) => f.tipo === 'antes'), despues = fs0.find((f) => f.tipo === 'despues');
    if (antes || despues) {
      const h = 4.6 * CM;
      asegurar(h + 20);
      [['Antes', antes], ['Después', despues]].forEach(([k, f], i) => {
        const cx = x + i * (ancho / 2 + 4), w = ancho / 2 - 4;
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLOR.tenue).text(k, cx, y, { lineBreak: false });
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

export async function pdfRegistroPorActivo({ datos: lista, empresa, url, conFotos, dirFotos }) {
  const ctx = documento({ titulo: 'Registro de mantenimiento por activo' });
  const { doc } = ctx;
  let hay = false;
  for (const { t, regs, fotos } of lista) {
    for (const r of regs) {
      hay = true;
      ctx.cab = cabeceraTarea(empresa, t, `REGISTRO DE MANTENIMIENTO${nombreFormato(t) ? ` – ${nombreFormato(t).toUpperCase()}` : ''}`);
      ctx.qr = url(t);
      ctx.y = ctx.pagina(ctx.cab, ctx.qr);
      seccionesActivo(doc, ctx, { t, r, fotos, conFotos, dirFotos });
    }
  }
  if (!hay) { ctx.pagina({ empresa, titulo: 'REGISTRO DE MANTENIMIENTO', codigo: '—' }, null); doc.font('Helvetica').fontSize(10).text('No hay activos registrados con esos filtros.', ctx.x, DIBUJO.yInicio + 10); }
  return ctx.cerrar();
}

/** Registro consolidado: una tabla con todos los activos de la tarea y un solo bloque de firmas (carta horizontal). */
export async function pdfConsolidado({ datos: lista, empresa, url }) {
  const ctx = documento({ titulo: 'Registro consolidado de mantenimiento', horizontal: true });
  const { doc, x, ancho, limite } = ctx;
  if (!lista.length) { ctx.pagina({ empresa, titulo: 'REGISTRO CONSOLIDADO DE MANTENIMIENTO', codigo: '—' }, null); doc.font('Helvetica').fontSize(10).text('No hay tareas con esos filtros.', x, DIBUJO.yInicio + 10); }
  for (const { t, regs } of lista) {
    const cab = cabeceraTarea(empresa, t, `REGISTRO CONSOLIDADO DE MANTENIMIENTO${nombreFormato(t) ? ` – ${nombreFormato(t).toUpperCase()}` : ''}`);
    const qr = url(t);
    let y = ctx.pagina(cab, qr);
    const horas = regs.map((r) => new Date(r.registrado_en).getTime()).sort((a, b) => a - b);
    const ini = horas[0], fin = horas[horas.length - 1];
    y = datos(doc, { x, y, ancho, titulo: 'Datos del servicio', cols: 5, pares: [
      ['Tipo de mantenimiento', 'Preventivo'], ['Tarea N.º', `${t.codigo}${t.reprogramacion_de ? ' (reprogramación)' : ''}`], ['Mantenimiento', t.plan], ['Fecha programada', formatoFecha(t.fecha)],
      ['Ejecución', ini ? (fechaBogota(ini) === fechaBogota(fin) ? formatoFecha(ini) : `${formatoFecha(ini)} a ${formatoFecha(fin)}`) : '—'],
      ['Hora de inicio', ini ? formatoHora(ini) : '—'], ['Hora de fin', fin ? formatoHora(fin) : '—'], ['Activos', `${regs.length} (${regs.filter((r) => r.resultado !== 'no_realizado').length} atendidos)`],
      ['Estado', t.estado === 'verificada' ? 'Verificada' : t.estado === 'terminada' ? 'Terminada' : 'En ejecución'], ['Tipo de activo', t.clase || 'Varios']] });
    const acts = t.actividades || [], meds = t.mediciones || [];
    const fijas = [{ t: 'N.º', w: 22, al: 'center' }, { t: 'Ubicación', w: 62 }, { t: 'Código', w: 72 }, { t: 'Serie', w: 70 }];
    const resto = ancho - fijas.reduce((s, c) => s + c.w, 0) - 88 - 150;
    const wa = acts.length ? Math.max(22, Math.min(34, (resto * 0.6) / acts.length)) : 0;
    const wm = meds.length ? Math.max(30, Math.min(48, (resto - wa * acts.length) / meds.length)) : 0;
    const extra = resto - wa * acts.length - wm * meds.length;
    const colRes = { t: 'Resultado', w: 88, color: (v) => (v.startsWith('No') ? COLOR.alta : v.includes('observación') ? COLOR.media : COLOR.tinta) };
    const columnas = [...fijas, ...acts.map((a, i) => ({ t: `A${i + 1}`, w: wa, al: 'center' })), ...meds.map((m, i) => ({ t: `M${i + 1}${m.unidad ? ` (${m.unidad})` : ''}`, w: wm, al: 'right' })), colRes, { t: 'Observaciones', w: 150 + Math.max(0, extra) }];
    const corta = { si: 'Sí', no: 'No', na: 'N.A.' };
    y = tabla(doc, { x, y, limite, nuevaPagina: () => ctx.pagina(cab, qr), tam: 7, alto: 13, columnas,
      filas: regs.map((r, i) => [i + 1, lugar(r.ubicacion_clase, r.ubicacion), r.codigo, r.serie || '—', ...acts.map((a) => (r.resultado === 'no_realizado' ? '—' : corta[r.actividades?.[a.clave]] || '')),
        ...meds.map((m) => (r.mediciones?.[m.clave] == null ? '' : String(r.mediciones[m.clave]).replace('.', ','))), NOMBRE_RESULTADO[r.resultado],
        [r.motivo, r.observaciones, (r.materiales || []).length ? `Materiales: ${r.materiales.map((m) => `${m.descripcion} ×${String(m.cantidad).replace('.', ',')}`).join(', ')}` : ''].filter(Boolean).join(' · ')]) });
    const leyenda = [...acts.map((a, i) => `A${i + 1}: ${a.texto}`), ...meds.map((m, i) => `M${i + 1}: ${m.nombre}`)].join(' · ');
    if (y + 30 > limite) y = ctx.pagina(cab, qr);
    if (leyenda) { doc.font('Helvetica').fontSize(6.8).fillColor(COLOR.tinta2).text(leyenda, x, y, { width: ancho }); y = doc.y + 4; }
    const totalMat = regs.reduce((s, r) => s + Number(r.costo || 0), 0);
    doc.font('Helvetica').fontSize(7.5).fillColor(COLOR.tinta).text(`Realizados: ${regs.filter((r) => r.resultado === 'realizado').length} · Con observación: ${regs.filter((r) => r.resultado === 'observacion').length} · No realizados: ${regs.filter((r) => r.resultado === 'no_realizado').length}${totalMat ? ` · Materiales: ${pesos(totalMat)}` : ''}`, x, y, { width: ancho });
    y = doc.y + 6;
    if (y + 2.6 * CM + 46 > limite + 1.8 * CM) y = ctx.pagina(cab, qr);
    y = datos(doc, { x, y, ancho, titulo: 'Ejecutor', cols: 5, pares: ejecutor(t, null).slice(0, 5) });
    bloqueFirmas(doc, [{ titulo: 'Ejecutó (técnico)', nombre: t.responsable_tipo === 'externo' ? t.proveedor : t.responsable || t.terminada_por_nombre }, { titulo: 'Revisó (jefe de mantenimiento)', nombre: t.verificada_por_nombre || '' },
      { titulo: 'Aprobó (administración o gerencia)' }], x, y, ancho);
  }
  return ctx.cerrar();
}

/** Hoja de vida del activo con su historial de mantenimientos (4.2.4). */
export async function pdfHojaDeVida({ a, historial, reportes, empresa, url, foto, unidadDireccion }) {
  const ctx = documento({ titulo: `Hoja de vida ${a.codigo}` });
  const { doc, x, ancho, limite } = ctx;
  const cab = { empresa, unidad: a.unidad, direccion: unidadDireccion || empresa.direccion, titulo: 'HOJA DE VIDA DEL ACTIVO', codigo: 'FMT-MTO-HV-01', version: '01', fecha: formatoFecha(hoyBogota()) };
  let y = ctx.pagina(cab, url);
  const anchoDatos = foto ? ancho - 4.2 * CM : ancho;
  if (foto) { try { doc.image(foto, x + ancho - 4 * CM, y + 12, { fit: [4 * CM, 4 * CM], align: 'center', valign: 'center' }); } catch { /* foto dañada */ } }
  y = datos(doc, { x, y, ancho: anchoDatos, titulo: 'Identificación', cols: 3, pares: [['Código interno', a.codigo], ['Nombre', a.nombre], ['Clase', a.clase], ['Unidad', a.unidad],
    ['Ubicación', lugar(a.ubicacionClase, a.ubicacion)], ['Estado', NOMBRE_ESTADO_ACTIVO[a.estado]]] });
  y = datos(doc, { x, y, ancho: anchoDatos, titulo: 'Datos técnicos', cols: 3, pares: [['Marca', a.marca], ['Modelo', a.modelo], ['Serie', a.serie], ['Capacidad', a.capacidad], ['Voltaje', a.voltaje],
    ['Refrigerante', a.refrigerante], ...(a.dimensiones ? [['Dimensiones', a.dimensiones]] : []), ...(a.material ? [['Material', a.material]] : []),
    ...(a.camposClase || []).map((c) => [c.nombre, a.datos?.[c.clave] == null ? '' : `${c.tipo === 'fecha' ? formatoFecha(a.datos[c.clave]) : a.datos[c.clave]}${c.unidad ? ` ${c.unidad}` : ''}`])] });
  const ind = indicadoresActivo({ reportes, mantenimientos: historial.filter((h) => ['mantenimiento', 'cronograma'].includes(h.tipo)), valor: a.valor,
    estados: historial.filter((h) => h.tipo === 'estado' || h.tipo === 'baja').map((h) => ({ creado: h.creado, a: h.datos?.a })) });
  y = datos(doc, { x, y, ancho, titulo: 'Compra, garantía e indicadores', cols: 4, pares: [['Proveedor', a.proveedor], ['Fecha de compra', a.fechaCompra ? formatoFecha(a.fechaCompra) : ''], ['Factura', a.factura],
    ['Valor de compra', a.valor != null ? pesos(a.valor) : ''], ['Fin de la garantía', a.garantiaHasta ? formatoFecha(a.garantiaHasta) : ''], ['Vida útil', a.vidaUtilAnos ? `${a.vidaUtilAnos} años` : ''],
    ['Fallas', ind.fallas], ['Costo de mantenimiento', `${pesos(ind.costoTotal)}${ind.pctValor != null ? ` (${String(ind.pctValor).replace('.', ',')} %)` : ''}`]] });
  const filas = historial.filter((h) => ['cronograma', 'mantenimiento', 'traslado', 'estado', 'baja', 'creado'].includes(h.tipo)).map((h) => [
    formatoFecha(h.tipo === 'mantenimiento' && h.datos?.fecha ? h.datos.fecha : h.creado),
    { cronograma: 'Mantenimiento programado', mantenimiento: `Mantenimiento ${h.datos?.tipo || ''}`, traslado: 'Traslado', estado: 'Cambio de estado', baja: 'Baja', creado: 'Registro' }[h.tipo],
    h.tipo === 'cronograma' ? `${h.datos?.codigo || ''} ${h.descripcion}${h.datos?.observaciones ? ` · ${h.datos.observaciones}` : ''}` : h.descripcion,
    h.tipo === 'cronograma' ? NOMBRE_RESULTADO[h.datos?.resultado] || '' : '', h.costo ? pesos(h.costo) : '', h.usuario || 'Sistema']);
  for (const r of reportes.filter((x0) => x0.estado !== 'anulado')) filas.push([formatoFecha(r.creado), 'Daño / reparación', `${r.codigo} ${r.titulo}${r.notaCierre ? ` · ${r.notaCierre}` : ''}`, r.estado === 'verificado' ? 'Reparado' : r.estado, r.costo ? pesos(r.costo) : '', r.responsable || '']);
  filas.sort((p1, p2) => p2[0].split('/').reverse().join('').localeCompare(p1[0].split('/').reverse().join('')));
  y = tabla(doc, { x, y, limite, nuevaPagina: () => ctx.pagina(cab, url), titulo: 'Historial de mantenimientos, daños y movimientos', tam: 7,
    columnas: [{ t: 'Fecha', w: 54 }, { t: 'Tipo', w: 92 }, { t: 'Descripción', w: ancho - 54 - 92 - 80 - 62 - 90 }, { t: 'Resultado', w: 80 }, { t: 'Costo', w: 62, al: 'right' }, { t: 'Responsable', w: 90 }],
    filas: filas.length ? filas : [['', '', 'Sin movimientos registrados', '', '', '']] });
  if (y + 2.6 * CM > limite + 1.8 * CM) y = ctx.pagina(cab, url);
  bloqueFirmas(doc, [{ titulo: 'Revisó (jefe de mantenimiento)' }, { titulo: 'Aprobó (administración o gerencia)' }], x, y, Math.min(ancho, 12 * CM));
  return ctx.cerrar();
}

export function rutasFormatos(app, { db, dirFotos }) {
  const urlTarea = async (req) => { const clave = await claveVerificacion(db); const base = urlPublica(req); return (t) => `${base}/verificar/t/${t.id}/${firmar(clave, 't', t.id)}`; };

  // Un PDF de una tarea: ?tipo=consolidado (por defecto) | activos, &equipo=ID para un solo activo, &fotos=1
  app.get('/api/tareas/:id/pdf', async (req, reply) => {
    if (!P.formatosPdf(req.usuario)) throw prohibido();
    const d = await cargarTareaFormato(db, Number(req.params.id) || 0);
    if (!d) throw noEncontrado('La tarea no existe.');
    exigirUnidad(req, d.t.unidad_id);
    const empresa = await leerEmpresa(db, dirFotos);
    const url = await urlTarea(req);
    const equipo = entero(req.query.equipo);
    if (equipo) d.regs = d.regs.filter((r) => r.equipo_id === equipo);
    const pdf = req.query.tipo === 'activos' || equipo
      ? await pdfRegistroPorActivo({ datos: [d], empresa, url, conFotos: req.query.fotos === '1', dirFotos })
      : await pdfConsolidado({ datos: [d], empresa, url });
    reply.header('Content-Disposition', `inline; filename="${d.t.codigo}${equipo ? `-${d.regs[0]?.codigo || ''}` : ''}.pdf"`).type('application/pdf');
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
    const pdf = q.tipo === 'activos' ? await pdfRegistroPorActivo({ datos: lista, empresa, url, conFotos: q.fotos === '1', dirFotos }) : await pdfConsolidado({ datos: lista, empresa, url });
    reply.header('Content-Disposition', `inline; filename="registros-${desde}-${hasta}.pdf"`).type('application/pdf');
    return reply.send(pdf);
  });

  // Hoja de vida del activo en PDF
  app.get('/api/activos/:id/pdf', async (req, reply) => {
    if (!P.hojaActivo(req.usuario) || !P.formatosPdf(req.usuario)) throw prohibido();
    const { rows: [r] } = await db.query(`${SQL_ACTIVO} where e.id = $1`, [Number(req.params.id) || 0]);
    if (!r) throw noEncontrado('El activo no existe.');
    exigirUnidad(req, r.unidad_id);
    const a = mapActivo(r);
    const [hist, crono, reps, foto] = await Promise.all([
      db.query(`select h.*, us.nombre as usuario from activo_historial h left join usuarios us on us.id = h.usuario_id where h.equipo_id = $1 order by h.creado desc`, [r.id]),
      db.query(`select x.*, t.nombre as tarea, t.codigo, us.nombre as usuario from tarea_activos x join tareas_programadas t on t.id = x.tarea_id left join usuarios us on us.id = x.usuario_id where x.equipo_id = $1`, [r.id]),
      db.query(`${SQL_REPORTE} where r.equipo_id = $1 order by r.creado desc`, [r.id]),
      db.query(`select archivo from activo_documentos where equipo_id = $1 and activo and tipo = 'foto' and mime in ('image/jpeg', 'image/png') order by id limit 1`, [r.id]),
    ]);
    const historial = [
      ...hist.rows.map((h) => ({ tipo: h.tipo, descripcion: h.descripcion, datos: h.datos, costo: Number(h.costo), creado: h.creado, usuario: h.nombre_actor || h.usuario })),
      ...crono.rows.map((x) => ({ tipo: 'cronograma', descripcion: x.tarea, costo: Number(x.costo), creado: x.registrado_en, usuario: x.nombre_actor || x.usuario,
        datos: { codigo: x.codigo, resultado: x.resultado, observaciones: x.observaciones || x.motivo } })),
    ];
    const empresa = await leerEmpresa(db, dirFotos);
    const clave = await claveVerificacion(db);
    const pdf = await pdfHojaDeVida({ a, historial, reportes: reps.rows.map(mapReporte), empresa, foto: foto.rows[0] ? leerFoto(dirFotos, foto.rows[0].archivo) : null,
      url: `${urlPublica(req)}/verificar/a/${r.id}/${firmar(clave, 'a', r.id)}`, unidadDireccion: empresa.unidades?.[r.unidad_id]?.direccion });
    reply.header('Content-Disposition', `inline; filename="hoja-de-vida-${a.codigo}.pdf"`).type('application/pdf');
    return reply.send(pdf);
  });

  // Verificación pública (sin sesión): confirma que el documento salió de Logbook, con lo mínimo y sin datos personales
  app.get('/api/publico/verificar/:tipo/:id/:firma', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { tipo, firma } = req.params;
    const id = Number(req.params.id) || 0;
    const clave = await claveVerificacion(db);
    const esperada = firmar(clave, tipo, id);
    if (!['t', 'a'].includes(tipo) || firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) {
      return { valido: false };
    }
    const empresa = await leerEmpresa(db, dirFotos);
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

// Documentos de consulta con el estándar 12.6: hoja de vida por habitación o área (12.5, una o varias, con índice)
// y la lista de pendientes impresa (antes no tenía encabezado de empresa ni logo).
import { prohibido, exigirUnidad, invalido } from './auth.js';
import { SQL_REPORTE, mapReporte, leerEmpresa } from './comun.js';
import { P } from './logic/permisos.js';
import { NOMBRE_ESTADO, PENDIENTES, ABIERTOS } from './logic/constantes.js';
import { NOMBRE_ESTADO_ACTIVO } from './logic/activos.js';
import { NOMBRE_RESULTADO } from './logic/cronograma.js';
import { semaforo, NOMBRE_SEMAFORO } from './logic/tiempos.js';
import { formatoFecha, formatoFechaHora, hoyBogota, duracion } from './logic/fechas.js';
import { documentoEstandar, pesos, F, COLOR, cortar } from './pdf.js';
import { registrarDocumento, quienGenera, nombreArchivo } from './formatos.js';
import { listarReportes } from './reportes.js';

const lugar = (clase, nombre) => (clase === 'habitacion' ? `Habitación ${nombre}` : nombre);
const ANIO_MS = 365 * 864e5;

/**
 * Datos de la hoja de vida de una o varias ubicaciones (12.5): ficha, resumen de 12 meses, activos con su último y
 * próximo mantenimiento, daños abiertos e historial (daños y mantenimientos) del más reciente al más antiguo.
 */
export async function hojasDeUbicacion(db, ids, u) {
  const { rows: ubs } = await db.query(`select ub.*, un.nombre as unidad, un.sigla, un.tarifa_hora as tarifa_unidad from ubicaciones ub join unidades un on un.id = ub.unidad_id
    where ub.id = any($1) and ($2::boolean or ub.unidad_id = any($3)) order by un.nombre, ub.clase desc, nullif(substring(ub.nombre from '^[0-9]+'), '')::numeric nulls last, ub.nombre`, [ids, u.todas, u.unidades]);
  if (!ubs.length) return [];
  const uid = ubs.map((x) => x.id);
  const hace12 = new Date(Date.now() - ANIO_MS);
  const inicioAnio = `${hoyBogota().slice(0, 4)}-01-01`;
  const [eq, reps, bloq, tareas, proximas] = await Promise.all([
    db.query(`select e.*, ca.nombre as clase from equipos e left join clases_activo ca on ca.id = e.clase_id where e.ubicacion_id = any($1) and e.activo and e.estado <> 'dado_de_baja'
      order by ca.nombre, e.codigo`, [uid]),
    db.query(`${SQL_REPORTE} where r.ubicacion_id = any($1) order by r.creado desc`, [uid]),
    db.query(`select ubicacion_id, sum(extract(epoch from (coalesce(hasta, now()) - greatest(desde, $2))))::float as seg from bloqueos
      where ubicacion_id = any($1) and coalesce(hasta, now()) > $2 group by ubicacion_id`, [uid, hace12]),
    db.query(`select x.*, e.ubicacion_id, e.codigo as activo, t.codigo as tarea, t.nombre, coalesce(x.nombre_actor, us.nombre) as quien from tarea_activos x
      join equipos e on e.id = x.equipo_id join tareas_programadas t on t.id = x.tarea_id left join usuarios us on us.id = x.usuario_id where e.ubicacion_id = any($1) order by x.registrado_en desc`, [uid]),
    db.query(`select t.id, t.fecha, t.nombre, t.activos as t_activos, p.alcance, p.activos as p_activos, p.clase_id, t.unidad_id from tareas_programadas t join planes p on p.id = t.plan_id
      where t.unidad_id = any($1) and t.estado in ('programada', 'en_ejecucion') and p.activo and t.fecha >= $2 order by t.fecha`, [[...new Set(ubs.map((x) => x.unidad_id))], hoyBogota()]),
  ]);
  const proximoDe = (e) => proximas.rows.find((t) => t.unidad_id === e.unidad_id
    && (t.t_activos ? t.t_activos.includes(e.id) : t.alcance === 'seleccion' ? (t.p_activos || []).includes(e.id) : t.clase_id === e.clase_id)) || null;
  const verCostos = P.costos(u) || P.valoresActivo(u);
  return ubs.map((ub) => {
    const activos = eq.rows.filter((e) => e.ubicacion_id === ub.id);
    const reportes = reps.rows.filter((r) => r.ubicacion_id === ub.id).map(mapReporte);
    const mantos = tareas.rows.filter((x) => x.ubicacion_id === ub.id);
    const horasFs = Math.round(((bloq.rows.find((b) => b.ubicacion_id === ub.id)?.seg || 0) / 3600) * 10) / 10;
    const tarifa = Number(ub.tarifa_hora ?? ub.tarifa_unidad ?? 0);
    const costoAnio = reportes.filter((r) => r.estado !== 'anulado' && String(r.creado instanceof Date ? r.creado.toISOString() : r.creado) >= inicioAnio).reduce((s, r) => s + (Number(r.costo) || 0), 0)
      + mantos.filter((x) => new Date(x.registrado_en).toISOString() >= inicioAnio).reduce((s, x) => s + Number(x.costo || 0), 0);
    const historial = [
      ...reportes.filter((r) => r.estado !== 'anulado').map((r) => ({ fecha: r.creado, tipo: 'Daño', descripcion: [r.codigo, r.titulo].filter(Boolean).join(' · '),
        estado: NOMBRE_ESTADO[r.estado], clave: r.estado, quien: r.responsable || r.reportadoPor || '', costo: Number(r.costo) || 0 })),
      ...mantos.map((x) => ({ fecha: x.registrado_en, tipo: 'Mantenimiento', descripcion: [x.tarea, x.nombre, `Activo ${x.activo}`].join(' · '), estado: NOMBRE_RESULTADO[x.resultado], clave: x.resultado,
        quien: x.quien || '', costo: Number(x.costo || 0) })),
    ].sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
    return {
      id: ub.id, nombre: ub.nombre, clase: ub.clase, titulo: lugar(ub.clase, ub.nombre), tipo: ub.tipo, unidadId: ub.unidad_id, unidad: ub.unidad, sigla: ub.sigla, activa: ub.activa,
      resumen: {
        activos: activos.length, operativos: activos.filter((e) => e.estado === 'operativo').length, enReparacion: activos.filter((e) => e.estado === 'en_reparacion').length,
        fueraDeServicio: activos.filter((e) => e.estado === 'fuera_de_servicio').length, danos12: reportes.filter((r) => r.estado !== 'anulado' && new Date(r.creado) > hace12).length,
        horasFueraServicio: horasFs, ventaPerdida: verCostos ? Math.round(horasFs * tarifa) : null, costoAnio: verCostos ? Math.round(costoAnio) : null,
        fueraDeServicioAhora: reportes.some((r) => r.fueraDeServicio && PENDIENTES.includes(r.estado)),
      },
      activos: activos.map((e) => {
        const ult = mantos.find((x) => x.equipo_id === e.id);
        const prox = proximoDe(e);
        return { id: e.id, codigo: e.codigo, nombre: e.nombre, clase: e.clase || e.tipo, marca: e.marca, modelo: e.modelo, serie: e.serie, anio: e.fecha_compra ? String(e.fecha_compra instanceof Date ? e.fecha_compra.toISOString() : e.fecha_compra).slice(0, 4) : null,
          estado: e.estado, nombreEstado: NOMBRE_ESTADO_ACTIVO[e.estado], ultimoMantenimiento: ult?.registrado_en || null, proximoMantenimiento: prox?.fecha || null };
      }),
      abiertos: reportes.filter((r) => ABIERTOS.includes(r.estado)),
      historial: historial.map((h) => ({ ...h, costo: verCostos ? h.costo : null })),
    };
  });
}

export function rutasHojas(app, { db, dirFotos }) {
  const idsDe = (q) => [...new Set(String(q.ids || '').split(',').map(Number).filter((x) => x > 0))].slice(0, 300);

  app.get('/api/ubicaciones/hojas', async (req) => {
    if (!P.activos(req.usuario)) throw prohibido();
    const ids = idsDe(req.query);
    if (!ids.length) throw invalido('Elija al menos una habitación o área.');
    return hojasDeUbicacion(db, ids, req.usuario);
  });

  // Hoja de vida de la habitación o área en PDF: una sección por ubicación (cada una en página nueva) e índice al inicio
  app.get('/api/ubicaciones/hojas/pdf', async (req, reply) => {
    const u = req.usuario;
    if (!P.activos(u)) throw prohibido();
    const ids = idsDe(req.query);
    if (!ids.length) throw invalido('Elija al menos una habitación o área.');
    const hojas = await hojasDeUbicacion(db, ids, u);
    for (const h of hojas) exigirUnidad(req, h.unidadId);
    const empresa = await leerEmpresa(db, dirFotos);
    const titulo = hojas.length === 1 ? `Hoja de vida ${hojas[0].titulo.toLowerCase().startsWith('habitación') ? 'de la habitación' : 'del área'}` : 'Hojas de vida por ubicación';
    const nUnidades = [...new Set(hojas.map((h) => h.unidad))].join(', ');
    const qr = await registrarDocumento(db, req, { tipo: 'hoja_ubicacion', titulo: `${titulo}: ${hojas.map((h) => `${h.sigla} ${h.nombre}`).join(', ').slice(0, 200)}`, unidad: nUnidades });
    const cab0 = { empresa, titulo, codigo: 'FMT-MTO-HV-02', version: '01', fecha: formatoFecha(hoyBogota()) };
    const ctx = documentoEstandar({ titulo, cab: cab0, generadoPor: quienGenera(u), qr });
    const { doc, x, ancho } = ctx;
    const verCostos = hojas[0]?.resumen.costoAnio != null;
    const { rows: pr } = await db.query('select codigo, nombre from prioridades');
    const nPri = Object.fromEntries(pr.map((p) => [p.codigo, p.nombre]));
    // Índice (si son varias)
    if (hojas.length > 1) {
      ctx.pagina({ ...cab0, unidad: nUnidades });
      ctx.seccion('Índice');
      ctx.tabla({ columnas: [{ t: 'N.º', w: 30, al: 'right' }, { t: 'Unidad', w: 120 }, { t: 'Ubicación', w: ancho - 30 - 120 - 60 - 60 - 70 }, { t: 'Activos', w: 60, al: 'right' },
        { t: 'Daños 12 m', w: 60, al: 'right' }, { t: 'Horas F. S.', w: 70, al: 'right' }],
      filas: hojas.map((h, i) => [String(i + 1), h.unidad, h.titulo, String(h.resumen.activos), String(h.resumen.danos12), String(h.resumen.horasFueraServicio).replace('.', ',')]) });
    }
    hojas.forEach((h) => {
      ctx.pagina({ ...cab0, titulo: hojas.length > 1 ? `Hoja de vida: ${h.titulo}` : titulo, unidad: h.unidad, direccion: empresa.unidades?.[h.unidadId]?.direccion || empresa.direccion });
      doc.font(F.db).fontSize(16).fillColor(COLOR.tinta).text(h.titulo, x, ctx.y, { width: ancho, lineBreak: false });
      doc.font(F.r).fontSize(9).fillColor(COLOR.tenue).text([h.unidad, h.tipo && `Tipo: ${h.tipo}`, h.resumen.fueraDeServicioAhora && 'Fuera de servicio ahora'].filter(Boolean).join(' · '), x, ctx.y + 21, { width: ancho, lineBreak: false });
      ctx.y += 40;
      // Resumen en tarjetas
      const r = h.resumen;
      const tarjetas = [['Activos', `${r.activos}`, `${r.operativos} oper. · ${r.enReparacion} en rep. · ${r.fueraDeServicio} F. S.`],
        ['Daños', `${r.danos12}`, 'últimos 12 meses'], ['Fuera de servicio', `${String(r.horasFueraServicio).replace('.', ',')} h`, 'últimos 12 meses'],
        ...(verCostos ? [['Venta perdida', pesos(r.ventaPerdida), 'estimada, 12 meses'], ['Costo de mantenimiento', pesos(r.costoAnio), `año ${hoyBogota().slice(0, 4)}`]] : [])];
      const n = tarjetas.length, wt = (ancho - (n - 1) * 6) / n;
      tarjetas.forEach(([k, v, sub], i) => {
        const cx = x + i * (wt + 6);
        doc.save().roundedRect(cx, ctx.y, wt, 46, 6).fill(COLOR.suave).restore();
        doc.font(F.r).fontSize(7).fillColor(COLOR.tinta2).text(cortar(doc, k, wt - 14), cx + 7, ctx.y + 6, { width: wt - 14, lineBreak: false });
        doc.font(F.d).fontSize(13).fillColor(COLOR.tinta).text(cortar(doc, v, wt - 14), cx + 7, ctx.y + 17, { width: wt - 14, lineBreak: false });
        if (sub) doc.font(F.r).fontSize(6.5).fillColor(COLOR.tenue).text(cortar(doc, sub, wt - 14), cx + 7, ctx.y + 34, { width: wt - 14, lineBreak: false });
      });
      ctx.y += 58;
      ctx.tabla({ titulo: 'Activos', tam: 8, columnas: [{ t: 'Código', w: 66 }, { t: 'Clase', w: 70 }, { t: 'Marca', w: 58 }, { t: 'Modelo', w: 62 }, { t: 'Serie', w: ancho - 66 - 70 - 58 - 62 - 32 - 78 - 56 - 56 }, { t: 'Año', w: 32 },
        { t: 'Estado', w: 78 }, { t: 'Último mto.', w: 56 }, { t: 'Próximo', w: 56 }],
      filas: h.activos.map((e) => [e.codigo, e.clase, e.marca || { tenue: 'Sin dato' }, e.modelo || { tenue: 'Sin dato' }, e.serie || { tenue: 'Sin dato' }, e.anio || { tenue: '—' },
        { pastilla: e.nombreEstado, clave: e.estado === 'dado_de_baja' ? 'de_baja' : e.estado }, e.ultimoMantenimiento ? formatoFecha(e.ultimoMantenimiento) : { tenue: 'Sin dato' },
        e.proximoMantenimiento ? formatoFecha(e.proximoMantenimiento) : { tenue: 'Sin dato' }]) });
      if (h.abiertos.length) {
        ctx.tabla({ titulo: 'Daños abiertos', tam: 8, columnas: [{ t: 'Número', w: 66 }, { t: 'Daño', w: ancho - 66 - 80 - 90 - 70 }, { t: 'Prioridad', w: 80 }, { t: 'Estado', w: 90 }, { t: 'Reportado', w: 70 }],
          filas: h.abiertos.map((a) => [a.codigo, a.titulo, { pastilla: nPri[a.prioridad] || a.prioridad, clave: a.prioridad }, { pastilla: NOMBRE_ESTADO[a.estado], clave: a.estado }, formatoFecha(a.creado)]) });
      }
      const total = h.historial.reduce((s, x) => s + (x.costo || 0), 0);
      ctx.tabla({ titulo: 'Historial de daños y mantenimientos (más reciente primero)', tam: 8,
        columnas: [{ t: 'Fecha', w: 56 }, { t: 'Tipo', w: 72 }, { t: 'Descripción', w: ancho - 56 - 72 - 84 - 90 - (verCostos ? 64 : 0) }, { t: 'Resultado', w: 84 }, { t: 'Responsable', w: 90 },
          ...(verCostos ? [{ t: 'Costo', w: 64, al: 'right' }] : [])],
        filas: h.historial.map((e) => [formatoFecha(e.fecha), e.tipo, e.descripcion, e.estado ? { pastilla: e.estado, clave: e.clave } : '', e.quien || { tenue: 'Sin dato' },
          ...(verCostos ? [e.costo ? pesos(e.costo) : ''] : [])]),
        total: verCostos ? [null, null, null, null, 'Total', pesos(total)] : null });
      ctx.firmas([{ titulo: 'Revisó (jefe de mantenimiento)' }, { titulo: 'Aprobó (administración o gerencia)' }], ancho);
    });
    if (!hojas.length) { ctx.pagina(cab0); ctx.parrafo('No tiene acceso a esas ubicaciones.'); }
    const pdf = await ctx.cerrar();
    nombreArchivo(reply, `${hojas.length === 1 ? `Hoja de vida ${hojas[0].sigla} ${hojas[0].titulo}` : `Hojas de vida ${hojas.length} ubicaciones`}.pdf`, { descargar: req.query.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });

  // Lista de pendientes impresa (12.6): los filtros del tablero, con el encabezado y el pie estándar
  app.get('/api/reportes/pdf', async (req, reply) => {
    const u = req.usuario;
    if (!P.tablero(u)) throw prohibido();
    const { filas, total } = await listarReportes(db, u, { ...req.query, limite: '1000' });
    const empresa = await leerEmpresa(db, dirFotos);
    const unidades = [...new Set(filas.map((r) => r.unidad))];
    const nUnidad = unidades.length === 1 ? unidades[0] : unidades.length ? 'Varias unidades' : '';
    const qr = await registrarDocumento(db, req, { tipo: 'pendientes', titulo: `Lista de pendientes (${filas.length})`, unidad: nUnidad });
    const ctx = documentoEstandar({ titulo: 'Lista de pendientes', horizontal: true, generadoPor: quienGenera(u), qr,
      cab: { empresa, unidad: nUnidad, direccion: unidades.length === 1 ? empresa.unidades?.[filas[0].unidadId]?.direccion : '', titulo: `Lista de pendientes (${total})`, codigo: 'FMT-MTO-PEN-01', version: '01', fecha: formatoFecha(hoyBogota()) } });
    ctx.pagina();
    const ahora = Date.now();
    const w = ctx.ancho;
    const { rows: pr } = await db.query('select codigo, nombre from prioridades');
    const nPri = Object.fromEntries(pr.map((p) => [p.codigo, p.nombre]));
    ctx.tabla({ tam: 8, columnas: [{ t: 'Lugar', w: 96 }, { t: 'Daño', w: w - 62 - 96 - 76 - 76 - 100 - 86 - 60 - 90 }, { t: 'Prioridad', w: 76 }, { t: 'Estado', w: 76 },
      { t: 'Responsable', w: 100 }, { t: 'Reportado', w: 86 }, { t: 'Tiempo', w: 60, al: 'right' }, { t: 'Semáforo', w: 90 }, { t: 'Número', w: 62 }],
    filas: filas.map((r) => {
      const s = semaforo(r, ahora);
      const fila = [`${unidades.length > 1 ? `${r.unidad.toUpperCase()}\n` : ''}${r.ubicacionClase === 'habitacion' ? `Hab. ${r.ubicacion}` : r.ubicacion}${r.fueraDeServicio && PENDIENTES.includes(r.estado) ? ' (F. S.)' : ''}`,
        `${r.titulo}${r.categoria ? `\n${r.categoria}` : ''}`, { pastilla: nPri[r.prioridad] || r.prioridad, clave: r.prioridad }, { pastilla: NOMBRE_ESTADO[r.estado], clave: r.estado },
        r.responsable || { tenue: 'Sin asignar' }, formatoFechaHora(r.creado), duracion((r.terminadoEn ? new Date(r.terminadoEn).getTime() : ahora) - new Date(r.creado).getTime()),
        s ? { pastilla: NOMBRE_SEMAFORO[s.estado], clave: { vencido: 'vencida', fuera_de_tiempo: 'vencida', por_vencer: 'en_ejecucion' }[s.estado] || 'terminada' } : '', r.codigo];
      fila.color = empresa.colores[r.unidad];
      return fila;
    }) });
    if (total > filas.length) ctx.parrafo(`Se muestran ${filas.length} de ${total}. Use filtros para ver el resto.`, { tam: 8 });
    const pdf = await ctx.cerrar();
    nombreArchivo(reply, `Pendientes ${nUnidad || ''} ${formatoFecha(hoyBogota()).replace(/\//g, '-')}.pdf`.replace(/\s+/g, ' '), { descargar: req.query.descargar === '1' }).type('application/pdf');
    return reply.send(pdf);
  });
}


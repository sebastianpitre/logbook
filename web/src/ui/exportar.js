// Exportación a Excel (.xlsx) del tablero y del informe de gestión.
import { crearXlsx, descargar, logoExcel } from './xlsx.js';
import { contextoExcel } from './contextoExcel.js';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { tiempoEspera } from '@logica/tiempos.js';
import { tiempoEnPalabras } from '@logica/urgencia.js';
import { formatoFecha, formatoFechaHora, hoyBogota, ms, HORA } from '@logica/fechas.js';


/**
 * Descarga un Excel con el estándar 12.6: logo, título, empresa, unidad, rango y fecha de generación arriba; tabla con
 * encabezado verde petróleo, filtros, encabezado fijo y formatos reales. `archivo` sin extensión.
 */
export async function excelEstandar(hojas, { titulo, unidad = '', rango = '', archivo }) {
  const e = contextoExcel().catalogo?.empresa || {};
  const u = contextoExcel().usuario;
  const quien = u ? (u.rol === 'superadmin' ? 'Administración del sistema' : u.nombre) : '';
  const logo = await logoExcel();
  descargar(crearXlsx(hojas, { titulo, empresa: [e.razonSocial, e.nit && `NIT ${e.nit}`].filter(Boolean).join(' · '), unidad, rango,
    generado: `${formatoFechaHora(Date.now())}${quien ? ` por ${quien}` : ''}`, logo }), `${archivo}.xlsx`);
}

const fh = (v) => (v ? formatoFechaHora(v).replace(/\u00a0/g, ' ') : '');
const r1 = (x) => (x == null ? '' : Math.round(x * 10) / 10);

export async function exportarLista(filas, catalogo) {
  const pri = Object.fromEntries(catalogo.prioridades.map((p) => [p.codigo, p.nombre]));
  const ahora = Date.now();
  const datos = [['Número', 'Unidad', 'Ubicación', 'Categoría', 'Título', 'Urgencia', 'Estado', 'Tiempo', 'Responsable', 'Reportado por', 'Fecha del reporte',
    'Inicio', 'Terminado', 'Verificado', 'Horas transcurridas', 'Horas objetivo', 'Horas en espera', 'Fuera de servicio', 'Reaperturas', 'Costo']];
  for (const r of filas) {
    const fin = r.terminadoEn ? ms(r.terminadoEn) : r.anuladoEn ? ms(r.anuladoEn) : ahora;
    datos.push([r.codigo, r.unidad, r.ubicacionClase === 'habitacion' ? `Hab. ${r.ubicacion}` : r.ubicacion, r.categoria, r.titulo, pri[r.prioridad] || r.prioridad,
      NOMBRE_ESTADO[r.estado], tiempoEnPalabras(r, ahora)?.texto || '', r.responsable || '', r.reportadoPor || '', fh(r.creado), fh(r.iniciadoEn), fh(r.terminadoEn), fh(r.verificadoEn),
      r1((fin - ms(r.creado)) / HORA), r.horasObjetivo, r1(tiempoEspera(r, ahora) / HORA), r.fueraDeServicio ? 'Sí' : 'No', r.vecesReabierto, r.costo || 0]);
  }
  const unidades = [...new Set(filas.map((r) => r.unidad))];
  await excelEstandar([{ nombre: 'Pendientes', filas: datos }], { titulo: `Lista de pendientes (${filas.length})`, unidad: unidades.length === 1 ? unidades[0] : unidades.length ? 'Varias unidades' : '',
    archivo: `Pendientes ${formatoFecha(hoyBogota()).replace(/\//g, '-')}` });
}

export async function exportarInforme(i, etiquetaFiltros = '') {
  const pct = (x) => (x == null ? '' : x);
  const hojas = [
    { nombre: 'Resumen', filas: [
      ['Indicador', 'Valor'],
      ['Periodo', `${formatoFecha(i.rango.desde)} a ${formatoFecha(i.rango.hasta)}`],
      ['Filtros', etiquetaFiltros || 'Ninguno'],
      ['Pendientes abiertos (hoy)', i.resumen.abiertos],
      ['Por revisar: terminados (hoy)', i.resumen.porVerificar],
      ['Vencidos (hoy)', i.resumen.vencidos],
      ['Cerrados este mes', i.resumen.cerradosMes],
      ['Reportados en el periodo', i.resumen.reportados],
      ['Cerrados (verificados) en el periodo', i.resumen.cerrados],
      ['Anulados en el periodo', i.resumen.anulados],
      ['Tiempo promedio de solución (h)', i.resumen.promedioSolucion ?? ''],
      ['Cumplimiento (%)', pct(i.resumen.cumplimiento)],
      ['Retrabajo: % reabiertos', pct(i.retrabajo.pct)],
      ['Habitaciones fuera de servicio en el periodo', i.fueraServicio.habitaciones],
      ['Horas bloqueadas en el periodo', i.fueraServicio.horas],
      ['Costo total (materiales y contratistas)', i.costos.total],
    ] },
    { nombre: 'Abiertos', filas: [['Agrupado por', 'Valor', 'Cantidad'],
      ...['estado', 'prioridad', 'unidad', 'categoria'].flatMap((k) => i.abiertosPor[k].map((x) => [k === 'categoria' ? 'Categoría' : k === 'prioridad' ? 'Urgencia' : k[0].toUpperCase() + k.slice(1), x.nombre, x.n]))] },
    { nombre: 'Reportados vs cerrados', filas: [['Periodo', 'Reportados', 'Cerrados'], ...i.serie.map((p) => [p.etiqueta, p.reportados, p.cerrados])] },
    { nombre: 'Tiempos', filas: [['Tiempo', 'Cantidad', 'Promedio (h)', 'Mediana (h)', 'Promedio (días)', 'Mediana (días)'],
      ...[['Respuesta (reporte → inicio)', i.tiempos.respuesta], ['Solución (reporte → terminado)', i.tiempos.solucion], ['Total (reporte → verificado)', i.tiempos.total]]
        .map(([t, e]) => [t, e.n, e.promedio ?? '', e.mediana ?? '', e.promedio == null ? '' : r1(e.promedio / 24), e.mediana == null ? '' : r1(e.mediana / 24)])] },
    { nombre: 'Cumplimiento', filas: [['Urgencia', 'Resueltos', 'Dentro del tiempo', '% cumplimiento'], ...i.cumplimiento.porPrioridad.map((p) => [p.nombre, p.n, p.cumplidos, pct(p.pct)]),
      ['Total', i.cumplimiento.n, i.cumplimiento.cumplidos, pct(i.cumplimiento.pct)]] },
    { nombre: 'Vencidos', filas: [['Número', 'Título', 'Ubicación', 'Unidad', 'Responsable', 'Horas vencido'], ...i.vencidos.map((v) => [v.codigo, v.titulo, v.ubicacion, v.unidad, v.responsable || 'Sin asignar', v.horasVencido])] },
    { nombre: 'Antigüedad', filas: [['Antigüedad de lo pendiente', 'Cantidad'], ...i.antiguedad.map((a) => [a.nombre, a.n])] },
    { nombre: 'Ubicaciones', filas: [['Ubicación', 'Unidad', 'Fallas'], ...i.topUbicaciones.map((u) => [u.nombre, u.unidad, u.n])] },
    { nombre: 'Categorías', filas: [['Categoría', 'Fallas'], ...i.categorias.map((c) => [c.nombre, c.n])] },
    { nombre: 'Operadores', filas: [['Operador', 'Terminados', 'Promedio solución (h)', 'Mediana (h)', 'Reabiertos', '% reaperturas'],
      ...i.operadores.map((o) => [o.responsable, o.cerrados, o.promedioSolucion ?? '', o.medianaSolucion ?? '', o.reabiertos, pct(o.pctReapertura)])] },
    { nombre: 'Fuera de servicio', filas: [['Habitación', 'Unidad', 'Veces', 'Horas bloqueada'], ...i.fueraServicio.detalle.map((d) => [d.ubicacion, d.unidad, d.veces, d.horas])] },
    { nombre: 'Costos', filas: [['Agrupado por', 'Nombre', 'Pendientes', 'Total'],
      ...i.costos.porUnidad.map((x) => ['Unidad', x.nombre, x.n, x.total]), ...i.costos.porCategoria.map((x) => ['Categoría', x.nombre, x.n, x.total]),
      ...i.costos.porUbicacion.map((x) => ['Ubicación', x.nombre, x.n, x.total])] },
  ];
  await excelEstandar(hojas, { titulo: 'Informe de gestión de mantenimiento', unidad: etiquetaFiltros || 'Todas las unidades',
    rango: `${formatoFecha(i.rango.desde)} a ${formatoFecha(i.rango.hasta)}`, archivo: `Informe de mantenimiento ${formatoFecha(i.rango.desde).replace(/\//g, '-')} a ${formatoFecha(i.rango.hasta).replace(/\//g, '-')}` });
}

/** 12.5.4 Hojas de vida por ubicación en Excel: hoja de resumen y una fila por activo (y el historial). */
export async function exportarHojasUbicacion(hojas) {
  const conPlata = hojas.some((h) => h.resumen.costoAnio != null);
  const resumen = [['Unidad', 'Ubicación', 'Tipo', 'Activos', 'Operativos', 'En reparación', 'Fuera de servicio', 'Daños (12 meses)', 'Horas fuera de servicio (12 meses)',
    ...(conPlata ? ['Venta perdida estimada', 'Costo de mantenimiento del año'] : [])],
  ...hojas.map((h) => [h.unidad, h.titulo, h.tipo || '', h.resumen.activos, h.resumen.operativos, h.resumen.enReparacion, h.resumen.fueraDeServicio, h.resumen.danos12,
    h.resumen.horasFueraServicio, ...(conPlata ? [h.resumen.ventaPerdida ?? 0, h.resumen.costoAnio ?? 0] : [])])];
  const activos = [['Unidad', 'Ubicación', 'Código', 'Nombre', 'Clase', 'Marca', 'Modelo', 'Serie', 'Año', 'Estado', 'Último mantenimiento', 'Próximo mantenimiento'],
    ...hojas.flatMap((h) => h.activos.map((e) => [h.sigla, h.titulo, e.codigo, e.nombre, e.clase, e.marca || '', e.modelo || '', e.serie || '', e.anio ? Number(e.anio) : '',
      e.nombreEstado, e.ultimoMantenimiento ? formatoFecha(e.ultimoMantenimiento) : '', e.proximoMantenimiento ? formatoFecha(e.proximoMantenimiento) : '']))];
  const historial = [['Unidad', 'Ubicación', 'Fecha', 'Tipo', 'Descripción', 'Resultado', 'Responsable', ...(conPlata ? ['Costo'] : [])],
    ...hojas.flatMap((h) => h.historial.map((x) => [h.sigla, h.titulo, formatoFecha(x.fecha), x.tipo, x.descripcion, x.estado || '', x.quien || '', ...(conPlata ? [x.costo || 0] : [])]))];
  const unidades = [...new Set(hojas.map((h) => h.unidad))];
  await excelEstandar([{ nombre: 'Resumen', filas: resumen }, { nombre: 'Activos', filas: activos }, { nombre: 'Historial', filas: historial }],
    { titulo: hojas.length === 1 ? `Hoja de vida: ${hojas[0].titulo}` : `Hojas de vida de ${hojas.length} ubicaciones`, unidad: unidades.join(', '), rango: 'Últimos 12 meses',
      archivo: hojas.length === 1 ? `Hoja de vida ${hojas[0].sigla} ${hojas[0].titulo}` : `Hojas de vida ${hojas.length} ubicaciones` });
}

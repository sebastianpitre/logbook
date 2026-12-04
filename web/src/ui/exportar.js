// Exportación a Excel (.xlsx) del tablero y del informe de gestión.
import { crearXlsx, descargar } from './xlsx.js';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { semaforo, NOMBRE_SEMAFORO, tiempoEspera } from '@logica/tiempos.js';
import { formatoFecha, formatoFechaHora, hoyBogota, ms, HORA } from '@logica/fechas.js';

const fh = (v) => (v ? formatoFechaHora(v).replace(/\u00a0/g, ' ') : '');
const r1 = (x) => (x == null ? '' : Math.round(x * 10) / 10);

export async function exportarLista(filas, catalogo) {
  const pri = Object.fromEntries(catalogo.prioridades.map((p) => [p.codigo, p.nombre]));
  const ahora = Date.now();
  const datos = [['Número', 'Unidad', 'Ubicación', 'Categoría', 'Título', 'Prioridad', 'Estado', 'Semáforo', 'Responsable', 'Reportado por', 'Fecha del reporte',
    'Inicio', 'Terminado', 'Verificado', 'Horas transcurridas', 'Horas objetivo', 'Horas en espera', 'Fuera de servicio', 'Reaperturas', 'Costo']];
  for (const r of filas) {
    const s = semaforo(r, ahora);
    const fin = r.terminadoEn ? ms(r.terminadoEn) : r.anuladoEn ? ms(r.anuladoEn) : ahora;
    datos.push([r.codigo, r.unidad, r.ubicacionClase === 'habitacion' ? `Hab. ${r.ubicacion}` : r.ubicacion, r.categoria, r.titulo, pri[r.prioridad] || r.prioridad,
      NOMBRE_ESTADO[r.estado], s ? NOMBRE_SEMAFORO[s.estado] : '', r.responsable || '', r.reportadoPor || '', fh(r.creado), fh(r.iniciadoEn), fh(r.terminadoEn), fh(r.verificadoEn),
      r1((fin - ms(r.creado)) / HORA), r.horasObjetivo, r1(tiempoEspera(r, ahora) / HORA), r.fueraDeServicio ? 'Sí' : 'No', r.vecesReabierto, r.costo || 0]);
  }
  descargar(crearXlsx([{ nombre: 'Pendientes', filas: datos }]), `pendientes-${hoyBogota()}.xlsx`);
}

export function exportarInforme(i, etiquetaFiltros = '') {
  const pct = (x) => (x == null ? '' : x);
  const hojas = [
    { nombre: 'Resumen', filas: [
      ['Indicador', 'Valor'],
      ['Periodo', `${formatoFecha(i.rango.desde)} a ${formatoFecha(i.rango.hasta)}`],
      ['Filtros', etiquetaFiltros || 'Ninguno'],
      ['Pendientes abiertos (hoy)', i.resumen.abiertos],
      ['Terminados por verificar (hoy)', i.resumen.porVerificar],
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
      ...['estado', 'prioridad', 'unidad', 'categoria'].flatMap((k) => i.abiertosPor[k].map((x) => [k === 'categoria' ? 'Categoría' : k[0].toUpperCase() + k.slice(1), x.nombre, x.n]))] },
    { nombre: 'Reportados vs cerrados', filas: [['Periodo', 'Reportados', 'Cerrados'], ...i.serie.map((p) => [p.etiqueta, p.reportados, p.cerrados])] },
    { nombre: 'Tiempos', filas: [['Tiempo', 'Cantidad', 'Promedio (h)', 'Mediana (h)', 'Promedio (días)', 'Mediana (días)'],
      ...[['Respuesta (reporte → inicio)', i.tiempos.respuesta], ['Solución (reporte → terminado)', i.tiempos.solucion], ['Total (reporte → verificado)', i.tiempos.total]]
        .map(([t, e]) => [t, e.n, e.promedio ?? '', e.mediana ?? '', e.promedio == null ? '' : r1(e.promedio / 24), e.mediana == null ? '' : r1(e.mediana / 24)])] },
    { nombre: 'Cumplimiento', filas: [['Prioridad', 'Resueltos', 'Dentro del tiempo', '% cumplimiento'], ...i.cumplimiento.porPrioridad.map((p) => [p.nombre, p.n, p.cumplidos, pct(p.pct)]),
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
  descargar(crearXlsx(hojas), `informe-logbook-${i.rango.desde}-a-${i.rango.hasta}.xlsx`);
}

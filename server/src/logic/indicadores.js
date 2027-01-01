// Indicadores de gestión de mantenimiento. Funciones puras: reciben la lista de pendientes y el rango de fechas.
import { PENDIENTES, NOMBRE_ESTADO } from './constantes.js';
import { DIA, HORA, MESES, fechaBogota, finDia, inicioDia, lunesDe, ms, primeroDeMes, sumarDias, sumarMeses } from './fechas.js';
import { duracionUnion, tiempoPropio, cumplio } from './tiempos.js';

export function promedio(l) {
  const v = l.filter((x) => x != null && !Number.isNaN(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
export function mediana(l) {
  const v = l.filter((x) => x != null && !Number.isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
const redondear = (x, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
const pct = (a, b) => (b ? redondear((100 * a) / b) : null);
const estadistica = (horas) => ({ n: horas.length, promedio: redondear(promedio(horas)), mediana: redondear(mediana(horas)) });

function contar(lista, clave, nombre) {
  const m = new Map();
  for (const x of lista) {
    const k = clave(x);
    const e = m.get(k) || { clave: k, nombre: nombre(x), n: 0 };
    e.n += 1; m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || String(a.nombre).localeCompare(String(b.nombre), 'es'));
}

/** Agrupación automática de la serie según el largo del rango. */
export function agrupacionPara(desde, hasta) {
  const dias = (inicioDia(hasta) - inicioDia(desde)) / DIA + 1;
  return dias <= 31 ? 'dia' : dias <= 190 ? 'semana' : 'mes';
}

/** Claves de la serie (día, lunes de la semana o primero de mes) dentro del rango. */
export function clavesSerie(desde, hasta, agrupacion) {
  const claves = [];
  if (agrupacion === 'dia') for (let f = desde; f <= hasta; f = sumarDias(f, 1)) claves.push(f);
  else if (agrupacion === 'semana') for (let f = lunesDe(desde); f <= hasta; f = sumarDias(f, 7)) claves.push(f);
  else for (let f = primeroDeMes(desde); f <= hasta; f = sumarMeses(f, 1)) claves.push(f);
  return claves;
}
export function claveDe(f, agrupacion) {
  return agrupacion === 'dia' ? f : agrupacion === 'semana' ? lunesDe(f) : primeroDeMes(f);
}
export function etiquetaSerie(clave, agrupacion) {
  const [a, m, d] = clave.split('-');
  if (agrupacion === 'mes') return `${MESES[Number(m) - 1].slice(0, 3)} ${a}`;
  return `${agrupacion === 'semana' ? 'Sem. ' : ''}${d}/${m}`;
}

/**
 * §11.3 Con qué se compara el periodo: si es un mes (completo o en curso), con los mismos días del mes anterior; si no,
 * con los mismos días justo antes. Devuelve { desde, hasta, mes } (`mes`: true si es el mes anterior).
 */
export function periodoAnterior(desde, hasta) {
  if (desde.slice(0, 7) === hasta.slice(0, 7) && desde.endsWith('-01')) {
    const d = sumarMeses(desde, -1), fin = sumarDias(desde, -1);
    const completo = sumarDias(hasta, 1).endsWith('-01');
    const mismo = `${d.slice(0, 7)}-${hasta.slice(8)}`;
    return { desde: d, hasta: completo || mismo > fin ? fin : mismo, mes: true };
  }
  const dias = Math.round((inicioDia(hasta) - inicioDia(desde)) / DIA) + 1;
  return { desde: sumarDias(desde, -dias), hasta: sumarDias(desde, -1), mes: false };
}

/** Rangos de antigüedad de lo pendiente, en días completos. */
export const RANGOS_ANTIGUEDAD = [
  { clave: '0-1', nombre: '0 a 1 día', hasta: 1 },
  { clave: '2-3', nombre: '2 a 3 días', hasta: 3 },
  { clave: '4-7', nombre: '4 a 7 días', hasta: 7 },
  { clave: '8+', nombre: 'Más de 7 días', hasta: Infinity },
];

/**
 * Calcula todos los indicadores.
 * reportes: [{ id, codigo, titulo, unidadId, unidad, ubicacionId, ubicacion, categoriaId, categoria, prioridad,
 *   horasObjetivo, estado, creado, iniciadoEn, terminadoEn, verificadoEn, vecesReabierto, responsableId, responsable, costo }]
 * bloqueos: [{ ubicacionId, ubicacion, unidadId, unidad, desde, hasta, tarifa }] (tarifa por hora: solo si se calcula la venta perdida)
 * prioridades: [{ codigo, nombre, color, orden }]
 * costosCronograma: [{ fecha, unidadId, unidad, ubicacionId, ubicacion, equipoId, activo, costo }] (mantenimientos programados ejecutados)
 * activos: { [equipoId]: 'ALD-AA-0001 · Aire hab. 101' } para nombrar los costos por activo
 * unidades: [{ id, nombre }] para la comparación entre moteles
 */
export function calcularIndicadores({ reportes, bloqueos = [], prioridades = [], desde, hasta, ahora = Date.now(), agrupacion,
  costosCronograma = [], activos = {}, unidades = [], conTarifas = false }) {
  const D = inicioDia(desde), H = finDia(hasta);
  const enRango = (v) => v != null && ms(v) >= D && ms(v) < H;
  const validos = reportes.filter((r) => r.estado !== 'anulado');
  const nombrePrioridad = Object.fromEntries(prioridades.map((p) => [p.codigo, p.nombre]));
  const ordenPrioridad = Object.fromEntries(prioridades.map((p) => [p.codigo, p.orden]));

  // ---- Foto de hoy: lo que sigue abierto
  const pendientes = validos.filter((r) => PENDIENTES.includes(r.estado));
  const porVerificar = validos.filter((r) => r.estado === 'terminado');
  const vencidos = pendientes
    .map((r) => ({ ...r, horasVencido: tiempoPropio(r, ahora) / HORA - Number(r.horasObjetivo) }))
    .filter((r) => r.horasVencido > 0)
    .sort((a, b) => b.horasVencido - a.horasVencido);
  const antiguedad = RANGOS_ANTIGUEDAD.map((g) => ({ ...g, n: 0 }));
  for (const r of pendientes) {
    const d = Math.floor((ahora - ms(r.creado)) / DIA);
    antiguedad.find((g) => d <= g.hasta).n += 1;
  }
  // §7 La misma cuenta del Tablero: «abiertos» es lo que falta atender; lo terminado va aparte, como «Por revisar»
  const abiertos = pendientes;
  const abiertosPor = {
    estado: contar(abiertos, (r) => r.estado, (r) => NOMBRE_ESTADO[r.estado]),
    prioridad: contar(abiertos, (r) => r.prioridad, (r) => nombrePrioridad[r.prioridad] || r.prioridad)
      .sort((a, b) => (ordenPrioridad[a.clave] ?? 9) - (ordenPrioridad[b.clave] ?? 9)),
    unidad: contar(abiertos, (r) => r.unidadId, (r) => r.unidad),
    categoria: contar(abiertos, (r) => r.categoriaId, (r) => r.categoria),
  };

  // ---- Lo que pasó en el rango
  const creadosRango = validos.filter((r) => enRango(r.creado));
  const cerradosRango = validos.filter((r) => r.estado === 'verificado' && enRango(r.verificadoEn));
  const mesActual = fechaBogota(ahora).slice(0, 7);
  const cerradosMes = validos.filter((r) => r.estado === 'verificado' && r.verificadoEn && fechaBogota(r.verificadoEn).slice(0, 7) === mesActual).length;

  const horas = (a, b) => (a != null && b != null ? (ms(b) - ms(a)) / HORA : null);
  const tiempos = {
    respuesta: estadistica(creadosRango.map((r) => horas(r.creado, r.iniciadoEn)).filter((x) => x != null)),
    // Tiempo de solución propio: sin lo que estuvo en espera (repuesto, proveedor, autorización)
    solucion: estadistica(creadosRango.filter((r) => r.terminadoEn != null).map((r) => tiempoPropio(r, r.terminadoEn) / HORA)),
    total: estadistica(creadosRango.map((r) => (r.estado === 'verificado' ? horas(r.creado, r.verificadoEn) : null)).filter((x) => x != null)),
  };

  const resueltos = creadosRango.filter((r) => r.terminadoEn != null);
  const cumple = (r) => cumplio(r) === true;
  const porPrioridad = prioridades.map((p) => {
    const l = resueltos.filter((r) => r.prioridad === p.codigo);
    const c = l.filter(cumple).length;
    return { prioridad: p.codigo, nombre: p.nombre, color: p.color, n: l.length, cumplidos: c, pct: pct(c, l.length) };
  });
  const cumplidos = resueltos.filter(cumple).length;
  const cumplimiento = { n: resueltos.length, cumplidos, pct: pct(cumplidos, resueltos.length), porPrioridad };

  // §6.2 Cuántos se cerraron solos porque nadie los verificó, y §6.4 en cuántos no se registró si hubo repuestos
  const auto = cerradosRango.filter((r) => r.verificacionAuto).length;
  const cierreAutomatico = { n: auto, cerrados: cerradosRango.length, pct: pct(auto, cerradosRango.length) };
  const conCierre = validos.filter((r) => enRango(r.terminadoEn));
  const repuestos = { terminados: conCierre.length, si: conCierre.filter((r) => r.usoRepuestos === true || Number(r.costo) > 0).length,
    no: conCierre.filter((r) => r.usoRepuestos === false && !(Number(r.costo) > 0)).length,
    sinRegistrar: conCierre.filter((r) => r.usoRepuestos == null && !(Number(r.costo) > 0)).length };

  const algunaVezTerminados = creadosRango.filter((r) => r.terminadoEn != null || Number(r.vecesReabierto) > 0);
  const reabiertos = algunaVezTerminados.filter((r) => Number(r.vecesReabierto) > 0).length;
  const retrabajo = { terminados: algunaVezTerminados.length, reabiertos, pct: pct(reabiertos, algunaVezTerminados.length) };

  // ---- Serie reportados vs. cerrados
  const ag = agrupacion || agrupacionPara(desde, hasta);
  const serie = clavesSerie(desde, hasta, ag).map((clave) => ({ clave, etiqueta: etiquetaSerie(clave, ag), reportados: 0, cerrados: 0 }));
  const idx = new Map(serie.map((p, i) => [p.clave, i]));
  for (const r of creadosRango) { const i = idx.get(claveDe(fechaBogota(r.creado), ag)); if (i != null) serie[i].reportados += 1; }
  for (const r of cerradosRango) { const i = idx.get(claveDe(fechaBogota(r.verificadoEn), ag)); if (i != null) serie[i].cerrados += 1; }

  // ---- Ubicaciones y categorías con más fallas
  const topUbicaciones = contar(creadosRango, (r) => r.ubicacionId, (r) => r.ubicacion).slice(0, 10)
    .map((x) => ({ ...x, unidad: creadosRango.find((r) => r.ubicacionId === x.clave)?.unidad }));
  const categorias = contar(creadosRango, (r) => r.categoriaId, (r) => r.categoria);

  // ---- Desempeño por operador (lo que terminó en el rango)
  const terminadosRango = validos.filter((r) => r.responsableId && enRango(r.terminadoEn));
  const porOperador = new Map();
  for (const r of terminadosRango) {
    const e = porOperador.get(r.responsableId) || { responsableId: r.responsableId, responsable: r.responsable, horas: [], reabiertos: 0 };
    e.horas.push(tiempoPropio(r, r.terminadoEn) / HORA);
    if (Number(r.vecesReabierto) > 0) e.reabiertos += 1;
    porOperador.set(r.responsableId, e);
  }
  const operadores = [...porOperador.values()].map((e) => ({
    responsableId: e.responsableId, responsable: e.responsable, cerrados: e.horas.length,
    promedioSolucion: redondear(promedio(e.horas)), medianaSolucion: redondear(mediana(e.horas)),
    reabiertos: e.reabiertos, pctReapertura: pct(e.reabiertos, e.horas.length),
  })).sort((a, b) => b.cerrados - a.cerrados);

  // ---- Habitaciones fuera de servicio (horas bloqueadas dentro del rango) y venta perdida (horas × tarifa por hora)
  const porHabitacion = new Map();
  for (const b of bloqueos) {
    const a = Math.max(D, ms(b.desde)), z = Math.min(H, ahora, b.hasta == null ? Infinity : ms(b.hasta));
    if (z <= a) continue;
    const e = porHabitacion.get(b.ubicacionId) || { ubicacionId: b.ubicacionId, ubicacion: b.ubicacion, unidadId: b.unidadId, unidad: b.unidad, tarifa: Number(b.tarifa) || 0, intervalos: [], veces: 0 };
    e.intervalos.push([a, z]); e.veces += 1;
    porHabitacion.set(b.ubicacionId, e);
  }
  const detalleFS = [...porHabitacion.values()].map((e) => {
    const horasExactas = duracionUnion(e.intervalos) / HORA;
    return { ubicacionId: e.ubicacionId, ubicacion: e.ubicacion, unidadId: e.unidadId, unidad: e.unidad, veces: e.veces, horas: redondear(horasExactas),
      ventaPerdida: conTarifas ? Math.round(horasExactas * e.tarifa) : null, sinTarifa: conTarifas && !e.tarifa };
  }).sort((a, b) => b.horas - a.horas);
  const ventaPerdidaPor = (clave, nombre) => {
    const m = new Map();
    for (const x of detalleFS) {
      const k = clave(x);
      const e = m.get(k) || { clave: k, nombre: nombre(x), total: 0, horas: 0 };
      e.total += x.ventaPerdida || 0; e.horas += x.horas; m.set(k, e);
    }
    return [...m.values()].map((e) => ({ ...e, horas: redondear(e.horas) })).sort((a, b) => b.total - a.total);
  };
  const fueraServicio = {
    habitaciones: detalleFS.length,
    horas: redondear(detalleFS.reduce((s, x) => s + x.horas, 0)),
    ahora: new Set(bloqueos.filter((b) => b.hasta == null).map((b) => b.ubicacionId)).size,
    detalle: detalleFS,
    ventaPerdida: conTarifas ? detalleFS.reduce((s, x) => s + x.ventaPerdida, 0) : null,
    ventaPerdidaPorUnidad: conTarifas ? ventaPerdidaPor((x) => x.unidadId, (x) => x.unidad) : [],
    habitacionesSinTarifa: detalleFS.filter((x) => x.sinTarifa).length,
  };

  // ---- Costos de lo terminado en el rango: daños (materiales, mano de obra, contratista) + mantenimientos del cronograma
  const lineas = [
    ...validos.filter((r) => enRango(r.terminadoEn) && Number(r.costo) > 0).map((r) => ({ origen: 'danos', fecha: r.terminadoEn, costo: Number(r.costo), unidadId: r.unidadId, unidad: r.unidad,
      ubicacionId: r.ubicacionId, ubicacion: r.ubicacion, categoriaId: r.categoriaId, categoria: r.categoria, equipoId: r.equipoId ?? null })),
    ...costosCronograma.filter((x) => enRango(x.fecha) && Number(x.costo) > 0).map((x) => ({ origen: 'cronograma', ...x, costo: Number(x.costo), categoriaId: 'cronograma', categoria: 'Mantenimiento programado' })),
  ];
  const sumar = (l, clave, nombre) => {
    const m = new Map();
    for (const r of l) {
      const k = clave(r);
      if (k == null) continue;
      const e = m.get(k) || { clave: k, nombre: nombre(r), total: 0, n: 0 };
      e.total += r.costo; e.n += 1; m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };
  const total = (l) => l.reduce((s, r) => s + r.costo, 0);
  const costos = {
    total: total(lineas),
    danos: total(lineas.filter((r) => r.origen === 'danos')),
    cronograma: total(lineas.filter((r) => r.origen === 'cronograma')),
    porUnidad: sumar(lineas, (r) => r.unidadId, (r) => r.unidad),
    porUbicacion: sumar(lineas, (r) => r.ubicacionId, (r) => `${r.ubicacion} (${r.unidad})`).slice(0, 10),
    porCategoria: sumar(lineas, (r) => r.categoriaId, (r) => r.categoria),
    porActivo: sumar(lineas, (r) => r.equipoId, (r) => activos[r.equipoId] || r.activo || `Activo ${r.equipoId}`).slice(0, 10),
    porMes: sumar(lineas, (r) => fechaBogota(r.fecha).slice(0, 7), (r) => fechaBogota(r.fecha).slice(0, 7)).sort((a, b) => (a.clave < b.clave ? -1 : 1)),
  };

  // ---- 7.8 Comparación entre moteles: los mismos indicadores lado a lado
  const comparativo = unidades.length > 1 ? unidades.map((u) => {
    const de = (l) => l.filter((r) => r.unidadId === u.id);
    const res = de(resueltos);
    const ok = res.filter(cumple).length;
    const sol = de(creadosRango).filter((r) => r.terminadoEn != null).map((r) => tiempoPropio(r, r.terminadoEn) / HORA);
    const fs = detalleFS.filter((x) => x.unidadId === u.id);
    return {
      unidadId: u.id, unidad: u.nombre,
      reportados: de(creadosRango).length, cerrados: de(cerradosRango).length, abiertos: de(pendientes).length, porVerificar: de(porVerificar).length, vencidos: de(vencidos).length,
      cumplimiento: pct(ok, res.length), promedioSolucion: redondear(promedio(sol)), reabiertos: de(algunaVezTerminados).filter((r) => Number(r.vecesReabierto) > 0).length,
      horasFueraServicio: redondear(fs.reduce((s, x) => s + x.horas, 0)), ventaPerdida: conTarifas ? fs.reduce((s, x) => s + x.ventaPerdida, 0) : null,
      costo: total(lineas.filter((r) => r.unidadId === u.id)),
    };
  }) : [];

  return {
    rango: { desde, hasta, agrupacion: ag },
    resumen: {
      abiertos: pendientes.length,
      porVerificar: porVerificar.length,
      vencidos: vencidos.length,
      cerradosMes,
      reportados: creadosRango.length,
      cerrados: cerradosRango.length,
      anulados: reportes.filter((r) => r.estado === 'anulado' && enRango(r.creado)).length,
      promedioSolucion: tiempos.solucion.promedio,
      cumplimiento: cumplimiento.pct,
    },
    abiertosPor,
    serie,
    tiempos,
    cumplimiento,
    vencidos: vencidos.slice(0, 50).map((r) => ({ id: r.id, codigo: r.codigo, titulo: r.titulo, ubicacion: r.ubicacion, unidad: r.unidad, prioridad: r.prioridad, responsable: r.responsable, horasVencido: redondear(r.horasVencido) })),
    cierreAutomatico,
    repuestos,
    antiguedad: antiguedad.map(({ clave, nombre, n }) => ({ clave, nombre, n })),
    retrabajo,
    fueraServicio,
    topUbicaciones,
    categorias,
    operadores,
    costos,
    comparativo,
  };
}

/**
 * §10 Los pendientes que forman un número o una barra del informe. Usa las mismas reglas que calcularIndicadores: la
 * cantidad de la lista es la que se ve en la pantalla. `clave` es el valor de la barra (estado, categoría, día…).
 */
export const GRUPOS_INFORME = {
  abiertos: 'Abiertos', porVerificar: 'Por revisar', vencidos: 'Vencidos', cerradosMes: 'Cerrados este mes', reportados: 'Reportados', cerrados: 'Cerrados', solucion: 'Con solución',
  cumplidos: 'Dentro de la meta', incumplidos: 'Fuera de la meta', reabiertos: 'Reabiertos', autoCerrados: 'Se cerraron solos', sinRepuestos: 'Sin registrar si hubo repuestos',
  conRepuestos: 'Con repuestos', noRepuestos: 'Sin repuestos', operador: 'Terminados por', estado: 'Abiertos', prioridad: 'Abiertos', unidad: 'Abiertos', categoria: 'Abiertos', antiguedad: 'Abiertos hace',
  ubicacion: 'Reportados en', categoriaReportados: 'Reportados', serieReportados: 'Reportados', serieCerrados: 'Cerrados', costo: 'Con costo', costoMes: 'Con costo', costoUnidad: 'Con costo', costoCategoria: 'Con costo',
};
export function pendientesDe({ reportes, desde, hasta, ahora = Date.now(), grupo, clave = null, agrupacion }) {
  const D = inicioDia(desde), H = finDia(hasta);
  const enRango = (v) => v != null && ms(v) >= D && ms(v) < H;
  const es = (v) => String(v) === String(clave);
  const pend = (r) => PENDIENTES.includes(r.estado);
  const creado = (r) => enRango(r.creado), cerrado = (r) => r.estado === 'verificado' && enRango(r.verificadoEn);
  const resuelto = (r) => creado(r) && r.terminadoEn != null;
  const deClave = (r) => clave == null || es(r.prioridad);
  const conPlata = (r) => Number(r.costo) > 0;
  const conCosto = (r) => enRango(r.terminadoEn) && conPlata(r);
  const ag = agrupacion || agrupacionPara(desde, hasta);
  const reglas = {
    abiertos: pend, porVerificar: (r) => r.estado === 'terminado',
    vencidos: (r) => pend(r) && tiempoPropio(r, ahora) / HORA > Number(r.horasObjetivo),
    cerradosMes: (r) => r.estado === 'verificado' && r.verificadoEn && fechaBogota(r.verificadoEn).slice(0, 7) === fechaBogota(ahora).slice(0, 7),
    reportados: creado, cerrados: cerrado, solucion: resuelto,
    cumplidos: (r) => resuelto(r) && deClave(r) && cumplio(r) === true, incumplidos: (r) => resuelto(r) && deClave(r) && cumplio(r) !== true,
    reabiertos: (r) => creado(r) && Number(r.vecesReabierto) > 0,
    autoCerrados: (r) => cerrado(r) && r.verificacionAuto,
    sinRepuestos: (r) => enRango(r.terminadoEn) && r.usoRepuestos == null && !conPlata(r),
    conRepuestos: (r) => enRango(r.terminadoEn) && (r.usoRepuestos === true || conPlata(r)),
    noRepuestos: (r) => enRango(r.terminadoEn) && r.usoRepuestos === false && !conPlata(r),
    operador: (r) => r.responsableId && es(r.responsableId) && enRango(r.terminadoEn),
    estado: (r) => pend(r) && es(r.estado), prioridad: (r) => pend(r) && es(r.prioridad), unidad: (r) => pend(r) && es(r.unidadId), categoria: (r) => pend(r) && es(r.categoriaId),
    antiguedad: (r) => pend(r) && RANGOS_ANTIGUEDAD.find((g) => Math.floor((ahora - ms(r.creado)) / DIA) <= g.hasta).clave === clave,
    ubicacion: (r) => creado(r) && es(r.ubicacionId), categoriaReportados: (r) => creado(r) && es(r.categoriaId),
    serieReportados: (r) => creado(r) && claveDe(fechaBogota(r.creado), ag) === clave, serieCerrados: (r) => cerrado(r) && claveDe(fechaBogota(r.verificadoEn), ag) === clave,
    costo: conCosto, costoMes: (r) => conCosto(r) && fechaBogota(r.terminadoEn).slice(0, 7) === clave,
    costoUnidad: (r) => conCosto(r) && es(r.unidadId), costoCategoria: (r) => conCosto(r) && es(r.categoriaId),
  };
  const regla = Object.hasOwn(reglas, grupo) ? reglas[grupo] : null;
  return regla ? reportes.filter((r) => r.estado !== 'anulado' && regla(r)).sort((a, b) => ms(b.creado) - ms(a.creado)) : null;
}

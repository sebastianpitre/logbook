// Cronograma anual de mantenimientos: fechas de cada plan, nombre de cada tarea, estado (vencida), avance y cumplimiento.
// Lógica pura: la usan el servidor y la web (@logica). Fechas como texto AAAA-MM-DD (hora de Bogotá).
import { sumarDias, sumarMeses, MESES, esFechaValida, fechaBogota, lunesDe } from './fechas.js';

export const FRECUENCIAS = ['diaria', 'semanal', 'mensual', 'bimestral', 'trimestral', 'semestral', 'anual', 'dias', 'manual'];
export const NOMBRE_FRECUENCIA = {
  diaria: 'Diaria', semanal: 'Semanal', mensual: 'Mensual', bimestral: 'Bimestral', trimestral: 'Trimestral', semestral: 'Semestral',
  anual: 'Anual', dias: 'Cada N días', manual: 'Fechas escritas a mano',
};
const MESES_DE = { mensual: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };
const PERIODO = { bimestral: 'Bimestre', trimestral: 'Trimestre', semestral: 'Semestre' };

export const ESTADOS_TAREA = ['programada', 'en_ejecucion', 'terminada', 'verificada', 'cancelada'];
export const NOMBRE_ESTADO_TAREA = { programada: 'Programada', en_ejecucion: 'En ejecución', terminada: 'Terminada', verificada: 'Verificada', vencida: 'Vencida', cancelada: 'Cancelada' };
export const RESULTADOS = ['realizado', 'observacion', 'no_realizado'];
export const NOMBRE_RESULTADO = { realizado: 'Realizado', observacion: 'Realizado con observación', no_realizado: 'No realizado' };
export const MOTIVOS_NO_REALIZADO = ['Habitación ocupada', 'Falta repuesto', 'Equipo dañado', 'Sin acceso', 'Otro'];
export const RESPUESTAS_ACTIVIDAD = ['si', 'no', 'na'];
export const NOMBRE_RESPUESTA = { si: 'Sí', no: 'No', na: 'No aplica' };

/** Fechas del año `anio` para un plan. plan: { frecuencia, inicio (AAAA-MM-DD), cadaDias, fechasManual: ['MM-DD' o 'AAAA-MM-DD'] } */
export function fechasDelAnio(plan, anio) {
  const desde = `${anio}-01-01`, hasta = `${anio}-12-31`;
  const enAnio = (f) => f >= desde && f <= hasta;
  if (plan.frecuencia === 'manual') {
    const l = (plan.fechasManual || []).map((x) => (/^\d{2}-\d{2}$/.test(x) ? `${anio}-${x}` : x)).filter((f) => esFechaValida(f) && enAnio(f));
    return [...new Set(l)].sort();
  }
  const inicio = esFechaValida(plan.inicio) ? plan.inicio : desde;
  if (inicio > hasta) return [];
  const out = [];
  const meses = MESES_DE[plan.frecuencia];
  if (meses) {
    // Se cuenta siempre desde la fecha de inicio (el día del mes se conserva: 31 → 30 o 28 según el mes)
    for (let k = 0; k < 400; k++) {
      const f = sumarMeses(inicio, k * meses);
      if (f > hasta) break;
      if (enAnio(f)) out.push(f);
    }
    return out;
  }
  const paso = plan.frecuencia === 'diaria' ? 1 : plan.frecuencia === 'semanal' ? 7 : Math.max(1, Number(plan.cadaDias) || 1);
  // Primer múltiplo del paso dentro del año
  let f = inicio;
  if (f < desde) {
    const dias = Math.round((Date.parse(`${desde}T12:00:00Z`) - Date.parse(`${inicio}T12:00:00Z`)) / 864e5);
    f = sumarDias(inicio, Math.ceil(dias / paso) * paso);
  }
  for (; f <= hasta && out.length < 400; f = sumarDias(f, paso)) out.push(f);
  return out;
}

/** ¿Hay que generar ya el año siguiente? Desde el 1 de noviembre. */
export const generarSiguiente = (hoy) => hoy.slice(5) >= '11-01';

/** Semana del año (ISO) de una fecha. */
export function semanaDelAnio(f) {
  const d = new Date(`${f}T12:00:00Z`);
  const dia = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dia + 3);
  const primero = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - primero) / 864e5 - 3 + ((primero.getUTCDay() + 6) % 7)) / 7);
}

/** Etiqueta del periodo para el nombre de la tarea: «Trimestre 1», «Marzo», «Semana 12», «15/02». `n`: posición en el año (1…). */
export function etiquetaPeriodo(frecuencia, fecha, n) {
  if (PERIODO[frecuencia]) return `${PERIODO[frecuencia]} ${n}`;
  if (frecuencia === 'mensual') { const m = MESES[Number(fecha.slice(5, 7)) - 1]; return m[0].toUpperCase() + m.slice(1); }
  if (frecuencia === 'anual') return fecha.slice(0, 4);
  if (frecuencia === 'semanal') return `Semana ${semanaDelAnio(fecha)}`;
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/** Nombre de la tarea: «Aires – Trimestre 1 – Aladdin». */
export const nombreTarea = (nombrePlan, frecuencia, unidad, fecha, n) => `${nombrePlan} – ${etiquetaPeriodo(frecuencia, fecha, n)} – ${unidad}`;

/** Último día para terminarla: fecha + duración − 1. */
export const fechaLimite = (t) => sumarDias(t.fecha, Math.max(1, Number(t.duracionDias) || 1) - 1);

/** Estado que se muestra: «vencida» si pasó la fecha límite sin terminarse. */
export function estadoTarea(t, hoy) {
  if (['programada', 'en_ejecucion'].includes(t.estado) && fechaLimite(t) < hoy) return 'vencida';
  return t.estado;
}

/** ¿Ya se muestra en el tablero? X días antes de la fecha. */
export const visibleDesde = (t) => sumarDias(t.fecha, -Math.max(0, Number(t.diasAviso) || 0));

/** Días que faltan (negativo si ya pasó). */
export const diasHasta = (f, hoy) => Math.round((Date.parse(`${f}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 864e5);

/**
 * Cumplimiento del cronograma: tareas terminadas a tiempo / tareas programadas con fecha límite hasta hoy
 * (las que aún no se vencen no cuentan). Las canceladas no cuentan.
 */
export function cumplimientoCronograma(tareas, hoy) {
  const vencibles = tareas.filter((t) => t.estado !== 'cancelada' && fechaLimite(t) < hoy);
  const dia = (t) => t.terminadaDia || (t.terminadaEn ? fechaBogota(t.terminadaEn) : null);
  const aTiempo = vencibles.filter((t) => ['terminada', 'verificada'].includes(t.estado) && dia(t) && dia(t) <= fechaLimite(t));
  // Las terminadas antes de su fecha límite también suman aunque la fecha límite no haya llegado
  const adelantadas = tareas.filter((t) => t.estado !== 'cancelada' && fechaLimite(t) >= hoy && ['terminada', 'verificada'].includes(t.estado));
  const total = vencibles.length + adelantadas.length;
  const bien = aTiempo.length + adelantadas.length;
  return { total, aTiempo: bien, pct: total ? Math.round((1000 * bien) / total) / 10 : null };
}

/** Avance de una tarea: activos atendidos (con resultado) de los incluidos. */
export const avanceTarea = (marcados, total) => ({ marcados, total, pct: total ? Math.round((100 * marcados) / total) : 0 });

/**
 * Valida el registro de un activo dentro de la tarea.
 * reg: { resultado, motivo, actividades: {clave: si|no|na}, mediciones: {clave: valor} }
 * plan: { actividades: [{clave, texto}], mediciones: [{clave, nombre, unidad, obligatoria}], fotos }
 * Devuelve null si está bien o el error en texto.
 */
export function validarRegistro(reg, plan, { fotosAntes = 0, fotosDespues = 0 } = {}) {
  if (!RESULTADOS.includes(reg.resultado)) return 'Elija el resultado.';
  if (reg.resultado === 'no_realizado') {
    if (!String(reg.motivo || '').trim()) return 'Escriba por qué no se realizó.';
    return null;
  }
  for (const a of plan.actividades || []) {
    const v = reg.actividades?.[a.clave];
    if (!RESPUESTAS_ACTIVIDAD.includes(v)) return `Marque «${a.texto}».`;
  }
  for (const m of plan.mediciones || []) {
    const v = reg.mediciones?.[m.clave];
    if (m.obligatoria && (v == null || v === '')) return `Escriba la medición «${m.nombre}».`;
    if (v != null && v !== '' && Number.isNaN(Number(String(v).replace(',', '.')))) return `«${m.nombre}» debe ser un número.`;
  }
  if (reg.resultado === 'observacion' && !String(reg.observaciones || '').trim()) return 'Escriba la observación.';
  if (plan.fotos === 'obligatorias' && (fotosAntes < 1 || fotosDespues < 1)) return 'Este plan pide foto de antes y de después.';
  return null;
}

/** Plantillas iniciales de formato (sección 4.3). Las referencias son orientativas: la empresa debe confirmarlas. */
const act = (...l) => l.map((texto, i) => ({ clave: `a${i + 1}`, texto }));
const med = (clave, nombre, unidad, obligatoria = false) => ({ clave, nombre, unidad, obligatoria });
export const PLANTILLAS_INICIALES = [
  { nombre: 'Aire acondicionado', codigo: 'FMT-MTO-AA-01', clase: 'AA', referencia: 'Técnico con certificación en buenas prácticas de refrigeración. Reglamentos sobre refrigerantes vigentes.',
    actividades: act('Lavado de filtros', 'Limpieza de evaporador', 'Limpieza de condensador', 'Revisión de drenaje', 'Revisión del control remoto'),
    mediciones: [med('presion', 'Presión del refrigerante', 'psi'), med('amperaje', 'Amperaje', 'A'), med('voltaje', 'Voltaje', 'V'), med('temp_salida', 'Temperatura de salida', '°C')],
    campos: [{ clave: 'refrigerante_recarga', nombre: 'Refrigerante recargado (tipo y cantidad)', tipo: 'texto' }] },
  { nombre: 'Lavado y desinfección de tanques', codigo: 'FMT-MTO-TA-01', clase: 'TA', referencia: 'Decreto 1575 de 2007: lavado y desinfección mínimo cada 6 meses.', certificado: true,
    actividades: act('Vaciado del tanque', 'Lavado de paredes y fondo', 'Desinfección', 'Enjuague', 'Llenado'),
    mediciones: [med('volumen', 'Volumen del tanque', 'L'), med('concentracion', 'Concentración del desinfectante', 'ppm'), med('contacto', 'Tiempo de contacto', 'min')],
    campos: [{ clave: 'producto', nombre: 'Producto desinfectante', tipo: 'texto' }, { clave: 'empresa', nombre: 'Empresa ejecutora', tipo: 'texto' }] },
  { nombre: 'Extintores', codigo: 'FMT-MTO-EX-01', clase: 'EX', referencia: 'NTC 2885.',
    actividades: act('Revisión del sello', 'Revisión del manómetro', 'Revisión de manguera y boquilla', 'Señalización visible', 'Recarga (si aplica)', 'Prueba hidrostática (si aplica)'),
    mediciones: [med('presion', 'Presión', 'psi')],
    campos: [{ clave: 'fecha_recarga', nombre: 'Fecha de recarga', tipo: 'fecha' }, { clave: 'proxima_recarga', nombre: 'Próxima recarga', tipo: 'fecha' }] },
  { nombre: 'Planta eléctrica', codigo: 'FMT-MTO-PE-01', clase: 'PE', referencia: 'Manual del fabricante.',
    actividades: act('Nivel de aceite', 'Nivel de refrigerante', 'Estado de la batería', 'Prueba con carga', 'Nivel de combustible'),
    mediciones: [med('horas', 'Horas de uso', 'h', true), med('voltaje', 'Voltaje de salida', 'V')], campos: [] },
  { nombre: 'Motobombas', codigo: 'FMT-MTO-MB-01', clase: 'MB', referencia: 'Manual del fabricante.',
    actividades: act('Revisión de ruido y vibración', 'Revisión de sellos', 'Revisión del tablero de control', 'Limpieza'),
    mediciones: [med('presion', 'Presión', 'psi'), med('amperaje', 'Amperaje', 'A')], campos: [] },
  { nombre: 'Jacuzzi y sauna', codigo: 'FMT-MTO-JC-01', clase: 'JC', referencia: 'Requisitos sanitarios locales.',
    actividades: act('Limpieza de tuberías', 'Desinfección', 'Revisión de la bomba', 'Revisión del calentador', 'Revisión de la resistencia'),
    mediciones: [med('temperatura', 'Temperatura del agua', '°C')], campos: [] },
  { nombre: 'Colchones y muebles', codigo: 'FMT-MTO-CO-01', clase: 'CO', referencia: 'Política interna.',
    actividades: act('Rotación o volteo', 'Limpieza o desinfección', 'Revisión de manchas o daños', 'Cambio de protector'),
    mediciones: [], campos: [{ clave: 'estado', nombre: 'Estado', tipo: 'lista', opciones: ['Bueno', 'Regular', 'Malo'] }] },
];

/** §9.1 En qué grupo de la lista va una tarea por hacer. */
export const GRUPOS_LISTA = [['vencidas', 'Vencidas'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['despues', 'Después']];
export function grupoLista(t, hoy) {
  if (t.estadoVisible === 'vencida') return 'vencidas';
  if (t.fecha <= sumarDias(lunesDe(hoy), 6)) return 'semana';
  return t.fecha.slice(0, 7) === hoy.slice(0, 7) ? 'mes' : 'despues';
}

/** §9.2 Resumen de un motel. Los próximos 30 días se cuentan de corrido, aunque pasen al año siguiente (§9.3). */
export function resumenLista(tareas, hoy) {
  const abiertas = tareas.filter((t) => t.estadoVisible !== 'vencida');
  const proximas = abiertas.filter((t) => t.fecha <= sumarDias(hoy, 30));
  return {
    vencidas: tareas.length - abiertas.length,
    delMes: abiertas.filter((t) => t.fecha.slice(0, 7) === hoy.slice(0, 7)).length,
    proxima: abiertas.map((t) => t.fecha).filter((f) => f >= hoy).sort()[0] || null,
    proximos: proximas.length, activosProximos: proximas.reduce((n, t) => n + Math.max(0, (t.total || 0) - (t.marcados || 0)), 0),
  };
}

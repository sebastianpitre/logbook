// Flujo de estados de un pendiente: qué acción se puede hacer, desde qué estado, quién y con qué datos.
// El servidor rechaza todo lo que no esté aquí; la web lo usa para mostrar solo los botones válidos.
import { ABIERTOS, MINUTOS_INICIO_DUDOSO, PENDIENTES, PRIORIDAD_FUERA_DE_SERVICIO } from './constantes.js';
import { tiene } from './permisos.js';

export const ACCIONES = {
  asignar: { nombre: 'Asignar', de: PENDIENTES, permiso: 'pendientes.asignar' },
  tomar: { nombre: 'Tomar', de: ['reportado'], permiso: 'pendientes.tomar' },
  iniciar: { nombre: 'Iniciar', de: ['reportado', 'asignado'], permiso: 'pendientes.trabajar' },
  esperar: { nombre: 'En espera', de: ['asignado', 'en_proceso', 'reabierto'], permiso: 'pendientes.trabajar' },
  reanudar: { nombre: 'Reanudar', de: ['en_espera'], permiso: 'pendientes.trabajar' },
  terminar: { nombre: 'Terminar', de: ['asignado', 'en_proceso', 'en_espera', 'reabierto'], permiso: 'pendientes.trabajar' },
  devolver: { nombre: 'Devolver a disponibles', de: ['asignado', 'en_proceso', 'en_espera', 'reabierto'], permiso: 'pendientes.trabajar' },
  verificar: { nombre: 'Verificar', de: ['terminado'], permiso: 'pendientes.verificar' },
  reabrir: { nombre: 'Reabrir', de: ['terminado', 'verificado'], permiso: 'pendientes.reabrir' },
  anular: { nombre: 'Anular', de: ABIERTOS, permiso: 'pendientes.anular' },
  prioridad: { nombre: 'Cambiar urgencia', de: PENDIENTES, permiso: 'pendientes.prioridad' },
  comentar: { nombre: 'Comentar', de: null, permiso: 'pendientes.comentar' },
};

/** Acciones que un operador solo puede hacer si el pendiente es suyo. */
const SOLO_RESPONSABLE = ['esperar', 'reanudar', 'terminar', 'devolver'];

/** El usuario es quien tiene el trabajo a cargo o quien lo terminó. */
export const esSuTrabajo = (reporte, usuario) => !!usuario && [reporte.responsableId, reporte.terminadoPorId].includes(usuario.id);

/** §6.3 ¿Hay que preguntar a qué hora empezó? (terminó menos de 5 minutos después de iniciar, o nunca lo inició). */
export function inicioDudoso(reporte, ahora = Date.now()) {
  if (reporte.inicioDeclarado) return false;
  return !reporte.iniciadoEn || ahora - new Date(reporte.iniciadoEn).getTime() < MINUTOS_INICIO_DUDOSO * 60000;
}

/**
 * ¿Puede `usuario` ({id, rol}) hacer `accion` sobre `reporte` ({estado, responsableId})?
 * Devuelve null si puede, o el motivo en texto si no.
 */
export function motivoNoPuede(accion, reporte, usuario) {
  const a = ACCIONES[accion];
  if (!a) return 'Acción desconocida.';
  // §6.1 Nadie verifica su propio trabajo; en cambio, quien reportó sí puede decir si quedó bien
  const revisa = ['verificar', 'reabrir'].includes(accion) && reporte.estado === 'terminado';
  if (accion === 'verificar' && esSuTrabajo(reporte, usuario)) return 'Nadie verifica su propio trabajo: lo revisa quien reportó, Recepción o el Administrador del motel.';
  const esReportante = revisa && !!usuario && reporte.reportadoPorId === usuario.id && !esSuTrabajo(reporte, usuario) && tiene(usuario, 'pendientes.reportar')
    && !tiene(String(usuario.rol), a.permiso); // si su rol lo trae de fábrica y no lo tiene, es porque se lo quitaron: se respeta
  if (!usuario || !(tiene(usuario, a.permiso) || esReportante)) return 'No tiene permiso para esta acción.';
  if (a.de && !a.de.includes(reporte.estado)) return `No se puede «${a.nombre.toLowerCase()}» un pendiente en estado ${reporte.estado.replace('_', ' ')}.`;
  if (accion === 'devolver' && !reporte.responsableId) return 'Este pendiente no lo tiene nadie.';
  // Quien no asigna (técnico) solo trabaja lo suyo o lo que nadie tiene
  if (!tiene(usuario, 'pendientes.asignar')) {
    const esSuyo = reporte.responsableId === usuario.id;
    if (SOLO_RESPONSABLE.includes(accion) && !esSuyo) return 'Este pendiente está asignado a otra persona.';
    if (accion === 'iniciar' && reporte.estado === 'asignado' && !esSuyo) return 'Este pendiente está asignado a otra persona.';
  }
  // Recepción solo reabre lo que acaba de terminarse (cuando al verificar ve que no quedó bien)
  if (accion === 'reabrir' && !tiene(usuario, 'pendientes.asignar') && !tiene(usuario, 'pendientes.anular') && reporte.estado !== 'terminado') return 'Recepción solo puede reabrir un pendiente terminado que aún no se ha verificado.';
  return null;
}

/** §17.2 La acción que sigue: una sola por pendiente, la del botón fijo de abajo. Las demás van en «⋯». */
const ORDEN_PRINCIPAL = ['verificar', 'iniciar', 'terminar', 'reanudar', 'tomar', 'asignar', 'reabrir'];
export function accionPrincipal(reporte, acciones) {
  const orden = reporte.estado === 'en_espera' ? ['reanudar', 'terminar'] : ORDEN_PRINCIPAL;
  return orden.find((a) => acciones.includes(a)) || null;
}

/**
 * El botón de la tarjeta en el Tablero, según el estado: Tomar, Iniciar, Reanudar o Terminar. Si el trabajo lo tiene otra
 * persona no hay botón (va su nombre). Quien asigna pero no hace el trabajo (Gerencia) ve Asignar en lo que nadie tiene.
 */
export function accionTarjeta(reporte, usuario) {
  if (reporte.responsableId && reporte.responsableId !== usuario?.id) return null;
  const puedeHacer = accionesDisponibles(reporte, usuario);
  if (puedeHacer.includes('tomar')) return 'tomar';
  return accionPrincipal(reporte, puedeHacer.filter((a) => ['iniciar', 'reanudar', 'terminar'].includes(a)))
    || (!reporte.responsableId && puedeHacer.includes('asignar') ? 'asignar' : null);
}

export const puede = (accion, reporte, usuario) => motivoNoPuede(accion, reporte, usuario) === null;

/** Acciones disponibles (en orden de importancia para los botones). */
export function accionesDisponibles(reporte, usuario) {
  return Object.keys(ACCIONES).filter((a) => a !== 'comentar' && puede(a, reporte, usuario));
}

/** Estado al que lleva la acción. */
export function siguienteEstado(accion, estado) {
  switch (accion) {
    case 'asignar': return ['reportado', 'asignado'].includes(estado) ? 'asignado' : estado;
    case 'tomar': return 'asignado';
    case 'iniciar': return 'en_proceso';
    case 'esperar': return 'en_espera';
    case 'reanudar': return 'en_proceso';
    case 'terminar': return 'terminado';
    case 'verificar': return 'verificado';
    case 'reabrir': return 'reabierto';
    case 'anular': return 'anulado';
    case 'devolver': return 'reportado';
    default: return estado;
  }
}

const texto = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Valida la acción completa: permiso, estado y datos obligatorios.
 * `datos`: { responsableId, motivo, quien, proveedorId, compromiso, comentario, nota, fotos, prioridad }.
 * `reporte.fueraDeServicio`: la habitación sigue bloqueada por este pendiente.
 * Devuelve { error } o { estado, responsableId }.
 */
export function validarAccion(accion, reporte, usuario, datos = {}) {
  const motivo = motivoNoPuede(accion, reporte, usuario);
  if (motivo) return { error: motivo };
  let responsableId = reporte.responsableId ?? null;
  switch (accion) {
    case 'asignar':
      if (!datos.responsableId) return { error: 'Elija a quién se asigna.' };
      responsableId = Number(datos.responsableId);
      break;
    case 'tomar':
      responsableId = usuario.id;
      break;
    case 'iniciar':
      if (!responsableId) responsableId = usuario.id;
      break;
    case 'esperar':
      // §5.6 Por repuesto: hay que decir cuál (del inventario o escrito); el motivo y a quién se espera salen de ahí
      if (datos.repuesto && !datos.repuesto.repuestoId && texto(datos.repuesto.descripcion).length < 2) return { error: 'Elija el repuesto o escriba cuál falta.' };
      if (!datos.repuesto && !texto(datos.motivo)) return { error: 'Escriba el motivo de la espera.' };
      // Quién: un proveedor del directorio o un texto (gerencia, un repuesto pedido a…)
      if (!datos.repuesto && !datos.proveedorId && !texto(datos.quien)) return { error: 'Indique de quién se espera (proveedor o persona).' };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(datos.compromiso || ''))) return { error: 'Escriba la fecha de compromiso.' };
      break;
    case 'terminar':
      if (!texto(datos.nota)) return { error: 'Escriba una nota de lo que se hizo.' };
      if (!Array.isArray(datos.fotos) || datos.fotos.length < 1) return { error: 'Agregue al menos una foto del trabajo terminado.' };
      if (datos.fotos.length > 3) return { error: 'Máximo 3 fotos.' };
      if (!responsableId) responsableId = usuario.id;
      break;
    case 'reabrir':
      // «Sigue dañado» (al revisar lo terminado) pide foto y motivo; reabrir algo ya cerrado pide escribir el motivo
      if (reporte.estado === 'terminado') {
        if (!datos.fotos?.length) return { error: 'Tome una foto de cómo está el daño.' };
        if (!texto(datos.comentario)) return { error: 'Escriba qué sigue dañado.' };
      } else if (!texto(datos.comentario)) return { error: 'Escriba por qué se reabre.' };
      break;
    case 'devolver':
      if (!texto(datos.motivo)) return { error: 'Escriba por qué lo devuelve.' };
      responsableId = null;
      break;
    case 'anular':
      if (!texto(datos.motivo)) return { error: 'Escriba el motivo de la anulación.' };
      break;
    case 'prioridad':
      if (!datos.prioridad) return { error: 'Elija la nueva urgencia.' };
      if (datos.prioridad === reporte.prioridad) return { error: 'El pendiente ya tiene esa urgencia.' };
      if (reporte.fueraDeServicio && datos.prioridad !== PRIORIDAD_FUERA_DE_SERVICIO && texto(datos.comentario).length < 5) {
        return { error: 'La habitación está fuera de servicio: escriba por qué se baja la urgencia.' };
      }
      break;
    case 'comentar':
      if (!texto(datos.comentario) && !(datos.fotos?.length)) return { error: 'Escriba un comentario o agregue una foto.' };
      break;
    default:
  }
  return { estado: siguienteEstado(accion, reporte.estado), responsableId };
}

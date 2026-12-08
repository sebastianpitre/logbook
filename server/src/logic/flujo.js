// Flujo de estados de un pendiente: qué acción se puede hacer, desde qué estado, quién y con qué datos.
// El servidor rechaza todo lo que no esté aquí; la web lo usa para mostrar solo los botones válidos.
import { ABIERTOS, PENDIENTES, PRIORIDAD_FUERA_DE_SERVICIO } from './constantes.js';
import { tiene } from './permisos.js';

export const ACCIONES = {
  asignar: { nombre: 'Asignar', de: PENDIENTES, permiso: 'pendientes.asignar' },
  tomar: { nombre: 'Tomar', de: ['reportado'], permiso: 'pendientes.tomar' },
  iniciar: { nombre: 'Iniciar', de: ['reportado', 'asignado'], permiso: 'pendientes.trabajar' },
  esperar: { nombre: 'En espera', de: ['asignado', 'en_proceso', 'reabierto'], permiso: 'pendientes.trabajar' },
  reanudar: { nombre: 'Reanudar', de: ['en_espera'], permiso: 'pendientes.trabajar' },
  terminar: { nombre: 'Terminar', de: ['asignado', 'en_proceso', 'reabierto'], permiso: 'pendientes.trabajar' },
  verificar: { nombre: 'Verificar', de: ['terminado'], permiso: 'pendientes.verificar' },
  reabrir: { nombre: 'Reabrir', de: ['terminado', 'verificado'], permiso: 'pendientes.reabrir' },
  anular: { nombre: 'Anular', de: ABIERTOS, permiso: 'pendientes.anular' },
  prioridad: { nombre: 'Cambiar prioridad', de: PENDIENTES, permiso: 'pendientes.prioridad' },
  comentar: { nombre: 'Comentar', de: null, permiso: 'pendientes.comentar' },
};

/** Acciones que un operador solo puede hacer si el pendiente es suyo. */
const SOLO_RESPONSABLE = ['esperar', 'reanudar', 'terminar'];

/**
 * ¿Puede `usuario` ({id, rol}) hacer `accion` sobre `reporte` ({estado, responsableId})?
 * Devuelve null si puede, o el motivo en texto si no.
 */
export function motivoNoPuede(accion, reporte, usuario) {
  const a = ACCIONES[accion];
  if (!a) return 'Acción desconocida.';
  if (!usuario || !tiene(usuario, a.permiso)) return 'No tiene permiso para esta acción.';
  if (a.de && !a.de.includes(reporte.estado)) return `No se puede «${a.nombre.toLowerCase()}» un pendiente en estado ${reporte.estado.replace('_', ' ')}.`;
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
      if (!texto(datos.motivo)) return { error: 'Escriba el motivo de la espera.' };
      // Quién: un proveedor del directorio o un texto (gerencia, un repuesto pedido a…)
      if (!datos.proveedorId && !texto(datos.quien)) return { error: 'Indique de quién se espera (proveedor o persona).' };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(datos.compromiso || ''))) return { error: 'Escriba la fecha de compromiso.' };
      break;
    case 'terminar':
      if (!texto(datos.nota)) return { error: 'Escriba una nota de lo que se hizo.' };
      if (!Array.isArray(datos.fotos) || datos.fotos.length < 1) return { error: 'Agregue al menos una foto del trabajo terminado.' };
      if (datos.fotos.length > 3) return { error: 'Máximo 3 fotos.' };
      if (!responsableId) responsableId = usuario.id;
      break;
    case 'reabrir':
      if (!texto(datos.comentario)) return { error: 'Escriba por qué se reabre.' };
      break;
    case 'anular':
      if (!texto(datos.motivo)) return { error: 'Escriba el motivo de la anulación.' };
      break;
    case 'prioridad':
      if (!datos.prioridad) return { error: 'Elija la nueva prioridad.' };
      if (datos.prioridad === reporte.prioridad) return { error: 'El pendiente ya tiene esa prioridad.' };
      if (reporte.fueraDeServicio && datos.prioridad !== PRIORIDAD_FUERA_DE_SERVICIO && texto(datos.comentario).length < 5) {
        return { error: 'La habitación está fuera de servicio: escriba por qué se baja la prioridad.' };
      }
      break;
    case 'comentar':
      if (!texto(datos.comentario) && !(datos.fotos?.length)) return { error: 'Escriba un comentario o agregue una foto.' };
      break;
    default:
  }
  return { estado: siguienteEstado(accion, reporte.estado), responsableId };
}

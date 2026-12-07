// Permisos por rol (qué secciones ve cada uno). La unidad de cada dato se valida aparte en el servidor.

/**
 * Roles que puede crear (y editar) cada rol. Solo gerencia administra usuarios; el jefe de mantenimiento
 * también, si gerencia lo habilita en Ajustes (nunca crea gerencia ni otros jefes). No hay auto-registro.
 */
export function rolesQuePuedeCrear(rol, ajustes = {}) {
  if (rol === 'gerencia') return ['gerencia', 'jefe', 'operador', 'admin', 'recepcion'];
  if (rol === 'jefe' && ajustes.jefeGestionaUsuarios) return ['operador', 'admin', 'recepcion'];
  return [];
}

export const P = {
  informes: (rol) => ['gerencia', 'jefe', 'admin'].includes(rol),
  unidades: (rol) => rol === 'gerencia',
  catalogos: (rol) => rol === 'gerencia', // categorías, tiempos objetivo, ajustes, importación
  ubicaciones: (rol) => ['gerencia', 'jefe'].includes(rol),
  usuarios: (rol, ajustes = {}) => rol === 'gerencia' || (rol === 'jefe' && !!ajustes.jefeGestionaUsuarios),
  proveedores: (rol) => ['gerencia', 'jefe'].includes(rol),
  auditoria: (rol) => rol === 'gerencia',
  preventivo: (rol) => ['gerencia', 'jefe'].includes(rol),
  equipos: (rol) => ['gerencia', 'jefe', 'operador', 'admin'].includes(rol),
  editarEquipos: (rol) => ['gerencia', 'jefe'].includes(rol),
  chequeo: () => true,
  editarChequeo: (rol) => ['gerencia', 'jefe'].includes(rol),
  materiales: (rol) => ['gerencia', 'jefe', 'operador'].includes(rol),
  misTareas: (rol) => ['operador', 'jefe'].includes(rol),
  qr: (rol) => ['gerencia', 'jefe', 'admin'].includes(rol),
  /** Elegir la unidad al reportar (los demás reportan en la suya). */
  elegirUnidad: (rol) => ['gerencia', 'jefe'].includes(rol),
};

/** ¿El usuario ({todas, unidades}) ve la unidad? */
export const veUnidad = (u, unidadId) => !!u && (u.todas || (u.unidades || []).includes(Number(unidadId)));

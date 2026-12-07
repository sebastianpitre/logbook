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
  /** Inventario de repuestos: lo administran gerencia y el jefe; el operador lo consulta al registrar materiales. */
  repuestos: (rol) => ['gerencia', 'jefe'].includes(rol),
  /** Tarifas por hora para calcular la venta perdida por habitaciones bloqueadas. */
  tarifas: (rol) => rol === 'gerencia',
  auditoria: (rol) => rol === 'gerencia',
  preventivo: (rol) => ['gerencia', 'jefe'].includes(rol),
  /** Lista de activos en el menú. Recepción solo los ve al escanear un QR o al reportar. */
  activos: (rol) => ['gerencia', 'jefe', 'operador', 'admin'].includes(rol),
  /** Hoja de vida completa (compra, valores, documentos, historial). Recepción y administración ven los datos básicos. */
  hojaActivo: (rol) => ['gerencia', 'jefe', 'operador'].includes(rol),
  editarActivos: (rol) => ['gerencia', 'jefe'].includes(rol),
  /** Trasladar, cambiar estado, registrar mantenimientos y subir documentos. */
  operarActivos: (rol) => ['gerencia', 'jefe', 'operador'].includes(rol),
  bajaActivos: (rol) => ['gerencia', 'jefe'].includes(rol),
  clasesActivo: (rol) => rol === 'gerencia',
  /** Cronograma anual: lo ven gerencia, jefe, operadores y administración (cada uno sus unidades). */
  cronograma: (rol) => ['gerencia', 'jefe', 'operador', 'admin'].includes(rol),
  planes: (rol) => ['gerencia', 'jefe'].includes(rol),
  plantillas: (rol) => rol === 'gerencia',
  ejecutarTareas: (rol) => ['gerencia', 'jefe', 'operador'].includes(rol),
  verificarTareas: (rol) => ['gerencia', 'jefe'].includes(rol),
  moverTareas: (rol) => ['gerencia', 'jefe'].includes(rol),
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

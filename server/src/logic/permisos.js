// Permisos de Logbook (sección 9 del documento de mejoras).
// Cada acción es un permiso con nombre propio. Un rol es una plantilla de permisos que el Superadministrador edita;
// a un usuario puntual se le pueden dar o quitar permisos sin cambiar su rol. La administración del sistema
// (usuarios, roles, permisos, empresa, unidades, catálogos, ajustes y auditoría) es solo del Superadministrador y nunca se delega.
// Lo usan el servidor (que valida cada permiso) y la web (que solo muestra lo permitido).

export const SUPERADMIN = 'superadmin';

/** Catálogo de permisos en el orden de la tabla 9.3. `delegable`: catálogos que el Superadministrador puede delegar. */
export const PERMISOS = [
  { clave: 'pendientes.ver', modulo: 'Pendientes', nombre: 'Ver tablero y pendientes' },
  { clave: 'pendientes.reportar', modulo: 'Pendientes', nombre: 'Reportar daño' },
  { clave: 'pendientes.fueraServicio', modulo: 'Pendientes', nombre: 'Marcar habitación fuera de servicio' },
  { clave: 'pendientes.asignar', modulo: 'Pendientes', nombre: 'Asignar responsable' },
  { clave: 'pendientes.tomar', modulo: 'Pendientes', nombre: 'Tomar un pendiente sin asignar' },
  { clave: 'pendientes.prioridad', modulo: 'Pendientes', nombre: 'Cambiar prioridad' },
  { clave: 'pendientes.trabajar', modulo: 'Pendientes', nombre: 'Iniciar, poner en espera y terminar' },
  { clave: 'pendientes.costos', modulo: 'Pendientes', nombre: 'Registrar materiales y costos' },
  { clave: 'pendientes.verificar', modulo: 'Pendientes', nombre: 'Verificar' },
  { clave: 'pendientes.reabrir', modulo: 'Pendientes', nombre: 'Reabrir' },
  { clave: 'pendientes.anular', modulo: 'Pendientes', nombre: 'Anular' },
  { clave: 'pendientes.comentar', modulo: 'Pendientes', nombre: 'Comentar' },
  { clave: 'cronograma.ver', modulo: 'Cronograma', nombre: 'Ver cronograma' },
  { clave: 'cronograma.planesCrear', modulo: 'Cronograma', nombre: 'Crear planes' },
  { clave: 'cronograma.planesEditar', modulo: 'Cronograma', nombre: 'Editar o desactivar planes' },
  { clave: 'cronograma.mover', modulo: 'Cronograma', nombre: 'Mover una fecha programada' },
  { clave: 'cronograma.ejecutar', modulo: 'Cronograma', nombre: 'Ejecutar tareas programadas' },
  { clave: 'cronograma.verificar', modulo: 'Cronograma', nombre: 'Verificar tareas terminadas' },
  { clave: 'cronograma.exportar', modulo: 'Cronograma', nombre: 'Exportar a Excel y PDF' },
  { clave: 'activos.ver', modulo: 'Activos', nombre: 'Ver hoja de vida' },
  { clave: 'activos.valores', modulo: 'Activos', nombre: 'Ver valor de compra y facturas' },
  { clave: 'activos.crear', modulo: 'Activos', nombre: 'Crear activo' },
  { clave: 'activos.editar', modulo: 'Activos', nombre: 'Editar datos del activo' },
  { clave: 'activos.trasladar', modulo: 'Activos', nombre: 'Trasladar de ubicación' },
  { clave: 'activos.baja', modulo: 'Activos', nombre: 'Dar de baja' },
  { clave: 'activos.documentos', modulo: 'Activos', nombre: 'Subir documentos y certificados' },
  { clave: 'activos.mantenimiento', modulo: 'Activos', nombre: 'Registrar mantenimiento en la hoja de vida' },
  { clave: 'activos.etiquetas', modulo: 'Activos', nombre: 'Imprimir etiquetas QR de activos' },
  { clave: 'formatos.pdf', modulo: 'Formatos', nombre: 'Generar PDF para autoridades' },
  { clave: 'formatos.plantillas', modulo: 'Formatos', nombre: 'Editar plantillas de formatos' },
  { clave: 'informes.ver', modulo: 'Informes', nombre: 'Ver informes operativos' },
  { clave: 'informes.costos', modulo: 'Informes', nombre: 'Ver costos y venta perdida' },
  { clave: 'informes.exportar', modulo: 'Informes', nombre: 'Exportar informes' },
  { clave: 'proveedores.ver', modulo: 'Proveedores', nombre: 'Ver proveedores' },
  { clave: 'proveedores.editar', modulo: 'Proveedores', nombre: 'Crear o editar proveedores' },
  { clave: 'repuestos.ver', modulo: 'Repuestos', nombre: 'Ver existencias' },
  { clave: 'repuestos.editar', modulo: 'Repuestos', nombre: 'Crear o editar repuestos' },
  { clave: 'repuestos.movimientos', modulo: 'Repuestos', nombre: 'Registrar entradas y salidas' },
  { clave: 'herramientas.ver', modulo: 'Herramientas', nombre: 'Ver herramientas' },
  { clave: 'herramientas.editar', modulo: 'Herramientas', nombre: 'Crear o editar herramientas' },
  { clave: 'herramientas.prestar', modulo: 'Herramientas', nombre: 'Entregar y recibir herramientas' },
  { clave: 'herramientas.baja', modulo: 'Herramientas', nombre: 'Dar de baja herramientas' },
  { clave: 'chequeo.hacer', modulo: 'Chequeo', nombre: 'Hacer la lista de chequeo' },
  { clave: 'chequeo.resultados', modulo: 'Chequeo', nombre: 'Ver resultados del chequeo' },
  { clave: 'ubicaciones.qr', modulo: 'Ubicaciones', nombre: 'Imprimir QR de habitaciones y áreas' },
  // Catálogos que el Superadministrador puede delegar a otro rol (por defecto nadie los tiene)
  { clave: 'catalogo.ubicaciones', modulo: 'Catálogos delegables', nombre: 'Administrar habitaciones y áreas', delegable: true },
  { clave: 'catalogo.listaChequeo', modulo: 'Catálogos delegables', nombre: 'Editar la lista de chequeo', delegable: true },
  { clave: 'catalogo.clasesActivo', modulo: 'Catálogos delegables', nombre: 'Editar clases de activo', delegable: true },
  { clave: 'catalogo.tarifas', modulo: 'Catálogos delegables', nombre: 'Editar tarifas por hora', delegable: true },
];
export const CLAVES = PERMISOS.map((p) => p.clave);
/** Permisos que llegaron después de la fase 5: se agregan una vez a los roles iniciales de instalaciones que ya existían. */
export const AGREGADOS_DESPUES = ['herramientas.ver', 'herramientas.editar', 'herramientas.prestar', 'herramientas.baja'];
const CLAVES_SET = new Set(CLAVES);
export const esPermiso = (c) => CLAVES_SET.has(c);

// Tabla 9.3: ✓ = puede, V = solo ver (se da el permiso, que en esos casos es de lectura), — = sin acceso.
const COLUMNAS = ['gerencia', 'admin', 'jefe', 'operador', 'recepcion', 'hseq', 'contabilidad', 'consulta'];
const TABLA = {
  'pendientes.ver': '✓✓✓✓✓VVV',
  'pendientes.reportar': '✓✓✓✓✓✓——',
  'pendientes.fueraServicio': '✓✓✓✓✓———',
  'pendientes.asignar': '✓—✓—————',
  'pendientes.tomar': '——✓✓————',
  'pendientes.prioridad': '✓—✓—————',
  'pendientes.trabajar': '——✓✓————',
  'pendientes.costos': '——✓✓————',
  'pendientes.verificar': '✓✓✓—✓———',
  'pendientes.reabrir': '✓✓✓—✓———',
  'pendientes.anular': '✓✓——————',
  'pendientes.comentar': '✓✓✓✓✓✓——',
  'cronograma.ver': '✓✓✓✓—✓VV',
  'cronograma.planesCrear': '✓—✓——✓——',
  'cronograma.planesEditar': '✓—✓——✓——',
  'cronograma.mover': '✓—✓——✓——',
  'cronograma.ejecutar': '——✓✓————',
  'cronograma.verificar': '✓✓✓——✓——',
  'cronograma.exportar': '✓✓✓——✓✓V',
  'activos.ver': '✓✓✓✓V✓✓V',
  'activos.valores': '✓✓————✓V',
  'activos.crear': '✓✓——————',
  'activos.editar': '✓✓——————',
  'activos.trasladar': '✓✓——————',
  'activos.baja': '✓✓——————',
  'activos.documentos': '✓✓✓——✓——',
  'activos.mantenimiento': '——✓✓————',
  'activos.etiquetas': '✓✓——————',
  'formatos.pdf': '✓✓✓——✓—V',
  'formatos.plantillas': '—————✓——',
  'informes.ver': '✓✓✓——✓✓V',
  'informes.costos': '✓✓V———✓V',
  'informes.exportar': '✓✓✓——✓✓—',
  'proveedores.ver': '✓✓✓——✓✓—',
  'proveedores.editar': '——✓———✓—',
  'repuestos.ver': '✓✓✓✓——✓—',
  'repuestos.editar': '——✓———✓—',
  'repuestos.movimientos': '——✓✓——✓—',
  'herramientas.ver': '✓✓✓✓—✓✓V',
  'herramientas.editar': '—✓✓———✓—',
  'herramientas.prestar': '——✓✓————',
  'herramientas.baja': '✓✓✓—————',
  'chequeo.hacer': '—✓✓✓————',
  'chequeo.resultados': '✓✓✓——✓—V',
  'ubicaciones.qr': '—✓✓—————',
};
const porDefecto = (rol) => {
  const i = COLUMNAS.indexOf(rol);
  return i < 0 ? [] : Object.entries(TABLA).filter(([, v]) => [...v][i] !== '—').map(([k]) => k);
};

/**
 * Roles iniciales (9.2). `todas`: ve todas las unidades; `unaUnidad`: una sola; `soloAsignadas`: solo lo que se le asigne.
 * El Superadministrador puede crear más roles, renombrarlos y cambiar sus permisos.
 */
export const ROLES_INICIALES = [
  { codigo: 'gerencia', nombre: 'Gerencia', descripcion: 'Gerente general. Ve todo lo operativo, informes, costos y cronogramas.', todas: true, tope: 1, orden: 1 },
  { codigo: 'admin', nombre: 'Administrador de motel', descripcion: 'Un administrador por motel. Activos, verificación e informes de su motel.', topeUnidad: 1, orden: 2 },
  { codigo: 'jefe', nombre: 'Jefe de mantenimiento', descripcion: 'Asigna, prioriza, crea planes del cronograma, maneja proveedores y repuestos.', orden: 3 },
  { codigo: 'operador', nombre: 'Técnico de mantenimiento', descripcion: 'Toma, inicia y termina pendientes; ejecuta el cronograma; hace la lista de chequeo.', orden: 4 },
  { codigo: 'recepcion', nombre: 'Recepción', descripcion: 'Reporta daños, sigue su estado y verifica arreglos. Cuenta personal o compartida.', unaUnidad: true, orden: 5 },
  { codigo: 'hseq', nombre: 'HSEQ / SST', descripcion: 'Seguridad y salud en el trabajo: cronogramas, formatos para entes de control y certificados.', todas: true, orden: 6 },
  { codigo: 'contabilidad', nombre: 'Contabilidad / Compras', descripcion: 'Costos, valor de activos, repuestos, proveedores, venta perdida e informes.', todas: true, orden: 7 },
  { codigo: 'contratista', nombre: 'Contratista externo', descripcion: 'Solo las tareas del cronograma que se le asignen, mientras estén abiertas.', soloAsignadas: true, orden: 8,
    permisos: ['cronograma.ejecutar'] },
  { codigo: 'consulta', nombre: 'Consulta', descripcion: 'Socios, revisor o auditor: solo lectura de lo que se habilite.', todas: true, orden: 9 },
].map((r) => ({ todas: false, unaUnidad: false, soloAsignadas: false, tope: null, topeUnidad: null, ...r, permisos: r.permisos || porDefecto(r.codigo) }));

export const permisosPorDefecto = (rol) => ROLES_INICIALES.find((r) => r.codigo === rol)?.permisos || [];

/**
 * Permisos efectivos de un usuario: los de su rol, más los que se le dieron, menos los que se le quitaron.
 * El Superadministrador tiene todos.
 */
export function permisosEfectivos({ rol, permisosRol = [], mas = [], menos = [] }) {
  if (rol === SUPERADMIN) return [...PERMISOS_SUPER];
  const quitados = new Set(menos);
  return CLAVES.filter((c) => (permisosRol.includes(c) || mas.includes(c)) && !quitados.has(c));
}

/**
 * 12.11.2 El Superadministrador administra y consulta, pero no trabaja los pendientes ni el cronograma: si lo hiciera,
 * aparecería como responsable y delataría que existe una cuenta oculta.
 */
export const OPERATIVOS = new Set(['pendientes.reportar', 'pendientes.fueraServicio', 'pendientes.asignar', 'pendientes.tomar', 'pendientes.prioridad',
  'pendientes.trabajar', 'pendientes.costos', 'pendientes.verificar', 'pendientes.reabrir', 'pendientes.anular', 'pendientes.comentar',
  'cronograma.mover', 'cronograma.ejecutar', 'cronograma.verificar', 'activos.mantenimiento', 'chequeo.hacer', 'repuestos.movimientos', 'herramientas.prestar']);
export const PERMISOS_SUPER = CLAVES.filter((c) => !OPERATIVOS.has(c));

/** ¿El usuario tiene el permiso? Acepta el usuario cargado ({ rol, permisos }) o, por compatibilidad, el código de un rol inicial. */
export function tiene(u, permiso) {
  if (!u) return false;
  if (typeof u === 'string') return u === SUPERADMIN ? !OPERATIVOS.has(permiso) && esPermiso(permiso) : permisosPorDefecto(u).includes(permiso);
  if (u.rol === SUPERADMIN) return !OPERATIVOS.has(permiso) && esPermiso(permiso);
  if (!Array.isArray(u.permisos)) return permisosPorDefecto(u.rol).includes(permiso); // usuario sin cargar: permisos por defecto del rol
  return u.permisos.includes(permiso);
}
export const esSuper = (u) => (typeof u === 'string' ? u : u?.rol) === SUPERADMIN;
const alguno = (u, ...ps) => ps.some((p) => tiene(u, p));

/** Atajos por sección (los nombres de siempre del código; cada uno mira los permisos nuevos). */
export const P = {
  // Administración del sistema: solo el Superadministrador
  sistema: (u) => esSuper(u),
  usuarios: (u) => esSuper(u),
  unidades: (u) => esSuper(u),
  catalogos: (u) => esSuper(u),
  auditoria: (u) => esSuper(u),
  empresa: (u) => esSuper(u),
  // Catálogos delegables
  ubicaciones: (u) => tiene(u, 'catalogo.ubicaciones'),
  editarChequeo: (u) => tiene(u, 'catalogo.listaChequeo'),
  clasesActivo: (u) => tiene(u, 'catalogo.clasesActivo'),
  tarifas: (u) => tiene(u, 'catalogo.tarifas'),
  // Pendientes
  tablero: (u) => tiene(u, 'pendientes.ver'),
  reportar: (u) => tiene(u, 'pendientes.reportar'),
  verificar: (u) => tiene(u, 'pendientes.verificar'),
  fueraServicio: (u) => tiene(u, 'pendientes.fueraServicio'),
  materiales: (u) => tiene(u, 'pendientes.costos'),
  misTareas: (u) => alguno(u, 'pendientes.trabajar', 'cronograma.ejecutar'),
  comentar: (u) => tiene(u, 'pendientes.comentar'),
  // Cronograma
  cronograma: (u) => tiene(u, 'cronograma.ver'),
  planes: (u) => alguno(u, 'cronograma.planesCrear', 'cronograma.planesEditar'),
  crearPlanes: (u) => tiene(u, 'cronograma.planesCrear'),
  editarPlanes: (u) => tiene(u, 'cronograma.planesEditar'),
  ejecutarTareas: (u) => tiene(u, 'cronograma.ejecutar'),
  verificarTareas: (u) => tiene(u, 'cronograma.verificar'),
  moverTareas: (u) => tiene(u, 'cronograma.mover'),
  exportarCronograma: (u) => tiene(u, 'cronograma.exportar'),
  /** Mantenimiento preventivo por categoría: ahora es una vista del cronograma (10.2.1). */
  preventivo: (u) => alguno(u, 'cronograma.planesCrear', 'cronograma.planesEditar'),
  // Activos
  activos: (u) => tiene(u, 'activos.ver'),
  hojaActivo: (u) => tiene(u, 'activos.ver'),
  valoresActivo: (u) => tiene(u, 'activos.valores'),
  crearActivos: (u) => tiene(u, 'activos.crear'),
  editarActivos: (u) => tiene(u, 'activos.editar'),
  trasladarActivos: (u) => tiene(u, 'activos.trasladar'),
  bajaActivos: (u) => tiene(u, 'activos.baja'),
  documentosActivo: (u) => tiene(u, 'activos.documentos'),
  mantenimientoActivo: (u) => tiene(u, 'activos.mantenimiento'),
  etiquetasActivo: (u) => tiene(u, 'activos.etiquetas'),
  /** Cualquier cambio sobre un activo que no sea crearlo (estado incluido). */
  operarActivos: (u) => alguno(u, 'activos.editar', 'activos.trasladar', 'activos.mantenimiento', 'activos.documentos'),
  // Formatos, informes, proveedores, repuestos, chequeo y QR
  formatosPdf: (u) => tiene(u, 'formatos.pdf'),
  plantillas: (u) => tiene(u, 'formatos.plantillas'),
  informes: (u) => tiene(u, 'informes.ver'),
  costos: (u) => tiene(u, 'informes.costos'),
  exportarInformes: (u) => tiene(u, 'informes.exportar'),
  verProveedores: (u) => tiene(u, 'proveedores.ver'),
  proveedores: (u) => tiene(u, 'proveedores.editar'),
  verRepuestos: (u) => tiene(u, 'repuestos.ver'),
  repuestos: (u) => tiene(u, 'repuestos.editar'),
  movimientosRepuestos: (u) => tiene(u, 'repuestos.movimientos'),
  verHerramientas: (u) => tiene(u, 'herramientas.ver'),
  herramientas: (u) => tiene(u, 'herramientas.editar'),
  prestarHerramientas: (u) => tiene(u, 'herramientas.prestar'),
  bajaHerramientas: (u) => tiene(u, 'herramientas.baja'),
  chequeo: (u) => tiene(u, 'chequeo.hacer'),
  resultadosChequeo: (u) => tiene(u, 'chequeo.resultados'),
  qr: (u) => tiene(u, 'ubicaciones.qr'),
  /** Elegir la unidad al reportar: quien tiene más de una. */
  elegirUnidad: (u) => !!u && typeof u === 'object' && (u.todas || (u.unidades || []).length > 1),
};

/** ¿El usuario ({todas, unidades}) ve la unidad? */
export const veUnidad = (u, unidadId) => !!u && (u.todas || (u.unidades || []).includes(Number(unidadId)));

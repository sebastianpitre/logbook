// Catálogos fijos de Logbook. Lo usan el servidor y la web (alias @logica).

/** Roles iniciales (los permisos de cada uno viven en la tabla roles; ver logic/permisos.js). */
export const ROLES = ['gerencia', 'admin', 'jefe', 'operador', 'recepcion', 'hseq', 'contabilidad', 'contratista', 'consulta'];
export const NOMBRE_ROL = {
  gerencia: 'Gerencia',
  admin: 'Administrador de motel',
  jefe: 'Jefe de mantenimiento',
  operador: 'Técnico de mantenimiento',
  recepcion: 'Recepción',
  hseq: 'HSEQ / SST',
  contabilidad: 'Contabilidad / Compras',
  contratista: 'Contratista externo',
  consulta: 'Consulta',
  superadmin: 'Administración del sistema',
};
/** Cómo aparece el Superadministrador para los demás (sin nombre de usuario). */
export const NOMBRE_SISTEMA = 'Administración del sistema';
/** Minutos sin actividad tras los que se cierra la sesión del Superadministrador (los demás no vencen). */
export const MINUTOS_INACTIVIDAD_SUPER = 30;

export const ESTADOS = ['reportado', 'asignado', 'en_proceso', 'en_espera', 'terminado', 'verificado', 'reabierto', 'anulado'];
export const NOMBRE_ESTADO = {
  reportado: 'Reportado',
  asignado: 'Asignado',
  en_proceso: 'En proceso',
  en_espera: 'En espera',
  terminado: 'Terminado',
  verificado: 'Verificado',
  reabierto: 'Reabierto',
  anulado: 'Anulado',
};
/** Trabajo pendiente (falta hacer algo de mantenimiento). */
export const PENDIENTES = ['reportado', 'asignado', 'en_proceso', 'en_espera', 'reabierto'];
/** Todo lo que no está cerrado: pendientes + terminados por verificar. */
export const ABIERTOS = [...PENDIENTES, 'terminado'];
export const CERRADOS = ['verificado', 'anulado'];

export const PRIORIDADES_INICIALES = [
  { codigo: 'muy_urgente', nombre: 'Muy urgente', color: '#C62828', horas: 4, orden: 1,
    uso: 'Riesgo para personas, sin agua o energía, fuga grave, habitación fuera de servicio' },
  { codigo: 'urgente', nombre: 'Urgente', color: '#E06A00', horas: 24, orden: 2,
    uso: 'Afecta la comodidad o la operación, pero la habitación se puede usar' },
  { codigo: 'normal', nombre: 'Normal', color: '#D9A400', horas: 72, orden: 3,
    uso: 'Daño menor que no afecta la venta' },
  { codigo: 'puede_esperar', nombre: 'Puede esperar', color: '#7A8494', horas: 360, orden: 4,
    uso: 'Mejoras, pintura, detalles estéticos' },
];

export const CATEGORIAS_INICIALES = [
  { nombre: 'Eléctrico', icono: 'rayo' },
  { nombre: 'Plomería', icono: 'gota' },
  { nombre: 'Aire acondicionado', icono: 'copo' },
  { nombre: 'Jacuzzi o sauna', icono: 'jacuzzi' },
  { nombre: 'TV y señal', icono: 'tv' },
  { nombre: 'Cerrajería', icono: 'llave' },
  { nombre: 'Carpintería', icono: 'martillo' },
  { nombre: 'Pintura', icono: 'rodillo' },
  { nombre: 'Mobiliario', icono: 'cama' },
  { nombre: 'Electrodomésticos y equipos', icono: 'enchufe' },
  { nombre: 'Otro', icono: 'mas' },
];
export const ICONOS_CATEGORIA = ['rayo', 'gota', 'copo', 'jacuzzi', 'tv', 'llave', 'martillo', 'rodillo', 'cama', 'enchufe', 'llama', 'escudo', 'mas'];

export const AREAS_INICIALES = ['Recepción', 'Lavandería', 'Cocina', 'Parqueadero', 'Pasillos', 'Cuarto de máquinas', 'Tanques', 'Fachada', 'Oficinas'];
export const TIPOS_HABITACION = ['Sencilla', 'Jacuzzi', 'Suite', 'Doble', 'Temática', 'Otra'];

export const MOTIVOS_ESPERA = ['Repuesto', 'Proveedor externo', 'Autorización', 'Otro'];

export const TIPOS_EQUIPO = ['Aire acondicionado', 'TV', 'Motobomba', 'Calentador', 'Jacuzzi', 'Sauna', 'Extintor', 'Planta eléctrica', 'Otro'];

export const AJUSTES_POR_DEFECTO = {
  horasVerificacionAuto: 48,
  /** Chequeo programado: cada cuántos días debe revisarse cada habitación (0 = sin programa). */
  chequeoCadaDias: 0,
  /** 12.7.3 Días con una herramienta prestada antes de avisar que no se ha devuelto. */
  herramientasDiasAviso: 7,
  /** 12.7.4 Días de anticipación para avisar la calibración de los equipos de medición. */
  calibracionDiasAviso: 15,
};

/** Prioridad que corresponde a una habitación fuera de servicio (6.1 del documento de mejoras). */
export const PRIORIDAD_FUERA_DE_SERVICIO = 'muy_urgente';

/** Bloqueo temporal del usuario después de varios intentos fallidos. */
export const INTENTOS_BLOQUEO = 5;
export const MINUTOS_BLOQUEO = 15;
/** §12 Enlace de primer ingreso (un solo uso) y PIN del celular. */
export const HORAS_ENLACE = 48;
export const INTENTOS_PIN = 5;
/** PIN de 6 dígitos que no sea evidente (111111, 123456, 654321…). */
export const pinValido = (p) => /^\d{6}$/.test(String(p || '')) && !/^(\d)\1{5}$/.test(p) && !'01234567890'.includes(p) && !'09876543210'.includes(p);
/** §6.3 Si entre «Iniciar» y «Terminar» pasan menos de estos minutos, se pregunta a qué hora empezó de verdad. */
export const MINUTOS_INICIO_DUDOSO = 5;

/** Código visible del pendiente: ALD-0001. */
export const codigoReporte = (sigla, numero) => `${sigla}-${String(numero).padStart(4, '0')}`;

/** Sigla de unidad: 2 a 5 letras o números, en mayúscula. */
export const siglaValida = (s) => /^[A-Z0-9]{2,5}$/.test(String(s || ''));

/** Cédula colombiana (o de extranjería): solo dígitos, entre 5 y 12. Acepta puntos y espacios al escribirla. */
export function limpiarCedula(c) {
  return String(c ?? '').replace(/[.\s,-]/g, '').trim();
}
export const cedulaValida = (c) => /^\d{5,12}$/.test(limpiarCedula(c));

/**
 * Nombre de usuario en minúscula, sin tildes ni espacios (recepcion.aladdin, mtto.hollywood, 1000000001).
 * §12.1 Se acepta como lo escriba la persona: «Recepción Avenida» es recepcion.avenida.
 */
export function limpiarUsuario(u) {
  const t = String(u ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  return /^[\d.\s,-]+$/.test(t) ? limpiarCedula(t) : t.replace(/\s*\.\s*/g, '.').replace(/\s+/g, '.');
}
export const usuarioValido = (u) => /^[a-z0-9][a-z0-9._-]{2,39}$/.test(limpiarUsuario(u));

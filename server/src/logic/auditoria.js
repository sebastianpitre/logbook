// §11.7 Auditoría en palabras: qué hizo cada quien, sin nombres internos ni cédulas. Lógica pura.
import { NOMBRE_ROL, NOMBRE_ESTADO } from './constantes.js';
import { NOMBRE_CAMPO_BASE, NOMBRE_ESTADO_ACTIVO } from './activos.js';
import { PERMISOS } from './permisos.js';
import { plural } from './texto.js';

/** Acciones por tipo, en el orden del filtro. */
export const TIPOS_AUDITORIA = [
  { k: 'ingresos', t: 'Ingresos y seguridad', acciones: {
    ingreso: 'Entró', ingreso_dispositivo_nuevo: 'Entró desde un equipo nuevo', ingreso_fallido: 'Intento de ingreso fallido',
    usuario_bloqueado: 'Quedó bloqueado por fallar la contraseña', sesion_cerrada_otro_dispositivo: 'Se cerró su sesión en el otro equipo al entrar en este',
    sesion_cerrada_usuario: 'Cerró una sesión suya en otro equipo', no_fui_yo: 'Avisó que un ingreso no era suyo', persona_cuenta: 'Dijo quién usa la cuenta compartida',
    cambio_clave: 'Cambió su contraseña', enlace_usado: 'Creó su contraseña con el enlace', pin_creado: 'Activó el PIN en un celular', pin_quitado: 'Quitó el PIN de un celular',
    pin_borrado: 'PIN borrado por intentos fallidos', huella_creada: 'Activó la huella o el rostro en un celular', huella_quitada: 'Quitó la huella o el rostro de un celular',
    dos_pasos_configurado: 'Activó la verificación en dos pasos' } },
  { k: 'usuarios', t: 'Usuarios y permisos', acciones: {
    usuario_creado: 'Creó un usuario', usuario_editado: 'Editó un usuario', permisos_usuario: 'Cambió los permisos de un usuario', usuario_suspendido: 'Bloqueó a un usuario',
    usuario_reactivado: 'Volvió a dar acceso a un usuario', usuario_desbloqueado: 'Desbloqueó a un usuario', clave_restablecida: 'Restableció una contraseña',
    enlace_creado: 'Creó un enlace de primer ingreso', dos_pasos_reiniciado: 'Reinició la verificación en dos pasos', sesion_cerrada_admin: 'Cerró las sesiones de un usuario',
    rol_creado: 'Creó un rol', rol_editado: 'Editó un rol', rol_bloqueado: 'Bloqueó un rol', rol_desbloqueado: 'Desbloqueó un rol' } },
  { k: 'activos', t: 'Activos', acciones: {
    activo_creado: 'Creó un activo', activo_editado: 'Editó un activo', activos_lote: 'Cambió varios activos a la vez', activo_baja: 'Dio de baja un activo',
    activos_importados: 'Importó activos desde Excel', clase_activo_creada: 'Creó una clase de activo', clase_activo_editada: 'Editó una clase de activo',
    clases_unidas: 'Unió dos clases de activo', marcas_unidas: 'Unió o corrigió una marca', nombres_ordenados: 'Ordenó nombres repetidos (automático)',
    equipo_creado: 'Creó un activo', equipo_editado: 'Editó un activo' } },
  { k: 'pendientes', t: 'Pendientes', acciones: { pendientes_lote: 'Cambió varios pendientes a la vez', datos_prueba_eliminados: 'Borró datos de ejemplo' } },
  { k: 'cronograma', t: 'Cronograma y rutinas', acciones: {
    plan_creado: 'Creó un plan de mantenimiento', plan_editado: 'Editó un plan de mantenimiento', cronograma_generado: 'Generó el cronograma', cronograma_copiado: 'Copió el cronograma a otro motel',
    tarea_movida: 'Movió la fecha de un mantenimiento', tarea_terminada: 'Terminó un mantenimiento programado', tarea_verificada: 'Verificó un mantenimiento programado',
    tarea_reabierta: 'Reabrió un mantenimiento programado', plantilla_creada: 'Creó un formato', plantilla_editada: 'Editó un formato',
    preventivo_creado: 'Creó una rutina', preventivo_editado: 'Editó una rutina', rutina_hecha: 'Cerró una rutina', chequeo_item: 'Cambió la lista de chequeo' } },
  { k: 'inventario', t: 'Repuestos, herramientas y proveedores', acciones: {
    repuesto_creado: 'Creó un repuesto', repuesto_editado: 'Editó un repuesto', repuesto_movimiento: 'Registró un movimiento de repuesto', repuesto_reservado: 'Reservó un repuesto',
    reserva_liberada: 'Liberó una reserva de repuesto', compra_recibida: 'Marcó como recibida una compra', compra_quitada: 'Quitó un pedido de la lista de compras',
    herramienta_creada: 'Creó una herramienta', herramienta_editada: 'Editó una herramienta', herramienta_entregada: 'Entregó una herramienta', herramienta_recibida: 'Recibió una herramienta',
    herramienta_calibrada: 'Registró la calibración de una herramienta', herramienta_baja: 'Dio de baja una herramienta', herramienta_reparacion: 'Envió una herramienta a reparación',
    herramienta_reparada: 'Recibió una herramienta reparada', herramienta_reactivar: 'Volvió a poner en uso una herramienta', herramientas_importadas: 'Importó herramientas desde Excel',
    proveedor_creado: 'Creó un proveedor', proveedor_editado: 'Editó un proveedor' } },
  { k: 'configuracion', t: 'Configuración', acciones: {
    unidad_creada: 'Creó un motel', unidad_editada: 'Editó un motel', ubicacion_creada: 'Creó habitaciones o áreas', ubicacion_editada: 'Editó una habitación o área',
    ubicacion_borrada: 'Borró una habitación o área sin uso', categoria_creada: 'Creó una categoría', categoria_editada: 'Editó una categoría', prioridad_editada: 'Cambió un tiempo objetivo',
    ajustes_editados: 'Cambió los ajustes', tarifas_editadas: 'Cambió tarifas por hora', empresa_editada: 'Cambió los datos de la empresa', whatsapp_editado: 'Cambió sus avisos por WhatsApp',
    importacion: 'Importó desde Excel' } },
];
export const NOMBRE_ACCION = Object.assign({}, ...TIPOS_AUDITORIA.map((g) => g.acciones));
/** Nunca muestra el nombre interno: si llega una acción sin nombre, se escribe legible. */
export const nombreAccion = (a) => NOMBRE_ACCION[a] || (() => { const t = String(a || '').replace(/_/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : 'Cambio'; })();
export const accionesDeTipo = (k) => Object.keys(TIPOS_AUDITORIA.find((g) => g.k === k)?.acciones || {});

const CAMPOS = {
  ...Object.fromEntries(Object.entries(NOMBRE_CAMPO_BASE).map(([k, v]) => [k, v.toLowerCase()])),
  unidadId: 'motel', unidades: 'moteles', todas: 'todos los moteles', ubicacionId: 'ubicación', claseId: 'clase', nombre: 'nombre', titulo: 'título', datos: 'datos propios de la clase',
  accesorios: 'accesorios', notas: 'notas', porConfirmar: 'dato por confirmar', cedula: 'cédula', usuario: 'usuario', cargo: 'cargo', rol: 'rol', compartido: 'cuenta compartida', activo: 'activo',
  activa: 'activa', nombresFrecuentes: 'nombres frecuentes', permisos: 'permisos', dosPasos: 'verificación en dos pasos', sesionesCelular: 'celulares permitidos',
  sesionesComputador: 'computadores permitidos', descripcion: 'descripción', unaUnidad: 'un solo motel', soloAsignadas: 'solo lo asignado', tope: 'tope de usuarios', topeUnidad: 'tope por motel',
  sigla: 'sigla', color: 'color', clase: 'tipo', tipo: 'tipo', orden: 'orden', icono: 'ícono', horasObjetivo: 'tiempo objetivo (horas)', horasVerificacionAuto: 'verificación automática (horas)',
  chequeoCadaDias: 'lista de chequeo cada (días)', herramientasDiasAviso: 'aviso de herramientas prestadas (días)', calibracionDiasAviso: 'aviso de calibración (días)', campos: 'campos',
  obligatorios: 'datos importantes', grupo: 'grupo', vidaUtilAnos: 'vida útil', frecuencia: 'frecuencia', inicio: 'fecha de inicio', cadaDias: 'cada cuántos días', fechasManual: 'fechas',
  duracionDias: 'duración', diasAviso: 'días de aviso', responsableTipo: 'responsable', responsableId: 'responsable', plantillaId: 'formato', costoEstimado: 'costo estimado', alcance: 'alcance',
  activos: 'activos', actividades: 'actividades', mediciones: 'mediciones', categoriaId: 'categoría', equipoId: 'activo', cada: 'cada cuánto', unidadTiempo: 'cada cuánto', proxima: 'próxima fecha',
  lista: 'lista de pasos', prioridad: 'urgencia', minimo: 'existencia mínima', unidadMedida: 'unidad de medida', ubicacionBodega: 'lugar en la bodega', bodega: 'bodega', foto: 'foto',
  codigo: 'código', costo: 'costo', precio: 'precio', compatiblesClases: 'clases en que sirve', ultimaCalibracion: 'última calibración', proximaCalibracion: 'próxima calibración', estado: 'estado', texto: 'texto',
};
const nombreCampo = (k) => CAMPOS[k] || String(k).replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').toLowerCase();
const NOMBRE_PERMISO = Object.fromEntries(PERMISOS.map((p) => [p.clave, p.nombre]));
const fecha = (v) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10).split('-').reverse().join('/') : v);
/** Un usuario que entra con su cédula se nombra sin mostrarla. */
export const loginSinCedula = (l) => (l && !/^\d{5,12}$/.test(String(l).trim()) ? String(l) : null);

function valor(k, v, ctx) {
  if (v == null || v === '') return 'vacío';
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (['unidadId', 'unidades', 'deUnidad', 'aUnidad'].includes(k)) return [].concat(v).map((id) => ctx.unidad?.(Number(id)) || 'motel').join(', ') || 'ninguno';
  if (k === 'rol') return ctx.rol?.(v) || NOMBRE_ROL[v] || v;
  if (k === 'prioridad') return ctx.prioridad?.(v) || v;
  if (k === 'estado') return NOMBRE_ESTADO_ACTIVO[v] || NOMBRE_ESTADO[v] || String(v).replace(/_/g, ' ');
  if (Array.isArray(v) || typeof v === 'object') return null; // se nombra el campo, sin volcar su contenido
  if (/Id$/.test(k)) return null;
  return fecha(String(v)).slice(0, 80);
}
function cambios(c, ctx) {
  if (!c) return '';
  // Se guardaba de dos formas: la lista de campos o cada campo con su valor nuevo
  if (Array.isArray(c)) return c.length ? `Cambió ${[...new Set(c.map(nombreCampo))].join(', ')}` : '';
  const partes = Object.entries(c).filter(([k]) => k !== 'permisos' && !/^\d+$/.test(k)).map(([k, v]) => { const x = ['cedula', 'usuario'].includes(k) ? null : valor(k, v, ctx); return x == null ? nombreCampo(k) : `${nombreCampo(k)}: ${x}`; });
  const p = c.permisos;
  if (p && !Array.isArray(p)) partes.push(...permisos(p));
  const enlista = Object.entries(c).filter(([k]) => /^\d+$/.test(k)).map(([, v]) => nombreCampo(v));
  if (enlista.length) partes.push(...new Set(enlista));
  return partes.length ? `Cambió ${partes.join(', ')}` : '';
}
const permisos = ({ dados = [], quitados = [] }) => [dados.length && `dio «${dados.map((x) => NOMBRE_PERMISO[x] || x).join('», «')}»`, quitados.length && `quitó «${quitados.map((x) => NOMBRE_PERMISO[x] || x).join('», «')}»`].filter(Boolean);

/** El detalle de un registro en una frase. ctx: { unidad(id), rol(codigo), prioridad(codigo) } → nombres. */
export function describirAuditoria(accion, d, ctx = {}) {
  if (!d || typeof d !== 'object') return '';
  const p = [];
  const motivos = () => d.motivo && p.push(`Motivo: ${d.motivo}`);
  switch (accion) {
    case 'ingreso': case 'ingreso_dispositivo_nuevo': return [d.tipo === 'celular' ? 'Desde un celular' : d.tipo ? 'Desde un computador' : '', d.ciudad && `cerca de ${d.ciudad}`].filter(Boolean).join(', ');
    case 'ingreso_fallido': return [loginSinCedula(d.usuario) && `Usuario ${d.usuario}`, d.motivo && d.motivo[0].toUpperCase() + d.motivo.slice(1)].filter(Boolean).join(' · ');
    case 'usuario_bloqueado': return `${plural(d.intentos || 0, 'intento', 'intentos')}${d.minutos ? ` · ${d.minutos} minutos sin poder entrar` : ''}`;
    case 'sesion_cerrada_otro_dispositivo': return d.anteriores?.length ? `Se cerró: ${d.anteriores.join(', ')}` : '';
    case 'sesion_cerrada_admin': return [d.nombre, d.sesiones && plural(d.sesiones, 'sesión', 'sesiones')].filter(Boolean).join(' · ');
    case 'ubicacion_creada': return [d.nombre || (d.cantidad != null && plural(d.cantidad, 'lugar nuevo', 'lugares nuevos')), d.clase === 'habitacion' ? 'Habitación' : d.clase === 'area' ? 'Área' : null].filter(Boolean).join(' · ');
    case 'ubicacion_editada': {
      const otros = ['tipo', 'activa', 'orden'].filter((k) => k in d).map((k) => `${nombreCampo(k)}: ${valor(k, d[k], ctx)}`);
      return [d.antes && d.antes !== d.nombre ? `«${d.antes}» ahora es «${d.nombre}»` : d.nombre, ...otros, d.automatico && 'automático'].filter(Boolean).join(' · ');
    }
    case 'cronograma_copiado': return `De ${valor('unidadId', d.deUnidad, ctx)} a ${valor('unidadId', d.aUnidad, ctx)} · ${plural(d.planes || 0, 'plan', 'planes')}`;
    case 'cronograma_generado': return [d.anio && `Año ${d.anio}`, d.tareas != null && plural(d.tareas, 'tarea', 'tareas')].filter(Boolean).join(' · ');
    case 'tarea_movida': return [d.nombre, `del ${fecha(d.de || '')} al ${fecha(d.a || '')}`, d.motivo && `Motivo: ${d.motivo}`].filter(Boolean).join(' · ');
    case 'clases_unidas': case 'marcas_unidas': return `«${d.nombre}» ahora es «${d.a}» · ${plural(d.activos || 0, 'activo', 'activos')}`;
    case 'nombres_ordenados': return [d.clases && plural(d.clases, 'clase unida', 'clases unidas'), d.habitaciones && plural(d.habitaciones, 'habitación renombrada', 'habitaciones renombradas'), d.marcas && plural(d.marcas, 'activo con la marca corregida', 'activos con la marca corregida'), d.dudas && plural(d.dudas, 'dato por confirmar', 'datos por confirmar')].filter(Boolean).join(' · ');
    case 'activos_lote': case 'pendientes_lote': return `${nombreCampo(d.campo)[0].toUpperCase()}${nombreCampo(d.campo).slice(1)}: ${d.valor} · ${accion === 'activos_lote' ? plural(d.cantidad || 0, 'activo', 'activos') : plural(d.cantidad || 0, 'pendiente', 'pendientes')}`;
    case 'activos_importados': return [plural(d.cantidad || 0, 'nuevo', 'nuevos'), d.actualizados && plural(d.actualizados, 'actualizado', 'actualizados')].filter(Boolean).join(' · ');
    case 'importacion': return [d.habitaciones && plural(d.habitaciones, 'habitación', 'habitaciones'), d.areas && plural(d.areas, 'área', 'áreas'), d.usuarios && plural(d.usuarios, 'usuario', 'usuarios')].filter(Boolean).join(', ');
    case 'prioridad_editada': return [ctx.prioridad?.(d.codigo) || d.codigo, d.horasObjetivo != null && `${d.horasObjetivo} horas`].filter(Boolean).join(' · ');
    case 'ajustes_editados': return cambios(d, ctx);
    case 'repuesto_movimiento': return [d.tipo && d.tipo[0].toUpperCase() + d.tipo.slice(1), d.cantidad != null && plural(d.cantidad, 'unidad', 'unidades'), d.destinoId && `a ${valor('unidadId', d.destinoId, ctx)}`].filter(Boolean).join(' · ');
    case 'repuesto_reservado': return [d.repuesto, d.cantidad && plural(d.cantidad, 'unidad', 'unidades'), d.reporte && `para ${d.reporte}`].filter(Boolean).join(' · ');
    case 'herramienta_entregada': return [d.codigo, d.a && `a ${d.a}`].filter(Boolean).join(' · ');
    case 'herramienta_calibrada': return [d.codigo, d.fecha && `el ${fecha(d.fecha)}`, d.proxima && `la próxima, el ${fecha(d.proxima)}`].filter(Boolean).join(' · ');
    case 'datos_prueba_eliminados': return [d.todos ? `Todos los reportes de daños hasta ese momento: ${d.cuantos}` : d.pendientes?.length ? `${plural(d.pendientes.length, 'pendiente', 'pendientes')}: ${d.pendientes.slice(0, 8).join(', ')}${d.pendientes.length > 8 ? '…' : ''}` : d.activo && `Activo ${d.activo}`,
      d.por].filter(Boolean).join(' · ');
    case 'empresa_editada': return d.logo ? 'Cambió el logo' : d.razonSocial || '';
    case 'whatsapp_editado': return d.avisos ? 'Los activó' : 'Los desactivó';
    case 'persona_cuenta': return d.persona || '';
    case 'tarifas_editadas': return [d.unidades && plural(d.unidades, 'motel', 'moteles'), d.habitaciones && plural(d.habitaciones, 'habitación', 'habitaciones')].filter(Boolean).join(' · ');
    case 'usuario_creado': return [d.nombre, d.rol && valor('rol', d.rol, ctx), d.todas ? 'todos los moteles' : d.unidades?.length ? valor('unidades', d.unidades, ctx) : null].filter(Boolean).join(' · ');
    default:
  }
  if (d.codigo && !/^[a-z_]+$/.test(d.codigo)) p.push(d.codigo);
  if (d.nombre || d.titulo || d.descripcion || d.persona) p.push(d.nombre || d.titulo || d.descripcion || d.persona);
  if (d.cantidad != null) p.push(plural(d.cantidad, 'registro', 'registros'));
  p.push(...permisos({ dados: d.dados || [], quitados: d.quitados || [] }));
  if (d.cambios) { const c = cambios(d.cambios, ctx); if (c) p.push(c); }
  if (d.estado) p.push(valor('estado', d.estado, ctx));
  motivos();
  if (d.hasta) p.push(`Hasta el ${fecha(String(d.hasta))}`);
  if (!d.cambios && (d.activa === false || d.activo === false)) p.push('Quedó inactivo');
  return p.filter(Boolean).join(' · ');
}

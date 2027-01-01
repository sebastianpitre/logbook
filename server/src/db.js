import pg from 'pg';
import { colorInicial } from './logic/unidades.js';
import { codigoRutina, listaDe } from './logic/rutinas.js';
import { ordenarNombres } from './ordenar.js';

pg.types.setTypeParser(1082, (v) => v); // date → 'AAAA-MM-DD' sin zona horaria
pg.types.setTypeParser(20, (v) => Number(v)); // bigint → number
pg.types.setTypeParser(1700, (v) => (v == null ? null : Number(v))); // numeric → number

export function crearPool(url) {
  return new pg.Pool({ connectionString: url, max: 10 });
}

export async function tx(pool, fn) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// Migración idempotente: se ejecuta en cada arranque. Nunca borra datos: solo crea lo que falta.
// Nada se borra físicamente (no hay "on delete cascade" sobre datos de negocio): se desactiva.
export const ESQUEMA = `
create table if not exists unidades (
  id serial primary key,
  nombre text not null,
  sigla text not null unique,
  activa boolean not null default true,
  consecutivo int not null default 0,
  creado timestamptz not null default now()
);

create table if not exists usuarios (
  id serial primary key,
  usuario text not null,
  cedula text unique,
  nombre text not null,
  rol text not null check (rol in ('gerencia','jefe','operador','admin','recepcion')),
  clave_hash text not null,
  activo boolean not null default true,
  compartido boolean not null default false,
  debe_cambiar_clave boolean not null default true,
  todas_unidades boolean not null default false,
  ultimo_ingreso timestamptz,
  creado timestamptz not null default now()
);

create table if not exists usuario_unidades (
  usuario_id int not null references usuarios(id) on delete cascade,
  unidad_id int not null references unidades(id),
  primary key (usuario_id, unidad_id)
);

create table if not exists sesiones (
  id text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  expira timestamptz not null,
  creado timestamptz not null default now()
);
create index if not exists sesiones_usuario on sesiones(usuario_id);

-- Habitaciones y áreas comparten tabla (clase = habitacion | area)
create table if not exists ubicaciones (
  id serial primary key,
  unidad_id int not null references unidades(id),
  clase text not null check (clase in ('habitacion','area')),
  nombre text not null,
  tipo text,
  activa boolean not null default true,
  orden int not null default 0,
  creado timestamptz not null default now()
);
create unique index if not exists ubicaciones_nombre on ubicaciones(unidad_id, clase, lower(nombre));

create table if not exists categorias (
  id serial primary key,
  nombre text not null unique,
  icono text not null default 'mas',
  activa boolean not null default true,
  orden int not null default 0
);

create table if not exists prioridades (
  codigo text primary key,
  nombre text not null,
  color text not null,
  horas_objetivo numeric not null check (horas_objetivo > 0),
  orden int not null,
  uso text
);

create table if not exists equipos (
  id serial primary key,
  unidad_id int not null references unidades(id),
  ubicacion_id int references ubicaciones(id),
  tipo text not null,
  nombre text,
  marca text,
  modelo text,
  serie text,
  fecha_compra date,
  garantia_hasta date,
  notas text,
  activo boolean not null default true,
  creado timestamptz not null default now()
);

create table if not exists preventivos (
  id serial primary key,
  unidad_id int not null references unidades(id),
  ubicacion_id int not null references ubicaciones(id),
  equipo_id int references equipos(id),
  categoria_id int not null references categorias(id),
  titulo text not null,
  descripcion text,
  prioridad text not null references prioridades(codigo),
  cada int not null default 1 check (cada > 0),
  unidad_tiempo text not null default 'meses' check (unidad_tiempo in ('dias','semanas','meses')),
  proxima date not null,
  responsable_id int references usuarios(id),
  activo boolean not null default true,
  ultima_generacion date,
  creado timestamptz not null default now()
);

create table if not exists reportes (
  id serial primary key,
  unidad_id int not null references unidades(id),
  numero int not null,
  codigo text not null unique,
  ubicacion_id int not null references ubicaciones(id),
  categoria_id int not null references categorias(id),
  equipo_id int references equipos(id),
  titulo text not null,
  descripcion text,
  prioridad text not null references prioridades(codigo),
  horas_objetivo numeric not null,
  estado text not null check (estado in ('reportado','asignado','en_proceso','en_espera','terminado','verificado','reabierto','anulado')),
  fuera_de_servicio boolean not null default false,
  origen text not null default 'manual' check (origen in ('manual','preventivo','chequeo')),
  preventivo_id int references preventivos(id),
  reportado_por int references usuarios(id),
  nombre_reportante text,
  responsable_id int references usuarios(id),
  creado timestamptz not null default now(),
  capturado_en timestamptz,
  asignado_en timestamptz,
  iniciado_en timestamptz,
  espera_desde timestamptz,
  espera_motivo text,
  segundos_espera int not null default 0,
  terminado_en timestamptz,
  nota_cierre text,
  verificado_en timestamptz,
  verificado_por int references usuarios(id),
  verificacion_auto boolean not null default false,
  anulado_en timestamptz,
  motivo_anulacion text,
  veces_reabierto int not null default 0,
  aviso_vencido_en timestamptz,
  contratista text,
  costo_contratista numeric not null default 0,
  actualizado timestamptz not null default now(),
  unique (unidad_id, numero)
);
create index if not exists reportes_unidad_estado on reportes(unidad_id, estado);
create index if not exists reportes_responsable on reportes(responsable_id) where responsable_id is not null;
create index if not exists reportes_ubicacion on reportes(ubicacion_id);
create index if not exists reportes_creado on reportes(creado);

create table if not exists comentarios (
  id serial primary key,
  reporte_id int not null references reportes(id),
  usuario_id int references usuarios(id),
  nombre_actor text,
  texto text not null default '',
  creado timestamptz not null default now()
);
create index if not exists comentarios_reporte on comentarios(reporte_id);

create table if not exists reporte_fotos (
  id serial primary key,
  reporte_id int references reportes(id),
  comentario_id int references comentarios(id),
  tipo text check (tipo in ('antes','despues','comentario')),
  archivo text not null,
  miniatura text,
  bytes int not null default 0,
  subido_por int references usuarios(id),
  creado timestamptz not null default now()
);
create index if not exists fotos_reporte on reporte_fotos(reporte_id);

create table if not exists reporte_historial (
  id serial primary key,
  reporte_id int not null references reportes(id),
  usuario_id int references usuarios(id),
  nombre_actor text,
  accion text not null,
  de_estado text,
  a_estado text,
  comentario text,
  datos jsonb not null default '{}',
  creado timestamptz not null default now()
);
create index if not exists historial_reporte on reporte_historial(reporte_id);

-- Cada vez que una habitación queda fuera de servicio por un pendiente (hasta = null: sigue bloqueada)
create table if not exists bloqueos (
  id serial primary key,
  ubicacion_id int not null references ubicaciones(id),
  reporte_id int not null references reportes(id),
  desde timestamptz not null default now(),
  hasta timestamptz
);
create index if not exists bloqueos_abiertos on bloqueos(ubicacion_id) where hasta is null;

create table if not exists materiales (
  id serial primary key,
  reporte_id int not null references reportes(id),
  descripcion text not null,
  cantidad numeric not null default 1,
  valor_unitario numeric not null default 0,
  usuario_id int references usuarios(id),
  creado timestamptz not null default now()
);
create index if not exists materiales_reporte on materiales(reporte_id);

create table if not exists suscripciones_push (
  id serial primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  creado timestamptz not null default now()
);

create table if not exists notificaciones (
  id serial primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  reporte_id int references reportes(id),
  tipo text not null,
  titulo text not null,
  texto text,
  leida boolean not null default false,
  creado timestamptz not null default now()
);
create index if not exists notificaciones_usuario on notificaciones(usuario_id, creado desc);

-- Directorio de proveedores y técnicos externos (aires, jacuzzi, cerrajería, lavado de tanques, extintores…)
create table if not exists proveedores (
  id serial primary key,
  nombre text not null,
  especialidad text,
  contacto text,
  telefono text,
  correo text,
  documento text,
  certificacion text,
  certificacion_vence date,
  notas text,
  activo boolean not null default true,
  creado timestamptz not null default now()
);
create unique index if not exists proveedores_nombre on proveedores(lower(nombre));

-- Activos: clases (gerencia define los campos de cada una), consecutivo del código, historial y documentos.
-- La tabla de activos se sigue llamando «equipos» (y reportes.equipo_id) para no romper instalaciones existentes.
create table if not exists clases_activo (
  id serial primary key,
  nombre text not null,
  sigla text not null,
  grupo text not null default 'equipos',
  campos jsonb not null default '[]',
  obligatorios text[] not null default '{}',
  vida_util_anos numeric,
  activa boolean not null default true,
  orden int not null default 0
);
create unique index if not exists clases_activo_nombre on clases_activo(lower(nombre));
create unique index if not exists clases_activo_sigla on clases_activo(sigla);

create table if not exists consecutivos_activo (
  unidad_id int not null references unidades(id),
  sigla text not null,
  n int not null default 0,
  primary key (unidad_id, sigla)
);

create table if not exists activo_historial (
  id serial primary key,
  equipo_id int not null references equipos(id),
  tipo text not null,
  descripcion text,
  datos jsonb not null default '{}',
  costo numeric not null default 0,
  usuario_id int references usuarios(id),
  nombre_actor text,
  creado timestamptz not null default now()
);
create index if not exists activo_historial_equipo on activo_historial(equipo_id, creado);

create table if not exists activo_documentos (
  id serial primary key,
  equipo_id int not null references equipos(id),
  tipo text not null,
  nombre text,
  archivo text not null,
  mime text not null,
  bytes int not null default 0,
  activo boolean not null default true,
  subido_por int references usuarios(id),
  creado timestamptz not null default now()
);
create index if not exists activo_documentos_equipo on activo_documentos(equipo_id);

-- Cronograma anual: plantillas de formato, planes que se repiten, tareas programadas y lo hecho en cada activo
create table if not exists plantillas (
  id serial primary key,
  nombre text not null,
  codigo text not null,
  version text not null default '01',
  fecha_version date not null default ((now() at time zone 'America/Bogota')::date),
  clase_id int references clases_activo(id),
  actividades jsonb not null default '[]',
  mediciones jsonb not null default '[]',
  campos jsonb not null default '[]',
  fotos text not null default 'opcionales',
  requiere_certificado boolean not null default false,
  referencia text,
  activa boolean not null default true,
  orden int not null default 0
);

create table if not exists planes (
  id serial primary key,
  unidad_id int not null references unidades(id),
  nombre text not null,
  clase_id int references clases_activo(id),
  alcance text not null default 'todos',
  activos int[] not null default '{}',
  frecuencia text not null,
  inicio date,
  cada_dias int,
  fechas_manual text[] not null default '{}',
  duracion_dias int not null default 1,
  responsable_tipo text not null default 'interno',
  responsable_id int references usuarios(id),
  proveedor_id int references proveedores(id),
  plantilla_id int references plantillas(id),
  actividades jsonb not null default '[]',
  mediciones jsonb not null default '[]',
  campos jsonb not null default '[]',
  fotos text not null default 'opcionales',
  materiales text,
  costo_estimado numeric not null default 0,
  dias_aviso int not null default 7,
  activo boolean not null default true,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists planes_unidad on planes(unidad_id);

create table if not exists cronogramas (
  unidad_id int not null references unidades(id),
  anio int not null,
  version int not null default 1,
  actualizado timestamptz not null default now(),
  primary key (unidad_id, anio)
);

create table if not exists tareas_programadas (
  id serial primary key,
  plan_id int not null references planes(id),
  unidad_id int not null references unidades(id),
  codigo text,
  nombre text not null,
  fecha date not null,
  fecha_original date not null,
  motivo_cambio text,
  estado text not null default 'programada',
  activos int[],
  reprogramacion_de int references tareas_programadas(id),
  iniciada_en timestamptz,
  terminada_en timestamptz,
  terminada_por int references usuarios(id),
  verificada_en timestamptz,
  verificada_por int references usuarios(id),
  nota text,
  aviso_en timestamptz,
  aviso_vencida_en timestamptz,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create unique index if not exists tareas_plan_fecha on tareas_programadas(plan_id, fecha_original) where reprogramacion_de is null;
create index if not exists tareas_unidad_fecha on tareas_programadas(unidad_id, fecha);

create table if not exists tarea_activos (
  id serial primary key,
  tarea_id int not null references tareas_programadas(id),
  equipo_id int not null references equipos(id),
  resultado text not null,
  motivo text,
  actividades jsonb not null default '{}',
  mediciones jsonb not null default '{}',
  datos jsonb not null default '{}',
  materiales jsonb not null default '[]',
  costo numeric not null default 0,
  observaciones text,
  estado_final text,
  reporte_id int references reportes(id),
  usuario_id int references usuarios(id),
  nombre_actor text,
  registrado_en timestamptz not null default now(),
  capturado_en timestamptz,
  unique (tarea_id, equipo_id)
);
create index if not exists tarea_activos_equipo on tarea_activos(equipo_id);

create table if not exists tarea_documentos (
  id serial primary key,
  tarea_id int not null references tareas_programadas(id),
  nombre text,
  archivo text not null,
  mime text not null,
  bytes int not null default 0,
  activo boolean not null default true,
  subido_por int references usuarios(id),
  creado timestamptz not null default now()
);

create table if not exists ajustes (
  clave text primary key,
  valor jsonb not null
);

create table if not exists auditoria (
  id bigserial primary key,
  usuario_id int references usuarios(id),
  ip text,
  accion text not null,
  detalle jsonb not null default '{}',
  creado timestamptz not null default now()
);
create index if not exists auditoria_creado on auditoria(creado desc);

create table if not exists listas_chequeo (
  id serial primary key,
  nombre text not null,
  categoria_id int references categorias(id),
  prioridad text not null default 'normal' references prioridades(codigo),
  clase text not null default 'habitacion' check (clase in ('habitacion','area','ambas')),
  orden int not null default 0,
  activo boolean not null default true
);

create table if not exists chequeos (
  id serial primary key,
  ubicacion_id int not null references ubicaciones(id),
  usuario_id int references usuarios(id),
  nombre_actor text,
  resultados jsonb not null,
  reportes int[] not null default '{}',
  creado timestamptz not null default now()
);
create index if not exists chequeos_ubicacion on chequeos(ubicacion_id, creado desc);
`;

// Cambios sobre tablas que ya existen en servidores instalados. Cada sentencia es idempotente.
export const CAMBIOS = `
-- Fase 1 de mejoras: el usuario deja de ser la cédula (la cédula actual pasa a ser el nombre de usuario)
alter table usuarios add column if not exists usuario text;
update usuarios set usuario = lower(cedula) where usuario is null;
alter table usuarios alter column usuario set not null;
alter table usuarios alter column cedula drop not null;
create unique index if not exists usuarios_usuario on usuarios(lower(usuario));
update usuarios set cedula = null where cedula is not null and cedula !~ '^[0-9]{5,12}$';
alter table usuarios add column if not exists cargo text;
alter table usuarios add column if not exists nombres_frecuentes text[] not null default '{}';
alter table usuarios add column if not exists intentos_fallidos int not null default 0;
alter table usuarios add column if not exists bloqueado_hasta timestamptz;
alter table sesiones add column if not exists persona text;
alter table sesiones add column if not exists ip text;
alter table sesiones add column if not exists dispositivo text;
alter table auditoria add column if not exists dispositivo text;
alter table reportes add column if not exists espera_quien text;
alter table reportes add column if not exists espera_proveedor_id int references proveedores(id);
alter table reportes add column if not exists espera_compromiso date;
alter table reportes add column if not exists aviso_compromiso_en timestamptz;
alter table reportes add column if not exists motivo_prioridad text;
alter table notificaciones add column if not exists enlace text;
-- Fase 2 de mejoras: hoja de vida de activos
alter table equipos add column if not exists clase_id int references clases_activo(id);
alter table equipos add column if not exists codigo text;
create unique index if not exists equipos_codigo on equipos(codigo);
alter table equipos add column if not exists estado text not null default 'operativo';
alter table equipos add column if not exists estado_auto boolean not null default false;
alter table equipos add column if not exists capacidad text;
alter table equipos add column if not exists voltaje text;
alter table equipos add column if not exists refrigerante text;
alter table equipos add column if not exists dimensiones text;
alter table equipos add column if not exists material text;
alter table equipos add column if not exists datos jsonb not null default '{}';
alter table equipos add column if not exists proveedor_id int references proveedores(id);
alter table equipos add column if not exists factura text;
alter table equipos add column if not exists valor numeric;
alter table equipos add column if not exists vida_util_anos numeric;
alter table equipos add column if not exists baja_motivo text;
alter table equipos add column if not exists baja_en timestamptz;
alter table equipos add column if not exists aviso_garantia_en timestamptz;
alter table equipos add column if not exists actualizado timestamptz not null default now();
update equipos set estado = 'dado_de_baja' where not activo and estado <> 'dado_de_baja';
-- Fase 3: fotos de antes y después de cada activo dentro de una tarea programada
alter table reporte_fotos add column if not exists tarea_activo_id int references tarea_activos(id);
alter table reportes add column if not exists tarea_programada_id int references tareas_programadas(id);
alter table reportes drop constraint if exists reportes_origen_check;
alter table reportes add constraint reportes_origen_check check (origen in ('manual','preventivo','chequeo','cronograma'));
-- Fase 4: versión del formato con la que se ejecutó cada tarea (los PDF viejos no cambian si el formato sube de versión)
alter table tareas_programadas add column if not exists formato jsonb;
-- 7.1 Avisos por WhatsApp (solo a quien dé su número y acepte)
alter table usuarios add column if not exists telefono text;
alter table usuarios add column if not exists avisos_whatsapp boolean not null default false;
-- 7.2 Venta perdida: tarifa por hora de la unidad y, si difiere, de la habitación
alter table unidades add column if not exists tarifa_hora numeric;
alter table ubicaciones add column if not exists tarifa_hora numeric;
-- 7.3 Costos: mano de obra propia e inventario opcional de repuestos
alter table reportes add column if not exists costo_mano_obra numeric not null default 0;
create table if not exists repuestos (
  id serial primary key,
  nombre text not null,
  unidad_medida text not null default 'und',
  existencia numeric not null default 0,
  minimo numeric not null default 0,
  valor_unitario numeric not null default 0,
  activo boolean not null default true,
  aviso_minimo_en timestamptz,
  creado timestamptz not null default now()
);
create table if not exists repuesto_movimientos (
  id serial primary key,
  repuesto_id int not null references repuestos(id),
  cantidad numeric not null,
  motivo text not null,
  reporte_id int references reportes(id),
  usuario_id int references usuarios(id),
  nombre_actor text,
  creado timestamptz not null default now()
);
create index if not exists repuesto_movimientos_repuesto on repuesto_movimientos(repuesto_id, creado desc);
alter table materiales add column if not exists repuesto_id int references repuestos(id);
-- 7.4 Aviso de certificación de proveedor por vencer
alter table proveedores add column if not exists aviso_certificacion_en date;
-- Fase 5: roles configurables, permisos por usuario y Superadministrador oculto
create table if not exists roles (
  codigo text primary key,
  nombre text not null,
  descripcion text,
  permisos text[] not null default '{}',
  todas_unidades boolean not null default false,
  una_unidad boolean not null default false,
  solo_asignadas boolean not null default false,
  tope int,
  tope_por_unidad int,
  dos_pasos boolean not null default false,
  bloqueado boolean not null default false,
  bloqueo_motivo text,
  inicial boolean not null default false,
  orden int not null default 100,
  creado timestamptz not null default now()
);
alter table usuarios drop constraint if exists usuarios_rol_check;
alter table usuarios add column if not exists permisos_mas text[] not null default '{}';
alter table usuarios add column if not exists permisos_menos text[] not null default '{}';
alter table usuarios add column if not exists suspendido boolean not null default false;
alter table usuarios add column if not exists suspendido_hasta timestamptz;
alter table usuarios add column if not exists suspension_motivo text;
alter table usuarios add column if not exists dos_pasos boolean not null default false;
alter table usuarios add column if not exists totp_secreto text;
alter table usuarios add column if not exists sesiones_celular int not null default 1;
alter table usuarios add column if not exists sesiones_computador int not null default 1;
alter table usuarios add column if not exists proveedor_id int references proveedores(id);
create unique index if not exists un_solo_superadmin on usuarios ((rol)) where rol = 'superadmin';
-- 9.6 Sesiones: un computador y un celular por usuario, sin vencimiento
alter table sesiones add column if not exists ref text;
alter table sesiones add column if not exists tipo text not null default 'computador';
alter table sesiones add column if not exists equipo text;
alter table sesiones add column if not exists ultima_actividad timestamptz not null default now();
alter table sesiones add column if not exists ciudad text;
alter table sesiones add column if not exists navegador text;
create unique index if not exists sesiones_ref on sesiones(ref) where ref is not null;
create table if not exists sesiones_cerradas (
  id text primary key,
  usuario_id int references usuarios(id) on delete cascade,
  motivo text not null,
  detalle jsonb not null default '{}',
  cerrada timestamptz not null default now()
);
create table if not exists equipos_conocidos (
  usuario_id int not null references usuarios(id) on delete cascade,
  equipo text not null,
  primero timestamptz not null default now(),
  ultimo timestamptz not null default now(),
  primary key (usuario_id, equipo)
);
create table if not exists retos_ingreso (
  id text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  secreto_nuevo text,
  intentos int not null default 0,
  expira timestamptz not null
);
-- 10.2.2 Escalamiento de pendientes sin responsable (un aviso por día)
alter table reportes add column if not exists escalado_en date;
-- 12.9 Avisos: uno por pendiente y tipo (se actualiza en vez de repetirse), con unidad para filtrar y marca de resuelto
alter table notificaciones add column if not exists actualizado timestamptz;
alter table notificaciones add column if not exists resuelta boolean not null default false;
alter table notificaciones add column if not exists unidad_id int references unidades(id);
alter table notificaciones add column if not exists veces int not null default 1;
create index if not exists notificaciones_reporte on notificaciones(reporte_id, tipo) where reporte_id is not null;
delete from notificaciones where tipo in ('ingreso_nuevo', 'no_fui_yo');
delete from notificaciones n using notificaciones m where n.reporte_id = m.reporte_id and n.usuario_id = m.usuario_id and n.tipo = m.tipo and n.id < m.id;
update notificaciones n set unidad_id = r.unidad_id from reportes r where r.id = n.reporte_id and n.unidad_id is null;
-- 12.4 Accesorios del activo (control remoto, base, etc.)
alter table equipos add column if not exists accesorios text;
-- 12.8 Repuestos: ficha completa, existencias por bodega (unidad), movimientos tipificados, reservas
alter table repuestos add column if not exists codigo text;
alter table repuestos add column if not exists categoria text;
alter table repuestos add column if not exists marca text;
alter table repuestos add column if not exists proveedor_id int references proveedores(id);
alter table repuestos add column if not exists foto text;
alter table repuestos add column if not exists ubicacion_bodega text;
alter table repuestos add column if not exists compatibles_clases int[] not null default '{}';
alter table repuestos add column if not exists compatibles_activos int[] not null default '{}';
update repuestos set codigo = 'REP-' || lpad(id::text, 4, '0') where codigo is null;
create unique index if not exists repuestos_codigo on repuestos(codigo);
create table if not exists repuesto_existencias (
  repuesto_id int not null references repuestos(id),
  unidad_id int not null references unidades(id),
  cantidad numeric not null default 0,
  aviso_minimo_en timestamptz,
  primary key (repuesto_id, unidad_id)
);
insert into repuesto_existencias (repuesto_id, unidad_id, cantidad)
  select r.id, (select min(id) from unidades), r.existencia from repuestos r
  where r.existencia <> 0 and exists (select 1 from unidades) and not exists (select 1 from repuesto_existencias x where x.repuesto_id = r.id);
alter table repuesto_movimientos add column if not exists tipo text;
alter table repuesto_movimientos add column if not exists unidad_id int references unidades(id);
alter table repuesto_movimientos add column if not exists costo_unitario numeric;
alter table repuesto_movimientos add column if not exists saldo numeric;
alter table repuesto_movimientos add column if not exists costo_promedio numeric;
alter table repuesto_movimientos add column if not exists proveedor_id int references proveedores(id);
alter table repuesto_movimientos add column if not exists factura text;
alter table repuesto_movimientos add column if not exists tarea_activo_id int references tarea_activos(id) on delete set null;
alter table repuesto_movimientos add column if not exists tarea_id int references tareas_programadas(id);
alter table repuesto_movimientos add column if not exists equipo_id int references equipos(id);
alter table repuesto_movimientos add column if not exists instalado boolean not null default false;
alter table repuesto_movimientos add column if not exists otra_unidad_id int references unidades(id);
update repuesto_movimientos set tipo = case motivo when 'consumo' then 'salida' when 'devolucion' then 'reverso' when 'inicial' then 'entrada' else 'ajuste' end where tipo is null;
update repuesto_movimientos m set unidad_id = coalesce((select r.unidad_id from reportes r where r.id = m.reporte_id), (select min(id) from unidades)) where m.unidad_id is null;
create index if not exists repuesto_movimientos_equipo on repuesto_movimientos(equipo_id) where equipo_id is not null;
create table if not exists repuesto_reservas (
  id serial primary key,
  repuesto_id int not null references repuestos(id),
  unidad_id int not null references unidades(id),
  reporte_id int not null references reportes(id),
  cantidad numeric not null check (cantidad > 0),
  usuario_id int references usuarios(id),
  creado timestamptz not null default now(),
  liberada timestamptz,
  motivo_liberada text
);
create index if not exists repuesto_reservas_abiertas on repuesto_reservas(repuesto_id, unidad_id) where liberada is null;
alter table materiales add column if not exists instalado boolean not null default false;
-- 12.7 Herramientas: ficha, préstamos (entrega y devolución), calibración y movimientos
create table if not exists herramientas (
  id serial primary key,
  codigo text not null unique,
  nombre text not null,
  tipo text not null default 'manual' check (tipo in ('manual', 'electrica', 'medicion', 'seguridad')),
  marca text, modelo text, serie text,
  unidad_id int not null references unidades(id),
  bodega text,
  estado text not null default 'disponible' check (estado in ('disponible', 'prestada', 'en_reparacion', 'de_baja')),
  fecha_compra date,
  valor numeric,
  foto text,
  notas text,
  prestada_a int references usuarios(id),
  prestada_desde timestamptz,
  prestada_reporte_id int references reportes(id) on delete set null,
  prestada_tarea_id int references tareas_programadas(id) on delete set null,
  ultima_calibracion date,
  proxima_calibracion date,
  aviso_prestamo_en date,
  aviso_calibracion_en date,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create table if not exists herramienta_movimientos (
  id serial primary key,
  herramienta_id int not null references herramientas(id),
  tipo text not null,
  tecnico_id int references usuarios(id),
  reporte_id int references reportes(id) on delete set null,
  tarea_id int references tareas_programadas(id) on delete set null,
  estado_devolucion text,
  nota text,
  usuario_id int references usuarios(id),
  nombre_actor text,
  creado timestamptz not null default now()
);
create index if not exists herramienta_movimientos_h on herramienta_movimientos(herramienta_id, creado desc);
-- 12.6.7 Documentos generados (para el QR de verificación del pie de cada PDF)
create table if not exists documentos_generados (
  id serial primary key,
  tipo text not null,
  titulo text not null,
  unidad text,
  usuario_id int references usuarios(id) on delete set null,
  generado_por text,
  paginas int,
  creado timestamptz not null default now()
);
-- 13.6 El Superadministrador no es operativo: si quedó como responsable de un pendiente abierto, se le quita
-- (vuelve a «reportado» si estaba solo asignado) y de las tareas del cronograma
update reportes set responsable_id = null, estado = case when estado = 'asignado' then 'reportado' else estado end
  where responsable_id in (select id from usuarios where rol = 'superadmin') and estado not in ('verificado', 'anulado');
update preventivos set responsable_id = null where responsable_id in (select id from usuarios where rol = 'superadmin');
-- Presentación: una unidad y un usuario de prueba aislados (solo se ven entre sí); los repuestos de la prueba, aparte
alter table unidades add column if not exists demostracion boolean not null default false;
alter table usuarios add column if not exists demostracion boolean not null default false;
alter table repuestos add column if not exists demostracion boolean not null default false;
alter table clases_activo add column if not exists demostracion boolean not null default false;
-- El nombre del repuesto es único dentro de cada mundo (real o presentación): la prueba puede tener «Cable 12 AWG» aunque exista el real
drop index if exists repuestos_nombre;
create unique index if not exists repuestos_nombre_mundo on repuestos(lower(nombre), demostracion);
update planes set responsable_id = null where responsable_id in (select id from usuarios where rol = 'superadmin');
-- Mejoras 30/12/2026 (fase 1)
-- §2 Color de cada motel (los que no tienen lo reciben en migrar())
alter table unidades add column if not exists color text;
-- §6 Quién terminó el trabajo (no lo puede verificar), hora de inicio declarada y si se usaron repuestos (null = no se registró)
alter table reportes add column if not exists terminado_por int references usuarios(id);
alter table reportes add column if not exists inicio_declarado boolean not null default false;
alter table reportes add column if not exists uso_repuestos boolean;
-- §7 Rutinas: lo repetitivo, aparte de los daños
alter table unidades add column if not exists consecutivo_rutina int not null default 0;
alter table preventivos add column if not exists lista jsonb;
create table if not exists rutinas (
  id serial primary key,
  codigo text not null unique,
  numero int not null,
  unidad_id int not null references unidades(id),
  ubicacion_id int not null references ubicaciones(id),
  equipo_id int references equipos(id),
  categoria_id int references categorias(id),
  preventivo_id int references preventivos(id) on delete set null,
  titulo text not null,
  descripcion text,
  fecha date not null,
  hasta date not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','hecha','no_realizada')),
  lista jsonb not null default '[]',
  observaciones text,
  responsable_id int references usuarios(id),
  hecha_por int references usuarios(id),
  nombre_actor text,
  hecha_en timestamptz,
  reporte_origen_id int references reportes(id) on delete set null,
  creado timestamptz not null default now()
);
create index if not exists rutinas_fecha on rutinas(unidad_id, fecha desc);
create index if not exists rutinas_pendientes on rutinas(hasta) where estado = 'pendiente';
create unique index if not exists rutinas_origen on rutinas(reporte_origen_id) where reporte_origen_id is not null;
alter table reportes add column if not exists rutina_id int references rutinas(id) on delete set null;
alter table reporte_fotos add column if not exists rutina_id int references rutinas(id);
-- §12 Ingreso sin trabas: intentos de usuarios que no existen (para responder igual), enlaces de primer ingreso, PIN y huella por equipo
create table if not exists intentos_ingreso (
  usuario text primary key,
  intentos int not null default 0,
  bloqueado_hasta timestamptz,
  actualizado timestamptz not null default now()
);
create table if not exists enlaces_acceso (
  id text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  creado_por int references usuarios(id) on delete set null,
  creado timestamptz not null default now(),
  vence timestamptz not null,
  usado_en timestamptz
);
create table if not exists pines (
  usuario_id int not null references usuarios(id) on delete cascade,
  equipo text not null,
  pin_hash text not null,
  intentos int not null default 0,
  creado timestamptz not null default now(),
  primary key (usuario_id, equipo)
);
create table if not exists llaves_huella (
  id text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  equipo text not null,
  clave_publica text not null,
  contador bigint not null default 0,
  creado timestamptz not null default now()
);
create table if not exists retos_huella (
  id text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  equipo text not null,
  tipo text not null,
  expira timestamptz not null
);

-- Solicitud 30/12/2026, fase 2. §5.6 Pedidos de repuesto que salen de un pendiente en espera (Lista de compras)
create table if not exists compras_pedidas (
  id serial primary key,
  unidad_id int not null references unidades(id),
  reporte_id int not null references reportes(id) on delete cascade,
  repuesto_id int references repuestos(id),
  descripcion text not null,
  cantidad numeric(12,3) not null default 1,
  proveedor_id int references proveedores(id),
  compromiso date,
  estado text not null default 'pedida' check (estado in ('pedida', 'recibida', 'cancelada')),
  usuario_id int references usuarios(id) on delete set null,
  nombre_actor text,
  creado timestamptz not null default now(),
  cerrada_en timestamptz,
  cerrada_por int references usuarios(id) on delete set null
);
create index if not exists compras_pedidas_abiertas on compras_pedidas(unidad_id) where estado = 'pedida';
create index if not exists compras_pedidas_reporte on compras_pedidas(reporte_id);
-- §10 «Volvió a fallar»: el reporte nuevo queda unido al que ya se había cerrado
alter table reportes add column if not exists repite_id int references reportes(id) on delete set null;
create index if not exists reportes_repite on reportes(repite_id) where repite_id is not null;
-- Solicitud 30/12/2026, fase 3. §11.6 Lista de marcas (varias formas de escribirla llevan al mismo nombre) y dudas aparte del dato
create table if not exists marcas (
  clave text primary key,
  nombre text not null,
  creado timestamptz not null default now()
);
alter table equipos add column if not exists por_confirmar text;
-- §13 Registro propio de errores: se agrupan por huella, sin datos personales ni contenido de formularios
create table if not exists errores_app (
  id serial primary key,
  huella text not null unique,
  origen text not null check (origen in ('web', 'servidor')),
  mensaje text not null,
  pila text,
  pantalla text,
  version text,
  dispositivo text,
  usuario_id int references usuarios(id) on delete set null,
  veces int not null default 1,
  primero timestamptz not null default now(),
  ultimo timestamptz not null default now(),
  revisado_en timestamptz
);
create index if not exists errores_app_ultimo on errores_app(ultimo desc);
-- §13 Las listas consultan por activo, por unidad y por fecha: sin estos índices se recorría toda la tabla
create index if not exists reportes_equipo on reportes(equipo_id) where equipo_id is not null;
create index if not exists equipos_unidad on equipos(unidad_id);
-- Solicitud 01/01/2027. §3 y §4: lo devuelto («Sigue dañado»), cuándo llegó un cierre hecho sin señal, a quién ya se le
-- pidió revisar (0 a quien reportó, 1 Recepción y Administrador, 2 y 3 recordatorios) y «No aplica» en el equipo
alter table reportes add column if not exists devuelto boolean not null default false;
alter table reportes add column if not exists recibido_en timestamptz;
alter table reportes add column if not exists etapa_revision int not null default 0;
alter table reportes add column if not exists sin_equipo boolean not null default false;
-- §3.5 Cómo estaba el pendiente antes de la última acción, para poder deshacerla unos segundos después
create table if not exists acciones_deshacer (
  reporte_id int primary key references reportes(id) on delete cascade,
  historial_id int not null,
  usuario_id int not null references usuarios(id) on delete cascade,
  accion text not null,
  antes jsonb not null,
  creado timestamptz not null default now()
);
-- §5.1 Colores y textos nuevos de la urgencia, solo donde siguen los de fábrica
update prioridades p set color = n.color, uso = n.uso
  from (values ('muy_urgente', '#C62828', '#C1272D', 'Hay riesgo o no se puede vender.', 'Riesgo para personas%'),
    ('urgente', '#E06A00', '#B84E00', 'Molesta al cliente, pero se puede usar.', 'Afecta la comodidad%'),
    ('normal', '#D9A400', '#D9A400', 'Daño menor que no afecta la venta.', 'Daño menor que no afecta la venta'),
    ('puede_esperar', '#7A8494', '#87979D', 'Pintura, mejoras y detalles.', 'Mejoras, pintura%')) as n(codigo, antes, color, uso, uso_antes)
  where p.codigo = n.codigo and upper(p.color) = n.antes and p.uso like n.uso_antes;
`;

/** Lo que la migración hace con lógica de la aplicación (idempotente, dentro del mismo candado). */
async function completar(c) {
  const { rows: us } = await c.query('select id, nombre, color from unidades order by id');
  const usados = us.map((u) => u.color).filter(Boolean);
  for (const u of us.filter((x) => !x.color)) {
    const color = colorInicial(u.nombre, usados);
    usados.push(color);
    await c.query('update unidades set color = $2 where id = $1 and color is null', [u.id, color]);
  }
  await convertirEnRutinas(c, 'HOL', ['HOL-0004', 'HOL-0005', 'HOL-0006', 'HOL-0007', 'HOL-0009', 'HOL-0010']);
  await ordenarNombres(c);
}

/**
 * §7.6 Pasa a rutina reportes que creó un repetitivo. No borra nada: el reporte queda anulado con el motivo «Pasó a la
 * rutina RUT-…», conserva sus fotos, comentarios e historial, y deja de contar como daño. Solo toca los que de verdad
 * salieron de un repetitivo y que todavía no se han pasado.
 */
export async function convertirEnRutinas(c, sigla, codigos) {
  const { rows } = await c.query(`select r.*, (r.creado at time zone 'America/Bogota')::date as dia, p.lista as lista_prev
    from reportes r join unidades u on u.id = r.unidad_id and u.sigla = $1 left join preventivos p on p.id = r.preventivo_id
    where r.codigo = any($2) and r.origen = 'preventivo' and not exists (select 1 from rutinas x where x.reporte_origen_id = r.id) order by r.numero`, [sigla, codigos]);
  for (const r of rows) {
    const hecha = r.terminado_en != null && ['terminado', 'verificado'].includes(r.estado);
    await c.query('begin');
    try {
      const { rows: [n] } = await c.query('update unidades set consecutivo_rutina = consecutivo_rutina + 1 where id = $1 returning consecutivo_rutina as n', [r.unidad_id]);
      const codigo = codigoRutina(sigla, n.n);
      await c.query(`insert into rutinas (codigo, numero, unidad_id, ubicacion_id, equipo_id, categoria_id, preventivo_id, titulo, descripcion, fecha, hasta, estado, lista, observaciones,
          responsable_id, hecha_por, hecha_en, reporte_origen_id, creado)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [codigo, n.n, r.unidad_id, r.ubicacion_id, r.equipo_id, r.categoria_id, r.preventivo_id, r.titulo, r.descripcion, r.dia, hecha ? 'hecha' : 'no_realizada',
        JSON.stringify(listaDe(r.titulo, r.lista_prev)), r.nota_cierre, r.responsable_id, hecha ? r.responsable_id : null, hecha ? r.terminado_en : null, r.id, r.creado]);
      await c.query(`update reportes set estado = 'anulado', anulado_en = now(), motivo_anulacion = $2, actualizado = now() where id = $1 and estado <> 'anulado'`, [r.id, `Pasó a la rutina ${codigo}`]);
      await c.query('update bloqueos set hasta = now() where reporte_id = $1 and hasta is null', [r.id]);
      await c.query('update notificaciones set resuelta = true, leida = true, actualizado = now() where reporte_id = $1 and not resuelta', [r.id]);
      await c.query(`insert into reporte_historial (reporte_id, accion, de_estado, a_estado, comentario, datos) values ($1, 'a_rutina', $2, 'anulado', $3, '{"automatico": true}')`,
        [r.id, r.estado, `No era un daño: pasó a la rutina ${codigo}.`]);
      await c.query('commit');
    } catch (e) { await c.query('rollback'); throw e; }
  }
  return rows.length;
}

export async function migrar(db) {
  // Un candado evita que dos arranques simultáneos migren a la vez
  const c = await db.connect();
  try {
    await c.query('select pg_advisory_lock(84125)');
    await c.query(ESQUEMA);
    await c.query(CAMBIOS);
    await completar(c);
  } finally {
    await c.query('select pg_advisory_unlock(84125)').catch(() => {});
    c.release();
  }
}

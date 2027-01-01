// Consultas y transformaciones compartidas por los módulos del servidor.
import { AJUSTES_POR_DEFECTO } from './logic/constantes.js';
import { personaCorta, colorInicial } from './logic/unidades.js';

export const SQL_REPORTE = `
select r.*, u.sigla, u.nombre as unidad_nombre, ub.nombre as ubicacion, ub.clase as ubicacion_clase, ub.tipo as ubicacion_tipo,
       c.nombre as categoria, c.icono as categoria_icono,
       resp.nombre as responsable, rep.nombre as reportado_por_nombre, rep.compartido as reportado_compartido,
       rolrep.nombre as reportado_rol, term.nombre as terminado_por_nombre, rut.codigo as rutina_codigo, u.color as unidad_color,
       (select f.id from reporte_fotos f where f.reporte_id = r.id and f.tipo = 'antes' order by f.id limit 1) as foto_id,
       (select count(*) from comentarios k where k.reporte_id = r.id)::int as n_comentarios,
       coalesce((select sum(m.cantidad * m.valor_unitario) from materiales m where m.reporte_id = r.id), 0) + r.costo_contratista + r.costo_mano_obra as costo
  from reportes r
  join unidades u on u.id = r.unidad_id
  join ubicaciones ub on ub.id = r.ubicacion_id
  join categorias c on c.id = r.categoria_id
  left join usuarios resp on resp.id = r.responsable_id
  left join usuarios rep on rep.id = r.reportado_por
  left join roles rolrep on rolrep.codigo = rep.rol
  left join usuarios term on term.id = r.terminado_por
  left join rutinas rut on rut.id = r.rutina_id`;

export function mapReporte(r) {
  const reportadoPor = r.nombre_reportante
    ? (r.reportado_compartido ? personaCorta(r.nombre_reportante, r.reportado_por_nombre, r.reportado_rol) : r.nombre_reportante)
    : r.reportado_por_nombre || (r.origen === 'preventivo' ? 'Mantenimiento preventivo' : null);
  return {
    id: r.id, codigo: r.codigo, numero: r.numero, unidadId: r.unidad_id, sigla: r.sigla, unidad: r.unidad_nombre,
    ubicacionId: r.ubicacion_id, ubicacion: r.ubicacion, ubicacionClase: r.ubicacion_clase, ubicacionTipo: r.ubicacion_tipo,
    categoriaId: r.categoria_id, categoria: r.categoria, categoriaIcono: r.categoria_icono, equipoId: r.equipo_id,
    titulo: r.titulo, descripcion: r.descripcion, prioridad: r.prioridad, horasObjetivo: Number(r.horas_objetivo),
    estado: r.estado, fueraDeServicio: r.fuera_de_servicio, origen: r.origen, preventivoId: r.preventivo_id,
    reportadoPorId: r.reportado_por, reportadoPor, responsableId: r.responsable_id, responsable: r.responsable,
    creado: r.creado, capturadoEn: r.capturado_en, asignadoEn: r.asignado_en, iniciadoEn: r.iniciado_en,
    esperaDesde: r.espera_desde, esperaMotivo: r.espera_motivo, segundosEspera: r.segundos_espera,
    terminadoEn: r.terminado_en, notaCierre: r.nota_cierre, verificadoEn: r.verificado_en, verificacionAuto: r.verificacion_auto,
    anuladoEn: r.anulado_en, motivoAnulacion: r.motivo_anulacion, vecesReabierto: r.veces_reabierto,
    fotoId: r.foto_id ?? null, nComentarios: r.n_comentarios ?? 0, costo: Number(r.costo ?? 0),
    contratista: r.contratista, costoContratista: Number(r.costo_contratista ?? 0), costoManoObra: Number(r.costo_mano_obra ?? 0), actualizado: r.actualizado,
    esperaQuien: r.espera_quien ?? null, esperaProveedorId: r.espera_proveedor_id ?? null, esperaCompromiso: r.espera_compromiso ?? null,
    motivoPrioridad: r.motivo_prioridad ?? null, terminadoPorId: r.terminado_por ?? null, terminadoPor: r.terminado_por_nombre ?? null,
    inicioDeclarado: !!r.inicio_declarado, usoRepuestos: r.uso_repuestos ?? null, rutinaId: r.rutina_id ?? null, rutina: r.rutina_codigo ?? null, repiteId: r.repite_id ?? null,
    devuelto: !!r.devuelto, recibidoEn: r.recibido_en ?? null, etapaRevision: r.etapa_revision ?? 0, sinEquipo: !!r.sin_equipo,
  };
}

export async function leerAjustes(db) {
  const { rows } = await db.query(`select valor from ajustes where clave = 'general'`);
  return { ...AJUSTES_POR_DEFECTO, ...(rows[0]?.valor || {}) };
}

/** El usuario (alias `a`) ve todas las unidades: por su rol o por su ficha. */
// Un usuario de presentación nunca «ve todas»: solo sus unidades de prueba
export const TODAS_SQL = (a = 'u') => `(not ${a}.demostracion and (${a}.todas_unidades or exists (select 1 from roles rr where rr.codigo = ${a}.rol and rr.todas_unidades)))`;
/**
 * El usuario (alias `a`) tiene el permiso, con su rol sin bloquear y sin estar suspendido.
 * `permiso` sale siempre del catálogo del código (nunca de la petición).
 */
export const PERMISO_SQL = (permiso, a = 'u') => {
  if (!/^[a-zA-Z.]+$/.test(permiso)) throw new Error('Permiso inválido');
  return `(${a}.rol <> 'superadmin' and not ${a}.suspendido and not '${permiso}' = any(${a}.permisos_menos)
    and exists (select 1 from roles rr where rr.codigo = ${a}.rol and not rr.bloqueado and ('${permiso}' = any(rr.permisos) or '${permiso}' = any(${a}.permisos_mas))))`;
};
/** Acceso del usuario (alias `a`) a la unidad del parámetro `$n`. */
// «Todas las unidades» no incluye las de presentación: a esas solo llega quien está asignado a ellas
export const UNIDAD_SQL = (n, a = 'u') => `((${TODAS_SQL(a)} and not exists (select 1 from unidades ud where ud.id = $${n} and ud.demostracion))
  or exists (select 1 from usuario_unidades x where x.usuario_id = ${a}.id and x.unidad_id = $${n}))`;

/** Usuarios activos con alguno de los roles y acceso a la unidad (nunca el Superadministrador). */
export async function usuariosDeUnidad(db, unidadId, roles) {
  const { rows } = await db.query(
    `select u.id, u.nombre, u.rol from usuarios u
      where u.activo and not u.suspendido and u.rol = any($2) and u.rol <> 'superadmin' and ${UNIDAD_SQL(1)}
      order by u.nombre`, [unidadId, roles]);
  return rows;
}

/** Quién hizo algo, para mostrar: «Jenny · Recepción» en una cuenta compartida; el nombre, en una personal. */
export const quien = (nombreActor, cuenta, rol) => (nombreActor ? personaCorta(nombreActor, cuenta, rol) : cuenta || null);

export const entero = (v) => (v == null || v === '' ? null : Number.isInteger(Number(v)) ? Number(v) : null);

/** Dirección pública de la app (para los QR): URL_PUBLICA del .env o, si no hay, la de la petición. */
export function urlPublica(req) {
  const env = String(process.env.URL_PUBLICA || '').replace(/\/+$/, '');
  if (/^https?:\/\/[^/]+$/.test(env)) return env;
  return `${req.protocol}://${req.hostname}${req.port && ![80, 443].includes(Number(req.port)) && !String(req.hostname).includes(':') ? `:${req.port}` : ''}`;
}

/**
 * Datos de la empresa para los PDF (razón social, NIT, logo). Gerencia los edita en Configuración.
 * `logo` es el contenido de la imagen (o null).
 */
export async function leerEmpresa(db, dirFotos) {
  const { rows } = await db.query(`select valor from ajustes where clave = 'empresa'`);
  const e = rows[0]?.valor || {};
  let logo = null;
  if (e.logo) {
    try { logo = await import('node:fs/promises').then((f) => f.readFile(`${dirFotos}/${e.logo}`)); } catch { logo = null; }
  }
  // §2.6 Color de cada motel para la franja del encabezado de los PDF
  const { rows: us } = await db.query('select nombre, color from unidades');
  return { colores: Object.fromEntries(us.map((u) => [u.nombre, u.color || colorInicial(u.nombre)])), razonSocial: e.razonSocial || '', nit: e.nit || '', direccion: e.direccion || '', telefono: e.telefono || '', logoArchivo: e.logo || null, logo,
    nombreCorto: e.nombreCorto || e.razonSocial || 'Logbook', unidades: e.unidades || {} };
}

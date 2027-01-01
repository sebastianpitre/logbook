// Pendientes: reportar, tablero con filtros, detalle, flujo de estados, comentarios, costos e historial por ubicación.
import { resolverAvisos } from './notificaciones.js';
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirUnidad, nombreActor } from './auth.js';
import { SQL_REPORTE, mapReporte, usuariosDeUnidad, entero, PERMISO_SQL, UNIDAD_SQL, quien as quienFue } from './comun.js';
import { adjuntarFotos } from './fotos.js';
import { actualizarEstadoPorReportes } from './activos.js';
import { cerrarPedidos, comprasDe, pedirCompra } from './compras.js';
import { moverInventario, valorarMateriales, liberarReservas } from './inventario.js';
import { ABIERTOS, PENDIENTES, ESTADOS, codigoReporte, PRIORIDAD_FUERA_DE_SERVICIO } from './logic/constantes.js';
import { ACCIONES, accionesDisponibles, validarAccion } from './logic/flujo.js';
import { ACCIONES_DESHACER, MARGEN_DESHACER, MINUTOS_DESHACER_ENVIO, SEGUNDOS_DESHACER, compararTareas, cumpleSolo, ordenarPorUrgencia, revisionDesde } from './logic/urgencia.js';
import { esFechaValida, inicioDia, finDia, hoyBogota, formatoFecha } from './logic/fechas.js';
import { P, tiene } from './logic/permisos.js';
import { lugarCorto } from './logic/unidades.js';
import { condiciones, SQL_TEXTO, SQL_LUGAR } from './logic/busqueda.js';
import { auditar } from './auditoria.js';

const ORDEN_PRIORIDAD = '(select orden from prioridades p where p.codigo = r.prioridad)';

/** Etiqueta corta de la ubicación para avisos: «Hab. 101» o «Lavandería». */
export const lugar = lugarCorto;

/** §16.3 Donde busca el tablero: motel, lugar, código, daño, categoría, estado, responsable y quien reportó. */
const TEXTO_REPORTE = SQL_TEXTO(['u.nombre', 'u.sigla', SQL_LUGAR('ub'), 'r.codigo', 'r.titulo', 'r.descripcion', 'c.nombre',
  '(select ur.nombre from usuarios ur where ur.id = r.responsable_id)', 'r.nombre_reportante', '(select ur.nombre from usuarios ur where ur.id = r.reportado_por)']);

export async function leerReporte(db, id) {
  const { rows } = await db.query(`${SQL_REPORTE} where r.id = $1`, [id]);
  return rows[0] ? mapReporte(rows[0]) : null;
}

async function historial(c, { reporteId, usuarioId, nombre = null, accion, de = null, a = null, comentario = null, datos = {} }) {
  const { rows: [h] } = await c.query(`insert into reporte_historial (reporte_id, usuario_id, nombre_actor, accion, de_estado, a_estado, comentario, datos)
    values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`, [reporteId, usuarioId, nombre, accion, de, a, comentario, JSON.stringify(datos)]);
  return h.id;
}

/** §3.5 Cómo está el pendiente antes de una acción que se puede deshacer: la fila, lo que usó, lo pedido y lo reservado. */
async function fotografiar(c, r, fotos) {
  const { rows: [x] } = await c.query(`select to_jsonb(r) as fila,
      (select coalesce(jsonb_agg(jsonb_build_object('descripcion', m.descripcion, 'cantidad', m.cantidad, 'valorUnitario', m.valor_unitario, 'repuestoId', m.repuesto_id, 'instalado', m.instalado) order by m.id), '[]') from materiales m where m.reporte_id = r.id) as materiales,
      (select coalesce(jsonb_agg(p.id), '[]') from compras_pedidas p where p.reporte_id = r.id and p.estado = 'pedida') as pedidos,
      (select coalesce(jsonb_agg(v.id), '[]') from repuesto_reservas v where v.reporte_id = r.id and v.liberada is null) as reservas
    from reportes r where r.id = $1`, [r.id]);
  return { ...x, fotos: fotos || [] };
}

/** La hora real de algo hecho sin señal: entre el reporte y ahora, y de hace dos semanas como mucho. Null si no viene o no vale. */
function horaReal(v, r) {
  const t = v ? Date.parse(v) : NaN;
  if (Number.isNaN(t) || t < Date.now() - 14 * 24 * 3600e3) return null;
  return new Date(Math.min(Date.now(), Math.max(t, new Date(r.capturado_en || r.creado).getTime())));
}

/** Libera la habitación si ningún otro pendiente la tiene bloqueada. */
async function liberarBloqueos(c, reporteId) {
  await c.query('update bloqueos set hasta = now() where reporte_id = $1 and hasta is null', [reporteId]);
}

const limpiarMateriales = (l) => (Array.isArray(l) ? l : [])
  .map((m) => ({ descripcion: String(m.descripcion || '').trim().slice(0, 120), cantidad: Number(m.cantidad) || 0, valorUnitario: Number(m.valorUnitario) || 0,
    repuestoId: Number.isInteger(m.repuestoId) ? m.repuestoId : null, instalado: !!m.instalado }))
  .filter((m) => m.descripcion && m.cantidad > 0 && m.cantidad < 1e6 && m.valorUnitario >= 0 && m.valorUnitario < 1e10);

async function guardarCostos(c, reporteId, usuarioId, { materiales, contratista, costoContratista, costoManoObra }, nombre = null) {
  if (materiales !== undefined) {
    // 12.8.4 Los repuestos del inventario salen de la bodega de la unidad, ligados al pendiente y a su activo, a costo promedio;
    // lo comprado aparte se registra con su descripción y valor
    const { rows: [rp] } = await c.query('select unidad_id, equipo_id from reportes where id = $1', [reporteId]);
    const { rows: antes } = await c.query('select repuesto_id, cantidad, valor_unitario from materiales where reporte_id = $1', [reporteId]);
    await c.query('delete from materiales where reporte_id = $1', [reporteId]);
    const nuevos = await valorarMateriales(c, limpiarMateriales(materiales), antes.map((a) => ({ repuestoId: a.repuesto_id, valorUnitario: a.valor_unitario })));
    for (const m of nuevos) {
      await c.query('insert into materiales (reporte_id, descripcion, cantidad, valor_unitario, usuario_id, repuesto_id, instalado) values ($1, $2, $3, $4, $5, $6, $7)',
        [reporteId, m.descripcion, m.cantidad, m.valorUnitario, usuarioId, m.repuestoId, !!(m.repuestoId && m.instalado)]);
    }
    await moverInventario(c, { unidadId: rp.unidad_id, reporteId, equipoId: rp.equipo_id, usuarioId, nombre,
      antes: antes.map((a) => ({ repuestoId: a.repuesto_id, cantidad: a.cantidad })), despues: nuevos });
  }
  if (contratista !== undefined || costoContratista !== undefined) {
    const valor = Number(costoContratista) || 0;
    if (valor < 0 || valor >= 1e10) throw invalido('Revise el valor del contratista.');
    await c.query('update reportes set contratista = $2, costo_contratista = $3 where id = $1',
      [reporteId, String(contratista || '').trim().slice(0, 120) || null, valor]);
  }
  if (costoManoObra !== undefined) {
    const valor = Number(costoManoObra) || 0;
    if (valor < 0 || valor >= 1e10) throw invalido('Revise el valor de la mano de obra.');
    await c.query('update reportes set costo_mano_obra = $2 where id = $1', [reporteId, valor]);
  }
}

/**
 * Crea un pendiente dentro de una transacción. El consecutivo por unidad sale de un update con bloqueo de fila:
 * dos reportes al mismo tiempo nunca reciben el mismo número, y si algo falla no queda un salto.
 */
export async function crearReporte(c, d) {
  const { rows: [un] } = await c.query('update unidades set consecutivo = consecutivo + 1 where id = $1 returning consecutivo, sigla', [d.unidadId]);
  const codigo = codigoReporte(un.sigla, un.consecutivo);
  const { rows: [p] } = await c.query('select horas_objetivo from prioridades where codigo = $1', [d.prioridad]);
  const estado = d.responsableId ? 'asignado' : 'reportado';
  const { rows: [r] } = await c.query(
    `insert into reportes (unidad_id, numero, codigo, ubicacion_id, categoria_id, equipo_id, titulo, descripcion, prioridad, horas_objetivo, estado,
       fuera_de_servicio, origen, preventivo_id, reportado_por, nombre_reportante, responsable_id, asignado_en, capturado_en, motivo_prioridad, rutina_id, repite_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, case when $17::int is null then null else now() end, $18, $19, $20, $21) returning id`,
    [d.unidadId, un.consecutivo, codigo, d.ubicacionId, d.categoriaId, d.equipoId || null, d.titulo, d.descripcion || null, d.prioridad, p.horas_objetivo, estado,
      !!d.fueraDeServicio, d.origen || 'manual', d.preventivoId || null, d.reportadoPor ?? null, d.nombreReportante || null, d.responsableId || null, d.capturadoEn || null,
      d.motivoPrioridad || null, d.rutinaId || null, d.repiteId || null]);
  if (d.fotos?.length) await adjuntarFotos(c, { ids: d.fotos, usuarioId: d.reportadoPor, reporteId: r.id, tipo: 'antes' });
  await historial(c, { reporteId: r.id, usuarioId: d.reportadoPor ?? null, nombre: d.nombreReportante || null, accion: 'reportar', a: 'reportado',
    comentario: d.origen === 'preventivo' ? 'Creado por el mantenimiento preventivo programado.' : d.origen === 'chequeo' ? 'Creado desde la lista de chequeo.' : null,
    datos: { ...(d.capturadoEn ? { capturadoSinSenal: d.capturadoEn } : {}), ...(d.prioridadSubida ? { prioridadSubida: d.prioridadSubida } : {}),
      ...(d.motivoPrioridad ? { motivoPrioridad: d.motivoPrioridad } : {}), ...(d.repiteId ? { repiteId: d.repiteId } : {}) } });
  if (d.responsableId) await historial(c, { reporteId: r.id, usuarioId: null, accion: 'asignar', de: 'reportado', a: 'asignado', datos: { responsableId: d.responsableId } });
  if (d.fueraDeServicio) await c.query('insert into bloqueos (ubicacion_id, reporte_id) values ($1, $2)', [d.ubicacionId, r.id]);
  return { id: r.id, codigo };
}

/** Avisos al crear: lo muy urgente les llega a jefes y operadores de la unidad; lo asignado, al responsable. */
export async function avisarNuevo(db, notificar, rep, actorId) {
  if (rep.prioridad === 'muy_urgente') {
    await notificar({ usuarios: await usuariosDeUnidad(db, rep.unidadId, ['jefe', 'operador']), excepto: actorId, reporte: rep, tipo: 'muy_urgente',
      motivo: 'Muy urgente', detalle: rep.fueraDeServicio ? 'fuera de servicio' : null });
  }
  if (rep.responsableId) {
    await notificar({ usuarios: [rep.responsableId], excepto: actorId, reporte: rep, tipo: 'asignado', motivo: 'Se lo asignaron' });
  }
}

/** Lista de pendientes con los filtros del tablero (pantalla, impresión y PDF). */
export async function listarReportes(db, u, q) {
  const cond = ['($1::boolean or r.unidad_id = any($2))'];
  const val = [u.todas, u.unidades];
  const add = (sql, v) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };

  const estado = q.estado || 'abiertos';
  const grupos = { abiertos: ABIERTOS, pendientes: PENDIENTES, cerrados: ['verificado'], anulados: ['anulado'] };
  if (estado !== 'todos') {
    const lista = grupos[estado] || String(estado).split(',').filter((e) => ESTADOS.includes(e));
    if (!lista.length) throw invalido('Estado desconocido.');
    add('r.estado = any(?)', lista);
  }
  if (entero(q.unidad)) add('r.unidad_id = ?', entero(q.unidad));
  if (q.prioridad) add('r.prioridad = any(?)', String(q.prioridad).split(','));
  if (entero(q.categoria)) add('r.categoria_id = ?', entero(q.categoria));
  if (entero(q.ubicacion)) add('r.ubicacion_id = ?', entero(q.ubicacion));
  if (q.responsable === 'yo') add('r.responsable_id = ?', u.id);
  else if (q.responsable === 'sin') cond.push('r.responsable_id is null');
  else if (entero(q.responsable)) add('r.responsable_id = ?', entero(q.responsable));
  // Los botones del Tablero: Míos (lo que tengo a cargo o terminé) y Sin tomar
  if (q.ver === 'mios') {
    val.push(u.id);
    cond.push(`(r.responsable_id = $${val.length} or (r.estado = 'terminado' and r.terminado_por = $${val.length}))`);
  } else if (q.ver === 'libres') cond.push('r.responsable_id is null');
  if (entero(q.reportadoPor)) add('r.reportado_por = ?', entero(q.reportadoPor));
  if (entero(q.equipo)) add('r.equipo_id = ?', entero(q.equipo));
  if (entero(q.rutina)) add('r.rutina_id = ?', entero(q.rutina));
  if (q.fuera === '1') cond.push('r.fuera_de_servicio');
  if (esFechaValida(q.desde)) add('r.creado >= ?', new Date(inicioDia(q.desde)));
  if (esFechaValida(q.hasta)) add('r.creado < ?', new Date(finDia(q.hasta)));
  const texto = String(q.q || '').trim().slice(0, 80);
  if (texto) {
    const codigo = /^([A-Za-z0-9]{2,5})-0*(\d{1,9})$/.exec(texto);
    if (codigo) {
      add('u.sigla = ?', codigo[1].toUpperCase());
      add('r.numero = ?', Number(codigo[2]));
    } else {
      // §16.3 Sin tildes ni mayúsculas, y con todas las palabras en cualquier orden
      for (const x of condiciones(texto)) add(`${TEXTO_REPORTE} ~ ?`, x);
    }
  }
  const limite = Math.min(1000, Math.max(1, entero(q.limite) || 300));
  const orden = q.orden === 'recientes' ? 'r.creado desc' : `${ORDEN_PRIORIDAD}, r.creado asc`;
  val.push(limite);
  const { rows } = await db.query(`${SQL_REPORTE} where ${cond.join(' and ')} order by ${orden} limit $${val.length}`, val);
  const { rows: [t] } = await db.query(`select count(*)::int as n from reportes r join ubicaciones ub on ub.id = r.ubicacion_id join unidades u on u.id = r.unidad_id join categorias c on c.id = r.categoria_id where ${cond.join(' and ')}`, val.slice(0, -1));
  let filas = rows.map(mapReporte);
  if (q.solo) { const ahora = Date.now(); filas = filas.filter((r) => cumpleSolo(r, q.solo, ahora)); t.n = filas.length; }
  // En cada urgencia: lo vencido, lo que vence antes y al final lo que está en espera, con cada habitación junta
  if (q.orden !== 'recientes') filas = ordenarPorUrgencia(filas);
  return { total: t.n, filas };
}

export function rutasReportes(app, { db, eventos, notificar, revision }) {
  const emitir = (rep) => eventos.emitir({ tipo: 'reporte', unidadId: rep.unidadId, id: rep.id });

  // ---------- Tablero y búsquedas
  app.get('/api/reportes', async (req) => {
    if (!P.tablero(req.usuario)) throw prohibido();
    const r = await listarReportes(db, req.usuario, req.query);
    await revision.ponerQuienRevisa(r.filas);
    return { ...r, arriba: await loDeArriba(req.usuario) };
  });
  /** Lo que va siempre arriba del Tablero, sin importar los filtros: lo muy urgente que nadie ha tomado y lo que espera mi revisión. */
  async function loDeArriba(u) {
    const visible = '($1::boolean or r.unidad_id = any($2))';
    const { rows: sin } = await db.query(`${SQL_REPORTE} where ${visible} and r.prioridad = 'muy_urgente' and r.responsable_id is null and r.estado = any($3) order by r.creado`, [u.todas, u.unidades, PENDIENTES]);
    // A Recepción y al Administrador les toca lo de su motel; a los demás, solo lo que ellos mismos reportaron
    const { rows: rev } = await db.query(`${SQL_REPORTE} where ${visible} and r.estado = 'terminado' and ($3 or r.reportado_por = $4) order by coalesce(r.recibido_en, r.terminado_en) limit 200`,
      [u.todas, u.unidades, ['recepcion', 'admin'].includes(u.rol), u.id]);
    const revisar = rev.map(mapReporte).filter((r) => accionesDisponibles(r, u).includes('verificar'));
    return { sinAsignar: sin.map(mapReporte), revisar: { n: revisar.length, desde: revisar[0] ? new Date(revisionDesde(revisar[0])) : null, filas: revisar.slice(0, 3) } };
  }

  // Solo para quien trabaja sin ver el Tablero (contratista externo); los demás tienen la vista «Míos»
  app.get('/api/mis-tareas', async (req) => {
    const u = req.usuario;
    if (!P.misTareas(u)) return { mias: [], disponibles: [], porVerificar: [] };
    const { rows: mias } = await db.query(`${SQL_REPORTE} where r.responsable_id = $1 and r.estado = any($2) order by ${ORDEN_PRIORIDAD}, r.creado`, [u.id, PENDIENTES]);
    const { rows: libres } = !tiene(u, 'pendientes.tomar') ? { rows: [] } : await db.query(`${SQL_REPORTE} where r.responsable_id is null and r.estado = 'reportado' and ($1::boolean or r.unidad_id = any($2))
      order by ${ORDEN_PRIORIDAD}, r.creado limit 100`, [u.todas, u.unidades]);
    const { rows: hechas } = await db.query(`${SQL_REPORTE} where r.responsable_id = $1 and r.estado = 'terminado' order by r.terminado_en desc limit 30`, [u.id]);
    // §6.1 Lo terminado por otros que esta persona puede revisar (porque lo reportó o porque le corresponde por su rol)
    const { rows: rev } = await db.query(`${SQL_REPORTE} where r.estado = 'terminado' and r.responsable_id is distinct from $1 and ($2::boolean or r.unidad_id = any($3)) order by r.terminado_en limit 100`,
      [u.id, u.todas, u.unidades]);
    const porRevisar = rev.map(mapReporte).filter((r) => accionesDisponibles(r, u).includes('verificar') && (r.reportadoPorId === u.id || ['recepcion', 'admin'].includes(u.rol)));
    // §5.2 Lo devuelto va primero; después, el mismo orden por urgencia del Tablero. §4.6 Lo que ya terminó dice a quién se espera
    const ahora = Date.now();
    const ordenar = (l) => l.map(mapReporte).sort((a, b) => compararTareas(a, b, ahora));
    return { mias: ordenar(mias), disponibles: ordenar(libres), porVerificar: await revision.ponerQuienRevisa(hechas.map(mapReporte)), porRevisar };
  });

  // ---------- Detalle
  app.get('/api/reportes/:id', async (req) => {
    const rep = await leerReporte(db, Number(req.params.id) || 0);
    if (!rep) throw noEncontrado('El pendiente no existe o fue eliminado.');
    exigirUnidad(req, rep.unidadId);
    await revision.ponerQuienRevisa([rep]);
    const [fotos, hist, coms, mats, equipo, bloqueo] = await Promise.all([
      db.query('select id, tipo, comentario_id, creado from reporte_fotos where reporte_id = $1 order by id', [rep.id]),
      db.query(`select h.*, u.nombre as usuario, rl.nombre as rol from reporte_historial h left join usuarios u on u.id = h.usuario_id left join roles rl on rl.codigo = u.rol where h.reporte_id = $1 order by h.id`, [rep.id]),
      db.query(`select k.*, u.nombre as usuario, rl.nombre as rol from comentarios k left join usuarios u on u.id = k.usuario_id left join roles rl on rl.codigo = u.rol where k.reporte_id = $1 order by k.id`, [rep.id]),
      db.query('select id, descripcion, cantidad, valor_unitario, repuesto_id, instalado from materiales where reporte_id = $1 order by id', [rep.id]),
      rep.equipoId ? db.query('select id, codigo, tipo, nombre, marca, modelo, estado from equipos where id = $1', [rep.equipoId]) : { rows: [] },
      db.query(`select b.reporte_id, b.desde, b.hasta, r.codigo from bloqueos b join reportes r on r.id = b.reporte_id
        where (b.ubicacion_id = $1 and b.hasta is null) or b.reporte_id = $2 order by b.desde`, [rep.ubicacionId, rep.id]),
    ]);
    // §10 Todo lo que se nombra se puede abrir: otros daños abiertos del mismo lugar, fallas anteriores del activo,
    // el repuesto que se espera, a quién llamar, y el reporte anterior si volvió a fallar
    const [otrosAb, fallas, compras, provEspera, cadena] = await Promise.all([
      db.query(`${SQL_REPORTE} where r.ubicacion_id = $1 and r.id <> $2 and r.estado = any($3) order by ${ORDEN_PRIORIDAD}, r.creado limit 20`, [rep.ubicacionId, rep.id, ABIERTOS]),
      rep.equipoId ? db.query(`select id, codigo, titulo, estado, creado from reportes where equipo_id = $1 and id <> $2 and estado <> 'anulado' order by creado desc limit 10`, [rep.equipoId, rep.id]) : { rows: [] },
      comprasDe(db, { reporteId: rep.id, soloAbiertas: false }),
      rep.esperaProveedorId ? db.query('select id, nombre, contacto, telefono from proveedores where id = $1', [rep.esperaProveedorId]) : { rows: [] },
      db.query('select id, codigo, titulo, creado, estado from reportes where id = $1 or repite_id = $2 order by id', [rep.repiteId ?? 0, rep.id]),
    ]);
    const corto = (x) => ({ id: x.id, codigo: x.codigo, titulo: x.titulo, estado: x.estado, creado: x.creado });
    // 6.4: el tiempo de bloqueo se muestra solo en el pendiente que bloqueó la habitación; los demás dicen quién la tiene bloqueada
    const propios = bloqueo.rows.filter((b) => b.reporte_id === rep.id);
    const abiertoPropio = propios.find((b) => b.hasta == null);
    const otros = bloqueo.rows.filter((b) => b.reporte_id !== rep.id && b.hasta == null);
    const fotosPorComentario = new Map();
    for (const f of fotos.rows.filter((x) => x.comentario_id)) fotosPorComentario.set(f.comentario_id, [...(fotosPorComentario.get(f.comentario_id) || []), f.id]);
    return {
      ...rep,
      fotos: fotos.rows.filter((f) => !f.comentario_id).map((f) => ({ id: f.id, tipo: f.tipo, creado: f.creado })),
      historial: hist.rows.map((h) => ({ id: h.id, accion: h.accion, de: h.de_estado, a: h.a_estado, comentario: h.comentario, datos: h.datos,
        creado: h.creado, usuario: quienFue(h.nombre_actor, h.usuario, h.rol) })),
      comentarios: coms.rows.map((k) => ({ id: k.id, texto: k.texto, creado: k.creado, usuarioId: k.usuario_id,
        usuario: quienFue(k.nombre_actor, k.usuario, k.rol), fotos: fotosPorComentario.get(k.id) || [] })),
      materiales: mats.rows.map((m) => ({ id: m.id, descripcion: m.descripcion, cantidad: Number(m.cantidad), valorUnitario: Number(m.valor_unitario), repuestoId: m.repuesto_id, instalado: m.instalado })),
      equipo: equipo.rows[0] || null,
      otrosAbiertos: otrosAb.rows.map(mapReporte).map((x) => ({ ...corto(x), prioridad: x.prioridad })),
      fallasActivo: fallas.rows.map(corto),
      compras: compras.map((x) => ({ id: x.id, repuestoId: x.repuestoId, descripcion: x.descripcion, cantidad: x.cantidad, unidadMedida: x.unidadMedida, estado: x.estado, proveedor: x.proveedor, telefono: x.telefono })),
      proveedorEspera: provEspera.rows[0] || null,
      repiteA: cadena.rows.filter((x) => x.id === rep.repiteId).map(corto)[0] || null,
      repetidoEn: cadena.rows.filter((x) => x.id !== rep.repiteId).map(corto),
      puedeActivo: ABIERTOS.includes(rep.estado) && (tiene(req.usuario, 'pendientes.asignar') || rep.responsableId === req.usuario.id || (rep.reportadoPorId === req.usuario.id && !req.usuario.compartido)),
      puedeRepetir: ['verificado', 'terminado'].includes(rep.estado) && P.reportar(req.usuario),
      habitacionBloqueadaDesde: abiertoPropio?.desde || null,
      segundosBloqueo: propios.filter((b) => b.hasta).reduce((t, b) => t + (new Date(b.hasta) - new Date(b.desde)) / 1000, 0),
      bloqueadaPor: abiertoPropio ? [] : [...new Map(otros.map((b) => [b.reporte_id, { id: b.reporte_id, codigo: b.codigo }])).values()],
      acciones: accionesDisponibles(rep, req.usuario),
      deshacerEnvioHasta: puedeDeshacerEnvio(rep, req.usuario) ? new Date(new Date(rep.creado).getTime() + MINUTOS_DESHACER_ENVIO * 60e3) : null,
      puedeCostos: P.materiales(req.usuario) && rep.estado !== 'anulado' && (tiene(req.usuario, 'pendientes.asignar') || rep.responsableId === req.usuario.id),
    };
  });

  // ---------- Reportar daño
  app.post('/api/reportes', { schema: { body: { type: 'object', required: ['ubicacionId', 'categoriaId', 'titulo', 'prioridad', 'fotos'], additionalProperties: false, properties: {
    unidadId: { type: 'integer' }, ubicacionId: { type: 'integer' }, categoriaId: { type: 'integer' }, equipoId: { type: ['integer', 'null'] },
    titulo: { type: 'string', minLength: 3, maxLength: 80 }, descripcion: { type: ['string', 'null'], maxLength: 1000 }, prioridad: { type: 'string', maxLength: 20 },
    fotos: { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 3 }, fueraDeServicio: { type: 'boolean' },
    nombreReportante: { type: ['string', 'null'], maxLength: 80 }, capturadoEn: { type: ['string', 'null'], maxLength: 40 },
    motivoPrioridad: { type: ['string', 'null'], maxLength: 300 }, rutinaId: { type: ['integer', 'null'] }, repiteId: { type: ['integer', 'null'] } } } } }, async (req) => {
    const u = req.usuario;
    const b = req.body;
    if (!P.reportar(u)) throw prohibido('No tiene permiso para reportar daños.');
    if (b.fueraDeServicio && !P.fueraServicio(u)) throw prohibido('No tiene permiso para marcar habitaciones fuera de servicio.');
    const { rows: [ub] } = await db.query('select ub.*, un.activa as unidad_activa from ubicaciones ub join unidades un on un.id = ub.unidad_id where ub.id = $1', [b.ubicacionId]);
    if (!ub || !ub.activa || !ub.unidad_activa) throw invalido('La ubicación no existe o está desactivada.');
    if (b.unidadId && b.unidadId !== ub.unidad_id) throw invalido('La ubicación no pertenece a esa unidad.');
    exigirUnidad(req, ub.unidad_id);
    const { rows: [cat] } = await db.query('select activa from categorias where id = $1', [b.categoriaId]);
    if (!cat?.activa) throw invalido('Elija una categoría válida.');
    const { rows: [pri] } = await db.query('select codigo from prioridades where codigo = $1', [b.prioridad]);
    if (!pri) throw invalido('Elija qué tan urgente es.');
    if (b.fueraDeServicio && ub.clase !== 'habitacion') throw invalido('Solo una habitación puede quedar fuera de servicio.');
    const nombre = nombreActor(u, b.nombreReportante);
    if (u.compartido && !nombre) throw invalido('Escriba el nombre de quien reporta.');
    // 6.1: una habitación fuera de servicio es «Muy urgente». Para dejar una prioridad menor hay que escribir por qué.
    let prioridad = b.prioridad, motivoPrioridad = null, prioridadSubida = null;
    if (b.fueraDeServicio && prioridad !== PRIORIDAD_FUERA_DE_SERVICIO) {
      const m = b.motivoPrioridad?.trim() || '';
      if (m.length >= 5) motivoPrioridad = m;
      else { prioridadSubida = prioridad; prioridad = PRIORIDAD_FUERA_DE_SERVICIO; }
    }
    if (b.equipoId) {
      const { rows: [eq] } = await db.query('select unidad_id from equipos where id = $1 and activo', [b.equipoId]);
      if (!eq || eq.unidad_id !== ub.unidad_id) throw invalido('El equipo no pertenece a esa unidad.');
    }
    // §7.5 Daño encontrado durante una rutina: queda unido a ella
    if (b.rutinaId) {
      const { rows: [ru] } = await db.query('select unidad_id from rutinas where id = $1', [b.rutinaId]);
      if (!ru || ru.unidad_id !== ub.unidad_id) throw invalido('La rutina no es de esa unidad.');
    }
    // §10 «Volvió a fallar»: queda unido al que ya se cerró, que tiene que ser del mismo lugar
    if (b.repiteId) {
      const { rows: [ant] } = await db.query('select ubicacion_id from reportes where id = $1', [b.repiteId]);
      if (!ant || ant.ubicacion_id !== ub.id) throw invalido('El reporte anterior no es de ese lugar.');
    }
    let capturadoEn = null;
    if (b.capturadoEn) {
      const t = Date.parse(b.capturadoEn);
      if (!Number.isNaN(t) && t < Date.now() + 5 * 60e3 && t > Date.now() - 14 * 24 * 3600e3) capturadoEn = new Date(t);
    }
    const creado = await tx(db, (c) => crearReporte(c, {
      unidadId: ub.unidad_id, ubicacionId: ub.id, categoriaId: b.categoriaId, equipoId: b.equipoId, titulo: b.titulo.trim(), descripcion: b.descripcion?.trim(),
      prioridad, fotos: b.fotos, fueraDeServicio: !!b.fueraDeServicio, reportadoPor: u.id, nombreReportante: nombre, capturadoEn, motivoPrioridad, prioridadSubida, rutinaId: b.rutinaId, repiteId: b.repiteId,
    }));
    const rep = await leerReporte(db, creado.id);
    await actualizarEstadoPorReportes(db, rep.equipoId);
    emitir(rep);
    await avisarNuevo(db, notificar, rep, u.id);
    return rep;
  });

  // §4.6 Decir de qué activo es el daño, después de reportarlo (o corregirlo)
  app.put('/api/reportes/:id/activo', { schema: { body: { type: 'object', required: ['equipoId'], additionalProperties: false, properties: { equipoId: { type: ['integer', 'null'] } } } } }, async (req) => {
    const u = req.usuario;
    const rep = await leerReporte(db, Number(req.params.id) || 0);
    if (!rep) throw noEncontrado('El pendiente no existe o fue eliminado.');
    exigirUnidad(req, rep.unidadId);
    if (!(tiene(u, 'pendientes.asignar') || rep.responsableId === u.id || rep.reportadoPorId === u.id)) throw prohibido();
    if (!ABIERTOS.includes(rep.estado)) throw invalido('El pendiente ya está cerrado.');
    let eq = null;
    if (req.body.equipoId) {
      ({ rows: [eq] } = await db.query('select id, codigo, nombre from equipos where id = $1 and activo and ubicacion_id = $2', [req.body.equipoId, rep.ubicacionId]));
      if (!eq) throw invalido('Ese activo no está en este lugar.');
    }
    await db.query('update reportes set equipo_id = $2, actualizado = now() where id = $1', [rep.id, eq?.id || null]);
    await historial(db, { reporteId: rep.id, usuarioId: u.id, nombre: nombreActor(u), accion: 'activo', de: rep.estado, a: rep.estado, comentario: eq ? `${eq.codigo} · ${eq.nombre}` : 'Sin activo' });
    for (const id of new Set([rep.equipoId, eq?.id])) if (id) await actualizarEstadoPorReportes(db, id);
    emitir(rep);
    return leerReporte(db, rep.id);
  });

  // ---------- Flujo de estados
  const esquemaAccion = { type: 'object', additionalProperties: false, properties: {
    responsableId: { type: ['integer', 'null'] }, motivo: { type: 'string', maxLength: 300 }, comentario: { type: 'string', maxLength: 1000 },
    nota: { type: 'string', maxLength: 1000 }, fotos: { type: 'array', items: { type: 'integer' }, maxItems: 3 }, prioridad: { type: 'string', maxLength: 20 },
    nombre: { type: ['string', 'null'], maxLength: 80 }, materiales: { type: 'array', maxItems: 40 }, contratista: { type: ['string', 'null'], maxLength: 120 },
    costoContratista: { type: ['number', 'null'] }, costoManoObra: { type: ['number', 'null'] }, quien: { type: ['string', 'null'], maxLength: 120 }, proveedorId: { type: ['integer', 'null'] },
    repuesto: { type: ['object', 'null'], additionalProperties: false, properties: { repuestoId: { type: ['integer', 'null'] }, descripcion: { type: ['string', 'null'], maxLength: 120 }, cantidad: { type: 'number', exclusiveMinimum: 0, maximum: 1e6 } } },
    compromiso: { type: ['string', 'null'], maxLength: 10 }, inicioEn: { type: ['string', 'null'], maxLength: 40 }, usoRepuestos: { type: ['boolean', 'null'] },
    equipoId: { type: ['integer', 'null'] }, sinEquipo: { type: 'boolean' }, terminadoEn: { type: ['string', 'null'], maxLength: 40 } } };

  // §3.5 Deshacer la última acción (Tomar, Iniciar, Reanudar o Terminar), unos segundos después y solo si nada más pasó
  app.post('/api/reportes/:id/deshacer', { schema: { body: { type: 'object', additionalProperties: false, properties: {} } } }, async (req) => {
    const u = req.usuario;
    const hecho = await tx(db, async (c) => {
      const { rows: [r] } = await c.query('select * from reportes where id = $1 for update', [Number(req.params.id) || 0]);
      if (!r) throw noEncontrado('El pendiente no existe o fue eliminado.');
      exigirUnidad(req, r.unidad_id);
      const { rows: [d] } = await c.query(`select d.*, d.creado > now() - make_interval(secs => $3) as a_tiempo,
          (select max(h.id) from reporte_historial h where h.reporte_id = d.reporte_id) = d.historial_id as es_lo_ultimo
        from acciones_deshacer d where d.reporte_id = $1 and d.usuario_id = $2`, [r.id, u.id, SEGUNDOS_DESHACER + MARGEN_DESHACER]);
      if (!d || !d.a_tiempo || !d.es_lo_ultimo) throw invalido('Ya no se puede deshacer.');
      const { fila, materiales, pedidos, reservas, fotos } = d.antes;
      if (d.accion === 'terminar') {
        await guardarCostos(c, r.id, u.id, { materiales, contratista: fila.contratista, costoContratista: fila.costo_contratista, costoManoObra: fila.costo_mano_obra }, nombreActor(u));
        await c.query(`update repuesto_reservas set liberada = null, motivo_liberada = null where id = any($1) and motivo_liberada = 'usada'`, [reservas]);
        // Las fotos vuelven a quedar sueltas: así el borrador de Terminar las conserva
        await c.query('update reporte_fotos set reporte_id = null where id = any($1) and reporte_id = $2', [fotos, r.id]);
      }
      if (pedidos.length) await c.query(`update compras_pedidas set estado = 'pedida', cerrada_en = null, cerrada_por = null where id = any($1)`, [pedidos]);
      await c.query(`update reportes r set (estado, responsable_id, asignado_en, iniciado_en, inicio_declarado, espera_desde, segundos_espera, terminado_en, terminado_por, uso_repuestos, nota_cierre,
          devuelto, recibido_en, etapa_revision, sin_equipo, equipo_id, actualizado)
        = (select x.estado, x.responsable_id, x.asignado_en, x.iniciado_en, x.inicio_declarado, x.espera_desde, x.segundos_espera, x.terminado_en, x.terminado_por, x.uso_repuestos, x.nota_cierre,
          x.devuelto, x.recibido_en, x.etapa_revision, x.sin_equipo, x.equipo_id, now() from jsonb_populate_record(null::reportes, $2) x) where r.id = $1`, [r.id, JSON.stringify(fila)]);
      await historial(c, { reporteId: r.id, usuarioId: u.id, nombre: nombreActor(u), accion: 'deshacer', de: r.estado, a: fila.estado, datos: { accion: d.accion } });
      await c.query('delete from acciones_deshacer where reporte_id = $1', [r.id]);
      return { id: r.id, equipoId: r.equipo_id };
    });
    const rep = await leerReporte(db, hecho.id);
    for (const e of new Set([hecho.equipoId, rep.equipoId])) await actualizarEstadoPorReportes(db, e);
    emitir(rep);
    eventos.emitir({ tipo: 'inventario', unidadId: rep.unidadId });
    await resolverAvisos(db, rep.id);
    return rep;
  });

  /** §2 Quien reportó puede deshacer el envío durante 10 minutos, mientras nadie lo haya tomado. */
  const puedeDeshacerEnvio = (r, u) => r.estado === 'reportado' && !r.responsableId && r.reportadoPorId === u.id && P.reportar(u)
    && Date.now() - new Date(r.creado).getTime() < MINUTOS_DESHACER_ENVIO * 60e3;
  app.post('/api/reportes/:id/deshacer-envio', { schema: { body: { type: 'object', additionalProperties: false, properties: {} } } }, async (req) => {
    const u = req.usuario;
    const rep = await tx(db, async (c) => {
      const { rowCount } = await c.query('select 1 from reportes where id = $1 for update', [Number(req.params.id) || 0]);
      if (!rowCount) throw noEncontrado('El pendiente no existe o fue eliminado.');
      const r = await leerReporte(c, Number(req.params.id));
      exigirUnidad(req, r.unidadId);
      if (r.reportadoPorId !== u.id) throw prohibido('Solo quien reportó puede deshacer el envío.');
      if (!puedeDeshacerEnvio(r, u)) throw invalido(r.responsableId || r.estado !== 'reportado' ? 'Ya lo tomaron: pida que lo anulen si no era.' : `Ya pasaron ${MINUTOS_DESHACER_ENVIO} minutos: pida que lo anulen si no era.`);
      // No se borra: queda anulado con su número. Las fotos vuelven a quedar sueltas, para corregir el reporte y enviarlo de nuevo
      const { rows: fotos } = await c.query(`update reporte_fotos set reporte_id = null where reporte_id = $1 and tipo = 'antes' and subido_por = $2 returning id`, [r.id, u.id]);
      const motivo = 'Quien lo reportó deshizo el envío.';
      await c.query(`update reportes set estado = 'anulado', anulado_en = now(), motivo_anulacion = $2, actualizado = now() where id = $1`, [r.id, motivo]);
      await liberarBloqueos(c, r.id);
      await historial(c, { reporteId: r.id, usuarioId: u.id, nombre: nombreActor(u), accion: 'anular', de: r.estado, a: 'anulado', comentario: motivo, datos: { deshizoEnvio: true } });
      return { ...r, fotos: fotos.map((f) => f.id) };
    });
    await actualizarEstadoPorReportes(db, rep.equipoId);
    emitir(rep);
    await resolverAvisos(db, rep.id);
    return { ok: true, fotos: rep.fotos };
  });

  app.post('/api/reportes/:id/:accion', { schema: { body: esquemaAccion } }, async (req) => {
    const accion = req.params.accion;
    if (!ACCIONES[accion] || accion === 'comentar') throw noEncontrado('Acción desconocida.');
    return aplicarAccion(req, Number(req.params.id) || 0, accion, req.body || {});
  });

  // §11.1 Asignar o cambiar la prioridad de varios a la vez. Cada uno pasa por las mismas reglas que si se hiciera solo;
  // los que no se puedan (ya cerrados, persona sin ese motel…) se informan y los demás quedan hechos.
  app.post('/api/pendientes/lote', { schema: { body: { type: 'object', required: ['ids', 'accion'], additionalProperties: false, properties: {
    ids: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'integer' } }, accion: { enum: ['asignar', 'prioridad'] },
    responsableId: { type: 'integer' }, prioridad: { type: 'string', maxLength: 20 } } } } }, async (req) => {
    const { accion, responsableId, prioridad } = req.body;
    if (!tiene(req.usuario, accion === 'asignar' ? 'pendientes.asignar' : 'pendientes.prioridad')) throw prohibido();
    if (accion === 'asignar' ? !responsableId : !prioridad) throw invalido('Elija el valor nuevo.');
    const ids = [...new Set(req.body.ids)];
    const { rows } = await db.query('select id, codigo, unidad_id, responsable_id, prioridad from reportes where id = any($1)', [ids]);
    for (const id of new Set(rows.map((r) => r.unidad_id))) exigirUnidad(req, id);
    let cambiados = 0;
    const omitidos = [];
    for (const id of ids) {
      const r = rows.find((x) => x.id === id);
      if (!r) { omitidos.push({ codigo: null, motivo: 'no existe o fue eliminado' }); continue; }
      if (accion === 'asignar' ? r.responsable_id === responsableId : r.prioridad === prioridad) continue; // ya estaba así
      try { await aplicarAccion(req, id, accion, accion === 'asignar' ? { responsableId } : { prioridad }); cambiados++; } catch (e) {
        if (!(e.statusCode < 500)) throw e;
        omitidos.push({ codigo: r.codigo, motivo: e.message });
      }
    }
    if (cambiados) {
      const { rows: [n] } = accion === 'asignar' ? await db.query('select nombre from usuarios where id = $1', [responsableId]) : await db.query('select nombre from prioridades where codigo = $1', [prioridad]);
      await auditar(db, req, 'pendientes_lote', { campo: accion === 'asignar' ? 'responsableId' : 'prioridad', valor: n?.nombre, cantidad: cambiados,
        unidadId: new Set(rows.map((r) => r.unidad_id)).size === 1 ? rows[0].unidad_id : undefined });
    }
    return { cambiados, omitidos };
  });

  async function aplicarAccion(req, id, accion, b) {
    const u = req.usuario;
    const nombre = nombreActor(u, b.nombre);
    const resultado = await tx(db, async (c) => {
      const { rows: [r] } = await c.query('select * from reportes where id = $1 for update', [id]);
      if (!r) throw noEncontrado('El pendiente no existe o fue eliminado.');
      exigirUnidad(req, r.unidad_id);
      const { rows: [bq] } = await c.query('select count(*)::int as n from bloqueos where reporte_id = $1 and hasta is null', [r.id]);
      const actual = { estado: r.estado, responsableId: r.responsable_id, prioridad: r.prioridad, fueraDeServicio: bq.n > 0, reportadoPorId: r.reportado_por, terminadoPorId: r.terminado_por };
      const v = validarAccion(accion, actual, u, b);
      if (v.error) throw invalido(v.error);
      if (['verificar', 'reabrir'].includes(accion) && u.compartido && !nombre) throw invalido('Escriba su nombre.');
      const sets = ['estado = $2', 'responsable_id = $3', 'actualizado = now()'];
      const val = [r.id, v.estado, v.responsableId];
      const set = (sql, x) => { val.push(x); sets.push(sql.replace('?', `$${val.length}`)); };
      let comentario = null;
      const datos = {};
      const antes = ACCIONES_DESHACER.includes(accion) ? await fotografiar(c, r, b.fotos) : null;
      const salirDeEspera = (hasta = null) => {
        if (r.estado !== 'en_espera' || !r.espera_desde) return;
        set('segundos_espera = segundos_espera + greatest(0, extract(epoch from coalesce(?::timestamptz, now()) - espera_desde))::int', hasta); sets.push('espera_desde = null');
      };

      switch (accion) {
        case 'asignar': {
          const { rows: [p] } = await c.query(`select p.id, p.nombre from usuarios p where p.id = $1 and p.activo and ${PERMISO_SQL('pendientes.trabajar', 'p')} and ${UNIDAD_SQL(2, 'p')}`, [v.responsableId, r.unidad_id]);
          if (!p) throw invalido('Esa persona no puede recibir trabajos de esta unidad.');
          if (r.estado === 'reportado' || r.responsable_id !== v.responsableId) sets.push('asignado_en = now()');
          datos.responsableId = p.id; datos.responsable = p.nombre; datos.anterior = r.responsable_id;
          break;
        }
        case 'tomar': sets.push('asignado_en = now()'); datos.responsableId = u.id; break;
        case 'iniciar': sets.push('iniciado_en = coalesce(iniciado_en, now())'); if (!r.asignado_en) sets.push('asignado_en = now()'); break;
        case 'esperar': {
          // 6.3: de quién se espera (proveedor del directorio o texto) y hasta cuándo se comprometió
          if (b.compromiso < hoyBogota()) throw invalido('La fecha de compromiso no puede ser anterior a hoy.');
          let quien = b.quien?.trim() || null, proveedorId = null;
          if (b.proveedorId) {
            const { rows: [pv] } = await c.query('select id, nombre from proveedores where id = $1 and activo', [b.proveedorId]);
            if (!pv) throw invalido('El proveedor no existe o está inactivo.');
            proveedorId = pv.id; quien = pv.nombre;
          }
          // §5.6 Por repuesto: el pedido aparece en la Lista de compras y, cuando llegue, el pendiente vuelve solo
          let motivo = b.motivo?.trim();
          if (b.repuesto) {
            const p = await pedirCompra(c, { reporte: r, repuesto: b.repuesto, proveedorId, compromiso: b.compromiso, usuarioId: u.id, nombre });
            motivo = `Repuesto: ${p.descripcion}`; quien = quien || 'quien compra los repuestos';
            Object.assign(datos, { repuesto: p.descripcion, repuestoId: p.repuestoId, cantidad: p.cantidad });
          }
          sets.push('espera_desde = now()', 'aviso_compromiso_en = null');
          set('espera_motivo = ?', motivo); set('espera_quien = ?', quien); set('espera_proveedor_id = ?', proveedorId); set('espera_compromiso = ?', b.compromiso);
          comentario = `${motivo} · Espera a: ${quien} · Compromiso: ${formatoFecha(b.compromiso)}`;
          Object.assign(datos, { quien, proveedorId, compromiso: b.compromiso });
          break;
        }
        case 'reanudar': salirDeEspera(); await cerrarPedidos(c, r.id, u.id); break;
        case 'terminar': {
          // §5.5 Lo que estaba en espera se puede terminar directo
          // §3.3 Lo que se terminó sin señal llega después: vale la hora real en que se terminó; la espera de la revisión cuenta desde ahora
          const fin = horaReal(b.terminadoEn, r);
          salirDeEspera(fin); await cerrarPedidos(c, r.id, u.id);
          if (fin) { set('terminado_en = ?', fin); datos.capturadoSinSenal = fin.toISOString(); } else sets.push('terminado_en = now()');
          sets.push(`recibido_en = ${fin ? 'now()' : 'null'}`, 'etapa_revision = 0', 'devuelto = false');
          set('terminado_por = ?', u.id);
          // §3.7 El equipo al que se le hizo el trabajo, o «No aplica»
          if (b.equipoId) {
            const { rows: [eq] } = await c.query('select id, codigo, nombre from equipos where id = $1 and activo and unidad_id = $2', [b.equipoId, r.unidad_id]);
            if (!eq) throw invalido('Ese equipo no es de este motel.');
            set('equipo_id = ?', eq.id); sets.push('sin_equipo = false');
            datos.equipoId = eq.id; datos.equipo = `${eq.codigo} · ${eq.nombre}`;
            await c.query('update reportes set equipo_id = $2 where id = $1', [r.id, eq.id]); // los repuestos que salgan quedan en su hoja de vida
          } else if (b.sinEquipo) { sets.push('sin_equipo = true'); datos.sinEquipo = true; }
          // §6.3 La hora real en que empezó, si la persona la corrigió (nunca antes del reporte ni en el futuro)
          if (b.inicioEn) {
            const t = Date.parse(b.inicioEn);
            if (Number.isNaN(t) || t > Date.now() + 60000) throw invalido('Revise la hora en que empezó.');
            const inicio = new Date(Math.min(fin?.getTime() ?? Date.now(), Math.max(t, new Date(r.capturado_en || r.creado).getTime())));
            set('iniciado_en = ?', inicio); sets.push('inicio_declarado = true');
            datos.inicio = inicio.toISOString();
          } else if (fin) set('iniciado_en = least(iniciado_en, ?)', fin);
          else sets.push('iniciado_en = coalesce(iniciado_en, now())');
          // §6.4 «No» es distinto de «no se registró»
          if (typeof b.usoRepuestos === 'boolean' || limpiarMateriales(b.materiales).length) {
            datos.usoRepuestos = limpiarMateriales(b.materiales).length > 0 || b.usoRepuestos;
            set('uso_repuestos = ?', datos.usoRepuestos);
          }
          set('nota_cierre = ?', b.nota.trim()); comentario = b.nota.trim();
          await adjuntarFotos(c, { ids: b.fotos, usuarioId: u.id, reporteId: r.id, tipo: 'despues' });
          if (b.materiales !== undefined || b.contratista !== undefined || b.costoContratista !== undefined || b.costoManoObra !== undefined) {
            await guardarCostos(c, r.id, u.id, b, nombre);
            datos.materiales = limpiarMateriales(b.materiales).length;
          }
          break;
        }
        case 'devolver':
          // §3.4 Queda como recién reportado, para que otro lo tome. Si esperaba un repuesto, el pedido sigue en la Lista de compras
          salirDeEspera(); sets.push('asignado_en = null', 'iniciado_en = null', 'inicio_declarado = false');
          comentario = b.motivo.trim(); datos.anterior = r.responsable_id;
          break;
        case 'verificar': sets.push('verificado_en = now()', 'verificacion_auto = false'); set('verificado_por = ?', u.id); await liberarBloqueos(c, r.id); await liberarReservas(c, r.id, 'pendiente verificado'); break;
        case 'reabrir':
          sets.push('veces_reabierto = veces_reabierto + 1', 'terminado_en = null', 'verificado_en = null', 'verificado_por = null', 'verificacion_auto = false', 'aviso_vencido_en = null');
          sets.push('terminado_por = null', 'inicio_declarado = false', 'recibido_en = null', 'etapa_revision = 0');
          // §4.5 «Sigue dañado» vuelve al mismo técnico, de primero en su lista
          if (r.estado === 'terminado') sets.push('devuelto = true');
          comentario = b.comentario.trim();
          if (b.fotos?.length) {
            const { rows: [k] } = await c.query('insert into comentarios (reporte_id, usuario_id, nombre_actor, texto) values ($1, $2, $3, $4) returning id', [r.id, u.id, nombre, comentario]);
            await adjuntarFotos(c, { ids: b.fotos, usuarioId: u.id, reporteId: r.id, tipo: 'comentario', comentarioId: k.id });
          }
          if (r.estado === 'verificado' && r.fuera_de_servicio) await c.query('insert into bloqueos (ubicacion_id, reporte_id) values ($1, $2)', [r.ubicacion_id, r.id]);
          break;
        case 'anular':
          salirDeEspera(); sets.push('anulado_en = now()'); set('motivo_anulacion = ?', b.motivo.trim()); comentario = b.motivo.trim();
          await liberarBloqueos(c, r.id); await liberarReservas(c, r.id, 'pendiente anulado'); await cerrarPedidos(c, r.id, u.id);
          break;
        case 'prioridad': {
          const { rows: [p] } = await c.query('select codigo, nombre, horas_objetivo from prioridades where codigo = $1', [b.prioridad]);
          if (!p) throw invalido('Urgencia desconocida.');
          set('prioridad = ?', p.codigo); set('horas_objetivo = ?', p.horas_objetivo); sets.push('aviso_vencido_en = null');
          datos.de = r.prioridad; datos.a = p.codigo; comentario = b.comentario?.trim() || null;
          break;
        }
        default:
      }
      await c.query(`update reportes set ${sets.join(', ')} where id = $1`, val);
      const h = await historial(c, { reporteId: r.id, usuarioId: u.id, nombre, accion, de: r.estado, a: v.estado, comentario, datos });
      await c.query('delete from acciones_deshacer where reporte_id = $1', [r.id]);
      if (antes && !b.terminadoEn) await c.query('insert into acciones_deshacer (reporte_id, historial_id, usuario_id, accion, antes) values ($1, $2, $3, $4, $5)', [r.id, h, u.id, accion, JSON.stringify(antes)]);
      return { id: r.id, anterior: r };
    });

    const rep = await leerReporte(db, resultado.id);
    if (['verificar', 'anular', 'reabrir'].includes(accion) || rep.equipoId !== resultado.anterior.equipo_id) await actualizarEstadoPorReportes(db, rep.equipoId);
    emitir(rep);
    if (b.repuesto || resultado.anterior.estado === 'en_espera') eventos.emitir({ tipo: 'inventario', unidadId: rep.unidadId });
    // Avisos: los que ya no aplican (se cerró, ya tiene responsable…) quedan resueltos
    await resolverAvisos(db, rep.id);
    if (['asignar', 'tomar'].includes(accion) || (accion === 'iniciar' && !resultado.anterior.responsable_id)) {
      if (rep.responsableId !== resultado.anterior.responsable_id) {
        await notificar({ usuarios: [rep.responsableId], excepto: u.id, reporte: rep, tipo: 'asignado', motivo: 'Se lo asignaron' });
      }
    }
    if (accion === 'terminar') {
      // §4.1 Primero a quien reportó; a las 4 horas sin respuesta, a Recepción de turno y al Administrador (ver revision.js)
      await revision.alTerminar(rep, u.id);
    }
    if (accion === 'devolver') {
      await notificar({ usuarios: await usuariosDeUnidad(db, rep.unidadId, ['jefe']), excepto: u.id, reporte: rep, tipo: 'devuelto', motivo: `${nombre || u.nombre} lo devolvió a disponibles`, detalle: b.motivo.trim() });
    }
    if (accion === 'reabrir' && rep.responsableId) {
      await notificar({ usuarios: [rep.responsableId], excepto: u.id, reporte: rep, tipo: 'reabierto', motivo: resultado.anterior.estado === 'terminado' ? 'Sigue dañado' : 'Reabierto', detalle: b.comentario?.trim() || null });
    }
    if (accion === 'prioridad' && rep.prioridad === 'muy_urgente') {
      await notificar({ usuarios: await usuariosDeUnidad(db, rep.unidadId, ['jefe', 'operador']), excepto: u.id, reporte: rep, tipo: 'muy_urgente',
        motivo: 'Ahora es muy urgente' });
    }
    await revision.ponerQuienRevisa([rep]);
    return rep;
  }

  // ---------- Comentarios y avances (con fotos)
  app.post('/api/reportes/:id/comentarios', { schema: { body: { type: 'object', additionalProperties: false, properties: {
    texto: { type: 'string', maxLength: 1000 }, fotos: { type: 'array', items: { type: 'integer' }, maxItems: 3 }, nombre: { type: ['string', 'null'], maxLength: 80 } } } } }, async (req) => {
    const u = req.usuario;
    const rep = await leerReporte(db, Number(req.params.id) || 0);
    if (!rep) throw noEncontrado('El pendiente no existe o fue eliminado.');
    exigirUnidad(req, rep.unidadId);
    const v = validarAccion('comentar', rep, u, { comentario: req.body.texto, fotos: req.body.fotos });
    if (v.error) throw invalido(v.error);
    const nombre = nombreActor(u, req.body.nombre);
    if (u.compartido && !nombre) throw invalido('Escriba su nombre.');
    await tx(db, async (c) => {
      const { rows: [k] } = await c.query('insert into comentarios (reporte_id, usuario_id, nombre_actor, texto) values ($1, $2, $3, $4) returning id',
        [rep.id, u.id, nombre, (req.body.texto || '').trim()]);
      await adjuntarFotos(c, { ids: req.body.fotos, usuarioId: u.id, reporteId: rep.id, tipo: 'comentario', comentarioId: k.id });
      await c.query('update reportes set actualizado = now() where id = $1', [rep.id]);
    });
    emitir(rep);
    if (rep.responsableId && rep.responsableId !== u.id && ABIERTOS.includes(rep.estado)) {
      await notificar({ usuarios: [rep.responsableId], excepto: u.id, reporte: rep, tipo: 'comentario', motivo: 'Comentario', detalle: (req.body.texto || 'Foto nueva').slice(0, 120) });
    }
    return { ok: true };
  });

  // ---------- Materiales y costos
  app.put('/api/reportes/:id/costos', { schema: { body: { type: 'object', additionalProperties: false, properties: {
    materiales: { type: 'array', maxItems: 40 }, contratista: { type: ['string', 'null'], maxLength: 120 }, costoContratista: { type: ['number', 'null'] }, costoManoObra: { type: ['number', 'null'] } } } } }, async (req) => {
    const u = req.usuario;
    const rep = await leerReporte(db, Number(req.params.id) || 0);
    if (!rep) throw noEncontrado('El pendiente no existe o fue eliminado.');
    exigirUnidad(req, rep.unidadId);
    if (!P.materiales(u) || (!tiene(u, 'pendientes.asignar') && rep.responsableId !== u.id)) throw prohibido();
    if (rep.estado === 'anulado') throw invalido('El pendiente está anulado.');
    await tx(db, async (c) => {
      await guardarCostos(c, rep.id, u.id, req.body, nombreActor(u));
      if (limpiarMateriales(req.body.materiales).length) await c.query('update reportes set uso_repuestos = true where id = $1', [rep.id]);
      await historial(c, { reporteId: rep.id, usuarioId: u.id, accion: 'costos', de: rep.estado, a: rep.estado,
        datos: { materiales: limpiarMateriales(req.body.materiales).length, contratista: req.body.contratista || null, costoContratista: req.body.costoContratista ?? null, costoManoObra: req.body.costoManoObra ?? null } });
    });
    const nuevo = await leerReporte(db, rep.id);
    emitir(nuevo);
    return nuevo;
  });

  // ---------- Ubicaciones: pendientes abiertos (para no duplicar) e historial (fallas que se repiten)
  app.get('/api/ubicaciones/:id/abiertos', async (req) => {
    const { rows: [ub] } = await db.query('select unidad_id from ubicaciones where id = $1', [Number(req.params.id) || 0]);
    if (!ub) throw noEncontrado();
    exigirUnidad(req, ub.unidad_id);
    const { rows } = await db.query(`${SQL_REPORTE} where r.ubicacion_id = $1 and r.estado = any($2) order by r.creado desc`, [Number(req.params.id), ABIERTOS]);
    return rows.map(mapReporte);
  });

  app.get('/api/ubicaciones/:id/historial', async (req) => {
    const id = Number(req.params.id) || 0;
    const { rows: [ub] } = await db.query('select ub.*, un.nombre as unidad, un.sigla from ubicaciones ub join unidades un on un.id = ub.unidad_id where ub.id = $1', [id]);
    if (!ub) throw noEncontrado();
    exigirUnidad(req, ub.unidad_id);
    const [reps, equipos, chequeos, bloqueo] = await Promise.all([
      db.query(`${SQL_REPORTE} where r.ubicacion_id = $1 order by r.creado desc limit 500`, [id]),
      db.query(`select id, codigo, tipo, nombre, marca, modelo, estado, fecha_compra, garantia_hasta from equipos where ubicacion_id = $1 and estado <> 'dado_de_baja' order by tipo, codigo`, [id]),
      db.query(`select ch.id, ch.creado, ch.resultados, ch.reportes, coalesce(ch.nombre_actor, u.nombre) as usuario from chequeos ch left join usuarios u on u.id = ch.usuario_id
        where ch.ubicacion_id = $1 order by ch.id desc limit 10`, [id]),
      db.query('select min(desde) as desde from bloqueos where ubicacion_id = $1 and hasta is null', [id]),
    ]);
    // §10 Desde la habitación se llega a sus rutinas y a los próximos mantenimientos de sus activos
    const [rutinas, proximos] = await Promise.all([
      db.query(`select id, codigo, titulo, estado, fecha, hasta from rutinas where ubicacion_id = $1 order by fecha desc, id desc limit 10`, [id]),
      db.query(`select t.id, t.nombre, t.fecha, count(*)::int as activos from tareas_programadas t join planes p on p.id = t.plan_id
          join equipos e on e.ubicacion_id = $1 and e.estado <> 'dado_de_baja'
            and (case when t.activos is not null then e.id = any(t.activos) when p.alcance = 'seleccion' then e.id = any(p.activos) else p.clase_id = e.clase_id end)
          where t.unidad_id = $2 and t.estado in ('programada', 'en_ejecucion') and p.activo
            and not exists (select 1 from tarea_activos x where x.tarea_id = t.id and x.equipo_id = e.id)
          group by t.id order by t.fecha limit 5`, [id, ub.unidad_id]),
    ]);
    const lista = reps.rows.map(mapReporte);
    const hace90 = Date.now() - 90 * 24 * 3600e3;
    const recientes = lista.filter((r) => r.estado !== 'anulado' && new Date(r.creado).getTime() >= hace90);
    const porCategoria = new Map();
    for (const r of recientes) porCategoria.set(r.categoria, (porCategoria.get(r.categoria) || 0) + 1);
    return {
      ubicacion: { id: ub.id, nombre: ub.nombre, clase: ub.clase, tipo: ub.tipo, activa: ub.activa, unidadId: ub.unidad_id, unidad: ub.unidad, sigla: ub.sigla,
        fueraDesde: bloqueo.rows[0]?.desde || null },
      reportes: lista,
      resumen: {
        total: lista.filter((r) => r.estado !== 'anulado').length,
        ultimos90: recientes.length,
        repetidas: [...porCategoria.entries()].filter(([, n]) => n >= 2).map(([categoria, n]) => ({ categoria, n })).sort((a, b) => b.n - a.n),
        costo: lista.reduce((s, r) => s + r.costo, 0),
      },
      equipos: equipos.rows,
      rutinas: rutinas.rows,
      proximos: proximos.rows,
      chequeos: chequeos.rows.map((x) => ({ id: x.id, creado: x.creado, usuario: x.usuario, malos: (x.resultados || []).filter((y) => y.estado === 'malo').length, total: (x.resultados || []).length, reportes: x.reportes })),
    };
  });

  // ---------- Habitaciones fuera de servicio (en vivo)
  app.get('/api/fuera-de-servicio', async (req) => {
    const u = req.usuario;
    if (!P.tablero(u)) throw prohibido();
    const { rows } = await db.query(
      `select b.ubicacion_id, min(b.desde) as desde, ub.nombre, ub.tipo, ub.unidad_id, un.nombre as unidad, un.sigla, array_agg(distinct b.reporte_id) as reportes
         from bloqueos b join ubicaciones ub on ub.id = b.ubicacion_id join unidades un on un.id = ub.unidad_id
        where b.hasta is null and ($1::boolean or ub.unidad_id = any($2))
        group by b.ubicacion_id, ub.nombre, ub.tipo, ub.unidad_id, un.nombre, un.sigla order by min(b.desde)`, [u.todas, u.unidades]);
    const ids = rows.flatMap((r) => r.reportes);
    const { rows: reps } = ids.length ? await db.query(`${SQL_REPORTE} where r.id = any($1)`, [ids]) : { rows: [] };
    const porId = new Map(reps.map((r) => [r.id, mapReporte(r)]));
    return rows.map((r) => ({ ubicacionId: r.ubicacion_id, ubicacion: r.nombre, tipo: r.tipo, unidadId: r.unidad_id, unidad: r.unidad, sigla: r.sigla, desde: r.desde,
      reportes: r.reportes.map((id) => porId.get(id)).filter(Boolean) }));
  });
}

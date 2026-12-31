// Datos de prueba FICTICIOS: dos moteles, habitaciones y áreas, un usuario por rol y pendientes en todos los estados.
// Uso: npm run demo (BORRA todo y carga la demo). En el servidor: sudo ./logbook.sh demo
// Las fotos son dibujos generados (carpeta demo-fotos): nunca fotos ni datos reales.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crearPool, migrar, tx } from './db.js';
import { hashClave } from './auth.js';
import { sembrar } from './app.js';
import { crearReporte } from './reportes.js';
import { AREAS_INICIALES, PENDIENTES } from './logic/constantes.js';
import { hoyBogota, sumarDias } from './logic/fechas.js';
import { sembrarChequeo } from './extras.js';
import { prepararActivos, actualizarEstadoPorReportes, nuevoCodigo } from './activos.js';
import { sembrarPlantillas, regenerarPlan } from './cronograma.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CLAVE_DEMO = 'Demo2026';
const H = 3600e3;

// Generador pseudoaleatorio con semilla: la demo sale igual cada vez
let semilla = 20261203;
const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
const entre = (a, b) => a + azar() * (b - a);
const uno = (l) => l[Math.floor(azar() * l.length)];
const pesoDe = (pares) => { const t = pares.reduce((s, [, p]) => s + p, 0); let r = azar() * t; for (const [v, p] of pares) { if ((r -= p) <= 0) return v; } return pares[0][0]; };

export const DANOS = {
  'Plomería': ['Gotea la ducha', 'Sanitario tapado', 'Fuga en el lavamanos', 'Sin presión de agua', 'Sifón suelto'],
  'Eléctrico': ['No prende la luz', 'Toma corriente dañado', 'Breaker se dispara', 'Bombillo fundido'],
  'Aire acondicionado': ['El aire no enfría', 'El aire gotea', 'El aire hace ruido', 'Control del aire perdido'],
  'Jacuzzi o sauna': ['Jacuzzi no prende', 'No calienta el agua del jacuzzi', 'Bomba del jacuzzi hace ruido'],
  'TV y señal': ['TV sin señal', 'TV no prende', 'Control de TV dañado', 'Sin internet en la habitación'],
  'Cerrajería': ['Cerradura dañada', 'Puerta no cierra bien', 'Llave trabada'],
  'Carpintería': ['Puerta descuadrada', 'Mesa de noche rota', 'Cajón dañado'],
  'Pintura': ['Pared manchada', 'Pintura descascarada en el baño', 'Retocar pintura del pasillo'],
  'Mobiliario': ['Cama dañada', 'Espejo roto', 'Cortina dañada', 'Silla rota'],
  'Electrodomésticos y equipos': ['Minibar no enfría', 'Secador de pelo dañado', 'Lavadora no centrifuga'],
};
const FOTO = { 'Plomería': 'plomeria', 'Eléctrico': 'electrico', 'Aire acondicionado': 'aire', 'Jacuzzi o sauna': 'jacuzzi', 'TV y señal': 'tv', 'Cerrajería': 'cerrajeria', 'Carpintería': 'cerrajeria', 'Pintura': 'pintura', 'Mobiliario': 'mobiliario' };
const NOTAS = ['Cambié el empaque y probé', 'Reemplacé la pieza dañada', 'Ajusté y limpié; quedó funcionando', 'Cambié el repuesto y revisé la instalación', 'Reparado y probado con recepción'];

export async function copiarFoto(c, dirFotos, nombre, { reporteId, tipo, usuarioId, creado, comentarioId = null, sub = 'demo' }) {
  fs.mkdirSync(path.join(dirFotos, sub), { recursive: true });
  const id = crypto.randomUUID();
  const archivo = `${sub}/${id}.jpg`, mini = `${sub}/${id}-m.jpg`;
  fs.copyFileSync(path.join(AQUI, 'demo-fotos', `${nombre}.jpg`), path.join(dirFotos, archivo));
  fs.copyFileSync(path.join(AQUI, 'demo-fotos', `${nombre}-m.jpg`), path.join(dirFotos, mini));
  await c.query('insert into reporte_fotos (reporte_id, comentario_id, tipo, archivo, miniatura, bytes, subido_por, creado) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [reporteId, comentarioId, tipo, archivo, mini, fs.statSync(path.join(dirFotos, archivo)).size, usuarioId, new Date(creado)]);
}

async function hist(c, reporteId, accion, de, a, usuarioId, cuando, comentario = null, datos = {}) {
  await c.query('insert into reporte_historial (reporte_id, usuario_id, accion, de_estado, a_estado, comentario, datos, creado) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [reporteId, usuarioId, accion, de, a, comentario, JSON.stringify(datos), new Date(cuando)]);
}

/**
 * Crea un pendiente con su historia completa hasta `final`.
 * p: { unidad, ubicacion, categoria, titulo, prioridad, creado, final, reporta, resp, fuera, reabrir, espera, nombreReportante }
 */
export async function pendiente(c, ctx, p) {
  const { dirFotos, ahora } = ctx;
  const { rows: [pri] } = await c.query('select horas_objetivo from prioridades where codigo = $1', [p.prioridad]);
  const obj = Number(pri.horas_objetivo) * H;
  const { id } = await crearReporte(c, { unidadId: p.unidad.id, ubicacionId: p.ubicacion.id, categoriaId: p.categoria.id, titulo: p.titulo,
    descripcion: p.descripcion || null, prioridad: p.prioridad, fotos: [], fueraDeServicio: !!p.fuera, reportadoPor: p.reporta.id, nombreReportante: p.nombreReportante || null });
  await c.query('delete from reporte_historial where reporte_id = $1', [id]);
  const t0 = p.creado;
  await c.query('update reportes set creado = $2, actualizado = $2 where id = $1', [id, new Date(t0)]);
  await c.query('update bloqueos set desde = $2 where reporte_id = $1', [id, new Date(t0)]);
  await hist(c, id, 'reportar', null, 'reportado', p.reporta.id, t0);
  await copiarFoto(c, dirFotos, `${FOTO[p.categoria.nombre] || 'otro'}-antes`, { reporteId: id, tipo: 'antes', usuarioId: p.reporta.id, creado: t0, sub: ctx.subFotos });

  const orden = ['reportado', 'asignado', 'en_proceso', 'terminado', 'verificado'];
  const meta = p.final === 'en_espera' ? 'en_proceso' : p.final === 'reabierto' ? 'terminado' : p.final === 'anulado' ? 'reportado' : p.final;
  const hasta = orden.indexOf(meta);
  const sets = { estado: 'reportado' };
  let t = t0;
  const avanzar = (fraccion) => { t = Math.min(ahora - 60e3, t + fraccion * obj); return t; };
  if (hasta >= 1) {
    avanzar(entre(0.02, 0.15));
    await hist(c, id, 'asignar', 'reportado', 'asignado', ctx.jefe.id, t, null, { responsableId: p.resp.id, responsable: p.resp.nombre });
    Object.assign(sets, { estado: 'asignado', responsable_id: p.resp.id, asignado_en: new Date(t) });
  }
  if (hasta >= 2) {
    avanzar(entre(0.05, 0.25));
    await hist(c, id, 'iniciar', 'asignado', 'en_proceso', p.resp.id, t);
    Object.assign(sets, { estado: 'en_proceso', iniciado_en: new Date(t) });
  }
  if (p.final === 'en_espera') {
    avanzar(entre(0.05, 0.2));
    await hist(c, id, 'esperar', 'en_proceso', 'en_espera', p.resp.id, t, p.espera || 'Repuesto: pedido al proveedor');
    Object.assign(sets, { estado: 'en_espera', espera_desde: new Date(t), espera_motivo: p.espera || 'Repuesto: pedido al proveedor',
      espera_quien: p.esperaQuien || 'Almacén de repuestos', espera_compromiso: p.compromiso || sumarDias(hoyBogota(), 3) });
    if (p.proveedor) {
      const { rows: [pv] } = await c.query('select id, nombre from proveedores where nombre = $1', [p.proveedor]);
      Object.assign(sets, { espera_proveedor_id: pv.id, espera_quien: pv.nombre });
    }
  }
  if (hasta >= 3) {
    if (p.espera && p.final !== 'en_espera') {
      avanzar(0.1); const desde = t; await hist(c, id, 'esperar', 'en_proceso', 'en_espera', p.resp.id, t, p.espera);
      avanzar(entre(0.2, 0.5)); await hist(c, id, 'reanudar', 'en_espera', 'en_proceso', p.resp.id, t);
      sets.segundos_espera = Math.round((t - desde) / 1000);
    }
    avanzar(p.solucion ?? entre(0.15, 1.2));
    const nota = uno(NOTAS);
    await hist(c, id, 'terminar', 'en_proceso', 'terminado', p.resp.id, t, nota);
    await copiarFoto(c, dirFotos, `${FOTO[p.categoria.nombre] || 'otro'}-despues`, { reporteId: id, tipo: 'despues', usuarioId: p.resp.id, creado: t, sub: ctx.subFotos });
    Object.assign(sets, { estado: 'terminado', terminado_en: new Date(t), nota_cierre: nota });
    if (p.materiales) {
      for (const m of p.materiales) await c.query('insert into materiales (reporte_id, descripcion, cantidad, valor_unitario, usuario_id, creado) values ($1,$2,$3,$4,$5,$6)', [id, m[0], m[1], m[2], p.resp.id, new Date(t)]);
    }
    if (p.reabrir) {
      const tr = t + entre(1, 6) * H;
      await hist(c, id, 'reabrir', 'terminado', 'reabierto', ctx.recepcion(p.unidad).id, tr, 'Revisé y sigue igual');
      sets.veces_reabierto = 1;
      if (p.final === 'reabierto') Object.assign(sets, { estado: 'reabierto', terminado_en: null, nota_cierre: null });
      else {
        t = tr + entre(2, 10) * H;
        await hist(c, id, 'terminar', 'reabierto', 'terminado', p.resp.id, t, 'Cambié la pieza completa');
        await copiarFoto(c, dirFotos, `${FOTO[p.categoria.nombre] || 'otro'}-despues`, { reporteId: id, tipo: 'despues', usuarioId: p.resp.id, creado: t, sub: ctx.subFotos });
        Object.assign(sets, { terminado_en: new Date(t) });
      }
    }
  }
  if (hasta >= 4) {
    const auto = azar() < 0.15;
    t = Math.min(ahora - 60e3, t + (auto ? 48 * H : entre(0.5, 20) * H));
    await hist(c, id, 'verificar', 'terminado', 'verificado', auto ? null : ctx.recepcion(p.unidad).id, t, auto ? 'Verificado automáticamente: nadie lo verificó en 48 h.' : null, auto ? { automatico: true } : {});
    Object.assign(sets, { estado: 'verificado', verificado_en: new Date(t), verificacion_auto: auto, verificado_por: auto ? null : ctx.recepcion(p.unidad).id });
    await c.query('update bloqueos set hasta = $2 where reporte_id = $1', [id, new Date(t)]);
  }
  if (p.final === 'anulado') {
    t = t0 + entre(0.5, 3) * H;
    await hist(c, id, 'anular', 'reportado', 'anulado', ctx.jefe.id, t, p.motivo || 'Duplicado');
    Object.assign(sets, { estado: 'anulado', anulado_en: new Date(t), motivo_anulacion: p.motivo || 'Duplicado' });
    await c.query('update bloqueos set hasta = $2 where reporte_id = $1', [id, new Date(t)]);
  }
  // Los vencidos viejos ya avisaron
  if (PENDIENTES.includes(sets.estado) && ahora - t0 > obj) sets.aviso_vencido_en = new Date(t0 + obj);
  const claves = Object.keys(sets);
  await c.query(`update reportes set ${claves.map((k, i) => `${k} = $${i + 2}`).join(', ')}, actualizado = $${claves.length + 2} where id = $1`, [id, ...Object.values(sets), new Date(t)]);
  if (p.comentario) {
    const tc = t0 + 0.5 * H;
    await c.query('insert into comentarios (reporte_id, usuario_id, texto, creado) values ($1,$2,$3,$4)', [id, p.comentario[0].id, p.comentario[1], new Date(tc)]);
  }
  return id;
}

/** [clave, usuario, cédula, nombre, rol, unidades, extra]. Todo inventado. */
export const USUARIOS_DEMO = [
  ['gerente', 'gerente.demo', '1000000001', 'Gerencia Demo', 'gerencia', null, { cargo: 'Gerente' }],
  ['jefe', 'jefe.mantenimiento', '1000000002', 'Jorge Mantenimiento', 'jefe', null, { todas: true, cargo: 'Jefe de mantenimiento' }],
  ['op1', 'oscar.tecnico', '1000000003', 'Óscar Técnico', 'operador', 'ALD', { cargo: 'Técnico de mantenimiento' }],
  ['op2', 'pablo.tecnico', '1000000004', 'Pablo Técnico', 'operador', 'AMBAS', { cargo: 'Técnico de mantenimiento' }],
  ['op3', 'ramiro.tecnico', '1000000005', 'Ramiro Técnico', 'operador', 'HOL', { cargo: 'Técnico de mantenimiento' }],
  ['adminAld', 'admin.aladdin', '1000000006', 'Adriana Administra', 'admin', 'ALD', { cargo: 'Administradora' }],
  ['adminHol', 'admin.hollywood', '1000000007', 'Hernán Administra', 'admin', 'HOL', { cargo: 'Administrador' }],
  ['recAld', 'recepcion.aladdin', null, 'Recepción Aladdin', 'recepcion', 'ALD', { compartido: true, nombres: ['Laura', 'Camila', 'Diana'] }],
  ['recHol', 'recepcion.hollywood', '1000000009', 'Rosa Recepción', 'recepcion', 'HOL', { cargo: 'Recepcionista' }],
  // Fase 5: roles nuevos y la cuenta oculta de la administración del sistema
  ['hseq', 'hseq.demo', '1000000010', 'Helena Seguridad', 'hseq', null, { cargo: 'Coordinadora HSEQ' }],
  ['conta', 'contabilidad.demo', '1000000011', 'Carlos Cuentas', 'contabilidad', null, { cargo: 'Contador' }],
  ['contratista', 'tanques.demo', null, 'Técnico Tanques Limpios', 'contratista', null, { proveedor: 'Tanques Limpios Demo' }],
  ['sistema', 'sistema.demo', null, 'Administración del sistema', 'superadmin', null, {}],
];

export async function cargarDemo({ databaseUrl, dirFotos, admin = {}, log = console }) {
  const db = crearPool(databaseUrl);
  try {
    await migrar(db);
    await db.query(`truncate table herramienta_movimientos, herramientas, repuesto_reservas, repuesto_existencias, repuesto_movimientos, repuestos, documentos_generados, chequeos, listas_chequeo, materiales, notificaciones, suscripciones_push, bloqueos, reporte_historial, reporte_fotos, comentarios,
      tarea_documentos, tarea_activos, tareas_programadas, cronogramas, planes, plantillas, reportes, preventivos, activo_historial, activo_documentos, consecutivos_activo, equipos, clases_activo, proveedores, auditoria, sesiones, usuario_unidades, usuarios, ubicaciones, unidades, categorias, prioridades, ajustes restart identity cascade`);
    fs.rmSync(path.join(dirFotos, 'demo'), { recursive: true, force: true });
    await sembrar(db, { warn: (m) => log.log(m) }, admin);
    await sembrarChequeo(db);
    const ahora = Date.now();
    await tx(db, async (c) => {
      // ---- Unidades, habitaciones y áreas
      const unidades = [];
      for (const [nombre, sigla, pisos] of [['Motel Aladdin', 'ALD', [[101, 112]]], ['Motel Hollywood', 'HOL', [[201, 208], [301, 304]]]]) {
        const { rows: [u] } = await c.query('insert into unidades (nombre, sigla) values ($1, $2) returning *', [nombre, sigla]);
        for (const [i, n] of [...AREAS_INICIALES, 'Piscina'].entries()) await c.query(`insert into ubicaciones (unidad_id, clase, nombre, orden) values ($1, 'area', $2, $3)`, [u.id, n, i]);
        for (const [a, b] of pisos) for (let n = a; n <= b; n++) {
          const tipo = n % 4 === 0 ? 'Suite' : n % 3 === 0 ? 'Jacuzzi' : 'Sencilla';
          await c.query(`insert into ubicaciones (unidad_id, clase, nombre, tipo) values ($1, 'habitacion', $2, $3)`, [u.id, String(n), tipo]);
        }
        const { rows: ubs } = await c.query('select * from ubicaciones where unidad_id = $1 order by id', [u.id]);
        unidades.push({ ...u, habitaciones: ubs.filter((x) => x.clase === 'habitacion'), areas: ubs.filter((x) => x.clase === 'area') });
      }
      const [ald, hol] = unidades;
      const { rows: cats } = await c.query('select * from categorias');
      const cat = (n) => cats.find((x) => x.nombre === n);

      // ---- Proveedores del directorio (nombres inventados)
      for (const [nombre, especialidad, telefono, cert, vence] of [
        ['Refrigeración Demo S.A.S.', 'Aires acondicionados', '300 000 0001', 'Certificado en buenas prácticas de refrigeración', sumarDias(hoyBogota(), 200)],
        ['Bombas y Jacuzzis Demo', 'Jacuzzis, saunas y motobombas', '300 000 0002', null, null],
        ['Extintores Demo Ltda.', 'Recarga de extintores', '300 000 0003', 'Recargador autorizado', sumarDias(hoyBogota(), 20)],
        ['Tanques Limpios Demo', 'Lavado y desinfección de tanques', '300 000 0004', 'Concepto sanitario', sumarDias(hoyBogota(), 120)],
      ]) await c.query('insert into proveedores (nombre, especialidad, telefono, certificacion, certificacion_vence) values ($1,$2,$3,$4,$5)', [nombre, especialidad, telefono, cert, vence]);

      // ---- Un usuario por rol (usuarios, cédulas y nombres inventados). Recepción Aladdin es una cuenta compartida.
      const hash = await hashClave(CLAVE_DEMO);
      const usuarios = {};
      for (const [k, login, cedula, nombre, rol, uns, extra] of USUARIOS_DEMO.map((x) => [...x.slice(0, 5), x[5] === 'ALD' ? [ald.id] : x[5] === 'HOL' ? [hol.id] : x[5] === 'AMBAS' ? [ald.id, hol.id] : [], x[6] || {}])) {
        // La instalación ya creó al Superadministrador: en la demo solo se le cambian usuario y clave
        const { rows: [sup] } = rol === 'superadmin' ? await c.query(`update usuarios set usuario = $1, clave_hash = $2, debe_cambiar_clave = false where rol = 'superadmin' returning id, nombre`, [login, hash]) : { rows: [] };
        const { rows: [u] } = sup ? { rows: [sup] } : await c.query(`insert into usuarios (usuario, cedula, nombre, cargo, rol, clave_hash, compartido, todas_unidades, debe_cambiar_clave, nombres_frecuentes, proveedor_id)
          values ($1,$2,$3,$4,$5,$6,$7,$8,false,$9,(select id from proveedores where nombre = $10)) returning id, nombre`,
        [login, cedula, nombre, extra.cargo || null, rol, hash, !!extra.compartido, !!extra.todas, extra.nombres || [], extra.proveedor || null]);
        for (const un of uns) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [u.id, un]);
        usuarios[k] = { ...u, usuario: login, rol };
      }
      const U = usuarios;
      const ctx = { dirFotos, ahora, jefe: U.jefe, recepcion: (un) => (un.id === ald.id ? U.recAld : U.recHol) };
      const habit = (un, n) => un.habitaciones.find((x) => x.nombre === String(n));
      const area = (un, n) => un.areas.find((x) => x.nombre === n);
      const respDe = (un) => (un.id === ald.id ? uno([U.op1, U.op1, U.op2]) : uno([U.op3, U.op3, U.op2]));

      // ---- Historia de 75 días (casi todo verificado), con fallas que se repiten en algunas habitaciones
      const historia = [];
      for (let i = 0; i < 70; i++) {
        const un = i % 3 === 2 ? hol : ald;
        const repetida = i % 7 === 0;
        const ubic = repetida ? habit(un, un === ald ? 104 : 203) : azar() < 0.8 ? uno(un.habitaciones) : uno(un.areas);
        const catNom = repetida ? 'Plomería' : uno(Object.keys(DANOS));
        const prioridad = pesoDe([['muy_urgente', 12], ['urgente', 30], ['normal', 43], ['puede_esperar', 15]]);
        historia.push({
          unidad: un, ubicacion: ubic, categoria: cat(catNom), titulo: uno(DANOS[catNom]), prioridad, creado: ahora - entre(6, 75) * 24 * H,
          final: azar() < 0.95 ? 'verificado' : 'anulado',
          reporta: uno([ctx.recepcion(un), ctx.recepcion(un), un.id === ald.id ? U.adminAld : U.adminHol, respDe(un)]), resp: respDe(un),
          nombreReportante: un.id === ald.id ? uno(['Laura', 'Camila', 'Diana']) : null,
          fuera: ubic.clase === 'habitacion' && prioridad === 'muy_urgente', reabrir: azar() < 0.08, espera: azar() < 0.12 ? 'Repuesto: pedido al proveedor' : null,
          solucion: azar() < 0.8 ? entre(0.1, 0.5) : entre(0.8, 1.6), materiales: azar() < 0.35 ? [[uno(['Empaque', 'Bombillo LED', 'Cable', 'Silicona', 'Breaker 20 A', 'Pintura (galón)']), Math.ceil(entre(1, 3)), Math.round(entre(3, 60)) * 1000]] : null,
          motivo: 'Duplicado de otro reporte',
        });
      }
      // En orden de fecha, para que los números (ALD-0001…) sigan el calendario
      for (const p of historia.sort((a, b) => a.creado - b.creado)) await pendiente(c, ctx, p);

      // ---- Lo de hoy: un pendiente en cada estado
      const h = (dias) => ahora - dias * 24 * H;
      const nombreRecAld = (n) => ({ nombreReportante: n });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 102), categoria: cat('Plomería'), titulo: 'Fuga grave en el baño', descripcion: 'Sale agua por debajo del lavamanos y moja el piso de la habitación.', prioridad: 'muy_urgente', creado: ahora - 1.5 * H, final: 'reportado', reporta: U.recAld, ...nombreRecAld('Laura'), fuera: true });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 107), categoria: cat('Aire acondicionado'), titulo: 'El aire no enfría', prioridad: 'urgente', creado: ahora - 20 * H, final: 'asignado', reporta: U.recAld, ...nombreRecAld('Camila'), resp: U.op1 });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 110), categoria: cat('TV y señal'), titulo: 'TV sin señal', prioridad: 'normal', creado: h(1.2), final: 'en_proceso', reporta: U.recAld, ...nombreRecAld('Diana'), resp: U.op2, comentario: [U.op2, 'Revisé el cable: el problema es del decodificador. Pedí uno a la oficina.'] });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 103), categoria: cat('Jacuzzi o sauna'), titulo: 'Bomba del jacuzzi hace ruido', prioridad: 'urgente', creado: h(2), final: 'en_espera', espera: 'Proveedor externo: el técnico de bombas viene el viernes', proveedor: 'Bombas y Jacuzzis Demo', compromiso: sumarDias(hoyBogota(), 2), reporta: U.adminAld, resp: U.op1 });
      await pendiente(c, ctx, { unidad: ald, ubicacion: area(ald, 'Lavandería'), categoria: cat('Electrodomésticos y equipos'), titulo: 'Lavadora no centrifuga', prioridad: 'normal', creado: h(3.5), final: 'reportado', reporta: U.adminAld });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 105), categoria: cat('Eléctrico'), titulo: 'No prende la luz del baño', prioridad: 'urgente', creado: ahora - 9 * H, final: 'terminado', reporta: U.recAld, ...nombreRecAld('Laura'), resp: U.op1, solucion: 0.25, materiales: [['Bombillo LED', 2, 8000]] });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 104), categoria: cat('Plomería'), titulo: 'Sanitario tapado', prioridad: 'urgente', creado: h(1.6), final: 'reabierto', reabrir: true, reporta: U.recAld, ...nombreRecAld('Camila'), resp: U.op2, solucion: 0.3 });
      await pendiente(c, ctx, { unidad: ald, ubicacion: area(ald, 'Fachada'), categoria: cat('Pintura'), titulo: 'Retocar pintura de la fachada', prioridad: 'puede_esperar', creado: h(4), final: 'asignado', reporta: U.adminAld, resp: U.op1 });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 102), categoria: cat('Plomería'), titulo: 'Gotea el lavamanos (repetido)', prioridad: 'normal', creado: ahora - 1.2 * H, final: 'anulado', motivo: 'Duplicado de la fuga grave de la misma habitación', reporta: U.recAld, ...nombreRecAld('Diana') });

      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 204), categoria: cat('Cerrajería'), titulo: 'Cerradura dañada', descripcion: 'La tarjeta no abre; toca entrar con llave maestra.', prioridad: 'muy_urgente', creado: ahora - 6 * H, final: 'en_proceso', reporta: U.recHol, resp: U.op3, fuera: true });
      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 301), categoria: cat('Mobiliario'), titulo: 'Espejo roto', prioridad: 'normal', creado: h(5), final: 'reportado', reporta: U.recHol });
      await pendiente(c, ctx, { unidad: hol, ubicacion: area(hol, 'Cuarto de máquinas'), categoria: cat('Eléctrico'), titulo: 'Breaker se dispara', prioridad: 'urgente', creado: ahora - 14 * H, final: 'en_proceso', reporta: U.adminHol, resp: U.op2 });
      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 206), categoria: cat('Aire acondicionado'), titulo: 'El aire gotea', prioridad: 'urgente', creado: h(1.1), final: 'terminado', reporta: U.recHol, resp: U.op3, solucion: 0.6 });
      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 208), categoria: cat('Carpintería'), titulo: 'Puerta descuadrada', prioridad: 'puede_esperar', creado: h(9), final: 'en_espera', espera: 'Autorización: cambio de marco completo', esperaQuien: 'Gerencia', compromiso: sumarDias(hoyBogota(), -1), reporta: U.adminHol, resp: U.op3 });
      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 202), categoria: cat('Jacuzzi o sauna'), titulo: 'No calienta el agua del jacuzzi', prioridad: 'urgente', creado: h(3), final: 'verificado', reporta: U.recHol, resp: U.op3, solucion: 0.5 });

      await c.query(`insert into auditoria (usuario_id, accion, detalle) values ($1, 'importacion', '{"demo": true}')`, [U.gerente.id]);
      return null;
    });
    await cargarExtrasDemo(db);
    const { rows: [n] } = await db.query('select count(*)::int as n from reportes');
    return { reportes: n.n, clave: CLAVE_DEMO };
  } finally {
    await db.end();
  }
}

/** Equipos, mantenimiento preventivo y lista de chequeo de la demo (fase 3). */
async function cargarExtrasDemo(db) {
  const hoy = hoyBogota();
  await tx(db, async (c) => {
    const ub = async (sigla, nombre) => (await c.query('select u.* from ubicaciones u join unidades x on x.id = u.unidad_id where x.sigla = $1 and u.nombre = $2', [sigla, nombre])).rows[0];
    const cat = async (n) => (await c.query('select id from categorias where nombre = $1', [n])).rows[0].id;
    const usuario = async (login) => (await c.query('select id from usuarios where usuario = $1', [login])).rows[0].id;
    const equipo = async (sigla, lugar, tipo, nombre, marca, compra, garantia, extra = {}) => {
      const u = lugar ? await ub(sigla, lugar) : null;
      const { rows: [e] } = await c.query(`insert into equipos (unidad_id, ubicacion_id, tipo, nombre, marca, modelo, fecha_compra, garantia_hasta, serie, capacidad, voltaje, refrigerante,
          material, valor, datos, factura)
        values ((select id from unidades where sigla = $1), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id`,
      [sigla, u?.id ?? null, tipo, nombre, marca, extra.modelo || 'Modelo demo', compra, garantia, extra.serie || null, extra.capacidad || null, extra.voltaje || null,
        extra.refrigerante || null, extra.material || null, extra.valor ?? null, JSON.stringify(extra.datos || {}), extra.factura || null]);
      return e.id;
    };
    // Activos de las habitaciones y cuartos de máquinas (marcas, series y facturas inventadas)
    for (let n = 101; n <= 112; n++) {
      // Al aire de la 112 le falta la serie (para ver el aviso de datos incompletos)
      await equipo('ALD', String(n), 'Aire acondicionado', `Aire hab. ${n}`, 'FríoMax', sumarDias(hoy, -400 - n), sumarDias(hoy, 330 - n * 2),
        { serie: n === 112 ? null : `FMX-DEMO-${n}0`, capacidad: n % 4 === 0 ? '18.000 BTU' : '12.000 BTU', voltaje: '220 V', refrigerante: 'R-410A', valor: n % 4 === 0 ? 2350000 : 1650000,
          datos: { tipo: 'Mini split' }, factura: 'FV-DEMO-0042' });
      await equipo('ALD', String(n), 'Colchón', `Colchón hab. ${n}`, 'DescansoDemo', sumarDias(hoy, -500), null,
        { datos: { medida: n % 4 === 0 ? 'King' : 'Queen', tipo: 'Resortes', firmeza: 'Media', ultimo_volteo: sumarDias(hoy, -60 - n) }, valor: 1200000 });
    }
    for (const n of ['103', '106', '109', '112']) await equipo('ALD', n, 'Jacuzzi', `Jacuzzi hab. ${n}`, 'AguaSpa', sumarDias(hoy, -700), sumarDias(hoy, -335), { serie: `AS-DEMO-${n}`, valor: 6800000 });
    const bombaAld = await equipo('ALD', 'Cuarto de máquinas', 'Motobomba', 'Motobomba principal', 'Presión+', sumarDias(hoy, -900), sumarDias(hoy, -170),
      { serie: 'PP-DEMO-0001', capacidad: '1 HP', voltaje: '220 V', valor: 1900000, datos: { potencia_hp: 1 } });
    await equipo('ALD', 'Cuarto de máquinas', 'Calentador', 'Calentador de paso', 'Termo', sumarDias(hoy, -500), sumarDias(hoy, 20), { serie: 'TR-DEMO-0007', datos: { tipo: 'De paso' } });
    await equipo('ALD', 'Tanques', 'Tanque de agua', 'Tanque elevado', 'Tanques Demo', sumarDias(hoy, -1500), null, { material: 'Polietileno', datos: { volumen: 5000 } });
    await equipo('ALD', 'Recepción', 'Extintor', 'Extintor recepción', 'Seguro', sumarDias(hoy, -350), null,
      { capacidad: '20 lb', datos: { agente: 'Polvo químico seco (PQS)', fecha_recarga: sumarDias(hoy, -300), vence_recarga: sumarDias(hoy, 65) } });
    const bombaHol = await equipo('HOL', 'Cuarto de máquinas', 'Motobomba', 'Motobomba principal', 'Presión+', sumarDias(hoy, -300), sumarDias(hoy, 430), { serie: 'PP-DEMO-0002', valor: 2100000 });
    for (const n of ['201', '204', '206', '301']) await equipo('HOL', n, 'TV', `TV hab. ${n}`, 'VisionPlus', sumarDias(hoy, -200), sumarDias(hoy, 165), { serie: `VP-DEMO-${n}`, capacidad: '43 pulgadas', valor: 1400000 });
    await equipo('HOL', 'Recepción', 'Extintor', 'Extintor recepción', 'Seguro', sumarDias(hoy, -350), null, { capacidad: '10 lb' });
    // Los arreglos de aires y TV quedan en la hoja de vida de su equipo
    await c.query(`update reportes r set equipo_id = e.id from equipos e join categorias ca on ca.nombre = 'Aire acondicionado'
      where e.ubicacion_id = r.ubicacion_id and e.tipo = 'Aire acondicionado' and r.categoria_id = ca.id`);
    await c.query(`update reportes r set equipo_id = e.id from equipos e join categorias ca on ca.nombre = 'TV y señal'
      where e.ubicacion_id = r.ubicacion_id and e.tipo = 'TV' and r.categoria_id = ca.id`);
    await c.query(`update reportes r set equipo_id = e.id from equipos e join categorias ca on ca.nombre = 'Jacuzzi o sauna'
      where e.ubicacion_id = r.ubicacion_id and e.tipo = 'Jacuzzi' and r.categoria_id = ca.id`);

    // Mantenimiento preventivo
    const op1 = await usuario('oscar.tecnico'), op3 = await usuario('ramiro.tecnico');
    const prev = async (sigla, lugar, catNom, titulo, cada, unidad, proxima, resp, equipoId = null) => {
      const u = await ub(sigla, lugar);
      await c.query(`insert into preventivos (unidad_id, ubicacion_id, equipo_id, categoria_id, titulo, prioridad, cada, unidad_tiempo, proxima, responsable_id)
        values ($1,$2,$3,$4,$5,'normal',$6,$7,$8,$9)`, [u.unidad_id, u.id, equipoId, await cat(catNom), titulo, cada, unidad, proxima, resp]);
    };
    // §7 Rutinas diarias (cada una con su lista: cloro, pH, nivel, limpieza y foto)
    await prev('ALD', 'Piscina', 'Jacuzzi o sauna', 'Revisar la piscina', 1, 'dias', hoy, null);
    await prev('HOL', 'Piscina', 'Jacuzzi o sauna', 'Revisar la piscina', 1, 'dias', hoy, null);
    await prev('ALD', 'Cuarto de máquinas', 'Aire acondicionado', 'Limpiar filtros de todos los aires', 1, 'meses', sumarDias(hoy, 6), op1);
    await prev('ALD', 'Cuarto de máquinas', 'Plomería', 'Revisar motobomba principal', 3, 'meses', sumarDias(hoy, 21), op1, bombaAld);
    await prev('ALD', '103', 'Jacuzzi o sauna', 'Limpieza de tuberías del jacuzzi', 2, 'semanas', sumarDias(hoy, 2), op1);
    await prev('HOL', 'Cuarto de máquinas', 'Plomería', 'Revisar motobomba principal', 3, 'meses', sumarDias(hoy, 40), op3, bombaHol);
    await prev('HOL', 'Recepción', 'Otro', 'Revisar extintores', 12, 'meses', sumarDias(hoy, 75), null);
    await prev('HOL', 'Tanques', 'Plomería', 'Lavar tanques de agua', 6, 'meses', hoy, op3);
  });
  // Clase y código interno (ALD-AA-0001…) para los activos de la demo, y su estado según los daños abiertos
  await prepararActivos(db);
  const { rows } = await db.query(`select distinct equipo_id from reportes where equipo_id is not null`);
  for (const r of rows) await actualizarEstadoPorReportes(db, r.equipo_id);
  await cargarCronogramaDemo(db);
  await cargarMejorasDemo(db);
}

/**
 * Cronograma de la demo: planes desde enero, con lo ya pasado ejecutado (a veces con observaciones o activos no
 * realizados que se reprogramaron), uno vencido a medias y los próximos ya visibles en el tablero.
 */
async function cargarCronogramaDemo(db) {
  const hoy = hoyBogota();
  // Datos de empresa inventados para los encabezados de los PDF
  const { rows: us } = await db.query('select id, sigla from unidades');
  await db.query(`insert into ajustes (clave, valor) values ('empresa', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify({
    razonSocial: 'Moteles Demo S.A.S.', nombreCorto: 'Moteles Demo', nit: '900.000.000-0', direccion: 'Calle Ficticia 1 # 2-3', telefono: '300 000 0000',
    unidades: Object.fromEntries(us.map((u, i) => [u.id, { direccion: `Avenida Inventada ${10 + i} # ${20 + i}-30` }])) })]);
  const anio = hoy.slice(0, 4);
  await sembrarPlantillas(db);
  const { rows: pls } = await db.query('select id, codigo, actividades, mediciones from plantillas');
  const pl = (cod) => pls.find((x) => x.codigo === cod);
  const id = async (sql, v) => (await db.query(sql, v)).rows[0]?.id;
  const op1 = await id(`select id from usuarios where usuario = 'oscar.tecnico'`), op3 = await id(`select id from usuarios where usuario = 'ramiro.tecnico'`);
  const jefe = await id(`select id from usuarios where usuario = 'jefe.mantenimiento'`);
  const clase = (s) => id('select id from clases_activo where sigla = $1', [s]);
  const unidad = (s) => id('select id from unidades where sigla = $1', [s]);
  const proveedor = (n) => id('select id from proveedores where nombre = $1', [n]);
  const planes = [
    { u: 'ALD', nombre: 'Aires acondicionados', clase: 'AA', frec: 'trimestral', inicio: `${anio}-02-15`, dur: 5, resp: op1, pl: 'FMT-MTO-AA-01', costo: 45000, materiales: 'Desengrasante, filtros' },
    { u: 'ALD', nombre: 'Volteo de colchones', clase: 'CO', frec: 'trimestral', inicio: `${anio}-01-20`, dur: 3, resp: op1, pl: 'FMT-MTO-CO-01' },
    { u: 'ALD', nombre: 'Motobomba principal', clase: 'MB', frec: 'mensual', inicio: `${anio}-01-08`, dur: 1, resp: op1, pl: 'FMT-MTO-MB-01', costo: 20000 },
    { u: 'ALD', nombre: 'Extintores', clase: 'EX', frec: 'anual', inicio: `${anio}-03-01`, dur: 2, prov: 'Extintores Demo Ltda.', pl: 'FMT-MTO-EX-01', costo: 60000 },
    { u: 'ALD', nombre: 'Lavado de tanques', clase: 'TA', frec: 'semestral', inicio: `${anio}-06-10`, dur: 1, prov: 'Tanques Limpios Demo', pl: 'FMT-MTO-TA-01', costo: 350000 },
    { u: 'HOL', nombre: 'Motobomba principal', clase: 'MB', frec: 'mensual', inicio: `${anio}-01-12`, dur: 1, resp: op3, pl: 'FMT-MTO-MB-01', costo: 20000 },
  ];
  await tx(db, async (c) => {
    for (const p of planes) {
      const plantilla = pl(p.pl);
      const { rows: [n] } = await c.query(`insert into planes (unidad_id, nombre, clase_id, frecuencia, inicio, duracion_dias, responsable_tipo, responsable_id, proveedor_id, plantilla_id,
          actividades, mediciones, campos, materiales, costo_estimado, dias_aviso, creado)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,(select campos from plantillas where id = $10),$13,$14,7,$15) returning id`,
      [await unidad(p.u), p.nombre, await clase(p.clase), p.frec, p.inicio, p.dur, p.prov ? 'externo' : 'interno', p.resp || null, p.prov ? await proveedor(p.prov) : null,
        plantilla.id, JSON.stringify(plantilla.actividades), JSON.stringify(plantilla.mediciones), p.materiales || null, p.costo || 0, `${anio}-01-02T08:00:00-05:00`]);
      await regenerarPlan(c, n.id, hoy);
    }
    // Lo pasado: ejecutado activo por activo
    const { rows: pasadas } = await c.query(`select t.*, p.actividades, p.mediciones, p.duracion_dias, p.costo_estimado, p.responsable_id, p.responsable_tipo, p.alcance, p.clase_id, p.activos as plan_activos
      from tareas_programadas t join planes p on p.id = t.plan_id where t.fecha < $1 order by t.fecha`, [hoy]);
    for (const t of pasadas) {
      const { rows: acts } = await c.query(`select id from equipos where unidad_id = $1 and clase_id = $2 and estado <> 'dado_de_baja' order by id`, [t.unidad_id, t.clase_id]);
      const ids = acts.map((a) => a.id);
      const limite = sumarDias(t.fecha, t.duracion_dias - 1);
      const vencidaAMedias = limite < hoy && sumarDias(hoy, -25) < t.fecha && ids.length > 4; // la última de aires: sin terminar
      const quien = t.responsable_tipo === 'externo' ? jefe : t.responsable_id;
      const hechos = vencidaAMedias ? ids.slice(0, Math.ceil(ids.length * 0.65)) : ids;
      const noRealizado = !vencidaAMedias && ids.length > 4 && Number(t.fecha.slice(5, 7)) % 3 === 1 ? ids[ids.length - 1] : null;
      for (const [k, e] of hechos.entries()) {
        const resultado = e === noRealizado ? 'no_realizado' : k === 2 ? 'observacion' : 'realizado';
        const dia = sumarDias(t.fecha, Math.min(t.duracion_dias - 1, Math.floor((k * t.duracion_dias) / hechos.length)));
        const actividades = Object.fromEntries((t.actividades || []).map((a, j) => [a.clave, j === 4 && k % 2 ? 'na' : 'si']));
        const mediciones = Object.fromEntries((t.mediciones || []).map((m) => [m.clave, { presion: 118 + (k % 5), psi: 118, amperaje: 5.2, voltaje: 221, temp_salida: 12, horas: 1200 + k * 10, temperatura: 38, volumen: 5000, concentracion: 2, contacto: 30 }[m.clave] ?? 1]));
        const mats = resultado === 'no_realizado' || !Number(t.costo_estimado) ? [] : [{ descripcion: t.costo_estimado >= 100000 ? 'Servicio y materiales del proveedor' : 'Desengrasante y filtros', cantidad: 1, valorUnitario: Number(t.costo_estimado) }];
        await c.query(`insert into tarea_activos (tarea_id, equipo_id, resultado, motivo, actividades, mediciones, costo, observaciones, estado_final, usuario_id, registrado_en, materiales)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [t.id, e, resultado, resultado === 'no_realizado' ? 'Habitación ocupada' : null, JSON.stringify(resultado === 'no_realizado' ? {} : actividades), JSON.stringify(resultado === 'no_realizado' ? {} : mediciones),
          resultado === 'no_realizado' ? 0 : Number(t.costo_estimado), resultado === 'observacion' ? 'Drenaje lento: se destapó' : null,
          resultado === 'observacion' ? 'observacion' : resultado === 'realizado' ? 'operativo' : null, quien, `${dia}T${String(9 + (k % 8)).padStart(2, '0')}:30:00-05:00`, JSON.stringify(mats)]);
      }
      if (vencidaAMedias) {
        await c.query(`update tareas_programadas set estado = 'en_ejecucion', activos = $2, iniciada_en = $3, aviso_en = $3 where id = $1`, [t.id, ids, `${t.fecha}T09:00:00-05:00`]);
        continue;
      }
      const fin = `${limite}T16:00:00-05:00`;
      await c.query(`update tareas_programadas set estado = 'verificada', activos = $2, iniciada_en = $3, terminada_en = $4, terminada_por = $5, verificada_en = $4, verificada_por = $6, aviso_en = $3
        where id = $1`, [t.id, ids, `${t.fecha}T09:00:00-05:00`, fin, quien, jefe]);
      if (noRealizado) {
        const codigo = await nuevoCodigo(c, t.unidad_id, 'MP');
        const f2 = sumarDias(limite, 2);
        const { rows: [rp] } = await c.query(`insert into tareas_programadas (plan_id, unidad_id, codigo, nombre, fecha, fecha_original, activos, reprogramacion_de, motivo_cambio, estado,
            iniciada_en, terminada_en, terminada_por, verificada_en, verificada_por) values ($1,$2,$3,$4,$5,$5,$6,$7,$8,'verificada',$9,$9,$10,$9,$11) returning id`,
        [t.plan_id, t.unidad_id, codigo, `Reprogramación: ${t.nombre}`, f2, [noRealizado], t.id, `No realizados en ${t.codigo}`, `${f2}T11:00:00-05:00`, quien, jefe]);
        await c.query(`insert into tarea_activos (tarea_id, equipo_id, resultado, actividades, mediciones, costo, estado_final, usuario_id, registrado_en)
          select $1, $2, 'realizado', actividades, mediciones, $3, 'operativo', $4, $5 from tarea_activos where tarea_id = $6 and resultado = 'realizado' limit 1`,
        [rp.id, noRealizado, Number(t.costo_estimado), quien, `${f2}T11:00:00-05:00`, t.id]);
      }
    }
  });
}

const esPrincipal = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (esPrincipal) {
  if (!process.argv.includes('--reiniciar')) {
    console.error('La demo BORRA todos los datos. Para continuar ejecute: node src/demo.js --reiniciar');
    process.exit(1);
  }
  const r = await cargarDemo({
    databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/logbook',
    dirFotos: process.env.FOTOS_DIR || '/datos/fotos',
    admin: { usuario: process.env.ADMIN_USUARIO, clave: process.env.ADMIN_CLAVE },
  });
  console.log(`\nDemo cargada: ${r.reportes} pendientes ficticios en Motel Aladdin (ALD) y Motel Hollywood (HOL).`);
  console.log(`Todos los usuarios de la demo tienen la clave: ${r.clave}\n`);
  console.table(USUARIOS_DEMO.map((x) => ({ usuario: x[1], rol: x[4], unidades: x[5] || 'todas', compartido: x[6]?.compartido ? 'sí' : '' })));
}

/** Sección 7 en la demo: tarifas (venta perdida), mano de obra, repuestos y chequeo programado. Valores inventados. */
async function cargarMejorasDemo(db) {
  await db.query(`update unidades set tarifa_hora = case sigla when 'ALD' then 25000 when 'HOL' then 20000 end`);
  await db.query(`update ubicaciones set tarifa_hora = 35000 where clase = 'habitacion' and nombre in ('102', '202')`);
  // Mano de obra propia en parte de lo verificado (para que el informe de costos la muestre)
  await db.query(`update reportes set costo_mano_obra = 15000 + (id % 4) * 5000 where estado = 'verificado' and id % 3 = 0`);
  // 12.8 Repuestos con existencia por motel (bodega) y 12.7 herramientas. Todo inventado.
  const { rows: un } = await db.query(`select id, sigla from unidades order by id`);
  const { registrarMovimiento } = await import('./inventario.js');
  for (const [nombre, categoria, um, existencias, minimo, valor] of [
    ['Filtro de aire 12x24', 'Aires', 'und', [14, 6], 6, 9000], ['Bombillo LED 9 W', 'Eléctrico', 'und', [3, 12], 10, 8000], ['Empaque de sanitario', 'Plomería', 'und', [9, 4], 4, 6500],
    ['Silicona transparente', 'Plomería', 'und', [5, 1], 2, 14000], ['Cable 12 AWG', 'Eléctrico', 'm', [60, 30], 20, 2500], ['Cilindro de chapa', 'Cerrajería', 'und', [2, 3], 2, 38000],
  ]) {
    const { rows: [r] } = await db.query(`insert into repuestos (nombre, categoria, unidad_medida, minimo, valor_unitario) values ($1,$2,$3,$4,$5) returning id`, [nombre, categoria, um, minimo, valor]);
    await db.query(`update repuestos set codigo = 'REP-' || lpad(id::text, 4, '0') where id = $1`, [r.id]);
    for (const [i, u] of un.entries()) if (existencias[i]) await registrarMovimiento(db, { repuestoId: r.id, unidadId: u.id, tipo: 'inicial', cantidad: existencias[i], costoUnitario: valor, motivo: 'existencia inicial', nombre: 'Demo' });
  }
  const { rows: [tec] } = await db.query(`select id from usuarios where rol = 'operador' order by id limit 1`);
  let n = 0;
  for (const [nombre, tipo, marca, iu, extra] of [
    ['Taladro percutor', 'electrica', 'Demo Tools', 0, {}], ['Multímetro digital', 'medicion', 'Medix Demo', 0, { proxima: 10 }], ['Pinza amperimétrica', 'medicion', 'Medix Demo', 1, { proxima: 200 }],
    ['Escalera de tijera 6 pasos', 'manual', 'Altura Demo', 0, { prestada: 9 }], ['Arnés de seguridad', 'seguridad', 'Segura Demo', 0, {}], ['Juego de llaves', 'manual', 'Demo Tools', 1, { prestada: 2 }],
  ]) {
    n += 1;
    const u = un[iu] || un[0];
    if (!u) break;
    const { rows: [h] } = await db.query(`insert into herramientas (codigo, nombre, tipo, marca, unidad_id, bodega, valor, proxima_calibracion, ultima_calibracion, estado, prestada_a, prestada_desde)
      values ($1,$2,$3,$4,$5,'Taller',$6,$7,$8,$9,$10, case when $11::int is null then null else now() - make_interval(days => $11::int) end) returning id`,
    [`HER-${String(n).padStart(4, '0')}`, nombre, tipo, marca, u.id, 100000 + n * 50000, extra.proxima ? sumarDias(hoyBogota(), extra.proxima) : null,
      extra.proxima ? sumarDias(hoyBogota(), extra.proxima - 365) : null, extra.prestada && tec ? 'prestada' : 'disponible', extra.prestada && tec ? tec.id : null, extra.prestada && tec ? extra.prestada : null]);
    await db.query(`insert into herramienta_movimientos (herramienta_id, tipo, nota, nombre_actor) values ($1, 'creada', 'Registrada (demo)', 'Demo')`, [h.id]);
    if (extra.prestada && tec) await db.query(`insert into herramienta_movimientos (herramienta_id, tipo, tecnico_id, nombre_actor, creado) values ($1, 'entrega', $2, 'Demo', now() - make_interval(days => $3::int))`, [h.id, tec.id, extra.prestada]);
  }
  // Chequeos recientes en la mayoría de habitaciones: algunas quedan atrasadas para el aviso del chequeo programado
  await db.query(`insert into chequeos (ubicacion_id, nombre_actor, resultados, creado)
    select id, 'Demo', '[]', now() - make_interval(days => id % 6, hours => 3) from ubicaciones where clase = 'habitacion' and id % 4 <> 0`);
  const { rows: [g] } = await db.query(`select valor from ajustes where clave = 'general'`);
  await db.query(`insert into ajustes (clave, valor) values ('general', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify({ ...(g?.valor || {}), chequeoCadaDias: 7 })]);
}

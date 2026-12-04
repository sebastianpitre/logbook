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

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CLAVE_DEMO = 'Demo2026';
const H = 3600e3;

// Generador pseudoaleatorio con semilla: la demo sale igual cada vez
let semilla = 20261203;
const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
const entre = (a, b) => a + azar() * (b - a);
const uno = (l) => l[Math.floor(azar() * l.length)];
const pesoDe = (pares) => { const t = pares.reduce((s, [, p]) => s + p, 0); let r = azar() * t; for (const [v, p] of pares) { if ((r -= p) <= 0) return v; } return pares[0][0]; };

const DANOS = {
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

async function copiarFoto(c, dirFotos, nombre, { reporteId, tipo, usuarioId, creado, comentarioId = null }) {
  const sub = 'demo';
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
async function pendiente(c, ctx, p) {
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
  await copiarFoto(c, dirFotos, `${FOTO[p.categoria.nombre] || 'otro'}-antes`, { reporteId: id, tipo: 'antes', usuarioId: p.reporta.id, creado: t0 });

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
    Object.assign(sets, { estado: 'en_espera', espera_desde: new Date(t), espera_motivo: p.espera || 'Repuesto: pedido al proveedor' });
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
    await copiarFoto(c, dirFotos, `${FOTO[p.categoria.nombre] || 'otro'}-despues`, { reporteId: id, tipo: 'despues', usuarioId: p.resp.id, creado: t });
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
        await copiarFoto(c, dirFotos, `${FOTO[p.categoria.nombre] || 'otro'}-despues`, { reporteId: id, tipo: 'despues', usuarioId: p.resp.id, creado: t });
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

export async function cargarDemo({ databaseUrl, dirFotos, admin = {}, log = console }) {
  const db = crearPool(databaseUrl);
  try {
    await migrar(db);
    await db.query(`truncate table chequeos, listas_chequeo, materiales, notificaciones, suscripciones_push, bloqueos, reporte_historial, reporte_fotos, comentarios,
      reportes, preventivos, equipos, auditoria, sesiones, usuario_unidades, usuarios, ubicaciones, unidades, categorias, prioridades, ajustes restart identity cascade`);
    fs.rmSync(path.join(dirFotos, 'demo'), { recursive: true, force: true });
    await sembrar(db, { warn: (m) => log.log(m) }, admin);
    const ahora = Date.now();
    await tx(db, async (c) => {
      // ---- Unidades, habitaciones y áreas
      const unidades = [];
      for (const [nombre, sigla, pisos] of [['Motel Aladdin', 'ALD', [[101, 112]]], ['Motel Hollywood', 'HOL', [[201, 208], [301, 304]]]]) {
        const { rows: [u] } = await c.query('insert into unidades (nombre, sigla) values ($1, $2) returning *', [nombre, sigla]);
        for (const [i, n] of AREAS_INICIALES.entries()) await c.query(`insert into ubicaciones (unidad_id, clase, nombre, orden) values ($1, 'area', $2, $3)`, [u.id, n, i]);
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

      // ---- Un usuario por rol (cédulas y nombres inventados)
      const hash = await hashClave(CLAVE_DEMO);
      const usuarios = {};
      for (const [k, cedula, nombre, rol, uns, extra] of [
        ['gerente', '1000000001', 'Gerencia Demo', 'gerencia', [], {}],
        ['jefe', '1000000002', 'Jorge Mantenimiento', 'jefe', [], { todas: true }],
        ['op1', '1000000003', 'Óscar Técnico', 'operador', [ald.id], {}],
        ['op2', '1000000004', 'Pablo Técnico', 'operador', [ald.id, hol.id], {}],
        ['op3', '1000000005', 'Ramiro Técnico', 'operador', [hol.id], {}],
        ['adminAld', '1000000006', 'Adriana Administra', 'admin', [ald.id], {}],
        ['adminHol', '1000000007', 'Hernán Administra', 'admin', [hol.id], {}],
        ['recAld', '1000000008', 'Recepción Aladdin', 'recepcion', [ald.id], { compartido: true }],
        ['recHol', '1000000009', 'Rosa Recepción', 'recepcion', [hol.id], {}],
      ]) {
        const { rows: [u] } = await c.query(`insert into usuarios (cedula, nombre, rol, clave_hash, compartido, todas_unidades, debe_cambiar_clave) values ($1,$2,$3,$4,$5,$6,false) returning id, nombre`,
          [cedula, nombre, rol, hash, !!extra.compartido, !!extra.todas]);
        for (const un of uns) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [u.id, un]);
        usuarios[k] = { ...u, cedula, rol };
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
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 103), categoria: cat('Jacuzzi o sauna'), titulo: 'Bomba del jacuzzi hace ruido', prioridad: 'urgente', creado: h(2), final: 'en_espera', espera: 'Proveedor externo: técnico de bombas viene el viernes', reporta: U.adminAld, resp: U.op1 });
      await pendiente(c, ctx, { unidad: ald, ubicacion: area(ald, 'Lavandería'), categoria: cat('Electrodomésticos y equipos'), titulo: 'Lavadora no centrifuga', prioridad: 'normal', creado: h(3.5), final: 'reportado', reporta: U.adminAld });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 105), categoria: cat('Eléctrico'), titulo: 'No prende la luz del baño', prioridad: 'urgente', creado: ahora - 9 * H, final: 'terminado', reporta: U.recAld, ...nombreRecAld('Laura'), resp: U.op1, solucion: 0.25, materiales: [['Bombillo LED', 2, 8000]] });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 104), categoria: cat('Plomería'), titulo: 'Sanitario tapado', prioridad: 'urgente', creado: h(1.6), final: 'reabierto', reabrir: true, reporta: U.recAld, ...nombreRecAld('Camila'), resp: U.op2, solucion: 0.3 });
      await pendiente(c, ctx, { unidad: ald, ubicacion: area(ald, 'Fachada'), categoria: cat('Pintura'), titulo: 'Retocar pintura de la fachada', prioridad: 'puede_esperar', creado: h(4), final: 'asignado', reporta: U.adminAld, resp: U.op1 });
      await pendiente(c, ctx, { unidad: ald, ubicacion: habit(ald, 102), categoria: cat('Plomería'), titulo: 'Gotea el lavamanos (repetido)', prioridad: 'normal', creado: ahora - 1.2 * H, final: 'anulado', motivo: 'Duplicado de la fuga grave de la misma habitación', reporta: U.recAld, ...nombreRecAld('Diana') });

      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 204), categoria: cat('Cerrajería'), titulo: 'Cerradura dañada', descripcion: 'La tarjeta no abre; toca entrar con llave maestra.', prioridad: 'muy_urgente', creado: ahora - 6 * H, final: 'en_proceso', reporta: U.recHol, resp: U.op3, fuera: true });
      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 301), categoria: cat('Mobiliario'), titulo: 'Espejo roto', prioridad: 'normal', creado: h(5), final: 'reportado', reporta: U.recHol });
      await pendiente(c, ctx, { unidad: hol, ubicacion: area(hol, 'Cuarto de máquinas'), categoria: cat('Eléctrico'), titulo: 'Breaker se dispara', prioridad: 'urgente', creado: ahora - 14 * H, final: 'en_proceso', reporta: U.adminHol, resp: U.op2 });
      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 206), categoria: cat('Aire acondicionado'), titulo: 'El aire gotea', prioridad: 'urgente', creado: h(1.1), final: 'terminado', reporta: U.recHol, resp: U.op3, solucion: 0.6 });
      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 208), categoria: cat('Carpintería'), titulo: 'Puerta descuadrada', prioridad: 'puede_esperar', creado: h(9), final: 'en_espera', espera: 'Autorización: cambio de marco completo', reporta: U.adminHol, resp: U.op3 });
      await pendiente(c, ctx, { unidad: hol, ubicacion: habit(hol, 202), categoria: cat('Jacuzzi o sauna'), titulo: 'No calienta el agua del jacuzzi', prioridad: 'urgente', creado: h(3), final: 'verificado', reporta: U.recHol, resp: U.op3, solucion: 0.5 });

      await c.query(`insert into auditoria (usuario_id, accion, detalle) values ($1, 'importacion', '{"demo": true}')`, [U.gerente.id]);
      return null;
    });
    await cargarExtrasDemo(db, ahora);
    const { rows: [n] } = await db.query('select count(*)::int as n from reportes');
    return { reportes: n.n, clave: CLAVE_DEMO };
  } finally {
    await db.end();
  }
}

/** Equipos, mantenimiento preventivo y lista de chequeo de la demo (fase 3). */
async function cargarExtrasDemo(db, ahora) {
  void db; void ahora;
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
  console.table([
    ['1000000001', 'Gerencia'], ['1000000002', 'Jefe de mantenimiento (todas)'], ['1000000003', 'Operador (ALD)'], ['1000000004', 'Operador (ALD y HOL)'],
    ['1000000005', 'Operador (HOL)'], ['1000000006', 'Administrador (ALD)'], ['1000000007', 'Administrador (HOL)'], ['1000000008', 'Recepción ALD (compartido)'], ['1000000009', 'Recepción (HOL)'],
  ].map(([cedula, rol]) => ({ cedula, rol })));
}

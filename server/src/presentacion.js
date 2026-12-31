// Presentación del sistema: una unidad de prueba («Motel Presentación», sigla PRU) con 20 habitaciones dotadas
// (aire, TV, parlante, minibar, colchón, grifería, sanitario, cerradura…), historia de mantenimientos, cronograma,
// repuestos, herramientas y un usuario propio. Todo queda AISLADO: solo lo ve el usuario de presentación, y él no ve
// nada de la operación real (ver auth.js, comun.js e inventario.js: columnas `demostracion`).
//
// Uso (en el servidor): sudo ./logbook.sh presentacion          crea o reinicia la presentación e imprime la clave
//                       sudo ./logbook.sh presentacion --borrar borra todos los datos de la presentación
//                       sudo ./logbook.sh presentacion --clave=MiClave2026
//
// Marcas y modelos son de productos reales del mercado colombiano, como ejemplo; series, facturas, personas y
// valores son inventados.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crearPool, migrar, tx } from './db.js';
import { hashClave } from './auth.js';
import { AREAS_INICIALES } from './logic/constantes.js';
import { hoyBogota, sumarDias } from './logic/fechas.js';
import { nuevoCodigo, actualizarEstadoPorReportes } from './activos.js';
import { regenerarPlan } from './cronograma.js';
import { pendiente } from './demo.js';
import { registrarMovimiento } from './inventario.js';

export const SIGLA = 'PRU';
export const USUARIO = 'presentacion';
const NOMBRE_UNIDAD = 'Motel Presentación';
const SUB_FOTOS = 'presentacion';
const H = 3600e3;

// Permisos del usuario de presentación: todo lo operativo. Nada que cambie catálogos compartidos con la operación real
// (proveedores, plantillas de formatos, clases, listas de chequeo, tarifas, habitaciones).
export const PERMISOS_PRESENTACION = ['pendientes.ver', 'pendientes.reportar', 'pendientes.fueraServicio', 'pendientes.asignar', 'pendientes.tomar', 'pendientes.prioridad',
  'pendientes.trabajar', 'pendientes.costos', 'pendientes.verificar', 'pendientes.reabrir', 'pendientes.anular', 'pendientes.comentar',
  'cronograma.ver', 'cronograma.planesCrear', 'cronograma.planesEditar', 'cronograma.mover', 'cronograma.ejecutar', 'cronograma.verificar', 'cronograma.exportar',
  'activos.ver', 'activos.valores', 'activos.crear', 'activos.editar', 'activos.trasladar', 'activos.baja', 'activos.documentos', 'activos.mantenimiento', 'activos.etiquetas',
  'formatos.pdf', 'informes.ver', 'informes.costos', 'informes.exportar', 'proveedores.ver',
  'repuestos.ver', 'repuestos.editar', 'repuestos.movimientos', 'herramientas.ver', 'herramientas.editar', 'herramientas.prestar', 'herramientas.baja',
  'chequeo.hacer', 'chequeo.resultados', 'ubicaciones.qr'];

// Personas de la presentación (inventadas). Solo el primero puede entrar; los demás aparecen como técnicos y recepción.
const PERSONAS = [
  { k: 'presentador', usuario: USUARIO, nombre: 'Usuario de presentación', rol: 'jefe' },
  { k: 'tec1', usuario: 'pru.tecnico1', nombre: 'Carlos Mendoza (prueba)', rol: 'operador' },
  { k: 'tec2', usuario: 'pru.tecnico2', nombre: 'Andrés Ríos (prueba)', rol: 'operador' },
  { k: 'recepcion', usuario: 'pru.recepcion', nombre: 'Recepción (prueba)', rol: 'recepcion' },
];

// Clases que la presentación necesita y que una instalación quizá no tiene: se crean marcadas como de prueba (no
// aparecen en el catálogo real). Si ya existe una clase real con ese nombre o sigla, se usa la real.
const CLASES_EXTRA = [
  { nombre: 'Parlante', sigla: 'PL', grupo: 'equipos', vida: 5, obligatorios: ['marca', 'serie'] },
  { nombre: 'Lámpara', sigla: 'LA', grupo: 'equipos', vida: 6, obligatorios: [] },
  { nombre: 'Lavamanos', sigla: 'LM', grupo: 'instalaciones', vida: 20, obligatorios: ['marca'] },
  { nombre: 'Sanitario', sigla: 'SN', grupo: 'instalaciones', vida: 20, obligatorios: ['marca'] },
  { nombre: 'Grifería', sigla: 'GR', grupo: 'instalaciones', vida: 10, obligatorios: ['marca'] },
  { nombre: 'Ducha', sigla: 'DU', grupo: 'instalaciones', vida: 10, obligatorios: ['marca'] },
  { nombre: 'Cerradura', sigla: 'CE', grupo: 'instalaciones', vida: 8, obligatorios: ['marca', 'serie'] },
];

// Generador repetible (la presentación sale igual cada vez)
let semilla = 20261214;
const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
const entre = (a, b) => a + azar() * (b - a);
const uno = (l) => l[Math.floor(azar() * l.length)];
const serie = (prefijo, n, largo = 7) => `${prefijo}${String(Math.floor(azar() * 10 ** largo)).padStart(largo, '0')}${String(n).padStart(2, '0')}`;

/** Ids de lo que es de la presentación (unidades y usuarios). */
async function idsPresentacion(db) {
  const { rows: u } = await db.query('select id from unidades where demostracion');
  const { rows: p } = await db.query('select id from usuarios where demostracion');
  return { unidades: u.map((x) => x.id), usuarios: p.map((x) => x.id) };
}

/** Borra TODOS los datos de las unidades de presentación (no toca nada de la operación real). Deja la unidad y los usuarios. */
export async function borrarDatos(db, dirFotos) {
  const { unidades: U, usuarios: D } = await idsPresentacion(db);
  if (!U.length && !D.length) return { reportes: 0 };
  const archivos = [];
  const n = await tx(db, async (c) => {
    const q = (sql) => c.query(sql, [U]);
    const R = '(select id from reportes where unidad_id = any($1))';
    const E = '(select id from equipos where unidad_id = any($1))';
    const T = '(select id from tareas_programadas where unidad_id = any($1))';
    const UB = '(select id from ubicaciones where unidad_id = any($1))';
    const REP = '(select id from repuestos where demostracion)';
    const { rows: fotos } = await q(`select archivo, miniatura from reporte_fotos where reporte_id in ${R} or rutina_id in (select id from rutinas where unidad_id = any($1))`);
    const { rows: docs } = await q(`select archivo from activo_documentos where equipo_id in ${E}`).catch(() => ({ rows: [] }));
    archivos.push(...fotos.flatMap((f) => [f.archivo, f.miniatura]), ...docs.map((d) => d.archivo));
    const { rows: [cuenta] } = await q(`select count(*)::int as n from ${R} x`);
    await c.query('delete from notificaciones where unidad_id = any($1) or usuario_id = any($2) or reporte_id in (select id from reportes where unidad_id = any($1))', [U, D]);
    await q(`delete from herramienta_movimientos where herramienta_id in (select id from herramientas where unidad_id = any($1))`);
    await q('delete from herramientas where unidad_id = any($1)');
    await q(`delete from repuesto_reservas where unidad_id = any($1) or repuesto_id in ${REP}`);
    await q(`delete from repuesto_movimientos where unidad_id = any($1) or otra_unidad_id = any($1) or repuesto_id in ${REP} or reporte_id in ${R} or tarea_id in ${T} or equipo_id in ${E}`);
    await q(`delete from repuesto_existencias where unidad_id = any($1) or repuesto_id in ${REP}`);
    await q(`delete from materiales where reporte_id in ${R}`);
    await q(`delete from reporte_fotos where reporte_id in ${R}`);
    await q(`delete from comentarios where reporte_id in ${R}`);
    await q(`delete from reporte_historial where reporte_id in ${R}`);
    await q(`delete from bloqueos where reporte_id in ${R} or ubicacion_id in ${UB}`);
    await q(`delete from chequeos where ubicacion_id in ${UB}`);
    await q(`delete from tarea_activos where tarea_id in ${T} or equipo_id in ${E}`);
    await q(`delete from tarea_documentos where tarea_id in ${T}`);
    await q(`delete from activo_historial where equipo_id in ${E}`);
    await q(`delete from activo_documentos where equipo_id in ${E}`);
    await q('update reportes set tarea_programada_id = null, preventivo_id = null, equipo_id = null where unidad_id = any($1)');
    await q('delete from reportes where unidad_id = any($1)');
    await q('delete from reporte_fotos where rutina_id in (select id from rutinas where unidad_id = any($1))');
    await q('delete from rutinas where unidad_id = any($1)');
    await q('update tareas_programadas set reprogramacion_de = null where unidad_id = any($1)');
    await q('delete from tareas_programadas where unidad_id = any($1)');
    await q('delete from planes where unidad_id = any($1)');
    await q('delete from cronogramas where unidad_id = any($1)');
    await q('delete from preventivos where unidad_id = any($1)');
    await q('delete from equipos where unidad_id = any($1)');
    await q('delete from consecutivos_activo where unidad_id = any($1)');
    await c.query('delete from repuestos where demostracion');
    await q('delete from ubicaciones where unidad_id = any($1)');
    await q('update unidades set consecutivo = 0, consecutivo_rutina = 0 where id = any($1)');
    await c.query('delete from sesiones where usuario_id = any($1)', [D]);
    return cuenta.n;
  });
  for (const a of archivos) if (a) fs.rmSync(path.join(dirFotos, a), { force: true });
  fs.rmSync(path.join(dirFotos, SUB_FOTOS), { recursive: true, force: true });
  return { reportes: n };
}

/** Unidad, clases y personas de la presentación (los crea o los reutiliza). Devuelve la clave del presentador. */
async function prepararBase(db, clave) {
  return tx(db, async (c) => {
    const { rows: [otra] } = await c.query('select id from unidades where sigla = $1 and not demostracion', [SIGLA]);
    if (otra) throw new Error(`Ya existe una unidad real con la sigla ${SIGLA}. La presentación no la toca.`);
    let { rows: [un] } = await c.query('select * from unidades where sigla = $1', [SIGLA]);
    if (!un) ({ rows: [un] } = await c.query('insert into unidades (nombre, sigla, demostracion, tarifa_hora) values ($1, $2, true, 30000) returning *', [NOMBRE_UNIDAD, SIGLA]));
    else await c.query('update unidades set activa = true, demostracion = true, nombre = $2, tarifa_hora = 30000 where id = $1', [un.id, NOMBRE_UNIDAD]);
    for (const [i, k] of CLASES_EXTRA.entries()) {
      const { rows: [ya] } = await c.query('select id from clases_activo where lower(nombre) = lower($1) or sigla = $2', [k.nombre, k.sigla]);
      if (!ya) await c.query(`insert into clases_activo (nombre, sigla, grupo, obligatorios, vida_util_anos, orden, demostracion) values ($1,$2,$3,$4,$5,$6,true)`,
        [k.nombre, k.sigla, k.grupo, k.obligatorios, k.vida, 900 + i]);
    }
    const personas = {};
    for (const p of PERSONAS) {
      const { rows: [ya] } = await c.query('select id, demostracion from usuarios where usuario = $1', [p.usuario]);
      if (ya && !ya.demostracion) throw new Error(`Ya existe un usuario real «${p.usuario}». La presentación no lo toca.`);
      // Solo el presentador conoce su clave; los demás quedan con una clave al azar que nadie sabe
      const hash = await hashClave(p.k === 'presentador' ? clave : crypto.randomBytes(24).toString('base64url'));
      const mas = p.k === 'presentador' ? PERMISOS_PRESENTACION : [];
      const { rows: [u] } = ya
        ? await c.query(`update usuarios set nombre = $2, rol = $3, clave_hash = $4, activo = true, suspendido = false, debe_cambiar_clave = false, todas_unidades = false,
              permisos_mas = $5, permisos_menos = '{}', compartido = false where id = $1 returning id, nombre`, [ya.id, p.nombre, p.rol, hash, mas])
        : await c.query(`insert into usuarios (usuario, nombre, rol, clave_hash, debe_cambiar_clave, todas_unidades, demostracion, permisos_mas) values ($1,$2,$3,$4,false,false,true,$5)
              returning id, nombre`, [p.usuario, p.nombre, p.rol, hash, mas]);
      await c.query('delete from usuario_unidades where usuario_id = $1', [u.id]);
      await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [u.id, un.id]);
      personas[p.k] = { ...u, usuario: p.usuario };
    }
    return { unidad: un, personas };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Dotación de las habitaciones (marcas reales de ejemplo; series inventadas)
const AIRES = [
  { marca: 'LG', modelo: 'Dual Inverter VM121C8', serie: 'LG-412K', btu: '12.000 BTU', valor: 1899000 },
  { marca: 'Samsung', modelo: 'WindFree AR12BSFAMWK', serie: 'SAM-0QJ', btu: '12.000 BTU', valor: 2149000 },
  { marca: 'Carrier', modelo: 'XPower Inverter 42QHC018', serie: 'CAR-18X', btu: '18.000 BTU', valor: 2690000 },
];
const TVS = [
  { marca: 'Samsung', modelo: 'Crystal UHD UN43CU7000', serie: '0B2T3', pulgadas: '43 pulgadas', valor: 1549000 },
  { marca: 'LG', modelo: 'UHD 50UR7800PSB', serie: '403RMX', pulgadas: '50 pulgadas', valor: 1799000 },
  { marca: 'Hisense', modelo: '55A6K', serie: 'HS55A', pulgadas: '55 pulgadas', valor: 1999000 },
];
const PARLANTES = [
  { marca: 'JBL', modelo: 'Flip 6', serie: 'JBLF6', valor: 549000 },
  { marca: 'Sony', modelo: 'SRS-XB100', serie: 'SNYXB', valor: 289000 },
  { marca: 'Bose', modelo: 'SoundLink Flex', serie: 'BOSEF', valor: 799000 },
];
const MINIBARES = [
  { marca: 'Haceb', modelo: 'Minibar 46 L', serie: 'HCB46', valor: 789000 },
  { marca: 'Mabe', modelo: 'RMF045PYMRX0', serie: 'MBE45', valor: 899000 },
];
const COLCHONES = [{ marca: 'Spring', modelo: 'Sensaciones', valor: 1650000 }, { marca: 'Romance', modelo: 'Ortopédico Plus', valor: 1390000 }, { marca: 'Paraíso', modelo: 'Pillow Top', valor: 1520000 }];

/** Lo que tiene cada habitación: [sigla de clase, nombre, datos] */
function dotacion(n, tipo) {
  const suite = tipo === 'Suite', jacuzzi = tipo === 'Jacuzzi';
  const aire = suite ? AIRES[2] : AIRES[n % 2];
  const tv = suite ? TVS[2] : TVS[n % 2];
  const parlante = PARLANTES[n % 3];
  const minibar = MINIBARES[n % 2];
  const colchon = COLCHONES[n % 3];
  const medida = suite ? 'King' : 'Queen';
  const lista = [
    ['AA', 'Aire acondicionado', { marca: aire.marca, modelo: aire.modelo, serie: serie(aire.serie, n), capacidad: aire.btu, voltaje: '220 V', refrigerante: 'R-410A', valor: aire.valor, datos: { tipo: 'Mini split' }, garantia: 1095 }],
    ['TV', 'Televisor', { marca: tv.marca, modelo: tv.modelo, serie: serie(tv.serie, n), capacidad: tv.pulgadas, voltaje: '110 V', valor: tv.valor, garantia: 365 }],
    ['PL', 'Parlante', { marca: parlante.marca, modelo: parlante.modelo, serie: serie(parlante.serie, n, 6), voltaje: 'Batería recargable', valor: parlante.valor, accesorios: 'Cable de carga USB-C', garantia: 365 }],
    ['NV', 'Minibar', { marca: minibar.marca, modelo: minibar.modelo, serie: serie(minibar.serie, n), capacidad: '46 L', voltaje: '110 V', valor: minibar.valor, garantia: 365 }],
    ['CO', 'Colchón', { marca: colchon.marca, modelo: colchon.modelo, dimensiones: medida === 'King' ? '200 × 200 cm' : '160 × 190 cm', valor: colchon.valor + (suite ? 600000 : 0),
      datos: { medida, tipo: 'Resortes', firmeza: 'Media', ultimo_volteo: sumarDias(hoyBogota(), -20 - (n % 70)) } }],
    ['BC', 'Base de cama', { marca: 'Spring', modelo: `Base dividida ${medida}`, material: 'Madera y tela', valor: 690000 }],
    ['MN', 'Mesa de noche', { marca: 'Tugó', modelo: 'Mesa de noche 2 cajones', material: 'Madera aglomerada', valor: 249000 }],
    ['ES', 'Espejo', { marca: 'Corona', modelo: 'Espejo con marco', dimensiones: '80 × 120 cm', valor: 320000 }],
    ['CT', 'Cortinas', { marca: 'Hunter Douglas', modelo: 'Blackout enrollable', material: 'Tela blackout', valor: 410000 }],
    ['LA', 'Lámpara de techo', { marca: 'Philips', modelo: 'Panel LED 18 W', serie: serie('PHL', n, 5), voltaje: '110 V', valor: 89000 }],
    ['LM', 'Lavamanos', { marca: 'Corona', modelo: 'Lavamanos Avanti de sobreponer', material: 'Porcelana sanitaria', valor: 289000 }],
    ['GR', 'Grifería del lavamanos (llave)', { marca: 'Grival', modelo: 'Monocontrol Lavamanos Bari', serie: serie('GRV', n, 5), material: 'Metal cromado', valor: 259000, garantia: 1825 }],
    ['SN', 'Sanitario', { marca: 'Corona', modelo: 'Sanitario Avanti Plus', material: 'Porcelana sanitaria', valor: 469000 }],
    ['DU', 'Ducha', { marca: 'Grival', modelo: 'Ducha Monocontrol Prisma con regadera', serie: serie('GRD', n, 5), material: 'Metal cromado', valor: 389000, garantia: 1825 }],
    ['CE', 'Cerradura electrónica', { marca: 'Yale', modelo: 'YDM4109 (tarjeta y clave)', serie: serie('YAL', n, 6), voltaje: '4 pilas AA', valor: 990000, garantia: 730 }],
  ];
  if (jacuzzi || suite) lista.push(['JC', 'Jacuzzi', { marca: 'Jacuzzi', modelo: suite ? 'J-LX hidromasaje doble' : 'Classic hidromasaje', serie: serie('JCZ', n, 6), voltaje: '220 V', capacidad: suite ? '2 personas' : '1–2 personas', valor: suite ? 9800000 : 6900000, garantia: 730 }]);
  if (suite) lista.push(['SF', 'Sofá', { marca: 'Muebles Jamar', modelo: 'Sofá 2 puestos', material: 'Tela antifluidos', valor: 1290000 }]);
  return lista;
}

/** Equipos de las áreas comunes. */
const AREAS_DOTACION = [
  ['Cuarto de máquinas', 'MB', 'Motobomba principal', { marca: 'Pedrollo', modelo: 'CPm 158', serie: 'PED-5581207', capacidad: '1 HP', voltaje: '110/220 V', valor: 1450000, datos: { potencia_hp: 1 }, garantia: 365 }],
  ['Cuarto de máquinas', 'MB', 'Motobomba del jacuzzi', { marca: 'Pedrollo', modelo: 'PKm 60', serie: 'PED-2204418', capacidad: '0,5 HP', voltaje: '110 V', valor: 690000, datos: { potencia_hp: 0.5 } }],
  ['Cuarto de máquinas', 'CA', 'Calentador de paso', { marca: 'Challenger', modelo: 'Calentador de paso 12 L gas natural', serie: 'CHL-1207731', capacidad: '12 L/min', valor: 1190000, datos: { tipo: 'De paso' }, garantia: 730 }],
  ['Cuarto de máquinas', 'PE', 'Planta eléctrica', { marca: 'Cummins', modelo: 'C22 D5', serie: 'CMS-88120416', capacidad: '22 kVA', voltaje: '220 V', valor: 48000000, datos: { horas_uso: 1240 }, garantia: 730 }],
  ['Cuarto de máquinas', 'TE', 'Tablero eléctrico general', { marca: 'Schneider Electric', modelo: 'Tablero trifásico 24 circuitos', valor: 2350000 }],
  ['Tanques', 'TA', 'Tanque elevado', { marca: 'Colempaques', modelo: 'Tanque 5.000 L', material: 'Polietileno', valor: 2190000, datos: { volumen: 5000 } }],
  ['Tanques', 'TA', 'Tanque subterráneo', { marca: 'Eternit', modelo: 'Tanque 2.000 L', material: 'Polietileno', valor: 990000, datos: { volumen: 2000 } }],
  ['Lavandería', 'LV', 'Lavadora industrial', { marca: 'Whirlpool', modelo: 'Xpert System 28 kg', serie: 'WHP-3319A82', capacidad: '28 kg', voltaje: '110 V', valor: 3290000, garantia: 365 }],
  ['Lavandería', 'SC', 'Secadora', { marca: 'Samsung', modelo: 'DV22N6800HW', serie: 'SAM-DV22-0841', capacidad: '22 kg', voltaje: '220 V', valor: 3590000, garantia: 365 }],
  ['Recepción', 'EX', 'Extintor de recepción', { marca: 'Extintores Kidde', modelo: 'PQS 20 lb', capacidad: '20 lb', valor: 180000, datos: { agente: 'Polvo químico seco (PQS)', fecha_recarga: sumarDias(hoyBogota(), -300), vence_recarga: sumarDias(hoyBogota(), 65) } }],
  ['Pasillos', 'EX', 'Extintor del pasillo', { marca: 'Extintores Kidde', modelo: 'Solkaflam 3700 g', capacidad: '3.700 g', valor: 320000, datos: { agente: 'Solkaflam', fecha_recarga: sumarDias(hoyBogota(), -350), vence_recarga: sumarDias(hoyBogota(), 15) } }],
  ['Cocina', 'NV', 'Nevera de la cocina', { marca: 'Haceb', modelo: 'Nevera No Frost 240 L', serie: 'HCB-NF240-117', capacidad: '240 L', voltaje: '110 V', valor: 1690000, garantia: 365 }],
  ['Recepción', 'AA', 'Aire de recepción', { marca: 'LG', modelo: 'Dual Inverter VM181C8', serie: 'LG-418K9921', capacidad: '18.000 BTU', voltaje: '220 V', refrigerante: 'R-410A', valor: 2390000, datos: { tipo: 'Mini split' } }],
  ['Recepción', 'TV', 'Monitor de cámaras', { marca: 'Samsung', modelo: 'Monitor 32 pulgadas', serie: 'SAM-MON-3277', capacidad: '32 pulgadas', valor: 890000 }],
];

/** Daños de la presentación por clase de activo (para que el historial de cada equipo tenga sentido). */
const DANOS_CLASE = {
  AA: ['Aire acondicionado', ['El aire no enfría', 'El aire gotea', 'El aire hace ruido', 'Control del aire perdido']],
  TV: ['TV y señal', ['TV sin señal', 'TV no prende', 'Control de TV dañado']],
  PL: ['Electrodomésticos y equipos', ['El parlante no se conecta por Bluetooth', 'El parlante no carga']],
  NV: ['Electrodomésticos y equipos', ['Minibar no enfría', 'Minibar hace ruido']],
  GR: ['Plomería', ['Gotea la llave del lavamanos', 'La llave del lavamanos está dura']],
  DU: ['Plomería', ['Gotea la ducha', 'Sin presión de agua en la ducha', 'La ducha no calienta']],
  SN: ['Plomería', ['Sanitario tapado', 'El sanitario no descarga', 'Fuga en el tanque del sanitario']],
  LM: ['Plomería', ['Lavamanos tapado', 'Sifón suelto del lavamanos']],
  CE: ['Cerrajería', ['La cerradura no lee la tarjeta', 'Cerradura sin pilas', 'Puerta no cierra bien']],
  LA: ['Eléctrico', ['No prende la luz', 'Lámpara parpadea']],
  JC: ['Jacuzzi o sauna', ['Jacuzzi no prende', 'No calienta el agua del jacuzzi', 'Bomba del jacuzzi hace ruido']],
  CO: ['Mobiliario', ['Colchón hundido', 'Colchón manchado']],
  ES: ['Mobiliario', ['Espejo roto']],
  CT: ['Mobiliario', ['Cortina dañada', 'La cortina no enrolla']],
};
const MATERIALES = { AA: [['Filtro de aire', 1, 25000], ['Gas refrigerante R-410A (recarga)', 1, 120000]], TV: [['Control remoto universal', 1, 35000]], GR: [['Cartucho monocontrol Grival', 1, 68000]],
  DU: [['Empaque y o-ring', 2, 4500]], SN: [['Kit de válvula de descarga', 1, 42000]], CE: [['Pilas AA (paquete x4)', 1, 18000]], LA: [['Panel LED 18 W', 1, 52000]], JC: [['Empaque de bomba', 1, 38000]] };

// ---------------------------------------------------------------------------------------------------------------
export async function cargarPresentacion({ databaseUrl, dirFotos, clave = null, log = console }) {
  const db = crearPool(databaseUrl);
  try {
    await migrar(db);
    semilla = 20261214;
    const claveFinal = clave || `Pres-${crypto.randomBytes(5).toString('base64url')}`;
    await borrarDatos(db, dirFotos);
    const { unidad: un, personas: P } = await prepararBase(db, claveFinal);
    const hoy = hoyBogota();
    const ahora = Date.now();

    // Habitaciones 101–110 y 201–210, y áreas comunes
    const { ubic, equipos } = await tx(db, async (c) => {
      for (const [i, n] of AREAS_INICIALES.entries()) await c.query(`insert into ubicaciones (unidad_id, clase, nombre, orden) values ($1, 'area', $2, $3)`, [un.id, n, i]);
      const habitaciones = [...Array.from({ length: 10 }, (_, i) => 101 + i), ...Array.from({ length: 10 }, (_, i) => 201 + i)];
      for (const n of habitaciones) {
        const tipo = n % 10 === 0 ? 'Suite' : n % 3 === 0 ? 'Jacuzzi' : n % 5 === 0 ? 'Temática' : 'Sencilla';
        await c.query(`insert into ubicaciones (unidad_id, clase, nombre, tipo, tarifa_hora) values ($1, 'habitacion', $2, $3, $4)`,
          [un.id, String(n), tipo, tipo === 'Suite' ? 45000 : tipo === 'Jacuzzi' ? 38000 : null]);
      }
      const { rows: ubs } = await c.query('select * from ubicaciones where unidad_id = $1 order by id', [un.id]);
      const { rows: clases } = await c.query('select id, sigla, vida_util_anos from clases_activo');
      const clase = (s) => clases.find((x) => x.sigla === s);
      const lista = [];
      const crear = async (ub, sigla, nombre, d, edadDias) => {
        const k = clase(sigla) || clase('OT');
        if (!k) return;
        const codigo = await nuevoCodigo(c, un.id, k.sigla);
        const compra = sumarDias(hoy, -edadDias);
        const { rows: [e] } = await c.query(`insert into equipos (unidad_id, ubicacion_id, clase_id, tipo, codigo, nombre, marca, modelo, serie, capacidad, voltaje, refrigerante, dimensiones,
            material, accesorios, datos, valor, factura, fecha_compra, garantia_hasta, vida_util_anos, creado)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) returning id`,
        [un.id, ub.id, k.id, nombre, codigo, `${nombre} ${ub.clase === 'habitacion' ? `hab. ${ub.nombre}` : `· ${ub.nombre}`}`, d.marca || null, d.modelo || null, d.serie || null,
          d.capacidad || null, d.voltaje || null, d.refrigerante || null, d.dimensiones || null, d.material || null, d.accesorios || null, JSON.stringify(d.datos || {}), d.valor ?? null,
          `FE-PRU-${String(1000 + (edadDias % 900)).padStart(5, '0')}`, compra, d.garantia ? sumarDias(compra, d.garantia) : null, k.vida_util_anos, new Date(`${compra}T10:00:00-05:00`)]);
        await c.query(`insert into activo_historial (equipo_id, tipo, descripcion, creado) values ($1, 'codigo', $2, $3)`, [e.id, `Recibió el código ${codigo}`, new Date(`${compra}T10:00:00-05:00`)]);
        lista.push({ id: e.id, sigla: k.sigla, ubicacionId: ub.id, nombre });
      };
      for (const ub of ubs.filter((x) => x.clase === 'habitacion')) {
        const n = Number(ub.nombre);
        // A una habitación le faltan datos (para mostrar el aviso de «datos por completar»)
        for (const [sigla, nombre, d] of dotacion(n, ub.tipo)) await crear(ub, sigla, nombre, n === 207 && sigla === 'TV' ? { ...d, serie: null } : d, 200 + ((n * 37) % 600));
      }
      for (const [area, sigla, nombre, d] of AREAS_DOTACION) await crear(ubs.find((x) => x.nombre === area), sigla, nombre, d, 400 + nombre.length * 13);
      return { ubic: ubs, equipos: lista };
    });

    // Historia de 90 días de daños, casi todos verificados, cada uno ligado a su equipo
    const { rows: cats } = await db.query('select * from categorias');
    const cat = (n) => cats.find((x) => x.nombre === n) || cats.find((x) => x.nombre === 'Otro') || cats[0];
    const habitaciones = ubic.filter((x) => x.clase === 'habitacion');
    const ctx = { dirFotos, ahora, jefe: P.presentador, recepcion: () => P.recepcion, subFotos: SUB_FOTOS };
    const resp = () => uno([P.tec1, P.tec1, P.tec2]);
    const conEquipo = Object.keys(DANOS_CLASE);
    const historia = [];
    for (let i = 0; i < 85; i++) {
      const repetida = i % 9 === 0; // la 104 tiene la ducha que falla una y otra vez
      const ub = repetida ? habitaciones.find((x) => x.nombre === '104') : uno(habitaciones);
      const sigla = repetida ? 'DU' : uno(conEquipo);
      const eq = equipos.find((e) => e.ubicacionId === ub.id && e.sigla === sigla);
      if (!eq) continue;
      const [catNom, titulos] = DANOS_CLASE[sigla];
      const prioridad = uno(['muy_urgente', 'urgente', 'urgente', 'normal', 'normal', 'normal', 'puede_esperar']);
      historia.push({ equipo: eq, sigla, unidad: un, ubicacion: ub, categoria: cat(catNom), titulo: uno(titulos), prioridad, creado: ahora - entre(5, 90) * 24 * H,
        final: azar() < 0.96 ? 'verificado' : 'anulado', reporta: uno([P.recepcion, P.recepcion, P.presentador]), resp: resp(), nombreReportante: uno(['Laura', 'Camila', 'Diana', null]),
        fuera: prioridad === 'muy_urgente', reabrir: azar() < 0.07, espera: azar() < 0.1 ? 'Repuesto: pedido al proveedor' : null, solucion: entre(0.1, 1.1),
        materiales: azar() < 0.55 ? MATERIALES[sigla] || null : null, motivo: 'Duplicado de otro reporte' });
    }
    const h = (dias) => ahora - dias * 24 * H;
    const eqDe = (hab, sigla) => equipos.find((e) => e.ubicacionId === habitaciones.find((x) => x.nombre === hab).id && e.sigla === sigla);
    const habDe = (n) => habitaciones.find((x) => x.nombre === n);
    const hoyList = [
      { equipo: eqDe('102', 'SN'), ubicacion: habDe('102'), categoria: cat('Plomería'), titulo: 'Fuga en el tanque del sanitario', descripcion: 'Sale agua por la base y moja el piso del baño.', prioridad: 'muy_urgente', creado: ahora - 1.5 * H, final: 'reportado', reporta: P.recepcion, nombreReportante: 'Laura', fuera: true },
      { equipo: eqDe('107', 'AA'), ubicacion: habDe('107'), categoria: cat('Aire acondicionado'), titulo: 'El aire no enfría', prioridad: 'urgente', creado: ahora - 20 * H, final: 'asignado', reporta: P.recepcion, nombreReportante: 'Camila', resp: P.tec1 },
      { equipo: eqDe('110', 'TV'), ubicacion: habDe('110'), categoria: cat('TV y señal'), titulo: 'TV sin señal', prioridad: 'normal', creado: h(1.2), final: 'en_proceso', reporta: P.recepcion, resp: P.tec2, comentario: [P.tec2, 'El problema es el decodificador. Pedí uno a la oficina.'] },
      { equipo: eqDe('103', 'JC'), ubicacion: habDe('103'), categoria: cat('Jacuzzi o sauna'), titulo: 'Bomba del jacuzzi hace ruido', prioridad: 'urgente', creado: h(2), final: 'en_espera', espera: 'Proveedor externo: el técnico de bombas viene el viernes', esperaQuien: 'Técnico de bombas', compromiso: sumarDias(hoy, 2), reporta: P.presentador, resp: P.tec1 },
      { equipo: eqDe('105', 'LA'), ubicacion: habDe('105'), categoria: cat('Eléctrico'), titulo: 'No prende la luz', prioridad: 'urgente', creado: ahora - 9 * H, final: 'terminado', reporta: P.recepcion, resp: P.tec1, solucion: 0.25, materiales: MATERIALES.LA },
      { equipo: eqDe('104', 'DU'), ubicacion: habDe('104'), categoria: cat('Plomería'), titulo: 'Gotea la ducha', prioridad: 'urgente', creado: h(1.6), final: 'reabierto', reabrir: true, reporta: P.recepcion, resp: P.tec2, solucion: 0.3 },
      { equipo: eqDe('201', 'CE'), ubicacion: habDe('201'), categoria: cat('Cerrajería'), titulo: 'La cerradura no lee la tarjeta', descripcion: 'Toca entrar con la llave maestra.', prioridad: 'muy_urgente', creado: ahora - 6 * H, final: 'en_proceso', reporta: P.recepcion, resp: P.tec2, fuera: true },
      { equipo: eqDe('206', 'PL'), ubicacion: habDe('206'), categoria: cat('Electrodomésticos y equipos'), titulo: 'El parlante no se conecta por Bluetooth', prioridad: 'puede_esperar', creado: h(3), final: 'reportado', reporta: P.recepcion },
      { equipo: eqDe('208', 'NV'), ubicacion: habDe('208'), categoria: cat('Electrodomésticos y equipos'), titulo: 'Minibar no enfría', prioridad: 'normal', creado: h(1), final: 'terminado', reporta: P.recepcion, resp: P.tec1, solucion: 0.5 },
      { equipo: eqDe('210', 'JC'), ubicacion: habDe('210'), categoria: cat('Jacuzzi o sauna'), titulo: 'No calienta el agua del jacuzzi', prioridad: 'urgente', creado: h(4), final: 'verificado', reporta: P.recepcion, resp: P.tec2, solucion: 0.5 },
      { ubicacion: ubic.find((x) => x.nombre === 'Lavandería'), equipo: equipos.find((e) => e.nombre === 'Lavadora industrial'), categoria: cat('Electrodomésticos y equipos'), titulo: 'Lavadora no centrifuga', prioridad: 'normal', creado: h(3.5), final: 'asignado', reporta: P.presentador, resp: P.tec1 },
      { equipo: eqDe('109', 'GR'), ubicacion: habDe('109'), categoria: cat('Plomería'), titulo: 'Gotea la llave del lavamanos (repetido)', prioridad: 'normal', creado: ahora - 1.2 * H, final: 'anulado', motivo: 'Duplicado de otro reporte de la misma habitación', reporta: P.recepcion },
    ].filter((p) => p.equipo && p.ubicacion).map((p) => ({ unidad: un, ...p }));

    const ligados = [];
    await tx(db, async (c) => {
      for (const p of [...historia.sort((a, b) => a.creado - b.creado), ...hoyList]) {
        const id = await pendiente(c, ctx, p);
        await c.query('update reportes set equipo_id = $2, costo_mano_obra = case when estado = \'verificado\' and id % 3 = 0 then 20000 else costo_mano_obra end where id = $1', [id, p.equipo.id]);
        ligados.push(p.equipo.id);
      }
    });
    for (const e of [...new Set(ligados)]) await actualizarEstadoPorReportes(db, e);

    // Mantenimiento preventivo y cronograma anual
    await tx(db, async (c) => {
      const area = (n) => ubic.find((x) => x.nombre === n);
      const prev = (lugar, catNom, titulo, cada, unidadTiempo, proxima, respId, equipoId = null) => c.query(`insert into preventivos (unidad_id, ubicacion_id, equipo_id, categoria_id, titulo, prioridad, cada, unidad_tiempo, proxima, responsable_id)
        values ($1,$2,$3,$4,$5,'normal',$6,$7,$8,$9)`, [un.id, lugar.id, equipoId, cat(catNom).id, titulo, cada, unidadTiempo, proxima, respId]);
      await prev(area('Cuarto de máquinas'), 'Aire acondicionado', 'Limpiar filtros de todos los aires', 1, 'meses', sumarDias(hoy, 5), P.tec1.id);
      await prev(area('Cuarto de máquinas'), 'Plomería', 'Revisar motobomba principal', 3, 'meses', sumarDias(hoy, 18), P.tec1.id, equipos.find((e) => e.nombre === 'Motobomba principal')?.id);
      await prev(habDe('103'), 'Jacuzzi o sauna', 'Limpieza de tuberías del jacuzzi', 2, 'semanas', sumarDias(hoy, 2), P.tec2.id);
      await prev(area('Recepción'), 'Otro', 'Revisar extintores', 12, 'meses', sumarDias(hoy, 60), null);
    });
    await cronograma(db, { un, P, hoy });
    await inventario(db, { un, P, equipos });

    // Chequeos de los últimos días (tres habitaciones quedan atrasadas, para el aviso)
    await db.query(`insert into chequeos (ubicacion_id, usuario_id, nombre_actor, resultados, creado)
      select id, $2, 'Recepción (prueba)', '[]', now() - make_interval(days => (id % 5), hours => 2) from ubicaciones where unidad_id = $1 and clase = 'habitacion' and nombre not in ('108', '205', '209')`, [un.id, P.recepcion.id]);
    await db.query(`insert into chequeos (ubicacion_id, usuario_id, nombre_actor, resultados, creado)
      select id, $2, 'Recepción (prueba)', '[]', now() - interval '12 days' from ubicaciones where unidad_id = $1 and nombre in ('108', '205', '209')`, [un.id, P.recepcion.id]);

    const { rows: [cuenta] } = await db.query(`select (select count(*)::int from reportes where unidad_id = $1) as reportes, (select count(*)::int from equipos where unidad_id = $1) as activos,
      (select count(*)::int from ubicaciones where unidad_id = $1 and clase = 'habitacion') as habitaciones`, [un.id]);
    log.log?.(`Presentación lista en ${NOMBRE_UNIDAD} (${SIGLA}).`);
    return { ...cuenta, usuario: USUARIO, clave: claveFinal };
  } finally {
    await db.end();
  }
}

/** Planes del año (aires, colchones, motobomba, extintores, tanques, jacuzzis) con lo pasado ejecutado activo por activo. */
async function cronograma(db, { un, P, hoy }) {
  const anio = hoy.slice(0, 4);
  const { rows: pls } = await db.query('select id, codigo, actividades, mediciones, campos from plantillas');
  const pl = (cod) => pls.find((x) => x.codigo === cod);
  const { rows: clases } = await db.query('select id, sigla from clases_activo');
  const clase = (s) => clases.find((x) => x.sigla === s)?.id;
  const planes = [
    { nombre: 'Mantenimiento de aires acondicionados', clase: 'AA', frec: 'trimestral', inicio: `${anio}-02-10`, dur: 5, resp: P.tec1.id, pl: 'FMT-MTO-AA-01', costo: 45000, materiales: 'Desengrasante, filtros' },
    { nombre: 'Volteo y limpieza de colchones', clase: 'CO', frec: 'trimestral', inicio: `${anio}-01-20`, dur: 3, resp: P.tec2.id, pl: 'FMT-MTO-CO-01' },
    { nombre: 'Motobombas', clase: 'MB', frec: 'mensual', inicio: `${anio}-01-08`, dur: 1, resp: P.tec1.id, pl: 'FMT-MTO-MB-01', costo: 20000 },
    { nombre: 'Recarga de extintores', clase: 'EX', frec: 'anual', inicio: `${anio}-03-01`, dur: 2, resp: P.tec2.id, pl: 'FMT-MTO-EX-01', costo: 60000 },
    { nombre: 'Lavado de tanques', clase: 'TA', frec: 'semestral', inicio: `${anio}-06-10`, dur: 1, resp: P.tec1.id, pl: 'FMT-MTO-TA-01', costo: 350000 },
    { nombre: 'Jacuzzis: limpieza y desinfección', clase: 'JC', frec: 'mensual', inicio: `${anio}-01-15`, dur: 2, resp: P.tec2.id, costo: 30000, materiales: 'Desinfectante para tuberías' },
  ].filter((p) => clase(p.clase));
  await tx(db, async (c) => {
    for (const p of planes) {
      const plantilla = p.pl ? pl(p.pl) : null;
      const { rows: [n] } = await c.query(`insert into planes (unidad_id, nombre, clase_id, frecuencia, inicio, duracion_dias, responsable_tipo, responsable_id, plantilla_id,
          actividades, mediciones, campos, materiales, costo_estimado, dias_aviso, creado)
        values ($1,$2,$3,$4,$5,$6,'interno',$7,$8,$9,$10,$11,$12,$13,7,$14) returning id`,
      [un.id, p.nombre, clase(p.clase), p.frec, p.inicio, p.dur, p.resp, plantilla?.id ?? null, JSON.stringify(plantilla?.actividades || []), JSON.stringify(plantilla?.mediciones || []),
        JSON.stringify(plantilla?.campos || []), p.materiales || null, p.costo || 0, `${anio}-01-02T08:00:00-05:00`]);
      await regenerarPlan(c, n.id, hoy);
    }
    const { rows: pasadas } = await c.query(`select t.*, p.actividades, p.mediciones, p.duracion_dias, p.costo_estimado, p.responsable_id, p.clase_id
      from tareas_programadas t join planes p on p.id = t.plan_id where t.unidad_id = $1 and t.fecha < $2 order by t.fecha`, [un.id, hoy]);
    for (const t of pasadas) {
      const { rows: acts } = await c.query(`select id from equipos where unidad_id = $1 and clase_id = $2 and estado <> 'dado_de_baja' order by id`, [un.id, t.clase_id]);
      const ids = acts.map((a) => a.id);
      if (!ids.length) continue;
      const limite = sumarDias(t.fecha, t.duracion_dias - 1);
      // La última de aires queda a medias (vencida), para mostrar el seguimiento
      const aMedias = limite < hoy && sumarDias(hoy, -25) < t.fecha && ids.length > 4;
      const hechos = aMedias ? ids.slice(0, Math.ceil(ids.length * 0.6)) : ids;
      for (const [k, e] of hechos.entries()) {
        const resultado = k === 2 ? 'observacion' : 'realizado';
        const dia = sumarDias(t.fecha, Math.min(t.duracion_dias - 1, Math.floor((k * t.duracion_dias) / hechos.length)));
        const actividades = Object.fromEntries((t.actividades || []).map((a) => [a.clave, 'si']));
        const mediciones = Object.fromEntries((t.mediciones || []).map((m) => [m.clave, { presion: 118 + (k % 5), psi: 118, amperaje: 5.2, voltaje: 221, temp_salida: 12, horas: 1200 + k * 10, temperatura: 38, volumen: 5000, concentracion: 2, contacto: 30 }[m.clave] ?? 1]));
        const mats = Number(t.costo_estimado) ? [{ descripcion: Number(t.costo_estimado) >= 100000 ? 'Servicio y materiales' : 'Desengrasante y filtros', cantidad: 1, valorUnitario: Number(t.costo_estimado) }] : [];
        await c.query(`insert into tarea_activos (tarea_id, equipo_id, resultado, actividades, mediciones, costo, observaciones, estado_final, usuario_id, registrado_en, materiales)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [t.id, e, resultado, JSON.stringify(actividades), JSON.stringify(mediciones), Number(t.costo_estimado), resultado === 'observacion' ? 'Drenaje lento: se destapó' : null,
          resultado === 'observacion' ? 'observacion' : 'operativo', t.responsable_id, `${dia}T${String(9 + (k % 8)).padStart(2, '0')}:30:00-05:00`, JSON.stringify(mats)]);
      }
      if (aMedias) {
        await c.query(`update tareas_programadas set estado = 'en_ejecucion', activos = $2, iniciada_en = $3, aviso_en = $3 where id = $1`, [t.id, ids, `${t.fecha}T09:00:00-05:00`]);
        continue;
      }
      const fin = `${limite}T16:00:00-05:00`;
      await c.query(`update tareas_programadas set estado = 'verificada', activos = $2, iniciada_en = $3, terminada_en = $4, terminada_por = $5, verificada_en = $4, verificada_por = $6, aviso_en = $3
        where id = $1`, [t.id, ids, `${t.fecha}T09:00:00-05:00`, fin, t.responsable_id, P.presentador.id]);
    }
  });
}

/** Repuestos (solo de la presentación) con existencias, y herramientas con su propia numeración. */
async function inventario(db, { un, P }) {
  for (const [nombre, categoria, marca, um, cant, minimo, valor] of [
    ['Filtro de aire mini split 12.000 BTU', 'Aires', 'LG', 'und', 14, 6, 25000], ['Gas refrigerante R-410A (cilindro 11,3 kg)', 'Aires', 'Genetron', 'und', 1, 1, 520000],
    ['Panel LED 18 W', 'Eléctrico', 'Philips', 'und', 4, 6, 52000], ['Cartucho monocontrol', 'Plomería', 'Grival', 'und', 6, 3, 68000],
    ['Kit de válvula de descarga', 'Plomería', 'Corona', 'und', 2, 3, 42000], ['Pilas AA (paquete x4)', 'Eléctrico', 'Duracell', 'paq', 20, 10, 18000],
    ['Control remoto universal', 'Electrónica', 'One For All', 'und', 3, 2, 35000], ['Cable 12 AWG', 'Eléctrico', 'Centelsa', 'm', 80, 30, 2500],
  ]) {
    const { rows: [r] } = await db.query(`insert into repuestos (nombre, categoria, marca, unidad_medida, minimo, valor_unitario, demostracion) values ($1,$2,$3,$4,$5,$6,true) returning id`,
      [nombre, categoria, marca, um, minimo, valor]);
    await db.query(`update repuestos set codigo = 'PRU-REP-' || lpad(id::text, 4, '0') where id = $1`, [r.id]);
    await registrarMovimiento(db, { repuestoId: r.id, unidadId: un.id, tipo: 'inicial', cantidad: cant, costoUnitario: valor, motivo: 'existencia inicial', nombre: 'Presentación' });
  }
  const herramientas = [
    ['Taladro percutor', 'electrica', 'DeWalt', 'DWD024', null, null], ['Multímetro digital', 'medicion', 'Fluke', '117', 12, null], ['Pinza amperimétrica', 'medicion', 'Fluke', '323', 220, null],
    ['Escalera de tijera 6 pasos', 'manual', 'Escaleras Ecuador', 'Aluminio 6 pasos', null, 6], ['Juego de llaves combinadas', 'manual', 'Stanley', '18 piezas', null, 1], ['Destapador de cañerías', 'manual', 'Truper', 'Sonda 10 m', null, null],
  ];
  for (const [i, [nombre, tipo, marca, modelo, calib, prestada]] of herramientas.entries()) {
    const { rows: [h] } = await db.query(`insert into herramientas (codigo, nombre, tipo, marca, modelo, unidad_id, bodega, valor, proxima_calibracion, ultima_calibracion, estado, prestada_a, prestada_desde)
      values ($1,$2,$3,$4,$5,$6,'Taller',$7,$8,$9,$10,$11, case when $12::int is null then null else now() - make_interval(days => $12::int) end) returning id`,
    [`PRU-HER-${String(i + 1).padStart(4, '0')}`, nombre, tipo, marca, modelo, un.id, 120000 + i * 60000, calib ? sumarDias(hoyBogota(), calib) : null, calib ? sumarDias(hoyBogota(), calib - 365) : null,
      prestada ? 'prestada' : 'disponible', prestada ? P.tec1.id : null, prestada]);
    await db.query(`insert into herramienta_movimientos (herramienta_id, tipo, nota, nombre_actor) values ($1, 'creada', 'Registrada para la presentación', 'Presentación')`, [h.id]);
    if (prestada) await db.query(`insert into herramienta_movimientos (herramienta_id, tipo, tecnico_id, nombre_actor, creado) values ($1, 'entrega', $2, 'Presentación', now() - make_interval(days => $3::int))`, [h.id, P.tec1.id, prestada]);
  }
}

/** Quita todo lo de la presentación y deja al usuario sin poder entrar. */
export async function quitarPresentacion({ databaseUrl, dirFotos }) {
  const db = crearPool(databaseUrl);
  try {
    await migrar(db);
    const r = await borrarDatos(db, dirFotos);
    await db.query(`update usuarios set activo = false, clave_hash = $1 where demostracion`, [await hashClave(crypto.randomBytes(24).toString('base64url'))]);
    await db.query('update unidades set activa = false where demostracion');
    return r;
  } finally {
    await db.end();
  }
}

const esPrincipal = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (esPrincipal) {
  const databaseUrl = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/logbook';
  const dirFotos = process.env.FOTOS_DIR || '/datos/fotos';
  try {
    if (process.argv.includes('--borrar')) {
      const r = await quitarPresentacion({ databaseUrl, dirFotos });
      console.log(`\nPresentación borrada (${r.reportes} pendientes de prueba). El usuario «${USUARIO}» ya no puede entrar. Nada de la operación real se tocó.\n`);
    } else {
      const clave = process.argv.find((a) => a.startsWith('--clave='))?.slice(8) || null;
      if (clave && clave.length < 8) throw new Error('La clave debe tener al menos 8 caracteres.');
      const r = await cargarPresentacion({ databaseUrl, dirFotos, clave, log: { log: () => {} } });
      console.log(`\nPresentación lista: ${r.habitaciones} habitaciones, ${r.activos} activos y ${r.reportes} pendientes en «${NOMBRE_UNIDAD}» (${SIGLA}).`);
      console.log('Solo se ve con este usuario y él no ve nada de la operación real:\n');
      console.log(`   Usuario: ${r.usuario}`);
      console.log(`   Clave:   ${r.clave}\n`);
      console.log('Para dejarla como nueva después de la presentación, vuelva a correr el mismo comando.\n');
    }
  } catch (e) {
    console.error(`\nNo se pudo: ${e.message}\n`);
    process.exit(1);
  }
}

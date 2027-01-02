// 12.10 Eliminar los datos de prueba desde la consola del servidor:
//   sudo ./logbook.sh limpiar-prueba                       → borra ALD-0001 a ALD-0004 (los de la revisión con Gerencia)
//   sudo ./logbook.sh limpiar-prueba ALD-0007 HOL-0002     → borra esos pendientes
//   sudo ./logbook.sh limpiar-prueba --activo=ALD-AA-0001  → además borra ese activo (solo si Gerencia lo confirmó)
//   sudo ./logbook.sh borrar-reportes                      → todos los reportes de daños: primero `--resumen` (no borra; deja el último
//                                                            id en la salida) y, ya confirmado, `--todos --hasta=ID`
import { crearPool } from './db.js';
import { eliminarReportes, eliminarActivo, resumenReportes } from './limpieza.js';
import { formatoFecha } from './logic/fechas.js';
import { plural } from './logic/texto.js';

const POR_DEFECTO = ['ALD-0001', 'ALD-0002', 'ALD-0003', 'ALD-0004'];
const args = process.argv.slice(2);
const activos = args.filter((a) => a.startsWith('--activo=')).map((a) => a.slice(9)).filter(Boolean);
const codigos = args.filter((a) => !a.startsWith('--'));
const soloActivos = args.includes('--solo-activos');
const hasta = Number(args.find((a) => a.startsWith('--hasta='))?.slice(8)) || 0;
const MOSTRAR = 40;
const db = crearPool(process.env.DATABASE_URL);
const dirFotos = process.env.FOTOS_DIR || '/datos/fotos';
async function mostrarResumen() {
  const r = await resumenReportes(db);
  const di = (t) => console.error(t); // el resumen es para la persona; por la salida normal solo va el id que usa logbook.sh
  if (!r.total) return di('· No hay reportes de daños: no hay nada que borrar.');
  for (const u of r.unidades) di(`  ${u.nombre} (${u.sigla}): ${plural(u.n, 'reporte', 'reportes')}, del ${formatoFecha(u.desde)} al ${formatoFecha(u.hasta)}, con ${plural(u.fotos, 'foto', 'fotos')}`);
  di('');
  for (const f of r.filas.slice(0, MOSTRAR)) di(`  ${f.codigo}  ${formatoFecha(f.creado)}  ${f.lugar}: ${f.titulo}`);
  if (r.total > MOSTRAR) di(`  … y ${r.total - MOSTRAR} más antiguos.`);
  console.log(r.ultimo);
}

async function borrarTodos() {
  const r = await eliminarReportes(db, { todos: true, hasta }, { dirFotos });
  console.log(`✔ ${plural(r.borrados.length, 'reporte borrado', 'reportes borrados')}, con sus fotos, comentarios, historial y avisos.`);
  for (const c of r.consecutivos) console.log(`  El próximo reporte de ${c.sigla} será ${c.siguiente}.`);
  const { rows: [n] } = await db.query(`select (select count(*) from usuarios)::int as u, (select count(*) from ubicaciones)::int as l, (select count(*) from equipos)::int as a`);
  console.log(`  Siguen ahí: ${plural(n.u, 'usuario', 'usuarios')}, ${plural(n.l, 'habitación o área', 'habitaciones y áreas')} y ${plural(n.a, 'activo', 'activos')}.`);
  console.log('  Quedó registrado en Auditoría.');
}

async function limpiar() {
  if (!soloActivos) {
    const r = await eliminarReportes(db, codigos.length ? codigos : POR_DEFECTO, { dirFotos });
    console.log(r.borrados.length ? `✔ Pendientes eliminados: ${r.borrados.join(', ')}` : '· No había pendientes con esos códigos.');
    if (r.noEncontrados.length && r.borrados.length) console.log(`· No existían: ${r.noEncontrados.join(', ')}`);
    for (const c of r.consecutivos) console.log(`  El próximo pendiente de ${c.sigla} será ${c.siguiente}.`);
  }
  for (const a of activos) {
    const e = await eliminarActivo(db, a, { dirFotos });
    console.log(e ? `✔ Activo eliminado: ${e.codigo}` : `· No existe el activo ${a}.`);
  }
  console.log('  Quedó registrado en Auditoría.');
}

try {
  if (args.includes('--resumen')) await mostrarResumen();
  else if (args.includes('--todos')) await borrarTodos();
  else await limpiar();
} catch (e) {
  console.error(`✘ ${e.message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}

// 12.10 Eliminar los datos de prueba desde la consola del servidor:
//   sudo ./logbook.sh limpiar-prueba                       → borra ALD-0001 a ALD-0004 (los de la revisión con Gerencia)
//   sudo ./logbook.sh limpiar-prueba ALD-0007 HOL-0002     → borra esos pendientes
//   sudo ./logbook.sh limpiar-prueba --activo=ALD-AA-0001  → además borra ese activo (solo si Gerencia lo confirmó)
import { crearPool } from './db.js';
import { eliminarReportes, eliminarActivo } from './limpieza.js';

const POR_DEFECTO = ['ALD-0001', 'ALD-0002', 'ALD-0003', 'ALD-0004'];
const args = process.argv.slice(2);
const activos = args.filter((a) => a.startsWith('--activo=')).map((a) => a.slice(9)).filter(Boolean);
const codigos = args.filter((a) => !a.startsWith('--'));
const soloActivos = args.includes('--solo-activos');
const db = crearPool(process.env.DATABASE_URL);
const dirFotos = process.env.FOTOS_DIR || '/datos/fotos';
try {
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
} catch (e) {
  console.error(`✘ ${e.message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}

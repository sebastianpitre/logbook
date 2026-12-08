// Crea o recupera la cuenta del Superadministrador (9.1). Solo la corre el ingeniero en el servidor:
//   sudo ./logbook.sh superadmin            → crea la cuenta o, si existe, le pone clave nueva y borra su verificación en dos pasos
//   node src/superadmin.js --si-falta       → la crea solo si no existe (lo usa «logbook.sh actualizar»)
import crypto from 'node:crypto';
import { crearPool, migrar } from './db.js';
import { hashClave } from './auth.js';
import { NOMBRE_SISTEMA } from './logic/constantes.js';
import { sembrarRoles } from './usuarios.js';

/** Clave fuerte de 20 caracteres (mayúsculas, minúsculas, números y símbolos). */
function claveFuerte() {
  const grupos = ['ABCDEFGHJKMNPQRSTUVWXYZ', 'abcdefghjkmnpqrstuvwxyz', '23456789', '.-_*#'];
  const todo = grupos.join('');
  const c = grupos.map((g) => g[crypto.randomInt(g.length)]);
  while (c.length < 20) c.push(todo[crypto.randomInt(todo.length)]);
  for (let i = c.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  return c.join('');
}

const siFalta = process.argv.includes('--si-falta');
const usuario = (process.argv.find((a) => a.startsWith('--usuario=')) || '').slice(10) || process.env.SUPERADMIN_USUARIO || 'admin.sistema';
const db = crearPool(process.env.DATABASE_URL);
try {
  await migrar(db);
  await sembrarRoles(db);
  const { rows: [s] } = await db.query(`select id, usuario from usuarios where rol = 'superadmin'`);
  if (s && siFalta) process.exit(0);
  const clave = claveFuerte();
  if (s) {
    await db.query(`update usuarios set clave_hash = $2, totp_secreto = null, debe_cambiar_clave = false, activo = true, intentos_fallidos = 0, bloqueado_hasta = null where id = $1`,
      [s.id, await hashClave(clave)]);
    await db.query('delete from sesiones where usuario_id = $1', [s.id]);
    await db.query('delete from equipos_conocidos where usuario_id = $1', [s.id]);
    await db.query(`insert into auditoria (usuario_id, accion, detalle) values ($1, 'superadmin_recuperado', '{}')`, [s.id]);
    console.log(`\n  Superadministrador recuperado\n  Usuario: ${s.usuario}\n  Clave:   ${clave}\n  Al entrar configure de nuevo la verificación en dos pasos.\n`);
  } else {
    const { rows: [n] } = await db.query(`insert into usuarios (usuario, nombre, rol, clave_hash, todas_unidades, debe_cambiar_clave) values ($1, $2, 'superadmin', $3, true, false) returning id`,
      [usuario, NOMBRE_SISTEMA, await hashClave(clave)]).catch((e) => {
      if (e.code === '23505') { console.error(`Ya existe un usuario «${usuario}». Use --usuario=otro.nombre`); process.exit(1); }
      throw e;
    });
    await db.query(`insert into auditoria (usuario_id, accion, detalle) values ($1, 'superadmin_creado', '{}')`, [n.id]);
    console.log(`\n  Superadministrador creado (cuenta oculta para el resto de la empresa)\n  Usuario: ${usuario}\n  Clave:   ${clave}\n  Al entrar le pedirá configurar la verificación en dos pasos con una app autenticadora.\n  Guarde estos datos en un lugar seguro.\n`);
  }
} finally {
  await db.end();
}

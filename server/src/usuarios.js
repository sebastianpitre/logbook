// Sección 9: usuarios, roles y permisos. Todo esto es exclusivo del Superadministrador y nunca se delega.
// Para los demás estas rutas no existen (responden 404, sin revelar nada).
import { tx } from './db.js';
import { invalido, noEncontrado, exigirSuper, hashClave, claveInicial, olvidarEquipos, resolverBloqueo } from './auth.js';
import { auditar } from './auditoria.js';
import { NOMBRE_ROL, cedulaValida, limpiarCedula, limpiarUsuario, usuarioValido } from './logic/constantes.js';
import { CLAVES, AGREGADOS_DESPUES, PERMISOS, ROLES_INICIALES, SUPERADMIN, esPermiso, permisosEfectivos } from './logic/permisos.js';
import { normalizar } from './logic/importar.js';

/** Crea los roles iniciales con sus permisos por defecto. No toca los que el Superadministrador ya cambió. */
export async function sembrarRoles(db) {
  for (const r of ROLES_INICIALES) {
    await db.query(`insert into roles (codigo, nombre, descripcion, permisos, todas_unidades, una_unidad, solo_asignadas, tope, tope_por_unidad, inicial, orden)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10) on conflict (codigo) do nothing`,
    [r.codigo, r.nombre, r.descripcion, r.permisos, r.todas, r.unaUnidad, r.soloAsignadas, r.tope, r.topeUnidad, r.orden]);
  }
  // Permisos nuevos del catálogo (p. ej. Herramientas, 12.7): se agregan una sola vez a los roles iniciales que los traen por
  // defecto. Los que ya existían no se tocan, para respetar lo que el Superadministrador haya cambiado.
  const { rows: [k] } = await db.query(`select valor from ajustes where clave = 'permisos_conocidos'`);
  // Sin registro: la instalación viene de la fase 5, que no tenía los permisos agregados después
  const conocidos = new Set(k?.valor?.lista || CLAVES.filter((c) => !AGREGADOS_DESPUES.includes(c)));
  const nuevos = CLAVES.filter((c) => !conocidos.has(c));
  if (nuevos.length) {
    for (const r of ROLES_INICIALES) {
      const dar = nuevos.filter((c) => r.permisos.includes(c));
      if (dar.length) await db.query('update roles set permisos = (select array_agg(distinct x) from unnest(permisos || $2::text[]) x) where codigo = $1 and inicial', [r.codigo, dar]);
    }
  }
  if (!k || nuevos.length) {
    await db.query(`insert into ajustes (clave, valor) values ('permisos_conocidos', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify({ lista: CLAVES })]);
  }
}

const mapRol = (r, n = 0) => ({ codigo: r.codigo, nombre: r.nombre, descripcion: r.descripcion, permisos: r.permisos, todas: r.todas_unidades, unaUnidad: r.una_unidad,
  soloAsignadas: r.solo_asignadas, tope: r.tope, topeUnidad: r.tope_por_unidad, dosPasos: r.dos_pasos, bloqueado: r.bloqueado, bloqueoMotivo: r.bloqueo_motivo,
  inicial: r.inicial, orden: r.orden, usuarios: n });

const errorUnico = (e, usuario) => {
  if (e.code === '23505') throw invalido(e.constraint === 'usuarios_cedula_key' ? 'Ya existe un usuario con esa cédula.' : `Ya existe el usuario «${usuario}».`);
  throw e;
};

export function rutasUsuarios(app, { db, eventos, cerrarSesiones }) {
  /** Los permisos cambian de inmediato: cada pantalla abierta vuelve a pedir su usuario (9.4.6). */
  const avisarPermisos = () => eventos.emitir({ tipo: 'permisos' });

  async function leerRol(codigo) {
    const { rows: [r] } = await db.query('select * from roles where codigo = $1', [codigo]);
    return r || null;
  }

  // ---------- Catálogo de permisos y roles
  app.get('/api/permisos', async (req) => {
    exigirSuper(req);
    return PERMISOS;
  });
  app.get('/api/roles', async (req) => {
    exigirSuper(req);
    const { rows } = await db.query(`select r.*, (select count(*)::int from usuarios u where u.rol = r.codigo and u.activo and not u.demostracion) as n from roles r order by r.orden, r.nombre`);
    return rows.map((r) => mapRol(r, r.n));
  });
  const esquemaRol = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 3, maxLength: 60 }, descripcion: { type: ['string', 'null'], maxLength: 300 },
    permisos: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 60 } }, todas: { type: 'boolean' }, unaUnidad: { type: 'boolean' },
    soloAsignadas: { type: 'boolean' }, tope: { type: ['integer', 'null'], minimum: 1, maximum: 500 }, topeUnidad: { type: ['integer', 'null'], minimum: 1, maximum: 100 },
    dosPasos: { type: 'boolean' }, copiarDe: { type: 'string', maxLength: 40 } } };
  const limpiarPermisos = (l) => [...new Set((l || []).filter(esPermiso))];

  app.post('/api/roles', { schema: { body: { ...esquemaRol, required: ['nombre'] } } }, async (req) => {
    exigirSuper(req);
    const b = req.body;
    const base = b.copiarDe ? await leerRol(b.copiarDe) : null;
    let codigo = normalizar(b.nombre).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'rol';
    if (codigo === SUPERADMIN || (await leerRol(codigo))) codigo = `${codigo}_${Date.now().toString(36).slice(-4)}`;
    const { rows: [r] } = await db.query(`insert into roles (codigo, nombre, descripcion, permisos, todas_unidades, una_unidad, solo_asignadas, tope, tope_por_unidad, dos_pasos, orden)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 50) returning *`,
    [codigo, b.nombre.trim(), b.descripcion?.trim() || base?.descripcion || null, limpiarPermisos(b.permisos ?? base?.permisos), b.todas ?? base?.todas_unidades ?? false,
      b.unaUnidad ?? base?.una_unidad ?? false, b.soloAsignadas ?? base?.solo_asignadas ?? false, b.tope ?? null, b.topeUnidad ?? null, b.dosPasos ?? false]);
    await auditar(db, req, 'rol_creado', { codigo, nombre: r.nombre, copiaDe: b.copiarDe || null });
    return mapRol(r);
  });

  app.put('/api/roles/:codigo', { schema: { body: esquemaRol } }, async (req) => {
    exigirSuper(req);
    const r = await leerRol(req.params.codigo);
    if (!r) throw noEncontrado();
    const b = req.body;
    const permisos = b.permisos ? limpiarPermisos(b.permisos) : r.permisos;
    const { rows: [n] } = await db.query(`update roles set nombre = coalesce($2, nombre), descripcion = case when $3::boolean then $4 else descripcion end, permisos = $5,
        todas_unidades = coalesce($6, todas_unidades), una_unidad = coalesce($7, una_unidad), solo_asignadas = coalesce($8, solo_asignadas),
        tope = case when $9::boolean then $10 else tope end, tope_por_unidad = case when $11::boolean then $12 else tope_por_unidad end, dos_pasos = coalesce($13, dos_pasos)
      where codigo = $1 returning *`,
    [r.codigo, b.nombre?.trim() ?? null, 'descripcion' in b, b.descripcion?.trim() || null, permisos, b.todas ?? null, b.unaUnidad ?? null, b.soloAsignadas ?? null,
      'tope' in b, b.tope ?? null, 'topeUnidad' in b, b.topeUnidad ?? null, b.dosPasos ?? null]);
    const dados = permisos.filter((p) => !r.permisos.includes(p)), quitados = r.permisos.filter((p) => !permisos.includes(p));
    await auditar(db, req, 'rol_editado', { codigo: r.codigo, nombre: n.nombre, ...(dados.length && { dados }), ...(quitados.length && { quitados }),
      cambios: Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'permisos')) });
    avisarPermisos();
    return mapRol(n);
  });

  // Bloquear un rol (9.4.4): todos sus usuarios pierden el acceso hasta que se desbloquee. Pide motivo.
  app.post('/api/roles/:codigo/bloqueo', { schema: { body: { type: 'object', required: ['bloqueado'], additionalProperties: false, properties: {
    bloqueado: { type: 'boolean' }, motivo: { type: ['string', 'null'], maxLength: 300 } } } } }, async (req) => {
    exigirSuper(req);
    const r = await leerRol(req.params.codigo);
    if (!r) throw noEncontrado();
    const motivo = req.body.motivo?.trim() || null;
    if (req.body.bloqueado && (!motivo || motivo.length < 5)) throw invalido('Escriba el motivo del bloqueo.');
    await db.query('update roles set bloqueado = $2, bloqueo_motivo = $3 where codigo = $1', [r.codigo, req.body.bloqueado, req.body.bloqueado ? motivo : null]);
    await auditar(db, req, req.body.bloqueado ? 'rol_bloqueado' : 'rol_desbloqueado', { codigo: r.codigo, nombre: r.nombre, motivo });
    avisarPermisos();
    return { ok: true };
  });

  // ---------- Usuarios (el Superadministrador no aparece nunca)
  const leerUsuarios = async (where = 'true', valores = []) => {
    const { rows } = await db.query(
      `select u.*, case when u.bloqueado_hasta > now() then u.bloqueado_hasta end as bloqueo_intentos, r.nombre as nombre_rol, r.permisos as permisos_rol,
              r.todas_unidades as rol_todas, (select count(*)::int from sesiones s where s.usuario_id = u.id and s.expira > now()) as sesiones,
              greatest(u.ultimo_ingreso, (select max(s.ultima_actividad) from sesiones s where s.usuario_id = u.id)) as ultimo_uso,
              coalesce(array_agg(x.unidad_id order by x.unidad_id) filter (where x.unidad_id is not null), '{}') as unidades
         from usuarios u left join roles r on r.codigo = u.rol left join usuario_unidades x on x.usuario_id = u.id
        where u.rol <> '${SUPERADMIN}' and not u.demostracion and ${where} group by u.id, r.codigo order by u.activo desc, u.nombre`, valores);
    return rows.map((r) => {
      const mas = r.permisos_mas || [], menos = r.permisos_menos || [];
      const suspendido = r.suspendido && (!r.suspendido_hasta || new Date(r.suspendido_hasta) > new Date());
      return {
        id: r.id, usuario: r.usuario, cedula: r.cedula, nombre: r.nombre, cargo: r.cargo, rol: r.rol, nombreRol: r.nombre_rol || NOMBRE_ROL[r.rol] || r.rol,
        activo: r.activo, compartido: r.compartido, debeCambiar: r.debe_cambiar_clave, todas: !!r.rol_todas || r.todas_unidades, todasPropia: r.todas_unidades,
        unidades: r.unidades, ultimoIngreso: r.ultimo_ingreso, ultimoUso: r.ultimo_uso, creado: r.creado, nombresFrecuentes: r.nombres_frecuentes || [], bloqueadoHasta: r.bloqueo_intentos,
        suspendido, suspendidoHasta: suspendido ? r.suspendido_hasta : null, suspensionMotivo: suspendido ? r.suspension_motivo : null,
        permisosMas: mas, permisosMenos: menos, personalizados: mas.length > 0 || menos.length > 0,
        permisos: permisosEfectivos({ rol: r.rol, permisosRol: r.permisos_rol || [], mas, menos }),
        dosPasos: r.dos_pasos, conDosPasos: !!r.totp_secreto, sesionesCelular: r.sesiones_celular, sesionesComputador: r.sesiones_computador,
        sesiones: r.sesiones, proveedorId: r.proveedor_id,
      };
    });
  };
  async function unUsuario(id) {
    const [u] = await leerUsuarios('u.id = $1', [Number(id) || 0]);
    if (!u) throw noEncontrado();
    return u;
  }

  app.get('/api/usuarios', async (req) => {
    exigirSuper(req);
    return leerUsuarios();
  });

  /** Alcance por unidades según el rol: todas, una sola o varias. */
  function validarAcceso(rol, todas, unidades) {
    if (rol.todas_unidades) return { todas: false, unidades: [] }; // el rol ya ve todas
    if (todas) {
      if (rol.una_unidad) throw invalido(`${rol.nombre} tiene una sola unidad.`);
      return { todas: true, unidades: [] };
    }
    if (!unidades.length && !rol.solo_asignadas) throw invalido('Asigne al menos una unidad.');
    if (rol.una_unidad && unidades.length !== 1) throw invalido(`${rol.nombre} tiene una sola unidad.`);
    return { todas: false, unidades };
  }

  /** Tope de usuarios por rol y por unidad (9.1.5), para que las cuentas de gestión no se compartan. */
  async function revisarTope(c, rol, unidades, excepto = 0) {
    if (rol.tope) {
      const { rows: [x] } = await c.query('select count(*)::int as n from usuarios where rol = $1 and activo and not demostracion and id <> $2', [rol.codigo, excepto]);
      if (x.n >= rol.tope) throw invalido(`${rol.nombre} admite ${rol.tope === 1 ? 'un solo usuario' : `máximo ${rol.tope} usuarios`} activo${rol.tope === 1 ? '' : 's'}.`);
    }
    if (rol.tope_por_unidad) {
      for (const un of unidades) {
        const { rows: [x] } = await c.query(`select count(*)::int as n, (select nombre from unidades where id = $2) as unidad from usuarios u join usuario_unidades x on x.usuario_id = u.id
          where u.rol = $1 and u.activo and x.unidad_id = $2 and u.id <> $3`, [rol.codigo, un, excepto]);
        if (x.n >= rol.tope_por_unidad) throw invalido(`${x.unidad} ya tiene ${rol.tope_por_unidad === 1 ? 'su' : `${rol.tope_por_unidad}`} ${rol.nombre.toLowerCase()}.`);
      }
    }
  }

  const esquemaUsuario = { type: 'object', additionalProperties: false, properties: {
    usuario: { type: 'string', minLength: 3, maxLength: 40 }, cedula: { type: ['string', 'null'], maxLength: 20 },
    nombre: { type: 'string', minLength: 3, maxLength: 80 }, cargo: { type: ['string', 'null'], maxLength: 80 }, rol: { type: 'string', maxLength: 40 },
    unidades: { type: 'array', items: { type: 'integer' }, maxItems: 50 }, todas: { type: 'boolean' }, compartido: { type: 'boolean' }, activo: { type: 'boolean' },
    nombresFrecuentes: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 80 } },
    permisosMas: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 60 } }, permisosMenos: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 60 } },
    dosPasos: { type: 'boolean' }, sesionesCelular: { type: 'integer', minimum: 1, maximum: 5 }, sesionesComputador: { type: 'integer', minimum: 1, maximum: 5 },
    proveedorId: { type: ['integer', 'null'] } } };

  function datosIdentidad(b, compartido) {
    const out = {};
    if (b.usuario != null) {
      out.usuario = limpiarUsuario(b.usuario);
      if (!usuarioValido(out.usuario)) throw invalido('El usuario debe tener de 3 a 40 letras minúsculas, números, punto, guion o guion bajo, sin espacios (ej. recepcion.aladdin).');
    }
    if (b.cedula !== undefined) {
      const c = limpiarCedula(b.cedula);
      if (c && compartido) throw invalido('Una cuenta compartida no lleva cédula.');
      if (c && !cedulaValida(c)) throw invalido('La cédula debe tener solo números (5 a 12 dígitos).');
      out.cedula = c || null;
    } else if (compartido) out.cedula = null;
    return out;
  }
  const limpiarNombres = (l) => [...new Set((l || []).map((x) => String(x).trim().replace(/\s+/g, ' ')).filter((x) => x.length >= 2))].slice(0, 30);
  async function rolValido(codigo) {
    const r = codigo === SUPERADMIN ? null : await leerRol(codigo);
    if (!r) throw invalido('Elija un rol válido.');
    return r;
  }

  app.post('/api/usuarios', { schema: { body: { ...esquemaUsuario, required: ['usuario', 'nombre', 'rol'] } } }, async (req) => {
    exigirSuper(req);
    const b = req.body;
    const rol = await rolValido(b.rol);
    const id0 = datosIdentidad(b, !!b.compartido);
    const acceso = validarAcceso(rol, !!b.todas, [...new Set(b.unidades || [])]);
    const clave = claveInicial();
    const id = await tx(db, async (c) => {
      await revisarTope(c, rol, acceso.unidades);
      const { rows } = await c.query(`insert into usuarios (usuario, cedula, nombre, cargo, rol, clave_hash, compartido, todas_unidades, debe_cambiar_clave, nombres_frecuentes,
          permisos_mas, permisos_menos, dos_pasos, sesiones_celular, sesiones_computador, proveedor_id)
        values ($1, $2, $3, $4, $5, $6, $7, $8, true, $9, $10, $11, $12, $13, $14, $15) returning id`,
      [id0.usuario, id0.cedula ?? null, b.nombre.trim(), b.cargo?.trim() || null, rol.codigo, await hashClave(clave), !!b.compartido, acceso.todas,
        b.compartido ? limpiarNombres(b.nombresFrecuentes) : [], (b.permisosMas || []).filter(esPermiso), (b.permisosMenos || []).filter(esPermiso), !!b.dosPasos,
        b.sesionesCelular || 1, b.sesionesComputador || 1, b.proveedorId ?? null])
        .catch((e) => errorUnico(e, id0.usuario));
      for (const un of acceso.unidades) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [rows[0].id, un]);
      return rows[0].id;
    });
    await auditar(db, req, 'usuario_creado', { id, usuario: id0.usuario, nombre: b.nombre, rol: rol.codigo, compartido: !!b.compartido, unidades: acceso.unidades, todas: acceso.todas });
    return { id, usuario: id0.usuario, clave };
  });

  app.put('/api/usuarios/:id', { schema: { body: esquemaUsuario } }, async (req) => {
    exigirSuper(req);
    const actual = await unUsuario(req.params.id);
    const b = req.body;
    const rol = await rolValido(b.rol ?? actual.rol);
    const compartido = b.compartido ?? actual.compartido;
    const activo = b.activo ?? actual.activo;
    const acceso = validarAcceso(rol, b.todas ?? actual.todasPropia, [...new Set(b.unidades ?? actual.unidades)]);
    const id0 = datosIdentidad(b, compartido);
    await tx(db, async (c) => {
      const cambiaAlcance = rol.codigo !== actual.rol || (activo && !actual.activo) || String(acceso.unidades) !== String(actual.unidades);
      if (activo && cambiaAlcance) await revisarTope(c, rol, acceso.unidades, actual.id);
      await c.query(`update usuarios set nombre = coalesce($2, nombre), rol = $3, activo = $4, compartido = $5,
        todas_unidades = $6, usuario = coalesce($7, usuario), cedula = case when $8::boolean then $9 else cedula end,
        cargo = case when $10::boolean then $11 else cargo end, nombres_frecuentes = case when $12::boolean then $13 else nombres_frecuentes end,
        permisos_mas = coalesce($14, permisos_mas), permisos_menos = coalesce($15, permisos_menos), dos_pasos = coalesce($16, dos_pasos),
        sesiones_celular = coalesce($17, sesiones_celular), sesiones_computador = coalesce($18, sesiones_computador),
        proveedor_id = case when $19::boolean then $20 else proveedor_id end where id = $1`,
      [actual.id, b.nombre?.trim() ?? null, rol.codigo, activo, compartido, acceso.todas, id0.usuario ?? null,
        'cedula' in id0, id0.cedula ?? null, b.cargo !== undefined, b.cargo?.trim() || null,
        b.nombresFrecuentes !== undefined || !compartido, compartido ? limpiarNombres(b.nombresFrecuentes ?? actual.nombresFrecuentes) : [],
        b.permisosMas ? b.permisosMas.filter(esPermiso) : null, b.permisosMenos ? b.permisosMenos.filter(esPermiso) : null, b.dosPasos ?? null,
        b.sesionesCelular ?? null, b.sesionesComputador ?? null, 'proveedorId' in b, b.proveedorId ?? null])
        .catch((e) => errorUnico(e, id0.usuario));
      await c.query('delete from usuario_unidades where usuario_id = $1', [actual.id]);
      for (const un of acceso.unidades) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [actual.id, un]);
      if (!activo) {
        await c.query('delete from sesiones where usuario_id = $1', [actual.id]);
        await c.query('delete from suscripciones_push where usuario_id = $1', [actual.id]);
      }
    });
    const cambios = { ...b };
    if (b.permisosMas || b.permisosMenos) cambios.permisos = { dados: b.permisosMas ?? actual.permisosMas, quitados: b.permisosMenos ?? actual.permisosMenos };
    delete cambios.permisosMas; delete cambios.permisosMenos;
    await auditar(db, req, b.permisosMas || b.permisosMenos ? 'permisos_usuario' : 'usuario_editado', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre, cambios });
    avisarPermisos();
    return unUsuario(actual.id);
  });

  // Restablecer contraseña: nueva clave inicial (se cambia al primer ingreso); también quita el bloqueo por intentos
  // 12.9.1 Ingresos desde equipos nuevos (últimos 30 días): ya no van a Avisos; el Superadministrador los ve aquí
  app.get('/api/usuarios/ingresos-nuevos', async (req) => {
    exigirSuper(req);
    const { rows } = await db.query(`select a.id, a.accion, a.creado, a.dispositivo, a.ip, a.detalle, u.id as usuario_id, u.nombre, u.usuario
      from auditoria a join usuarios u on u.id = a.usuario_id
      where a.accion in ('ingreso_dispositivo_nuevo', 'no_fui_yo') and a.creado > now() - interval '30 days' and u.rol <> 'superadmin' and not u.demostracion
      order by a.id desc limit 50`);
    return rows.map((r) => ({ id: r.id, creado: r.creado, usuarioId: r.usuario_id, nombre: r.nombre, usuario: r.usuario,
      dispositivo: r.detalle?.dispositivo || r.dispositivo, ciudad: r.detalle?.ciudad || null, tipo: r.detalle?.tipo || null, ip: r.ip,
      noFuiYo: r.accion === 'no_fui_yo' }));
  });

  app.post('/api/usuarios/:id/clave', async (req) => {
    exigirSuper(req);
    const actual = await unUsuario(req.params.id);
    const clave = claveInicial();
    await db.query('update usuarios set clave_hash = $2, debe_cambiar_clave = true, intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [actual.id, await hashClave(clave)]);
    const { rows } = await db.query('select id from sesiones where usuario_id = $1', [actual.id]);
    await cerrarSesiones(rows.map((x) => x.id), 'cerrada_admin');
    await olvidarEquipos(db, actual.id);
    await resolverBloqueo(db, actual.id);
    await auditar(db, req, 'clave_restablecida', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre });
    return { usuario: actual.usuario, clave };
  });

  app.post('/api/usuarios/:id/desbloquear', async (req) => {
    exigirSuper(req);
    const actual = await unUsuario(req.params.id);
    await db.query('update usuarios set intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [actual.id]);
    await resolverBloqueo(db, actual.id);
    await auditar(db, req, 'usuario_desbloqueado', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre });
    return { ok: true };
  });

  // Bloqueo temporal de un usuario (9.4.5): con motivo y, si se quiere, fecha de fin. Distinto de desactivarlo.
  app.post('/api/usuarios/:id/bloqueo', { schema: { body: { type: 'object', required: ['bloqueado'], additionalProperties: false, properties: {
    bloqueado: { type: 'boolean' }, motivo: { type: ['string', 'null'], maxLength: 300 }, hasta: { type: ['string', 'null'], maxLength: 30 } } } } }, async (req) => {
    exigirSuper(req);
    const actual = await unUsuario(req.params.id);
    const motivo = req.body.motivo?.trim() || null;
    let hasta = null;
    if (req.body.bloqueado) {
      if (!motivo || motivo.length < 5) throw invalido('Escriba el motivo del bloqueo.');
      if (req.body.hasta) {
        hasta = new Date(/^\d{4}-\d{2}-\d{2}$/.test(req.body.hasta) ? `${req.body.hasta}T23:59:59-05:00` : req.body.hasta);
        if (Number.isNaN(hasta.getTime()) || hasta <= new Date()) throw invalido('La fecha de fin del bloqueo debe ser futura.');
      }
    }
    await db.query('update usuarios set suspendido = $2, suspendido_hasta = $3, suspension_motivo = $4 where id = $1', [actual.id, req.body.bloqueado, hasta, req.body.bloqueado ? motivo : null]);
    if (req.body.bloqueado) {
      const { rows } = await db.query('select id from sesiones where usuario_id = $1', [actual.id]);
      await cerrarSesiones(rows.map((x) => x.id), 'suspendido', { hasta });
    }
    await auditar(db, req, req.body.bloqueado ? 'usuario_suspendido' : 'usuario_reactivado', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre, motivo, hasta });
    return unUsuario(actual.id);
  });

  // La verificación en dos pasos se vuelve a configurar en el próximo ingreso (celular perdido, cambio de equipo)
  app.post('/api/usuarios/:id/dos-pasos/reiniciar', async (req) => {
    exigirSuper(req);
    const actual = await unUsuario(req.params.id);
    await db.query('update usuarios set totp_secreto = null where id = $1', [actual.id]);
    await db.query('delete from equipos_conocidos where usuario_id = $1', [actual.id]);
    await auditar(db, req, 'dos_pasos_reiniciado', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre });
    return { ok: true };
  });

  // 9.6.9 Sesiones activas de un usuario, y cerrarlas a distancia
  app.get('/api/usuarios/:id/sesiones', async (req) => {
    exigirSuper(req);
    const actual = await unUsuario(req.params.id);
    const { rows } = await db.query('select * from sesiones where usuario_id = $1 and expira > now() order by tipo, creado desc', [actual.id]);
    return rows.map((s) => ({ ref: s.ref, tipo: s.tipo, dispositivo: s.dispositivo, ip: s.ip, ciudad: s.ciudad, creado: s.creado, ultimaActividad: s.ultima_actividad }));
  });
  app.delete('/api/usuarios/:id/sesiones/:ref', async (req) => {
    exigirSuper(req);
    const actual = await unUsuario(req.params.id);
    const { rows } = await db.query('select id, dispositivo from sesiones where usuario_id = $1 and (ref = $2 or $2 = $3)', [actual.id, req.params.ref, 'todas']);
    if (!rows.length) throw noEncontrado('Esa sesión ya no está abierta.');
    await cerrarSesiones(rows.map((x) => x.id), 'cerrada_admin');
    await auditar(db, req, 'sesion_cerrada_admin', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre, sesiones: rows.length, dispositivos: rows.map((x) => x.dispositivo) });
    return { ok: true };
  });
}

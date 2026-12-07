// Estructura de la empresa: unidades, habitaciones y áreas, categorías, prioridades, ajustes, usuarios e importación.
// Nada se borra: se desactiva para conservar el historial.
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirRol, exigirUnidad, hashClave, claveInicial } from './auth.js';
import { auditar } from './auditoria.js';
import { leerAjustes } from './comun.js';
import { AREAS_INICIALES, ICONOS_CATEGORIA, ROLES, siglaValida, cedulaValida, limpiarCedula, limpiarUsuario, usuarioValido, MOTIVOS_ESPERA, TIPOS_HABITACION, TIPOS_EQUIPO } from './logic/constantes.js';
import { leerTabla, validarImportacion, normalizar } from './logic/importar.js';
import { rolesQuePuedeCrear, P } from './logic/permisos.js';

const ORDEN_NATURAL = `nullif(substring(nombre from '^[0-9]+'), '')::numeric nulls last, lower(nombre)`;

import { cruzarTurnos, ordenarPorTurno, textoTurno } from './logic/mejoras.js';

const mapUnidad = (r) => ({ id: r.id, nombre: r.nombre, sigla: r.sigla, activa: r.activa });
const mapUbicacion = (r) => ({ id: r.id, unidadId: r.unidad_id, clase: r.clase, nombre: r.nombre, tipo: r.tipo, activa: r.activa, orden: r.orden, fueraDeServicio: !!r.fuera, fueraDesde: r.fuera_desde ?? null });
const mapCategoria = (r) => ({ id: r.id, nombre: r.nombre, icono: r.icono, activa: r.activa, orden: r.orden });
const mapPrioridad = (r) => ({ codigo: r.codigo, nombre: r.nombre, color: r.color, horasObjetivo: Number(r.horas_objetivo), orden: r.orden, uso: r.uso });

export async function leerUbicaciones(db, u, { soloActivas = false, unidadId = null } = {}) {
  const { rows } = await db.query(
    `select ub.*, b.desde as fuera_desde, b.desde is not null as fuera
       from ubicaciones ub
       left join lateral (select min(desde) as desde from bloqueos where ubicacion_id = ub.id and hasta is null having count(*) > 0) b on true
      where ($1::boolean or ub.unidad_id = any($2)) and ($3::boolean = false or ub.activa) and ($4::int is null or ub.unidad_id = $4)
      order by ub.unidad_id, ub.clase desc, ub.orden, ${ORDEN_NATURAL.replace(/nombre/g, 'ub.nombre')}`,
    [u.todas, u.unidades, soloActivas, unidadId]);
  return rows.map(mapUbicacion);
}

const errorUnico = (e, mensaje) => { if (e.code === '23505') throw invalido(typeof mensaje === 'function' ? mensaje(e.constraint) : mensaje); throw e; };
const mensajeUsuarioRepetido = (usuario) => (restriccion) => (restriccion === 'usuarios_cedula_key' ? 'Ya existe un usuario con esa cédula.' : `Ya existe el usuario «${usuario}».`);

function validarAccesoUsuario(rol, todas, unidades) {
  if (rol === 'gerencia') return { todas: true, unidades: [] };
  if (todas && rol !== 'jefe') throw invalido('Solo gerencia y el jefe de mantenimiento pueden ver todas las unidades.');
  if (todas) return { todas: true, unidades: [] };
  if (!unidades.length) throw invalido('Asigne al menos una unidad.');
  if (rol === 'recepcion' && unidades.length !== 1) throw invalido('Recepción tiene una sola unidad.');
  return { todas: false, unidades };
}

export function rutasCatalogo(app, { db, eventos, alfil = null }) {
  const avisarCambio = () => eventos.emitir({ tipo: 'catalogo' });

  // Todo lo que la app necesita para trabajar (también se guarda en el celular para el modo sin señal)
  app.get('/api/catalogo', async (req) => {
    const u = req.usuario;
    const [unidades, categorias, prioridades, ubicaciones, ajustes, clases] = await Promise.all([
      db.query('select * from unidades where ($1::boolean or id = any($2)) order by nombre', [u.todas, u.unidades]),
      db.query('select * from categorias order by orden, nombre'),
      db.query('select * from prioridades order by orden'),
      leerUbicaciones(db, u),
      leerAjustes(db),
      db.query('select id, nombre, sigla, grupo, campos, obligatorios, vida_util_anos, activa, orden from clases_activo order by orden, nombre'),
    ]);
    return {
      unidades: unidades.rows.map(mapUnidad), categorias: categorias.rows.map(mapCategoria), prioridades: prioridades.rows.map(mapPrioridad),
      ubicaciones, ajustes, motivosEspera: MOTIVOS_ESPERA,
      clasesActivo: clases.rows.map((c) => ({ id: c.id, nombre: c.nombre, sigla: c.sigla, grupo: c.grupo, campos: c.campos || [], obligatorios: c.obligatorios || [],
        vidaUtilAnos: c.vida_util_anos == null ? null : Number(c.vida_util_anos), activa: c.activa })), tiposHabitacion: TIPOS_HABITACION, tiposEquipo: TIPOS_EQUIPO, iconos: ICONOS_CATEGORIA,
    };
  });

  // ---------- Unidades (moteles)
  const esquemaUnidad = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 80 }, sigla: { type: 'string', minLength: 2, maxLength: 5 }, activa: { type: 'boolean' } } };

  app.post('/api/unidades', { schema: { body: { ...esquemaUnidad, required: ['nombre', 'sigla'] } } }, async (req) => {
    exigirRol(req, 'gerencia');
    const sigla = req.body.sigla.trim().toUpperCase();
    if (!siglaValida(sigla)) throw invalido('La sigla debe tener de 2 a 5 letras o números, sin espacios (ej. ALD).');
    const unidad = await tx(db, async (c) => {
      const { rows } = await c.query('insert into unidades (nombre, sigla) values ($1, $2) returning *', [req.body.nombre.trim(), sigla]).catch((e) => errorUnico(e, `Ya existe una unidad con la sigla ${sigla}.`));
      for (const [i, n] of AREAS_INICIALES.entries()) await c.query(`insert into ubicaciones (unidad_id, clase, nombre, orden) values ($1, 'area', $2, $3)`, [rows[0].id, n, i]);
      return rows[0];
    });
    await auditar(db, req, 'unidad_creada', { id: unidad.id, nombre: unidad.nombre, sigla });
    avisarCambio();
    return mapUnidad(unidad);
  });

  app.put('/api/unidades/:id', { schema: { body: esquemaUnidad } }, async (req) => {
    exigirRol(req, 'gerencia');
    const b = req.body;
    const sigla = b.sigla != null ? b.sigla.trim().toUpperCase() : null;
    if (sigla && !siglaValida(sigla)) throw invalido('La sigla debe tener de 2 a 5 letras o números, sin espacios.');
    const { rows } = await db.query('update unidades set nombre = coalesce($2, nombre), sigla = coalesce($3, sigla), activa = coalesce($4, activa) where id = $1 returning *',
      [req.params.id, b.nombre?.trim() ?? null, sigla, b.activa ?? null]).catch((e) => errorUnico(e, `Ya existe una unidad con la sigla ${sigla}.`));
    if (!rows[0]) throw noEncontrado();
    await auditar(db, req, 'unidad_editada', { id: rows[0].id, ...b });
    avisarCambio();
    return mapUnidad(rows[0]);
  });

  // ---------- Habitaciones y áreas
  app.get('/api/ubicaciones', async (req) => {
    const unidadId = req.query.unidad ? Number(req.query.unidad) : null;
    if (unidadId) exigirUnidad(req, unidadId);
    return leerUbicaciones(db, req.usuario, { unidadId, soloActivas: req.query.activas === '1' });
  });

  const esquemaUbicacion = { type: 'object', additionalProperties: false, properties: {
    unidadId: { type: 'integer' }, clase: { enum: ['habitacion', 'area'] }, nombre: { type: 'string', minLength: 1, maxLength: 60 },
    tipo: { type: ['string', 'null'], maxLength: 40 }, activa: { type: 'boolean' }, orden: { type: 'integer' } } };

  app.post('/api/ubicaciones', { schema: { body: { ...esquemaUbicacion, required: ['unidadId', 'clase', 'nombre'] } } }, async (req) => {
    if (!P.ubicaciones(req.usuario.rol)) throw prohibido();
    exigirUnidad(req, req.body.unidadId);
    const b = req.body;
    const { rows } = await db.query('insert into ubicaciones (unidad_id, clase, nombre, tipo) values ($1, $2, $3, $4) returning *',
      [b.unidadId, b.clase, b.nombre.trim(), b.clase === 'habitacion' ? (b.tipo?.trim() || null) : null])
      .catch((e) => errorUnico(e, `Ya existe «${b.nombre.trim()}» en esa unidad.`));
    await auditar(db, req, 'ubicacion_creada', { id: rows[0].id, unidadId: b.unidadId, clase: b.clase, nombre: b.nombre });
    avisarCambio();
    return mapUbicacion(rows[0]);
  });

  // Varias de una vez (ej. habitaciones 101 a 120)
  app.post('/api/ubicaciones/lote', { schema: { body: { type: 'object', required: ['unidadId', 'clase', 'nombres'], additionalProperties: false, properties: {
    unidadId: { type: 'integer' }, clase: { enum: ['habitacion', 'area'] }, tipo: { type: ['string', 'null'], maxLength: 40 },
    nombres: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'string', minLength: 1, maxLength: 60 } } } } } }, async (req) => {
    if (!P.ubicaciones(req.usuario.rol)) throw prohibido();
    exigirUnidad(req, req.body.unidadId);
    const { unidadId, clase, tipo } = req.body;
    let creadas = 0;
    await tx(db, async (c) => {
      for (const n of [...new Set(req.body.nombres.map((x) => x.trim()).filter(Boolean))]) {
        const r = await c.query(`insert into ubicaciones (unidad_id, clase, nombre, tipo) values ($1, $2, $3, $4)
          on conflict (unidad_id, clase, lower(nombre)) do nothing`, [unidadId, clase, n, clase === 'habitacion' ? (tipo || null) : null]);
        creadas += r.rowCount;
      }
    });
    await auditar(db, req, 'ubicacion_creada', { unidadId, clase, cantidad: creadas });
    avisarCambio();
    return { creadas, omitidas: req.body.nombres.length - creadas };
  });

  app.put('/api/ubicaciones/:id', { schema: { body: esquemaUbicacion } }, async (req) => {
    if (!P.ubicaciones(req.usuario.rol)) throw prohibido();
    const { rows: [ub] } = await db.query('select * from ubicaciones where id = $1', [req.params.id]);
    if (!ub) throw noEncontrado();
    exigirUnidad(req, ub.unidad_id);
    const b = req.body;
    const { rows } = await db.query(`update ubicaciones set nombre = coalesce($2, nombre), tipo = case when $5::boolean then $3 else tipo end,
      activa = coalesce($4, activa), orden = coalesce($6, orden) where id = $1 returning *`,
    [ub.id, b.nombre?.trim() ?? null, b.tipo?.trim() || null, b.activa ?? null, 'tipo' in b, b.orden ?? null])
      .catch((e) => errorUnico(e, `Ya existe «${b.nombre}» en esa unidad.`));
    await auditar(db, req, 'ubicacion_editada', { id: ub.id, nombre: ub.nombre, ...b });
    avisarCambio();
    return mapUbicacion(rows[0]);
  });

  // ---------- Categorías
  const esquemaCategoria = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 50 }, icono: { enum: ICONOS_CATEGORIA }, activa: { type: 'boolean' }, orden: { type: 'integer' } } };
  app.post('/api/categorias', { schema: { body: { ...esquemaCategoria, required: ['nombre'] } } }, async (req) => {
    exigirRol(req, 'gerencia');
    const { rows } = await db.query('insert into categorias (nombre, icono, orden) values ($1, $2, (select coalesce(max(orden), 0) + 1 from categorias)) returning *',
      [req.body.nombre.trim(), req.body.icono || 'mas']).catch((e) => errorUnico(e, 'Ya existe una categoría con ese nombre.'));
    await auditar(db, req, 'categoria_creada', { id: rows[0].id, nombre: rows[0].nombre });
    avisarCambio();
    return mapCategoria(rows[0]);
  });
  app.put('/api/categorias/:id', { schema: { body: esquemaCategoria } }, async (req) => {
    exigirRol(req, 'gerencia');
    const b = req.body;
    const { rows } = await db.query('update categorias set nombre = coalesce($2, nombre), icono = coalesce($3, icono), activa = coalesce($4, activa), orden = coalesce($5, orden) where id = $1 returning *',
      [req.params.id, b.nombre?.trim() ?? null, b.icono ?? null, b.activa ?? null, b.orden ?? null]).catch((e) => errorUnico(e, 'Ya existe una categoría con ese nombre.'));
    if (!rows[0]) throw noEncontrado();
    await auditar(db, req, 'categoria_editada', { id: rows[0].id, ...b });
    avisarCambio();
    return mapCategoria(rows[0]);
  });

  // ---------- Prioridades: tiempos objetivo (aplican a los pendientes que se reporten desde ahora)
  app.put('/api/prioridades/:codigo', { schema: { body: { type: 'object', additionalProperties: false, properties: {
    horasObjetivo: { type: 'number', minimum: 0.5, maximum: 8760 }, nombre: { type: 'string', minLength: 2, maxLength: 30 },
    color: { type: 'string', pattern: '^#[0-9A-Fa-f]{6}$' } } } } }, async (req) => {
    exigirRol(req, 'gerencia');
    const b = req.body;
    const { rows } = await db.query('update prioridades set horas_objetivo = coalesce($2, horas_objetivo), nombre = coalesce($3, nombre), color = coalesce($4, color) where codigo = $1 returning *',
      [req.params.codigo, b.horasObjetivo ?? null, b.nombre ?? null, b.color ?? null]);
    if (!rows[0]) throw noEncontrado();
    await auditar(db, req, 'prioridad_editada', { codigo: req.params.codigo, ...b });
    avisarCambio();
    return mapPrioridad(rows[0]);
  });

  // ---------- Ajustes generales
  app.put('/api/ajustes', { schema: { body: { type: 'object', additionalProperties: false, properties: {
    horasVerificacionAuto: { type: 'number', minimum: 1, maximum: 720 }, jefeGestionaUsuarios: { type: 'boolean' }, chequeoCadaDias: { type: 'integer', minimum: 0, maximum: 365 } } } } }, async (req) => {
    exigirRol(req, 'gerencia');
    const actual = await leerAjustes(db);
    const nuevo = { ...actual, ...req.body };
    await db.query(`insert into ajustes (clave, valor) values ('general', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify(nuevo)]);
    await auditar(db, req, 'ajustes_editados', req.body);
    avisarCambio();
    return nuevo;
  });

  // ---------- Usuarios: solo gerencia (y el jefe de mantenimiento, si gerencia lo habilita). Sin auto-registro.
  const leerUsuarios = async (where = 'true', valores = []) => {
    const { rows } = await db.query(
      `select u.id, u.usuario, u.cedula, u.nombre, u.cargo, u.rol, u.activo, u.compartido, u.debe_cambiar_clave, u.todas_unidades, u.ultimo_ingreso, u.creado,
              u.nombres_frecuentes, case when u.bloqueado_hasta > now() then u.bloqueado_hasta end as bloqueado_hasta,
              coalesce(array_agg(x.unidad_id order by x.unidad_id) filter (where x.unidad_id is not null), '{}') as unidades
         from usuarios u left join usuario_unidades x on x.usuario_id = u.id
        where ${where} group by u.id order by u.activo desc, u.nombre`, valores);
    return rows.map((r) => ({ id: r.id, usuario: r.usuario, cedula: r.cedula, nombre: r.nombre, cargo: r.cargo, rol: r.rol, activo: r.activo, compartido: r.compartido,
      debeCambiar: r.debe_cambiar_clave, todas: r.rol === 'gerencia' || r.todas_unidades, unidades: r.unidades, ultimoIngreso: r.ultimo_ingreso, creado: r.creado,
      nombresFrecuentes: r.nombres_frecuentes || [], bloqueadoHasta: r.bloqueado_hasta }));
  };

  /** Roles que este usuario administra (vacío: no administra usuarios). */
  const administra = async (yo) => rolesQuePuedeCrear(yo.rol, await leerAjustes(db));
  /** ¿Puede `yo` editar al usuario `otro`? El jefe solo los roles que crea y dentro de sus unidades. */
  const puedeEditar = (yo, roles, otro) => roles.includes(otro.rol) && (yo.rol === 'gerencia' || yo.todas || (!otro.todas && otro.unidades.every((x) => yo.unidades.includes(x))));

  app.get('/api/usuarios', async (req) => {
    const yo = req.usuario;
    const roles = await administra(yo);
    if (!roles.length) throw prohibido();
    const todos = await leerUsuarios();
    return yo.rol === 'gerencia' ? todos : todos.filter((x) => x.id === yo.id || puedeEditar(yo, roles, x));
  });

  // Personas a las que se les puede asignar trabajo en una unidad (operadores y jefes)
  app.get('/api/responsables', async (req) => {
    const unidadId = req.query.unidad ? Number(req.query.unidad) : null;
    if (unidadId) exigirUnidad(req, unidadId);
    const { rows } = await db.query(
      `select u.id, u.nombre, u.rol from usuarios u where u.activo and u.rol in ('operador','jefe')
         and ($1::int is null or u.todas_unidades or exists (select 1 from usuario_unidades x where x.usuario_id = u.id and x.unidad_id = $1))
         and ($2::boolean or u.todas_unidades or exists (select 1 from usuario_unidades x where x.usuario_id = u.id and x.unidad_id = any($3)))
       order by u.rol desc, u.nombre`, [unidadId, req.usuario.todas, req.usuario.unidades]);
    // 7.6 Con Alfil conectado: quién está de turno hoy va primero
    const turnos = alfil ? await alfil.turnos() : null;
    if (!turnos) return rows;
    const { rows: ced } = await db.query('select id, cedula from usuarios where id = any($1)', [rows.map((r) => r.id)]);
    const cedulas = new Map(ced.map((x) => [x.id, x.cedula]));
    const cruce = cruzarTurnos(rows.map((r) => ({ ...r, cedula: cedulas.get(r.id) })), turnos);
    return ordenarPorTurno(rows.map((r) => ({ ...r, enTurno: cruce.has(r.id), turno: textoTurno(cruce.get(r.id)) })));
  });

  const esquemaUsuario = { type: 'object', additionalProperties: false, properties: {
    usuario: { type: 'string', minLength: 3, maxLength: 40 }, cedula: { type: ['string', 'null'], maxLength: 20 },
    nombre: { type: 'string', minLength: 3, maxLength: 80 }, cargo: { type: ['string', 'null'], maxLength: 80 }, rol: { enum: ROLES },
    unidades: { type: 'array', items: { type: 'integer' }, maxItems: 50 }, todas: { type: 'boolean' }, compartido: { type: 'boolean' }, activo: { type: 'boolean' },
    nombresFrecuentes: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 80 } } } };

  /** Revisa usuario y cédula. La cédula es opcional y solo para cuentas personales. */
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

  app.post('/api/usuarios', { schema: { body: { ...esquemaUsuario, required: ['usuario', 'nombre', 'rol'] } } }, async (req) => {
    const yo = req.usuario;
    const b = req.body;
    const roles = await administra(yo);
    if (!roles.includes(b.rol)) throw prohibido('Su rol no puede crear usuarios de ese tipo.');
    const id0 = datosIdentidad(b, !!b.compartido);
    const acceso = validarAccesoUsuario(b.rol, !!b.todas, [...new Set(b.unidades || [])]);
    if (yo.rol !== 'gerencia' && !yo.todas && (acceso.todas || !acceso.unidades.every((x) => yo.unidades.includes(x)))) throw prohibido('Solo puede crear usuarios de sus unidades.');
    const clave = claveInicial();
    const id = await tx(db, async (c) => {
      const { rows } = await c.query(`insert into usuarios (usuario, cedula, nombre, cargo, rol, clave_hash, compartido, todas_unidades, debe_cambiar_clave, nombres_frecuentes)
        values ($1, $2, $3, $4, $5, $6, $7, $8, true, $9) returning id`,
      [id0.usuario, id0.cedula ?? null, b.nombre.trim(), b.cargo?.trim() || null, b.rol, await hashClave(clave), !!b.compartido, acceso.todas, b.compartido ? limpiarNombres(b.nombresFrecuentes) : []])
        .catch((e) => errorUnico(e, mensajeUsuarioRepetido(id0.usuario)));
      for (const un of acceso.unidades) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [rows[0].id, un]);
      return rows[0].id;
    });
    await auditar(db, req, 'usuario_creado', { id, usuario: id0.usuario, nombre: b.nombre, rol: b.rol, compartido: !!b.compartido, unidades: acceso.unidades, todas: acceso.todas });
    return { id, usuario: id0.usuario, clave };
  });

  app.put('/api/usuarios/:id', { schema: { body: esquemaUsuario } }, async (req) => {
    const yo = req.usuario;
    const [actual] = await leerUsuarios('u.id = $1', [Number(req.params.id)]);
    if (!actual) throw noEncontrado();
    const b = req.body;
    const roles = await administra(yo);
    if (!puedeEditar(yo, roles, actual)) throw prohibido('No puede editar este usuario.');
    if (b.rol && !roles.includes(b.rol)) throw prohibido('Su rol no puede asignar ese tipo de usuario.');
    if (actual.id === yo.id && ((b.rol && b.rol !== actual.rol) || b.activo === false)) throw invalido('No puede cambiar su propio rol ni desactivarse.');
    const rol = b.rol ?? actual.rol;
    const compartido = b.compartido ?? actual.compartido;
    const acceso = validarAccesoUsuario(rol, b.todas ?? actual.todas, [...new Set(b.unidades ?? actual.unidades)]);
    if (yo.rol !== 'gerencia' && !yo.todas && (acceso.todas || !acceso.unidades.every((x) => yo.unidades.includes(x)))) throw prohibido('Solo puede asignar sus unidades.');
    const id0 = datosIdentidad(b, compartido);
    await tx(db, async (c) => {
      if (actual.rol === 'gerencia' && (rol !== 'gerencia' || b.activo === false)) {
        const { rows: [g] } = await c.query(`select count(*)::int as n from usuarios where rol = 'gerencia' and activo and id <> $1`, [actual.id]);
        if (!g.n) throw invalido('Debe quedar al menos un usuario de gerencia activo.');
      }
      await c.query(`update usuarios set nombre = coalesce($2, nombre), rol = $3, activo = coalesce($4, activo), compartido = $5,
        todas_unidades = $6, usuario = coalesce($7, usuario), cedula = case when $8::boolean then $9 else cedula end,
        cargo = case when $10::boolean then $11 else cargo end, nombres_frecuentes = case when $12::boolean then $13 else nombres_frecuentes end where id = $1`,
      [actual.id, b.nombre?.trim() ?? null, rol, b.activo ?? null, compartido, acceso.todas, id0.usuario ?? null,
        'cedula' in id0, id0.cedula ?? null, b.cargo !== undefined, b.cargo?.trim() || null,
        b.nombresFrecuentes !== undefined || !compartido, compartido ? limpiarNombres(b.nombresFrecuentes ?? actual.nombresFrecuentes) : []])
        .catch((e) => errorUnico(e, mensajeUsuarioRepetido(id0.usuario)));
      await c.query('delete from usuario_unidades where usuario_id = $1', [actual.id]);
      for (const un of acceso.unidades) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [actual.id, un]);
      if (b.activo === false) {
        await c.query('delete from sesiones where usuario_id = $1', [actual.id]);
        await c.query('delete from suscripciones_push where usuario_id = $1', [actual.id]);
      }
    });
    await auditar(db, req, 'usuario_editado', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre, cambios: b });
    const [u] = await leerUsuarios('u.id = $1', [actual.id]);
    return u;
  });

  // Restablecer contraseña: nueva clave inicial (se cambia al primer ingreso); también quita el bloqueo por intentos
  app.post('/api/usuarios/:id/clave', async (req) => {
    const yo = req.usuario;
    const [actual] = await leerUsuarios('u.id = $1', [Number(req.params.id)]);
    if (!actual) throw noEncontrado();
    if (!puedeEditar(yo, await administra(yo), actual)) throw prohibido();
    const clave = claveInicial();
    await db.query('update usuarios set clave_hash = $2, debe_cambiar_clave = true, intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [actual.id, await hashClave(clave)]);
    await db.query('delete from sesiones where usuario_id = $1', [actual.id]);
    await auditar(db, req, 'clave_restablecida', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre });
    return { usuario: actual.usuario, clave };
  });

  app.post('/api/usuarios/:id/desbloquear', async (req) => {
    const yo = req.usuario;
    const [actual] = await leerUsuarios('u.id = $1', [Number(req.params.id)]);
    if (!actual) throw noEncontrado();
    if (!puedeEditar(yo, await administra(yo), actual)) throw prohibido();
    await db.query('update usuarios set intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [actual.id]);
    await auditar(db, req, 'usuario_desbloqueado', { id: actual.id, usuario: actual.usuario, nombre: actual.nombre });
    return { ok: true };
  });

  // ---------- Proveedores y técnicos externos (directorio)
  const mapProveedor = (r) => ({ id: r.id, nombre: r.nombre, especialidad: r.especialidad, contacto: r.contacto, telefono: r.telefono, correo: r.correo,
    documento: r.documento, certificacion: r.certificacion, certificacionVence: r.certificacion_vence, notas: r.notas, activo: r.activo });
  app.get('/api/proveedores', async () => {
    const { rows } = await db.query('select * from proveedores order by activo desc, lower(nombre)');
    return rows.map(mapProveedor);
  });
  const esquemaProveedor = { type: 'object', additionalProperties: false, properties: {
    nombre: { type: 'string', minLength: 2, maxLength: 120 }, especialidad: { type: ['string', 'null'], maxLength: 120 }, contacto: { type: ['string', 'null'], maxLength: 120 },
    telefono: { type: ['string', 'null'], maxLength: 40 }, correo: { type: ['string', 'null'], maxLength: 120 }, documento: { type: ['string', 'null'], maxLength: 40 },
    certificacion: { type: ['string', 'null'], maxLength: 200 }, certificacionVence: { type: ['string', 'null'], maxLength: 10 }, notas: { type: ['string', 'null'], maxLength: 500 },
    activo: { type: 'boolean' } } };
  const valoresProveedor = (b) => {
    const t = (v) => (typeof v === 'string' ? v.trim() || null : null);
    if (b.certificacionVence && !/^\d{4}-\d{2}-\d{2}$/.test(b.certificacionVence)) throw invalido('Revise la fecha de vencimiento de la certificación.');
    return [t(b.nombre), t(b.especialidad), t(b.contacto), t(b.telefono), t(b.correo), t(b.documento), t(b.certificacion), b.certificacionVence || null, t(b.notas)];
  };
  app.post('/api/proveedores', { schema: { body: { ...esquemaProveedor, required: ['nombre'] } } }, async (req) => {
    if (!P.proveedores(req.usuario.rol)) throw prohibido();
    const { rows } = await db.query(`insert into proveedores (nombre, especialidad, contacto, telefono, correo, documento, certificacion, certificacion_vence, notas)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`, valoresProveedor(req.body)).catch((e) => errorUnico(e, 'Ya existe un proveedor con ese nombre.'));
    await auditar(db, req, 'proveedor_creado', { id: rows[0].id, nombre: rows[0].nombre });
    return mapProveedor(rows[0]);
  });
  app.put('/api/proveedores/:id', { schema: { body: { ...esquemaProveedor, required: ['nombre'] } } }, async (req) => {
    if (!P.proveedores(req.usuario.rol)) throw prohibido();
    const { rows } = await db.query(`update proveedores set nombre = $2, especialidad = $3, contacto = $4, telefono = $5, correo = $6, documento = $7, certificacion = $8,
      certificacion_vence = $9, notas = $10, activo = coalesce($11, activo) where id = $1 returning *`, [Number(req.params.id) || 0, ...valoresProveedor(req.body), req.body.activo ?? null])
      .catch((e) => errorUnico(e, 'Ya existe un proveedor con ese nombre.'));
    if (!rows[0]) throw noEncontrado();
    await auditar(db, req, 'proveedor_editado', { id: rows[0].id, nombre: rows[0].nombre, activo: rows[0].activo });
    return mapProveedor(rows[0]);
  });

  // ---------- Importación desde Excel (carga inicial)
  app.post('/api/importar', { bodyLimit: 4 * 1024 * 1024, schema: { body: { type: 'object', additionalProperties: false, properties: {
    hojas: { type: 'object', additionalProperties: false, properties: {
      habitaciones: { type: 'array', maxItems: 5000 }, areas: { type: 'array', maxItems: 5000 }, usuarios: { type: 'array', maxItems: 2000 } } },
    confirmar: { type: 'boolean' } } } } }, async (req) => {
    exigirRol(req, 'gerencia');
    const hojas = req.body.hojas || {};
    const leidas = {}, avisos = [];
    for (const tipo of ['habitaciones', 'areas', 'usuarios']) {
      if (!hojas[tipo]?.length) { leidas[tipo] = []; continue; }
      const filas = hojas[tipo].map((f) => (Array.isArray(f) ? f.slice(0, 30).map((v) => (v == null ? '' : String(v).slice(0, 200))) : []));
      const t = leerTabla(filas, tipo);
      if (!t.encontrada) avisos.push({ hoja: tipo, mensaje: t.error });
      leidas[tipo] = t.datos;
    }
    const { rows: unidades } = await db.query('select id, sigla, nombre from unidades where activa');
    const { registros, errores } = validarImportacion(leidas, unidades);

    // Lo que ya existe se omite (no se duplica al importar dos veces)
    const { rows: existentes } = await db.query('select unidad_id, clase, lower(nombre) as n from ubicaciones');
    const ya = new Set(existentes.map((e) => `${e.unidad_id}|${e.clase}|${normalizar(e.n)}`));
    const nuevas = { habitaciones: [], areas: [], usuarios: [] };
    for (const [hoja, clase] of [['habitaciones', 'habitacion'], ['areas', 'area']]) {
      for (const x of registros[hoja]) {
        if (ya.has(`${x.unidadId}|${clase}|${normalizar(x.nombre)}`)) avisos.push({ hoja, fila: x.fila, mensaje: `«${x.nombre}» ya existe en ${x.unidad}: se omite.` });
        else nuevas[hoja].push(x);
      }
    }
    const { rows: existentesU } = await db.query('select lower(usuario) as usuario, cedula from usuarios');
    const yaUsuario = new Set(existentesU.map((c) => c.usuario));
    const yaCed = new Set(existentesU.map((c) => c.cedula).filter(Boolean));
    for (const x of registros.usuarios) {
      if (yaUsuario.has(x.usuario)) avisos.push({ hoja: 'usuarios', fila: x.fila, mensaje: `El usuario «${x.usuario}» ya existe: se omite.` });
      else if (x.cedula && yaCed.has(x.cedula)) avisos.push({ hoja: 'usuarios', fila: x.fila, mensaje: `La cédula ${x.cedula} ya tiene usuario: se omite.` });
      else nuevas.usuarios.push(x);
    }
    const vista = { nuevas, errores, avisos, resumen: Object.fromEntries(Object.entries(nuevas).map(([k, v]) => [k, v.length])) };
    if (!req.body.confirmar) return vista;
    if (errores.length) throw invalido('Corrija los errores del archivo antes de importar.');

    const claves = [];
    await tx(db, async (c) => {
      for (const [hoja, clase] of [['habitaciones', 'habitacion'], ['areas', 'area']]) {
        for (const x of nuevas[hoja]) await c.query('insert into ubicaciones (unidad_id, clase, nombre, tipo) values ($1, $2, $3, $4)', [x.unidadId, clase, x.nombre, x.tipo]);
      }
      for (const x of nuevas.usuarios) {
        const clave = claveInicial();
        const { rows } = await c.query(`insert into usuarios (usuario, cedula, nombre, cargo, rol, clave_hash, compartido, todas_unidades) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
          [x.usuario, x.compartido ? null : x.cedula, x.nombre, x.cargo || null, x.rol, await hashClave(clave), x.compartido, x.todas && x.rol !== 'gerencia']);
        for (const un of x.unidades) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [rows[0].id, un]);
        claves.push({ usuario: x.usuario, nombre: x.nombre, rol: x.rol, clave });
      }
    });
    await auditar(db, req, 'importacion', vista.resumen);
    avisarCambio();
    return { ...vista, importado: true, claves };
  });
}

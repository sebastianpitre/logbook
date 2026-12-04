// Estructura de la empresa: unidades, habitaciones y áreas, categorías, prioridades, ajustes, usuarios e importación.
// Nada se borra: se desactiva para conservar el historial.
import { tx } from './db.js';
import { invalido, noEncontrado, prohibido, exigirRol, exigirUnidad, hashClave, claveInicial } from './auth.js';
import { auditar } from './auditoria.js';
import { leerAjustes } from './comun.js';
import { AREAS_INICIALES, ICONOS_CATEGORIA, ROLES, siglaValida, cedulaValida, limpiarCedula, MOTIVOS_ESPERA, TIPOS_HABITACION, TIPOS_EQUIPO } from './logic/constantes.js';
import { leerTabla, validarImportacion, normalizar } from './logic/importar.js';
import { rolesQuePuedeCrear, P } from './logic/permisos.js';

const ORDEN_NATURAL = `nullif(substring(nombre from '^[0-9]+'), '')::numeric nulls last, lower(nombre)`;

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

const errorUnico = (e, mensaje) => { if (e.code === '23505') throw invalido(mensaje); throw e; };

function validarAccesoUsuario(rol, todas, unidades) {
  if (rol === 'gerencia') return { todas: true, unidades: [] };
  if (todas && rol !== 'jefe') throw invalido('Solo gerencia y el jefe de mantenimiento pueden ver todas las unidades.');
  if (todas) return { todas: true, unidades: [] };
  if (!unidades.length) throw invalido('Asigne al menos una unidad.');
  if (rol === 'recepcion' && unidades.length !== 1) throw invalido('Recepción tiene una sola unidad.');
  return { todas: false, unidades };
}

export function rutasCatalogo(app, { db, eventos }) {
  const avisarCambio = () => eventos.emitir({ tipo: 'catalogo' });

  // Todo lo que la app necesita para trabajar (también se guarda en el celular para el modo sin señal)
  app.get('/api/catalogo', async (req) => {
    const u = req.usuario;
    const [unidades, categorias, prioridades, ubicaciones, ajustes] = await Promise.all([
      db.query('select * from unidades where ($1::boolean or id = any($2)) order by nombre', [u.todas, u.unidades]),
      db.query('select * from categorias order by orden, nombre'),
      db.query('select * from prioridades order by orden'),
      leerUbicaciones(db, u),
      leerAjustes(db),
    ]);
    return {
      unidades: unidades.rows.map(mapUnidad), categorias: categorias.rows.map(mapCategoria), prioridades: prioridades.rows.map(mapPrioridad),
      ubicaciones, ajustes, motivosEspera: MOTIVOS_ESPERA, tiposHabitacion: TIPOS_HABITACION, tiposEquipo: TIPOS_EQUIPO, iconos: ICONOS_CATEGORIA,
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
    horasVerificacionAuto: { type: 'number', minimum: 1, maximum: 720 } } } } }, async (req) => {
    exigirRol(req, 'gerencia');
    const actual = await leerAjustes(db);
    const nuevo = { ...actual, ...req.body };
    await db.query(`insert into ajustes (clave, valor) values ('general', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify(nuevo)]);
    await auditar(db, req, 'ajustes_editados', req.body);
    avisarCambio();
    return nuevo;
  });

  // ---------- Usuarios
  const leerUsuarios = async (where = 'true', valores = []) => {
    const { rows } = await db.query(
      `select u.id, u.cedula, u.nombre, u.rol, u.activo, u.compartido, u.debe_cambiar_clave, u.todas_unidades, u.ultimo_ingreso, u.creado,
              coalesce(array_agg(x.unidad_id order by x.unidad_id) filter (where x.unidad_id is not null), '{}') as unidades
         from usuarios u left join usuario_unidades x on x.usuario_id = u.id
        where ${where} group by u.id order by u.activo desc, u.nombre`, valores);
    return rows.map((r) => ({ id: r.id, cedula: r.cedula, nombre: r.nombre, rol: r.rol, activo: r.activo, compartido: r.compartido,
      debeCambiar: r.debe_cambiar_clave, todas: r.rol === 'gerencia' || r.todas_unidades, unidades: r.unidades, ultimoIngreso: r.ultimo_ingreso, creado: r.creado }));
  };

  app.get('/api/usuarios', async (req) => {
    const u = req.usuario;
    if (u.rol === 'gerencia') return leerUsuarios();
    if (u.rol === 'admin') return leerUsuarios(`u.rol = 'recepcion' and exists (select 1 from usuario_unidades y where y.usuario_id = u.id and y.unidad_id = any($1))`, [u.unidades]);
    throw prohibido();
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
    return rows;
  });

  const esquemaUsuario = { type: 'object', additionalProperties: false, properties: {
    cedula: { type: 'string', minLength: 5, maxLength: 20 }, nombre: { type: 'string', minLength: 3, maxLength: 80 }, rol: { enum: ROLES },
    unidades: { type: 'array', items: { type: 'integer' }, maxItems: 50 }, todas: { type: 'boolean' }, compartido: { type: 'boolean' }, activo: { type: 'boolean' } } };

  app.post('/api/usuarios', { schema: { body: { ...esquemaUsuario, required: ['cedula', 'nombre', 'rol'] } } }, async (req) => {
    const yo = req.usuario;
    const b = req.body;
    if (!rolesQuePuedeCrear(yo.rol).includes(b.rol)) throw prohibido('Su rol no puede crear usuarios de ese tipo.');
    const cedula = limpiarCedula(b.cedula);
    if (!cedulaValida(cedula)) throw invalido('La cédula debe tener solo números (5 a 12 dígitos).');
    const acceso = validarAccesoUsuario(b.rol, !!b.todas, [...new Set(b.unidades || [])]);
    if (yo.rol === 'admin' && !acceso.unidades.every((id) => yo.unidades.includes(id))) throw prohibido('Solo puede crear usuarios de su motel.');
    const clave = claveInicial();
    const id = await tx(db, async (c) => {
      const { rows } = await c.query(`insert into usuarios (cedula, nombre, rol, clave_hash, compartido, todas_unidades, debe_cambiar_clave)
        values ($1, $2, $3, $4, $5, $6, true) returning id`, [cedula, b.nombre.trim(), b.rol, await hashClave(clave), !!b.compartido, acceso.todas])
        .catch((e) => errorUnico(e, `Ya existe un usuario con la cédula ${cedula}.`));
      for (const un of acceso.unidades) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [rows[0].id, un]);
      return rows[0].id;
    });
    await auditar(db, req, 'usuario_creado', { id, cedula, nombre: b.nombre, rol: b.rol, unidades: acceso.unidades, todas: acceso.todas });
    return { id, cedula, clave };
  });

  app.put('/api/usuarios/:id', { schema: { body: esquemaUsuario } }, async (req) => {
    const yo = req.usuario;
    const [actual] = await leerUsuarios('u.id = $1', [Number(req.params.id)]);
    if (!actual) throw noEncontrado();
    const b = req.body;
    if (yo.rol === 'admin') {
      if (actual.rol !== 'recepcion' || !actual.unidades.every((x) => yo.unidades.includes(x))) throw prohibido('Solo puede editar usuarios de recepción de su motel.');
      if (b.rol && b.rol !== 'recepcion') throw prohibido();
      if (b.unidades && !b.unidades.every((x) => yo.unidades.includes(x))) throw prohibido();
    } else if (yo.rol !== 'gerencia') throw prohibido();
    if (actual.id === yo.id && ((b.rol && b.rol !== actual.rol) || b.activo === false)) throw invalido('No puede cambiar su propio rol ni desactivarse.');
    const rol = b.rol ?? actual.rol;
    const acceso = validarAccesoUsuario(rol, b.todas ?? actual.todas, [...new Set(b.unidades ?? actual.unidades)]);
    if (b.cedula != null && !cedulaValida(b.cedula)) throw invalido('La cédula debe tener solo números (5 a 12 dígitos).');
    await tx(db, async (c) => {
      if (actual.rol === 'gerencia' && (rol !== 'gerencia' || b.activo === false)) {
        const { rows: [g] } = await c.query(`select count(*)::int as n from usuarios where rol = 'gerencia' and activo and id <> $1`, [actual.id]);
        if (!g.n) throw invalido('Debe quedar al menos un usuario de gerencia activo.');
      }
      await c.query(`update usuarios set nombre = coalesce($2, nombre), rol = $3, activo = coalesce($4, activo), compartido = coalesce($5, compartido),
        todas_unidades = $6, cedula = coalesce($7, cedula) where id = $1`,
      [actual.id, b.nombre?.trim() ?? null, rol, b.activo ?? null, b.compartido ?? null, acceso.todas, b.cedula != null ? limpiarCedula(b.cedula) : null])
        .catch((e) => errorUnico(e, 'Ya existe un usuario con esa cédula.'));
      await c.query('delete from usuario_unidades where usuario_id = $1', [actual.id]);
      for (const un of acceso.unidades) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [actual.id, un]);
      if (b.activo === false) {
        await c.query('delete from sesiones where usuario_id = $1', [actual.id]);
        await c.query('delete from suscripciones_push where usuario_id = $1', [actual.id]);
      }
    });
    await auditar(db, req, 'usuario_editado', { id: actual.id, cedula: actual.cedula, cambios: b });
    const [u] = await leerUsuarios('u.id = $1', [actual.id]);
    return u;
  });

  app.post('/api/usuarios/:id/clave', async (req) => {
    const yo = req.usuario;
    const [actual] = await leerUsuarios('u.id = $1', [Number(req.params.id)]);
    if (!actual) throw noEncontrado();
    if (yo.rol === 'admin') {
      if (actual.rol !== 'recepcion' || !actual.unidades.every((x) => yo.unidades.includes(x))) throw prohibido();
    } else if (yo.rol !== 'gerencia') throw prohibido();
    const clave = claveInicial();
    await db.query('update usuarios set clave_hash = $2, debe_cambiar_clave = true where id = $1', [actual.id, await hashClave(clave)]);
    await db.query('delete from sesiones where usuario_id = $1', [actual.id]);
    await auditar(db, req, 'clave_restablecida', { id: actual.id, cedula: actual.cedula });
    return { clave };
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
    const { rows: cedulas } = await db.query('select cedula from usuarios');
    const yaCed = new Set(cedulas.map((c) => c.cedula));
    for (const x of registros.usuarios) {
      if (yaCed.has(x.cedula)) avisos.push({ hoja: 'usuarios', fila: x.fila, mensaje: `La cédula ${x.cedula} ya tiene usuario: se omite.` });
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
        const { rows } = await c.query(`insert into usuarios (cedula, nombre, rol, clave_hash, compartido, todas_unidades) values ($1, $2, $3, $4, $5, $6) returning id`,
          [x.cedula, x.nombre, x.rol, await hashClave(clave), x.compartido, x.todas && x.rol !== 'gerencia']);
        for (const un of x.unidades) await c.query('insert into usuario_unidades (usuario_id, unidad_id) values ($1, $2)', [rows[0].id, un]);
        claves.push({ cedula: x.cedula, nombre: x.nombre, rol: x.rol, clave });
      }
    });
    await auditar(db, req, 'importacion', vista.resumen);
    avisarCambio();
    return { ...vista, importado: true, claves };
  });
}

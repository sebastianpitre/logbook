// Pruebas de la API: ingreso, roles, configuración, reportes con fotos, flujo completo y tareas programadas.
// Requiere PostgreSQL (TEST_DATABASE_URL; por defecto postgres://postgres:postgres@localhost:5432/logbook_test).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { iniciar, cliente, H, CLAVE } from './ayuda.js';
import { tieneExif } from '../src/logic/jpeg.js';

let app, dirFotos, c;
let G, J, O1, O2, A, R, RH; // gerencia, jefe, operadores, admin ALD, recepción ALD (compartida), recepción HOL
let ald, hol, hab101, hab102, hab201, cocina, plomeria, electrico;

beforeAll(async () => {
  ({ app, dirFotos } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Aladdin', sigla: 'ald' })).json();
  hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Hollywood', sigla: 'HOL' })).json();
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['101', '102', '103'], tipo: 'Jacuzzi' });
  await c.pedir(G, 'POST', '/api/ubicaciones', { unidadId: hol.id, clase: 'habitacion', nombre: '201', tipo: 'Suite' });
  const cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  const ub = (u, n) => cat.ubicaciones.find((x) => x.unidadId === u && x.nombre === n);
  hab101 = ub(ald.id, '101'); hab102 = ub(ald.id, '102'); hab201 = ub(hol.id, '201'); cocina = ub(ald.id, 'Cocina');
  plomeria = cat.categorias.find((x) => x.nombre === 'Plomería'); electrico = cat.categorias.find((x) => x.nombre === 'Eléctrico');
  J = await c.crearUsuario(G, { cedula: '1000000001', nombre: 'Jefe Prueba', rol: 'jefe', todas: true });
  O1 = await c.crearUsuario(G, { cedula: '1000000002', nombre: 'Operador Uno', rol: 'operador', unidades: [ald.id] });
  O2 = await c.crearUsuario(G, { cedula: '1000000003', nombre: 'Operador Dos', rol: 'operador', unidades: [ald.id, hol.id] });
  A = await c.crearUsuario(G, { cedula: '1000000004', nombre: 'Admin Aladdin', rol: 'admin', unidades: [ald.id] });
  R = await c.crearUsuario(A, { cedula: '1000000005', nombre: 'Recepción Aladdin', rol: 'recepcion', unidades: [ald.id], compartido: true });
  RH = await c.crearUsuario(G, { cedula: '1000000006', nombre: 'Recepción Hollywood', rol: 'recepcion', unidades: [hol.id] });
});
afterAll(async () => { await app?.close(); });

async function reportar(s, datos = {}) {
  const fotos = datos.fotos ?? [await c.foto(s)];
  const r = await c.pedir(s, 'POST', '/api/reportes', { ubicacionId: hab101.id, categoriaId: plomeria.id, titulo: 'Gotea la ducha', prioridad: 'normal', ...datos, fotos });
  return r;
}
const accion = (s, id, a, cuerpo = {}) => c.pedir(s, 'POST', `/api/reportes/${id}/${a}`, cuerpo);

describe('seguridad e ingreso', () => {
  it('pide sesión y la cabecera propia para escribir', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/catalogo' })).statusCode).toBe(401);
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { usuario: 'gerencia', clave: CLAVE } });
    expect(r.statusCode).toBe(403);
  });
  it('clave incorrecta: mismo mensaje exista o no el usuario', async () => {
    const a = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: '1000000002', clave: 'mala' } });
    const b = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: '9999999', clave: 'mala' } });
    expect(a.statusCode).toBe(401);
    expect(a.json().error).toBe(b.json().error);
  });
  it('bloquea después de 8 intentos fallidos con el mismo usuario', async () => {
    let ultimo;
    for (let i = 0; i < 9; i++) ultimo = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: '5550001', clave: 'mala' } });
    expect(ultimo.statusCode).toBe(429);
    expect(ultimo.json().error).toMatch(/Demasiados intentos/);
  });
  it('el usuario es la cédula (acepta puntos) y la clave inicial obliga a cambiarla', async () => {
    const r = await c.pedir(G, 'POST', '/api/usuarios', { cedula: '1.000.000.099', nombre: 'Nuevo Prueba', rol: 'operador', unidades: [ald.id] });
    expect(r.json().cedula).toBe('1000000099');
    const s = await c.entrar('1.000.000.099', r.json().clave);
    expect((await c.pedir(s, 'GET', '/api/catalogo')).statusCode).toBe(428);
    expect((await c.pedir(s, 'GET', '/api/auth/yo')).json().usuario.debeCambiar).toBe(true);
    expect((await c.pedir(s, 'PUT', '/api/auth/clave', { actual: r.json().clave, nueva: '1000000099' })).statusCode).toBe(400);
    expect((await c.pedir(s, 'PUT', '/api/auth/clave', { actual: r.json().clave, nueva: 'OtraClave99' })).statusCode).toBe(200);
    expect((await c.pedir(s, 'GET', '/api/catalogo')).statusCode).toBe(200);
  });
  it('desactivar un usuario le quita el acceso al instante', async () => {
    const r = await c.pedir(G, 'POST', '/api/usuarios', { cedula: '1000000098', nombre: 'Temporal Prueba', rol: 'recepcion', unidades: [ald.id] });
    const s = await c.primerIngreso('1000000098', r.json().clave);
    expect((await c.pedir(G, 'PUT', `/api/usuarios/${r.json().id}`, { activo: false })).statusCode).toBe(200);
    expect((await c.pedir(s, 'GET', '/api/catalogo')).statusCode).toBe(401);
    const a = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: '1000000098', clave: CLAVE } });
    expect(a.statusCode).toBe(401);
  });
});

describe('configuración y permisos', () => {
  it('la unidad nueva trae sus áreas y la sigla va en mayúscula', async () => {
    expect(ald.sigla).toBe('ALD');
    const cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
    expect(cat.ubicaciones.filter((x) => x.unidadId === ald.id && x.clase === 'area')).toHaveLength(9);
    expect(cat.prioridades.map((p) => p.horasObjetivo)).toEqual([4, 24, 72, 360]);
    expect(cat.categorias).toHaveLength(11);
    expect((await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Otro', sigla: 'ALD' })).statusCode).toBe(400);
  });
  it('cada quien ve solo sus unidades', async () => {
    const cat = (await c.pedir(RH, 'GET', '/api/catalogo')).json();
    expect(cat.unidades.map((u) => u.sigla)).toEqual(['HOL']);
    expect(cat.ubicaciones.every((u) => u.unidadId === hol.id)).toBe(true);
    expect((await c.pedir(O2, 'GET', '/api/catalogo')).json().unidades).toHaveLength(2);
  });
  it('el administrador solo crea recepción de su motel', async () => {
    expect((await c.pedir(A, 'POST', '/api/usuarios', { cedula: '1000000050', nombre: 'Op Prueba', rol: 'operador', unidades: [ald.id] })).statusCode).toBe(403);
    expect((await c.pedir(A, 'POST', '/api/usuarios', { cedula: '1000000051', nombre: 'Rec Prueba', rol: 'recepcion', unidades: [hol.id] })).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', '/api/usuarios', { cedula: '1000000052', nombre: 'Rec Prueba', rol: 'recepcion', unidades: [ald.id] })).statusCode).toBe(403);
    const lista = (await c.pedir(A, 'GET', '/api/usuarios')).json();
    expect(lista.every((u) => u.rol === 'recepcion')).toBe(true);
    expect((await c.pedir(O1, 'GET', '/api/usuarios')).statusCode).toBe(403);
  });
  it('recepción tiene una sola unidad; solo jefe y gerencia ven todas', async () => {
    expect((await c.pedir(G, 'POST', '/api/usuarios', { cedula: '1000000053', nombre: 'Rec Doble', rol: 'recepcion', unidades: [ald.id, hol.id] })).statusCode).toBe(400);
    expect((await c.pedir(G, 'POST', '/api/usuarios', { cedula: '1000000054', nombre: 'Op Todas', rol: 'operador', todas: true })).statusCode).toBe(400);
  });
  it('no se puede quedar sin gerencia', async () => {
    const yo = (await c.pedir(G, 'GET', '/api/auth/yo')).json().usuario;
    expect((await c.pedir(G, 'PUT', `/api/usuarios/${yo.id}`, { activo: false })).statusCode).toBe(400);
  });
  it('desactivar en vez de borrar: la habitación desactivada no se puede reportar', async () => {
    const h = (await c.pedir(G, 'POST', '/api/ubicaciones', { unidadId: ald.id, clase: 'habitacion', nombre: '199' })).json();
    expect((await c.pedir(G, 'PUT', `/api/ubicaciones/${h.id}`, { activa: false })).json().activa).toBe(false);
    expect((await reportar(G, { ubicacionId: h.id })).statusCode).toBe(400);
    expect((await c.pedir(O1, 'PUT', `/api/ubicaciones/${h.id}`, { activa: true })).statusCode).toBe(403);
  });
  it('tiempos objetivo y ajustes solo para gerencia', async () => {
    expect((await c.pedir(J, 'PUT', '/api/prioridades/normal', { horasObjetivo: 48 })).statusCode).toBe(403);
    expect((await c.pedir(G, 'PUT', '/api/ajustes', { horasVerificacionAuto: 48 })).json().horasVerificacionAuto).toBe(48);
  });
});

describe('reportar un daño', () => {
  it('consecutivo por unidad, foto obligatoria y datos del servidor', async () => {
    const r = await reportar(O1);
    expect(r.statusCode, r.body).toBe(200);
    const rep = r.json();
    expect(rep.codigo).toBe('ALD-0001');
    expect(rep.estado).toBe('reportado');
    expect(rep.reportadoPor).toBe('Operador Uno');
    expect(rep.horasObjetivo).toBe(72);
    expect(rep.fotoId).toBeTruthy();
    const h = await reportar(RH, { ubicacionId: hab201.id });
    expect(h.json().codigo).toBe('HOL-0001');
    expect((await reportar(O1, { fotos: [] })).statusCode).toBe(400);
  });
  it('no se puede usar la foto de otra persona ni reportar en otra unidad', async () => {
    const ajena = await c.foto(O2);
    expect((await reportar(O1, { fotos: [ajena] })).statusCode).toBe(400);
    expect((await reportar(RH, { ubicacionId: hab101.id })).statusCode).toBe(403);
  });
  it('usuario compartido: debe escribir quién reporta', async () => {
    expect((await reportar(R)).statusCode).toBe(400);
    const r = await reportar(R, { nombreReportante: 'Laura Turno Noche' });
    expect(r.statusCode).toBe(200);
    expect(r.json().reportadoPor).toBe('Laura Turno Noche (Recepción Aladdin)');
  });
  it('el consecutivo no se repite ni salta con reportes al mismo tiempo', async () => {
    const fotos = await Promise.all(Array.from({ length: 6 }, () => c.foto(J)));
    const rs = await Promise.all(fotos.map((f) => reportar(J, { ubicacionId: hab201.id, fotos: [f] })));
    const nums = rs.map((r) => r.json().numero).sort((a, b) => a - b);
    expect(nums).toEqual([2, 3, 4, 5, 6, 7]);
  });
  it('la foto se guarda sin EXIF y solo la ve quien tiene acceso', async () => {
    const rep = (await reportar(O1)).json();
    const det = (await c.pedir(O1, 'GET', `/api/reportes/${rep.id}`)).json();
    const fotoId = det.fotos[0].id;
    const ok = await c.pedir(A, 'GET', `/api/fotos/${fotoId}`);
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['content-type']).toBe('image/jpeg');
    expect(tieneExif(ok.rawPayload)).toBe(false);
    expect((await c.pedir(RH, 'GET', `/api/fotos/${fotoId}`)).statusCode).toBe(403);
    expect((await c.pedir(RH, 'GET', `/api/reportes/${rep.id}`)).statusCode).toBe(403);
    const archivos = fs.readdirSync(dirFotos, { recursive: true }).filter((f) => String(f).endsWith('.jpg'));
    expect(archivos.length).toBeGreaterThan(0);
    expect(tieneExif(fs.readFileSync(path.join(dirFotos, String(archivos[0]))))).toBe(false);
  });
  it('rechaza archivos que no son JPEG', async () => {
    const r = await c.subirFoto(O1, Buffer.from('<svg></svg>'));
    expect(r.statusCode).toBe(400);
  });
  it('muestra los abiertos de la misma ubicación para no duplicar', async () => {
    const l = (await c.pedir(R, 'GET', `/api/ubicaciones/${hab101.id}/abiertos`)).json();
    expect(l.length).toBeGreaterThanOrEqual(3);
    expect(l.every((x) => x.ubicacionId === hab101.id)).toBe(true);
  });
});

describe('flujo completo de estados', () => {
  let rep;
  it('el operador toma, inicia y pone en espera con motivo', async () => {
    rep = (await reportar(R, { nombreReportante: 'Laura', ubicacionId: hab102.id, categoriaId: electrico.id, titulo: 'No prende la luz' })).json();
    expect((await accion(O1, rep.id, 'tomar')).json()).toMatchObject({ estado: 'asignado', responsable: 'Operador Uno' });
    expect((await accion(O2, rep.id, 'iniciar')).statusCode).toBe(400); // es de otro
    expect((await accion(O1, rep.id, 'iniciar')).json().estado).toBe('en_proceso');
    expect((await accion(O1, rep.id, 'esperar', {})).statusCode).toBe(400);
    expect((await accion(O1, rep.id, 'esperar', { motivo: 'Repuesto: bombillo' })).json()).toMatchObject({ estado: 'en_espera', esperaMotivo: 'Repuesto: bombillo' });
  });
  it('reanudar acumula el tiempo en espera', async () => {
    await app.db.query(`update reportes set espera_desde = now() - interval '2 hours' where id = $1`, [rep.id]);
    const r = (await accion(O1, rep.id, 'reanudar')).json();
    expect(r.estado).toBe('en_proceso');
    expect(r.segundosEspera).toBeGreaterThanOrEqual(7200);
  });
  it('terminar pide nota y foto del trabajo; nadie más que el responsable (o el jefe)', async () => {
    expect((await accion(O1, rep.id, 'terminar', { nota: 'Cambié el bombillo', fotos: [] })).statusCode).toBe(400);
    const f2 = await c.foto(O2);
    expect((await accion(O2, rep.id, 'terminar', { nota: 'x', fotos: [f2] })).statusCode).toBe(400);
    const f = await c.foto(O1);
    const r = await accion(O1, rep.id, 'terminar', { nota: 'Cambié el bombillo', fotos: [f], materiales: [{ descripcion: 'Bombillo LED', cantidad: 2, valorUnitario: 8000 }] });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ estado: 'terminado', notaCierre: 'Cambié el bombillo', costo: 16000 });
  });
  it('el operador no verifica; recepción reabre con comentario y vuelve al mismo responsable', async () => {
    expect((await accion(O1, rep.id, 'verificar')).statusCode).toBe(400);
    expect((await accion(R, rep.id, 'reabrir', { comentario: 'Sigue sin prender', nombre: 'Laura' })).json())
      .toMatchObject({ estado: 'reabierto', vecesReabierto: 1, responsable: 'Operador Uno', terminadoEn: null });
  });
  it('se vuelve a terminar y el administrador verifica', async () => {
    const f = await c.foto(O1);
    expect((await accion(O1, rep.id, 'terminar', { nota: 'Cambié el interruptor', fotos: [f] })).json().estado).toBe('terminado');
    const v = (await accion(A, rep.id, 'verificar')).json();
    expect(v.estado).toBe('verificado');
    expect(v.verificacionAuto).toBe(false);
  });
  it('el historial guarda quién, cuándo, de qué estado a cuál y el comentario', async () => {
    const d = (await c.pedir(G, 'GET', `/api/reportes/${rep.id}`)).json();
    expect(d.historial.map((h) => h.accion)).toEqual(['reportar', 'tomar', 'iniciar', 'esperar', 'reanudar', 'terminar', 'reabrir', 'terminar', 'verificar']);
    const re = d.historial.find((h) => h.accion === 'reabrir');
    expect(re).toMatchObject({ de: 'terminado', a: 'reabierto', comentario: 'Sigue sin prender', usuario: 'Laura (Recepción Aladdin)' });
    expect(d.fotos.filter((f) => f.tipo === 'despues')).toHaveLength(2);
    expect(d.fotos.filter((f) => f.tipo === 'antes')).toHaveLength(1);
    expect(d.materiales).toEqual([expect.objectContaining({ descripcion: 'Bombillo LED', cantidad: 2, valorUnitario: 8000 })]);
    expect(d.acciones).toEqual(['reabrir']);
  });
  it('anular: recepción no puede; el jefe sí, con motivo', async () => {
    const dup = (await reportar(O2, { ubicacionId: hab102.id, titulo: 'Luz dañada (repetido)' })).json();
    expect((await accion(R, dup.id, 'anular', { motivo: 'Duplicado' })).statusCode).toBe(400);
    expect((await accion(J, dup.id, 'anular', {})).statusCode).toBe(400);
    expect((await accion(J, dup.id, 'anular', { motivo: `Duplicado de ${rep.codigo}` })).json()).toMatchObject({ estado: 'anulado', motivoAnulacion: `Duplicado de ${rep.codigo}` });
    expect((await accion(J, dup.id, 'iniciar')).statusCode).toBe(400);
  });
  it('el jefe asigna solo a personas de esa unidad y cambia la prioridad', async () => {
    const r = (await reportar(RH, { ubicacionId: hab201.id, titulo: 'TV sin señal' })).json();
    const resp = (await c.pedir(J, 'GET', `/api/responsables?unidad=${hol.id}`)).json();
    expect(resp.map((p) => p.nombre)).toContain('Operador Dos');
    expect(resp.map((p) => p.nombre)).not.toContain('Operador Uno');
    expect((await accion(J, r.id, 'asignar', { responsableId: O1.id })).statusCode).toBe(400);
    expect((await accion(J, r.id, 'asignar', { responsableId: O2.id })).json()).toMatchObject({ estado: 'asignado', responsable: 'Operador Dos' });
    expect((await accion(O2, r.id, 'prioridad', { prioridad: 'urgente' })).statusCode).toBe(400);
    expect((await accion(J, r.id, 'prioridad', { prioridad: 'urgente' })).json()).toMatchObject({ prioridad: 'urgente', horasObjetivo: 24 });
  });
});

describe('habitación fuera de servicio', () => {
  it('queda bloqueada hasta que se verifica o se anula', async () => {
    const rep = (await reportar(A, { ubicacionId: hab101.id, titulo: 'Fuga grande en el baño', prioridad: 'muy_urgente', fueraDeServicio: true })).json();
    let fs1 = (await c.pedir(R, 'GET', '/api/fuera-de-servicio')).json();
    expect(fs1.map((x) => x.ubicacion)).toEqual(['101']);
    expect(fs1[0].reportes[0].codigo).toBe(rep.codigo);
    expect((await c.pedir(RH, 'GET', '/api/fuera-de-servicio')).json()).toEqual([]);
    expect((await reportar(A, { ubicacionId: cocina.id, fueraDeServicio: true })).statusCode).toBe(400);
    await accion(J, rep.id, 'iniciar');
    await accion(J, rep.id, 'terminar', { nota: 'Soldé el tubo', fotos: [await c.foto(J)] });
    fs1 = (await c.pedir(R, 'GET', '/api/fuera-de-servicio')).json();
    expect(fs1).toHaveLength(1); // terminado aún no libera: falta verificar
    await accion(R, rep.id, 'verificar', { nombre: 'Laura' });
    expect((await c.pedir(R, 'GET', '/api/fuera-de-servicio')).json()).toEqual([]);
    // reabrir algo verificado vuelve a bloquear
    await accion(A, rep.id, 'reabrir', { comentario: 'Volvió a gotear' });
    expect((await c.pedir(R, 'GET', '/api/fuera-de-servicio')).json()).toHaveLength(1);
    await accion(J, rep.id, 'anular', { motivo: 'Se cambiará toda la tubería en otro pendiente' });
    expect((await c.pedir(R, 'GET', '/api/fuera-de-servicio')).json()).toEqual([]);
  });
});

describe('tablero, mis tareas y comentarios', () => {
  it('filtra por estado, prioridad, texto, número y responsable', async () => {
    const todos = (await c.pedir(G, 'GET', '/api/reportes?estado=todos')).json();
    expect(todos.total).toBeGreaterThan(10);
    const abiertos = (await c.pedir(G, 'GET', '/api/reportes')).json();
    expect(abiertos.filas.every((r) => !['verificado', 'anulado'].includes(r.estado))).toBe(true);
    // orden: prioridad primero
    const orden = { muy_urgente: 1, urgente: 2, normal: 3, puede_esperar: 4 };
    const ps = abiertos.filas.map((r) => orden[r.prioridad]);
    expect([...ps].sort((a, b) => a - b)).toEqual(ps);
    expect((await c.pedir(G, 'GET', '/api/reportes?q=ALD-0001&estado=todos')).json().filas.map((r) => r.codigo)).toEqual(['ALD-0001']);
    expect((await c.pedir(G, 'GET', '/api/reportes?q=tv%20sin&estado=todos')).json().filas).toHaveLength(1);
    expect((await c.pedir(G, `GET`, `/api/reportes?unidad=${hol.id}&estado=todos`)).json().filas.every((r) => r.sigla === 'HOL')).toBe(true);
    expect((await c.pedir(O2, 'GET', '/api/reportes?responsable=yo')).json().filas.every((r) => r.responsable === 'Operador Dos')).toBe(true);
    expect((await c.pedir(RH, 'GET', '/api/reportes?estado=todos')).json().filas.every((r) => r.sigla === 'HOL')).toBe(true);
  });
  it('mis tareas: lo mío y lo disponible para tomar', async () => {
    const m = (await c.pedir(O2, 'GET', '/api/mis-tareas')).json();
    expect(m.mias.every((r) => r.responsableId === O2.id)).toBe(true);
    expect(m.disponibles.every((r) => r.estado === 'reportado' && !r.responsableId)).toBe(true);
    expect(m.disponibles.length).toBeGreaterThan(0);
  });
  it('comentarios con foto; el compartido escribe su nombre', async () => {
    const rep = (await c.pedir(G, 'GET', '/api/reportes?q=ALD-0001&estado=todos')).json().filas[0];
    expect((await c.pedir(R, 'POST', `/api/reportes/${rep.id}/comentarios`, { texto: 'Huésped se quejó' })).statusCode).toBe(400);
    expect((await c.pedir(R, 'POST', `/api/reportes/${rep.id}/comentarios`, { texto: 'Huésped se quejó', nombre: 'Laura' })).statusCode).toBe(200);
    const f = await c.foto(O1);
    expect((await c.pedir(O1, 'POST', `/api/reportes/${rep.id}/comentarios`, { texto: 'Así está hoy', fotos: [f] })).statusCode).toBe(200);
    expect((await c.pedir(O1, 'POST', `/api/reportes/${rep.id}/comentarios`, {})).statusCode).toBe(400);
    const d = (await c.pedir(G, 'GET', `/api/reportes/${rep.id}`)).json();
    expect(d.comentarios.map((k) => k.usuario)).toEqual(['Laura (Recepción Aladdin)', 'Operador Uno']);
    expect(d.comentarios[1].fotos).toHaveLength(1);
    expect(d.nComentarios).toBe(2);
  });
  it('historial por ubicación con fallas repetidas', async () => {
    const h = (await c.pedir(A, 'GET', `/api/ubicaciones/${hab101.id}/historial`)).json();
    expect(h.ubicacion.nombre).toBe('101');
    expect(h.resumen.repetidas[0]).toMatchObject({ categoria: 'Plomería' });
    expect(h.reportes.length).toBeGreaterThan(3);
  });
});

describe('notificaciones y tareas programadas', () => {
  const notis = async (s) => (await c.pedir(s, 'GET', '/api/notificaciones')).json();
  it('muy urgente avisa a jefe y operadores de la unidad; asignar avisa al operador; terminar avisa a administración y recepción', async () => {
    await c.pedir(O1, 'POST', '/api/notificaciones/leer', {});
    const rep = (await reportar(RH, { ubicacionId: hab201.id, titulo: 'Sin agua caliente', prioridad: 'muy_urgente' })).json();
    expect((await notis(J)).filas.some((n) => n.reporteId === rep.id && n.tipo === 'muy_urgente')).toBe(true);
    expect((await notis(O2)).filas.some((n) => n.reporteId === rep.id)).toBe(true);
    expect((await notis(O1)).filas.some((n) => n.reporteId === rep.id)).toBe(false); // O1 no es de HOL
    await accion(J, rep.id, 'asignar', { responsableId: O2.id });
    expect((await notis(O2)).filas.some((n) => n.reporteId === rep.id && n.tipo === 'asignado')).toBe(true);
    await accion(O2, rep.id, 'terminar', { nota: 'Prendí el calentador', fotos: [await c.foto(O2)] });
    const n = await notis(RH);
    expect(n.filas.some((x) => x.reporteId === rep.id && x.tipo === 'terminado')).toBe(true);
    expect(n.noLeidas).toBeGreaterThan(0);
    await c.pedir(RH, 'POST', '/api/notificaciones/leer', {});
    expect((await notis(RH)).noLeidas).toBe(0);
  });
  it('verifica solo lo terminado hace más de 48 h y lo deja anotado', async () => {
    const { rows } = await app.db.query(`update reportes set terminado_en = now() - interval '49 hours' where estado = 'terminado' returning id`);
    expect(rows.length).toBeGreaterThan(0);
    const r = await app.tareas.ejecutar();
    expect(r.verificados).toBe(rows.length);
    const d = (await c.pedir(G, 'GET', `/api/reportes/${rows[0].id}`)).json();
    expect(d).toMatchObject({ estado: 'verificado', verificacionAuto: true });
    expect(d.historial.at(-1).comentario).toMatch(/automáticamente/);
  });
  it('avisa una sola vez cuando un pendiente se vence', async () => {
    const rep = (await reportar(O1, { titulo: 'Cortina rota', prioridad: 'urgente' })).json();
    await app.db.query(`update reportes set creado = now() - interval '30 hours' where id = $1`, [rep.id]);
    await app.tareas.ejecutar();
    await app.tareas.ejecutar();
    const n = (await notis(J)).filas.filter((x) => x.reporteId === rep.id && x.tipo === 'vencido');
    expect(n).toHaveLength(1);
    expect((await notis(G)).filas.some((x) => x.reporteId === rep.id && x.tipo === 'vencido')).toBe(true);
    expect((await notis(O1)).filas.some((x) => x.reporteId === rep.id && x.tipo === 'vencido')).toBe(false);
  });
});

describe('importación desde Excel', () => {
  const hojas = {
    habitaciones: [['Unidad', 'Habitación', 'Tipo'], ['ALD', '301', 'Suite'], ['ALD', '302', ''], ['HOL', '201', 'Suite']],
    areas: [['Unidad', 'Área'], ['HOL', 'Terraza']],
    usuarios: [['Cédula', 'Nombre', 'Rol', 'Unidades', 'Compartido'], ['1.000.000.200', 'Camila Prueba', 'Recepción', 'HOL', 'sí'], ['1000000201', 'Mario Prueba', 'Operador', 'ALD, HOL', ''], ['abc', 'Malo', 'Operador', 'ALD', '']],
  };
  it('muestra vista previa con errores y omite lo que ya existe', async () => {
    const r = (await c.pedir(G, 'POST', '/api/importar', { hojas })).json();
    expect(r.resumen).toEqual({ habitaciones: 2, areas: 1, usuarios: 2 });
    expect(r.errores).toHaveLength(1);
    expect(r.avisos.some((a) => /201/.test(a.mensaje))).toBe(true);
    expect((await c.pedir(G, 'POST', '/api/importar', { hojas, confirmar: true })).statusCode).toBe(400);
    expect((await c.pedir(J, 'POST', '/api/importar', { hojas })).statusCode).toBe(403);
  });
  it('importa en una transacción y no duplica al repetir', async () => {
    hojas.usuarios.pop();
    const r = (await c.pedir(G, 'POST', '/api/importar', { hojas, confirmar: true })).json();
    expect(r.importado).toBe(true);
    expect(r.claves.map((x) => x.cedula)).toEqual(['1000000200', '1000000201']);
    const s = await c.primerIngreso('1000000200', r.claves[0].clave);
    expect((await c.pedir(s, 'GET', '/api/auth/yo')).json().usuario).toMatchObject({ rol: 'recepcion', compartido: true });
    const otra = (await c.pedir(G, 'POST', '/api/importar', { hojas })).json();
    expect(otra.resumen).toEqual({ habitaciones: 0, areas: 0, usuarios: 0 });
  });
});

describe('auditoría', () => {
  it('registra ingresos y cambios de usuarios y configuración; solo la ve gerencia', async () => {
    const a = (await c.pedir(G, 'GET', '/api/auditoria')).json();
    const acciones = new Set(a.filas.map((f) => f.accion));
    for (const x of ['ingreso', 'ingreso_fallido', 'usuario_creado', 'unidad_creada', 'importacion', 'cambio_clave']) expect(acciones.has(x)).toBe(true);
    expect((await c.pedir(J, 'GET', '/api/auditoria')).statusCode).toBe(403);
  });
});

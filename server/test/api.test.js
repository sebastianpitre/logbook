// Pruebas de la API: ingreso, roles, configuración, reportes con fotos, flujo completo y tareas programadas.
// Requiere PostgreSQL (TEST_DATABASE_URL; por defecto postgres://postgres:postgres@localhost:5432/logbook_test).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { iniciar, cliente, H, CLAVE } from './ayuda.js';
import { tieneExif } from '../src/logic/jpeg.js';

let app, dirFotos, c;
let G, Ge, J, O1, O2, A, R, RH; // superadministrador, gerencia, jefe, operadores, admin ALD, recepción ALD (compartida), recepción HOL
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
  idHab103 = ub(ald.id, '103').id;
  hab101 = ub(ald.id, '101'); hab102 = ub(ald.id, '102'); hab201 = ub(hol.id, '201'); cocina = ub(ald.id, 'Cocina');
  plomeria = cat.categorias.find((x) => x.nombre === 'Plomería'); electrico = cat.categorias.find((x) => x.nombre === 'Eléctrico');
  Ge = await c.crearUsuario(G, { usuario: 'gerente.prueba', nombre: 'Gerente Prueba', rol: 'gerencia' });
  J = await c.crearUsuario(G, { usuario: 'jefe.prueba', cedula: '1000000001', nombre: 'Jefe Prueba', rol: 'jefe', todas: true });
  O1 = await c.crearUsuario(G, { usuario: '1000000002', nombre: 'Operador Uno', rol: 'operador', unidades: [ald.id] });
  O2 = await c.crearUsuario(G, { usuario: 'operador.dos', nombre: 'Operador Dos', rol: 'operador', unidades: [ald.id, hol.id] });
  A = await c.crearUsuario(G, { usuario: 'admin.aladdin', nombre: 'Admin Aladdin', rol: 'admin', unidades: [ald.id] });
  R = await c.crearUsuario(G, { usuario: 'recepcion.aladdin', nombre: 'Recepción Aladdin', rol: 'recepcion', unidades: [ald.id], compartido: true, nombresFrecuentes: ['Laura', 'Camila'] });
  RH = await c.crearUsuario(G, { usuario: 'recepcion.hollywood', nombre: 'Recepción Hollywood', rol: 'recepcion', unidades: [hol.id] });
});
afterAll(async () => { await app?.close(); });

async function reportar(s, datos = {}) {
  const fotos = datos.fotos ?? [await c.foto(s)];
  const r = await c.pedir(s, 'POST', '/api/reportes', { ubicacionId: hab101.id, categoriaId: plomeria.id, titulo: 'Gotea la ducha', prioridad: 'normal', ...datos, fotos });
  return r;
}
const accion = (s, id, a, cuerpo = {}) => c.pedir(s, 'POST', `/api/reportes/${id}/${a}`, cuerpo);
const notis = async (s) => (await c.pedir(s, 'GET', '/api/notificaciones')).json();
let idHab103 = null;
const hab103Id = () => idHab103;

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
  it('el usuario es texto libre (la cédula es opcional) y la clave inicial obliga a cambiarla', async () => {
    const r = await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'Mtto.Prueba', cedula: '1.000.000.099', nombre: 'Nuevo Prueba', rol: 'operador', unidades: [ald.id] });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().usuario).toBe('mtto.prueba');
    const s = await c.entrar('MTTO.prueba', r.json().clave);
    expect((await c.pedir(s, 'GET', '/api/catalogo')).statusCode).toBe(428);
    const yo = (await c.pedir(s, 'GET', '/api/auth/yo')).json().usuario;
    expect(yo).toMatchObject({ debeCambiar: true, usuario: 'mtto.prueba', cedula: '1000000099' });
    expect((await c.pedir(s, 'PUT', '/api/auth/clave', { actual: r.json().clave, nueva: '1000000099' })).statusCode).toBe(400);
    expect((await c.pedir(s, 'PUT', '/api/auth/clave', { actual: r.json().clave, nueva: 'mtto.prueba' })).statusCode).toBe(400);
    expect((await c.pedir(s, 'PUT', '/api/auth/clave', { actual: r.json().clave, nueva: 'OtraClave99' })).statusCode).toBe(200);
    expect((await c.pedir(s, 'GET', '/api/catalogo')).statusCode).toBe(200);
    // Con nombre repetido o con signos raros: no
    expect((await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'sin.cedula', nombre: 'Sin Cédula', rol: 'operador', unidades: [ald.id] })).statusCode).toBe(200);
    const rep = await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'SIN.CEDULA', nombre: 'Otro', rol: 'operador', unidades: [ald.id] });
    expect(rep.statusCode).toBe(400);
    expect(rep.json().error).toMatch(/Ya existe el usuario/);
    expect((await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'con#signo', nombre: 'Otro', rol: 'operador', unidades: [ald.id] })).statusCode).toBe(400);
    // Una cuenta compartida no lleva cédula
    expect((await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'rec.x', cedula: '1000000077', nombre: 'Rec X', rol: 'recepcion', unidades: [ald.id], compartido: true })).statusCode).toBe(400);
  });
  it('5 intentos fallidos bloquean el usuario 15 minutos y queda en auditoría con IP y dispositivo', async () => {
    const r = await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'bloqueo.prueba', nombre: 'Bloqueo Prueba', rol: 'operador', unidades: [ald.id] });
    const ua = { ...H, 'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36' };
    const codigos = [];
    for (let i = 0; i < 5; i++) codigos.push((await app.inject({ method: 'POST', url: '/api/auth/login', headers: ua, payload: { usuario: 'bloqueo.prueba', clave: 'mala' } })).statusCode);
    expect(codigos).toEqual([401, 401, 401, 401, 423]);
    // Ni con la clave correcta entra mientras está bloqueado
    const b = await app.inject({ method: 'POST', url: '/api/auth/login', headers: ua, payload: { usuario: 'bloqueo.prueba', clave: r.json().clave } });
    expect(b.statusCode).toBe(423);
    expect(b.json().error).toMatch(/^Bloqueado hasta las .* Pida ayuda a su administrador\.$/);
    const lista = (await c.pedir(G, 'GET', '/api/usuarios')).json();
    expect(lista.find((u) => u.usuario === 'bloqueo.prueba').bloqueadoHasta).toBeTruthy();
    const aud = (await c.pedir(G, 'GET', '/api/auditoria?accion=usuario_bloqueado')).json().filas;
    expect(aud[0]).toMatchObject({ login: 'bloqueo.prueba', dispositivo: 'Android · Chrome' });
    expect(aud[0].ip).toBeTruthy();
    // Gerencia lo desbloquea y entra
    expect((await c.pedir(G, 'POST', `/api/usuarios/${r.json().id}/desbloquear`)).statusCode).toBe(200);
    const s = await c.entrar('bloqueo.prueba', r.json().clave);
    expect(s.cookie).toBeTruthy();
  });
  it('los ingresos guardan IP y dispositivo', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/login', headers: { ...H, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1' }, payload: { usuario: 'gerencia', clave: CLAVE } });
    const f = (await c.pedir(G, 'GET', '/api/auditoria?accion=ingreso_dispositivo_nuevo')).json().filas[0];
    expect(f.ip).toBeTruthy();
    expect(f.dispositivo).toBe('iPhone · Safari');
    expect(f.detalle.dispositivo).toBe('iPhone · Safari');
  });
  it('desactivar un usuario le quita el acceso al instante', async () => {
    const r = await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'temporal', nombre: 'Temporal Prueba', rol: 'recepcion', unidades: [ald.id] });
    const s = await c.primerIngreso('temporal', r.json().clave);
    expect((await c.pedir(G, 'PUT', `/api/usuarios/${r.json().id}`, { activo: false })).statusCode).toBe(200);
    expect((await c.pedir(s, 'GET', '/api/catalogo')).statusCode).toBe(401);
    const a = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: 'temporal', clave: CLAVE } });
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
  it('solo la administración del sistema maneja usuarios; para los demás la ruta no existe (9.1)', async () => {
    for (const s of [A, J, O1, Ge]) {
      expect((await c.pedir(s, 'POST', '/api/usuarios', { usuario: 'rec.prueba', nombre: 'Rec Prueba', rol: 'recepcion', unidades: [ald.id] })).statusCode).toBe(404);
      expect((await c.pedir(s, 'GET', '/api/usuarios')).statusCode).toBe(404);
      expect((await c.pedir(s, 'GET', '/api/roles')).statusCode).toBe(404);
    }
    const lista = (await c.pedir(G, 'GET', '/api/usuarios')).json();
    expect(lista.some((u) => u.rol === 'superadmin')).toBe(false);
    expect(lista.find((u) => u.usuario === 'gerente.prueba').nombreRol).toBe('Gerencia');
  });
  it('recepción tiene una sola unidad; tope de un usuario de gerencia', async () => {
    expect((await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'rec.doble', nombre: 'Rec Doble', rol: 'recepcion', unidades: [ald.id, hol.id] })).statusCode).toBe(400);
    const otro = await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'otro.gerente', nombre: 'Otro Gerente', rol: 'gerencia' });
    expect(otro.statusCode).toBe(400);
    expect(otro.json().error).toMatch(/un solo usuario/);
    expect((await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'x.super', nombre: 'Otro Super', rol: 'superadmin' })).statusCode).toBe(400);
  });
  it('el Superadministrador no se edita desde la aplicación', async () => {
    const yo = (await c.pedir(G, 'GET', '/api/auth/yo')).json().usuario;
    expect(yo.nombre).toBe('Administración del sistema');
    expect((await c.pedir(G, 'PUT', `/api/usuarios/${yo.id}`, { activo: false })).statusCode).toBe(404);
  });
  it('desactivar en vez de borrar: la habitación desactivada no se puede reportar', async () => {
    const h = (await c.pedir(G, 'POST', '/api/ubicaciones', { unidadId: ald.id, clase: 'habitacion', nombre: '199' })).json();
    expect((await c.pedir(G, 'PUT', `/api/ubicaciones/${h.id}`, { activa: false })).json().activa).toBe(false);
    expect((await reportar(O1, { ubicacionId: h.id })).statusCode).toBe(400);
    expect((await c.pedir(O1, 'PUT', `/api/ubicaciones/${h.id}`, { activa: true })).statusCode).toBe(403);
  });
  it('tiempos objetivo y ajustes solo para la administración del sistema', async () => {
    expect((await c.pedir(J, 'PUT', '/api/prioridades/normal', { horasObjetivo: 48 })).statusCode).toBe(404);
    expect((await c.pedir(Ge, 'PUT', '/api/ajustes', { horasVerificacionAuto: 48 })).statusCode).toBe(404);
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
    expect(r.json().reportadoPor).toBe('Laura Turno Noche · Recepción');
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
    expect((await accion(O1, rep.id, 'esperar', { motivo: 'Repuesto: bombillo' })).statusCode).toBe(400); // falta quién y la fecha
    expect((await accion(O1, rep.id, 'esperar', { motivo: 'Repuesto: bombillo', quien: 'Almacén', compromiso: '2020-01-01' })).statusCode).toBe(400); // fecha pasada
    expect((await accion(O1, rep.id, 'esperar', { motivo: 'Repuesto: bombillo', quien: 'Almacén', compromiso: '2099-01-01' })).json())
      .toMatchObject({ estado: 'en_espera', esperaMotivo: 'Repuesto: bombillo', esperaQuien: 'Almacén', esperaCompromiso: '2099-01-01' });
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
    // §6.1 «Sigue dañado» pide foto
    expect((await accion(R, rep.id, 'reabrir', { comentario: 'Sigue sin prender', nombre: 'Laura' })).json().error).toMatch(/foto/);
    expect((await accion(R, rep.id, 'reabrir', { comentario: 'Sigue sin prender', nombre: 'Laura', fotos: [await c.foto(R)] })).json())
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
    expect(re).toMatchObject({ de: 'terminado', a: 'reabierto', comentario: 'Sigue sin prender', usuario: 'Laura · Recepción' });
    expect(d.fotos.filter((f) => f.tipo === 'despues')).toHaveLength(2);
    expect(d.fotos.filter((f) => f.tipo === 'antes')).toHaveLength(1);
    expect(d.materiales).toEqual([expect.objectContaining({ descripcion: 'Bombillo LED', cantidad: 2, valorUnitario: 8000 })]);
    expect(d.acciones).toEqual([]); // 12.11.2 el Superadministrador no hace acciones operativas
  });
  it('anular: recepción y jefe no pueden (9.3); el administrador sí, con motivo', async () => {
    const dup = (await reportar(O2, { ubicacionId: hab102.id, titulo: 'Luz dañada (repetido)' })).json();
    expect((await accion(R, dup.id, 'anular', { motivo: 'Duplicado' })).statusCode).toBe(400);
    expect((await accion(J, dup.id, 'anular', { motivo: 'Duplicado' })).statusCode).toBe(400);
    expect((await accion(A, dup.id, 'anular', {})).statusCode).toBe(400);
    expect((await accion(A, dup.id, 'anular', { motivo: `Duplicado de ${rep.codigo}` })).json()).toMatchObject({ estado: 'anulado', motivoAnulacion: `Duplicado de ${rep.codigo}` });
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
    await accion(A, rep.id, 'anular', { motivo: 'Se cambiará toda la tubería en otro pendiente' });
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
    expect(d.comentarios.map((k) => k.usuario)).toEqual(['Laura · Recepción', 'Operador Uno']);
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
    expect(d.historial.at(-1).comentario).toMatch(/^Cierre automático/);
  });
  it('avisa una sola vez cuando un pendiente se vence', async () => {
    const rep = (await reportar(O1, { titulo: 'Cortina rota', prioridad: 'urgente' })).json();
    await app.db.query(`update reportes set creado = now() - interval '30 hours' where id = $1`, [rep.id]);
    await app.tareas.ejecutar();
    await app.tareas.ejecutar();
    const n = (await notis(J)).filas.filter((x) => x.reporteId === rep.id && ['vencido', 'sin_asignar'].includes(x.tipo));
    expect(n).toHaveLength(1);
    expect((await notis(Ge)).filas.some((x) => x.reporteId === rep.id && ['vencido', 'sin_asignar'].includes(x.tipo))).toBe(true);
    expect((await notis(G)).filas.some((x) => x.reporteId === rep.id)).toBe(false); // el Superadministrador no recibe avisos
    expect((await notis(O1)).filas.some((x) => x.reporteId === rep.id && ['vencido', 'sin_asignar'].includes(x.tipo))).toBe(false);
  });
});

describe('cuentas compartidas y correcciones de lógica', () => {
  it('cuenta compartida: quien la usa queda en la sesión y en el historial', async () => {
    const yo = (await c.pedir(R, 'GET', '/api/auth/yo')).json().usuario;
    expect(yo).toMatchObject({ compartido: true, persona: null, nombresFrecuentes: ['Laura', 'Camila'] });
    expect((await c.pedir(O1, 'PUT', '/api/auth/persona', { persona: 'Alguien' })).statusCode).toBe(400); // cuenta personal
    expect((await c.pedir(R, 'PUT', '/api/auth/persona', { persona: '  Camila   Ruiz ' })).json().persona).toBe('Camila Ruiz');
    expect((await c.pedir(R, 'GET', '/api/auth/yo')).json().usuario.persona).toBe('Camila Ruiz');
    const r = await reportar(R, { ubicacionId: hab103Id(), titulo: 'Cortina dañada' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().reportadoPor).toBe('Camila Ruiz · Recepción');
    // Si escribe otro nombre en el reporte, gana el escrito
    expect((await reportar(R, { ubicacionId: hab103Id(), titulo: 'Silla rota', nombreReportante: 'Laura' })).json().reportadoPor).toBe('Laura · Recepción');
    await c.pedir(R, 'PUT', '/api/auth/persona', { persona: 'Laura' });
  });
  it('6.1: fuera de servicio sube sola a «Muy urgente», salvo que se escriba el motivo', async () => {
    const a = (await reportar(J, { ubicacionId: hab103Id(), prioridad: 'urgente', fueraDeServicio: true, titulo: 'Sin agua caliente' })).json();
    expect(a.prioridad).toBe('muy_urgente');
    expect(a.horasObjetivo).toBe(4);
    const b = (await reportar(J, { ubicacionId: hab103Id(), prioridad: 'normal', fueraDeServicio: true, titulo: 'Olor a humedad', motivoPrioridad: 'Se vende igual como última opción' })).json();
    expect(b).toMatchObject({ prioridad: 'normal', motivoPrioridad: 'Se vende igual como última opción' });
    // Bajar la prioridad de una habitación bloqueada pide el motivo
    expect((await accion(J, a.id, 'prioridad', { prioridad: 'urgente' })).statusCode).toBe(400);
    expect((await accion(J, a.id, 'prioridad', { prioridad: 'urgente', comentario: 'Ya se puede vender con ducha del lado' })).json().prioridad).toBe('urgente');
    // 6.4: el tiempo bloqueado solo sale en el que bloqueó; el otro dice quién bloquea
    const da = (await c.pedir(J, 'GET', `/api/reportes/${a.id}`)).json();
    expect(da.habitacionBloqueadaDesde).toBeTruthy();
    expect(da.bloqueadaPor).toEqual([]);
    const otro = (await reportar(J, { ubicacionId: hab103Id(), titulo: 'Bombillo fundido' })).json();
    const dOtro = (await c.pedir(J, 'GET', `/api/reportes/${otro.id}`)).json();
    expect(dOtro.habitacionBloqueadaDesde).toBeNull();
    expect(dOtro.bloqueadaPor.map((x) => x.codigo).sort()).toEqual([a.codigo, b.codigo].sort());
    for (const x of [a, b, otro]) await accion(J, x.id, 'anular', { motivo: 'Prueba' });
  });
  it('6.2: en espera el reloj se pausa (no se descuenta del tiempo objetivo)', async () => {
    const r = (await reportar(J, { ubicacionId: hab103Id(), prioridad: 'muy_urgente', titulo: 'Bomba sin presión' })).json();
    await accion(J, r.id, 'iniciar');
    const pv = (await c.pedir(J, 'POST', '/api/proveedores', { nombre: 'Bombas Prueba S.A.S.', especialidad: 'Motobombas' })).json();
    const e = (await accion(J, r.id, 'esperar', { motivo: 'Proveedor externo', proveedorId: pv.id, compromiso: '2099-01-01' })).json();
    expect(e).toMatchObject({ esperaQuien: 'Bombas Prueba S.A.S.', esperaProveedorId: pv.id });
    // Lleva 10 h creado y 9 h en espera: le queda tiempo (4 h objetivo, 1 h propia)
    await app.db.query(`update reportes set creado = now() - interval '10 hours', espera_desde = now() - interval '9 hours' where id = $1`, [r.id]);
    await app.tareas.ejecutar();
    expect((await notis(J)).filas.some((x) => x.reporteId === r.id && x.tipo === 'vencido')).toBe(false);
    const { semaforo } = await import('../src/logic/tiempos.js');
    const det = (await c.pedir(J, 'GET', `/api/reportes/${r.id}`)).json();
    const s = semaforo(det);
    expect(s).toMatchObject({ estado: 'a_tiempo', pausado: true });
    expect(Math.round(s.transcurrido / 36e5)).toBe(1);
    await accion(J, r.id, 'reanudar');
    await accion(J, r.id, 'terminar', { nota: 'Cambio de sello', fotos: [await c.foto(J)] });
    const fin = (await c.pedir(J, 'GET', `/api/reportes/${r.id}`)).json();
    expect(semaforo(fin).estado).toBe('cumplido');
  });
  it('6.3: avisa cuando pasa la fecha de compromiso de una espera', async () => {
    const r = (await reportar(J, { ubicacionId: hab103Id(), titulo: 'Puerta no cierra' })).json();
    await accion(J, r.id, 'iniciar');
    await accion(J, r.id, 'esperar', { motivo: 'Autorización', quien: 'Gerencia', compromiso: '2099-01-01' });
    await app.db.query(`update reportes set espera_compromiso = current_date - 2 where id = $1`, [r.id]);
    await app.tareas.ejecutar();
    await app.tareas.ejecutar();
    const n = (await notis(J)).filas.filter((x) => x.reporteId === r.id && x.tipo === 'compromiso');
    expect(n).toHaveLength(1);
    expect(n[0].titulo).toMatch(/^MOTEL ALADDIN · Hab\. 103 · /);
    expect(n[0].texto).toMatch(/fecha de compromiso/);
  });
});

describe('importación desde Excel', () => {
  const hojas = {
    habitaciones: [['Unidad', 'Habitación', 'Tipo'], ['ALD', '301', 'Suite'], ['ALD', '302', ''], ['HOL', '201', 'Suite']],
    areas: [['Unidad', 'Área'], ['HOL', 'Terraza']],
    usuarios: [['Usuario', 'Cédula', 'Nombre', 'Rol', 'Unidades', 'Compartido'], ['Recepcion.HOL', '', 'Camila Prueba', 'Recepción', 'HOL', 'sí'],
      ['', '1.000.000.201', 'Mario Prueba', 'Operador', 'ALD, HOL', ''], ['con#signo', '', 'Malo', 'Operador', 'ALD', '']],
  };
  it('muestra vista previa con errores y omite lo que ya existe', async () => {
    const r = (await c.pedir(G, 'POST', '/api/importar', { hojas })).json();
    expect(r.resumen).toEqual({ habitaciones: 2, areas: 1, usuarios: 2 });
    expect(r.errores).toHaveLength(1);
    expect(r.avisos.some((a) => /201/.test(a.mensaje))).toBe(true);
    expect((await c.pedir(G, 'POST', '/api/importar', { hojas, confirmar: true })).statusCode).toBe(400);
    expect((await c.pedir(J, 'POST', '/api/importar', { hojas })).statusCode).toBe(404);
  });
  it('importa en una transacción y no duplica al repetir', async () => {
    hojas.usuarios.pop();
    const r = (await c.pedir(G, 'POST', '/api/importar', { hojas, confirmar: true })).json();
    expect(r.importado).toBe(true);
    expect(r.claves.map((x) => x.usuario)).toEqual(['recepcion.hol', '1000000201']);
    const s = await c.primerIngreso('recepcion.hol', r.claves[0].clave);
    expect((await c.pedir(s, 'GET', '/api/auth/yo')).json().usuario).toMatchObject({ rol: 'recepcion', compartido: true });
    const otra = (await c.pedir(G, 'POST', '/api/importar', { hojas })).json();
    expect(otra.resumen).toEqual({ habitaciones: 0, areas: 0, usuarios: 0 });
  });
});

describe('auditoría', () => {
  it('registra ingresos y cambios de usuarios y configuración; solo la ve gerencia', async () => {
    const a = (await c.pedir(G, 'GET', '/api/auditoria')).json();
    const acciones = new Set(a.filas.map((f) => f.accion));
    for (const x of ['ingreso_dispositivo_nuevo', 'ingreso_fallido', 'usuario_creado', 'unidad_creada', 'importacion', 'cambio_clave']) expect(acciones.has(x)).toBe(true);
    expect((await c.pedir(J, 'GET', '/api/auditoria')).statusCode).toBe(404);
    expect((await c.pedir(Ge, 'GET', '/api/auditoria')).statusCode).toBe(404);
  });
});

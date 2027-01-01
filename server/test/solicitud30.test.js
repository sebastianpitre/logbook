// Solicitud de mejoras del 30/12/2026, fase 1: color por motel, verificación, rutinas, búsqueda e ingreso. Datos ficticios.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { iniciar, cliente, H, CLAVE } from './ayuda.js';
import { migrar } from '../src/db.js';
import { buscador, condiciones, textoBusqueda, textoLugar } from '../src/logic/busqueda.js';
import { compararLugares, compararNombres, sinSigla } from '../src/logic/orden.js';
import { colorInicial, colorUnidadValido, personaCorta, tituloAviso } from '../src/logic/unidades.js';
import { cumplimientoRutinas, hastaDe, limpiarLista, listaDe, validarCierre } from '../src/logic/rutinas.js';
import { accionesDisponibles, inicioDudoso, motivoNoPuede } from '../src/logic/flujo.js';
import { pinValido } from '../src/logic/constantes.js';
import { hoyBogota, sumarDias } from '../src/logic/fechas.js';

describe('lógica', () => {
  it('búsqueda sin tildes, con varias palabras en cualquier orden', () => {
    const tv = textoBusqueda('Motel Aladdin', 'ALD', textoLugar('habitacion', '1B'), 'ALD-TV-0003', 'Televisor Sony', 'Televisor');
    const cama = textoBusqueda('Motel Aladdin', 'ALD', textoLugar('habitacion', '1B'), 'ALD-CM-0001', 'Cama doble', 'Cama');
    const hol = textoBusqueda('Motel Hollywood', 'HOL', textoLugar('habitacion', '29'), 'HOL-0018', 'Fuga en el lavamanos');
    const otro = textoBusqueda('Motel Hollywood', 'HOL', textoLugar('habitacion', '14'), 'HOL-0029', 'Bombillo de Recepción');
    const f = (q) => [tv, cama, hol, otro].map((t) => buscador(q)(t));
    expect(f('tv 1b')).toEqual([true, false, false, false]);
    expect(f('television')).toEqual([true, false, false, false]);
    expect(f('Televisión')).toEqual([true, false, false, false]);
    expect(f('hol 29')).toEqual([false, false, true, true]); // también por el código
    expect(f('hab 29')).toEqual([false, false, true, false]);
    expect(f('29 hollywood lavamanos')).toEqual([false, false, true, false]);
    expect(f('recepcion')).toEqual([false, false, false, true]);
    expect(f('')).toEqual([true, true, true, true]);
    expect(buscador('hab 1')(textoBusqueda(textoLugar('habitacion', '14')))).toBe(false);
    expect(buscador('hab 1')(textoBusqueda(textoLugar('habitacion', '01')))).toBe(true);
    expect(() => condiciones('((( %_\\ [a')).not.toThrow();
  });
  it('orden numérico de habitaciones y áreas al final', () => {
    expect(['2A', '10', '02', '1B', '01', '1A'].sort(compararNombres)).toEqual(['01', '1A', '1B', '02', '2A', '10']);
    expect([{ clase: 'area', nombre: 'Cocina' }, { clase: 'habitacion', nombre: '9' }].sort(compararLugares)[0].nombre).toBe('9');
    expect(sinSigla('HOL 29', { sigla: 'HOL', nombre: 'Hollywood' })).toBe('29');
    expect(sinSigla('Holgura', { sigla: 'HOL', nombre: 'Hollywood' })).toBe('Holgura');
  });
  it('color por motel, título del aviso y quién reportó sin repetir', () => {
    expect(colorInicial('Motel Hollywood')).toBe('#B8327F');
    expect(colorInicial('LUNA ROJA')).toBe('#4A5A1E');
    expect(colorInicial('Motel Nuevo', ['#4B5B70'])).toBe('#2F3E9E');
    expect(colorUnidadValido('#C62828')).toBe(false);
    expect(tituloAviso({ unidad: 'Hollywood', ubicacionClase: 'habitacion', ubicacion: '29', titulo: 'Fuga en el lavamanos' })).toBe('HOLLYWOOD · Hab. 29 · Fuga en el lavamanos');
    expect(personaCorta('Recepción Hollywood Jenny', 'Recepcion Hollywood', 'Recepción')).toBe('Jenny · Recepción');
    expect(personaCorta('Jenny', 'Recepcion Hollywood', 'Recepción')).toBe('Jenny · Recepción');
  });
  it('nadie verifica lo suyo; quien reportó sí puede', () => {
    const r = { estado: 'terminado', responsableId: 5, terminadoPorId: 6, reportadoPorId: 8 };
    expect(motivoNoPuede('verificar', r, { id: 5, rol: 'jefe' })).toMatch(/propio trabajo/);
    expect(motivoNoPuede('verificar', r, { id: 6, rol: 'gerencia' })).toMatch(/propio trabajo/);
    expect(motivoNoPuede('verificar', r, { id: 7, rol: 'recepcion' })).toBeNull();
    expect(accionesDisponibles(r, { id: 8, rol: 'operador' })).toEqual(['verificar', 'reabrir']);
    expect(motivoNoPuede('verificar', r, { id: 9, rol: 'operador' })).toMatch(/permiso/);
    const ahora = Date.now();
    expect(inicioDudoso({ iniciadoEn: new Date(ahora - 60e3) }, ahora)).toBe(true);
    expect(inicioDudoso({ iniciadoEn: new Date(ahora - 6 * 60e3) }, ahora)).toBe(false);
    expect(inicioDudoso({ iniciadoEn: null }, ahora)).toBe(true);
  });
  it('rutinas: lista de piscinas, vencimiento, cierre y cumplimiento', () => {
    const lista = listaDe('Mantenimiento de Piscinas', null);
    expect(lista.map((x) => x.clave)).toEqual(['cloro', 'ph', 'nivel', 'limpieza', 'foto']);
    expect(hastaDe('2026-12-30', 1, 'dias')).toBe('2026-12-30');
    expect(hastaDe('2026-12-28', 1, 'semanas')).toBe('2027-01-03');
    const bien = { cloro: '1,5', ph: 7.4, nivel: true, limpieza: true };
    expect(validarCierre(lista, bien, [1]).lista[0]).toMatchObject({ clave: 'cloro', valor: 1.5 });
    expect(validarCierre(lista, bien, []).error).toMatch(/foto/);
    expect(validarCierre(lista, { ...bien, ph: '' }, [1]).error).toMatch(/pH/);
    expect(validarCierre(lista, { ...bien, nivel: false }, [1]).error).toMatch(/no quedó bien/);
    expect(validarCierre(lista, { ...bien, nivel: false }, [1], 'Bajo').lista[2].valor).toBe(false);
    expect(limpiarLista([{ texto: '' }])).toBeNull();
    const filas = ['hecha', 'hecha', 'no_realizada', 'pendiente'].map((estado) => ({ estado, titulo: 'P', unidadId: 1, ubicacionId: 1 }));
    expect(cumplimientoRutinas(filas)).toMatchObject({ hechas: 2, noRealizadas: 1, porHacer: 1, pct: 66.7, total: 4 });
  });
  it('PIN: 6 números y que no sea evidente', () => {
    expect(['482913', '100200'].every(pinValido)).toBe(true);
    expect(['111111', '123456', '654321', '12345', 'abcdef'].some(pinValido)).toBe(false);
  });
});

const CEL = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
let app, c, G, J, O, O2, R, hol, ald, hab29, chalet, cat;
const accion = (s, id, a, b = {}) => c.pedir(s, 'POST', `/api/reportes/${id}/${a}`, b);
const reportar = async (s, d = {}) => (await c.pedir(s, 'POST', '/api/reportes', { ubicacionId: hab29.id, categoriaId: cat, titulo: 'Fuga en el lavamanos', prioridad: 'normal', fotos: [await c.foto(s)], ...d })).json();

beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Hollywood', sigla: 'HOL' })).json();
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Aladdin', sigla: 'ALD' })).json();
  hab29 = (await c.pedir(G, 'POST', '/api/ubicaciones', { unidadId: hol.id, clase: 'habitacion', nombre: '29' })).json();
  chalet = (await c.pedir(G, 'POST', '/api/ubicaciones', { unidadId: hol.id, clase: 'area', nombre: 'Chalet Prueba' })).json();
  cat = (await c.pedir(G, 'GET', '/api/catalogo')).json().categorias[1].id;
  J = await c.crearUsuario(G, { usuario: 'jefe.p', nombre: 'Jefe Prueba', rol: 'jefe', unidades: [hol.id, ald.id] });
  O = await c.crearUsuario(G, { usuario: 'tec.p', nombre: 'Técnico Prueba', rol: 'operador', unidades: [hol.id, ald.id] });
  O2 = await c.crearUsuario(G, { usuario: 'tec.q', nombre: 'Técnico Dos', rol: 'operador', unidades: [hol.id] });
  R = await c.crearUsuario(G, { usuario: 'recepcion.avenida', nombre: 'Recepción Hollywood', rol: 'recepcion', unidades: [hol.id], compartido: true });
});
afterAll(async () => { await app?.close(); });

describe('§2 color del motel', () => {
  it('cada motel recibe el suyo, se puede cambiar por otro de la lista y no por rojo', async () => {
    expect(hol.color).toBe('#B8327F');
    expect((await c.pedir(G, 'PUT', `/api/unidades/${ald.id}`, { color: '#C62828' })).statusCode).toBe(400);
    expect((await c.pedir(G, 'PUT', `/api/unidades/${ald.id}`, { color: '#2f3e9e' })).json().color).toBe('#2F3E9E');
    expect((await c.pedir(J, 'PUT', `/api/unidades/${ald.id}`, { color: '#6D4AE0' })).statusCode).toBe(404);
    expect((await c.pedir(R, 'GET', '/api/auth/yo')).json().usuario.unidadesDetalle[0].color).toBe('#B8327F');
  });
});

describe('§16.1 selector de habitación', () => {
  it('cuenta los activos y los que tienen datos por completar, solo de sus moteles', async () => {
    const claseId = (await c.pedir(G, 'GET', '/api/catalogo')).json().clasesActivo[0].id;
    const a = await c.pedir(G, 'POST', '/api/activos', { unidadId: hol.id, ubicacionId: hab29.id, claseId, nombre: 'Equipo de prueba' });
    expect(a.statusCode, a.body).toBe(200);
    const l = (await c.pedir(J, 'GET', '/api/ubicaciones/conteos')).json();
    expect(l.find((x) => x.ubicacionId === hab29.id)).toEqual({ ubicacionId: hab29.id, activos: 1, incompletos: 1 });
    const A = await c.crearUsuario(G, { usuario: 'admin.ald', nombre: 'Admin Aladdin', rol: 'admin', unidades: [ald.id] });
    expect((await c.pedir(A, 'GET', '/api/ubicaciones/conteos')).json()).toEqual([]);
  });
});

describe('§6 verificación, tiempos y costos', () => {
  it('el jefe no verifica su trabajo (el servidor lo rechaza) y el aviso le llega a quien reportó, con el motel primero', async () => {
    const r = await reportar(R, { nombreReportante: 'Jenny' });
    expect(r.reportadoPor).toBe('Jenny · Recepción');
    await accion(J, r.id, 'tomar');
    await accion(J, r.id, 'iniciar');
    const t = (await accion(J, r.id, 'terminar', { nota: 'Cambié el sifón', fotos: [await c.foto(J)], inicioEn: new Date(Date.now() - 30 * 60e3).toISOString(), usoRepuestos: false })).json();
    // La hora declarada nunca queda antes del reporte
    expect(t).toMatchObject({ estado: 'terminado', inicioDeclarado: true, usoRepuestos: false });
    expect(new Date(t.iniciadoEn) >= new Date(t.creado)).toBe(true);
    const mal = await accion(J, r.id, 'verificar');
    expect(mal.statusCode).toBe(400);
    expect(mal.json().error).toMatch(/propio trabajo/);
    const n = (await c.pedir(R, 'GET', '/api/notificaciones')).json().filas.find((x) => x.reporteId === r.id && x.tipo === 'terminado');
    expect(n).toMatchObject({ titulo: 'HOLLYWOOD · Hab. 29: arreglaron «Fuga en el lavamanos»', texto: `¿Quedó bien? ${r.codigo}`, prioridad: 'normal', color: '#B8327F' });
    // «Sigue dañado» con foto y motivo: queda como comentario y vuelve al responsable, marcado como devuelto
    const s = (await accion(R, r.id, 'reabrir', { nombre: 'Jenny', comentario: 'Sigue goteando', fotos: [await c.foto(R)] })).json();
    expect(s).toMatchObject({ estado: 'reabierto', responsableId: J.id, terminadoPorId: null, devuelto: true });
    const d = (await c.pedir(R, 'GET', `/api/reportes/${r.id}`)).json();
    expect(d.comentarios[0]).toMatchObject({ texto: 'Sigue goteando', usuario: 'Jenny · Recepción' });
    expect(d.comentarios[0].fotos).toHaveLength(1);
    await accion(J, r.id, 'terminar', { nota: 'Quedó', fotos: [await c.foto(J)] });
    expect((await accion(R, r.id, 'verificar', { nombre: 'Jenny' })).json().estado).toBe('verificado');
  });
  it('un técnico que reportó sí revisa lo que arregló otro; el cierre automático sale aparte en el informe', async () => {
    const r = await reportar(O2);
    await accion(O, r.id, 'tomar');
    await accion(O, r.id, 'terminar', { nota: 'Listo', fotos: [await c.foto(O)] });
    expect((await c.pedir(O2, 'GET', '/api/mis-tareas')).json().porRevisar.map((x) => x.id)).toEqual([r.id]);
    expect((await accion(O, r.id, 'verificar')).statusCode).toBe(400);
    await app.db.query(`update reportes set terminado_en = now() - interval '49 hours' where id = $1`, [r.id]);
    await app.tareas.ejecutar();
    const i = (await c.pedir(J, 'GET', '/api/informes')).json();
    expect(i.cierreAutomatico).toMatchObject({ n: 1, cerrados: 2, pct: 50 });
    expect(i.repuestos).toMatchObject({ no: 1, sinRegistrar: 1 });
  });
});

describe('§16.3 búsqueda en el servidor', () => {
  it('tablero', async () => {
    await reportar(R, { ubicacionId: chalet.id, titulo: 'Bombillo quemado', nombreReportante: 'Ana' });
    const n = async (q) => (await c.pedir(J, 'GET', `/api/reportes?estado=todos&q=${encodeURIComponent(q)}`)).json().total;
    expect(await n('hollywood')).toBe(3);
    expect(await n('hab 29')).toBe(2);
    expect(await n('hol 29 FUGA')).toBe(2);
    expect(await n('chalet bombillo')).toBe(1);
    expect(await n('recepción')).toBe(await n('recepcion'));
    expect(await n('ana')).toBe(1);
  });
  it('activos: «tv 1b» y «television»', async () => {
    const h1b = (await c.pedir(G, 'POST', '/api/ubicaciones', { unidadId: ald.id, clase: 'habitacion', nombre: '1B' })).json();
    const clases = (await c.pedir(G, 'GET', '/api/catalogo')).json().clasesActivo;
    const tv = clases.find((x) => x.sigla === 'TV');
    const nuevo = (claseId, nombre) => c.pedir(G, 'POST', '/api/activos', { unidadId: ald.id, ubicacionId: h1b.id, claseId, nombre });
    const a = (await nuevo(tv.id, 'Pantalla Sony')).json();
    await nuevo(clases.find((x) => x.sigla !== 'TV').id, 'Otra cosa');
    for (const q of ['tv 1b', 'television', 'SONY aladdin']) {
      expect((await c.pedir(J, 'GET', `/api/activos?q=${encodeURIComponent(q)}`)).json().map((x) => x.id), q).toEqual([a.id]);
    }
  });
});

describe('§7 rutinas', () => {
  let prev, hoy, rut;
  beforeAll(async () => {
    hoy = hoyBogota();
    prev = (await c.pedir(J, 'POST', '/api/preventivos', { ubicacionId: chalet.id, categoriaId: cat, titulo: 'Mantenimiento de Piscinas', prioridad: 'normal', cada: 1, unidadTiempo: 'dias', proxima: sumarDias(hoy, -3) })).json();
    await app.tareas.ejecutar();
  });
  it('crea una sola rutina para hoy, sin daño ni aviso', async () => {
    const l = (await c.pedir(O, 'GET', '/api/rutinas/hoy')).json();
    expect(l).toHaveLength(1);
    rut = l[0];
    expect(rut).toMatchObject({ codigo: 'RUT-HOL-0001', fecha: hoy, hasta: hoy, estado: 'pendiente', puedeHacer: true });
    expect((await c.pedir(J, 'GET', '/api/reportes?estado=todos&q=piscinas')).json().total).toBe(0);
    expect((await c.pedir(R, 'GET', '/api/rutinas/hoy')).json()).toEqual([]); // no es de mantenimiento
  });
  it('se cierra con la lista y el daño encontrado queda unido', async () => {
    const respuestas = { cloro: 1.5, ph: 7.2, nivel: true, limpieza: true };
    expect((await c.pedir(R, 'POST', `/api/rutinas/${rut.id}/hacer`, { respuestas })).statusCode).toBe(403);
    expect((await c.pedir(O, 'POST', `/api/rutinas/${rut.id}/hacer`, { respuestas })).json().error).toMatch(/foto/);
    const d = await reportar(O, { ubicacionId: chalet.id, titulo: 'Bomba con ruido', rutinaId: rut.id });
    expect(d).toMatchObject({ rutinaId: rut.id, rutina: 'RUT-HOL-0001' });
    const f = await c.foto(O);
    const r = (await c.pedir(O, 'POST', `/api/rutinas/${rut.id}/hacer`, { respuestas, fotos: [f] })).json();
    expect(r).toMatchObject({ estado: 'hecha', hechaPor: 'Técnico Prueba', fotos: [f] });
    expect(r.danos.map((x) => x.codigo)).toEqual([d.codigo]);
    expect((await c.pedir(O, 'POST', `/api/rutinas/${rut.id}/hacer`, { respuestas, fotos: [] })).statusCode).toBe(400);
    expect((await c.pedir(R, 'GET', `/api/fotos/${f}`)).statusCode).toBe(200);
  });
  it('la que no se hizo queda «No realizada», no se acumula y va en su bloque del informe', async () => {
    await app.db.query('update preventivos set proxima = $2 where id = $1', [prev.id, sumarDias(hoy, -1)]);
    await app.db.query(`update rutinas set fecha = $2, hasta = $2 where id = $1`, [rut.id, sumarDias(hoy, -2)]);
    await app.db.query(`insert into rutinas (codigo, numero, unidad_id, ubicacion_id, preventivo_id, titulo, fecha, hasta) values ('RUT-HOL-9999', 9999, $1, $2, $3, 'Mantenimiento de Piscinas', $4, $4)`, [hol.id, chalet.id, prev.id, sumarDias(hoy, -1)]);
    await app.tareas.ejecutar();
    const l = (await c.pedir(J, 'GET', '/api/rutinas')).json();
    expect(l.map((x) => x.estado)).toEqual(['pendiente', 'no_realizada', 'hecha']);
    const i = (await c.pedir(J, 'GET', '/api/informes')).json();
    expect(i.rutinas).toMatchObject({ hechas: 1, noRealizadas: 1, porHacer: 1, pct: 50 });
    expect(i.topUbicaciones.find((x) => x.nombre === 'Chalet Prueba').n).toBe(2); // solo los daños
  });
  it('pasa a rutina los reportes que creó un repetitivo, sin borrarlos y una sola vez', async () => {
    const { rows: [x] } = await app.db.query('select id, codigo from reportes where numero = 4 and unidad_id = $1', [hol.id]);
    expect(x.codigo).toBe('HOL-0004');
    await migrar(app.db);
    expect((await c.pedir(J, 'GET', `/api/reportes/${x.id}`)).json().estado).not.toBe('anulado'); // es un daño de verdad: no se toca
    await app.db.query(`update reportes set origen = 'preventivo', preventivo_id = $2, titulo = 'Mantenimiento de Piscinas' where id = $1`, [x.id, prev.id]);
    await migrar(app.db); await migrar(app.db);
    const { rows } = await app.db.query('select * from rutinas where reporte_origen_id = $1', [x.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ titulo: 'Mantenimiento de Piscinas', estado: 'no_realizada' });
    const d = (await c.pedir(J, 'GET', `/api/reportes/${x.id}`)).json();
    expect(d).toMatchObject({ estado: 'anulado', motivoAnulacion: `Pasó a la rutina ${rows[0].codigo}` });
    expect(d.fotos).toHaveLength(1);
  });
});

describe('§12 ingreso', () => {
  const post = (url, payload, s = {}) => app.inject({ method: 'POST', url, payload, headers: { ...H, host: 'logbook.prueba', 'x-forwarded-proto': 'https', cookie: s.cookie || '', 'user-agent': CEL } });
  const cookies = (r) => Object.fromEntries(r.cookies.map((x) => [x.name, x.value]));
  const galleta = (r) => { const k = cookies(r); return `logbook_sesion=${k.logbook_sesion}; logbook_equipo=${k.logbook_equipo}`; };
  const cel = (s, method, url, payload) => app.inject({ method, url, payload, headers: { ...H, host: 'logbook.prueba', cookie: s.cookie, 'user-agent': CEL } });

  it('«Recepción Avenida» entra', async () => {
    expect((await post('/api/auth/login', { usuario: ' Recepción  Avenida ', clave: CLAVE })).statusCode).toBe(200);
  });
  it('dice cuántos intentos quedan y hasta cuándo, igual para un usuario que no existe', async () => {
    const fallar = async (usuario) => { const l = []; for (let i = 0; i < 6; i++) { const r = await post('/api/auth/login', { usuario, clave: 'mala' }); l.push([r.statusCode, r.json().error.replace(/\d+:\d+.*m\./, 'HORA')]); } return l; };
    const real = await fallar('tec.q');
    expect(real[2]).toEqual([401, 'Usuario o contraseña incorrectos. Le quedan 2 intentos.']);
    expect(real[4]).toEqual([423, 'Bloqueado hasta las HORA Pida ayuda a su administrador.']);
    expect(await fallar('no.existe')).toEqual(real);
    const n = (await c.pedir(G, 'GET', '/api/notificaciones')).json().filas.find((x) => x.tipo === 'usuario_bloqueado');
    expect(n).toMatchObject({ titulo: 'Bloqueado: Técnico Dos', enlace: `/configuracion/usuarios?id=${O2.id}`, resuelta: false });
    await c.pedir(G, 'POST', `/api/usuarios/${O2.id}/desbloquear`);
    expect((await c.pedir(G, 'GET', '/api/notificaciones')).json().filas.find((x) => x.id === n.id).resuelta).toBe(true);
    expect((await post('/api/auth/login', { usuario: 'tec.q', clave: CLAVE })).statusCode).toBe(200);
  });
  it('enlace de primer ingreso: un solo uso, vence y solo lo crea el Superadministrador', async () => {
    const u = (await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'nuevo.p', nombre: 'Persona Nueva', rol: 'operador', unidades: [hol.id] })).json();
    expect((await c.pedir(J, 'POST', `/api/usuarios/${u.id}/enlace`)).statusCode).toBe(404);
    const viejo = (await c.pedir(G, 'POST', `/api/usuarios/${u.id}/enlace`)).json().url.split('#')[1];
    const e = (await c.pedir(G, 'POST', `/api/usuarios/${u.id}/enlace`)).json();
    const token = e.url.split('#')[1];
    expect((await post('/api/auth/enlace/ver', { token: viejo })).statusCode).toBe(410);
    expect((await post('/api/auth/enlace/ver', { token })).json()).toEqual({ nombre: 'Persona Nueva', usuario: 'nuevo.p' });
    expect((await post('/api/auth/enlace/usar', { token, clave: 'corta' })).statusCode).toBe(400);
    const r = await post('/api/auth/enlace/usar', { token, clave: 'MiClaveNueva1' });
    expect(r.statusCode, r.body).toBe(200);
    expect((await cel({ cookie: galleta(r) }, 'GET', '/api/catalogo')).statusCode).toBe(200); // ya no pide cambiar la clave
    expect((await post('/api/auth/enlace/usar', { token, clave: 'OtraClave123' })).statusCode).toBe(410);
    const t2 = (await c.pedir(G, 'POST', `/api/usuarios/${u.id}/enlace`)).json().url.split('#')[1];
    await app.db.query(`update enlaces_acceso set vence = now() - interval '1 minute' where usado_en is null`);
    expect((await post('/api/auth/enlace/usar', { token: t2, clave: 'OtraClave123' })).statusCode).toBe(410);
  });
  it('PIN: solo en el celular donde se activó; se borra tras 5 fallas y al cambiar la clave', async () => {
    const s = { cookie: galleta(await post('/api/auth/login', { usuario: 'tec.p', clave: CLAVE })) };
    const equipo = { cookie: s.cookie.split('; ')[1] };
    expect((await cel(s, 'PUT', '/api/auth/pin', { pin: '123456' })).statusCode).toBe(400);
    expect((await c.pedir(s, 'PUT', '/api/auth/pin', { pin: '482913' })).statusCode).toBe(400); // computador
    expect((await cel(G, 'PUT', '/api/auth/pin', { pin: '482913' })).statusCode).toBe(403); // Superadministrador
    expect((await cel(s, 'PUT', '/api/auth/pin', { pin: '482913' })).statusCode).toBe(200);
    expect((await cel(equipo, 'GET', '/api/publico/equipo')).json().cuentas).toEqual([{ usuario: 'tec.p', nombre: 'Técnico Prueba', pin: true, huella: false }]);
    expect((await cel({ cookie: '' }, 'GET', '/api/publico/equipo')).json().cuentas).toEqual([]);
    expect((await post('/api/auth/pin/entrar', { usuario: 'tec.p', pin: '482913' })).statusCode).toBe(401); // otro celular
    const r = await post('/api/auth/pin/entrar', { usuario: 'tec.p', pin: '482913' }, equipo);
    expect(r.statusCode, r.body).toBe(200);
    for (let i = 0; i < 4; i++) expect((await post('/api/auth/pin/entrar', { usuario: 'tec.p', pin: '000001' }, equipo)).statusCode).toBe(400);
    expect((await post('/api/auth/pin/entrar', { usuario: 'tec.p', pin: '000001' }, equipo)).json().error).toMatch(/se borró/);
    expect((await post('/api/auth/pin/entrar', { usuario: 'tec.p', pin: '482913' }, equipo)).statusCode).toBe(401);
  });
  it('huella o rostro: registra la llave y entra; rechaza firma, origen o reto repetido', async () => {
    const s = { cookie: galleta(await post('/api/auth/login', { usuario: 'jefe.p', clave: CLAVE })) };
    const equipo = { cookie: s.cookie.split('; ')[1] };
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const cd = (type, challenge, origin = 'https://logbook.prueba') => Buffer.from(JSON.stringify({ type, challenge, origin })).toString('base64url');
    const ad = (n, flags = 5, rp = 'logbook.prueba') => { const b = Buffer.alloc(37); crypto.createHash('sha256').update(rp).digest().copy(b); b[32] = flags; b.writeUInt32BE(n, 33); return b.toString('base64url'); };
    const clavePublica = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    const p = (await post('/api/auth/huella/preparar', {}, s)).json();
    expect(p.rpId).toBe('logbook.prueba');
    expect((await post('/api/auth/huella/crear', { id: 'llave1', clientDataJSON: cd('webauthn.create', p.reto), authenticatorData: ad(0), clavePublica }, s)).statusCode).toBe(200);
    const firmar = async ({ origin, flags = 5, n, mala = false }) => {
      const o = (await post('/api/auth/huella/opciones', { usuario: 'jefe.p' }, equipo)).json();
      expect(o.llaves).toEqual(['llave1']);
      const clientDataJSON = cd('webauthn.get', o.reto, origin), authenticatorData = ad(n, flags);
      const datos = Buffer.concat([Buffer.from(authenticatorData, 'base64url'), crypto.createHash('sha256').update(Buffer.from(clientDataJSON, 'base64url')).digest()]);
      return { id: 'llave1', clientDataJSON, authenticatorData, signature: crypto.sign('sha256', mala ? Buffer.from('x') : datos, privateKey).toString('base64url') };
    };
    const entrar = (b, e = equipo) => post('/api/auth/huella/entrar', b, e);
    const buena = await firmar({ n: 1 });
    expect((await entrar(buena, { cookie: 'logbook_equipo=otroequipootroequipootroequipo12' })).statusCode).toBe(401);
    const ok = await entrar(buena);
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await entrar(buena)).statusCode).toBe(401); // el reto ya se gastó
    expect((await entrar(await firmar({ n: 2, mala: true }))).statusCode).toBe(401);
    expect((await entrar(await firmar({ n: 3, origin: 'https://otro.sitio' }))).statusCode).toBe(401);
    expect((await entrar(await firmar({ n: 4, flags: 1 }))).statusCode).toBe(401); // sin huella ni bloqueo de pantalla
    expect((await entrar(await firmar({ n: 1 }))).statusCode).toBe(401); // contador repetido: llave copiada
    // Al cambiar la contraseña se olvida
    const s2 = { cookie: galleta(ok) };
    expect((await cel(s2, 'PUT', '/api/auth/clave', { actual: CLAVE, nueva: 'OtraClave-2027' })).statusCode).toBe(200);
    expect((await post('/api/auth/huella/opciones', { usuario: 'jefe.p' }, equipo)).statusCode).toBe(400);
  });
});

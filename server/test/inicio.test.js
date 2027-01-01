// Solicitud del 01/01/2027: el Tablero como inicio de mantenimiento (Todos, Míos y Sin tomar; tarjeta con foto y botón). Datos ficticios.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import sharp from 'sharp';
import { iniciar, cliente } from './ayuda.js';
import { accionTarjeta } from '../src/logic/flujo.js';
import { compararUrgencia, juntarHabitaciones, ordenarPorUrgencia, tiempoEnPalabras } from '../src/logic/urgencia.js';

const AHORA = Date.parse('2027-01-01T15:00:00Z');
const en = (h) => new Date(AHORA + h * 3600e3).toISOString();

describe('lógica', () => {
  const r = (id, d = {}) => ({ id, prioridad: 'normal', estado: 'reportado', creado: en(-48), horasObjetivo: 48 + id, unidadId: 1, ubicacionId: id, ubicacionClase: 'area', ...d });
  const espera = (esperaCompromiso, esperaMotivo = 'Repuesto: sifón') => tiempoEnPalabras({ estado: 'en_espera', creado: en(-300), horasObjetivo: 30, esperaMotivo, esperaCompromiso }, AHORA);

  it('el repuesto vencido va en rojo y de primero entre los que esperan', () => {
    expect(espera('2026-12-28')).toEqual({ texto: 'Repuesto: venció 28 dic', resaltar: 'vencido' });
    expect(espera('2027-01-09')).toEqual({ texto: 'Repuesto, 9 ene', resaltar: null });
    expect(espera('2027-01-01').resaltar).toBe(null); // el mismo día todavía no ha vencido
    expect(espera(null).texto).toBe('Espera repuesto');
    expect(espera('2026-12-28', 'Autorización').texto).toBe('En espera: venció 28 dic');
    const l = [r(1, { estado: 'en_espera', esperaCompromiso: '2027-01-09' }), r(2, { estado: 'en_espera' }), r(3, { estado: 'en_espera', esperaCompromiso: '2026-12-28' }), r(4)];
    expect(l.sort((a, b) => compararUrgencia(a, b, AHORA)).map((x) => x.id)).toEqual([4, 3, 1, 2]);
  });
  it('los daños de una misma habitación van seguidos, sin salirse de su urgencia', () => {
    const hab = { ubicacionClase: 'habitacion', ubicacionId: 29 };
    const l = [r(1, hab), r(2), r(3, hab), r(4, { ...hab, unidadId: 2, ubicacionId: 30 }), r(5, { ...hab, prioridad: 'urgente' })];
    expect(juntarHabitaciones(l.slice(0, 4)).map((x) => x.id)).toEqual([1, 3, 2, 4]);
    expect(ordenarPorUrgencia(l, AHORA).map((x) => x.id)).toEqual([5, 1, 3, 2, 4]);
  });
  it('cada tarjeta tiene un solo botón: el que sigue para esa persona', () => {
    const yo = { id: 7, rol: 'operador', permisos: null }, jefe = { id: 8, rol: 'jefe' }, recepcion = { id: 9, rol: 'recepcion' };
    const a = (d, u = yo) => accionTarjeta({ id: 1, estado: 'reportado', responsableId: null, unidadId: 1, ...d }, u);
    expect(a({})).toBe('tomar');
    expect(a({}, jefe)).toBe('tomar'); // Asignar queda en «⋯»
    expect(a({ estado: 'asignado', responsableId: 7 })).toBe('iniciar');
    expect(a({ estado: 'en_espera', responsableId: 7 })).toBe('reanudar');
    expect(a({ estado: 'en_proceso', responsableId: 7 })).toBe('terminar');
    expect(a({ estado: 'en_proceso', responsableId: 5 })).toBe(null); // lo tiene otra persona: va su nombre
    expect(a({ estado: 'en_proceso', responsableId: 5 }, jefe)).toBe(null);
    expect(a({ estado: 'terminado', responsableId: 7 })).toBe(null);
    expect(a({}, recepcion)).toBe(null);
  });
});

let app, c, G, J, O, O2, R, mot, otro, cat;
const lugares = {};
const lista = async (s, q = '') => (await c.pedir(s, 'GET', `/api/reportes?estado=abiertos&limite=500${q}`)).json();
const ids = async (s, q) => (await lista(s, q)).filas.map((x) => x.id);
const reportar = async (s, unidad, d = {}) => {
  const r = await c.pedir(s, 'POST', '/api/reportes', { ubicacionId: lugares[unidad.id], categoriaId: cat, titulo: 'No prende la luz', prioridad: 'normal', fotos: [await c.foto(s)], ...d });
  expect(r.statusCode, r.body).toBe(200);
  return r.json().id;
};
const accion = (s, id, a, b = {}) => c.pedir(s, 'POST', `/api/reportes/${id}/${a}`, b);

beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  mot = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Capri', sigla: 'CAP' })).json();
  otro = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Aladdin', sigla: 'ALD' })).json();
  const catalogo = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  for (const u of [mot, otro]) lugares[u.id] = catalogo.ubicaciones.find((x) => x.unidadId === u.id && x.nombre === 'Lavandería').id;
  cat = catalogo.categorias[1].id;
  J = await c.crearUsuario(G, { usuario: 'jefe.i', nombre: 'Jefe Inicio', rol: 'jefe', unidades: [mot.id, otro.id] });
  O = await c.crearUsuario(G, { usuario: 'tec.i', nombre: 'Técnico Inicio', rol: 'operador', unidades: [mot.id] });
  O2 = await c.crearUsuario(G, { usuario: 'tec.j', nombre: 'Técnico Otro', rol: 'operador', unidades: [mot.id, otro.id] });
  R = await c.crearUsuario(G, { usuario: 'recepcion.i', nombre: 'Persona Recepción', rol: 'recepcion', unidades: [mot.id] });
});
afterAll(async () => { await app?.close(); });

describe('Todos, Míos y Sin tomar', () => {
  it('al tomar uno pasa de «Sin tomar» a «Míos», y los de Míos son los de Mis tareas', async () => {
    const a = await reportar(R, mot), b = await reportar(R, mot);
    expect(await ids(O, '&ver=libres')).toEqual(expect.arrayContaining([a, b]));
    expect(await ids(O, '&ver=mios')).toEqual([]);
    expect((await accion(O, a, 'tomar')).statusCode).toBe(200);
    await accion(O2, b, 'tomar');
    expect(await ids(O, '&ver=mios')).toEqual([a]);
    expect(await ids(O, '&ver=libres')).not.toContain(a);
    expect(await ids(O)).toEqual(expect.arrayContaining([a, b]));
    const mias = (await c.pedir(O, 'GET', '/api/mis-tareas')).json().mias.map((x) => x.id);
    expect(mias).toEqual(await ids(O, '&ver=mios'));
  });
  it('lo terminado por mí queda en Por revisar, con quién debe aprobarlo', async () => {
    const a = await reportar(R, mot);
    await accion(O, a, 'tomar');
    expect((await accion(O, a, 'terminar', { nota: 'Cambié el bombillo', fotos: [await c.foto(O)] })).statusCode).toBe(200);
    const f = (await c.pedir(O, 'GET', '/api/reportes?estado=terminado&ver=mios&limite=500')).json().filas;
    expect(f.map((x) => x.id)).toEqual([a]);
    expect(f[0].revisa).toBe('Persona Recepción');
    expect((await c.pedir(O2, 'GET', '/api/reportes?estado=terminado&ver=mios&limite=500')).json().filas).toHaveLength(0);
  });
  it('cada persona ve solo sus moteles, también al filtrar', async () => {
    const ajeno = await reportar(J, otro);
    expect(await ids(J)).toContain(ajeno);
    for (const q of ['', '&ver=libres', `&unidad=${otro.id}`, `&ver=libres&unidad=${otro.id}`]) expect(await ids(O, q)).not.toContain(ajeno);
    expect((await accion(O, ajeno, 'tomar')).statusCode).toBeGreaterThanOrEqual(403);
  });
  it('el técnico que reportó ve lo que le toca aprobar; los demás de mantenimiento no', async () => {
    const a = await reportar(O2, mot);
    await accion(O, a, 'tomar');
    await accion(O, a, 'terminar', { nota: 'Listo', fotos: [await c.foto(O)] });
    expect((await lista(O2)).arriba.revisar.filas.map((x) => x.id)).toContain(a);
    expect((await lista(J)).arriba.revisar.filas.map((x) => x.id)).not.toContain(a);
  });
});

describe('foto de la tarjeta', () => {
  const ruido = (ancho, alto) => sharp(Buffer.from(Uint8Array.from({ length: ancho * alto * 3 }, (_, i) => (i * 7919 + (i >> 3) * 104729) % 256)), { raw: { width: ancho, height: alto, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();

  it('es cuadrada, pesa 20 KB o menos y solo la ve quien puede ver el pendiente', async () => {
    const original = await ruido(1200, 800);
    expect(original.length).toBeGreaterThan(100 * 1024);
    const foto = (await c.subirFoto(J, original)).json().id;
    const id = await reportar(J, otro, { fotos: [foto] });
    const url = `/api/fotos/${(await c.pedir(J, 'GET', `/api/reportes/${id}`)).json().fotos[0].id}?m=3`;
    const r = await c.pedir(J, 'GET', url);
    expect(r.statusCode).toBe(200);
    expect(r.rawPayload.length).toBeLessThanOrEqual(20 * 1024);
    const m = await sharp(r.rawPayload).metadata();
    expect([m.width, m.height]).toEqual([216, 216]);
    expect((await c.pedir(O, 'GET', url)).statusCode).toBeGreaterThanOrEqual(403);
  });
  it('si no se puede hacer la pequeña, responde que no hay (y va el ícono), nunca la original', async () => {
    const id = await reportar(J, otro); // la foto de prueba no es una imagen de verdad
    const foto = (await c.pedir(J, 'GET', `/api/reportes/${id}`)).json().fotos[0].id;
    expect((await c.pedir(J, 'GET', `/api/fotos/${foto}?m=3`)).statusCode).toBe(404);
    expect((await c.pedir(J, 'GET', `/api/fotos/${foto}`)).statusCode).toBe(200);
  });
});

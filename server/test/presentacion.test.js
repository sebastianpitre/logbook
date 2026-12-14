// Presentación: la unidad de prueba PRU y su usuario quedan aislados de la operación real, en los dos sentidos.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { iniciar, cliente, URL as BD } from './ayuda.js';
import { cargarPresentacion, quitarPresentacion, USUARIO } from '../src/presentacion.js';

let app, dirFotos, c, G, Ge, J, O, P, ald, pru, clave;
const CLAVE_P = 'Presenta-2026';

beforeAll(async () => {
  ({ app, dirFotos } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Aladdin', sigla: 'ALD' })).json();
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['101', '102'] });
  Ge = await c.crearUsuario(G, { usuario: 'gerente.r', nombre: 'Gerente R', rol: 'gerencia' });
  J = await c.crearUsuario(G, { usuario: 'jefe.r', nombre: 'Jefe R', rol: 'jefe', todas: true });
  O = await c.crearUsuario(G, { usuario: 'tecnico.r', nombre: 'Técnico R', rol: 'operador', unidades: [ald.id] });
  await c.pedir(J, 'POST', '/api/repuestos', { nombre: 'Bombillo LED 9 W', unidadMedida: 'und', existencia: 10, unidadId: ald.id, valorUnitario: 2000 });
  const r = await cargarPresentacion({ databaseUrl: BD, dirFotos, clave: CLAVE_P, log: { log: () => {} } });
  clave = r.clave;
  P = await c.entrar(USUARIO, clave);
  pru = (await c.pedir(P, 'GET', '/api/catalogo')).json().unidades[0];
}, 120000);
afterAll(async () => { await app?.close(); });

describe('carga de la presentación', () => {
  it('20 habitaciones dotadas, con historia de mantenimientos, cronograma, repuestos y herramientas', async () => {
    expect(clave).toBe(CLAVE_P);
    expect(pru.sigla).toBe('PRU');
    const cat = (await c.pedir(P, 'GET', '/api/catalogo')).json();
    expect(cat.unidades.map((u) => u.sigla)).toEqual(['PRU']);
    expect(cat.ubicaciones.filter((u) => u.clase === 'habitacion')).toHaveLength(20);
    const act = (await c.pedir(P, 'GET', `/api/activos?unidad=${pru.id}`)).json();
    const filas = act.filas || act;
    expect(filas.length).toBeGreaterThan(300);
    const nombres = new Set(filas.map((a) => a.clase));
    for (const k of ['Aire acondicionado', 'TV', 'Parlante', 'Colchón', 'Grifería', 'Sanitario', 'Cerradura', 'Lavamanos', 'Ducha']) expect(nombres.has(k), k).toBe(true);
    const tv = filas.find((a) => a.clase === 'TV' && a.marca);
    expect(['Samsung', 'LG', 'Hisense']).toContain(tv.marca);
    const tab = (await c.pedir(P, 'GET', '/api/reportes?estado=todos')).json();
    expect((tab.filas || tab).length).toBeGreaterThan(50);
    expect((await c.pedir(P, 'GET', `/api/cronograma?unidad=${pru.id}`)).statusCode).toBe(200);
    const rep = (await c.pedir(P, 'GET', '/api/repuestos')).json();
    expect(rep.length).toBe(8);
    expect(rep.every((x) => x.codigo.startsWith('PRU-REP-'))).toBe(true);
    const her = (await c.pedir(P, 'GET', '/api/herramientas')).json();
    expect((her.filas || her).every((h) => h.codigo.startsWith('PRU-HER-'))).toBe(true);
  });

  it('el usuario de presentación trabaja de punta a punta: reporta y asigna solo a gente de la presentación', async () => {
    const cat = (await c.pedir(P, 'GET', '/api/catalogo')).json();
    const hab = cat.ubicaciones.find((u) => u.nombre === '101');
    const nuevo = await c.pedir(P, 'POST', '/api/reportes', { ubicacionId: hab.id, titulo: 'Prueba en vivo', categoriaId: cat.categorias[0].id, prioridad: 'normal', fotos: [await c.foto(P)] });
    expect(nuevo.statusCode, nuevo.body).toBe(200); // nuevo

    const id = nuevo.json().id;
    expect(nuevo.json().codigo).toMatch(/^PRU-/);
    const resp = (await c.pedir(P, 'GET', `/api/responsables?unidad=${pru.id}`)).json();
    expect(resp.map((x) => x.nombre)).toContain('Carlos Mendoza (prueba)');
    expect(resp.some((x) => ['Jefe R', 'Técnico R', 'Gerente R'].includes(x.nombre))).toBe(false);
    expect((await c.pedir(P, 'POST', `/api/reportes/${id}/asignar`, { responsableId: resp.find((x) => x.nombre === 'Usuario de presentación')?.id ?? resp[0].id })).statusCode).toBe(200);
    // Nadie real puede recibir trabajo de la presentación
    const { rows: [jr] } = await app.db.query(`select id from usuarios where usuario = 'jefe.r'`);
    expect((await c.pedir(P, 'POST', `/api/reportes/${id}/asignar`, { responsableId: jr.id })).statusCode).toBe(400);
    // Un repuesto de la presentación puede llamarse igual que uno real
    expect((await c.pedir(P, 'POST', '/api/repuestos', { nombre: 'Bombillo LED 9 W', unidadMedida: 'und', existencia: 5, unidadId: pru.id })).statusCode).toBe(200);
  });
});

describe('aislamiento: nada de la presentación se ve en la operación real', () => {
  it('gerencia, jefe y técnico no ven la unidad, sus pendientes, activos, avisos, repuestos, herramientas ni clases de prueba', async () => {
    for (const s of [G, Ge, J, O]) {
      const cat = (await c.pedir(s, 'GET', '/api/catalogo')).json();
      expect(cat.unidades.some((u) => u.sigla === 'PRU')).toBe(false);
      expect(cat.ubicaciones.some((u) => u.unidadId === pru.id)).toBe(false);
      expect((cat.clasesActivo || []).some((k) => ['Parlante', 'Grifería'].includes(k.nombre))).toBe(false);
    }
    for (const s of [Ge, J]) {
      const tab = (await c.pedir(s, 'GET', '/api/reportes?estado=todos')).json();
      expect((tab.filas || tab).some((r) => String(r.codigo).startsWith('PRU-'))).toBe(false);
      expect((await c.pedir(s, 'GET', `/api/reportes?estado=todos&unidad=${pru.id}`)).json().filas).toEqual([]);
      const act = (await c.pedir(s, 'GET', '/api/activos')).json();
      expect((act.filas || act).some((a) => String(a.codigo).startsWith('PRU-'))).toBe(false);
      const rep = (await c.pedir(s, 'GET', '/api/repuestos')).json();
      expect(rep.map((x) => x.nombre)).toEqual(['Bombillo LED 9 W']);
      expect(rep[0].codigo.startsWith('REP-')).toBe(true);
      const her = (await c.pedir(s, 'GET', '/api/herramientas')).json();
      expect((her.filas || her).some((h) => h.codigo.startsWith('PRU-'))).toBe(false);
      const av = (await c.pedir(s, 'GET', '/api/notificaciones')).json();
      expect(av.filas.some((n) => n.unidad === 'PRU')).toBe(false);
      const inf = await c.pedir(s, 'GET', '/api/informes');
      expect(inf.body).not.toContain('Motel Presentación');
    }
    const { rows: [e] } = await app.db.query(`select id from equipos where codigo like 'PRU-%' limit 1`);
    expect([403, 404]).toContain((await c.pedir(J, 'GET', `/api/activos/${e.id}`)).statusCode);
  });

  it('el usuario de presentación no aparece en Usuarios ni cuenta para los topes', async () => {
    const lista = (await c.pedir(G, 'GET', '/api/usuarios')).json();
    expect(lista.some((u) => u.usuario === USUARIO || u.usuario.startsWith('pru.'))).toBe(false);
    const roles = (await c.pedir(G, 'GET', '/api/roles')).json();
    expect(roles.find((r) => r.codigo === 'jefe').usuarios).toBe(1);
  });

  it('y él tampoco ve nada real: ni Aladdin, ni sus repuestos, ni su gente', async () => {
    expect((await c.pedir(P, 'GET', `/api/reportes?estado=todos&unidad=${ald.id}`)).json().filas).toEqual([]);
    const act = (await c.pedir(P, 'GET', '/api/activos')).json();
    expect((act.filas || act).every((a) => String(a.codigo).startsWith('PRU-'))).toBe(true);
    const rep = (await c.pedir(P, 'GET', '/api/repuestos')).json();
    expect(rep.every((x) => x.codigo.startsWith('PRU-REP-'))).toBe(true);
    const resp = (await c.pedir(P, 'GET', '/api/responsables')).json();
    expect(resp.some((x) => ['Jefe R', 'Técnico R'].includes(x.nombre))).toBe(false);
    const real = (await c.pedir(J, 'GET', '/api/repuestos')).json()[0];
    expect((await c.pedir(P, 'GET', `/api/repuestos/${real.id}/kardex`)).statusCode).toBe(404);
  });

  it('volver a cargar la deja como nueva y --borrar la quita sin tocar lo real', async () => {
    const antes = (await app.db.query(`select count(*)::int as n from reportes where codigo like 'ALD-%'`)).rows[0].n;
    await cargarPresentacion({ databaseUrl: BD, dirFotos, clave: CLAVE_P, log: { log: () => {} } });
    const { rows: [x] } = await app.db.query(`select count(*)::int as n from reportes where titulo = 'Prueba en vivo'`);
    expect(x.n).toBe(0);
    await quitarPresentacion({ databaseUrl: BD, dirFotos });
    const { rows: [y] } = await app.db.query(`select count(*)::int as n from reportes r join unidades u on u.id = r.unidad_id where u.demostracion`);
    expect(y.n).toBe(0);
    expect((await app.db.query(`select count(*)::int as n from reportes where codigo like 'ALD-%'`)).rows[0].n).toBe(antes);
    expect((await app.db.query(`select count(*)::int as n from repuestos where not demostracion`)).rows[0].n).toBe(1);
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-logbook': '1' }, payload: { usuario: USUARIO, clave: CLAVE_P } });
    expect(r.statusCode).not.toBe(200);
  });
});

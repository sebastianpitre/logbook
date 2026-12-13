// Fase 8 (sección 13, tercera revisión): íconos y caché de archivos, contador de avisos igual a la lista, Mis tareas
// para quien no tiene ese permiso y el Superadministrador fuera de los responsables. Datos de prueba ficticios.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { iniciar, cliente, URL as BD } from './ayuda.js';
import { crearApp } from '../src/app.js';
import { migrar } from '../src/db.js';

let app, c, G, Ge, J, O, R, ald, hol, h101, cat0;

beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Aladdin', sigla: 'ALD' })).json();
  hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Hollywood', sigla: 'HOL' })).json();
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['101'] });
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: hol.id, clase: 'habitacion', nombres: ['201'] });
  const cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  h101 = cat.ubicaciones.find((u) => u.unidadId === ald.id);
  cat0 = cat.categorias[0].id;
  Ge = await c.crearUsuario(G, { usuario: 'gerente.h', nombre: 'Gerente H', rol: 'gerencia' });
  J = await c.crearUsuario(G, { usuario: 'jefe.h', nombre: 'Jefe H', rol: 'jefe', todas: true });
  O = await c.crearUsuario(G, { usuario: 'tecnico.h', nombre: 'Técnico H', rol: 'operador', unidades: [ald.id] });
  R = await c.crearUsuario(G, { usuario: 'recepcion.h', nombre: 'Recepción H', rol: 'recepcion', unidades: [ald.id] });
});
afterAll(async () => { await app?.close(); });

describe('13.1 íconos y caché de archivos', () => {
  let web, a;
  beforeAll(async () => {
    web = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-web-'));
    fs.mkdirSync(path.join(web, 'assets'));
    fs.mkdirSync(path.join(web, 'iconos'));
    fs.writeFileSync(path.join(web, 'index.html'), '<!DOCTYPE html><title>x</title>');
    fs.writeFileSync(path.join(web, 'assets', 'app-abc123.js'), 'console.log(1)');
    fs.writeFileSync(path.join(web, 'iconos', 'icono-192-v2.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.copyFileSync(new URL('../../web/public/favicon.ico', import.meta.url), path.join(web, 'favicon.ico'));
    a = await crearApp({ databaseUrl: BD, logger: false, dirFotos: fs.mkdtempSync(path.join(os.tmpdir(), 'f-')), webDir: web, tareas: false, push: false, dosPasosSuper: false });
  });
  afterAll(async () => { await a?.close(); });

  it('/favicon.ico es una imagen real y los íconos se revalidan; solo /assets/ es inmutable', async () => {
    const f = await a.inject({ url: '/favicon.ico' });
    expect(f.statusCode).toBe(200);
    expect(f.headers['content-type']).toMatch(/icon/);
    expect(f.rawPayload.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0]))).toBe(true);
    expect(f.headers['cache-control']).toBe('no-cache');
    expect((await a.inject({ url: '/iconos/icono-192-v2.png' })).headers['cache-control']).toBe('no-cache');
    expect((await a.inject({ url: '/assets/app-abc123.js' })).headers['cache-control']).toMatch(/immutable/);
  });

  it('un archivo que no existe responde 404 (no la página), una ruta de la app sí devuelve la página', async () => {
    const r = await a.inject({ url: '/iconos/icono-192.png' });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-type']).not.toMatch(/html/);
    const p = await a.inject({ url: '/activos/12' });
    expect(p.statusCode).toBe(200);
    expect(p.headers['content-type']).toMatch(/html/);
  });

  it('manifiesto, página y service worker apuntan a los íconos nuevos y la caché es logbook-v2', () => {
    const raiz = new URL('../../web/', import.meta.url);
    const man = JSON.parse(fs.readFileSync(new URL('public/manifest.webmanifest', raiz)));
    for (const i of man.icons) {
      expect(i.src).toMatch(/-v2\.png$/);
      expect(fs.existsSync(new URL(`public${i.src}`, raiz))).toBe(true);
    }
    expect(man.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    const html = fs.readFileSync(new URL('index.html', raiz), 'utf8');
    expect(html).toContain('/favicon.ico');
    expect(html).toContain('apple-180-v2.png');
    const sw = fs.readFileSync(new URL('public/sw.js', raiz), 'utf8');
    expect(sw).toContain("const CACHE = 'logbook-v2'");
    expect(sw).not.toMatch(/icono-192\.png/);
  });
});

describe('13.4 avisos: la campana y la lista salen de la misma consulta', () => {
  it('«N sin leer» coincide con la lista, con y sin filtros de tipo o unidad', async () => {
    for (const [u, t] of [[ald, 'Fuga'], [ald, 'Aire'], [hol, 'Puerta']]) {
      const ub = (await c.pedir(G, 'GET', '/api/catalogo')).json().ubicaciones.find((x) => x.unidadId === u.id);
      const r = await c.pedir(Ge, 'POST', '/api/reportes', { ubicacionId: ub.id, titulo: `${t} de prueba`, categoriaId: cat0, prioridad: 'muy_urgente', fotos: [await c.foto(Ge)] });
      expect(r.statusCode, r.body).toBe(200);
    }
    const todo = (await c.pedir(J, 'GET', '/api/notificaciones')).json();
    expect(todo.noLeidas).toBeGreaterThan(0);
    expect(todo.noLeidasVista).toBe(todo.noLeidas);
    expect(todo.filas.filter((f) => !f.leida).length).toBe(todo.noLeidas);
    const soloAld = (await c.pedir(J, 'GET', `/api/notificaciones?unidad=${ald.id}`)).json();
    expect(soloAld.noLeidas).toBe(todo.noLeidas);
    expect(soloAld.filas.filter((f) => !f.leida).length).toBe(soloAld.noLeidasVista);
    expect(soloAld.noLeidasVista).toBeLessThan(todo.noLeidas);
    const crono = (await c.pedir(J, 'GET', '/api/notificaciones?grupo=cronograma')).json();
    expect(crono.filas.length).toBe(0);
    expect(crono.noLeidasVista).toBe(0);
    expect(crono.noLeidas).toBe(todo.noLeidas);
    await c.pedir(J, 'POST', '/api/notificaciones/leer', {});
    const leido = (await c.pedir(J, 'GET', '/api/notificaciones?noLeidas=1')).json();
    expect(leido.noLeidas).toBe(0);
    expect(leido.filas.length).toBe(0);
  });
});

describe('13.6 y otros', () => {
  it('Mis tareas responde con la misma forma aunque el rol no tenga ese permiso', async () => {
    const r = (await c.pedir(R, 'GET', '/api/mis-tareas')).json();
    expect(r).toEqual({ mias: [], disponibles: [], porVerificar: [] });
    const o = (await c.pedir(O, 'GET', '/api/mis-tareas')).json();
    expect(Array.isArray(o.disponibles) && Array.isArray(o.porVerificar)).toBe(true);
  });

  it('el Superadministrador no aparece para asignar y, si quedó de responsable, la migración se lo quita', async () => {
    const lista = (await c.pedir(J, 'GET', `/api/responsables?unidad=${ald.id}`)).json();
    expect(lista.some((u) => u.rol === 'superadmin')).toBe(false);
    const rep = (await c.pedir(Ge, 'POST', '/api/reportes', { ubicacionId: h101.id, titulo: 'Lámpara fundida', categoriaId: cat0, prioridad: 'normal', fotos: [await c.foto(Ge)] })).json();
    const { rows: [s] } = await app.db.query("select id from usuarios where rol = 'superadmin' limit 1");
    await app.db.query("update reportes set responsable_id = $1, estado = 'asignado' where id = $2", [s.id, rep.id]);
    const asignar = await c.pedir(J, 'POST', `/api/reportes/${rep.id}/asignar`, { responsableId: s.id });
    expect(asignar.statusCode).toBe(400);
    const pool = new pg.Pool({ connectionString: BD, max: 1 });
    try { await migrar(pool); } finally { await pool.end(); }
    const { rows: [d] } = await app.db.query('select responsable_id, estado from reportes where id = $1', [rep.id]);
    expect(d).toEqual({ responsable_id: null, estado: 'reportado' });
  });
});

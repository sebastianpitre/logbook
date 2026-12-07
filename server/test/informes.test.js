// Informes de gestión y permisos por rol (sobre la demo ficticia, que trae pendientes en todos los estados).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { cargarDemo } from '../src/demo.js';
import { crearApp } from '../src/app.js';
import { URL, H } from './ayuda.js';
import { hoyBogota, sumarDias } from '../src/logic/fechas.js';

let app;
const sesion = {};
const pedir = (k, url) => app.inject({ method: 'GET', url, headers: { ...H, cookie: sesion[k] } });

beforeAll(async () => {
  const c = new pg.Client(URL);
  await c.connect();
  await c.query('drop schema public cascade; create schema public;');
  await c.end();
  const dirFotos = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-demo-'));
  await cargarDemo({ databaseUrl: URL, dirFotos, admin: { usuario: 'gerencia', clave: 'Inicial123' }, log: { log: () => {} } });
  app = await crearApp({ databaseUrl: URL, logger: false, dirFotos, tareas: false, push: false });
  for (const [k, ced] of [['g', 'gerente.demo'], ['j', 'jefe.mantenimiento'], ['op', 'oscar.tecnico'], ['aH', 'admin.hollywood'], ['r', 'recepcion.aladdin']]) {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: ced, clave: 'Demo2026' } });
    expect(r.statusCode, r.body).toBe(200);
    sesion[k] = `logbook_sesion=${r.cookies.find((x) => x.name === 'logbook_sesion').value}`;
  }
});
afterAll(async () => { await app?.close(); });

describe('informes de gestión', () => {
  it('gerencia, jefe y administrador ven informes; operador y recepción no', async () => {
    expect((await pedir('g', '/api/informes')).statusCode).toBe(200);
    expect((await pedir('j', '/api/informes')).statusCode).toBe(200);
    expect((await pedir('aH', '/api/informes')).statusCode).toBe(200);
    expect((await pedir('op', '/api/informes')).statusCode).toBe(403);
    expect((await pedir('r', '/api/informes')).statusCode).toBe(403);
  });
  it('trae todos los bloques del informe', async () => {
    const i = (await pedir('g', `/api/informes?desde=${sumarDias(hoyBogota(), -89)}&hasta=${hoyBogota()}`)).json();
    for (const k of ['resumen', 'abiertosPor', 'serie', 'tiempos', 'cumplimiento', 'vencidos', 'antiguedad', 'retrabajo', 'fueraServicio', 'topUbicaciones', 'categorias', 'operadores', 'costos']) expect(i).toHaveProperty(k);
    expect(i.rango.agrupacion).toBe('semana');
    expect(i.resumen.reportados).toBeGreaterThan(60);
    expect(i.resumen.abiertos).toBeGreaterThan(5);
    expect(i.cumplimiento.pct).toBeGreaterThan(0);
    expect(i.tiempos.solucion.mediana).toBeGreaterThan(0);
    expect(i.topUbicaciones.length).toBeGreaterThan(0);
    expect(i.topUbicaciones[0].n).toBeGreaterThanOrEqual(i.topUbicaciones.at(-1).n);
    expect(i.operadores.length).toBeGreaterThan(0);
    expect(i.fueraServicio.ahora).toBe(2);
    expect(i.costos.total).toBeGreaterThan(0);
  });
  it('el administrador solo ve su motel', async () => {
    const g = (await pedir('g', '/api/informes')).json();
    const a = (await pedir('aH', '/api/informes')).json();
    expect(a.abiertosPor.unidad.map((x) => x.nombre)).toEqual(['Motel Hollywood']);
    expect(a.resumen.abiertos).toBeLessThan(g.resumen.abiertos);
    expect((await pedir('aH', '/api/informes?unidad=1')).statusCode).toBe(403);
  });
  it('filtra por unidad, prioridad y operador', async () => {
    const op = (await pedir('g', '/api/informes')).json().operadoresFiltro[0];
    const f = (await pedir('g', `/api/informes?operador=${op.id}&prioridad=urgente&desde=${sumarDias(hoyBogota(), -89)}`)).json();
    expect(f.operadores.every((o) => o.responsableId === op.id)).toBe(true);
    expect(f.abiertosPor.prioridad.every((p) => p.clave === 'urgente')).toBe(true);
    expect((await pedir('g', '/api/informes?desde=2026-12-01&hasta=2026-01-01')).statusCode).toBe(400);
  });
});

describe('avisos push', () => {
  const post = (k, url, payload) => app.inject({ method: 'POST', url, payload, headers: { ...H, cookie: sesion[k] } });
  it('entrega la clave pública VAPID y guarda la suscripción del dispositivo', async () => {
    const { clave } = (await pedir('op', '/api/push/clave')).json();
    expect(clave).toMatch(/^[A-Za-z0-9_-]{87}$/);
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/prueba-123', keys: { p256dh: 'BPrueba', auth: 'auth' } };
    expect((await post('op', '/api/push/suscribir', sub)).statusCode).toBe(200);
    expect((await post('op', '/api/push/suscribir', sub)).statusCode).toBe(200); // repetir no duplica
    expect((await post('op', '/api/push/suscribir', { ...sub, endpoint: 'http://inseguro.com/x' })).statusCode).toBe(400);
    const { rows } = await app.db.query('select count(*)::int as n from suscripciones_push');
    expect(rows[0].n).toBe(1);
    expect((await post('op', '/api/push/desuscribir', { endpoint: sub.endpoint })).statusCode).toBe(200);
  });
});

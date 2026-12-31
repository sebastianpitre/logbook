// Ayudas para las pruebas de la API (base de datos de prueba que se reinicia en cada archivo).
import pg from 'pg';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { expect } from 'vitest';
import { crearApp } from '../src/app.js';

export const URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/logbook_test';
export const H = { 'x-logbook': '1' };
export const CLAVE = 'Clave.Nueva-2026';

// JPEG mínimo válido para el servidor (con EXIF falso que debe desaparecer al guardarse)
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xe1, 0x00, 0x06, 0x47, 0x50, 0x53, 0x21, 0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x33, 0xff, 0xd9]);

export async function iniciar(opciones = {}) {
  const c = new pg.Client(URL);
  await c.connect();
  await c.query('drop schema public cascade; create schema public;');
  await c.end();
  const dirFotos = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-fotos-'));
  const app = await crearApp({ databaseUrl: URL, logger: process.env.LOGB ? { level: 'error' } : false, admin: { usuario: 'gerencia', clave: 'Inicial123' }, dirFotos, tareas: false, push: false, dosPasosSuper: false, ...opciones });
  return { app, dirFotos };
}

export function cliente(app) {
  const pedir = (s, method, url, payload) => app.inject({ method, url, payload, headers: { ...H, cookie: s?.cookie || '' } });
  async function entrar(usuario, clave) {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario, clave } });
    expect(r.statusCode, r.body).toBe(200);
    const c = r.cookies.find((x) => x.name === 'logbook_sesion');
    return { cookie: `logbook_sesion=${c.value}` };
  }
  /** Entra con la clave inicial y la cambia (obligatorio en el primer ingreso). */
  async function primerIngreso(usuario, clave) {
    const s = await entrar(usuario, clave);
    const r = await pedir(s, 'PUT', '/api/auth/clave', { actual: clave, nueva: CLAVE });
    expect(r.statusCode, r.body).toBe(200);
    return s;
  }
  /** Gerencia crea el usuario y la persona hace su primer ingreso. */
  async function crearUsuario(admin, datos) {
    const r = await pedir(admin, 'POST', '/api/usuarios', datos);
    expect(r.statusCode, r.body).toBe(200);
    const s = await primerIngreso(datos.usuario, r.json().clave);
    s.id = r.json().id;
    return s;
  }
  async function subirFoto(s, contenido = JPEG) {
    const borde = '----logbook' + Math.random().toString(16).slice(2);
    const cuerpo = Buffer.concat([
      Buffer.from(`--${borde}\r\nContent-Disposition: form-data; name="archivo"; filename="f.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
      contenido,
      Buffer.from(`\r\n--${borde}\r\nContent-Disposition: form-data; name="miniatura"; filename="m.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
      contenido,
      Buffer.from(`\r\n--${borde}--\r\n`),
    ]);
    const r = await app.inject({ method: 'POST', url: '/api/fotos', payload: cuerpo, headers: { ...H, cookie: s.cookie, 'content-type': `multipart/form-data; boundary=${borde}` } });
    return r;
  }
  async function foto(s) {
    const r = await subirFoto(s);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().id;
  }
  return { pedir, entrar, primerIngreso, crearUsuario, subirFoto, foto };
}

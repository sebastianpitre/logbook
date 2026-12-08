// Datos de la empresa para los PDF (encabezado controlado): razón social, NIT, dirección de cada motel y logo.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { invalido, prohibido, noEncontrado } from './auth.js';
import { auditar } from './auditoria.js';
import { esJpeg, quitarMetadatos } from './logic/jpeg.js';

const leer = async (db) => (await db.query(`select valor from ajustes where clave = 'empresa'`)).rows[0]?.valor || {};

export function rutasEmpresa(app, { db, dirFotos }) {
  app.get('/api/empresa', async () => {
    const e = await leer(db);
    return { razonSocial: e.razonSocial || '', nombreCorto: e.nombreCorto || '', nit: e.nit || '', direccion: e.direccion || '', telefono: e.telefono || '',
      unidades: e.unidades || {}, tieneLogo: !!e.logo };
  });
  app.put('/api/empresa', { schema: { body: { type: 'object', additionalProperties: false, properties: {
    razonSocial: { type: 'string', maxLength: 150 }, nombreCorto: { type: 'string', maxLength: 40 }, nit: { type: 'string', maxLength: 30 },
    direccion: { type: 'string', maxLength: 200 }, telefono: { type: 'string', maxLength: 40 },
    unidades: { type: 'object', additionalProperties: { type: 'object', additionalProperties: false, properties: { direccion: { type: 'string', maxLength: 200 } } } } } } } }, async (req) => {
    if (req.usuario.rol !== 'superadmin') throw prohibido();
    const actual = await leer(db);
    const t = (v) => (typeof v === 'string' ? v.trim() : v);
    const nuevo = { ...actual, ...Object.fromEntries(Object.entries(req.body).map(([k, v]) => [k, k === 'unidades' ? v : t(v)])) };
    await db.query(`insert into ajustes (clave, valor) values ('empresa', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify(nuevo)]);
    await auditar(db, req, 'empresa_editada', { razonSocial: nuevo.razonSocial, nit: nuevo.nit });
    return { ok: true };
  });
  app.post('/api/empresa/logo', async (req) => {
    if (req.usuario.rol !== 'superadmin') throw prohibido();
    if (!req.isMultipart()) throw invalido('Envíe la imagen.');
    let buf = null;
    for await (const parte of req.parts()) if (parte.type === 'file') buf = await parte.toBuffer();
    if (!buf) throw invalido('Falta la imagen.');
    const png = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (!png && !esJpeg(buf)) throw invalido('El logo debe ser PNG o JPEG.');
    if (buf.length > 2 * 1024 * 1024) throw invalido('El logo pesa más de 2 MB.');
    await fsp.mkdir(path.join(dirFotos, 'empresa'), { recursive: true });
    const archivo = `empresa/logo-${crypto.randomUUID()}.${png ? 'png' : 'jpg'}`;
    await fsp.writeFile(path.join(dirFotos, archivo), png ? buf : quitarMetadatos(buf));
    const actual = await leer(db);
    await db.query(`insert into ajustes (clave, valor) values ('empresa', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify({ ...actual, logo: archivo })]);
    await auditar(db, req, 'empresa_editada', { logo: true });
    return { ok: true };
  });
  app.get('/api/empresa/logo', async (req, reply) => {
    const e = await leer(db);
    if (!e.logo) throw noEncontrado('No hay logo.');
    const abs = path.resolve(dirFotos, e.logo);
    if (!abs.startsWith(path.resolve(dirFotos) + path.sep) || !fs.existsSync(abs)) throw noEncontrado();
    reply.header('Cache-Control', 'private, max-age=300').type(e.logo.endsWith('.png') ? 'image/png' : 'image/jpeg');
    return reply.send(fs.createReadStream(abs));
  });
}

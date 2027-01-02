// §13 Fotos en dos tamaños: en las listas va una versión pequeña y la original solo se descarga al ampliarla.
// La versión pequeña se hace la primera vez que alguien la pide y queda guardada en el disco (se puede borrar: se vuelve a hacer).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { noEncontrado } from './errores.js';

export const DIR_MINIATURAS = 'miniaturas';
// m=1: listas y rejillas. m=2: la foto dentro de una ficha. m=3: el cuadro de la tarjeta del Tablero, de 20 KB como máximo.
// Sin `m`, la original (solo al ampliarla)
const TAMANOS = { 1: { lado: 480, sub: '', calidad: 72 }, 2: { lado: 1000, sub: 'media', calidad: 74 }, 3: { lado: 216, sub: 'tarjeta', calidad: 68, cuadro: true, tope: 20 * 1024 } };
let sharp; // undefined: sin cargar; null: este servidor no la puede usar (se entrega la original)
async function cargarSharp() {
  if (sharp === undefined) {
    try { sharp = (await import('sharp')).default; sharp.cache(false); sharp.concurrency(1); } catch { sharp = null; }
  }
  return sharp;
}
const enCurso = new Map(); // dos pedidos de la misma foto a la vez hacen una sola

async function crear(origen, destino, { lado, calidad, cuadro = false, tope = Infinity }) {
  const s = await cargarSharp();
  if (!s) return false;
  const temporal = `${destino}.${process.pid}.tmp`;
  try {
    await fsp.mkdir(path.dirname(destino), { recursive: true });
    const img = s(origen, { failOn: 'none' }).rotate().resize(lado, lado, cuadro ? { fit: 'cover' } : { fit: 'inside', withoutEnlargement: true });
    let q = calidad, foto = await img.clone().jpeg({ quality: q, mozjpeg: true }).toBuffer();
    while (foto.length > tope && q > 20) { q -= 12; foto = await img.clone().jpeg({ quality: q, mozjpeg: true }).toBuffer(); }
    await fsp.writeFile(temporal, foto);
    await fsp.rename(temporal, destino);
    return true;
  } catch { await fsp.rm(temporal, { force: true }).catch(() => {}); return false; }
}

/** Borra del disco una foto y todas sus versiones pequeñas. */
export async function borrarFoto(dirFotos, rel) {
  const raiz = path.resolve(dirFotos);
  const minis = Object.values(TAMANOS).map((t) => path.join(DIR_MINIATURAS, t.sub, `${rel.replace(/\.[a-z]+$/i, '')}.jpg`));
  for (const x of [rel, ...minis]) {
    const abs = path.resolve(raiz, x);
    if (abs.startsWith(raiz + path.sep)) await fsp.rm(abs, { force: true }).catch(() => {});
  }
}

/** Envía la versión pequeña de una imagen guardada en `dirFotos`; si no se puede hacer, la original (nunca en las tarjetas: ahí va el ícono). */
export async function enviarFoto(reply, dirFotos, rel, m = '1') {
  const tam = TAMANOS[m] || TAMANOS[1];
  const raiz = path.resolve(dirFotos);
  const abs = path.resolve(raiz, rel);
  if (!abs.startsWith(raiz + path.sep) || !fs.existsSync(abs)) throw noEncontrado('El archivo no está en el servidor.');
  const mini = path.join(raiz, DIR_MINIATURAS, tam.sub, `${rel.replace(/\.[a-z]+$/i, '')}.jpg`);
  if (!mini.startsWith(path.join(raiz, DIR_MINIATURAS) + path.sep)) throw noEncontrado('El archivo no está en el servidor.');
  let hay = fs.existsSync(mini);
  if (!hay) {
    if (!enCurso.has(mini)) enCurso.set(mini, crear(abs, mini, tam).finally(() => enCurso.delete(mini)));
    hay = await enCurso.get(mini);
  }
  if (hay) return reply.header('Cache-Control', 'private, max-age=2592000, immutable').type('image/jpeg').send(fs.createReadStream(mini));
  if (tam.tope) throw noEncontrado('La foto pequeña no se pudo hacer.');
  return reply.header('Cache-Control', 'private, max-age=3600').type(/\.png$/i.test(abs) ? 'image/png' : 'image/jpeg').send(fs.createReadStream(abs));
}

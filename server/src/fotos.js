// Fotos: se guardan en disco (volumen de Docker /datos/fotos) y solo se entregan a quien tiene permiso.
// Primero se sube cada foto (queda "suelta", solo la ve quien la subió) y luego se adjunta al pendiente.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { esJpeg, quitarMetadatos } from './logic/jpeg.js';
import { invalido, noEncontrado, exigirUnidad, prohibido } from './auth.js';
import { enviarFoto } from './miniaturas.js';

/** Una foto suelta: se subió, pero no quedó en ningún pendiente, mantenimiento ni rutina. */
const SUELTA = 'reporte_id is null and tarea_activo_id is null and rutina_id is null';
async function borrarArchivos(dirFotos, filas) {
  for (const f of filas) for (const rel of [f.archivo, f.miniatura]) if (rel) await fsp.rm(path.join(dirFotos, rel), { force: true }).catch(() => {});
}

export function rutasFotos(app, { db, dirFotos }) {
  app.post('/api/fotos', { config: { rateLimit: { max: 150, timeWindow: '10 minutes' } } }, async (req) => {
    if (!req.isMultipart()) throw invalido('Envíe la foto como archivo.');
    let principal = null, mini = null;
    for await (const parte of req.parts()) {
      if (parte.type !== 'file') continue;
      const buf = await parte.toBuffer();
      if (parte.fieldname === 'archivo') principal = buf;
      else if (parte.fieldname === 'miniatura') mini = buf;
    }
    if (!principal) throw invalido('Falta la foto.');
    if (!esJpeg(principal) || (mini && !esJpeg(mini))) throw invalido('La foto debe estar en formato JPEG.');
    const hoy = new Date();
    const sub = `${hoy.getUTCFullYear()}/${String(hoy.getUTCMonth() + 1).padStart(2, '0')}`;
    await fsp.mkdir(path.join(dirFotos, sub), { recursive: true });
    const nombre = crypto.randomUUID();
    const archivo = `${sub}/${nombre}.jpg`;
    const limpio = quitarMetadatos(principal);
    await fsp.writeFile(path.join(dirFotos, archivo), limpio);
    let miniatura = null;
    if (mini) { miniatura = `${sub}/${nombre}-m.jpg`; await fsp.writeFile(path.join(dirFotos, miniatura), quitarMetadatos(mini)); }
    const { rows } = await db.query('insert into reporte_fotos (archivo, miniatura, bytes, subido_por) values ($1, $2, $3, $4) returning id',
      [archivo, miniatura, limpio.length, req.usuario.id]);
    return { id: rows[0].id };
  });

  // Descartar un borrador borra también sus fotos: solo las que la persona subió y que no quedaron en ningún reporte
  app.post('/api/fotos/descartar', { schema: { body: { type: 'object', required: ['ids'], additionalProperties: false, properties: { ids: { type: 'array', maxItems: 20, items: { type: 'integer' } } } } } }, async (req) => {
    const { rows } = await db.query(`delete from reporte_fotos where id = any($1) and subido_por = $2 and ${SUELTA} returning archivo, miniatura`, [req.body.ids, req.usuario.id]);
    await borrarArchivos(dirFotos, rows);
    return { borradas: rows.length };
  });

  app.get('/api/fotos/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw noEncontrado();
    const { rows } = await db.query(`select f.*, coalesce(r.unidad_id, t.unidad_id, ru.unidad_id) as unidad_id from reporte_fotos f left join reportes r on r.id = f.reporte_id left join rutinas ru on ru.id = f.rutina_id
      left join tarea_activos ta on ta.id = f.tarea_activo_id left join tareas_programadas t on t.id = ta.tarea_id where f.id = $1`, [id]);
    const f = rows[0];
    if (!f) throw noEncontrado('La foto no existe.');
    if (f.reporte_id == null && f.tarea_activo_id == null && f.rutina_id == null) { if (f.subido_por !== req.usuario.id) throw prohibido(); } else exigirUnidad(req, f.unidad_id);
    // La de la tarjeta del Tablero sale de la pequeña que ya existe: es más rápido que abrir la original
    if (req.query.m === '3') return enviarFoto(reply, dirFotos, f.miniatura && fs.existsSync(path.join(dirFotos, f.miniatura)) ? f.miniatura : f.archivo, '3');
    // Las que se subieron sin versión pequeña la reciben la primera vez que se piden en una lista
    if (req.query.m === '2' || (req.query.m === '1' && !f.miniatura)) return enviarFoto(reply, dirFotos, f.archivo, req.query.m);
    const rel = req.query.m === '1' ? f.miniatura : f.archivo;
    const abs = path.resolve(dirFotos, rel);
    if (!abs.startsWith(path.resolve(dirFotos) + path.sep) || !fs.existsSync(abs)) throw noEncontrado('El archivo de la foto no está en el servidor.');
    reply.header('Cache-Control', 'private, max-age=604800, immutable').type('image/jpeg');
    return reply.send(fs.createReadStream(abs));
  });
}

/** Adjunta fotos subidas por el usuario a un pendiente (o comentario). Falla si alguna no es suya o ya se usó. */
export async function adjuntarFotos(c, { ids, usuarioId, reporteId, tipo, comentarioId = null }) {
  const lista = [...new Set((ids || []).map(Number).filter(Number.isInteger))];
  if (!lista.length) return;
  const { rowCount } = await c.query(
    `update reporte_fotos set reporte_id = $1, tipo = $2, comentario_id = $3
      where id = any($4) and reporte_id is null and tarea_activo_id is null and rutina_id is null and subido_por = $5`, [reporteId, tipo, comentarioId, lista, usuarioId]);
  if (rowCount !== lista.length) throw invalido('Alguna foto no es válida o ya se usó. Tómela de nuevo.');
}

/** Borra las fotos que se subieron pero nunca se adjuntaron. Un borrador dura 7 días en el celular: mientras viva, su foto también. */
export async function limpiarFotosSueltas(db, dirFotos) {
  const { rows } = await db.query(`delete from reporte_fotos where ${SUELTA} and creado < now() - interval '8 days' returning archivo, miniatura`);
  await borrarArchivos(dirFotos, rows);
  return rows.length;
}

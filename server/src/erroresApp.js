// §13 Registro propio de errores de la app: qué falló, en qué pantalla y cuántas veces, sin mandar nada a otra empresa.
// No guarda lo que la persona escribió, ni parámetros de la dirección, ni datos de clientes.
import crypto from 'node:crypto';
import { exigirSuper, invalido } from './auth.js';
import { dispositivo } from './logic/texto.js';
import { SUPERADMIN } from './logic/permisos.js';

const corto = (v, n) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t ? t.slice(0, n) : null; };
/** Quita direcciones completas, números largos (cédulas, teléfonos) y correos del texto del error. */
export const limpiarTexto = (t) => String(t ?? '').replace(/https?:\/\/[^\s)]+/g, (m) => m.replace(/^https?:\/\/[^/]+/, '').replace(/\?[^:)\s]*/, '') || '/')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]').replace(/\b\d{6,}\b/g, '#');
/** /pendiente/123 → /pendiente/#: el mismo error en dos pendientes es uno solo. */
export const limpiarPantalla = (p) => corto(String(p || '').split(/[?#]/)[0].replace(/\d+/g, '#').replace(/\/activo\/[^/]+/, '/activo/#').replace(/\/enlace\/[^/]+/, '/enlace/#'), 120);
// La huella no usa las líneas ni los nombres con hash de los archivos: cambian en cada actualización
const huellaDe = (origen, mensaje, pantalla) => crypto.createHash('sha256').update(`${origen}|${String(mensaje).replace(/[\d#]+/g, '#')}|${pantalla || ''}`).digest('hex').slice(0, 32);

export function crearRegistroErrores({ db, log, notificar }) {
  /** Guarda o suma un error. Nunca lanza: registrar un error no puede causar otro. */
  async function registrar({ origen, mensaje, pila = null, pantalla = null, version = null, usuarioId = null, ua = null }) {
    try {
      const m = corto(limpiarTexto(mensaje), 300) || 'Error sin mensaje';
      const p = limpiarPantalla(pantalla);
      const h = huellaDe(origen, m, p);
      const { rows: [r] } = await db.query(`insert into errores_app (huella, origen, mensaje, pila, pantalla, version, dispositivo, usuario_id) values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (huella) do update set veces = errores_app.veces + 1, ultimo = now(), pila = coalesce(excluded.pila, errores_app.pila), version = coalesce(excluded.version, errores_app.version),
          dispositivo = coalesce(excluded.dispositivo, errores_app.dispositivo), usuario_id = coalesce(excluded.usuario_id, errores_app.usuario_id)
        returning id, veces, (xmax = 0) as nuevo`,
      [h, origen, m, pila ? limpiarTexto(pila).slice(0, 3000) : null, p, corto(version, 40), ua ? dispositivo(ua) : null, usuarioId]);
      // El Superadministrador se entera del primero de cada clase; los repetidos solo suman
      if (r?.nuevo && notificar) {
        const { rows: sa } = await db.query('select id from usuarios where rol = $1 and activo', [SUPERADMIN]);
        if (sa.length) await notificar({ usuarios: sa.map((x) => x.id), tipo: 'error_app', titulo: 'Error nuevo en Logbook', texto: `${m.slice(0, 120)}${p ? ` · en ${p}` : ''}`, enlace: '/configuracion/sistema' }).catch(() => {});
      }
      return r;
    } catch (e) { log?.error?.(e); return null; }
  }
  return { registrar };
}

export function rutasErrores(app, { db, errores }) {
  // Lo envía la app cuando algo se rompe en la pantalla. Con tope: un error en bucle no llena la base.
  app.post('/api/errores', { config: { rateLimit: { max: 20, timeWindow: '10 minutes', keyGenerator: (req) => `err|${req.usuario?.id || req.ip}` } },
    schema: { body: { type: 'object', required: ['mensaje'], additionalProperties: false, properties: {
      mensaje: { type: 'string', maxLength: 1000 }, pila: { type: ['string', 'null'], maxLength: 8000 }, pantalla: { type: ['string', 'null'], maxLength: 300 }, version: { type: ['string', 'null'], maxLength: 60 } } } } },
  async (req) => {
    await errores.registrar({ origen: 'web', ...req.body, usuarioId: req.usuario?.id, ua: req.headers['user-agent'] });
    return { ok: true };
  });

  app.get('/api/errores', async (req) => {
    exigirSuper(req);
    const { rows } = await db.query(`select e.id, e.origen, e.mensaje, e.pila, e.pantalla, e.version, e.dispositivo, e.veces, e.primero, e.ultimo, e.revisado_en as "revisadoEn", u.nombre as usuario
      from errores_app e left join usuarios u on u.id = e.usuario_id order by (e.revisado_en is null or e.revisado_en < e.ultimo) desc, e.ultimo desc limit 200`);
    return rows.map((r) => ({ ...r, pendiente: !r.revisadoEn || new Date(r.revisadoEn) < new Date(r.ultimo) }));
  });
  app.post('/api/errores/:id/revisado', async (req) => {
    exigirSuper(req);
    const { rowCount } = await db.query('update errores_app set revisado_en = now() where id = $1', [Number(req.params.id) || 0]);
    if (!rowCount) throw invalido('Ese error ya no está.');
    return { ok: true };
  });

  // Respaldos: logbook.sh deja aquí el resultado de cada uno y el de la prueba mensual
  app.get('/api/sistema', async (req) => {
    exigirSuper(req);
    const [{ rows: [r] }, { rows: [e] }, { rows: [d] }] = await Promise.all([db.query(`select valor from ajustes where clave = 'respaldos'`),
      db.query('select count(*)::int as n from errores_app where revisado_en is null or revisado_en < ultimo'), db.query('select pg_database_size(current_database()) as b')]);
    return { respaldos: r?.valor || null, erroresPendientes: e.n, bytesBase: Number(d.b), ahora: new Date().toISOString() };
  });
}

/** Avisa al Superadministrador si el respaldo lleva más de 2 días sin hacerse, falló, o la prueba mensual no salió bien. Una vez al día. */
export async function avisarRespaldos(db, notificar, hoy) {
  const { rows: [r] } = await db.query(`select valor from ajustes where clave = 'respaldos'`);
  if (!r) return 0; // el servidor todavía no usa el logbook.sh que lo anota
  const v = r.valor, dias = (f) => (f ? (Date.now() - Date.parse(f)) / 864e5 : Infinity);
  const problema = v.ultimo && !v.ultimo.ok ? `El último respaldo falló: ${v.ultimo.mensaje || 'sin detalle'}` : dias(v.ultimo?.en) > 2 ? 'No se ha hecho respaldo en más de 2 días.'
    : v.prueba && !v.prueba.ok ? `La prueba del respaldo falló: ${v.prueba.mensaje || 'sin detalle'}` : v.prueba && dias(v.prueba.en) > 40 ? 'La prueba mensual del respaldo no se ha hecho.' : null;
  if (!problema || v.avisado === hoy) return 0;
  await db.query(`update ajustes set valor = valor || jsonb_build_object('avisado', $1::text) where clave = 'respaldos'`, [hoy]);
  const { rows: sa } = await db.query('select id from usuarios where rol = $1 and activo', [SUPERADMIN]);
  if (sa.length) await notificar({ usuarios: sa.map((x) => x.id), tipo: 'respaldo', titulo: 'Revise los respaldos de Logbook', texto: problema, enlace: '/configuracion/sistema' });
  return 1;
}

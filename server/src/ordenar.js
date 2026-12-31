// §11.5 y §11.6 Nombres repetidos: une clases y marcas, quita los ceros de las habitaciones y saca las dudas de la serie.
// Nada se borra: la clase que sobra queda inactiva, y cada cambio queda en la hoja de vida del activo y en Auditoría.
import { nombreHabitacion, sinCeros, claveMarca, separarDuda, juntarDudas } from './logic/nombres.js';
import { normalizar } from './logic/importar.js';

const anotar = (c, accion, detalle, usuarioId = null) => c.query('insert into auditoria (usuario_id, accion, detalle) values ($1, $2, $3)', [usuarioId, accion, JSON.stringify(detalle)]);

/**
 * Pasa todo lo de una clase a otra: activos, planes y plantillas. Los campos propios que le falten a la que queda se le
 * agregan, para no perder datos. El código y el QR de los activos no cambian.
 */
export async function unirClases(c, deId, aId, usuarioId = null) {
  const { rows } = await c.query('select * from clases_activo where id = any($1) for update', [[deId, aId]]);
  const de = rows.find((x) => x.id === deId), a = rows.find((x) => x.id === aId);
  if (!de || !a || de.id === a.id) return null;
  const campos = [...(a.campos || [])];
  for (const x of de.campos || []) if (!campos.some((y) => y.clave === x.clave)) campos.push(x);
  await c.query('update clases_activo set campos = $2, vida_util_anos = coalesce(vida_util_anos, $3), activa = true where id = $1', [a.id, JSON.stringify(campos), de.vida_util_anos]);
  await c.query(`insert into activo_historial (equipo_id, tipo, descripcion, datos, usuario_id)
    select id, 'editado', $2, $3, $4 from equipos where clase_id = $1`, [de.id, `Clase: «${de.nombre}» quedó unida a «${a.nombre}»`, JSON.stringify({ de: de.id, a: a.id }), usuarioId]);
  const r = await c.query('update equipos set clase_id = $2, tipo = $3, actualizado = now() where clase_id = $1', [de.id, a.id, a.nombre]);
  await c.query('update planes set clase_id = $2 where clase_id = $1', [de.id, a.id]);
  await c.query('update plantillas set clase_id = $2 where clase_id = $1', [de.id, a.id]);
  await c.query('update clases_activo set activa = false where id = $1', [de.id]);
  await anotar(c, 'clases_unidas', { nombre: de.nombre, a: a.nombre, activos: r.rowCount }, usuarioId);
  return { activos: r.rowCount, de: de.nombre, a: a.nombre };
}

/** El nombre con que se guarda una marca. La primera vez que aparece, queda en la lista tal como se escribió. */
export async function marcaCanonica(c, texto) {
  const t = String(texto ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const clave = claveMarca(t);
  if (!clave) return t || null;
  await c.query('insert into marcas (clave, nombre) values ($1, $2) on conflict (clave) do nothing', [clave, t]);
  const { rows: [m] } = await c.query('select nombre from marcas where clave = $1', [clave]);
  return m.nombre;
}

/** Une una marca con otra: los activos quedan con el nombre nuevo y lo que se escriba como antes también. */
export async function unirMarcas(c, de, a, usuarioId = null) {
  const final = await marcaCanonica(c, a);
  await marcaCanonica(c, de);
  const claves = [claveMarca(de)];
  const { rows: antes } = await c.query('select nombre from marcas where clave = any($1)', [claves]);
  await c.query('update marcas set nombre = $2 where clave = any($1) or nombre = $3', [claves, final, antes[0]?.nombre || de]);
  const r = await c.query('update equipos set marca = $2, actualizado = now() where marca = any($1) and marca <> $2', [[de, antes[0]?.nombre || de], final]);
  await anotar(c, 'marcas_unidas', { nombre: de, a: final, activos: r.rowCount }, usuarioId);
  return { activos: r.rowCount, nombre: final };
}

/** Cambia cómo se escribe una marca en todo el sistema. */
export async function renombrarMarca(c, de, nombre, usuarioId = null) {
  const n = String(nombre).trim().replace(/\s+/g, ' ').slice(0, 60);
  await c.query('insert into marcas (clave, nombre) values ($1, $2) on conflict (clave) do nothing', [claveMarca(n), n]);
  await c.query('update marcas set nombre = $2 where nombre = $1 or clave = $3', [de, n, claveMarca(n)]);
  const r = await c.query('update equipos set marca = $2, actualizado = now() where marca = $1', [de, n]);
  await anotar(c, 'marcas_unidas', { nombre: de, a: n, activos: r.rowCount }, usuarioId);
  return { activos: r.rowCount, nombre: n };
}

/** Habitaciones que se llaman igual salvo por el cero («5» y «05») en el mismo motel: las decide una persona. */
export async function habitacionesRepetidas(db, unidades = null) {
  const { rows } = await db.query(`select ub.id, ub.nombre, ub.unidad_id, ub.activa, (select count(*) from equipos e where e.ubicacion_id = ub.id and e.estado <> 'dado_de_baja')::int as activos
    from ubicaciones ub where ub.clase = 'habitacion' and ($1::int[] is null or ub.unidad_id = any($1)) order by ub.id`, [unidades]);
  const m = new Map();
  for (const r of rows) { const k = `${r.unidad_id}|${nombreHabitacion(r.nombre).toLowerCase()}`; m.set(k, [...(m.get(k) || []), r]); }
  return [...m.values()].filter((l) => l.length > 1 && l.filter((x) => x.activa).length > 1)
    .map((l) => ({ unidadId: l[0].unidad_id, nombres: l.map((x) => ({ id: x.id, nombre: x.nombre, activos: x.activos })) }));
}

/** Pares de la solicitud: [los que sobran, el que queda]. */
const CLASES_REPETIDAS = [[['Teléfono fijo'], 'Teléfono'], [['Cama'], 'Base de cama'], [['Archivador-gavetero', 'Archivador gavetero'], 'Archivador']];
const plano = (x) => normalizar(x).replace(/[^a-z0-9]+/g, ' ').trim();

/** Una sola vez por instalación (queda anotada en `ajustes`). Va dentro de una transacción: o queda todo o nada. */
export async function ordenarNombres(c) {
  const { rows: [ya] } = await c.query(`select 1 from ajustes where clave = 'nombres_ordenados'`);
  if (ya) return null;
  await c.query('begin');
  try {
    const hecho = { clases: 0, habitaciones: 0, marcas: 0, dudas: 0 };
    // 11.5 Clases repetidas (las de la presentación no se tocan)
    const { rows: clases } = await c.query('select id, nombre from clases_activo where not demostracion order by id');
    for (const [sobran, queda] of CLASES_REPETIDAS) {
      const viejas = clases.filter((x) => sobran.some((s) => plano(s) === plano(x.nombre)));
      if (!viejas.length) continue;
      const destino = clases.find((x) => plano(x.nombre) === plano(queda));
      if (!destino) continue;
      for (const v of viejas) if (await unirClases(c, v.id, destino.id)) hecho.clases++;
    }
    // 11.6 Habitaciones: «05» → «5», solo si en ese motel no existe ya la «5»
    const { rows: habs } = await c.query(`select id, unidad_id, nombre from ubicaciones where clase = 'habitacion'`);
    const usados = new Set(habs.map((x) => `${x.unidad_id}|${x.nombre.toLowerCase()}`));
    for (const h of habs) {
      const n = nombreHabitacion(h.nombre);
      if (!n || n === h.nombre || usados.has(`${h.unidad_id}|${n.toLowerCase()}`)) continue;
      usados.add(`${h.unidad_id}|${n.toLowerCase()}`);
      await c.query('update ubicaciones set nombre = $2 where id = $1', [h.id, n]);
      await anotar(c, 'ubicacion_editada', { id: h.id, unidadId: h.unidad_id, antes: h.nombre, nombre: n, automatico: true });
      hecho.habitaciones++;
    }
    // Marcas (la escritura más usada manda), dudas fuera de la serie y nombres de activos con «hab. 01»
    const { rows: eq } = await c.query('select id, nombre, marca, modelo, serie, por_confirmar from equipos order by id');
    const formas = new Map();
    for (const e of eq) {
      e.nuevo = { nombre: sinCeros(e.nombre), por_confirmar: e.por_confirmar };
      const dudas = [];
      for (const [k, t] of [['marca', 'Marca'], ['modelo', 'Modelo'], ['serie', 'Serie']]) { const s = separarDuda(e[k]); e.nuevo[k] = s.valor; if (s.duda) dudas.push([t, s.duda]); }
      if (dudas.length) { e.nuevo.por_confirmar = juntarDudas(e.por_confirmar, dudas); hecho.dudas++; }
      const m = e.nuevo.marca && claveMarca(e.nuevo.marca);
      if (m) { const f = formas.get(m) || new Map(); f.set(e.nuevo.marca, (f.get(e.nuevo.marca) || 0) + 1); formas.set(m, f); }
    }
    for (const [clave, f] of formas) {
      const [nombre] = [...f.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0];
      await c.query('insert into marcas (clave, nombre) values ($1, $2) on conflict (clave) do nothing', [clave, nombre]);
    }
    // La que nombra la solicitud: «Confortfresh» es «ComfortFresh»
    if (formas.has('confortfresh') || formas.has('comfortfresh')) {
      await c.query(`insert into marcas (clave, nombre) values ('confortfresh', 'ComfortFresh'), ('comfortfresh', 'ComfortFresh') on conflict (clave) do update set nombre = excluded.nombre`);
    }
    const { rows: marcas } = await c.query('select clave, nombre from marcas');
    const nombreMarca = new Map(marcas.map((x) => [x.clave, x.nombre]));
    const NOMBRES = { nombre: 'nombre', marca: 'marca', modelo: 'modelo', serie: 'serie', por_confirmar: 'dato por confirmar' };
    for (const e of eq) {
      if (e.nuevo.marca) e.nuevo.marca = nombreMarca.get(claveMarca(e.nuevo.marca)) || e.nuevo.marca;
      const cambios = Object.keys(e.nuevo).filter((k) => (e.nuevo[k] ?? null) !== (e[k] ?? null));
      if (!cambios.length) continue;
      if (cambios.includes('marca')) hecho.marcas++;
      await c.query('update equipos set nombre = $2, marca = $3, modelo = $4, serie = $5, por_confirmar = $6 where id = $1', [e.id, e.nuevo.nombre, e.nuevo.marca, e.nuevo.modelo, e.nuevo.serie, e.nuevo.por_confirmar]);
      await c.query(`insert into activo_historial (equipo_id, tipo, descripcion, datos) values ($1, 'editado', $2, $3)`,
        [e.id, `Nombres ordenados: ${cambios.map((k) => `${NOMBRES[k]} (antes: ${e[k] || 'vacío'})`).join(', ')}`.slice(0, 500), JSON.stringify({ automatico: true, antes: Object.fromEntries(cambios.map((k) => [k, e[k]])) })]);
    }
    await c.query(`insert into ajustes (clave, valor) values ('nombres_ordenados', $1) on conflict (clave) do nothing`, [JSON.stringify({ ...hecho, en: new Date().toISOString() })]);
    if (Object.values(hecho).some(Boolean)) await anotar(c, 'nombres_ordenados', hecho);
    await c.query('commit');
    return hecho;
  } catch (e) { await c.query('rollback'); throw e; }
}

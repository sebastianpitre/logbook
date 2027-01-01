// §4 Aprobar el arreglo: a quién le toca decir si quedó bien, cuándo se le recuerda y cómo se llama.
// Primero a quien reportó; si en 4 horas no responde, a Recepción de turno y al Administrador del motel.
import { PERMISO_SQL, UNIDAD_SQL, quien } from './comun.js';
import { esSuTrabajo } from './logic/flujo.js';
import { cruzarTurnos, enTurnoAhora } from './logic/mejoras.js';
import { tiene } from './logic/permisos.js';
import { HORAS_REVISION, etapaRevision, revisionDesde, tiempoCorto } from './logic/urgencia.js';
import { lugarCorto } from './logic/unidades.js';

export function crearRevision({ db, notificar, alfil = null, leer }) {
  const horaBogota = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(11, 16);

  /** Quien reportó, si puede responder: sigue activo, ve ese motel y no fue quien hizo el trabajo. */
  async function reportante(rep) {
    if (!rep.reportadoPorId || esSuTrabajo(rep, { id: rep.reportadoPorId })) return null;
    const { rows: [u] } = await db.query(`select u.id, u.nombre, u.rol, ${PERMISO_SQL('pendientes.verificar')} as verifica, ${PERMISO_SQL('pendientes.reportar')} as reporta
      from usuarios u where u.id = $2 and u.activo and not u.suspendido and ${UNIDAD_SQL(1)}`, [rep.unidadId, rep.reportadoPorId]);
    return u && (u.verifica || (u.reporta && !tiene(u.rol, 'pendientes.verificar'))) ? { id: u.id, nombre: rep.reportadoPor || u.nombre } : null;
  }

  /**
   * Recepción de turno y el Administrador del motel. Con Alfil conectado, de las cuentas personales de Recepción solo va
   * la que está de turno; una cuenta compartida la usa siempre quien está de turno. Si no hay nadie, quien pueda revisar.
   */
  async function delMotel(unidadId) {
    const { rows } = await db.query(`select u.id, u.nombre, u.rol, u.cedula, u.compartido, rl.nombre as nombre_rol from usuarios u left join roles rl on rl.codigo = u.rol
      where u.activo and not u.suspendido and ${PERMISO_SQL('pendientes.verificar')} and ${UNIDAD_SQL(1)} order by u.rol = 'recepcion' desc, u.nombre`, [unidadId]);
    const admins = rows.filter((u) => u.rol === 'admin');
    let recepcion = rows.filter((u) => u.rol === 'recepcion');
    if (alfil && recepcion.some((u) => !u.compartido)) {
      const turnos = (await alfil.turnos()) || [];
      const ahora = horaBogota();
      const cruce = cruzarTurnos(recepcion, turnos.filter((t) => enTurnoAhora(t, ahora)));
      const deTurno = recepcion.filter((u) => u.compartido || cruce.has(u.id));
      if (deTurno.length) recepcion = deTurno;
    }
    const l = [...recepcion, ...admins];
    return l.length ? l : rows;
  }

  /** Las personas a las que les toca revisar este pendiente. `motel`: caché de delMotel para una lista. */
  async function revisores(rep, motel = delMotel) {
    const r = await reportante(rep);
    if (r && !rep.etapaRevision) return [r];
    const otros = (await motel(rep.unidadId)).filter((u) => !esSuTrabajo(rep, u) && u.id !== r?.id);
    // El rol solo se agrega cuando el nombre no lo dice ya («Recepción Aladdin»)
    return [...(r ? [r] : []), ...otros.map((u) => ({ id: u.id, nombre: u.compartido || u.nombre.includes(u.nombre_rol) ? u.nombre : quien(u.nombre, '', u.nombre_rol) }))];
  }
  const nombres = (l) => {
    const n = l.map((x) => x.nombre);
    if (n.length > 3) return `${n.slice(0, 3).join(', ')} y ${n.length - 3} más`;
    return n.length > 1 ? `${n.slice(0, -1).join(', ')} o ${n.at(-1)}` : n[0] || null;
  };

  /** Escribe en cada terminado de la lista el nombre de quién se espera. */
  async function ponerQuienRevisa(filas) {
    const cache = new Map();
    const motel = (id) => { if (!cache.has(id)) cache.set(id, delMotel(id)); return cache.get(id); };
    for (const r of filas) if (r.estado === 'terminado') r.revisa = nombres(await revisores(r, motel));
    return filas;
  }

  /** «Lavandería: arreglaron la secadora. ¿Quedó bien?» Al tocarlo se abre el pendiente con las fotos y los dos botones. */
  async function preguntar(rep, excepto = null) {
    const l = await revisores(rep);
    const espera = rep.etapaRevision ? `Espera desde hace ${tiempoCorto(Date.now() - revisionDesde(rep))} · ` : '';
    return notificar({ usuarios: l.map((x) => x.id), excepto, reporte: rep, tipo: 'terminado', titulo: `${rep.unidad.toUpperCase()} · ${lugarCorto(rep)}: arreglaron «${rep.titulo}»`,
      texto: `¿Quedó bien? ${espera}${rep.codigo}` });
  }

  /** Al terminar: si quien reportó no puede responder (fue el mismo técnico, ya no está…), va de una vez a Recepción y al Administrador. */
  async function alTerminar(rep, excepto) {
    if (!rep.etapaRevision && !(await reportante(rep))) {
      await db.query('update reportes set etapa_revision = 1 where id = $1', [rep.id]);
      rep.etapaRevision = 1;
    }
    return preguntar(rep, excepto);
  }

  /** A las 4 horas se suman Recepción y el Administrador; a las 12 y 24, recordatorio. Si pasaron varias, va un solo aviso. */
  async function recordar() {
    const { rows } = await db.query(`select id, terminado_en as "terminadoEn", recibido_en as "recibidoEn", etapa_revision as etapa from reportes
      where estado = 'terminado' and etapa_revision < $1 and coalesce(recibido_en, terminado_en) < now() - make_interval(hours => $2)`, [HORAS_REVISION.length, HORAS_REVISION[0]]);
    let n = 0;
    for (const x of rows) {
      const etapa = etapaRevision(x);
      if (etapa <= x.etapa) continue;
      const { rowCount } = await db.query(`update reportes set etapa_revision = $2 where id = $1 and estado = 'terminado' and etapa_revision < $2`, [x.id, etapa]);
      if (!rowCount) continue;
      await preguntar(await leer(db, x.id));
      n++;
    }
    return n;
  }

  return { revisores, ponerQuienRevisa, alTerminar, recordar, nombres };
}

// Tareas programadas dentro del servidor (cada minuto): verificación automática, avisos de vencidos,
// mantenimiento preventivo y limpieza. Un solo servidor: basta con un temporizador.
import { tx } from './db.js';
import { leerAjustes, usuariosDeUnidad } from './comun.js';
import { PENDIENTES } from './logic/constantes.js';
import { hoyBogota } from './logic/fechas.js';
import { limpiarFotosSueltas } from './fotos.js';
import { leerReporte } from './reportes.js';
import { resolverAvisos } from './notificaciones.js';
import { quienConsigue } from './compras.js';

export function crearTareas({ db, eventos, notificar, revision, log, dirFotos, extras = [] }) {
  let corriendo = false;
  let temporizador = null;
  let ultimaLimpieza = 0;

  /** Terminados sin verificar después de N horas (48 por defecto) se verifican solos. Lo que se terminó sin señal cuenta desde que llegó. */
  async function verificarAutomaticos() {
    const { horasVerificacionAuto } = await leerAjustes(db);
    const { rows } = await db.query(`select id from reportes where estado = 'terminado' and coalesce(recibido_en, terminado_en) < now() - make_interval(secs => $1)`, [Math.round(horasVerificacionAuto * 3600)]);
    for (const { id } of rows) {
      const ok = await tx(db, async (c) => {
        const r = await c.query(`update reportes set estado = 'verificado', verificado_en = now(), verificacion_auto = true, actualizado = now()
          where id = $1 and estado = 'terminado' returning id`, [id]);
        if (!r.rowCount) return false;
        await c.query('update bloqueos set hasta = now() where reporte_id = $1 and hasta is null', [id]);
        await c.query(`insert into reporte_historial (reporte_id, accion, de_estado, a_estado, comentario, datos) values ($1, 'verificar', 'terminado', 'verificado', $2, '{"automatico": true}')`,
          [id, `Cierre automático: nadie lo verificó en ${horasVerificacionAuto} h.`]);
        return true;
      });
      if (ok) { const rep = await leerReporte(db, id); eventos.emitir({ tipo: 'reporte', unidadId: rep.unidadId, id }); }
    }
    return rows.length;
  }

  /**
   * Un solo aviso por pendiente vencido, para el jefe de mantenimiento y gerencia. Se mide con tiempo propio:
   * lo que estuvo en espera no cuenta, y mientras está en espera el reloj está pausado.
   */
  async function avisarVencidos() {
    const { rows } = await db.query(
      `update reportes set aviso_vencido_en = now(), escalado_en = case when responsable_id is null then null else escalado_en end
        where estado = any($1) and estado <> 'en_espera' and aviso_vencido_en is null
          and creado + make_interval(secs => horas_objetivo * 3600 + segundos_espera) < now()
        returning id`, [PENDIENTES]);
    for (const { id } of rows) {
      const rep = await leerReporte(db, id);
      // §9.4 Sin responsable: lo avisa el escalamiento de esta misma vuelta, en una sola línea con los dos motivos
      if (rep.responsableId) await notificar({ usuarios: await usuariosDeUnidad(db, rep.unidadId, ['jefe', 'gerencia']), reporte: rep, tipo: 'vencido', motivo: 'Vencido', detalle: rep.responsable });
      eventos.emitir({ tipo: 'reporte', unidadId: rep.unidadId, id });
    }
    return rows.length;
  }

  /**
   * 10.2.2 Escalamiento: un Muy urgente sigue sin responsable después de 1 hora, o cualquier pendiente se venció sin
   * responsable. Avisa a gerencia y al jefe de mantenimiento, y repite cada día mientras siga así.
   */
  async function escalarSinAsignar() {
    const hoy = hoyBogota();
    const { rows } = await db.query(
      `update reportes set escalado_en = $2::date
        where estado = any($1) and responsable_id is null and (escalado_en is null or escalado_en < $2::date)
          and ((prioridad = 'muy_urgente' and creado < now() - interval '1 hour')
            or (estado <> 'en_espera' and creado + make_interval(secs => horas_objetivo * 3600 + segundos_espera) < now()))
        returning id`, [PENDIENTES, hoy]);
    for (const { id } of rows) {
      const rep = await leerReporte(db, id);
      const vencido = rep.estado !== 'en_espera' && new Date(rep.creado).getTime() + (rep.horasObjetivo * 3600 + (rep.segundosEspera || 0)) * 1000 < Date.now();
      const horas = Math.max(1, Math.floor((Date.now() - new Date(rep.creado).getTime()) / 3600e3));
      const hace = horas < 24 ? `hace ${horas} ${horas === 1 ? 'hora' : 'horas'}` : `hace ${Math.floor(horas / 24)} ${Math.floor(horas / 24) === 1 ? 'día' : 'días'}`;
      await notificar({ usuarios: await usuariosDeUnidad(db, rep.unidadId, ['jefe', 'gerencia']), reporte: rep, tipo: 'sin_asignar',
        motivo: vencido ? `Vencido y sin responsable ${hace}` : `Sin responsable ${hace}`, detalle: rep.prioridad === 'muy_urgente' ? 'Muy urgente' : null });
    }
    return rows.length;
  }

  /** 6.3: la fecha de compromiso de una espera pasó y el pendiente sigue en espera. Un aviso por espera. */
  async function avisarCompromisos() {
    const { rows } = await db.query(
      `update reportes set aviso_compromiso_en = now()
        where estado = 'en_espera' and aviso_compromiso_en is null and espera_compromiso is not null
          and espera_compromiso < (now() at time zone 'America/Bogota')::date
        returning id`);
    for (const { id } of rows) {
      const rep = await leerReporte(db, id);
      // §5.7 A quien debe conseguirlo (quien registra las compras) y al Administrador del motel, además del jefe y de quien lo tiene
      const usuarios = [...(await usuariosDeUnidad(db, rep.unidadId, ['jefe', 'gerencia', 'admin'])), ...(await quienConsigue(db, rep.unidadId)), ...(rep.responsableId ? [rep.responsableId] : [])];
      await notificar({ usuarios, reporte: rep, tipo: 'compromiso', motivo: 'Se pasó la fecha de compromiso', detalle: `esperando a ${rep.esperaQuien || 'un tercero'}` });
      eventos.emitir({ tipo: 'reporte', unidadId: rep.unidadId, id });
    }
    return rows.length;
  }

  async function limpiar() {
    if (Date.now() - ultimaLimpieza < 3600e3) return;
    ultimaLimpieza = Date.now();
    await db.query('delete from sesiones where expira < now()');
    await db.query(`delete from notificaciones where creado < now() - interval '120 days'`);
    await limpiarFotosSueltas(db, dirFotos);
  }

  async function ejecutar() {
    if (corriendo) return null;
    corriendo = true;
    const r = {};
    try {
      r.verificados = await verificarAutomaticos();
      r.revisiones = await revision.recordar();
      r.vencidos = await avisarVencidos();
      r.compromisos = await avisarCompromisos();
      r.escalados = await escalarSinAsignar();
      r.avisosResueltos = await resolverAvisos(db);
      for (const t of extras) Object.assign(r, await t());
      await limpiar();
    } catch (e) {
      log?.error?.(e, 'Error en tareas programadas');
    } finally {
      corriendo = false;
    }
    return r;
  }

  return {
    ejecutar,
    iniciar() {
      temporizador = setInterval(ejecutar, 60_000);
      temporizador.unref?.();
      setTimeout(ejecutar, 5_000).unref?.();
    },
    detener() { clearInterval(temporizador); },
  };
}

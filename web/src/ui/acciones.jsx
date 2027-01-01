// Botones y diálogos del flujo de estados (los mismos en el detalle y en Mis tareas).
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useApp, leerLocal, guardarLocal } from '../estado.jsx';
import Icon from './Icon.jsx';
import { CampoFotos, Modal, fotosListas, idsFotos, useAvisos } from './componentes.jsx';
import { Frases, BotonGuardar, vibrar } from './piezas.jsx';
import { useRepuestos } from './costos.jsx';
import { OpcionesUrgencia } from './urgencia.jsx';
import { DialogoTerminar } from './terminar.jsx';
import { ACCIONES, siguienteEstado } from '@logica/flujo.js';
import { PRIORIDAD_FUERA_DE_SERVICIO } from '@logica/constantes.js';
import { hoyBogota, sumarDias } from '@logica/fechas.js';
import { quitarTildes } from '@logica/busqueda.js';
import { cantidadTexto } from '@logica/inventario.js';
import { lugarCorto, tituloAviso } from '@logica/unidades.js';

export const ICONO_ACCION = { asignar: 'persona', tomar: 'mano', iniciar: 'play', esperar: 'pausa', reanudar: 'play', terminar: 'check', verificar: 'doblecheck', reabrir: 'deshacer', anular: 'anular', prioridad: 'bandera', devolver: 'deshacer', deshacer: 'deshacer' };
export const NOMBRE_BOTON = { asignar: 'Asignar', tomar: 'Tomar', iniciar: 'Iniciar', esperar: 'En espera', reanudar: 'Reanudar', terminar: 'Terminar', verificar: 'Verificar', reabrir: 'Reabrir', anular: 'Anular', prioridad: 'Urgencia', devolver: 'Devolver a disponibles' };
/** §6.1 Al revisar lo terminado, dos botones que cualquiera entiende. */
export const nombreBoton = (a, r) => (r.estado === 'terminado' && a === 'verificar' ? 'Quedó bien' : r.estado === 'terminado' && a === 'reabrir' ? 'Sigue dañado' : NOMBRE_BOTON[a]);
const PRINCIPALES = ['terminar', 'verificar', 'iniciar', 'tomar', 'reanudar', 'asignar'];
/** Acciones que se hacen con un toque (sin diálogo). */
export const DIRECTAS = ['tomar', 'iniciar', 'reanudar'];
const HECHO = { tomar: 'ahora es suyo', iniciar: 'en proceso', reanudar: 'reanudado', verificar: 'quedó bien y se cerró' };

export function BotonesAccion({ reporte, acciones, onAccion, grande = false }) {
  const principal = PRINCIPALES.find((a) => acciones.includes(a));
  const orden = [...acciones].sort((a, b) => (a === principal ? -1 : b === principal ? 1 : a === 'anular' ? 1 : b === 'anular' ? -1 : 0));
  return (
    <div className={grande ? 'acciones-grandes' : 'fila envolver'}>
      {orden.map((a) => (
        <button key={a} className={`btn ${grande ? 'btn-grande' : ''} ${a === principal ? 'btn-primario' : ''} ${a === 'anular' ? 'btn-peligro' : ''}`} onClick={() => onAccion(a, reporte)}>
          <Icon n={ICONO_ACCION[a]} />{nombreBoton(a, reporte)}
        </button>
      ))}
    </div>
  );
}

/** Nombre del botón que sigue. Sin responsable, «Iniciar» también lo toma. */
export const nombrePrincipal = (a, r) => (a === 'iniciar' && r.estado === 'reportado' ? 'Tomar e iniciar' : nombreBoton(a, r));

/**
 * Ejecuta una acción: las directas sin preguntar; las demás abren el diálogo. `optimista(reporte)` pinta el cambio al
 * instante (§3.7); si el servidor no lo acepta, `alTerminar` vuelve a cargar lo real.
 * Tomar, Iniciar, Reanudar y Terminar se pueden deshacer durante 10 segundos.
 */
export function useAcciones(alTerminar, optimista = null) {
  const { usuario } = useApp();
  const avisar = useAvisos();
  const [dialogo, setDialogo] = useState(null);
  const ocupado = useRef(new Set());
  const deshacer = async (reporte) => {
    try { const r = await api.post(`/api/reportes/${reporte.id}/deshacer`); avisar(`${lugarCorto(reporte)}: deshecho.`); alTerminar?.(r); return true; } catch (e) { avisar(e.message, 'error'); alTerminar?.(); return false; }
  };
  const ejecutar = async (accion, reporte) => {
    // «Quedó bien» también es de un toque, si se sabe quién lo dice (una cuenta compartida puede pedir el nombre)
    if (DIRECTAS.includes(accion) || (accion === 'verificar' && (!usuario.compartido || usuario.persona))) {
      if (ocupado.current.has(reporte.id)) return;
      ocupado.current.add(reporte.id);
      vibrar();
      const suyo = ['tomar', 'iniciar'].includes(accion) && !reporte.responsableId ? { responsableId: usuario.id, responsable: usuario.nombre } : {};
      optimista?.({ ...reporte, ...suyo, estado: siguienteEstado(accion, reporte.estado) });
      try {
        const r = await api.post(`/api/reportes/${reporte.id}/${accion}`, accion === 'verificar' && usuario.compartido ? { nombre: usuario.persona } : {});
        avisar(`${lugarCorto(reporte)}: ${HECHO[accion]}.`, 'ok', accion === 'verificar' ? {} : { deshacer: () => deshacer(reporte) });
        alTerminar?.(r);
      } catch (e) { avisar(e.message, 'error'); alTerminar?.(); } finally { ocupado.current.delete(reporte.id); }
      return;
    }
    setDialogo({ accion, reporte });
  };
  const Dialogo = dialogo?.accion === 'terminar' ? DialogoTerminar : DialogoAccion;
  const nodo = dialogo && <Dialogo key={`${dialogo.accion}-${dialogo.reporte.id}`} {...dialogo} deshacer={deshacer} onCerrar={() => setDialogo(null)} onListo={(r) => { vibrar(25); setDialogo(null); alTerminar?.(r); }} />;
  return [ejecutar, nodo];
}

/** §17.4 y §5.4 Lo que no es la acción principal, para el menú «⋯». */
export const opcionesAccion = (reporte, acciones, principal, ejecutar) => ['tomar', 'asignar', 'prioridad', 'esperar', 'reanudar', 'terminar', 'verificar', 'reabrir', 'devolver', 'anular'].filter((a) => a !== principal && acciones.includes(a))
  .map((a) => ({ i: ICONO_ACCION[a], t: a === 'esperar' ? 'Poner en espera' : a === 'prioridad' ? 'Cambiar urgencia' : a === 'asignar' && reporte.responsableId ? 'Cambiar responsable' : nombreBoton(a, reporte), peligro: a === 'anular', onClick: () => ejecutar(a, reporte) }));

/** Repuesto que hace falta: se busca en el inventario o se escribe. */
function ElegirRepuesto({ valor, onCambio, unidadId }) {
  const lista = useRepuestos();
  const elegido = valor.repuestoId && lista.find((x) => x.id === valor.repuestoId);
  const q = valor.descripcion.trim();
  const hay = (r) => { const e = r.existencias?.[unidadId]; return e ? e.cantidad - e.reservada : 0; };
  const l = q.length > 1 && !elegido ? lista.filter((r) => r.activo && quitarTildes(`${r.codigo} ${r.nombre} ${r.marca || ''}`).includes(quitarTildes(q))).slice(0, 6) : [];
  return (
    <div className="pila-chica">
      <div className="fila" style={{ alignItems: 'flex-end' }}>
        <label className="campo crece"><span>¿Cuál repuesto?</span>
          {elegido ? <button type="button" className="entrada boton-lugar" onClick={() => onCambio({ ...valor, repuestoId: null, descripcion: '' })}><Icon n="caja" t={18} /><span className="crece cortar">{elegido.nombre}</span><Icon n="cerrar" t={16} /></button>
            : <input className="entrada" value={valor.descripcion} onChange={(e) => onCambio({ ...valor, descripcion: e.target.value })} maxLength={120} placeholder="Ej.: empaque de 1/2 pulgada" autoComplete="off" />}</label>
        <label className="campo" style={{ width: 84 }}><span>Cantidad</span><input className="entrada" type="number" inputMode="decimal" min="0" step="any" value={valor.cantidad} onChange={(e) => onCambio({ ...valor, cantidad: e.target.value })} /></label>
      </div>
      {l.length > 0 && <div className="menu-lista panel" style={{ padding: 0 }}>{l.map((r) => <button key={r.id} type="button" onClick={() => onCambio({ ...valor, repuestoId: r.id, descripcion: r.nombre })}><span className="crece">{r.nombre}<small>{hay(r) > 0 ? `Hay ${cantidadTexto(hay(r))} ${r.unidadMedida} en este motel` : 'No hay en este motel'}</small></span></button>)}</div>}
      {elegido && hay(elegido) > 0 && <p className="peq texto-media">Hay {cantidadTexto(hay(elegido))} {elegido.unidadMedida} en este motel. ¿Seguro que hay que esperarlo?</p>}
    </div>
  );
}

export function DialogoAccion({ accion, reporte, onCerrar, onListo }) {
  const { usuario, catalogo } = useApp();
  const avisar = useAvisos();
  const [enviando, setEnviando] = useState(false);
  const [responsables, setResponsables] = useState([]);
  const [responsableId, setResponsableId] = useState(reporte.responsableId || '');
  const [motivoTipo, setMotivoTipo] = useState('');
  const [texto, setTexto] = useState('');
  const [fotos, setFotos] = useState([]);
  const [prio, setPrio] = useState(reporte.prioridad);
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [proveedores, setProveedores] = useState([]);
  const [quienSel, setQuienSel] = useState('');
  const [quienTexto, setQuienTexto] = useState('');
  const [compromiso, setCompromiso] = useState('');
  // §5.6 En espera por repuesto: cuál y cuántos. Queda pedido en Lista de compras
  const [repuesto, setRepuesto] = useState({ repuestoId: null, descripcion: '', cantidad: 1 });
  const porRepuesto = accion === 'esperar' && /repuesto|material/i.test(motivoTipo);
  const sigueDanado = accion === 'reabrir' && reporte.estado === 'terminado';

  useEffect(() => { if (accion === 'asignar') api.get(`/api/responsables?unidad=${reporte.unidadId}`).then(setResponsables).catch((e) => avisar(e.message, 'error')); }, [accion, reporte.unidadId, avisar]);
  useEffect(() => { if (accion === 'esperar') api.get('/api/proveedores').then((l) => setProveedores(l.filter((p) => p.activo))).catch(() => {}); }, [accion]);
  const hoy = hoyBogota();
  // Bajar la prioridad de una habitación que sigue fuera de servicio pide el motivo (6.1)
  const fueraActiva = reporte.fueraDeServicio && !['verificado', 'anulado'].includes(reporte.estado);
  const pideMotivoPrioridad = accion === 'prioridad' && fueraActiva && prio !== PRIORIDAD_FUERA_DE_SERVICIO;
  const quienListo = quienSel && quienSel !== 'otro' ? true : !!quienTexto.trim();

  const pideNombre = usuario.compartido && ['verificar', 'reabrir'].includes(accion);
  const listo = {
    asignar: !!responsableId,
    esperar: !!motivoTipo && !!compromiso && compromiso >= hoy && (porRepuesto ? (repuesto.repuestoId || repuesto.descripcion.trim().length > 1) && Number(repuesto.cantidad) > 0 : (motivoTipo !== 'Otro' || texto.trim()) && quienListo),
    reabrir: !!texto.trim() && (!sigueDanado || fotosListas(fotos)),
    anular: !!texto.trim(), devolver: !!texto.trim(),
    prioridad: prio !== reporte.prioridad && (!pideMotivoPrioridad || texto.trim().length >= 5),
    verificar: true,
  }[accion] && (!pideNombre || nombre.trim());

  const enviar = async () => {
    setEnviando(true);
    const cuerpo = {};
    if (accion === 'asignar') cuerpo.responsableId = Number(responsableId);
    if (accion === 'esperar') {
      cuerpo.motivo = texto.trim() ? (motivoTipo === 'Otro' ? texto.trim() : `${motivoTipo}: ${texto.trim()}`) : motivoTipo;
      if (porRepuesto) {
        delete cuerpo.motivo;
        cuerpo.repuesto = { ...(repuesto.repuestoId ? { repuestoId: repuesto.repuestoId } : { descripcion: repuesto.descripcion.trim() }), cantidad: Number(repuesto.cantidad) };
      }
      if (quienSel && quienSel !== 'otro') cuerpo.proveedorId = Number(quienSel); else if (quienTexto.trim()) cuerpo.quien = quienTexto.trim();
      cuerpo.compromiso = compromiso;
    }
    if (accion === 'reabrir') { cuerpo.comentario = texto.trim(); if (sigueDanado) cuerpo.fotos = idsFotos(fotos); }
    if (['anular', 'devolver'].includes(accion)) cuerpo.motivo = texto.trim();
    if (accion === 'prioridad') { cuerpo.prioridad = prio; if (texto.trim()) cuerpo.comentario = texto.trim(); }
    if (pideNombre) { cuerpo.nombre = nombre.trim(); guardarLocal('logbook:nombre-reportante', nombre.trim()); }
    try {
      const r = await api.post(`/api/reportes/${reporte.id}/${accion}`, cuerpo);
      if (accion === 'asignar') {
        // 13.6 «Pendiente asignado a Juan», con deshacer (vuelve al responsable anterior, si había)
        const quien = responsables.find((x) => x.id === Number(responsableId))?.nombre?.split(' ')[0] || 'el responsable';
        const antes = reporte.responsableId;
        avisar(`${reporte.codigo} asignado a ${quien}`, 'ok', antes && antes !== Number(responsableId) ? {
          deshacer: () => api.post(`/api/reportes/${reporte.id}/asignar`, { responsableId: antes }).then((x) => { avisar('Asignación deshecha.'); onListo(x); }).catch((e) => avisar(e.message, 'error')),
        } : {});
      } else if (accion === 'prioridad') {
        const antes = reporte.prioridad;
        avisar(`${reporte.codigo}: urgencia cambiada`, 'ok', { deshacer: () => api.post(`/api/reportes/${reporte.id}/prioridad`, { prioridad: antes, comentario: 'Deshecho' }).then(onListo).catch((e) => avisar(e.message, 'error')) });
      } else avisar(accion === 'verificar' ? `${reporte.codigo}: quedó bien y se cerró.` : sigueDanado ? `${reporte.codigo}: vuelve a ${reporte.responsable || 'mantenimiento'}.` : accion === 'devolver' ? `${reporte.codigo}: queda disponible para otra persona.` : porRepuesto ? 'En espera. El repuesto quedó pedido en Lista de compras.' : `${reporte.codigo}: ${ACCIONES[accion].nombre.toLowerCase()} listo.`);
      onListo(r);
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };

  const titulos = {
    asignar: 'Asignar a', esperar: 'Poner en espera', verificar: '¿Quedó bien arreglado?', devolver: 'Devolver a disponibles',
    reabrir: sigueDanado ? 'Sigue dañado' : 'Reabrir pendiente', anular: 'Anular pendiente', prioridad: '¿Qué tan urgente es?',
  };
  const falta = listo ? null : {
    asignar: 'Elija a quién.', reabrir: sigueDanado && !fotos.length ? 'Falta la foto.' : !texto.trim() ? (sigueDanado ? 'Escriba qué sigue dañado.' : 'Escriba por qué.') : sigueDanado && !fotosListas(fotos) ? 'Subiendo la foto…' : 'Escriba su nombre.',
    anular: 'Escriba el motivo.', devolver: 'Escriba el motivo.', prioridad: pideMotivoPrioridad ? 'Escriba el motivo.' : 'Elija otra urgencia.', verificar: 'Escriba su nombre.',
    esperar: !motivoTipo ? 'Elija el motivo.' : porRepuesto && !repuesto.repuestoId && repuesto.descripcion.trim().length < 2 ? 'Diga cuál repuesto.' : !porRepuesto && motivoTipo === 'Otro' && !texto.trim() ? 'Escriba el detalle.' : !porRepuesto && !quienListo ? 'Diga de quién se espera.' : 'Elija la fecha.',
  }[accion];
  const pie = <><button className="btn" onClick={onCerrar}>Cancelar</button>
    <BotonGuardar clase={accion === 'anular' ? 'btn-peligro-solido' : 'btn-primario'} icono={ICONO_ACCION[accion]} enviando={enviando} falta={falta} onClick={enviar}
      texto={accion === 'verificar' ? 'Sí, quedó bien' : sigueDanado ? 'Enviar' : accion === 'esperar' ? 'Poner en espera' : accion === 'prioridad' ? 'Cambiar urgencia' : accion === 'devolver' ? 'Devolver' : NOMBRE_BOTON[accion]} /></>;
  return (
    <Modal titulo={titulos[accion]} descripcion={`${tituloAviso(reporte)} · ${reporte.codigo}`} sucio={fotos.length > 0} onCerrar={onCerrar} pie={pie}>
      {accion === 'asignar' && (
        <div className="pila-chica" role="radiogroup">
          {!responsables.length && <p className="tenue">No hay operadores con acceso a esta unidad.</p>}
          {responsables.map((p) => (
            <label key={p.id} className="interruptor" style={{ padding: '.6rem .8rem' }}>
              <span><strong>{p.nombre}</strong>{p.enTurno && <span className="pill estado-terminado" style={{ marginLeft: '.4rem' }}>De turno</span>}
                <span className="tenue peq" style={{ display: 'block' }}>{p.nombre_rol || (p.rol === 'jefe' ? 'Jefe de mantenimiento' : 'Técnico de mantenimiento')}{p.turno ? ` · ${p.turno.replace(/^De turno · /, '')}` : ''}</span></span>
              <input type="radio" name="responsable" style={{ width: 22, height: 22, accentColor: 'var(--acento)' }} checked={String(responsableId) === String(p.id)} onChange={() => setResponsableId(p.id)} />
            </label>
          ))}
        </div>
      )}
      {accion === 'esperar' && (
        <>
          <div className="chips chips-envueltos" role="radiogroup" aria-label="Motivo">
            {catalogo.motivosEspera.map((m) => <button key={m} className="chip" role="radio" aria-checked={motivoTipo === m} aria-pressed={motivoTipo === m} onClick={() => setMotivoTipo(m)}>{m}</button>)}
          </div>
          {porRepuesto ? <ElegirRepuesto valor={repuesto} onCambio={setRepuesto} unidadId={reporte.unidadId} /> : motivoTipo && (
            <label className="campo"><span>Detalle {motivoTipo === 'Otro' ? '' : '(opcional)'}</span>
              <input className="entrada" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={250} placeholder="Ej.: viene el técnico de la bomba" />
            </label>
          )}
          {motivoTipo && <>
            <div className="campo"><span>{porRepuesto ? '¿Para cuándo llega?' : '¿Para cuándo?'}</span>
              <div className="chips chips-envueltos">
                {[[1, 'Mañana'], [3, 'En 3 días'], [8, 'En 8 días']].map(([n, t]) => <button key={n} type="button" className="chip" aria-pressed={compromiso === sumarDias(hoy, n)} onClick={() => setCompromiso(sumarDias(hoy, n))}>{t}</button>)}
              </div>
              <input className="entrada" type="date" min={hoy} value={compromiso} onChange={(e) => setCompromiso(e.target.value)} aria-label="Fecha de compromiso" />
            </div>
            {proveedores.length > 0 && <label className="campo"><span>{porRepuesto ? 'Proveedor (opcional)' : '¿De quién se espera?'}</span>
              <select className="entrada" value={quienSel} onChange={(e) => setQuienSel(e.target.value)}>
                <option value="">{porRepuesto ? 'Sin proveedor' : 'Elegir…'}</option>
                {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.especialidad ? ` · ${p.especialidad}` : ''}</option>)}
                {!porRepuesto && <option value="otro">Otro (escribir)</option>}
              </select></label>}
            {!porRepuesto && (!proveedores.length || quienSel === 'otro') && (
              <label className="campo"><span>¿Quién?</span><input className="entrada" value={quienTexto} onChange={(e) => setQuienTexto(e.target.value)} maxLength={120} placeholder="Ej.: gerencia, técnico de bombas" /></label>
            )}
            <p className="tenue peq">{porRepuesto ? 'Queda pedido en Lista de compras. Cuando llegue, la tarea vuelve sola a Para hacer.' : 'Mientras espera, el reloj del tiempo objetivo se pausa. Si pasa la fecha, el sistema avisa.'}</p>
          </>}
        </>
      )}
      {accion === 'verificar' && <p className="suave">Confirme que revisó el arreglo. Si no quedó bien, cancele y toque «Sigue dañado».</p>}
      {sigueDanado && <div><strong className="peq">Foto de cómo está ahora</strong><CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={1} /></div>}
      {accion === 'devolver' && <>
        <p className="suave">Queda sin responsable para que lo tome otra persona. El Jefe de mantenimiento recibe el aviso.</p>
        <Frases lista={['Me falta la herramienta', 'Necesita un especialista', 'Termina mi turno', 'Tengo algo más urgente']} elegida={texto} onElegir={setTexto} />
      </>}
      {['reabrir', 'anular', 'devolver'].includes(accion) && (
        <label className="campo"><span>{sigueDanado ? '¿Qué sigue dañado?' : accion === 'reabrir' ? '¿Por qué se reabre?' : accion === 'devolver' ? '¿Por qué lo devuelve?' : 'Motivo de la anulación'}</span>
          <textarea className="entrada" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300}
            placeholder={accion === 'reabrir' ? 'Ej.: sigue goteando' : accion === 'devolver' ? 'O escríbalo aquí' : 'Ej.: duplicado de ALD-0012'} />
          {accion === 'reabrir' && <small>{reporte.responsable ? `Vuelve a ${reporte.responsable}, de primero en su lista.` : 'Vuelve al mismo responsable.'}</small>}
        </label>
      )}
      {accion === 'prioridad' && (
        <>
          <OpcionesUrgencia valor={prio} onCambio={setPrio} nota={(p) => `${p.uso} Tiempo objetivo: ${p.horasObjetivo} h.`} />
          <label className="campo"><span>{pideMotivoPrioridad ? '¿Por qué baja la urgencia si la habitación sigue fuera de servicio?' : 'Comentario (opcional)'}</span>
            <input className="entrada" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300} aria-invalid={pideMotivoPrioridad && texto.trim().length < 5} /></label>
        </>
      )}
      {pideNombre && (
        <label className="campo"><span>Su nombre</span><input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} /><small>Este usuario es compartido.</small></label>
      )}
    </Modal>
  );
}

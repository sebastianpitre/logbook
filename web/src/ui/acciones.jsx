// Botones y diálogos del flujo de estados (los mismos en el detalle y en Mis tareas).
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, leerLocal, guardarLocal } from '../estado.jsx';
import Icon from './Icon.jsx';
import { CampoFotos, Modal, fechaHora, fotosListas, idsFotos, pesos, useAvisos } from './componentes.jsx';
import { ACCIONES, inicioDudoso } from '@logica/flujo.js';
import { PRIORIDAD_FUERA_DE_SERVICIO } from '@logica/constantes.js';
import { hoyBogota } from '@logica/fechas.js';
import { cantidadTexto } from '@logica/inventario.js';
import { tituloAviso } from '@logica/unidades.js';

export const ICONO_ACCION = { asignar: 'persona', tomar: 'mano', iniciar: 'play', esperar: 'pausa', reanudar: 'play', terminar: 'check', verificar: 'doblecheck', reabrir: 'deshacer', anular: 'anular', prioridad: 'bandera' };
export const NOMBRE_BOTON = { asignar: 'Asignar', tomar: 'Tomar', iniciar: 'Iniciar', esperar: 'En espera', reanudar: 'Reanudar', terminar: 'Terminar', verificar: 'Verificar', reabrir: 'Reabrir', anular: 'Anular', prioridad: 'Prioridad' };
/** §6.1 Al revisar lo terminado, dos botones que cualquiera entiende. */
export const nombreBoton = (a, r) => (r.estado === 'terminado' && a === 'verificar' ? 'Quedó bien' : r.estado === 'terminado' && a === 'reabrir' ? 'Sigue dañado' : NOMBRE_BOTON[a]);
const PRINCIPALES = ['terminar', 'verificar', 'iniciar', 'tomar', 'reanudar', 'asignar'];
/** Acciones que se hacen con un toque (sin diálogo). */
export const DIRECTAS = ['tomar', 'iniciar', 'reanudar'];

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

/** Ejecuta una acción: las directas sin preguntar; las demás abren el diálogo. */
export function useAcciones(alTerminar) {
  const avisar = useAvisos();
  const [dialogo, setDialogo] = useState(null);
  const ejecutar = async (accion, reporte) => {
    if (DIRECTAS.includes(accion)) {
      try {
        const r = await api.post(`/api/reportes/${reporte.id}/${accion}`, {});
        avisar(`${reporte.codigo}: ${accion === 'tomar' ? 'ahora es suyo' : accion === 'iniciar' ? 'en proceso' : 'reanudado'}.`);
        alTerminar?.(r);
      } catch (e) { avisar(e.message, 'error'); }
      return;
    }
    setDialogo({ accion, reporte });
  };
  const nodo = dialogo && <DialogoAccion {...dialogo} onCerrar={() => setDialogo(null)} onListo={(r) => { setDialogo(null); alTerminar?.(r); }} />;
  return [ejecutar, nodo];
}

// 12.8.4 Repuestos del inventario: se buscan con su existencia disponible en la unidad; lo que no está en el inventario
// se registra como «Material comprado aparte», con descripción y valor. Sin señal, solo se puede lo comprado aparte.
let repuestosCache = null;
function useRepuestos() {
  const [l, setL] = useState(repuestosCache || []);
  useEffect(() => {
    api.get('/api/repuestos').then((x) => { repuestosCache = x; setL(x); }).catch(() => {});
  }, []);
  return l;
}

export function Materiales({ lista, setLista, unidadId = null, conActivo = false }) {
  const repuestos = useRepuestos();
  const [buscando, setBuscando] = useState(false);
  const [q, setQ] = useState('');
  const disponible = (r) => { const e = unidadId ? r.existencias?.[unidadId] : null; return e ? e.cantidad - e.reservada : 0; };
  const cambiar = (i, k, v) => setLista(lista.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const encontrados = repuestos.filter((r) => r.activo && (!q.trim() || `${r.codigo} ${r.nombre} ${r.marca || ''}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((x, y) => disponible(y) - disponible(x)).slice(0, 30);
  const agregar = (r) => { setLista([...lista, { descripcion: r.nombre, cantidad: 1, valorUnitario: r.valorUnitario, repuestoId: r.id, instalado: false }]); setBuscando(false); setQ(''); };
  return (
    <div className="pila-chica">
      {lista.map((m, i) => {
        const rep = m.repuestoId && repuestos.find((x) => x.id === m.repuestoId);
        return (
          <div key={i} className="linea-material">
            {m.repuestoId ? (
              <div className="crece"><strong>{m.descripcion}</strong><span className="tenue mini" style={{ display: 'block' }}>Del inventario{rep ? ` · ${rep.codigo} · disponibles ${cantidadTexto(disponible(rep))} ${rep.unidadMedida}` : ''} · {pesos(m.valorUnitario)} c/u</span>
                {conActivo && <label className="casilla-check mini"><input type="checkbox" checked={!!m.instalado} onChange={(e) => cambiar(i, 'instalado', e.target.checked)} />Queda instalado como parte del activo</label>}</div>
            ) : (
              <input className="entrada crece" placeholder="Material comprado aparte" value={m.descripcion} onChange={(e) => cambiar(i, 'descripcion', e.target.value)} aria-label="Material comprado aparte" />
            )}
            <input className="entrada" style={{ width: 76 }} type="number" inputMode="decimal" min="0" step="any" placeholder="Cant." value={m.cantidad} onChange={(e) => cambiar(i, 'cantidad', e.target.value)} aria-label="Cantidad" />
            {!m.repuestoId && <input className="entrada" style={{ width: 110 }} type="number" inputMode="numeric" min="0" step="any" placeholder="Valor c/u" value={m.valorUnitario} onChange={(e) => cambiar(i, 'valorUnitario', e.target.value)} aria-label="Valor unitario" />}
            <button className="btn btn-icono btn-fantasma" onClick={() => setLista(lista.filter((_, j) => j !== i))} aria-label="Quitar"><Icon n="cerrar" /></button>
          </div>
        );
      })}
      {buscando && (
        <div className="buscador-repuestos">
          <input className="entrada" type="search" autoFocus placeholder="Buscar repuesto por nombre o código" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul>{encontrados.map((r) => {
            const d = disponible(r);
            return <li key={r.id}><button type="button" onClick={() => agregar(r)} disabled={d <= 0}><span className="crece"><strong>{r.nombre}</strong> <span className="tenue mini">{r.codigo}</span></span>
              <span className={d > 0 ? 'peq' : 'peq texto-alta'}>{d > 0 ? `${cantidadTexto(d)} ${r.unidadMedida}` : 'Agotado'}</span></button></li>;
          })}{!encontrados.length && <li className="tenue peq" style={{ padding: '.5rem' }}>No hay repuestos con ese nombre: regístrelo como comprado aparte.</li>}</ul>
        </div>
      )}
      <div className="fila envolver">
        {repuestos.length > 0 && <button type="button" className="btn btn-chico" onClick={() => setBuscando(!buscando)}><Icon n="caja" t={16} />Agregar repuesto</button>}
        <button type="button" className="btn btn-chico" onClick={() => setLista([...lista, { descripcion: '', cantidad: 1, valorUnitario: '', repuestoId: null }])}><Icon n="mas" t={16} />Material comprado aparte</button>
      </div>
    </div>
  );
}
export const totalMateriales = (l) => l.reduce((s, m) => s + (Number(m.cantidad) || 0) * (Number(m.valorUnitario) || 0), 0);
export const materialesValidos = (l) => l.filter((m) => String(m.descripcion || '').trim() && Number(m.cantidad) > 0)
  .map((m) => ({ descripcion: String(m.descripcion).trim(), cantidad: Number(m.cantidad), valorUnitario: Number(m.valorUnitario) || 0, ...(m.repuestoId ? { repuestoId: m.repuestoId, instalado: !!m.instalado } : {}) }));
/** Lo que se envía al servidor desde el bloque de costos. */
export const cuerpoCostos = (c) => ({ materiales: materialesValidos(c.materiales), contratista: c.contratista.trim() || null, costoContratista: Number(c.costoContratista) || 0,
  costoManoObra: Number(c.costoManoObra) || 0 });

/** Bloque de costos: materiales, mano de obra propia y contratista externo (en el cierre o después). */
export function CamposCostos({ costos, setCostos, reporte = null, sinMateriales = false }) {
  return (
    <div className="pila-chica">
      {!sinMateriales && <Materiales lista={costos.materiales} setLista={(materiales) => setCostos({ ...costos, materiales })} unidadId={reporte?.unidadId} conActivo={!!reporte?.equipoId} />}
      <div className="rejilla-campos" style={{ marginTop: '.5rem' }}>
        <label className="campo"><span>Mano de obra propia</span><input className="entrada" type="number" inputMode="numeric" min="0" value={costos.costoManoObra ?? ''} onChange={(e) => setCostos({ ...costos, costoManoObra: e.target.value })} placeholder="0" /></label>
        <label className="campo"><span>Contratista externo</span><input className="entrada" value={costos.contratista} onChange={(e) => setCostos({ ...costos, contratista: e.target.value })} placeholder="Nombre (opcional)" /></label>
        <label className="campo"><span>Valor del contratista</span><input className="entrada" type="number" inputMode="numeric" min="0" value={costos.costoContratista} onChange={(e) => setCostos({ ...costos, costoContratista: e.target.value })} placeholder="0" /></label>
      </div>
      <p className="peq suave">Total: <strong>{pesos((sinMateriales ? 0 : totalMateriales(costos.materiales)) + (Number(costos.costoContratista) || 0) + (Number(costos.costoManoObra) || 0))}</strong></p>
    </div>
  );
}

/** «14:30» de hoy en Bogotá; si todavía no ha llegado esa hora, fue ayer (turnos de noche). */
function horaABogota(h) {
  if (!/^\d{2}:\d{2}$/.test(h)) return null;
  const d = new Date(`${hoyBogota()}T${h}:00-05:00`);
  return d > new Date() ? new Date(d.getTime() - 864e5) : d;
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
  const [verCostos, setVerCostos] = useState(false);
  const [costos, setCostos] = useState({ materiales: [], contratista: '', costoContratista: '', costoManoObra: '' });
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [proveedores, setProveedores] = useState([]);
  const [quienSel, setQuienSel] = useState('');
  const [quienTexto, setQuienTexto] = useState('');
  const [compromiso, setCompromiso] = useState('');
  // §6.3 y §6.4 Al terminar: a qué hora empezó (si inició hace menos de 5 minutos) y si se usaron repuestos
  const [dudoso] = useState(() => accion === 'terminar' && inicioDudoso(reporte));
  const [inicio, setInicio] = useState(null);
  const [horaInicio, setHoraInicio] = useState('');
  const [uso, setUso] = useState(null);
  const sigueDanado = accion === 'reabrir' && reporte.estado === 'terminado';
  const inicioEn = inicio == null ? null : inicio === 'otra' ? horaABogota(horaInicio) : new Date(Date.now() - inicio * 60000);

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
    esperar: !!motivoTipo && (motivoTipo !== 'Otro' || texto.trim()) && quienListo && !!compromiso && compromiso >= hoy,
    terminar: texto.trim() && fotosListas(fotos) && (!dudoso || inicioEn) && uso !== null && (!uso || materialesValidos(costos.materiales).length > 0),
    reabrir: sigueDanado ? fotosListas(fotos) : !!texto.trim(),
    anular: !!texto.trim(),
    prioridad: prio !== reporte.prioridad && (!pideMotivoPrioridad || texto.trim().length >= 5),
    verificar: true,
  }[accion] && (!pideNombre || nombre.trim());

  const enviar = async () => {
    setEnviando(true);
    const cuerpo = {};
    if (accion === 'asignar') cuerpo.responsableId = Number(responsableId);
    if (accion === 'esperar') {
      cuerpo.motivo = texto.trim() ? (motivoTipo === 'Otro' ? texto.trim() : `${motivoTipo}: ${texto.trim()}`) : motivoTipo;
      if (quienSel && quienSel !== 'otro') cuerpo.proveedorId = Number(quienSel); else cuerpo.quien = quienTexto.trim();
      cuerpo.compromiso = compromiso;
    }
    if (accion === 'terminar') {
      cuerpo.nota = texto.trim(); cuerpo.fotos = idsFotos(fotos);
      cuerpo.usoRepuestos = uso;
      if (inicioEn) cuerpo.inicioEn = inicioEn.toISOString();
      if (uso || verCostos) Object.assign(cuerpo, cuerpoCostos(uso ? costos : { ...costos, materiales: [] }));
    }
    if (accion === 'reabrir') { if (texto.trim()) cuerpo.comentario = texto.trim(); if (sigueDanado) cuerpo.fotos = idsFotos(fotos); }
    if (accion === 'anular') cuerpo.motivo = texto.trim();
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
        avisar(`${reporte.codigo}: prioridad cambiada`, 'ok', { deshacer: () => api.post(`/api/reportes/${reporte.id}/prioridad`, { prioridad: antes, comentario: 'Deshecho' }).then(onListo).catch((e) => avisar(e.message, 'error')) });
      } else avisar(accion === 'verificar' ? `${reporte.codigo}: quedó bien y se cerró.` : sigueDanado ? `${reporte.codigo}: vuelve a mantenimiento.` : `${reporte.codigo}: ${ACCIONES[accion].nombre.toLowerCase()} listo.`);
      onListo(r);
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };

  const titulos = {
    asignar: 'Asignar a', esperar: 'Poner en espera', terminar: 'Terminar trabajo', verificar: '¿Quedó bien arreglado?',
    reabrir: sigueDanado ? 'Sigue dañado' : 'Reabrir pendiente', anular: 'Anular pendiente', prioridad: 'Cambiar prioridad',
  };
  return (
    <Modal titulo={titulos[accion]} descripcion={`${tituloAviso(reporte)} · ${reporte.codigo}`} sucio={fotos.length > 0} onCerrar={onCerrar}
      pie={<>
        <button className="btn" onClick={onCerrar}>Cancelar</button>
        <button className={`btn ${accion === 'anular' ? 'btn-peligro-solido' : 'btn-primario'}`} disabled={!listo || enviando} onClick={enviar}>
          <Icon n={ICONO_ACCION[accion]} />{enviando ? 'Guardando…' : accion === 'verificar' ? 'Sí, quedó bien' : sigueDanado ? 'Enviar' : NOMBRE_BOTON[accion]}
        </button>
      </>}>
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
          <div className="chips envolver" style={{ flexWrap: 'wrap' }}>
            {catalogo.motivosEspera.map((m) => <button key={m} className="chip" aria-pressed={motivoTipo === m} onClick={() => setMotivoTipo(m)}>{m}</button>)}
          </div>
          <label className="campo"><span>Detalle {motivoTipo === 'Otro' ? '' : '(opcional)'}</span>
            <input className="entrada" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={250} placeholder="Ej.: pedir empaque de 1/2 pulgada" />
          </label>
          <div className="rejilla-campos">
            <label className="campo"><span>¿De quién se espera?</span>
              <select className="entrada" value={quienSel} onChange={(e) => setQuienSel(e.target.value)}>
                <option value="">{proveedores.length ? 'Elegir proveedor…' : 'Escribir abajo'}</option>
                {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.especialidad ? ` · ${p.especialidad}` : ''}</option>)}
                {proveedores.length > 0 && <option value="otro">Otro (escribir)</option>}
              </select>
            </label>
            <label className="campo"><span>Fecha de compromiso</span>
              <input className="entrada" type="date" min={hoy} value={compromiso} onChange={(e) => setCompromiso(e.target.value)} />
            </label>
          </div>
          {(!quienSel || quienSel === 'otro') && (
            <label className="campo"><span>{proveedores.length ? 'Otro: ¿quién?' : '¿Quién?'}</span>
              <input className="entrada" value={quienTexto} onChange={(e) => setQuienTexto(e.target.value)} maxLength={120} placeholder="Ej.: gerencia, almacén, técnico de bombas" />
            </label>
          )}
          <p className="tenue peq">Mientras esté en espera, el reloj del tiempo objetivo se pausa. Si pasa la fecha de compromiso, el sistema avisa.</p>
        </>
      )}
      {accion === 'terminar' && (
        <>
          <div><strong className="peq">Foto del trabajo terminado</strong><CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={1} etiqueta="Tomar foto del arreglo" /></div>
          <label className="campo"><span>¿Qué se hizo?</span>
            <textarea className="entrada" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000} placeholder="Ej.: cambié el empaque de la llave" />
          </label>
          {dudoso && (
            <div className="campo"><span>¿A qué hora empezó?</span>
              <div className="opciones-grandes" role="radiogroup" aria-label="¿A qué hora empezó?">
                {[[15, 'Hace 15 min'], [30, 'Hace 30 min'], [60, 'Hace 1 hora'], ['otra', 'Otra hora']].map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={inicio === k} onClick={() => setInicio(k)}>{t}</button>)}
              </div>
              {inicio === 'otra' && <input className="entrada" type="time" value={horaInicio} onChange={(e) => setHoraInicio(e.target.value)} aria-label="Hora de inicio" />}
              <small>{inicio === 'otra' && horaInicio ? `Empezó el ${fechaHora(inicioEn)}.` : reporte.iniciadoEn ? 'Se marcó «Iniciar» hace muy poco: así el tiempo de trabajo queda bien.' : 'Nadie marcó «Iniciar»: así el tiempo de trabajo queda bien.'}</small>
            </div>
          )}
          <div className="campo"><span>¿Se usaron repuestos?</span>
            <div className="opciones-grandes dos" role="radiogroup" aria-label="¿Se usaron repuestos?">
              <button type="button" role="radio" aria-checked={uso === false} onClick={() => setUso(false)}>No</button>
              <button type="button" role="radio" aria-checked={uso === true} onClick={() => setUso(true)}>Sí</button>
            </div></div>
          {uso === true ? <CamposCostos costos={costos} setCostos={setCostos} reporte={reporte} /> : verCostos ? <CamposCostos costos={costos} setCostos={setCostos} reporte={reporte} sinMateriales /> : (
            <button className="btn btn-fantasma btn-chico" onClick={() => setVerCostos(true)}><Icon n="dinero" t={16} />Agregar mano de obra o contratista (opcional)</button>
          )}
        </>
      )}
      {accion === 'verificar' && <p className="suave">Confirme que revisó el arreglo. Si no quedó bien, cancele y toque «Sigue dañado».</p>}
      {sigueDanado && <div><strong className="peq">Foto de cómo está ahora</strong><CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={1} etiqueta="Tomar foto" /></div>}
      {(accion === 'reabrir' || accion === 'anular') && (
        <label className="campo"><span>{sigueDanado ? '¿Qué pasa? (opcional)' : accion === 'reabrir' ? '¿Por qué se reabre?' : 'Motivo de la anulación'}</span>
          <textarea className="entrada" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300}
            placeholder={accion === 'reabrir' ? 'Ej.: sigue goteando' : 'Ej.: duplicado de ALD-0012'} />
          {accion === 'reabrir' && <small>Vuelve al mismo responsable.</small>}
        </label>
      )}
      {accion === 'prioridad' && (
        <>
          <div className="prioridades">
            {catalogo.prioridades.map((p) => <button key={p.codigo} aria-pressed={prio === p.codigo} onClick={() => setPrio(p.codigo)} style={{ '--pc': p.color }}><strong>{p.nombre}</strong><small>{p.horasObjetivo} h</small></button>)}
          </div>
          <label className="campo"><span>{pideMotivoPrioridad ? '¿Por qué baja la prioridad si la habitación sigue fuera de servicio?' : 'Comentario (opcional)'}</span>
            <input className="entrada" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300} aria-invalid={pideMotivoPrioridad && texto.trim().length < 5} /></label>
        </>
      )}
      {pideNombre && (
        <label className="campo"><span>Su nombre</span><input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} /><small>Este usuario es compartido.</small></label>
      )}
    </Modal>
  );
}

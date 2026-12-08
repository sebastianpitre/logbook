// Ejecución de una tarea programada, activo por activo: avance, lista por ubicación, búsqueda o QR, registro de
// actividades, mediciones, fotos y materiales (también sin señal), pendientes, terminar, verificar y certificados.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, esSinConexion } from '../api.js';
import { useApp, useEvento, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoFotos, Cargando, Galeria, Modal, Vacio, fechaHora, idsFotos, normalizar, pesos, useAvisos } from '../ui/componentes.jsx';
import { Avance, PillTarea, cuandoTexto } from '../ui/cronograma.jsx';
import { lugarActivo } from '../ui/activos.jsx';
import { guardarEnCola, listarCola } from '../ui/cola.js';
import { comprimirFoto } from '../ui/fotos.js';
import { MOTIVOS_NO_REALIZADO, NOMBRE_RESULTADO, NOMBRE_RESPUESTA, RESPUESTAS_ACTIVIDAD, validarRegistro } from '@logica/cronograma.js';
import { formatoFecha, hoyBogota } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

const ICONO_RESULTADO = { realizado: 'check', observacion: 'alerta', no_realizado: 'cerrar' };

export default function Tarea() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { usuario, enLinea, puede } = useApp();
  const avisar = useAvisos();
  const [t, setT] = useState(() => leerLocal(`logbook:tarea:${id}`, null));
  const [error, setError] = useState('');
  const [buscar, setBuscar] = useState('');
  const [abierto, setAbierto] = useState(null);
  const [dialogo, setDialogo] = useState(null);
  const [enCola, setEnCola] = useState(new Set());
  const cargar = useCallback(() => api.get(`/api/tareas/${id}`).then((d) => { setT(d); setError(''); guardarLocal(`logbook:tarea:${id}`, d); })
    .catch((e) => { if (!esSinConexion(e)) setError(e.message); }), [id]);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || (e.tipo === 'cronograma' && (!e.id || e.id === Number(id))), cargar);
  const leerCola = useCallback(() => listarCola().then((l) => setEnCola(new Set(l.filter((x) => x.tipo === 'cronograma' && x.url?.startsWith(`/api/tareas/${id}/`)).map((x) => Number(x.url.split('/').pop()))))), [id]);
  useEffect(() => { leerCola(); window.addEventListener('logbook:cola', leerCola); return () => window.removeEventListener('logbook:cola', leerCola); }, [leerCola]);
  // Desde el QR de un activo: abre directo su registro
  useEffect(() => {
    const a = Number(params.get('activo'));
    if (a && t?.activos?.some((x) => x.id === a)) { setAbierto(a); setParams({}, { replace: true }); }
  }, [params, t, setParams]);

  const grupos = useMemo(() => {
    if (!t) return [];
    const q = normalizar(buscar);
    const l = t.activos.filter((a) => !q || normalizar(`${a.codigo} ${a.nombre} ${a.ubicacion || ''} ${a.serie || ''}`).includes(q));
    const m = new Map();
    for (const a of l) { const k = lugarActivo(a); m.set(k, [...(m.get(k) || []), a]); }
    return [...m.entries()];
  }, [t, buscar]);

  if (error) return <><Cabecera titulo="Tarea" volver="/cronograma" /><div className="contenido"><div className="panel"><Vacio icono="alerta" titulo="No se pudo abrir" texto={error} /></div></div></>;
  if (!t) return <><Cabecera titulo="Tarea" volver="/cronograma" /><Cargando /></>;
  const marcados = t.activos.filter((a) => a.registro || enCola.has(a.id)).length;
  const faltan = t.total - marcados;
  const activo = t.activos.find((a) => a.id === abierto);
  const externo = t.responsableTipo === 'externo' || t.plan.requiereCertificado;
  const accion = async (ruta, cuerpo = {}, ok = 'Listo.') => {
    try { const r = await api.post(`/api/tareas/${t.id}/${ruta}`, cuerpo); avisar(typeof ok === 'function' ? ok(r) : ok); setDialogo(null); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };

  return (
    <>
      <Cabecera titulo={t.codigo} sub={t.unidad} volver="/cronograma" />
      <div className="contenido estrecho">
        <section className="panel panel-cuerpo pila">
          <h2 style={{ fontSize: '1.2rem' }}>{t.nombre}</h2>
          <div className="fila envolver"><PillTarea estado={t.estadoVisible} />{t.plan.formatoCodigo && <span className="pill"><Icon n="documento" t={12} />{t.plan.formatoCodigo}</span>}
            {t.reprogramacionDe && <Link className="pill" to={`/cronograma/tarea/${t.reprogramacionDe}`}><Icon n="repetir" t={12} />Reprogramación</Link>}</div>
          <div className="datos">
            <div><span>Fecha</span><strong>{formatoFecha(t.fecha)}{t.duracionDias > 1 ? ` al ${formatoFecha(t.fechaLimite)}` : ''}</strong></div>
            <div><span>Responsable</span><strong>{t.responsable || 'Mantenimiento'}</strong></div>
            <div><span>Estado</span><strong>{cuandoTexto(t)}</strong></div>
            {t.costo > 0 && <div><span>Materiales</span><strong>{pesos(t.costo)}</strong></div>}
          </div>
          {t.fecha !== t.fechaOriginal && <p className="peq suave"><Icon n="calendario" t={13} style={{ verticalAlign: '-2px' }} /> Se movió del {formatoFecha(t.fechaOriginal)}: {t.motivoCambio}</p>}
          <div className="pila-chica">
            <div className="fila-entre"><strong>{marcados} de {t.total} activos</strong><span className="tenue peq">{t.total ? Math.round((100 * marcados) / t.total) : 0} %</span></div>
            <Avance marcados={marcados} total={t.total} grande />
          </div>
          {!enLinea && <div className="banda alerta"><Icon n="sinsenal" />Sin señal: lo que marque se guarda en el celular y se envía solo.</div>}
          {t.nota && <p className="peq suave">{t.nota}</p>}
          {t.reprogramaciones?.length > 0 && <div className="banda info"><Icon n="repetir" /><span>Los no realizados pasaron a {t.reprogramaciones.map((r, i) => <span key={r.id}>{i ? ', ' : ''}<Link to={`/cronograma/tarea/${r.id}`}>{r.codigo}</Link></span>)}.</span></div>}
        </section>

        <div className="acciones-grandes">
          {t.puede.terminar && <button className="btn btn-grande btn-primario" disabled={faltan > 0 || enCola.size > 0} onClick={() => setDialogo('terminar')}><Icon n="check" />{faltan > 0 ? `Faltan ${faltan}` : 'Terminar'}</button>}
          {t.puede.verificar && <button className="btn btn-grande btn-primario" onClick={() => accion('verificar', {}, 'Tarea verificada.')}><Icon n="doblecheck" />Verificar</button>}
          {t.puede.mover && <button className="btn btn-grande" onClick={() => setDialogo('mover')}><Icon n="calendario" />Mover fecha</button>}
          {t.puede.reabrir && <button className="btn btn-grande" onClick={() => setDialogo('reabrir')}><Icon n="deshacer" />Reabrir</button>}
          {t.marcados > 0 && puede('formatosPdf') && <button className="btn btn-grande" onClick={() => setDialogo('pdf')}><Icon n="imprimir" />Formatos PDF</button>}
          {'BarcodeDetector' in window && t.puede.marcar && <button className="btn btn-grande" onClick={() => setDialogo('qr')}><Icon n="qr" />Escanear QR</button>}
        </div>

        {(externo || t.documentos.length > 0) && (
          <section className="panel">
            <div className="panel-cab"><div><h2>Informe o certificado</h2>{externo && <p>{t.responsableTipo === 'externo' ? 'El proveedor externo' : 'Este formato'} debe adjuntar su informe o certificado (PDF o foto) para terminar.</p>}</div>
              {t.puede.marcar && <button className="btn btn-chico" onClick={() => setDialogo('certificado')}><Icon n="mas" t={15} />Adjuntar</button>}</div>
            {t.documentos.length > 0 && <ul className="lista-simple panel-cuerpo">{t.documentos.map((d) => <li key={d.id}><Icon n="documento" /><a className="crece" href={`/api/tarea-documentos/${d.id}`} target="_blank" rel="noreferrer">{d.nombre}</a><span className="tenue peq">{formatoFecha(d.creado)}</span></li>)}</ul>}
          </section>
        )}

        <section className="panel">
          <div className="panel-cab"><input className="entrada crece" type="search" placeholder="Buscar por código, habitación o serie" value={buscar} onChange={(e) => setBuscar(e.target.value)} /></div>
          {!t.activos.length ? <Vacio icono="activo" titulo="Sin activos" texto="Este plan no tiene activos de ese tipo en la unidad." /> : grupos.map(([lugar, l]) => (
            <div key={lugar}>
              <div className="grupo-ubicacion">{lugar}</div>
              {l.map((a) => {
                const r = a.registro;
                const cola = enCola.has(a.id);
                return (
                  <button key={a.id} className="activo-tarea" onClick={() => setAbierto(a.id)}>
                    <span className={`marca ${cola ? 'cola' : r?.resultado || ''}`}><Icon n={cola ? 'nube' : r ? ICONO_RESULTADO[r.resultado] : 'mas'} t={16} /></span>
                    <span style={{ minWidth: 0 }}><span className="codigo-activo peq">{a.codigo}</span><strong className="cortar" style={{ display: 'block' }}>{a.nombre}</strong>
                      <span className="tenue peq">{cola ? 'Guardado sin señal: se enviará solo' : r ? `${NOMBRE_RESULTADO[r.resultado]}${r.motivo ? `: ${r.motivo}` : ''} · ${r.usuario || ''}` : 'Pendiente'}</span></span>
                    {r?.reporteId ? <span className="pill estado-reabierto">Pendiente</span> : <Icon n="der" t={18} />}
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      </div>
      {activo && <RegistroActivo t={t} a={activo} onCerrar={() => setAbierto(null)} onListo={() => { setAbierto(null); cargar(); leerCola(); }} usuario={usuario} />}
      {dialogo === 'terminar' && (
        <Terminar t={t} onCerrar={() => setDialogo(null)} onTerminar={(cuerpo) => accion('terminar', cuerpo, (r) => (r.pendientes ? `Tarea terminada. ${plural(r.pendientes, 'activo pasó', 'activos pasaron')} a reprogramación (${r.reprogramacion.codigo}).` : 'Tarea terminada: falta que jefe o gerencia la verifique.'))} />
      )}
      {dialogo === 'pdf' && (
        <Modal titulo="Formatos para entes de control" descripcion="PDF con encabezado controlado, firmas en blanco y QR de verificación." onCerrar={() => setDialogo(null)} pie={<button className="btn" onClick={() => setDialogo(null)}>Cerrar</button>}>
          <div className="pila-chica">
            <a className="btn btn-grande" href={`/api/tareas/${t.id}/pdf`} target="_blank" rel="noreferrer"><Icon n="tabla" />Registro consolidado (todos los activos, una firma)</a>
            <a className="btn" href={`/api/tareas/${t.id}/pdf?tipo=activos`} target="_blank" rel="noreferrer"><Icon n="documento" />Un registro por activo</a>
            <a className="btn" href={`/api/tareas/${t.id}/pdf?tipo=activos&fotos=1`} target="_blank" rel="noreferrer"><Icon n="camara" />Un registro por activo, con fotos</a>
          </div>
        </Modal>
      )}
      {dialogo === 'mover' && <MoverFecha t={t} onCerrar={() => setDialogo(null)} onMover={(c) => accion('mover', c, 'Fecha movida. Quedó en Auditoría.')} />}
      {dialogo === 'reabrir' && <ConMotivo titulo="Reabrir la tarea" onCerrar={() => setDialogo(null)} onAceptar={(motivo) => accion('reabrir', { motivo }, 'Tarea reabierta.')} />}
      {dialogo === 'certificado' && <Certificado t={t} onCerrar={() => setDialogo(null)} onListo={() => { setDialogo(null); cargar(); }} />}
      {dialogo === 'qr' && <EscanerQR onCerrar={() => setDialogo(null)} onCodigo={(c) => {
        const a = t.activos.find((x) => x.codigo.toUpperCase() === c.toUpperCase());
        if (a) { setDialogo(null); setAbierto(a.id); } else avisar(`El activo ${c} no está en esta tarea.`, 'error');
      }} />}
    </>
  );
}

/** Registro de lo hecho en un activo: actividades Sí / No / No aplica, mediciones, resultado, fotos, materiales y observaciones. */
function RegistroActivo({ t, a, onCerrar, onListo, usuario }) {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const r0 = a.registro;
  const plan = t.plan;
  const [d, setD] = useState(() => ({ resultado: r0?.resultado || '', motivo: r0?.motivo || '', actividades: r0?.actividades || {}, mediciones: r0?.mediciones || {}, datos: r0?.datos || {},
    materiales: (r0?.materiales || []).map((m) => ({ ...m })), observaciones: r0?.observaciones || '', estadoFinal: r0?.estadoFinal || '' }));
  const [fotosAntes, setFotosAntes] = useState([]);
  const [fotosDespues, setFotosDespues] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [pendiente, setPendiente] = useState(false);
  const editable = t.puede.marcar;
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const todoSi = () => set('actividades', Object.fromEntries(plan.actividades.map((x) => [x.clave, 'si'])));
  const nAntes = fotosAntes.length + (r0?.fotosAntes?.length || 0), nDespues = fotosDespues.length + (r0?.fotosDespues?.length || 0);
  const error = d.resultado ? validarRegistro(d, plan, { fotosAntes: nAntes, fotosDespues: nDespues }) : 'Elija el resultado.';
  const procesando = [...fotosAntes, ...fotosDespues].some((f) => ['procesando', 'subiendo'].includes(f.estado));
  const guardar = async () => {
    setEnviando(true);
    const cuerpo = { resultado: d.resultado, motivo: d.resultado === 'no_realizado' ? d.motivo.trim() : null, actividades: d.actividades, mediciones: d.mediciones, datos: d.datos,
      materiales: d.materiales.filter((m) => String(m.descripcion || '').trim() && Number(m.cantidad) > 0).map((m) => ({ descripcion: m.descripcion.trim(), cantidad: Number(m.cantidad), valorUnitario: Number(m.valorUnitario) || 0 })),
      observaciones: d.observaciones.trim() || null, estadoFinal: d.estadoFinal || null, ...(usuario.compartido ? { nombre: usuario.persona } : {}) };
    const url = `/api/tareas/${t.id}/activos/${a.id}`;
    const sinSenal = !navigator.onLine || [...fotosAntes, ...fotosDespues].some((f) => f.estado === 'sin-senal');
    try {
      if (sinSenal) throw Object.assign(new Error('sin señal'), { offline: true });
      await api.put(url, { ...cuerpo, fotosAntes: idsFotos(fotosAntes), fotosDespues: idsFotos(fotosDespues) });
      avisar(`${a.codigo}: ${NOMBRE_RESULTADO[d.resultado].toLowerCase()}.`);
      onListo();
    } catch (e) {
      if (e.offline || esSinConexion(e)) {
        const fotos = [...fotosAntes.map((f) => ({ ...f, grupo: 'antes' })), ...fotosDespues.map((f) => ({ ...f, grupo: 'despues' }))]
          .map((f) => ({ id: f.estado === 'listo' ? f.id : null, archivo: f.archivo, miniatura: f.miniatura, grupo: f.grupo }));
        await guardarEnCola({ tipo: 'cronograma', url, datos: { ...cuerpo, capturadoEn: new Date().toISOString() }, fotos, etiqueta: `${a.codigo} · ${t.codigo}` });
        avisar('Sin señal: quedó guardado en el celular y se enviará solo.');
        onListo();
      } else { avisar(e.message, 'error'); setEnviando(false); }
    }
  };
  const total = d.materiales.reduce((s, m) => s + (Number(m.cantidad) || 0) * (Number(m.valorUnitario) || 0), 0);
  return (
    <Modal ancho titulo={a.codigo} descripcion={`${a.nombre} · ${lugarActivo(a)}${a.serie ? ` · serie ${a.serie}` : ''}`} onCerrar={onCerrar}
      pie={editable ? <>
        {r0 && r0.resultado !== 'realizado' && !r0.reporteId && <button className="btn" style={{ marginRight: 'auto' }} onClick={() => setPendiente(true)}><Icon n="camara" />Crear pendiente</button>}
        <button className="btn" onClick={onCerrar}>Cancelar</button>
        <button className="btn btn-primario" disabled={!!error || enviando || procesando} onClick={guardar} title={error || ''}>{enviando ? 'Guardando…' : 'Guardar'}</button>
      </> : <button className="btn" onClick={onCerrar}>Cerrar</button>}>
      <div className="fila envolver"><Link className="btn btn-chico btn-fantasma" to={`/activos/${a.id}`}><Icon n="activo" t={15} />Hoja de vida</Link>
        {r0 && <span className="tenue peq">Registrado {fechaHora(r0.registradoEn)}{r0.usuario ? ` por ${r0.usuario}` : ''}</span>}
        {r0?.reporteId && <Link className="pill estado-reabierto" to={`/pendiente/${r0.reporteId}`}>Ver pendiente</Link>}</div>
      <div className="campo"><span>Resultado</span>
        <div className="chips envolver" style={{ flexWrap: 'wrap' }}>
          {['realizado', 'observacion', 'no_realizado'].map((x) => <button key={x} className="chip" aria-pressed={d.resultado === x} disabled={!editable} onClick={() => set('resultado', x)}><Icon n={ICONO_RESULTADO[x]} t={14} />{NOMBRE_RESULTADO[x]}</button>)}
        </div></div>
      {d.resultado === 'no_realizado' ? (
        <div className="campo"><span>¿Por qué no se realizó?</span>
          <div className="chips envolver" style={{ flexWrap: 'wrap' }}>{MOTIVOS_NO_REALIZADO.map((m) => <button key={m} className="chip" aria-pressed={d.motivo === m} disabled={!editable} onClick={() => set('motivo', m === 'Otro' ? '' : m)}>{m}</button>)}</div>
          <input className="entrada" value={d.motivo} onChange={(e) => set('motivo', e.target.value)} maxLength={300} placeholder="Motivo" disabled={!editable} />
          <small>Pasa solo a una tarea de reprogramación al terminar.</small></div>
      ) : (
        <>
          {plan.actividades.length > 0 && (
            <div className="campo"><span className="fila-entre">Actividades {editable && <button className="btn btn-chico btn-fantasma" onClick={todoSi}><Icon n="doblecheck" t={14} />Todo «Sí»</button>}</span>
              {plan.actividades.map((x) => (
                <div key={x.clave} className="actividad"><span>{x.texto}</span>
                  <div className="segmentado">{RESPUESTAS_ACTIVIDAD.map((v) => <button key={v} aria-pressed={d.actividades[x.clave] === v} disabled={!editable} onClick={() => set('actividades', { ...d.actividades, [x.clave]: v })}>{NOMBRE_RESPUESTA[v]}</button>)}</div>
                </div>
              ))}</div>
          )}
          {plan.mediciones.length > 0 && (
            <div className="rejilla-campos">{plan.mediciones.map((m) => (
              <label key={m.clave} className="campo"><span>{m.nombre}{m.unidad ? ` (${m.unidad})` : ''}{m.obligatoria ? ' *' : ''}</span>
                <input className="entrada" inputMode="decimal" value={d.mediciones[m.clave] ?? ''} onChange={(e) => set('mediciones', { ...d.mediciones, [m.clave]: e.target.value })} disabled={!editable} /></label>
            ))}</div>
          )}
          {plan.campos?.length > 0 && (
            <div className="rejilla-campos">{plan.campos.map((c) => (
              <label key={c.clave} className="campo"><span>{c.nombre}</span>
                {c.tipo === 'lista' ? <select className="entrada" value={d.datos[c.clave] ?? ''} onChange={(e) => set('datos', { ...d.datos, [c.clave]: e.target.value })} disabled={!editable}><option value="">—</option>{c.opciones.map((o) => <option key={o}>{o}</option>)}</select>
                  : <input className="entrada" type={c.tipo === 'fecha' ? 'date' : c.tipo === 'numero' ? 'number' : 'text'} value={d.datos[c.clave] ?? ''} onChange={(e) => set('datos', { ...d.datos, [c.clave]: e.target.value })} disabled={!editable} />}
              </label>
            ))}</div>
          )}
          {plan.fotos !== 'no' && (
            <div className="rejilla-campos">
              <div className="campo"><span>Foto antes{plan.fotos === 'obligatorias' ? ' *' : ''}</span>{r0?.fotosAntes?.length > 0 && <Galeria ids={r0.fotosAntes} />}{editable && <CampoFotos fotos={fotosAntes} setFotos={setFotosAntes} max={2} min={0} etiqueta="Foto antes" />}</div>
              <div className="campo"><span>Foto después{plan.fotos === 'obligatorias' ? ' *' : ''}</span>{r0?.fotosDespues?.length > 0 && <Galeria ids={r0.fotosDespues} />}{editable && <CampoFotos fotos={fotosDespues} setFotos={setFotosDespues} max={2} min={0} etiqueta="Foto después" />}</div>
            </div>
          )}
          <div className="campo"><span>Materiales usados</span>
            {d.materiales.map((m, i) => (
              <div key={i} className="fila">
                <input className="entrada crece" placeholder="Material" value={m.descripcion} onChange={(e) => set('materiales', d.materiales.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))} disabled={!editable} />
                <input className="entrada" style={{ width: 64 }} type="number" min="0" step="any" placeholder="Cant." value={m.cantidad} onChange={(e) => set('materiales', d.materiales.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))} disabled={!editable} />
                <input className="entrada" style={{ width: 100 }} type="number" min="0" placeholder="Valor c/u" value={m.valorUnitario} onChange={(e) => set('materiales', d.materiales.map((x, j) => (j === i ? { ...x, valorUnitario: e.target.value } : x)))} disabled={!editable} />
                {editable && <button className="btn btn-icono btn-fantasma" onClick={() => set('materiales', d.materiales.filter((_, j) => j !== i))} aria-label="Quitar"><Icon n="cerrar" /></button>}
              </div>
            ))}
            {editable && <button className="btn btn-chico" onClick={() => set('materiales', [...d.materiales, { descripcion: '', cantidad: 1, valorUnitario: '' }])}><Icon n="mas" t={15} />Agregar material</button>}
            {total > 0 && <small>Total: {pesos(total)}</small>}
          </div>
          <div className="rejilla-campos">
            <label className="campo"><span>Estado final del equipo</span><select className="entrada" value={d.estadoFinal} onChange={(e) => set('estadoFinal', e.target.value)} disabled={!editable}>
              <option value="">Según el resultado</option><option value="operativo">Operativo</option><option value="observacion">Operativo con observación</option><option value="fuera_de_servicio">Fuera de servicio</option></select></label>
          </div>
        </>
      )}
      <label className="campo"><span>Observaciones{d.resultado === 'observacion' ? ' *' : ''}</span><textarea className="entrada" rows={2} value={d.observaciones} onChange={(e) => set('observaciones', e.target.value)} maxLength={1000} disabled={!editable} /></label>
      {editable && error && d.resultado && <p className="peq texto-media">{error}</p>}
      {pendiente && <CrearPendiente t={t} a={a} onCerrar={() => setPendiente(false)} onListo={(rep) => { setPendiente(false); avisar(`Pendiente ${rep.codigo} creado y ligado al activo.`); onListo(); }} categorias={catalogo.categorias} />}
    </Modal>
  );
}

function CrearPendiente({ t, a, onCerrar, onListo, categorias }) {
  const { catalogo, usuario } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState({ titulo: a.registro?.observaciones?.slice(0, 80) || '', categoriaId: '', prioridad: 'normal', descripcion: '', fuera: false });
  const [fotos, setFotos] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await api.post(`/api/tareas/${t.id}/activos/${a.id}/pendiente`, { titulo: d.titulo.trim(), categoriaId: Number(d.categoriaId), prioridad: d.prioridad, descripcion: d.descripcion.trim() || null,
        fotos: idsFotos(fotos), fueraDeServicio: d.fuera, ...(usuario.compartido ? { nombre: usuario.persona } : {}) });
      onListo(r);
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo="Crear pendiente" descripcion={`${a.codigo} · ${lugarActivo(a)} · queda ligado al activo y a la tarea`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={enviando || d.titulo.trim().length < 3 || !d.categoriaId || !fotos.length || fotos.some((f) => f.estado !== 'listo')} onClick={enviar}>Crear</button></>}>
      <CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={1} />
      <label className="campo"><span>Título</span><input className="entrada" value={d.titulo} onChange={(e) => setD({ ...d, titulo: e.target.value })} maxLength={80} /></label>
      <div className="rejilla-campos">
        <label className="campo"><span>Categoría</span><select className="entrada" value={d.categoriaId} onChange={(e) => setD({ ...d, categoriaId: e.target.value })}><option value="">Elegir…</option>{categorias.filter((c) => c.activa).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label className="campo"><span>Prioridad</span><select className="entrada" value={d.prioridad} onChange={(e) => setD({ ...d, prioridad: e.target.value })}>{catalogo.prioridades.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}</select></label>
      </div>
      {a.ubicacionClase === 'habitacion' && <label className="casilla-check"><input type="checkbox" checked={d.fuera} onChange={(e) => setD({ ...d, fuera: e.target.checked })} />La habitación queda fuera de servicio (pasa a «Muy urgente»)</label>}
      <label className="campo"><span>Detalle (opcional)</span><textarea className="entrada" rows={2} value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} maxLength={1000} /></label>
    </Modal>
  );
}

function Terminar({ t, onCerrar, onTerminar }) {
  const { usuario } = useApp();
  const [nota, setNota] = useState('');
  const no = t.activos.filter((a) => a.registro?.resultado === 'no_realizado');
  const [fecha, setFecha] = useState(() => { const d = new Date(Date.now() - 5 * 3600e3 + 864e5); return d.toISOString().slice(0, 10); });
  return (
    <Modal titulo="Terminar la tarea" descripcion={t.nombre} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" onClick={() => onTerminar({ nota: nota.trim() || null, fechaReprogramacion: no.length ? fecha : null, ...(usuario.compartido ? { nombre: usuario.persona } : {}) })}><Icon n="check" />Terminar</button></>}>
      <p className="suave">{plural(t.activos.filter((a) => a.registro?.resultado === 'realizado').length, 'realizado', 'realizados')}, {plural(t.activos.filter((a) => a.registro?.resultado === 'observacion').length, 'con observación', 'con observación')}, {plural(no.length, 'no realizado', 'no realizados')}.</p>
      {no.length > 0 && <label className="campo"><span>Fecha de la reprogramación ({plural(no.length, 'activo', 'activos')})</span><input className="entrada" type="date" min={hoyBogota()} value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>}
      <label className="campo"><span>Nota (opcional)</span><textarea className="entrada" rows={2} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={1000} /></label>
      <p className="tenue peq">Después la verifica el jefe de mantenimiento o gerencia.</p>
    </Modal>
  );
}

function MoverFecha({ t, onCerrar, onMover }) {
  const [fecha, setFecha] = useState(t.fecha);
  const [motivo, setMotivo] = useState('');
  return (
    <Modal titulo="Mover esta fecha" descripcion="Solo esta tarea; el resto del plan no cambia. Queda en Auditoría con el motivo." onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={fecha === t.fecha || motivo.trim().length < 3} onClick={() => onMover({ fecha, motivo: motivo.trim() })}>Mover</button></>}>
      <label className="campo"><span>Nueva fecha</span><input className="entrada" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
      <label className="campo"><span>Motivo</span><input className="entrada" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej.: ocupación alta ese fin de semana" /></label>
    </Modal>
  );
}

function ConMotivo({ titulo, onCerrar, onAceptar }) {
  const [m, setM] = useState('');
  return (
    <Modal titulo={titulo} onCerrar={onCerrar} pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={m.trim().length < 3} onClick={() => onAceptar(m.trim())}>Aceptar</button></>}>
      <label className="campo"><span>Motivo</span><input className="entrada" value={m} onChange={(e) => setM(e.target.value)} maxLength={300} /></label>
    </Modal>
  );
}

function Certificado({ t, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [archivo, setArchivo] = useState(null);
  const [nombre, setNombre] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    try {
      const esPdf = archivo.type === 'application/pdf' || /\.pdf$/i.test(archivo.name);
      const f = new FormData();
      f.append('nombre', nombre.trim() || archivo.name);
      f.append('archivo', esPdf ? archivo : (await comprimirFoto(archivo)).archivo, esPdf ? archivo.name : 'certificado.jpg');
      const r = await fetch(`/api/tareas/${t.id}/documentos`, { method: 'POST', body: f, credentials: 'same-origin', headers: { 'x-logbook': '1' } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo subir.');
      avisar('Documento adjuntado.'); onListo();
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo="Adjuntar informe o certificado" descripcion={t.nombre} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!archivo || enviando} onClick={enviar}><Icon n="subir" />Adjuntar</button></>}>
      <label className="campo"><span>Archivo (PDF o foto)</span><input className="entrada" type="file" accept="application/pdf,image/*" onChange={(e) => setArchivo(e.target.files?.[0] || null)} /></label>
      <label className="campo"><span>Nombre</span><input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} placeholder="Certificado de lavado de tanques" /></label>
    </Modal>
  );
}

/** Lee el QR de un activo con la cámara (BarcodeDetector del navegador). */
function EscanerQR({ onCerrar, onCodigo }) {
  const video = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let flujo, vivo = true, t;
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      flujo = s;
      if (!video.current) return;
      video.current.srcObject = s;
      video.current.play();
      const leer = async () => {
        if (!vivo) return;
        try {
          const r = await detector.detect(video.current);
          const m = r[0] && /\/activo\/([^/?#]+)/.exec(r[0].rawValue);
          if (m) { onCodigo(decodeURIComponent(m[1])); return; }
        } catch { /* sigue intentando */ }
        t = setTimeout(leer, 300);
      };
      leer();
    }).catch(() => setError('No se pudo abrir la cámara. Busque el activo por su código.'));
    return () => { vivo = false; clearTimeout(t); flujo?.getTracks().forEach((x) => x.stop()); };
  }, [onCodigo]);
  return (
    <Modal titulo="Escanear QR del activo" onCerrar={onCerrar} pie={<button className="btn" onClick={onCerrar}>Cerrar</button>}>
      {error ? <p className="banda alerta">{error}</p> : <video ref={video} playsInline muted style={{ width: '100%', borderRadius: 12, background: '#000' }} />}
    </Modal>
  );
}


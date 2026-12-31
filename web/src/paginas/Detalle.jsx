// Detalle del pendiente: fotos de antes y después lado a lado, datos, acciones, línea de tiempo y comentarios.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, useEvento, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoFotos, Cargando, Espera, Galeria, Modal, PillEstado, PillPrioridad, Semaforo, Vacio, fechaHora, idsFotos, fotosListas, pesos, numero, useAvisos } from '../ui/componentes.jsx';
import { PillMotel } from '../ui/motel.jsx';
import { Enlace } from '../ui/ventana.jsx';
import { lugarCorto } from '@logica/unidades.js';
import { BotonesAccion, CamposCostos, cuerpoCostos, useAcciones, ICONO_ACCION } from '../ui/acciones.jsx';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { plural } from '@logica/texto.js';
import { duracion, ms, hoyBogota, formatoFecha } from '@logica/fechas.js';
import { tiempoPropio, tiempoEspera } from '@logica/tiempos.js';

const TEXTO_ACCION = {
  reportar: 'Reportó el daño', asignar: 'Asignó', tomar: 'Tomó el trabajo', iniciar: 'Inició el trabajo', esperar: 'Puso en espera', reanudar: 'Reanudó el trabajo',
  terminar: 'Terminó el trabajo', verificar: 'Revisó y quedó bien', reabrir: 'Reabrió', anular: 'Anuló', prioridad: 'Cambió la prioridad', costos: 'Actualizó materiales y costos',
};

export default function Detalle() {
  const { id } = useParams();
  const { usuario, ahora, prioridad, tiene, puede } = useApp();
  const avisar = useAvisos();
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const cargar = useCallback(() => api.get(`/api/reportes/${id}`).then((d) => { setR(d); setError(''); }).catch((e) => setError(e.message)), [id]);
  useEffect(() => { setR(null); cargar(); }, [cargar]);
  useEvento((e) => !e || (e.tipo === 'reporte' && e.id === Number(id)), cargar);
  const [ejecutar, dialogo] = useAcciones(() => cargar());
  const [comentario, setComentario] = useState('');
  const [fotosCom, setFotosCom] = useState([]);
  const [verFotosCom, setVerFotosCom] = useState(false);
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [enviando, setEnviando] = useState(false);
  const [editarCostos, setEditarCostos] = useState(false);

  const eventos = useMemo(() => {
    if (!r) return [];
    const h = r.historial.map((x) => ({ ...x, clase: 'h' }));
    const c = r.comentarios.map((x) => ({ ...x, clase: 'c' }));
    return [...h, ...c].sort((a, b) => ms(a.creado) - ms(b.creado) || (a.clase === 'h' ? -1 : 1));
  }, [r]);

  if (error) return <><Cabecera titulo="Pendiente" volver="/" /><div className="contenido"><div className="panel"><Vacio icono="alerta" titulo="No se pudo abrir" texto={error} accion={<Link className="btn" to="/">Volver al tablero</Link>} /></div></div></>;
  if (!r) return <><Cabecera titulo="Pendiente" volver="/" /><Cargando /></>;

  const antes = r.fotos.filter((f) => f.tipo === 'antes').map((f) => f.id);
  const despues = r.fotos.filter((f) => f.tipo === 'despues').map((f) => f.id);
  const comentar = async () => {
    if (usuario.compartido && !nombre.trim()) return avisar('Escriba su nombre.', 'error');
    setEnviando(true);
    try {
      await api.post(`/api/reportes/${r.id}/comentarios`, { texto: comentario.trim(), fotos: idsFotos(fotosCom), ...(usuario.compartido ? { nombre: nombre.trim() } : {}) });
      if (usuario.compartido) guardarLocal('logbook:nombre-reportante', nombre.trim());
      setComentario(''); setFotosCom([]); setVerFotosCom(false);
      await cargar();
    } catch (e) { avisar(e.message, 'error'); } finally { setEnviando(false); }
  };
  const compartir = async () => {
    const texto = `${r.unidad.toUpperCase()} · ${lugarCorto(r)}\n${r.titulo}\n${NOMBRE_ESTADO[r.estado]}${r.responsable ? ` · ${r.responsable}` : ''} · ${r.codigo}\n${window.location.href}`;
    try {
      if (navigator.share) await navigator.share({ title: r.codigo, text: texto });
      else { await navigator.clipboard.writeText(texto); avisar('Copiado. Péguelo en WhatsApp o donde necesite.'); }
    } catch { /* cancelado */ }
  };

  return (
    <>
      <Cabecera titulo={r.codigo} marca={<PillMotel id={r.unidadId} nombre={r.unidad} />} volver="/">
        <button className="btn btn-icono btn-fantasma" onClick={compartir} aria-label="Compartir"><Icon n="copiar" /></button>
      </Cabecera>
      <div className="contenido estrecho">
        <section className="panel panel-cuerpo detalle-cab">
          <Enlace to={`/ubicacion/${r.ubicacionId}`} className="lugar-grande">{lugarCorto(r)}{r.ubicacionTipo && <small className="tenue">{r.ubicacionTipo}</small>}<Icon n="der" t={18} /></Enlace>
          <h2>{r.titulo}</h2>
          <div className="fila envolver">
            <PillPrioridad codigo={r.prioridad} />
            <PillEstado estado={r.estado} />
            <span className="pill"><Icon n={r.categoriaIcono} t={13} />{r.categoria}</span>
            {r.fueraDeServicio && <span className={`pill ${['verificado', 'anulado'].includes(r.estado) ? '' : 'fuera'}`}><Icon n="bloqueo" t={12} />{['verificado', 'anulado'].includes(r.estado) ? 'Estuvo fuera de servicio' : 'Fuera de servicio'}</span>}
            {r.vecesReabierto > 0 && <span className="pill"><Icon n="deshacer" t={12} />Reabierto {plural(r.vecesReabierto, 'vez', 'veces')}</span>}
          </div>
          <div className="fila envolver" style={{ gap: '.4rem 1rem' }}>
            <Semaforo r={r} />
            <Espera r={r} />
            {r.origen === 'preventivo' && <span className="pill"><Icon n="repetir" t={12} />Preventivo</span>}
            {r.rutinaId && <Enlace className="pill" to={`/rutina/${r.rutinaId}`}><Icon n="repetir" t={12} />Encontrado en la rutina {r.rutina}</Enlace>}
            {r.origen === 'chequeo' && <span className="pill"><Icon n="lista" t={12} />Lista de chequeo</span>}
          </div>
          {r.descripcion && <p className="suave" style={{ whiteSpace: 'pre-wrap' }}>{r.descripcion}</p>}
          {r.estado === 'en_espera' && r.esperaMotivo && (
            <div className={`banda ${r.esperaCompromiso && r.esperaCompromiso < hoyBogota() ? 'peligro' : 'alerta'}`}><Icon n="pausa" />
              <span>En espera: {r.esperaMotivo}{r.esperaQuien ? ` · de ${r.esperaQuien}` : ''}
                {r.esperaCompromiso && <> · compromiso {formatoFecha(r.esperaCompromiso)}{r.esperaCompromiso < hoyBogota() ? ' (ya pasó)' : ''}</>}
                <span className="peq" style={{ display: 'block', fontWeight: 400 }}>El reloj del tiempo objetivo está pausado mientras espera.</span></span>
            </div>
          )}
          {r.motivoPrioridad && <div className="banda info"><Icon n="bandera" />Fuera de servicio con prioridad {prioridad(r.prioridad)?.nombre?.toLowerCase()}: {r.motivoPrioridad}</div>}
          {r.bloqueadaPor?.length > 0 && (
            <div className="banda info"><Icon n="bloqueo" /><span>Habitación bloqueada por {r.bloqueadaPor.map((b, i) => <span key={b.id}>{i ? ', ' : ''}<Enlace to={`/pendiente/${b.id}`}>{b.codigo}</Enlace></span>)}</span></div>
          )}
          {r.estado === 'anulado' && <div className="banda"><Icon n="anular" />Anulado: {r.motivoAnulacion}</div>}
        </section>

        {r.estado === 'terminado' && r.acciones.includes('verificar') && <p className="pregunta">¿Quedó bien arreglado?</p>}
        {r.estado === 'terminado' && !r.acciones.includes('verificar') && <div className="banda info"><Icon n="reloj" /><span>Esperando que quien reportó, Recepción o el Administrador diga si quedó bien. Nadie revisa su propio trabajo.</span></div>}
        {r.acciones.length > 0 && <BotonesAccion reporte={r} acciones={r.acciones} onAccion={ejecutar} grande />}

        <section className="panel panel-cuerpo">
          <div className="antes-despues">
            <div><h3>Antes</h3><Galeria ids={antes} grande vacio={r.origen === 'manual' ? 'Sin foto' : 'Creado sin foto'} /></div>
            <div><h3>Después</h3><Galeria ids={despues} grande vacio={['terminado', 'verificado'].includes(r.estado) ? 'Sin foto' : 'Cuando se termine, aquí va la foto del arreglo'} /></div>
          </div>
          {r.notaCierre && <p style={{ marginTop: '.75rem' }}><strong>Lo que se hizo:</strong> {r.notaCierre}</p>}
        </section>

        <section className="panel panel-cuerpo">
          <div className="datos">
            <div><span>Reportado</span><strong>{fechaHora(r.creado)}</strong></div>
            <div><span>Reportado por</span><strong>{r.reportadoPor || '—'}</strong></div>
            <div><span>Responsable</span><strong>{r.responsable || 'Sin asignar'}</strong></div>
            <div><span>Tiempo objetivo</span><strong>{numero(r.horasObjetivo, 1)} h</strong></div>
            <div><span>{['terminado', 'verificado'].includes(r.estado) ? 'Tiempo de solución (propio)' : 'Tiempo propio'}</span><strong>{duracion(tiempoPropio(r, r.terminadoEn ?? r.anuladoEn ?? ahora))}</strong></div>
            {tiempoEspera(r, ahora) > 0 && <div><span>Tiempo en espera</span><strong>{duracion(tiempoEspera(r, r.terminadoEn ? ms(r.terminadoEn) : ahora))}</strong></div>}
            {r.iniciadoEn && <div><span>Inició</span><strong>{fechaHora(r.iniciadoEn)}{r.inicioDeclarado ? ' (dicho al terminar)' : ''}</strong></div>}
            {r.terminadoEn && <div><span>Terminó</span><strong>{fechaHora(r.terminadoEn)}{r.terminadoPor && r.terminadoPor !== r.responsable ? ` · ${r.terminadoPor}` : ''}</strong></div>}
            {r.usoRepuestos != null && <div><span>Repuestos</span><strong>{r.usoRepuestos ? 'Se usaron' : 'No se usaron'}</strong></div>}
            {r.verificadoEn && <div><span>{r.verificacionAuto ? 'Cierre automático' : 'Quedó bien'}</span><strong>{fechaHora(r.verificadoEn)}</strong></div>}
            {r.capturadoEn && <div><span>Capturado sin señal</span><strong>{fechaHora(r.capturadoEn)}</strong></div>}
            {r.equipo && <div><span>Activo</span><strong><Enlace to={`/activos/${r.equipo.id}`}>{r.equipo.nombre || r.equipo.tipo}{r.equipo.codigo ? ` · ${r.equipo.codigo}` : ''}</Enlace></strong></div>}
            {r.habitacionBloqueadaDesde && <div><span>Habitación bloqueada</span><strong className="texto-alta">{duracion(ahora - ms(r.habitacionBloqueadaDesde) + (r.segundosBloqueo || 0) * 1000)}</strong></div>}
            {!r.habitacionBloqueadaDesde && r.segundosBloqueo > 0 && <div><span>Estuvo bloqueada</span><strong>{duracion(r.segundosBloqueo * 1000)}</strong></div>}
          </div>
        </section>

        {!['terminado', 'verificado', 'anulado'].includes(r.estado) && (puede('materiales') || puede('movimientosRepuestos')) && <Reservas r={r} />}

        {(r.materiales.length > 0 || r.costoContratista > 0 || r.costoManoObra > 0 || (r.puedeCostos && ['terminado', 'verificado'].includes(r.estado))) && (
          <section className="panel">
            <div className="panel-cab"><h2>Materiales y costos</h2>{r.puedeCostos && <button className="btn btn-chico" onClick={() => setEditarCostos(true)}><Icon n="editar" t={15} />Editar</button>}</div>
            <div className="panel-cuerpo">
              {!r.materiales.length && !r.costoContratista && !r.costoManoObra ? <p className="tenue peq">Sin materiales registrados.</p> : (
                <table className="tabla">
                  <tbody>
                    {r.materiales.map((m) => <tr key={m.id}><td>{m.descripcion}</td><td className="der">{numero(m.cantidad, 2)} × {pesos(m.valorUnitario)}</td><td className="der">{pesos(m.cantidad * m.valorUnitario)}</td></tr>)}
                    {r.costoManoObra > 0 && <tr><td>Mano de obra propia</td><td /><td className="der">{pesos(r.costoManoObra)}</td></tr>}
                    {r.costoContratista > 0 && <tr><td>Contratista: {r.contratista || 'externo'}</td><td /><td className="der">{pesos(r.costoContratista)}</td></tr>}
                    <tr><td><strong>Total</strong></td><td /><td className="der"><strong>{pesos(r.costo)}</strong></td></tr>
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        <section className="panel">
          <div className="panel-cab"><h2>Historial y comentarios</h2></div>
          <div className="panel-cuerpo">
            <ol className="linea-tiempo">
              {eventos.map((e) => (e.clase === 'h' ? (
                <li key={`h${e.id}`} className={e.accion === 'reabrir' || e.accion === 'anular' ? 'malo' : e.accion === 'verificar' || e.accion === 'terminar' ? 'bueno' : ''}>
                  <span className="icono-evento"><Icon n={ICONO_ACCION[e.accion] || (e.accion === 'reportar' ? 'camara' : 'editar')} t={14} /></span>
                  <div className="que">{e.accion === 'verificar' && e.datos?.automatico ? 'Cierre automático: nadie lo revisó a tiempo' : e.accion === 'reabrir' && e.de === 'terminado' ? 'Sigue dañado' : TEXTO_ACCION[e.accion] || e.accion}{e.accion === 'asignar' && e.datos?.responsable ? ` a ${e.datos.responsable}` : ''}
                    {e.accion === 'prioridad' && e.datos?.a ? `: ${prioridad(e.datos.de)?.nombre} → ${prioridad(e.datos.a)?.nombre}` : ''}
                    {e.de && e.a && e.de !== e.a && <span className="tenue peq"> · {NOMBRE_ESTADO[e.de]} → {NOMBRE_ESTADO[e.a]}</span>}</div>
                  <div className="cuando">{fechaHora(e.creado)} · {e.usuario || (e.datos?.automatico ? 'Sistema' : 'Sistema')}</div>
                  {e.comentario && <div className="texto">{e.comentario}</div>}
                </li>
              ) : (
                <li key={`c${e.id}`} className="comentario">
                  <span className="icono-evento"><Icon n="chat" t={14} /></span>
                  <div className="que">{e.usuario}</div>
                  <div className="cuando">{fechaHora(e.creado)}</div>
                  {e.texto && <div className="texto">{e.texto}</div>}
                  {e.fotos.length > 0 && <div style={{ marginTop: '.4rem', maxWidth: 320 }}><Galeria ids={e.fotos} /></div>}
                </li>
              )))}
            </ol>
            {tiene('pendientes.comentar') && <div className="pila-chica" style={{ borderTop: '1px solid var(--linea)', paddingTop: '.8rem' }}>
              {usuario.compartido && <input className="entrada" placeholder="Su nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} aria-label="Su nombre" />}
              <textarea className="entrada" rows={2} placeholder={tiene('pendientes.trabajar') ? 'Registrar un avance o comentario…' : 'Escribir un comentario…'} value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={1000} aria-label="Comentario" />
              {verFotosCom && <CampoFotos fotos={fotosCom} setFotos={setFotosCom} max={3} min={0} etiqueta="Agregar foto" />}
              <div className="fila-entre">
                {!verFotosCom ? <button className="btn btn-fantasma btn-chico" onClick={() => setVerFotosCom(true)}><Icon n="camara" t={16} />Foto</button> : <span />}
                <button className="btn btn-primario" disabled={enviando || (!comentario.trim() && !fotosCom.length) || (fotosCom.length > 0 && !fotosListas(fotosCom))} onClick={comentar}>
                  <Icon n="chat" t={17} />{enviando ? 'Enviando…' : 'Comentar'}
                </button>
              </div>
            </div>}
          </div>
        </section>
      </div>
      {dialogo}
      {editarCostos && <EditarCostos r={r} onCerrar={() => setEditarCostos(false)} onListo={() => { setEditarCostos(false); cargar(); }} />}
    </>
  );
}

/** 12.8.5 Repuestos reservados para este pendiente (por ejemplo, mientras está en espera): nadie más los puede usar. */
function Reservas({ r }) {
  const avisar = useAvisos();
  const [l, setL] = useState(null);
  const [nueva, setNueva] = useState(false);
  const [repuestos, setRepuestos] = useState([]);
  const [d, setD] = useState({ repuestoId: '', cantidad: 1 });
  const cargar = useCallback(() => api.get(`/api/repuestos/reservas?reporte=${r.id}`).then(setL).catch(() => setL([])), [r.id]);
  useEffect(() => { cargar(); }, [cargar]);
  const abrir = () => { setNueva(true); api.get('/api/repuestos').then((x) => setRepuestos(x.filter((y) => y.activo))).catch(() => {}); };
  const libre = (x) => { const e = x.existencias?.[r.unidadId]; return e ? e.cantidad - e.reservada : 0; };
  const reservar = async () => {
    try { await api.post(`/api/reportes/${r.id}/reservas`, { repuestoId: Number(d.repuestoId), cantidad: Number(d.cantidad) }); setNueva(false); avisar('Repuesto reservado.'); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const liberar = async (x) => { try { await api.del(`/api/repuestos/reservas/${x.id}`); cargar(); } catch (e) { avisar(e.message, 'error'); } };
  if (l === null || (!l.length && r.estado !== 'en_espera')) return l?.length === 0 ? <div><button className="btn btn-chico" onClick={abrir}><Icon n="caja" t={15} />Reservar repuesto</button>{nueva && modal()}</div> : null;
  function modal() {
    return (
      <Modal titulo="Reservar repuesto" descripcion="Queda apartado para este pendiente y no se puede usar en otro." onCerrar={() => setNueva(false)}
        pie={<><button className="btn" onClick={() => setNueva(false)}>Cancelar</button><button className="btn btn-primario" disabled={!d.repuestoId} onClick={reservar}>Reservar</button></>}>
        <label className="campo"><span>Repuesto</span><select className="entrada" value={d.repuestoId} onChange={(e) => setD({ ...d, repuestoId: e.target.value })}><option value="">Elija</option>
          {repuestos.map((x) => <option key={x.id} value={x.id} disabled={libre(x) <= 0}>{x.nombre} · {libre(x) > 0 ? `libres ${numero(libre(x), 2)} ${x.unidadMedida}` : 'agotado'}</option>)}</select></label>
        <label className="campo"><span>Cantidad</span><input className="entrada" type="number" min="0" step="any" value={d.cantidad} onChange={(e) => setD({ ...d, cantidad: e.target.value })} /></label>
      </Modal>
    );
  }
  return (
    <section className="panel">
      <div className="panel-cab"><h2>Repuestos reservados</h2><button className="btn btn-chico" onClick={abrir}><Icon n="mas" t={15} />Reservar</button></div>
      <ul className="lista-simple panel-cuerpo">
        {!l.length && <li className="tenue peq">Si el arreglo espera un repuesto que ya está en bodega, resérvelo para que no se use en otro lado.</li>}
        {l.map((x) => <li key={x.id}><Icon n="caja" /><span className="crece">{numero(x.cantidad, 2)} {x.unidadMedida} de <strong>{x.repuesto}</strong></span><button className="btn btn-chico" onClick={() => liberar(x)}>Liberar</button></li>)}
      </ul>
      {nueva && modal()}
    </section>
  );
}

function EditarCostos({ r, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [costos, setCostos] = useState({
    materiales: r.materiales.map((m) => ({ descripcion: m.descripcion, cantidad: m.cantidad, valorUnitario: m.valorUnitario, repuestoId: m.repuestoId ?? null, instalado: !!m.instalado })),
    contratista: r.contratista || '', costoContratista: r.costoContratista || '', costoManoObra: r.costoManoObra || '',
  });
  const [enviando, setEnviando] = useState(false);
  const guardar = async () => {
    setEnviando(true);
    try {
      await api.put(`/api/reportes/${r.id}/costos`, cuerpoCostos(costos));
      avisar('Costos guardados.'); onListo();
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo="Materiales y costos" descripcion={`${r.codigo} · ${r.titulo}`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={enviando} onClick={guardar}>Guardar</button></>}>
      <CamposCostos costos={costos} setCostos={setCostos} reporte={r} />
    </Modal>
  );
}

// Detalle del pendiente: fotos de antes y después lado a lado, datos, acciones, línea de tiempo y comentarios.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, useEvento, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoFotos, Cargando, Espera, Galeria, Modal, PillEstado, Vacio, useConfirmar, fechaHora, idsFotos, fotosListas, pesos, numero, useAvisos } from '../ui/componentes.jsx';
import { PillMotel } from '../ui/motel.jsx';
import { EtiquetaUrgencia, FranjaUrgencia, PillDevuelto, Tiempo } from '../ui/urgencia.jsx';
import { useCierresPorEnviar } from '../ui/cola.js';
import { dejarBorrador } from '../ui/borrador.js';
import { Enlace } from '../ui/ventana.jsx';
import { lugarCorto } from '@logica/unidades.js';
import { ICONO_ACCION, nombreBoton, nombrePrincipal, opcionesAccion, useAcciones } from '../ui/acciones.jsx';
import { CamposCostos, cuerpoCostos } from '../ui/costos.jsx';
import { BarraAccion, BotonDictar, Contacto, FilaEnlace, MenuPuntos } from '../ui/piezas.jsx';
import { iconoClase } from '../ui/iconoClase.js';
import { alLiberar, cerrarCapas } from '../ui/historia.js';
import { accionPrincipal } from '@logica/flujo.js';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { plural } from '@logica/texto.js';
import { duracion, ms, hoyBogota, formatoFecha, formatoHora } from '@logica/fechas.js';
import { tiempoPropio, tiempoEspera } from '@logica/tiempos.js';

const TEXTO_ACCION = {
  reportar: 'Reportó el daño', asignar: 'Asignó', tomar: 'Tomó el trabajo', iniciar: 'Inició el trabajo', esperar: 'Puso en espera', reanudar: 'Reanudó el trabajo',
  llego_repuesto: 'Llegó el repuesto', activo: 'Cambió el activo', terminar: 'Terminó el trabajo', verificar: 'Revisó y quedó bien', reabrir: 'Reabrió', anular: 'Anuló', prioridad: 'Cambió la urgencia', devolver: 'Lo devolvió a disponibles', costos: 'Actualizó materiales y costos',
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
  const [ejecutar, dialogo] = useAcciones(() => cargar(), (x) => setR((y) => ({ ...y, ...x })));
  const [comentario, setComentario] = useState('');
  const [fotosCom, setFotosCom] = useState([]);
  const [verFotosCom, setVerFotosCom] = useState(false);
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [enviando, setEnviando] = useState(false);
  const [editarCostos, setEditarCostos] = useState(false);
  const [elegirActivo, setElegirActivo] = useState(false);
  const [reservar, setReservar] = useState(false);
  const [ver, setVer] = useState('');
  const [confirmar, dialogoConfirmar] = useConfirmar();
  const porEnviar = useCierresPorEnviar().get(Number(id));
  const nav = useNavigate();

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

  const cerrado = ['verificado', 'anulado'].includes(r.estado);
  const revisar = r.estado === 'terminado' && r.acciones.includes('verificar');
  const principal = porEnviar ? null : accionPrincipal(r, r.acciones);
  const puedeDeshacerEnvio = r.deshacerEnvioHasta && ahora < ms(r.deshacerEnvioHasta);
  const conFranja = !cerrado;
  const repetir = `/reportar?ubicacion=${r.ubicacionId}&repite=${r.id}&categoria=${r.categoriaId}${r.equipoId ? `&activo=${r.equipoId}` : ''}&titulo=${encodeURIComponent(r.titulo)}`;
  const irReportar = () => { cerrarCapas(); alLiberar(() => nav(repetir)); };
  // §2 El envío se deshace y lo llenado vuelve a Reportar, para corregirlo o descartarlo
  const deshacerEnvio = async () => {
    if (!await confirmar('¿Deshacer el envío?', 'El reporte se retira. Lo que llenó queda guardado en Reportar daño, para corregirlo o descartarlo.', 'Deshacer envío')) return;
    try {
      const { fotos } = await api.post(`/api/reportes/${r.id}/deshacer-envio`);
      const quedo = dejarBorrador(usuario.id, 'reporte', { t: Date.now(), paso: 'revise', unidadId: r.unidadId, ubicacionId: r.ubicacionId, categoriaId: r.categoriaId, equipoId: r.equipoId, titulo: r.titulo, descripcion: r.descripcion || '',
        prio: r.prioridad, fuera: r.fueraDeServicio, motivoPrioridad: r.motivoPrioridad || '', fotoDe: r.ubicacionId, rutina: r.rutinaId, repite: r.repiteId, otroDano: true, fotos: fotos.map((x) => ({ clave: `s${x}`, id: x })) });
      avisar(quedo ? 'Envío deshecho.' : 'Envío deshecho. Ya tenía otro reporte sin enviar: ese sigue guardado.');
      if (quedo) { cerrarCapas(); alLiberar(() => nav('/reportar')); } else cargar();
    } catch (e) { avisar(e.message, 'error'); cargar(); }
  };
  const mas = [
    ...(porEnviar ? [] : opcionesAccion(r, r.acciones, principal, ejecutar)).filter((o) => !(revisar && o.t === 'Sigue dañado')),
    !cerrado && (puede('materiales') || puede('movimientosRepuestos')) && { i: 'caja', t: 'Reservar repuesto', onClick: () => setReservar(true) },
    r.puedeCostos && { i: 'dinero', t: 'Materiales y costos', onClick: () => setEditarCostos(true) },
    r.puedeRepetir && !(cerrado && !principal) && { i: 'repetir', t: 'Volvió a fallar', onClick: irReportar },
    { i: 'compartir', t: 'Compartir', onClick: compartir },
  ];
  const enEspera = r.estado === 'en_espera';
  const pedidas = r.compras.filter((c) => c.estado === 'pedida');
  const provTel = r.proveedorEspera?.telefono || pedidas.find((c) => c.telefono)?.telefono;
  const vencioCompromiso = r.esperaCompromiso && r.esperaCompromiso < hoyBogota();
  const veCompras = puede('verRepuestos') || puede('repuestos') || puede('movimientosRepuestos');
  const corta = (x) => <FilaEnlace key={x.id} to={`/pendiente/${x.id}`} titulo={x.titulo} nota={`${x.codigo} · ${NOMBRE_ESTADO[x.estado]} · ${formatoFecha(x.creado)}`} />;

  return (
    <>
      <Cabecera titulo={r.codigo} marca={<PillMotel id={r.unidadId} nombre={r.unidad} />} volver="/" sinBuscar />
      {conFranja && <FranjaUrgencia r={r} />}
      {/* §11.2 En el computador: a la izquierda los datos y qué hacer; a la derecha, fotos e historial. En el celular, todo seguido. */}
      <div className="contenido detalle">
        <div className="detalle-lado">
        <div className="detalle-parte p1">
        <section className="detalle-cab">
          <Enlace to={`/ubicacion/${r.ubicacionId}`} className="lugar-grande">{lugarCorto(r)}{r.ubicacionTipo && <small className="tenue">{r.ubicacionTipo}</small>}<Icon n="der" t={18} /></Enlace>
          <h2>{r.titulo}</h2>
          <div className="fila envolver" style={{ gap: '.3rem .9rem' }}>
            {!conFranja && <EtiquetaUrgencia codigo={r.prioridad} />}
            {!(r.devuelto && r.estado === 'reabierto') && <PillEstado estado={r.estado} />}
            <PillDevuelto r={r} />
            {porEnviar && <span className="pill por-enviar"><Icon n="nube" t={12} />Por enviar</span>}
            {!conFranja && <Tiempo r={r} />}
            <Espera r={r} />
            {r.fueraDeServicio && <span className={`pill ${cerrado ? '' : 'fuera'}`}><Icon n="bloqueo" t={12} />{cerrado ? 'Estuvo fuera de servicio' : 'Fuera de servicio'}</span>}
            {r.vecesReabierto > (r.devuelto ? 1 : 0) && <span className="pill"><Icon n="deshacer" t={12} />Reabierto {plural(r.vecesReabierto, 'vez', 'veces')}</span>}
          </div>
          {r.descripcion && <p className="suave" style={{ whiteSpace: 'pre-wrap' }}>{r.descripcion}</p>}
          {r.repiteA && <div className="banda alerta"><Icon n="repetir" /><span>Volvió a fallar: antes fue <Enlace to={`/pendiente/${r.repiteA.id}`}>{r.repiteA.codigo}</Enlace>, del {formatoFecha(r.repiteA.creado)}.</span></div>}
          {r.motivoPrioridad && <div className="banda info"><Icon n="bandera" />Fuera de servicio con urgencia {prioridad(r.prioridad)?.nombre?.toLowerCase()}: {r.motivoPrioridad}</div>}
          {r.bloqueadaPor?.length > 0 && (
            <div className="banda info"><Icon n="bloqueo" /><span>Habitación bloqueada por {r.bloqueadaPor.map((b, i) => <span key={b.id}>{i ? ', ' : ''}<Enlace to={`/pendiente/${b.id}`}>{b.codigo}</Enlace></span>)}</span></div>
          )}
          {['terminado', 'verificado'].includes(r.estado) && r.notaCierre && <p style={{ whiteSpace: 'pre-wrap' }}><strong>Se hizo:</strong> {r.notaCierre}</p>}
          {porEnviar && <div className="banda alerta"><Icon n="nube" /><span>{porEnviar.error ? `No se pudo enviar el cierre: ${porEnviar.error}` : `Terminado el ${fechaHora(porEnviar.datos.terminadoEn)} Se manda solo al volver la señal.`}</span></div>}
          {puedeDeshacerEnvio && <div className="banda info"><Icon n="deshacer" /><span className="crece">¿Algo quedó mal? Hasta las {formatoHora(r.deshacerEnvioHasta)} puede corregirlo.</span><button className="btn" onClick={deshacerEnvio}>Deshacer envío</button></div>}
          {r.estado === 'anulado' && <div className="banda"><Icon n="anular" />Anulado: {r.motivoAnulacion}</div>}
        </section>

        {enEspera && r.esperaMotivo && (
          <section className={`banda ${vencioCompromiso ? 'peligro' : 'alerta'}`} style={{ alignItems: 'flex-start' }}><Icon n="pausa" />
            <div className="crece lineas-espera">
              <span>Espera: {r.esperaMotivo}{r.esperaQuien ? ` · de ${r.esperaQuien}` : ''}{r.esperaCompromiso && <> · para el {formatoFecha(r.esperaCompromiso)}{vencioCompromiso ? ' (ya pasó)' : ''}</>}</span>
              {pedidas.length > 0 && veCompras && <Link to="/repuestos?vista=compras" className="fila" style={{ minHeight: 44 }}><Icon n="carrito" t={18} />Ver en Lista de compras</Link>}
              {provTel && <Contacto telefono={provTel} texto={`Buen día. ¿Cómo va ${pedidas[0]?.descripcion || r.esperaMotivo}? Es para ${r.unidad}, ${lugarCorto(r)}.`} />}
            </div>
          </section>
        )}
        {r.estado === 'terminado' && !revisar && <div className="banda info"><Icon n="reloj" /><span>{r.revisa ? <>Falta que <strong>{r.revisa}</strong> diga si quedó bien.</> : 'Falta que alguien diga si quedó bien.'} Nadie revisa su propio trabajo.</span></div>}

        </div>
        <div className="detalle-parte p3">
        <section>
          <div className="fila-dato"><span>Reportó</span><span>{r.reportadoPor || '—'}</span></div>
          <div className="fila-dato"><span>Cuándo</span><span>{fechaHora(r.creado)}</span></div>
          <div className="fila-dato"><span>Responsable</span><span>{r.responsable || 'Sin asignar'}</span></div>
          <div className="fila-dato"><span>Categoría</span><span>{r.categoria}</span></div>
          <div className="fila-dato"><span>Activo</span><span>{r.equipo ? <Enlace to={`/activos/${r.equipo.id}`}>{r.equipo.nombre || r.equipo.tipo}</Enlace> : r.puedeActivo ? '' : 'Sin activo'}
            {r.puedeActivo && <button className="btn btn-fantasma" style={{ paddingRight: 0 }} onClick={() => setElegirActivo(true)}>{r.equipo ? 'Cambiar' : 'Elegir'}</button>}</span></div>
          {r.equipo && <div className="fila-dato"><span>Fallas anteriores</span><span>{r.fallasActivo.length ? <button className="enlace" onClick={() => setVer(ver === 'fallas' ? '' : 'fallas')}>{plural(r.fallasActivo.length, 'falla', 'fallas')}</button> : 'Ninguna'}</span></div>}
          {ver === 'fallas' && r.fallasActivo.map(corta)}
          {r.rutinaId && <div className="fila-dato"><span>Encontrado en</span><Enlace to={`/rutina/${r.rutinaId}`}>Rutina {r.rutina}</Enlace></div>}
          {r.origen === 'chequeo' && <div className="fila-dato"><span>Encontrado en</span><span>Lista de chequeo</span></div>}
          {r.terminadoEn && <div className="fila-dato"><span>Terminó</span><span>{fechaHora(r.terminadoEn)}{r.terminadoPor ? ` · ${r.terminadoPor}` : ''}</span></div>}
          {r.verificadoEn && <div className="fila-dato"><span>{r.verificacionAuto ? 'Cierre automático' : 'Quedó bien'}</span><span>{fechaHora(r.verificadoEn)}</span></div>}
          {r.habitacionBloqueadaDesde && <div className="fila-dato"><span>Habitación bloqueada</span><strong className="texto-alta">{duracion(ahora - ms(r.habitacionBloqueadaDesde) + (r.segundosBloqueo || 0) * 1000)}</strong></div>}
          {ver === 'todo' ? <>
            <div className="fila-dato"><span>Tiempo objetivo</span><span>{numero(r.horasObjetivo, 1)} h</span></div>
            <div className="fila-dato"><span>{['terminado', 'verificado'].includes(r.estado) ? 'Tiempo de solución' : 'Tiempo propio'}</span><span>{duracion(tiempoPropio(r, r.terminadoEn ?? r.anuladoEn ?? ahora))}</span></div>
            {tiempoEspera(r, ahora) > 0 && <div className="fila-dato"><span>Tiempo en espera</span><span>{duracion(tiempoEspera(r, r.terminadoEn ? ms(r.terminadoEn) : ahora))}</span></div>}
            {r.iniciadoEn && <div className="fila-dato"><span>Inició</span><span>{fechaHora(r.iniciadoEn)}{r.inicioDeclarado ? ' (dicho al terminar)' : ''}</span></div>}
            {r.usoRepuestos != null && <div className="fila-dato"><span>Repuestos</span><span>{r.usoRepuestos ? 'Se usaron' : 'No se usaron'}</span></div>}
            {r.capturadoEn && <div className="fila-dato"><span>Capturado sin señal</span><span>{fechaHora(r.capturadoEn)}</span></div>}
            {!r.habitacionBloqueadaDesde && r.segundosBloqueo > 0 && <div className="fila-dato"><span>Estuvo bloqueada</span><span>{duracion(r.segundosBloqueo * 1000)}</span></div>}
          </> : <button className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={() => setVer('todo')}>Ver tiempos y más datos</button>}
        </section>

        {r.repetidoEn.length > 0 && <section><h2 className="seccion-titulo">Volvió a fallar después</h2>{r.repetidoEn.map(corta)}</section>}
        {r.otrosAbiertos.length > 0 && <section><h2 className="seccion-titulo">También abiertos en {lugarCorto(r)}</h2>{r.otrosAbiertos.map(corta)}</section>}

        {!cerrado && r.estado !== 'terminado' && (puede('materiales') || puede('movimientosRepuestos')) && <Reservas r={r} nueva={reservar} setNueva={setReservar} />}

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
        </div>
        {(principal || (cerrado && r.puedeRepetir) || mas.some(Boolean)) && (
          <BarraAccion nota={revisar ? '¿Quedó bien arreglado?' : null}>
            {revisar && r.acciones.includes('reabrir') && <button className="btn" onClick={() => ejecutar('reabrir', r)}><Icon n="deshacer" />Sigue dañado</button>}
            {principal && !(cerrado && r.puedeRepetir) ? <button className="btn btn-primario" onClick={() => ejecutar(principal, r)}><Icon n={ICONO_ACCION[principal]} />{nombrePrincipal(principal, r)}</button>
              : cerrado && r.puedeRepetir ? <button className="btn" onClick={irReportar}><Icon n="repetir" />Volvió a fallar</button> : <button className="btn" onClick={compartir}><Icon n="compartir" />Compartir</button>}
            <MenuPuntos opciones={cerrado && r.puedeRepetir && principal ? [{ i: ICONO_ACCION[principal], t: nombreBoton(principal, r), onClick: () => ejecutar(principal, r) }, ...mas.filter((o) => o && o.t !== 'Volvió a fallar')] : mas} />
          </BarraAccion>
        )}
        </div>
        <div className="detalle-lado">
        <div className="detalle-parte p2">
        {despues.length ? (
          <section className="antes-despues">
            <div><h3>Antes</h3><Galeria ids={antes} grande vacio="Sin foto inicial" /></div>
            <div><h3>Después</h3><Galeria ids={despues} grande /></div>
          </section>
        ) : <section className="detalle-foto"><Galeria ids={antes} grande vacio="Sin foto inicial" /></section>}
        </div>
        <div className="detalle-parte p4">
        <section className="panel">
          <div className="panel-cab"><h2>Historial y comentarios</h2></div>
          <div className="panel-cuerpo">
            <ol className="linea-tiempo">
              {eventos.map((e) => (e.clase === 'h' ? (
                <li key={`h${e.id}`} className={e.accion === 'reabrir' || e.accion === 'anular' ? 'malo' : e.accion === 'verificar' || e.accion === 'terminar' ? 'bueno' : ''}>
                  <span className="icono-evento"><Icon n={ICONO_ACCION[e.accion] || (e.accion === 'reportar' ? 'camara' : 'editar')} t={14} /></span>
                  <div className="que">{e.accion === 'verificar' && e.datos?.automatico ? 'Cierre automático: nadie lo revisó a tiempo' : e.accion === 'deshacer' ? `Deshizo: ${(TEXTO_ACCION[e.datos?.accion] || '').toLowerCase()}` : e.accion === 'anular' && e.datos?.deshizoEnvio ? 'Deshizo el envío' : e.accion === 'reabrir' && e.de === 'terminado' ? 'Sigue dañado' : TEXTO_ACCION[e.accion] || e.accion}{e.accion === 'asignar' && e.datos?.responsable ? ` a ${e.datos.responsable}` : ''}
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
              {verFotosCom && <CampoFotos compacto fotos={fotosCom} setFotos={setFotosCom} max={3} min={0} />}
              <div className="fila-entre envolver">
                {!verFotosCom ? <span className="fila"><button className="btn btn-fantasma" onClick={() => setVerFotosCom(true)}><Icon n="camara" />Foto</button><BotonDictar onTexto={(t) => setComentario((x) => (x.trim() ? `${x.trim()} ${t}` : t))} /></span> : <span />}
                <button className="btn" disabled={enviando || (!comentario.trim() && !fotosCom.length) || (fotosCom.length > 0 && !fotosListas(fotosCom))} onClick={comentar}>
                  <Icon n="chat" t={17} />{enviando ? 'Enviando…' : 'Comentar'}
                </button>
              </div>
            </div>}
          </div>
        </section>
        </div>
        </div>
      </div>
      {dialogo}{dialogoConfirmar}
      {elegirActivo && <ElegirActivo r={r} onCerrar={() => setElegirActivo(false)} onListo={() => { setElegirActivo(false); cargar(); }} />}
      {editarCostos && <EditarCostos r={r} onCerrar={() => setEditarCostos(false)} onListo={() => { setEditarCostos(false); cargar(); }} />}
    </>
  );
}

/** 12.8.5 Repuestos reservados para este pendiente (por ejemplo, mientras está en espera): nadie más los puede usar. */
function Reservas({ r, nueva, setNueva }) {
  const avisar = useAvisos();
  const [l, setL] = useState(null);
  const [repuestos, setRepuestos] = useState([]);
  const [d, setD] = useState({ repuestoId: '', cantidad: 1 });
  const cargar = useCallback(() => api.get(`/api/repuestos/reservas?reporte=${r.id}`).then(setL).catch(() => setL([])), [r.id]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { if (nueva) api.get('/api/repuestos').then((x) => setRepuestos(x.filter((y) => y.activo))).catch(() => {}); }, [nueva]);
  const libre = (x) => { const e = x.existencias?.[r.unidadId]; return e ? e.cantidad - e.reservada : 0; };
  const reservar = async () => {
    try { await api.post(`/api/reportes/${r.id}/reservas`, { repuestoId: Number(d.repuestoId), cantidad: Number(d.cantidad) }); setNueva(false); avisar('Repuesto reservado.'); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const liberar = async (x) => { try { await api.del(`/api/repuestos/reservas/${x.id}`); cargar(); } catch (e) { avisar(e.message, 'error'); } };
  if (!l?.length) return nueva ? modal() : null;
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
      <div className="panel-cab"><h2>Repuestos reservados</h2></div>
      <ul className="lista-simple panel-cuerpo">
        {l.map((x) => <li key={x.id}><Icon n="caja" /><span className="crece">{numero(x.cantidad, 2)} {x.unidadMedida} de <strong>{x.repuesto}</strong></span><button className="btn btn-chico" onClick={() => liberar(x)}>Liberar</button></li>)}
      </ul>
      {nueva && modal()}
    </section>
  );
}

/** §4 y §10 Unir el pendiente con su activo: así la hoja de vida acumula la historia. */
function ElegirActivo({ r, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [l, setL] = useState(null);
  useEffect(() => { api.get(`/api/activos?ubicacion=${r.ubicacionId}`).then((x) => setL(x.filter((a) => a.estado !== 'dado_de_baja'))).catch((e) => { avisar(e.message, 'error'); setL([]); }); }, [r.ubicacionId, avisar]);
  const poner = async (id) => { try { await api.put(`/api/reportes/${r.id}/activo`, { equipoId: id }); avisar(id ? 'Quedó unido al activo.' : 'Quedó sin activo.'); onListo(); } catch (e) { avisar(e.message, 'error'); } };
  return (
    <Modal titulo="¿Qué activo es?" descripcion={lugarCorto(r)} onCerrar={onCerrar} sinPreguntar pie={r.equipo ? <button className="btn" onClick={() => poner(null)}>Ninguno en particular</button> : null}>
      {!l ? <Cargando /> : !l.length ? <p className="suave">No hay activos registrados en este lugar.</p> : <div className="opciones-activo">{l.map((a) => (
        <button key={a.id} type="button" className="opcion-activo" aria-pressed={a.id === r.equipo?.id} onClick={() => poner(a.id)}>
          {a.fotoId ? <img className="foto-equipo" src={`/api/documentos/${a.fotoId}?m=1`} alt="" loading="lazy" /> : <span className="foto-equipo"><Icon n={iconoClase(a.clase)} t={24} /></span>}
          <span className="crece">{a.nombre || a.clase}<small>{[a.marca, a.modelo, a.codigo].filter(Boolean).join(' · ')}</small></span></button>))}</div>}
    </Modal>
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

// Reportar un daño: un paso por pantalla. 1 Motel · 2 Lugar · 3 Foto · 4 Qué se dañó y qué le pasa · 5 Revise y envíe.
// Nada se abre solo, todo se puede corregir desde el resumen y nada se pierde sin preguntar (solicitud del 01/01/2027).
// El QR de la habitación llena los dos primeros.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, esSinConexion } from '../api.js';
import { useApp, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoFotos, Cargando, Modal, PillEstado, useAvisos, useFotos } from '../ui/componentes.jsx';
import { guardarEnCola, listarCola, quitarDeCola } from '../ui/cola.js';
import { useBorrador } from '../ui/borrador.js';
import { borrarFotosBorrador, descartarFotos, fotosParaBorrador, fotosParaCola, guardarFotoBorrador, leerFotosBorrador, tomarCompartidas } from '../ui/fotosGuardadas.js';
import { recientes, recordarLugar } from '../ui/recientes.js';
import { BotonesMotel, PillMotel, estiloMotel } from '../ui/motel.jsx';
import { RejillaLugares, nombreLugar } from '../ui/lugares.jsx';
import { LectorQR, ubicacionDeQR } from '../ui/lectorQR.jsx';
import { iconoClase } from '../ui/iconoClase.js';
import { BarraAccion, BotonDictar, BotonGuardar, BotonesPaso, FilaEnlace, FilaResumen, Frases, Progreso, useCapa, vibrar } from '../ui/piezas.jsx';
import { OpcionesUrgencia } from '../ui/urgencia.jsx';
import { useAbrir } from '../ui/ventana.jsx';
import { alLiberar } from '../ui/historia.js';
import { activoUnico, clasesDeCategoria, frasesDano } from '@logica/frases.js';
import { lugarCorto } from '@logica/unidades.js';
import { P } from '@logica/permisos.js';
import { plural } from '@logica/texto.js';
import { PRIORIDAD_FUERA_DE_SERVICIO } from '@logica/constantes.js';
import { MINUTOS_DESHACER_ENVIO, tiempoCorto } from '@logica/urgencia.js';
import { formatoHora } from '@logica/fechas.js';

const NOMBRE_PASO = { motel: 'Motel', lugar: 'Lugar', foto: 'Foto', que: 'Qué se dañó', revise: 'Revise y envíe' };
const Capa = ({ onAtras }) => { useCapa(onAtras); return null; };

export default function Reportar() {
  const { catalogo } = useApp();
  const [params, setParams] = useSearchParams();
  const ubicacionId = Number(params.get('ubicacion')) || null;
  // §10 El QR de la puerta trae solo la habitación: se pregunta qué quiere hacer. Lo demás entra directo a reportar
  const soloQr = ubicacionId && [...params.keys()].length === 1;
  if (soloQr) {
    const u = catalogo.ubicaciones.find((x) => x.id === ubicacionId);
    if (!u) return catalogo.ubicaciones.length ? <><Cabecera titulo="Reportar daño" volver="/" /><div className="contenido estrecho"><p className="suave">Ese código no corresponde a un lugar de sus moteles.</p></div></> : <Cargando />;
    return <MenuQr u={u} onReportar={() => setParams({ ubicacion: ubicacionId, nuevo: 1 }, { replace: true })} />;
  }
  // Sin la lista de moteles no se sabe por qué paso se empieza
  if (!catalogo.unidades.length) return <Cargando />;
  return <Pasos key={params.toString()} params={params} />;
}

function MenuQr({ u, onReportar }) {
  const { unidad, puede } = useApp();
  const [n, setN] = useState(null);
  useEffect(() => { api.get(`/api/ubicaciones/${u.id}/abiertos`).then((l) => setN(l.length)).catch(() => {}); }, [u.id]);
  return (
    <>
      <Cabecera titulo={nombreLugar(u, unidad(u.unidadId))} marca={<PillMotel id={u.unidadId} />} volver="/" />
      <div className="contenido estrecho">
        <button className="btn btn-accion btn-bloque" style={{ minHeight: 56 }} onClick={onReportar}><Icon n="camara" />Reportar daño</button>
        <div className="panel panel-cuerpo">
          <FilaEnlace to={`/ubicacion/${u.id}`} icono="tareas" titulo="Ver pendientes" nota={n == null ? 'De este lugar' : n ? plural(n, 'abierto', 'abiertos') : 'Ninguno abierto'} />
          {puede('chequeo') && <FilaPagina ruta={`/chequeo?ubicacion=${u.id}`} icono="lista" titulo="Lista de chequeo" nota="Revisar este lugar punto por punto" />}
          {puede('activos') && <FilaPagina ruta={`/activos?ubicacion=${u.id}`} icono="activo" titulo="Activos" nota="Equipos y muebles que hay aquí" />}
        </div>
      </div>
    </>
  );
}
function FilaPagina({ ruta, ...p }) { const nav = useNavigate(); return <FilaEnlace onClick={() => nav(ruta)} {...p} />; }

function Pasos({ params }) {
  const { usuario, catalogo, unidadesActivas: unidades, unidad: unidadDe, prioridad, ahora } = useApp();
  const nav = useNavigate();
  const abrirFicha = useAbrir();
  const avisar = useAvisos();
  const num = (k) => Number(params.get(k)) || null;
  const inicial = { ubicacion: num('ubicacion'), activo: num('activo'), rutina: num('rutina'), repite: num('repite'), categoria: num('categoria'), titulo: String(params.get('titulo') || '').slice(0, 80), compartida: params.has('compartida') };
  const eligeMotel = unidades.length > 1 && P.elegirUnidad(usuario);
  const PASOS = useMemo(() => (eligeMotel ? ['motel', 'lugar', 'foto', 'que', 'revise'] : ['lugar', 'foto', 'que', 'revise']), [eligeMotel]);

  // ---------- Borrador: si entra una llamada o se cierra la app no se pierde nada, y al volver siempre pregunta
  const borrador = useBorrador('reporte', true);
  const [guardado, setGuardado] = useState(() => borrador.leer());

  // §4 Con varios moteles no hay ninguno elegido de antemano: la persona siempre lo toca
  const de = (id) => catalogo.ubicaciones.find((u) => u.id === id && u.activa) || null;
  const uIni = de(inicial.ubicacion);
  const [unidadId, setUnidadId] = useState(() => uIni?.unidadId ?? (unidades.length === 1 ? unidades[0].id : null));
  const [ubicacionId, setUbicacionId] = useState(uIni?.id ?? null);
  const [paso, setPaso] = useState(() => (uIni ? 'foto' : PASOS[0]));
  const [origen, setOrigen] = useState({ rutina: inicial.rutina, repite: inicial.repite });
  const [fotos, setFotos] = useState([]);
  const [fotoDe, setFotoDe] = useState(null); // el lugar en que se tomaron las fotos
  const [categoriaId, setCategoriaId] = useState(inicial.categoria);
  const [equipoId, setEquipoId] = useState(inicial.activo);
  const [titulo, setTitulo] = useState(inicial.titulo);
  const [descripcion, setDescripcion] = useState('');
  const [verDescripcion, setVerDescripcion] = useState(false);
  const [prio, setPrio] = useState(null);
  const [fuera, setFuera] = useState(false);
  const [motivoPrioridad, setMotivoPrioridad] = useState('');
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [equipos, setEquipos] = useState([]);
  const [abiertos, setAbiertos] = useState([]);
  const [otroDano, setOtroDano] = useState(false);
  const [cambiarQue, setCambiarQue] = useState(false); // vuelve a mostrar las categorías
  const [sinSaber, setSinSaber] = useState(false); // «No sé cuál es»
  const [volver, setVolver] = useState(false); // está corrigiendo un dato desde el resumen: al terminar vuelve allá
  const [enviando, setEnviando] = useState(false);
  const [fin, setFin] = useState(null);
  const [pregunta, setPregunta] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const [lector, setLector] = useState(false);
  const [areas, setAreas] = useState(false);
  const titulo1 = useRef(null);

  const ubicacion = de(ubicacionId);
  const categorias = catalogo.categorias.filter((c) => c.activa);
  const categoria = categorias.find((c) => c.id === categoriaId);
  const activo = equipos.find((x) => x.id === equipoId);
  const i = PASOS.indexOf(paso);
  const irA = useCallback((p) => { setPaso(p); window.scrollTo?.(0, 0); setTimeout(() => titulo1.current?.focus({ preventScroll: true }), 0); }, []);
  const textoLugar = (uniId, ubId) => { const u = de(ubId); const m = unidadDe(u?.unidadId ?? uniId); return [m?.nombre, u && nombreLugar(u, m)].filter(Boolean).join(', '); };
  const lugarTexto = ubicacion ? nombreLugar(ubicacion, unidadDe(ubicacion.unidadId)) : '';

  // ---------- Guardar y retomar
  const aplicar = async (b) => {
    const l = await leerFotosBorrador(b.fotos, b.t);
    const ub = de(b.ubicacionId);
    setUnidadId(ub?.unidadId ?? b.unidadId ?? (unidades.length === 1 ? unidades[0].id : null)); setUbicacionId(ub?.id ?? null);
    setCategoriaId(b.categoriaId || null); setEquipoId(ub ? b.equipoId || null : null); setTitulo(b.titulo || ''); setDescripcion(b.descripcion || ''); setVerDescripcion(!!b.descripcion);
    setPrio(b.prio || null); setFuera(!!b.fuera); setMotivoPrioridad(b.motivoPrioridad || ''); setOrigen({ rutina: b.rutina || null, repite: b.repite || null }); setOtroDano(!!b.otroDano);
    setFotos(l); setFotoDe(b.fotoDe || null); setGuardado(null);
    irA(!ub ? (b.unidadId && PASOS.includes('motel') ? 'lugar' : PASOS[0]) : !l.length ? 'foto' : PASOS.includes(b.paso) ? b.paso : 'que');
    if (inicial.compartida) { tomarCompartidas(); avisar('La foto que compartió no se agregó. Puede elegirla de la galería.'); }
  };
  /** Borra los datos y las fotos de un borrador, en el celular y en el servidor. */
  const descartar = (lista) => { borrador.borrar(); descartarFotos(lista); };
  const algo = !!(fotos.length || (ubicacionId && ubicacionId !== inicial.ubicacion) || titulo.trim() !== inicial.titulo.trim() || (categoriaId && categoriaId !== inicial.categoria && !inicial.activo));
  const callar = !algo || !!fin || !!guardado || saliendo;
  useEffect(() => {
    if (!algo && !fin && !guardado && !saliendo) borrador.borrar(); // quitó lo que había puesto: no queda nada por retomar
    if (callar) return;
    borrador.guardar({ t: Date.now(), paso, unidadId, ubicacionId, categoriaId, equipoId, titulo, descripcion, prio, fuera, motivoPrioridad, fotoDe, otroDano, ...origen, fotos: fotosParaBorrador(fotos) });
  }, [callar, algo, fin, guardado, saliendo, paso, unidadId, ubicacionId, categoriaId, equipoId, titulo, descripcion, prio, fuera, motivoPrioridad, fotoDe, otroDano, origen, fotos, borrador]);
  const guardadas = useRef(new Set());
  useEffect(() => { if (!fin) for (const f of fotos) if (f.archivo && !guardadas.current.has(f.clave)) { guardadas.current.add(f.clave); guardarFotoBorrador(f); } }, [fotos, fin]);

  // ---------- La foto y el lugar van juntos: si cambia el lugar, hay que confirmarla
  useEffect(() => { if (!fotos.length) { if (fotoDe) setFotoDe(null); } else if (!fotoDe && ubicacionId) setFotoDe(ubicacionId); }, [fotos.length, fotoDe, ubicacionId]);
  const dudaFoto = fotos.length > 0 && !!fotoDe && !!ubicacionId && fotoDe !== ubicacionId;

  // Foto compartida desde WhatsApp
  const { elegir: agregarFotos } = useFotos(setFotos, 3, fotos.length);
  const pidioCompartida = useRef(false);
  useEffect(() => {
    if (!inicial.compartida || guardado || pidioCompartida.current) return;
    pidioCompartida.current = true;
    tomarCompartidas().then((l) => { if (l.length) agregarFotos(l); else if (!fotos.length) avisar('No llegó la foto. Tómela o búsquela en la galería.', 'error'); });
  }, [guardado]); // eslint-disable-line react-hooks/exhaustive-deps
  // Un QR abierto antes de que llegara el catálogo
  const unaVez = useRef(false);
  useEffect(() => { if (inicial.ubicacion && !ubicacionId && !guardado && !unaVez.current) { const u = de(inicial.ubicacion); if (u) { unaVez.current = true; setUnidadId(u.unidadId); setUbicacionId(u.id); irA('foto'); } } }); // eslint-disable-line react-hooks/exhaustive-deps

  // Pendientes abiertos del lugar (para no repetir) y sus activos
  useEffect(() => {
    setAbiertos([]); setEquipos([]);
    if (!ubicacionId) return;
    let vivo = true;
    api.get(`/api/ubicaciones/${ubicacionId}/abiertos`).then((l) => { if (vivo) setAbiertos(l); }).catch(() => {});
    api.get(`/api/activos?ubicacion=${ubicacionId}`).then((l) => { if (vivo) setEquipos(l.filter((x) => x.estado !== 'dado_de_baja')); }).catch(() => {});
    return () => { vivo = false; };
  }, [ubicacionId]);
  useEffect(() => { if (ubicacion && ubicacion.clase !== 'habitacion') setFuera(false); }, [ubicacion]);
  // El activo llega de la hoja de vida: su categoría queda puesta
  const categoriaDe = (a) => categorias.find((c) => clasesDeCategoria(c.nombre).includes(a.claseSigla));
  useEffect(() => { if (inicial.activo && activo && !categoriaId) setCategoriaId(categoriaDe(activo)?.id ?? null); }, [activo]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Ir y volver. Anterior nunca borra lo ya llenado
  const repetido = categoriaId && !otroDano && !origen.repite && !origen.rutina ? abiertos.find((r) => r.categoriaId === categoriaId) : null;
  const hecho = { motel: !!unidadId, lugar: !!ubicacion, foto: fotos.length > 0, que: !!categoriaId && titulo.trim().length >= 3 && !repetido };
  const avanzar = (h = hecho) => {
    if (!volver) { irA(PASOS[i + 1]); return; }
    const pendiente = PASOS.slice(0, -1).find((p) => !h[p]);
    if (!pendiente) setVolver(false);
    irA(pendiente || 'revise');
  };
  const anterior = () => {
    if (volver && PASOS.slice(0, -1).every((p) => hecho[p])) { setVolver(false); irA('revise'); } else if (i > 0) irA(PASOS[i - 1]); else if (algo) setPregunta(true);
  };
  const corregir = (p) => { setVolver(true); irA(p); };
  /** Un paso ya hecho (o al que solo le faltaba pasar) se puede tocar en la barra. */
  const puedeIr = (p) => PASOS.slice(0, PASOS.indexOf(p)).every((x) => hecho[x]);
  const irPaso = (p) => { if (p === 'revise') setVolver(false); irA(p); };

  const elegirMotel = (id) => {
    vibrar(10);
    const mismo = id === ubicacion?.unidadId;
    setUnidadId(id);
    if (!mismo) { setUbicacionId(null); setEquipoId(null); setAreas(false); }
    irA('lugar');
  };
  const elegirLugar = (id) => {
    const u = de(id);
    if (!u) return;
    vibrar(10);
    setUnidadId(u.unidadId); setUbicacionId(u.id); setAreas(false);
    if (id !== ubicacionId) { setEquipoId(null); setSinSaber(false); setOtroDano(false); }
    recordarLugar(usuario.id, u.id);
    if (volver) avanzar({ ...hecho, motel: true, lugar: true }); else irA('foto');
  };
  const deCategoria = (id) => equipos.filter((a) => clasesDeCategoria(categorias.find((c) => c.id === id)?.nombre || '').includes(a.claseSigla));
  const ponerCategoria = (id, equipo) => {
    vibrar(10);
    if (id !== categoriaId) { setTitulo((t) => (frasesDano(categoria?.nombre || '').includes(t) ? '' : t)); setOtroDano(false); }
    setCategoriaId(id); setEquipoId(equipo); setSinSaber(false); setCambiarQue(false);
    window.scrollTo?.(0, 0);
  };
  const elegirCategoria = (id) => ponerCategoria(id, id === categoriaId ? equipoId : activoUnico(equipos, categorias.find((x) => x.id === id).nombre)?.id ?? null);
  const elegirActivo = (a) => { const c = categoriaDe(a)?.id ?? categoriaId; if (c) ponerCategoria(c, a.id); else { setEquipoId(a.id); vibrar(10); } };

  // 6.1: fuera de servicio es «Muy urgente»; otra prioridad pide el motivo
  const pideMotivo = fuera && prio && prio !== PRIORIDAD_FUERA_DE_SERVICIO;
  const procesando = fotos.some((f) => ['procesando', 'subiendo'].includes(f.estado));
  const faltaPaso = { motel: 'Elija el motel.', lugar: 'Elija el lugar.', foto: 'Falta la foto.', que: !categoriaId ? 'Elija qué se dañó.' : repetido ? 'Diga si es el mismo daño.' : 'Toque una frase o escriba qué le pasa.' };
  const falta = faltaPaso[PASOS.slice(0, -1).find((p) => !hecho[p])] || (dudaFoto ? 'Confirme la foto.' : !prio ? 'Falta qué tan urgente es.'
    : usuario.compartido && !nombre.trim() ? 'Falta su nombre.' : pideMotivo && motivoPrioridad.trim().length < 5 ? 'Falta por qué no es muy urgente.'
      : fotos.some((f) => f.estado === 'error') ? 'Una foto no subió: toque Cambiar para verla.' : procesando ? 'Subiendo la foto…' : null);

  /** Fotos con su número; las que quedaron en el celular se intentan subir de una vez. */
  const idsAlDia = async () => {
    const ids = [];
    for (const f of fotos) { if (f.id) ids.push(f.id); else { const { id } = await api.foto(f); f.id = id; ids.push(id); } }
    return ids;
  };
  const terminar = (f) => { borrador.borrar(); borrarFotosBorrador(fotos); guardadas.current.clear(); setVolver(false); setFin({ ...f, hasta: Date.now() + MINUTOS_DESHACER_ENVIO * 60000 }); vibrar(30); window.scrollTo?.(0, 0); };
  const enviar = async () => {
    if (falta || enviando) return;
    setEnviando(true);
    const datos = {
      unidadId, ubicacionId, categoriaId, titulo: titulo.trim(), descripcion: descripcion.trim() || null, prioridad: prio,
      fueraDeServicio: fuera, equipoId: equipoId || null, nombreReportante: usuario.compartido ? nombre.trim() : null,
      motivoPrioridad: pideMotivo ? motivoPrioridad.trim() : null, ...(origen.rutina ? { rutinaId: origen.rutina } : {}), ...(origen.repite ? { repiteId: origen.repite } : {}),
    };
    if (usuario.compartido) guardarLocal('logbook:nombre-reportante', nombre.trim());
    try {
      if (!navigator.onLine) throw Object.assign(new Error('sin señal'), { offline: true });
      const r = await api.post('/api/reportes', { ...datos, fotos: await idsAlDia() });
      terminar({ codigo: r.codigo, id: r.id });
    } catch (e) {
      if (e.offline || esSinConexion(e)) {
        const colaId = await guardarEnCola({ datos: { ...datos, capturadoEn: new Date().toISOString() }, fotos: fotosParaCola(fotos), etiqueta: `${unidadDe(unidadId)?.nombre || ''} · ${lugarCorto({ ubicacion: ubicacion.nombre, ubicacionClase: ubicacion.clase })} · ${titulo.trim()}` });
        terminar({ colaId });
      } else avisar(e.message, 'error');
    } finally { setEnviando(false); }
  };
  // Lo guardado sin señal se envió mientras la persona seguía aquí: ya tiene número
  useEffect(() => {
    if (!fin?.colaId) return undefined;
    const f = (e) => { if (e.detail.colaId === fin.colaId) setFin({ codigo: e.detail.codigo, id: e.detail.id, hasta: Date.now() + MINUTOS_DESHACER_ENVIO * 60000 }); };
    window.addEventListener('logbook:cola-enviado', f);
    return () => window.removeEventListener('logbook:cola-enviado', f);
  }, [fin?.colaId]);
  const deshacerEnvio = async () => {
    setEnviando(true);
    try {
      if (fin.colaId) {
        if (!(await listarCola()).some((x) => x.id === fin.colaId)) throw new Error('Se acaba de enviar. Intente de nuevo.');
        await quitarDeCola(fin.colaId);
      } else await api.post(`/api/reportes/${fin.id}/deshacer-envio`);
      setFin(null); irA('revise');
      avisar('Envío deshecho. Corrija y envíe otra vez, o toque la X para descartarlo.');
    } catch (e) { avisar(e.message, 'error'); } finally { setEnviando(false); }
  };
  const [comentario, setComentario] = useState('');
  const comentar = async () => {
    setEnviando(true);
    try {
      if (usuario.compartido) guardarLocal('logbook:nombre-reportante', nombre.trim());
      await api.post(`/api/reportes/${repetido.id}/comentarios`, { texto: comentario.trim() || 'Lo volvieron a reportar: sigue igual.', fotos: await idsAlDia(), ...(usuario.compartido ? { nombre: nombre.trim() } : {}) });
      terminar({ codigo: repetido.codigo, id: repetido.id, comentario: true });
    } catch (e) { avisar(e.message, 'error'); } finally { setEnviando(false); }
  };

  /** Otro reporte desde cero: nunca lleva la foto ni los datos del anterior. */
  const otroAqui = () => {
    setFotos([]); setFotoDe(null); setCategoriaId(null); setEquipoId(null); setTitulo(''); setDescripcion(''); setVerDescripcion(false); setPrio(null); setFuera(false); setMotivoPrioridad(''); setComentario('');
    setOtroDano(false); setSinSaber(false); setCambiarQue(false); setOrigen({ rutina: null, repite: null }); setFin(null);
    api.get(`/api/ubicaciones/${ubicacionId}/abiertos`).then(setAbiertos).catch(() => {});
    irA('foto');
  };
  const salir = () => { setSaliendo(true); setPregunta(false); alLiberar(() => (window.history.state?.idx > 0 ? nav(-1) : nav('/', { replace: true }))); };
  const resumen = `${[textoLugar(unidadId, ubicacionId), fotos.length ? `con ${plural(fotos.length, 'foto', 'fotos')}` : ''].filter(Boolean).join(', ')}`;

  if (guardado) {
    const donde = textoLugar(guardado.unidadId, guardado.ubicacionId);
    return (
      <div className="contenido estrecho paso-pantalla">
        <h1 tabIndex={-1}>Tiene un reporte sin enviar</h1>
        <div className="panel panel-cuerpo borrador-hallado">
          <strong>{[donde, `hace ${tiempoCorto(ahora - (guardado.t || ahora))}`].filter(Boolean).join(', ')}</strong>
          <span className="suave">{[guardado.titulo, guardado.fotos?.length ? `Con ${plural(guardado.fotos.length, 'foto', 'fotos')}` : 'Sin foto'].filter(Boolean).join(' · ')}</span>
        </div>
        <p className="tenue peq">Si empieza uno nuevo, este se borra con sus fotos.</p>
        <BarraAccion>
          <button className="btn" onClick={() => { descartar(guardado.fotos || []); setGuardado(null); }}>Empezar uno nuevo</button>
          <button className="btn btn-primario" disabled={!catalogo.ubicaciones.length} onClick={() => aplicar(guardado)}>Continuar</button>
        </BarraAccion>
      </div>
    );
  }

  if (fin) {
    const sePuede = !fin.comentario && ahora < fin.hasta;
    return (
      <div className="contenido estrecho paso-pantalla">
        <div className="fin-reporte">
          <span className="marca-lista"><Icon n={fin.colaId ? 'nube' : 'check'} t={36} /></span>
          <p className="suave">{fin.colaId ? 'Por enviar: guardado en el celular. Se envía solo al volver la señal.' : fin.comentario ? `Se agregó al pendiente ${fin.codigo}` : `Reporte ${fin.codigo} enviado`}</p>
          <PillMotel id={unidadId} />
          <div className="lugar-fin">{lugarTexto}</div>
          <p>{fin.comentario ? '' : titulo}</p>
          {sePuede && <><button className="btn" disabled={enviando} aria-busy={enviando} onClick={deshacerEnvio}><Icon n="deshacer" />Deshacer envío</button>
            <p className="tenue peq">{fin.colaId ? 'Puede corregirlo mientras no se haya enviado.' : `Hasta las ${formatoHora(fin.hasta)}, mientras nadie lo haya tomado.`}</p></>}
        </div>
        <BarraAccion>
          {origen.rutina ? <button className="btn" onClick={() => nav(`/rutina/${origen.rutina}`, { replace: true })}>Volver a la rutina</button> : <button className="btn" onClick={otroAqui}>Reportar otro aquí</button>}
          {fin.id ? <button className="btn btn-primario" onClick={() => abrirFicha(`/pendiente/${fin.id}`)}>Ver reporte</button> : <button className="btn btn-primario" onClick={() => nav('/', { replace: true })}>Listo</button>}
        </BarraAccion>
        <button className="btn btn-fantasma" onClick={() => nav('/', { replace: true })}>Ir al inicio</button>
      </div>
    );
  }

  const miniatura = (onClick) => <button type="button" className="foto-chica foto-paso" aria-label="Ver o cambiar la foto" onClick={onClick}>{fotos[0]?.vista && <img src={fotos[0].vista} alt="" />}</button>;
  const contexto = unidadId && !['motel', 'revise'].includes(paso) && (
    <div className="paso-lugar">
      <PillMotel id={unidadId} />
      {ubicacion && paso !== 'lugar' && <strong>{lugarTexto}</strong>}
      {paso === 'lugar' && eligeMotel && <button type="button" className="enlace" onClick={() => irA('motel')}>Cambiar motel</button>}
      {paso === 'que' && fotos.length > 0 && <span className="paso-foto">{miniatura(() => irA('foto'))}<button type="button" className="enlace" aria-label="Cambiar foto" onClick={() => irA('foto')}>Cambiar</button></span>}
    </div>
  );
  const h1 = (t) => <h1 ref={titulo1} tabIndex={-1}>{t}</h1>;
  const opcionActivo = (a) => (
    <button key={a.id} type="button" className="opcion-activo" aria-pressed={equipoId === a.id} onClick={() => elegirActivo(a)}>
      {a.fotoId ? <img className="foto-equipo" src={`/api/documentos/${a.fotoId}?m=1`} alt="" loading="lazy" /> : <span className="foto-equipo"><Icon n={iconoClase(a.clase)} t={24} /></span>}
      <span className="crece">{a.clase}<small>{[a.marca, a.modelo].filter(Boolean).join(' ') || a.codigo}</small></span>{equipoId === a.id && <Icon n="check" />}
    </button>
  );
  const suyos = categoriaId ? deCategoria(categoriaId) : [];
  const queSeDano = activo ? `${activo.clase}${activo.marca ? ` ${activo.marca}` : ''}` : categoria?.nombre;
  const ultimos = recientes(usuario.id).map(de).filter((u) => u && (!unidadId || u.unidadId === unidadId)).slice(0, 4);
  const conQr = () => <button className="btn btn-bloque" onClick={() => setLector(true)}><Icon n="qr" />Escanear el QR de la puerta</button>;
  const campoNombre = usuario.compartido && <label className="campo"><span>¿Quién reporta?</span>
    <input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Su nombre" autoComplete="name" maxLength={80} /></label>;
  const siguiente = <button className="btn btn-primario" disabled={!hecho[paso]} onClick={() => (paso === 'motel' ? irA('lugar') : avanzar())}>{volver && paso !== 'motel' ? 'Listo' : 'Siguiente'}</button>;

  return (
    <>
      {(i > 0 || algo) && !saliendo && !pregunta && <Capa key={paso} onAtras={() => { if (!lector) anterior(); }} />}
      <header className="pasos-cab">
        <div className="fila">
          <button className="btn btn-icono btn-fantasma" onClick={() => (algo ? setPregunta(true) : salir())} aria-label="Cerrar"><Icon n="cerrar" /></button>
          <Progreso pasos={PASOS.map((p) => [p, NOMBRE_PASO[p]])} actual={i} puede={puedeIr} onIr={irPaso} />
        </div>
      </header>
      <div className="contenido estrecho paso-pantalla">
        {contexto}
        {(origen.repite || origen.rutina) && <p className="tenue peq">{origen.repite ? 'Volvió a fallar: queda unido al reporte anterior.' : 'Encontrado en una rutina.'}</p>}

        {paso === 'motel' && <>
          {h1('¿En qué motel?')}
          <BotonesMotel valor={unidadId} onCambio={elegirMotel} />
          {conQr()}
        </>}

        {paso === 'lugar' && <>
          {h1('¿Dónde es el daño?')}
          {conQr()}
          {!areas && ultimos.length > 0 && <><h2>Últimos usados</h2>
            <div className="recientes">{ultimos.map((u) => <button key={u.id} className="con-motel" style={estiloMotel(unidadDe(u.unidadId)?.color)} onClick={() => elegirLugar(u.id)}>{nombreLugar(u, unidadDe(u.unidadId))}{!unidadId && <small>{unidadDe(u.unidadId)?.nombre}</small>}</button>)}</div></>}
          <RejillaLugares key={`${unidadId}-${areas}`} fijo unidadId={unidadId} valor={ubicacionId} onElegir={elegirLugar} filtro={areas ? esArea : esHabitacion} sinNotas />
          <button className="btn btn-fantasma" onClick={() => setAreas(!areas)}>{areas ? 'Es una habitación' : 'Es un área, no una habitación'}</button>
        </>}

        {paso === 'foto' && <>
          {h1('Foto del daño')}
          <CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={1} />
        </>}

        {paso === 'que' && (repetido ? <>
          {h1('Ya está reportado algo así')}
          <FilaEnlace className="opcion-activo" onClick={() => abrirFicha(`/pendiente/${repetido.id}`)} icono={repetido.categoriaIcono} titulo={repetido.titulo} nota={<>{repetido.codigo} · {repetido.responsable || 'Sin asignar'}</>} der={<PillEstado estado={repetido.estado} />} />
          <button className="btn btn-bloque" onClick={() => setOtroDano(true)}>Es otro daño</button>
          <label className="campo"><span>¿Algo que agregar? (opcional)</span><textarea className="entrada" rows={2} maxLength={500} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Ej.: ahora gotea más" /></label>
          {campoNombre}
          <button className="btn btn-fantasma" onClick={() => { setCategoriaId(null); setEquipoId(null); }}>Elegir otra categoría</button>
        </> : <>
          {h1('¿Qué se dañó?')}
          {categoriaId && !cambiarQue ? (
            <div className="opcion-activo elegido"><span className="foto-equipo"><Icon n={activo ? iconoClase(activo.clase) : categoria?.icono} t={24} /></span><strong className="crece">{queSeDano}</strong><button type="button" className="enlace" onClick={() => setCambiarQue(true)}>Cambiar</button></div>
          ) : <>
            <div className="categorias" role="radiogroup" aria-label="Categoría">
              {categorias.map((c) => <button key={c.id} role="radio" aria-checked={c.id === categoriaId} aria-pressed={c.id === categoriaId} onClick={() => elegirCategoria(c.id)}><Icon n={c.icono} t={26} />{c.nombre}</button>)}
            </div>
            {equipos.length > 0 && <><h2>Lo que hay en {lugarTexto}</h2><div className="opciones-activo">{equipos.map(opcionActivo)}</div></>}
          </>}
          {categoriaId && !cambiarQue && <>
            {suyos.length > 1 && !equipoId && !sinSaber && <><h2>¿Cuál de estos?</h2><div className="opciones-activo">{suyos.map(opcionActivo)}<button type="button" className="btn btn-fantasma" onClick={() => setSinSaber(true)}>No sé cuál es</button></div></>}
            <h2 className="pregunta">¿Qué le pasa?</h2>
            <Frases lista={frasesDano(categoria?.nombre || '')} elegida={titulo} onElegir={setTitulo} />
            <div className="fila">
              <input className="entrada crece" maxLength={80} placeholder="O escríbalo aquí" aria-label="Qué le pasa" value={titulo} onChange={(e) => setTitulo(e.target.value)} enterKeyHint="done" />
              <BotonDictar onTexto={(t) => { setTitulo(t.slice(0, 80)); if (t.length > 80) { setDescripcion(t); setVerDescripcion(true); } }} />
            </div>
            {verDescripcion ? (
              <label className="campo"><span>Más detalle (opcional)</span><textarea className="entrada" rows={3} maxLength={1000} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Desde cuándo, qué se intentó…" /></label>
            ) : <button className="btn btn-fantasma" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => setVerDescripcion(true)}><Icon n="mas" />Agregar detalle</button>}
          </>}
        </>)}

        {paso === 'revise' && <>
          {h1('Revise y envíe')}
          <div className="resumen">
            <FilaResumen etiqueta="Lugar" onCambiar={() => corregir('lugar')}>{textoLugar(unidadId, ubicacionId)}</FilaResumen>
            <FilaResumen etiqueta="Foto" foto={miniatura(() => corregir('foto'))} onCambiar={() => corregir('foto')}>{plural(fotos.length, 'foto', 'fotos')}</FilaResumen>
            <FilaResumen etiqueta="Qué se dañó" onCambiar={() => { setCambiarQue(true); corregir('que'); }}>{queSeDano}</FilaResumen>
            <FilaResumen etiqueta="Qué le pasa" onCambiar={() => { setCambiarQue(false); corregir('que'); }}>{titulo}{descripcion.trim() && <small>{descripcion}</small>}</FilaResumen>
          </div>
          <h2 className="pregunta">¿Qué tan urgente es?</h2>
          <OpcionesUrgencia valor={prio} onCambio={(p) => { vibrar(10); setPrio(p); }} />
          {ubicacion?.clase === 'habitacion' && P.fueraServicio(usuario) && (
            <label className="interruptor">
              <span><strong>¿Habitación fuera de servicio?</strong><span className="tenue peq" style={{ display: 'block' }}>Queda bloqueada hasta que se revise el arreglo.</span></span>
              <input type="checkbox" checked={fuera} onChange={(e) => { setFuera(e.target.checked); if (e.target.checked) setPrio(PRIORIDAD_FUERA_DE_SERVICIO); }} />
            </label>
          )}
          {pideMotivo && <label className="campo"><span>La habitación queda fuera de servicio: ¿por qué no es «Muy urgente»?</span>
            <textarea className="entrada" rows={2} maxLength={300} value={motivoPrioridad} onChange={(e) => setMotivoPrioridad(e.target.value)} placeholder="Ej.: hay otras habitaciones libres" /></label>}
          {campoNombre}
        </>}

        <BarraAccion nota={paso === 'revise' ? falta || `Tiempo objetivo: ${prioridad(prio)?.horasObjetivo} h` : paso === 'que' && repetido && usuario.compartido && !nombre.trim() ? 'Escriba su nombre.' : null}>
          <BotonesPaso onAnterior={i > 0 || volver ? anterior : null}>
            {paso === 'revise' ? <BotonGuardar clase="btn-accion" texto="Enviar reporte" textoEnviando="Enviando…" enviando={enviando} disabled={enviando || !!falta} onClick={enviar} />
              : paso === 'que' && repetido ? <BotonGuardar texto="Agregar a ese reporte" enviando={enviando} textoEnviando="Enviando…" disabled={enviando || procesando || (usuario.compartido && !nombre.trim())} onClick={comentar} /> : siguiente}
          </BotonesPaso>
        </BarraAccion>
      </div>

      {pregunta && (
        <Modal titulo="¿Salir de este reporte?" sinPreguntar onCerrar={() => setPregunta(false)} descripcion={`${resumen ? `${resumen}. ` : ''}Todavía no se ha enviado.`}>
          <div className="pila-chica opciones-salir">
            <button className="btn btn-primario btn-bloque" data-foco onClick={() => setPregunta(false)}>Seguir con el reporte</button>
            <button className="btn btn-bloque" onClick={() => { salir(); avisar('Guardado en este equipo. Lo encuentra al tocar Reportar daño.'); }}>Guardar para después</button>
            <button className="btn btn-peligro btn-bloque" onClick={() => { descartar(fotos); salir(); avisar('Reporte descartado.'); }}>Descartar reporte</button>
          </div>
        </Modal>
      )}
      {dudaFoto && !pregunta && (
        <Modal titulo="¿La foto sigue siendo de este lugar?" descripcion={`Ahora es ${textoLugar(unidadId, ubicacionId)}. La foto se tomó en ${textoLugar(null, fotoDe) || 'otro lugar'}.`} sinCerrar onCerrar={() => {}}
          pie={<><button className="btn" onClick={() => { descartarFotos(fotos); setFotos([]); irA('foto'); }}>No, cambiarla</button><button className="btn btn-primario" data-foco onClick={() => setFotoDe(ubicacionId)}>Sí, es de aquí</button></>}>
          <div className="foto-previa">{fotos[0].vista && <img src={fotos[0].vista} alt="Foto del reporte" />}</div>
          {fotos.length > 1 && <p className="tenue peq">Son {fotos.length} fotos.</p>}
        </Modal>
      )}
      {lector && <LectorQR onCerrar={() => setLector(false)} onLeer={(t) => {
        const id = ubicacionDeQR(t);
        if (!id) return false;
        setLector(false);
        if (de(id)) elegirLugar(id); else avisar('Ese código no es de un lugar de sus moteles.', 'error');
        return true;
      }} />}
    </>
  );
}
const esArea = (u) => u.clase === 'area';
const esHabitacion = (u) => u.clase === 'habitacion';

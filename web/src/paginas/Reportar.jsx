// §4 Reportar un daño en menos de 30 segundos: un paso por pantalla y avance solo al elegir.
// 1 Motel · 2 Lugar · 3 Foto · 4 ¿Qué se dañó? · 5 Detalle. El QR de la habitación llena los dos primeros.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, esSinConexion } from '../api.js';
import { useApp, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoFotos, Cargando, PillEstado, useAvisos, useFotos } from '../ui/componentes.jsx';
import { guardarEnCola } from '../ui/cola.js';
import { useBorrador } from '../ui/borrador.js';
import { borrarFotosBorrador, guardarFotoBorrador, leerFotosBorrador, tomarCompartidas } from '../ui/fotosGuardadas.js';
import { recientes, recordarLugar } from '../ui/recientes.js';
import { BotonesMotel, PillMotel, estiloMotel } from '../ui/motel.jsx';
import { RejillaLugares, nombreLugar } from '../ui/lugares.jsx';
import { LectorQR, ubicacionDeQR } from '../ui/lectorQR.jsx';
import { iconoClase } from '../ui/iconoClase.js';
import { BarraAccion, BotonDictar, BotonGuardar, FilaEnlace, Frases, useCapa, vibrar } from '../ui/piezas.jsx';
import { useAbrir } from '../ui/ventana.jsx';
import { alLiberar } from '../ui/historia.js';
import { activoUnico, clasesDeCategoria, frasesDano } from '@logica/frases.js';
import { lugarCorto } from '@logica/unidades.js';
import { P } from '@logica/permisos.js';
import { plural } from '@logica/texto.js';
import { PRIORIDAD_FUERA_DE_SERVICIO } from '@logica/constantes.js';

const RECIEN = 20 * 60000; // un reporte dejado hace menos de 20 minutos sigue solo donde iba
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
  const { usuario, catalogo, unidadesActivas: unidades, unidad: unidadDe, prioridad } = useApp();
  const nav = useNavigate();
  const abrirFicha = useAbrir();
  const avisar = useAvisos();
  const num = (k) => Number(params.get(k)) || null;
  const inicial = { ubicacion: num('ubicacion'), activo: num('activo'), rutina: num('rutina'), repite: num('repite'), categoria: num('categoria'), titulo: String(params.get('titulo') || '').slice(0, 80), compartida: params.has('compartida') };
  const eligeMotel = unidades.length > 1 && P.elegirUnidad(usuario);
  const PASOS = useMemo(() => (eligeMotel ? ['motel', 'lugar', 'foto', 'que', 'detalle'] : ['lugar', 'foto', 'que', 'detalle']), [eligeMotel]);

  // ---------- Borrador: si entra una llamada o se cierra la app, sigue donde iba
  const borrador = useBorrador('reporte');
  const conDatos = !!(inicial.ubicacion || inicial.titulo || inicial.compartida);
  const [guardado] = useState(() => (conDatos ? null : borrador.leer()));
  const seguirSolo = guardado && Date.now() - (guardado.t || 0) < RECIEN;
  const [ofrecer, setOfrecer] = useState(() => !!guardado && !seguirSolo);

  // §4 Con varios moteles no hay ninguno elegido de antemano: la persona siempre lo toca
  const de = (id) => catalogo.ubicaciones.find((u) => u.id === id && u.activa) || null;
  const uIni = de(inicial.ubicacion);
  const [unidadId, setUnidadId] = useState(() => uIni?.unidadId ?? (unidades.length === 1 ? unidades[0].id : null));
  const [ubicacionId, setUbicacionId] = useState(uIni?.id ?? null);
  const [paso, setPaso] = useState(() => (uIni ? 'foto' : PASOS[0]));
  const [fotos, setFotos] = useState([]);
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
  const [enviando, setEnviando] = useState(false);
  const [fin, setFin] = useState(null);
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
  const atras = () => { if (lector) return; if (i > 0) irA(PASOS[i - 1]); };

  const aplicar = useCallback(async (b) => {
    setOfrecer(false);
    const ub = catalogo.ubicaciones.find((u) => u.id === b.ubicacionId && u.activa);
    setUnidadId(ub?.unidadId ?? b.unidadId ?? null); setUbicacionId(ub?.id ?? null);
    setCategoriaId(b.categoriaId || null); setEquipoId(b.equipoId || null); setTitulo(b.titulo || ''); setDescripcion(b.descripcion || ''); setVerDescripcion(!!b.descripcion); setPrio(b.prio || null);
    const l = await leerFotosBorrador(b.fotos);
    setFotos(l);
    irA(!ub ? (b.unidadId ? 'lugar' : PASOS[0]) : !l.length ? 'foto' : PASOS.includes(b.paso) ? b.paso : 'que');
  }, [catalogo.ubicaciones, irA, PASOS]);
  const unaVez = useRef(false);
  useEffect(() => { if (seguirSolo && !unaVez.current && catalogo.ubicaciones.length) { unaVez.current = true; aplicar(guardado); } }, [seguirSolo, guardado, aplicar, catalogo.ubicaciones.length]);
  const algo = !!(ubicacionId || fotos.length || titulo.trim() || categoriaId);
  useEffect(() => {
    if (!algo || fin || ofrecer) return;
    borrador.guardar({ t: Date.now(), paso, unidadId, ubicacionId, categoriaId, equipoId, titulo, descripcion, prio, fotos: fotos.map((f) => ({ clave: f.clave, id: f.id })) });
  }, [algo, fin, ofrecer, paso, unidadId, ubicacionId, categoriaId, equipoId, titulo, descripcion, prio, fotos, borrador]);
  const guardadas = useRef(new Set());
  useEffect(() => { for (const f of fotos) if (f.archivo && !guardadas.current.has(f.clave)) { guardadas.current.add(f.clave); guardarFotoBorrador(f); } }, [fotos]);
  const olvidar = () => { borrador.borrar(); borrarFotosBorrador(); };

  // Foto compartida desde WhatsApp
  const { elegir: agregarFotos, subir } = useFotos(setFotos, 3, fotos.length);
  useEffect(() => { if (inicial.compartida) tomarCompartidas().then((l) => { if (l.length) agregarFotos(l); else avisar('No llegó la foto. Tómela o búsquela en la galería.', 'error'); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Un QR abierto antes de que llegara el catálogo
  useEffect(() => { if (inicial.ubicacion && !ubicacionId && !unaVez.current) { const u = de(inicial.ubicacion); if (u) { unaVez.current = true; setUnidadId(u.unidadId); setUbicacionId(u.id); irA('foto'); } } }); // eslint-disable-line react-hooks/exhaustive-deps

  // Pendientes abiertos del lugar (para no repetir) y sus activos
  useEffect(() => {
    setAbiertos([]); setEquipos([]); setOtroDano(false);
    if (!ubicacionId) return;
    api.get(`/api/ubicaciones/${ubicacionId}/abiertos`).then(setAbiertos).catch(() => {});
    api.get(`/api/activos?ubicacion=${ubicacionId}`).then((l) => setEquipos(l.filter((x) => x.estado !== 'dado_de_baja'))).catch(() => {});
  }, [ubicacionId]);
  useEffect(() => { if (ubicacion && ubicacion.clase !== 'habitacion') setFuera(false); }, [ubicacion]);
  // El activo llega de la hoja de vida: su categoría queda puesta
  const categoriaDe = (a) => categorias.find((c) => clasesDeCategoria(c.nombre).includes(a.claseSigla));
  useEffect(() => { if (inicial.activo && activo && !categoriaId) setCategoriaId(categoriaDe(activo)?.id ?? null); }, [activo]); // eslint-disable-line react-hooks/exhaustive-deps

  const elegirLugar = (id) => {
    const u = de(id);
    if (!u) return;
    vibrar(10);
    setUnidadId(u.unidadId); setUbicacionId(u.id); setEquipoId(null); setAreas(false);
    recordarLugar(usuario.id, u.id);
    irA(fotos.length ? 'que' : 'foto');
  };
  const deCategoria = (id) => equipos.filter((a) => clasesDeCategoria(categorias.find((c) => c.id === id)?.nombre || '').includes(a.claseSigla));
  const repetido = categoriaId && !otroDano && !inicial.repite && !inicial.rutina ? abiertos.find((r) => r.categoriaId === categoriaId) : null;
  const elegirCategoria = (id) => {
    vibrar(10);
    const c = categorias.find((x) => x.id === id);
    const unico = activoUnico(equipos, c.nombre);
    setCategoriaId(id); setOtroDano(false);
    if (id !== categoriaId) { setTitulo((t) => (frasesDano(categoria?.nombre || '').includes(t) ? '' : t)); setEquipoId(unico?.id ?? null); }
    const hayRepetido = !inicial.repite && !inicial.rutina && abiertos.some((r) => r.categoriaId === id);
    if (!hayRepetido && deCategoria(id).length < 2) irA('detalle');
  };
  const elegirActivo = (a) => {
    vibrar(10);
    setEquipoId(a.id);
    const c = categoriaDe(a)?.id ?? categoriaId;
    if (!c) return;
    setCategoriaId(c);
    if (inicial.repite || otroDano || !abiertos.some((r) => r.categoriaId === c)) irA('detalle');
  };

  // 6.1: fuera de servicio es «Muy urgente»; otra prioridad pide el motivo
  const pideMotivo = fuera && prio && prio !== PRIORIDAD_FUERA_DE_SERVICIO;
  const procesando = fotos.some((f) => ['procesando', 'subiendo'].includes(f.estado));
  const falta = !unidadId ? 'Falta el motel.' : !ubicacion ? 'Falta el lugar.' : !fotos.length ? 'Falta la foto.' : !categoriaId ? 'Falta decir qué se dañó.'
    : titulo.trim().length < 3 ? 'Toque una frase o escriba qué pasa.' : !prio ? 'Falta qué tan urgente es.'
      : usuario.compartido && !nombre.trim() ? 'Falta su nombre.' : pideMotivo && motivoPrioridad.trim().length < 5 ? 'Falta por qué no es muy urgente.'
        : fotos.some((f) => f.estado === 'error') ? 'Una foto no subió: tóquela para reintentar.' : procesando ? 'Subiendo la foto…' : null;

  const lugarTexto = ubicacion ? nombreLugar(ubicacion, unidadDe(ubicacion.unidadId)) : '';
  /** Fotos con su número; las que quedaron en el celular se intentan subir de una vez. */
  const idsAlDia = async () => {
    const ids = [];
    for (const f of fotos) { if (f.id) ids.push(f.id); else { const { id } = await api.foto(f); f.id = id; ids.push(id); } }
    return ids;
  };
  const terminar = (f) => { olvidar(); setFin(f); vibrar(30); window.scrollTo?.(0, 0); };
  const enviar = async () => {
    if (falta || enviando) return;
    setEnviando(true);
    const datos = {
      unidadId, ubicacionId, categoriaId, titulo: titulo.trim(), descripcion: descripcion.trim() || null, prioridad: prio,
      fueraDeServicio: fuera, equipoId: equipoId || null, nombreReportante: usuario.compartido ? nombre.trim() : null,
      motivoPrioridad: pideMotivo ? motivoPrioridad.trim() : null, ...(inicial.rutina ? { rutinaId: inicial.rutina } : {}), ...(inicial.repite ? { repiteId: inicial.repite } : {}),
    };
    if (usuario.compartido) guardarLocal('logbook:nombre-reportante', nombre.trim());
    try {
      if (!navigator.onLine) throw Object.assign(new Error('sin señal'), { offline: true });
      const r = await api.post('/api/reportes', { ...datos, fotos: await idsAlDia() });
      terminar({ codigo: r.codigo, id: r.id });
    } catch (e) {
      if (e.offline || esSinConexion(e)) {
        await guardarEnCola({ datos: { ...datos, capturadoEn: new Date().toISOString() }, fotos: fotos.map((f) => ({ id: f.id || null, archivo: f.archivo, miniatura: f.miniatura })), etiqueta: `${unidadDe(unidadId)?.nombre || ''} · ${lugarCorto({ ubicacion: ubicacion.nombre, ubicacionClase: ubicacion.clase })} · ${titulo.trim()}` });
        terminar({ enCola: true });
      } else avisar(e.message, 'error');
    } finally { setEnviando(false); }
  };
  const [comentario, setComentario] = useState('');
  const comentar = async () => {
    setEnviando(true);
    try {
      await api.post(`/api/reportes/${repetido.id}/comentarios`, { texto: comentario.trim() || 'Lo volvieron a reportar: sigue igual.', fotos: await idsAlDia(), ...(usuario.compartido ? { nombre: nombre.trim() } : {}) });
      terminar({ codigo: repetido.codigo, id: repetido.id, comentario: true });
    } catch (e) { avisar(e.message, 'error'); } finally { setEnviando(false); }
  };

  const reiniciar = (conLugar) => {
    olvidar(); setOfrecer(false);
    setFotos([]); setCategoriaId(null); setEquipoId(null); setTitulo(''); setDescripcion(''); setVerDescripcion(false); setPrio(null); setFuera(false); setMotivoPrioridad(''); setComentario(''); setOtroDano(false); setFin(null);
    if (conLugar) { api.get(`/api/ubicaciones/${ubicacionId}/abiertos`).then(setAbiertos).catch(() => {}); irA('foto'); } else { setUbicacionId(null); if (eligeMotel) setUnidadId(null); irA(PASOS[0]); }
  };
  // La X deja el borrador guardado y vuelve a donde estaba
  const salir = () => { setSaliendo(true); alLiberar(() => (window.history.state?.idx > 0 ? nav(-1) : nav('/', { replace: true }))); };

  if (fin) {
    return (
      <div className="contenido estrecho paso-pantalla">
        <div className="fin-reporte">
          <span className="marca-lista"><Icon n={fin.enCola ? 'nube' : 'check'} t={36} /></span>
          <p className="suave">{fin.enCola ? 'Guardado en el celular. Se envía solo al volver la señal.' : fin.comentario ? `Se agregó al pendiente ${fin.codigo}` : `Reporte ${fin.codigo} enviado`}</p>
          <PillMotel id={unidadId} />
          <div className="lugar-fin">{lugarTexto}</div>
          <p>{fin.comentario ? '' : titulo}</p>
        </div>
        <BarraAccion>
          {inicial.rutina ? <button className="btn" onClick={() => nav(`/rutina/${inicial.rutina}`, { replace: true })}>Volver a la rutina</button> : <button className="btn" onClick={() => reiniciar(true)}>Reportar otro aquí</button>}
          {fin.id ? <button className="btn btn-primario" onClick={() => abrirFicha(`/pendiente/${fin.id}`)}>Ver reporte</button> : <button className="btn btn-primario" onClick={() => nav('/', { replace: true })}>Listo</button>}
        </BarraAccion>
        <button className="btn btn-fantasma" onClick={() => nav('/', { replace: true })}>Ir al inicio</button>
      </div>
    );
  }

  const contexto = unidadId && paso !== 'motel' && (
    <div className="paso-lugar">
      <PillMotel id={unidadId} />
      {ubicacion && paso !== 'lugar' && <strong>{lugarTexto}</strong>}
      {!inicial.repite && !inicial.rutina && (eligeMotel || paso !== 'lugar') && <button className="btn btn-fantasma" style={{ marginLeft: 'auto' }} onClick={() => irA(paso === 'lugar' ? 'motel' : 'lugar')}>Cambiar</button>}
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
  const ultimos = recientes(usuario.id).map(de).filter((u) => u && (!unidadId || u.unidadId === unidadId)).slice(0, 4);
  const conQr = () => <button className="btn btn-bloque" onClick={() => setLector(true)}><Icon n="qr" />Escanear el QR de la puerta</button>;

  return (
    <>
      {i > 0 && !saliendo && <Capa key={paso} onAtras={atras} />}
      <header className="pasos-cab">
        <div className="fila">
          <button className="btn btn-icono btn-fantasma" onClick={salir} aria-label="Cerrar"><Icon n="cerrar" /></button>
          <span className="pasos-progreso" aria-hidden="true">{PASOS.map((p, k) => <i key={p} className={k <= i ? 'listo' : ''} />)}</span>
          <span className="tenue peq num">{i + 1} de {PASOS.length}</span>
        </div>
      </header>
      <div className="contenido estrecho paso-pantalla">
        {contexto}
        {(inicial.repite || inicial.rutina) && <p className="tenue peq">{inicial.repite ? 'Volvió a fallar: queda unido al reporte anterior.' : 'Encontrado en una rutina.'}</p>}
        {ofrecer && (
          <div className="banda info" style={{ flexWrap: 'wrap' }}><Icon n="editar" /><span className="crece">Quedó un reporte sin enviar{guardado.titulo ? `: «${guardado.titulo}»` : ''}.</span>
            <button className="btn" onClick={() => aplicar(guardado)}>Seguir</button><button className="btn btn-fantasma" onClick={() => { olvidar(); setOfrecer(false); }}>Descartar</button></div>
        )}
        {seguirSolo && algo && !ofrecer && paso !== PASOS[0] && <button className="btn btn-fantasma" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => reiniciar(false)}>Empezar uno nuevo</button>}

        {paso === 'motel' && <>
          {h1('¿En qué motel?')}
          <BotonesMotel valor={unidadId} onCambio={(id) => { vibrar(10); setUnidadId(id); if (id !== ubicacion?.unidadId) setUbicacionId(null); irA('lugar'); }} />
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
          <CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={1} abrirSola={!fotos.length} alAgregar={() => { vibrar(10); irA(categoriaId ? 'detalle' : 'que'); }} />
          {fotos.length > 0 && <BarraAccion><button className="btn btn-primario" onClick={() => irA('que')}>Siguiente</button></BarraAccion>}
        </>}

        {paso === 'que' && <>
          {h1(repetido ? 'Ya está reportado algo así' : '¿Qué se dañó?')}
          {repetido ? <>
            <FilaEnlace className="opcion-activo" onClick={() => abrirFicha(`/pendiente/${repetido.id}`)} icono={repetido.categoriaIcono} titulo={repetido.titulo} nota={<>{repetido.codigo} · {repetido.responsable || 'Sin asignar'}</>} der={<PillEstado estado={repetido.estado} />} />
            <label className="campo"><span>¿Algo que agregar? (opcional)</span><textarea className="entrada" rows={2} maxLength={500} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Ej.: ahora gotea más" /></label>
            <BarraAccion>
              <button className="btn" onClick={() => { setOtroDano(true); if (suyos.length < 2) irA('detalle'); }}>Es otro daño</button>
              <BotonGuardar texto="Agregar comentario" icono="chat" enviando={enviando} textoEnviando="Enviando…" falta={procesando ? 'Subiendo la foto…' : null} onClick={comentar} />
            </BarraAccion>
          </> : <>
            <div className="categorias" role="radiogroup" aria-label="Categoría">
              {categorias.map((c) => <button key={c.id} role="radio" aria-checked={c.id === categoriaId} aria-pressed={c.id === categoriaId} onClick={() => elegirCategoria(c.id)}><Icon n={c.icono} t={26} />{c.nombre}</button>)}
            </div>
            {categoriaId && suyos.length > 1 ? <><h2>¿Cuál de estos?</h2><div className="opciones-activo">{suyos.map(opcionActivo)}</div></>
              : equipos.length > 0 && <><h2>Lo que hay en {lugarTexto}</h2><div className="opciones-activo">{equipos.map(opcionActivo)}</div></>}
            {(categoriaId || equipoId) && <BarraAccion nota={!categoriaId ? 'Falta la categoría.' : null}><button className="btn btn-primario" disabled={!categoriaId} onClick={() => irA('detalle')}>{suyos.length > 1 && !equipoId ? 'No sé cuál es' : 'Siguiente'}</button></BarraAccion>}
          </>}
        </>}

        {paso === 'detalle' && <>
          {h1('¿Qué le pasa?')}
          {categoria && <div className="paso-lugar suave"><Icon n={categoria.icono} t={20} /><span>{activo ? `${activo.clase}${activo.marca ? ` ${activo.marca}` : ''}` : categoria.nombre}</span><button className="btn btn-fantasma" style={{ marginLeft: 'auto' }} onClick={() => irA('que')}>Cambiar</button></div>}
          <Frases lista={frasesDano(categoria?.nombre || '')} elegida={titulo} onElegir={setTitulo} />
          <div className="fila">
            <input className="entrada crece" maxLength={80} placeholder="O escríbalo aquí" aria-label="Qué le pasa" value={titulo} onChange={(e) => setTitulo(e.target.value)} enterKeyHint="done" />
            <BotonDictar onTexto={(t) => { setTitulo(t.slice(0, 80)); if (t.length > 80) { setDescripcion(t); setVerDescripcion(true); } }} />
          </div>
          {verDescripcion ? (
            <label className="campo"><span>Más detalle (opcional)</span><textarea className="entrada" rows={3} maxLength={1000} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Desde cuándo, qué se intentó…" /></label>
          ) : <button className="btn btn-fantasma" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => setVerDescripcion(true)}><Icon n="mas" />Agregar detalle</button>}
          <h2>¿Qué tan urgente es?</h2>
          <div className="prioridades" role="radiogroup" aria-label="Prioridad">
            {catalogo.prioridades.map((p) => <button key={p.codigo} role="radio" aria-checked={prio === p.codigo} aria-pressed={prio === p.codigo} onClick={() => { vibrar(10); setPrio(p.codigo); }} style={{ '--pc': p.color }}><strong>{p.nombre}</strong><small>{p.uso}</small></button>)}
          </div>
          {ubicacion?.clase === 'habitacion' && P.fueraServicio(usuario) && (
            <label className="interruptor">
              <span><strong>¿Habitación fuera de servicio?</strong><span className="tenue peq" style={{ display: 'block' }}>Queda bloqueada hasta que se revise el arreglo.</span></span>
              <input type="checkbox" checked={fuera} onChange={(e) => { setFuera(e.target.checked); if (e.target.checked) setPrio(PRIORIDAD_FUERA_DE_SERVICIO); }} />
            </label>
          )}
          {pideMotivo && <label className="campo"><span>La habitación queda fuera de servicio: ¿por qué no es «Muy urgente»?</span>
            <textarea className="entrada" rows={2} maxLength={300} value={motivoPrioridad} onChange={(e) => setMotivoPrioridad(e.target.value)} placeholder="Ej.: hay otras habitaciones libres" /></label>}
          {usuario.compartido && <label className="campo"><span>¿Quién reporta?</span>
            <input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Su nombre" autoComplete="name" maxLength={80} /></label>}
          <div className="fotos-subir">{fotos.map((f) => <button key={f.clave} type="button" className="foto-chica foto-paso" onClick={() => (f.estado === 'error' ? subir(f) : irA('foto'))} aria-label="Ver o cambiar las fotos">{f.vista && <img src={f.vista} alt="" />}{f.estado === 'error' && <span className="estado-subida">Reintentar</span>}</button>)}</div>
          <BarraAccion nota={!falta && prio ? `Tiempo objetivo: ${prioridad(prio)?.horasObjetivo} h` : null}>
            <BotonGuardar clase="btn-accion" icono="subir" texto="Enviar reporte" textoEnviando="Enviando…" enviando={enviando} falta={falta} onClick={enviar} />
          </BarraAccion>
        </>}
      </div>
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

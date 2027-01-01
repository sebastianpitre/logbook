import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { abrirCapa, bloquearPagina } from './historia.js';
import { Enlace } from './ventana.jsx';
import { PillMotel, estiloMotel } from './motel.jsx';
import { useApp } from '../estado.jsx';
import { api, urlFoto, esSinConexion } from '../api.js';
import { comprimirFoto } from './fotos.js';
import { descartarFotos, fueDescartada } from './fotosGuardadas.js';
import { EtiquetaUrgencia, PillDevuelto, Tiempo } from './urgencia.jsx';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { tiempoEspera } from '@logica/tiempos.js';
import { duracion, formatoFechaHora, ms } from '@logica/fechas.js';
import { lugarCorto } from '@logica/unidades.js';
import { quitarTildes } from '@logica/busqueda.js';
import { SEGUNDOS_DESHACER } from '@logica/urgencia.js';

// ---------- Avisos (toast)
const CtxAvisos = createContext(() => {});
export function ProveedorAvisos({ children }) {
  const [lista, setLista] = useState([]);
  const quitar = (id) => setLista((l) => l.filter((x) => x.id !== id));
  // 13.6 Aviso corto al guardar; con `{ deshacer }` muestra el botón «Deshacer» durante 10 segundos
  const avisar = useCallback((texto, tipo = 'ok', opciones = {}) => {
    const id = Math.random().toString(36).slice(2);
    setLista((l) => [...l.slice(-2), { id, texto, tipo, deshacer: opciones.deshacer }]);
    setTimeout(() => quitar(id), opciones.deshacer ? SEGUNDOS_DESHACER * 1000 : tipo === 'error' ? 7000 : 3000);
  }, []);
  return (
    <CtxAvisos.Provider value={avisar}>
      {children}
      <div className="avisos" role="status" aria-live="polite">
        {lista.map((a) => (
          <div key={a.id} className={`aviso ${a.tipo}`}>
            <Icon n={a.tipo === 'error' ? 'alerta' : 'check'} />
            <span>{a.texto}</span>
            {a.deshacer && <button className="aviso-deshacer" onClick={() => { quitar(a.id); a.deshacer(); }}>Deshacer</button>}
            <button onClick={() => quitar(a.id)} aria-label="Cerrar aviso"><Icon n="cerrar" t={16} /></button>
          </div>
        ))}
      </div>
    </CtxAvisos.Provider>
  );
}
export const useAvisos = () => useContext(CtxAvisos);

// ---------- Modal (hoja inferior en el celular, ventana en el computador)
/** §16.4 Si ya se escribió algo, tocar afuera, la X, Escape o «Atrás» preguntan antes de cerrar (`sinPreguntar` lo evita). */
export function Modal({ titulo, onCerrar, children, pie, ancho = false, descripcion, sinCerrar = false, sinPreguntar = false, sucio = false, nota = null }) {
  const ref = useRef(null);
  const tocado = useRef(false);
  const [preguntar, setPreguntar] = useState(false);
  const pedir = useRef(null);
  pedir.current = (forzar) => {
    if (sinCerrar) return;
    if (!forzar && !sinPreguntar && (sucio || tocado.current)) setPreguntar(true); else onCerrar();
  };
  useEffect(() => abrirCapa((forzar) => pedir.current(forzar)), []);
  useEffect(() => {
    const previo = document.activeElement;
    // Con varias ventanas abiertas, Escape cierra solo la de encima
    const tecla = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.velo')].at(-1) === ref.current?.parentElement) { e.stopImmediatePropagation(); pedir.current(); } };
    document.addEventListener('keydown', tecla);
    const foco = ref.current?.querySelector('[data-foco], input:not([type=file]), select, textarea');
    (foco || ref.current)?.focus({ preventScroll: true });
    const soltar = bloquearPagina();
    return () => { document.removeEventListener('keydown', tecla); soltar(); previo?.focus?.({ preventScroll: true }); };
  }, []);
  return createPortal(
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget) pedir.current(); }}
      onInput={(e) => { if (e.target.type !== 'search' && ref.current?.contains(e.target)) tocado.current = true; }}>
      <div className={`modal ${ancho ? 'ancho' : ''}`} role="dialog" aria-modal="true" aria-label={titulo} ref={ref} tabIndex={-1}>
        <div className="modal-cab">
          <div><h2>{titulo}</h2>{descripcion && <p className="tenue peq" style={{ marginTop: 4 }}>{descripcion}</p>}</div>
          {!sinCerrar && <button className="btn btn-fantasma btn-icono" onClick={() => pedir.current()} aria-label="Cerrar"><Icon n="cerrar" /></button>}
        </div>
        <div className="modal-cuerpo">{children}</div>
        {pie && <div className="modal-pie">{pie}</div>}
      </div>
      {preguntar && (
        <Modal titulo="¿Salir sin guardar?" onCerrar={() => setPreguntar(false)} sinPreguntar
          pie={<><button className="btn" onClick={() => { setPreguntar(false); onCerrar(); }}>Salir</button><button className="btn btn-primario" data-foco onClick={() => setPreguntar(false)}>Seguir aquí</button></>}>
          <p className="suave">{nota || 'Lo que escribió aquí todavía no se ha guardado.'}</p>
        </Modal>
      )}
    </div>,
    document.body,
  );
}

export function useConfirmar() {
  const [estado, setEstado] = useState(null);
  const confirmar = (titulo, texto, boton = 'Confirmar') => new Promise((res) => setEstado({ titulo, texto, boton, res }));
  const cerrar = (v) => { estado.res(v); setEstado(null); };
  const nodo = estado && (
    <Modal titulo={estado.titulo} sinPreguntar onCerrar={() => cerrar(false)}
      pie={<><button className="btn" onClick={() => cerrar(false)}>Cancelar</button><button className="btn btn-primario" data-foco onClick={() => cerrar(true)}>{estado.boton}</button></>}>
      <p className="suave">{estado.texto}</p>
    </Modal>
  );
  return [confirmar, nodo];
}

export function Vacio({ titulo, texto, accion, icono = 'check' }) {
  return (
    <div className="vacio">
      <span className="dibujo" aria-hidden="true"><Icon n={icono} t={40} /></span>
      <h3>{titulo}</h3>
      {texto && <p style={{ maxWidth: '46ch' }}>{texto}</p>}
      {accion}
    </div>
  );
}
/** 13.5 Mientras carga se ven bloques grises con la forma de la página (no una pantalla en blanco). */
export function Cargando({ texto = 'Cargando…', filas = 4 }) {
  return (
    <div className="esqueleto" aria-busy="true" aria-label={texto} role="status">
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className="esqueleto-fila"><span className="esq esq-icono" /><span className="crece"><span className="esq esq-linea" style={{ width: `${70 - (i % 3) * 12}%` }} /><span className="esq esq-linea corta" /></span></div>
      ))}
    </div>
  );
}
export function Indicador({ valor, etiqueta, nota, estado, a, onClick = null }) {
  const cuerpo = <><span className="etiqueta">{etiqueta}</span><span className="valor">{valor}</span>{nota && <span className="nota">{nota}</span>}</>;
  if (onClick) return <button type="button" className={`indicador ${estado || ''}`} onClick={onClick}>{cuerpo}</button>;
  return a ? <Link to={a} className={`indicador ${estado || ''}`}>{cuerpo}</Link> : <div className={`indicador ${estado || ''}`}>{cuerpo}</div>;
}

// ---------- Etiqueta del estado (la de la urgencia está en ui/urgencia.jsx)
export const PillEstado = ({ estado }) => <span className={`pill estado-${estado}`}>{NOMBRE_ESTADO[estado] || estado}</span>;


export function Espera({ r }) {
  const { ahora } = useApp();
  const t = tiempoEspera(r, ahora);
  if (!t) return null;
  return <span className="pill" title="Tiempo en espera: no cuenta para el tiempo objetivo"><Icon n="pausa" t={12} />{duracion(t)} en espera</span>;
}

// ---------- Fotos
export function Foto({ id, mini = false, alt = '', className, src }) {
  const [error, setError] = useState(false);
  if (error) return <div className={className} style={{ display: 'grid', placeItems: 'center' }}><Icon n="imagen" t={22} /></div>;
  return <img src={src || urlFoto(id, mini)} alt={alt} loading="lazy" decoding="async" className={className} onError={() => setError(true)} />;
}

/** Foto ampliada: dos dedos (o doble toque, o los botones) para acercar. «Atrás» solo cierra la foto. */
export function Visor({ id, onCerrar }) {
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;
  useEffect(() => abrirCapa(() => cerrar.current()), []);
  useEffect(() => {
    const t = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); cerrar.current(); } };
    document.addEventListener('keydown', t);
    return () => document.removeEventListener('keydown', t);
  }, []);
  const [v, setV] = useState({ e: 1, x: 0, y: 0 });
  const g = useRef({ dedos: new Map(), base: null, movio: false, ultimo: 0 });
  const poner = (n) => setV(n.e <= 1.02 ? { e: 1, x: 0, y: 0 } : { ...n, e: Math.min(6, n.e) });
  const medir = () => { const [a, b] = [...g.current.dedos.values()]; return b ? { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { d: 0, x: a.x, y: a.y }; };
  const empezar = () => { g.current.base = g.current.dedos.size ? { m: medir(), v } : null; };
  const bajar = (e) => { if (e.target.closest('button')) return; e.currentTarget.setPointerCapture?.(e.pointerId); if (!g.current.dedos.size) g.current.movio = false; g.current.dedos.set(e.pointerId, { x: e.clientX, y: e.clientY }); empezar(); };
  const mover = (e) => {
    const s = g.current;
    if (!s.dedos.has(e.pointerId) || !s.base) return;
    s.dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const m = medir(), b = s.base;
    if (Math.abs(m.x - b.m.x) + Math.abs(m.y - b.m.y) + Math.abs(m.d - b.m.d) > 6) s.movio = true;
    const k = b.m.d ? m.d / b.m.d : 1;
    if (b.v.e > 1 || b.m.d) { const cx = window.innerWidth / 2, cy = window.innerHeight / 2; setV({ e: Math.max(1, Math.min(6, b.v.e * k)), x: m.x - cx - (b.m.x - cx - b.v.x) * k, y: m.y - cy - (b.m.y - cy - b.v.y) * k }); }
  };
  const soltar = (e) => {
    const s = g.current;
    if (!s.dedos.delete(e.pointerId)) return;
    if (s.dedos.size) { empezar(); return; }
    poner(v);
    if (s.movio) return;
    const ahora = Date.now();
    if (ahora - s.ultimo < 320) { s.ultimo = 0; poner(v.e > 1 ? { e: 1 } : { e: 2.5, x: (window.innerWidth / 2 - e.clientX) * 1.5, y: (window.innerHeight / 2 - e.clientY) * 1.5 }); } else { s.ultimo = ahora; if (e.target.classList.contains('visor')) cerrar.current(); }
  };
  return createPortal(
    <div className="visor" role="dialog" aria-modal="true" aria-label="Foto ampliada" onPointerDown={bajar} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}
      onWheel={(e) => poner({ ...v, e: v.e * (e.deltaY < 0 ? 1.2 : 1 / 1.2) })}>
      <img src={urlFoto(id)} alt="Foto ampliada" draggable={false} style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.e})` }} />
      <button className="btn btn-icono" onClick={onCerrar} aria-label="Cerrar"><Icon n="cerrar" /></button>
      <span className="visor-zoom"><button className="btn btn-icono" onClick={() => poner({ ...v, e: v.e / 1.6 })} aria-label="Alejar"><Icon n="menos" /></button><button className="btn btn-icono" onClick={() => poner({ ...v, e: v.e * 1.6 })} aria-label="Acercar"><Icon n="mas" /></button></span>
    </div>, document.body);
}

export function Galeria({ ids, grande = false, vacio = 'Sin fotos' }) {
  const [abierta, setAbierta] = useState(null);
  if (!ids.length) return <div className="galeria-vacia">{vacio}</div>;
  return (
    <>
      <div className={`galeria ${grande && ids.length === 1 ? 'grande' : ''}`}>
        {ids.map((id) => <button key={id} onClick={() => setAbierta(id)} aria-label="Ver foto completa"><Foto id={id} mini={!grande || ids.length > 1 ? 1 : 2} /></button>)}
      </div>
      {abierta && <Visor id={abierta} onCerrar={() => setAbierta(null)} />}
    </>
  );
}

/**
 * Sube fotos con cámara o galería: cada una se comprime y se envía enseguida. Sin señal queda en el celular (blob).
 * Devuelve { elegir(archivos, cambiar), subir(foto) }. `cambiar`: la foto que se reemplaza.
 */
export function useFotos(setFotos, max, cuantas) {
  const avisar = useAvisos();
  const actualizar = (clave, cambios) => setFotos((l) => l.map((f) => (f.clave === clave ? { ...f, ...cambios } : f)));
  const subir = async (f) => {
    actualizar(f.clave, { estado: 'subiendo' });
    try {
      const { id } = await api.foto(f);
      if (fueDescartada(f.clave)) descartarFotos([{ clave: f.clave, id }]); else actualizar(f.clave, { estado: 'listo', id });
    } catch (e) { actualizar(f.clave, { estado: esSinConexion(e) ? 'sin-senal' : 'error' }); if (!esSinConexion(e)) avisar(e.message, 'error'); }
  };
  const elegir = async (lista, cambiar = null) => {
    for (const a of [...lista].slice(0, cambiar ? 1 : max - cuantas)) {
      const clave = Math.random().toString(36).slice(2);
      const nueva = { clave, estado: 'procesando' };
      setFotos((l) => (cambiar ? l.map((x) => (x.clave === cambiar.clave ? nueva : x)) : [...l, nueva]));
      try {
        const f = { clave, ...(await comprimirFoto(a)), estado: 'subiendo' };
        if (cambiar) descartarFotos([cambiar]);
        setFotos((l) => l.map((x) => (x.clave === clave ? f : x)));
        if (navigator.onLine) subir(f); else actualizar(clave, { estado: 'sin-senal' });
      } catch (e) {
        setFotos((l) => (cambiar ? l.map((x) => (x.clave === clave ? cambiar : x)) : l.filter((x) => x.clave !== clave)));
        avisar(e.message || 'No se pudo leer la foto.', 'error');
      }
    }
  };
  return { elegir, subir };
}

const TEXTO_FOTO = { procesando: 'Procesando…', subiendo: 'Subiendo…', 'sin-senal': 'Sin señal: se envía después', error: 'No subió' };
/** La foto como se va a enviar: del celular si está, o la del servidor. */
function FotoGrande({ f }) {
  const [propia, setPropia] = useState(null);
  useEffect(() => {
    if (!f.archivo) { setPropia(null); return undefined; }
    const u = URL.createObjectURL(f.archivo);
    setPropia(u);
    return () => URL.revokeObjectURL(u);
  }, [f.archivo]);
  const src = propia || (f.id ? urlFoto(f.id, 2) : f.vista);
  return src ? <img src={src} alt="Vista previa de la foto" /> : <i className="girando" role="status" aria-label="Procesando la foto" />;
}

/**
 * La foto de Reportar, Terminar y «Sigue dañado»: nada se abre solo. Dos botones del mismo tamaño y, después de elegir,
 * vista previa grande con Cambiar, Quitar y «Agregar otra». No avanza de paso: eso lo decide la persona con Siguiente.
 * `compacto`: solo miniaturas, para las pantallas con muchas fotos (chequeo, cronograma, comentarios).
 */
export function CampoFotos({ fotos, setFotos, max = 3, min = 1, compacto = false }) {
  const camara = useRef(null), galeria = useRef(null);
  const { elegir, subir } = useFotos(setFotos, max, fotos.length);
  const [cual, setCual] = useState(null);
  const [cambiando, setCambiando] = useState(null);
  const actual = fotos.find((f) => f.clave === cual) || fotos.at(-1);
  const quitar = (f) => { setFotos((l) => l.filter((x) => x.clave !== f.clave)); descartarFotos([f]); setCual(null); setCambiando(null); };
  const llego = (e) => {
    const archivos = [...e.target.files];
    e.target.value = '';
    if (!archivos.length) return; // canceló la cámara: se queda donde está
    elegir(archivos, cambiando && fotos.find((f) => f.clave === cambiando)); setCambiando(null); setCual(null);
  };
  const botones = (
    <div className={`dos-botones ${fotos.length || compacto ? '' : 'foto-vacia'}`}>
      <button type="button" className="btn" onClick={() => camara.current.click()}><Icon n="camara" t={fotos.length || compacto ? 18 : 30} />Tomar foto</button>
      <button type="button" className="btn" onClick={() => galeria.current.click()}><Icon n="imagen" t={fotos.length || compacto ? 18 : 30} />{fotos.length ? 'Galería' : 'Elegir de la galería'}</button>
    </div>
  );
  const estado = (f) => f.estado !== 'listo' && (f.estado === 'error'
    ? <button type="button" className="estado-subida reintentar" onClick={() => subir(f)}>{TEXTO_FOTO.error}. Reintentar</button> : <span className="estado-subida">{TEXTO_FOTO[f.estado]}</span>);
  return (
    <div className="pila-chica campo-fotos">
      {!fotos.length ? <>{botones}<p className="tenue mini">{min ? `Mínimo ${min}, máximo ${max}.` : `Opcional, máximo ${max}.`} Se reducen antes de subir y se les quita la ubicación.</p></> : compacto ? <>
        <div className="fotos-subir">{fotos.map((f) => (
          <div key={f.clave} className="foto-chica">{f.vista && <img src={f.vista} alt="" />}{estado(f)}<button type="button" className="quitar" aria-label="Quitar foto" onClick={() => quitar(f)}><Icon n="cerrar" t={18} /></button></div>))}</div>
        {fotos.length < max && botones}
      </> : <>
        <div className="foto-previa"><FotoGrande key={actual.clave} f={actual} />{estado(actual)}</div>
        {fotos.length > 1 && <div className="fotos-subir" role="group" aria-label="Fotos elegidas">{fotos.map((f, i) => (
          <button key={f.clave} type="button" className="foto-chica foto-paso" aria-pressed={f === actual} aria-label={`Ver la foto ${i + 1}`} onClick={() => { setCual(f.clave); setCambiando(null); }}>{f.vista && <img src={f.vista} alt="" />}</button>))}</div>}
        <div className="dos-botones">
          <button type="button" className="btn" aria-pressed={!!cambiando} onClick={() => setCambiando(cambiando ? null : actual.clave)}>Cambiar</button>
          <button type="button" className="btn texto-alta" onClick={() => quitar(actual)}>Quitar</button>
        </div>
        {(cambiando || fotos.length < max) && <>
          <p className="tenue peq fila-entre">{cambiando ? 'Cambiar esta foto por otra' : `Agregar otra (${fotos.length} de ${max})`}{cambiando && <button type="button" className="enlace" onClick={() => setCambiando(null)}>Dejar la misma</button>}</p>
          {botones}
        </>}
      </>}
      <input ref={camara} type="file" accept="image/*" capture="environment" hidden data-camara onChange={llego} />
      <input ref={galeria} type="file" accept="image/*" multiple={!cambiando} hidden data-galeria onChange={llego} />
    </div>
  );
}
export const fotosListas = (fotos) => fotos.length > 0 && fotos.every((f) => f.estado === 'listo');
export const idsFotos = (fotos) => fotos.filter((f) => f.estado === 'listo').map((f) => f.id);

// ---------- Tarjeta de un pendiente (tablero, mis tareas, historial)
/** §2 Primero el lugar, luego el daño y el tiempo; el código va al final. La franja y la etiqueta son del motel. `conUrgencia`: no hace falta donde ya se agrupa por urgencia. */
export function TarjetaReporte({ r, nueva = false, serie = null, conMotel = true, conUrgencia = true, children }) {
  const { unidad, unidadesActivas } = useApp();
  const u = unidad(r.unidadId) || {};
  const abierto = !['verificado', 'anulado'].includes(r.estado);
  return (
    <div className="tarjeta-caja">
      <Enlace to={`/pendiente/${r.id}`} serie={serie} className={`tarjeta con-motel ${nueva ? 'nueva' : ''}`} style={estiloMotel(u.color)}>
        {r.fotoId ? <Foto id={r.fotoId} mini className="mini-foto" alt="" /> : <div className="mini-foto"><Icon n={r.categoriaIcono || 'herramienta'} t={28} /></div>}
        <div className="tarjeta-cuerpo">
          <div className="linea1">
            <strong className="lugar cortar">{lugarCorto(r)}</strong>
            {conMotel && unidadesActivas.length > 1 && <PillMotel id={r.unidadId} nombre={u.nombre || r.unidad} className="suave" />}
          </div>
          <div className="titulo">{r.titulo}</div>
          <div className="linea-datos">
            {conUrgencia && <EtiquetaUrgencia codigo={r.prioridad} />}
            {r.fueraDeServicio && abierto && <span className="pill fuera"><Icon n="bloqueo" t={12} />Fuera de servicio</span>}
            {!['reportado', 'asignado', 'en_espera'].includes(r.estado) && !(r.devuelto && r.estado === 'reabierto') && <PillEstado estado={r.estado} />}
            <PillDevuelto r={r} />
          </div>
          <div className="linea4 tenue">
            <Tiempo r={r} />
            <span className="cortar">{r.estado === 'terminado' ? (r.revisa ? `Espera a ${r.revisa}` : '') : r.responsable || 'Sin asignar'}</span>
            {r.nComentarios > 0 && <span><Icon n="chat" t={13} style={{ verticalAlign: '-2px' }} /> {r.nComentarios}</span>}
            <span className="codigo">{r.codigo}</span>
          </div>
        </div>
      </Enlace>
      {children}
    </div>
  );
}

export const lugarDe = (r) => (r.ubicacionClase === 'habitacion' ? `Habitación ${r.ubicacion}` : r.ubicacion);
export const numero = (n, d = 0) => new Intl.NumberFormat('es-CO', { maximumFractionDigits: d }).format(n || 0);
export const pesos = (n) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n || 0);
export const normalizar = quitarTildes;
export const fechaHora = (v) => formatoFechaHora(v);
export const horas = (h) => (h == null ? '—' : h < 48 ? `${numero(h, 1)} h` : `${numero(h / 24, 1)} d`);
export const msDe = ms;

/** ¿Pantalla de computador? Sirve para no cargar las tarjetas del celular en el computador (ni al revés). */
export function useEscritorio() {
  const [si, setSi] = useState(() => window.matchMedia('(min-width: 960px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 960px)');
    const f = () => setSi(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return si;
}

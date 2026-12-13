import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useApp } from '../estado.jsx';
import { api, urlFoto, esSinConexion } from '../api.js';
import { comprimirFoto } from './fotos.js';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { semaforo, NOMBRE_SEMAFORO, tiempoEspera } from '@logica/tiempos.js';
import { duracion, formatoFechaHora, ms } from '@logica/fechas.js';

// ---------- Avisos (toast)
const CtxAvisos = createContext(() => {});
export function ProveedorAvisos({ children }) {
  const [lista, setLista] = useState([]);
  const quitar = (id) => setLista((l) => l.filter((x) => x.id !== id));
  // 13.6 Aviso corto al guardar; con `{ deshacer }` muestra el botón «Deshacer» y dura un poco más
  const avisar = useCallback((texto, tipo = 'ok', opciones = {}) => {
    const id = Math.random().toString(36).slice(2);
    setLista((l) => [...l.slice(-2), { id, texto, tipo, deshacer: opciones.deshacer }]);
    setTimeout(() => quitar(id), tipo === 'error' ? 7000 : opciones.deshacer ? 7000 : 3000);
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
export function Modal({ titulo, onCerrar, children, pie, ancho = false, descripcion, sinCerrar = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const previo = document.activeElement;
    const tecla = (e) => { if (e.key === 'Escape' && !sinCerrar) onCerrar(); };
    document.addEventListener('keydown', tecla);
    const foco = ref.current?.querySelector('[data-foco], input:not([type=file]), select, textarea');
    (foco || ref.current)?.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', tecla); document.body.style.overflow = ''; previo?.focus?.({ preventScroll: true }); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget && !sinCerrar) onCerrar(); }}>
      <div className={`modal ${ancho ? 'ancho' : ''}`} role="dialog" aria-modal="true" aria-label={titulo} ref={ref} tabIndex={-1}>
        <div className="modal-cab">
          <div><h2>{titulo}</h2>{descripcion && <p className="tenue peq" style={{ marginTop: 4 }}>{descripcion}</p>}</div>
          {!sinCerrar && <button className="btn btn-fantasma btn-icono" onClick={onCerrar} aria-label="Cerrar"><Icon n="cerrar" /></button>}
        </div>
        <div className="modal-cuerpo">{children}</div>
        {pie && <div className="modal-pie">{pie}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function useConfirmar() {
  const [estado, setEstado] = useState(null);
  const confirmar = (titulo, texto, boton = 'Confirmar') => new Promise((res) => setEstado({ titulo, texto, boton, res }));
  const cerrar = (v) => { estado.res(v); setEstado(null); };
  const nodo = estado && (
    <Modal titulo={estado.titulo} onCerrar={() => cerrar(false)}
      pie={<><button className="btn" onClick={() => cerrar(false)}>Cancelar</button><button className="btn btn-primario" data-foco onClick={() => cerrar(true)}>{estado.boton}</button></>}>
      <p className="suave">{estado.texto}</p>
    </Modal>
  );
  return [confirmar, nodo];
}

export function Vacio({ titulo, texto, accion, icono = 'check' }) {
  return (
    <div className="vacio">
      <Icon n={icono} t={34} />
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
export function Indicador({ valor, etiqueta, nota, estado, a }) {
  const cuerpo = <><span className="etiqueta">{etiqueta}</span><span className="valor">{valor}</span>{nota && <span className="nota">{nota}</span>}</>;
  return a ? <Link to={a} className={`indicador ${estado || ''}`}>{cuerpo}</Link> : <div className={`indicador ${estado || ''}`}>{cuerpo}</div>;
}

// ---------- Etiquetas de prioridad, estado y semáforo
export function PillPrioridad({ codigo }) {
  const { prioridad } = useApp();
  const p = prioridad(codigo);
  return <span className="pill prioridad" style={{ '--pc': p?.color || `var(--p-${codigo})` }}>{p?.nombre || codigo}</span>;
}
export const PillEstado = ({ estado }) => <span className={`pill estado-${estado}`}>{NOMBRE_ESTADO[estado] || estado}</span>;

export function Semaforo({ r, conTexto = true }) {
  const { ahora } = useApp();
  const s = semaforo(r, ahora);
  if (!s) return null;
  let texto;
  if (s.cerrado) texto = NOMBRE_SEMAFORO[s.estado];
  else if (s.estado === 'vencido') texto = `Vencido hace ${duracion(-s.restante)}`;
  else texto = `Vence en ${duracion(s.restante)}`;
  // En espera el reloj está pausado: no corre el tiempo objetivo
  if (s.pausado) texto = s.estado === 'vencido' ? `Pausado (vencido por ${duracion(-s.restante)})` : `Pausado · quedan ${duracion(s.restante)}`;
  return <span className={`semaforo ${s.estado}${s.pausado ? ' pausado' : ''}`} title={`${NOMBRE_SEMAFORO[s.estado]}${s.pausado ? ' (reloj pausado mientras está en espera)' : ''}: ${Math.round(s.usado * 100)} % del tiempo objetivo (${r.horasObjetivo} h)`}>{conTexto && texto}</span>;
}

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

export function Visor({ id, onCerrar }) {
  useEffect(() => {
    const t = (e) => { if (e.key === 'Escape') onCerrar(); };
    document.addEventListener('keydown', t);
    return () => document.removeEventListener('keydown', t);
  }, [onCerrar]);
  return createPortal(
    <div className="visor" onClick={onCerrar} role="dialog" aria-label="Foto ampliada">
      <img src={urlFoto(id)} alt="Foto ampliada" />
      <button className="btn btn-icono" onClick={onCerrar} aria-label="Cerrar"><Icon n="cerrar" /></button>
    </div>, document.body);
}

export function Galeria({ ids, grande = false, vacio = 'Sin fotos' }) {
  const [abierta, setAbierta] = useState(null);
  if (!ids.length) return <div className="galeria-vacia">{vacio}</div>;
  return (
    <>
      <div className={`galeria ${grande && ids.length === 1 ? 'grande' : ''}`}>
        {ids.map((id) => <button key={id} onClick={() => setAbierta(id)} aria-label="Ver foto completa"><Foto id={id} mini={!grande || ids.length > 1} /></button>)}
      </div>
      {abierta && <Visor id={abierta} onCerrar={() => setAbierta(null)} />}
    </>
  );
}

/**
 * Selector de fotos con cámara o galería. Cada foto se comprime y se sube enseguida.
 * Si no hay señal, se guarda en el celular (blob) para enviarla después.
 */
export function CampoFotos({ fotos, setFotos, max = 3, min = 1, etiqueta = 'Tomar foto' }) {
  const camara = useRef(null), galeria = useRef(null);
  const avisar = useAvisos();
  const actualizar = (clave, cambios) => setFotos((l) => l.map((f) => (f.clave === clave ? { ...f, ...cambios } : f)));
  const subir = async (f) => {
    actualizar(f.clave, { estado: 'subiendo' });
    try { const { id } = await api.foto(f); actualizar(f.clave, { estado: 'listo', id }); }
    catch (e) { actualizar(f.clave, { estado: esSinConexion(e) ? 'sin-senal' : 'error' }); if (!esSinConexion(e)) avisar(e.message, 'error'); }
  };
  const elegir = async (lista) => {
    const archivos = [...lista].slice(0, max - fotos.length);
    for (const a of archivos) {
      const clave = Math.random().toString(36).slice(2);
      setFotos((l) => [...l, { clave, estado: 'procesando' }]);
      try {
        const c = await comprimirFoto(a);
        const f = { clave, ...c, estado: 'subiendo' };
        setFotos((l) => l.map((x) => (x.clave === clave ? f : x)));
        if (navigator.onLine) subir(f); else actualizar(clave, { estado: 'sin-senal' });
      } catch (e) {
        setFotos((l) => l.filter((x) => x.clave !== clave));
        avisar(e.message || 'No se pudo leer la foto.', 'error');
      }
    }
  };
  const texto = { procesando: 'Procesando…', subiendo: 'Subiendo…', 'sin-senal': 'Sin señal', error: 'Reintentar' };
  return (
    <div className="pila-chica">
      {fotos.length === 0 && (
        <button type="button" className="boton-camara principal-camara" onClick={() => camara.current.click()}>
          <Icon n="camara" t={30} />{etiqueta}
        </button>
      )}
      <div className="fotos-subir">
        {fotos.map((f) => (
          <div key={f.clave} className="foto-chica">
            {f.vista ? <img src={f.vista} alt="" /> : <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}><Icon n="imagen" /></div>}
            {f.estado !== 'listo' && (
              <span className="estado-subida" onClick={() => f.estado === 'error' && subir(f)} role={f.estado === 'error' ? 'button' : undefined}>{texto[f.estado]}</span>
            )}
            <button type="button" aria-label="Quitar foto" onClick={() => setFotos((l) => l.filter((x) => x.clave !== f.clave))}><Icon n="cerrar" t={16} /></button>
          </div>
        ))}
        {fotos.length > 0 && fotos.length < max && (
          <button type="button" className="boton-camara" onClick={() => camara.current.click()}><Icon n="camara" t={22} />Otra foto</button>
        )}
        {fotos.length < max && (
          <button type="button" className="boton-camara" onClick={() => galeria.current.click()}><Icon n="imagen" t={22} />Galería</button>
        )}
      </div>
      <p className="tenue mini">{min ? `Mínimo ${min}, máximo ${max}.` : `Opcional, máximo ${max}.`} Se reducen antes de subir y se les quita la ubicación.</p>
      <input ref={camara} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { elegir(e.target.files); e.target.value = ''; }} />
      <input ref={galeria} type="file" accept="image/*" multiple hidden onChange={(e) => { elegir(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
export const fotosListas = (fotos) => fotos.length > 0 && fotos.every((f) => f.estado === 'listo');
export const idsFotos = (fotos) => fotos.filter((f) => f.estado === 'listo').map((f) => f.id);

// ---------- Tarjeta de un pendiente (tablero, mis tareas, historial)
export function TarjetaReporte({ r, nueva = false, children }) {
  const { prioridad } = useApp();
  const p = prioridad(r.prioridad);
  const lugar = r.ubicacionClase === 'habitacion' ? `Hab. ${r.ubicacion}` : r.ubicacion;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      <Link to={`/pendiente/${r.id}`} className={`tarjeta ${nueva ? 'nueva' : ''}`} style={{ '--pc': p?.color }}>
        {r.fotoId ? <Foto id={r.fotoId} mini className="mini-foto" alt="" /> : <div className="mini-foto"><Icon n={r.categoriaIcono || 'herramienta'} t={28} /></div>}
        <div style={{ minWidth: 0 }}>
          <div className="linea1">
            <span className="codigo">{r.codigo}</span><span>·</span>
            <span className="cortar" style={{ color: 'var(--tinta)' }}>{lugar}</span>
            {r.fueraDeServicio && !['verificado', 'anulado'].includes(r.estado) && <span className="pill fuera" title="Habitación fuera de servicio" style={{ marginLeft: 'auto' }}><Icon n="bloqueo" t={12} />F. S.</span>}
          </div>
          <div className="titulo">{r.titulo}</div>
          {/* 13.5 Tarjeta compacta: prioridad, estado y tiempo en una sola línea; quién lo tiene, en la siguiente */}
          <div className="linea3 una-linea">
            <PillEstado estado={r.estado} />
            <Semaforo r={r} />
            {r.vecesReabierto > 0 && r.estado !== 'reabierto' && <span className="pill" title="Veces que se reabrió"><Icon n="deshacer" t={12} />{r.vecesReabierto}</span>}
          </div>
          <div className="linea4 tenue">
            <PillPrioridad codigo={r.prioridad} />
            <span className="cortar">{r.responsable ? <><Icon n="persona" t={13} style={{ verticalAlign: '-2px' }} /> {r.responsable}</> : 'Sin asignar'}</span>
            {r.nComentarios > 0 && <span><Icon n="chat" t={13} style={{ verticalAlign: '-2px' }} /> {r.nComentarios}</span>}
          </div>
        </div>
      </Link>
      {children}
    </div>
  );
}

export const lugarDe = (r) => (r.ubicacionClase === 'habitacion' ? `Habitación ${r.ubicacion}` : r.ubicacion);
export const numero = (n, d = 0) => new Intl.NumberFormat('es-CO', { maximumFractionDigits: d }).format(n || 0);
export const pesos = (n) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n || 0);
export const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const fechaHora = (v) => formatoFechaHora(v);
export const horas = (h) => (h == null ? '—' : h < 48 ? `${numero(h, 1)} h` : `${numero(h / 24, 1)} d`);
export const msDe = ms;

// §17 Piezas comunes: se hacen una sola vez y todas las pantallas usan las mismas (menú «⋯», pestañas, barra de acción
// fija, tarjeta que se desliza, dictado por voz, llamar y escribir por WhatsApp).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { pasosAvisos } from '../pwa.js';
import { Enlace, useAbrir } from './ventana.jsx';
import { abrirCapa, alLiberar, cerrarCapas } from './historia.js';

/** Vibración corta al guardar o al terminar un gesto (solo si el celular la permite). */
export const vibrar = (ms = 15) => { try { navigator.vibrate?.(ms); } catch { /* sin vibración */ } };

/** Lo que se cierra con «Atrás», con Escape o tocando afuera. */
export function useCapa(cerrar) {
  const f = useRef(cerrar);
  f.current = cerrar;
  useEffect(() => abrirCapa((x) => f.current(x)), []);
  useEffect(() => {
    const t = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); f.current(); } };
    document.addEventListener('keydown', t);
    return () => document.removeEventListener('keydown', t);
  }, []);
}

/** Ir a una ruta desde algo que se cierra: las fichas se abren en ventana sobre la lista; lo demás, como página. */
export const esFicha = (ruta) => /^\/(pendiente|activos?|herramienta|rutina|ubicacion)\/[^/]+$/.test(ruta.split('?')[0]);
export function useIr() {
  const nav = useNavigate();
  const abrir = useAbrir();
  return (ruta) => { if (esFicha(ruta)) abrir(ruta); else { cerrarCapas(); alLiberar(() => nav(ruta)); } };
}

/**
 * Menú «⋯»: todo lo que no es la acción principal, siempre con su nombre. En el celular sale de abajo; en el computador,
 * junto al botón. `opciones`: [{ i, t, onClick | href | a, peligro, off (motivo por el que no se puede) }].
 */
export function MenuPuntos({ opciones, titulo = 'Más opciones', className = 'btn btn-icono', boton = null, extra = null }) {
  const [abierto, setAbierto] = useState(null);
  const l = opciones.filter(Boolean);
  if (!l.length) return null;
  return (
    <>
      <button type="button" className={className} aria-haspopup="menu" aria-expanded={!!abierto} aria-label={titulo} title={titulo}
        onClick={(e) => { e.stopPropagation(); setAbierto(e.currentTarget.getBoundingClientRect()); }}>{boton || <Icon n="puntos" />}</button>
      {abierto && <ListaMenu opciones={l} extra={extra} titulo={titulo} donde={abierto} onCerrar={() => setAbierto(null)} />}
    </>
  );
}
function ListaMenu({ opciones, extra, titulo, donde, onCerrar }) {
  useCapa(onCerrar);
  const ir = useIr();
  const ref = useRef(null);
  useEffect(() => { ref.current?.querySelector('button, a')?.focus({ preventScroll: true }); }, []);
  const tocar = (o) => (e) => { if (o.off) { e.preventDefault(); return; } onCerrar(); o.onClick?.(e); };
  const abajo = donde.bottom + 8 + opciones.length * 46 < window.innerHeight;
  const estilo = { '--der': `${Math.max(8, window.innerWidth - donde.right)}px`, ...(abajo ? { '--arr': `${donde.bottom + 6}px` } : { '--arr': 'auto', '--aba': `${window.innerHeight - donde.top + 6}px` }) };
  return createPortal(
    <div className="velo-menu" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="menu-puntos" role="menu" aria-label={titulo} ref={ref} style={estilo}>
        <div className="agarre" />
        {opciones.map((o) => {
          const c = <><Icon n={o.i || 'der'} t={18} /><span className="crece">{o.t}{o.off && <small>{o.off}</small>}</span></>;
          const p = { key: o.t, role: 'menuitem', className: o.peligro ? 'peligro' : '', 'aria-disabled': !!o.off };
          if (o.a) return <a {...p} key={o.t} href={o.a} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); onCerrar(); ir(o.a); }}>{c}</a>;
          if (o.href) return <a {...p} key={o.t} href={o.href} target={o.nueva ? '_blank' : undefined} rel="noreferrer" onClick={tocar(o)}>{c}</a>;
          return <button type="button" {...p} key={o.t} onClick={tocar(o)}>{c}</button>;
        })}
        {extra}
      </div>
    </div>, document.body);
}

/** Pestañas (subrayadas): cambian de sección. Para filtrar se usan los chips. `opciones`: [[clave, nombre, cuenta]]. */
export function Pestanas({ valor, opciones, onCambio, nombre = 'Secciones', className = '' }) {
  return (
    <div className={`pestanas ${className}`} role="tablist" aria-label={nombre}>
      {opciones.filter(Boolean).map(([k, t, n]) => <button key={k} type="button" role="tab" aria-selected={valor === k} className={valor === k ? 'activo' : ''} onClick={() => onCambio(k)}>{t}{n > 0 && <span className="cuenta-seccion">{n}</span>}</button>)}
    </div>
  );
}

/** Barra fija de abajo con la acción principal. Mientras está, la barra de navegación (y la cámara flotante) se oculta. */
export function BarraAccion({ children, nota = null }) {
  return <div className="barra-accion">{nota && <p className="barra-nota">{nota}</p>}<div className="barra-accion-fila">{children}</div></div>;
}

/** Barra de pasos: los ya hechos se pueden tocar. `pasos`: [[clave, nombre]]; `puede(clave)`: si se puede ir a ese. */
export function Progreso({ pasos, actual, puede, onIr }) {
  return (
    <>
      <span className="pasos-progreso">{pasos.map(([k, t], i) => {
        const va = i !== actual && puede(k);
        return <button key={k} type="button" className={i <= actual ? 'listo' : ''} disabled={!va} aria-current={i === actual ? 'step' : undefined} aria-label={va ? `Ir a ${t}` : t} title={t} onClick={() => onIr(k)}><i /></button>;
      })}</span>
      <span className="tenue peq num">{actual + 1} de {pasos.length}</span>
    </>
  );
}
/** Anterior y Siguiente, siempre los dos y en el mismo sitio. */
export const BotonesPaso = ({ onAnterior, textoAnterior = 'Anterior', children }) => <><button type="button" className="btn btn-anterior" disabled={!onAnterior} onClick={onAnterior || undefined}>{textoAnterior}</button>{children}</>;

/** Un dato del resumen, con «Cambiar» al lado. */
export function FilaResumen({ etiqueta, children, foto = null, onCambiar }) {
  return (
    <div className="fila-resumen">
      {foto}
      <div className="crece"><span>{etiqueta}</span><strong>{children}</strong></div>
      {onCambiar && <button type="button" className="enlace" aria-label={`Cambiar ${etiqueta.toLowerCase()}`} onClick={onCambiar}>Cambiar</button>}
    </div>
  );
}

/** §13 Al llegar al final de la lista se pide el resto. El botón queda por si el equipo no avisa. */
export function CargarAlBajar({ onVer, ocupado = false, texto = 'Ver más' }) {
  const ref = useRef(null);
  const f = useRef(onVer);
  f.current = onVer;
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const o = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) f.current(); }, { rootMargin: '600px 0px' });
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return <button type="button" className="btn" ref={ref} onClick={onVer} disabled={ocupado} aria-busy={ocupado}>{ocupado ? <><i className="girando" aria-hidden="true" />Cargando…</> : texto}</button>;
}

/** §11 Barra de lo elegido en una lista: cuántos van, elegir todos y qué hacer con ellos. `principal` y `segunda`: { t, i, onClick }. */
export function BarraSeleccion({ n, total, onTodos, onCerrar, principal, segunda = null }) {
  const boton = (x, clase) => x && <button type="button" className={`btn ${clase}`} disabled={!n} onClick={x.onClick}><Icon n={x.i} />{x.t}</button>;
  return (
    <div className="barra-accion barra-seleccion" role="region" aria-label="Elegidos">
      <p className="barra-nota"><strong aria-live="polite">{n ? `${n} ${n === 1 ? 'elegido' : 'elegidos'}` : 'Toque los que quiera elegir'}</strong>
        {n < total && <button type="button" className="enlace" onClick={onTodos}>Elegir los {total}</button>}</p>
      <div className="barra-accion-fila"><button type="button" className="btn btn-icono" onClick={onCerrar} aria-label="Dejar de elegir" title="Dejar de elegir"><Icon n="cerrar" /></button>{boton(segunda, '')}{boton(principal, 'btn-primario')}</div>
    </div>
  );
}

/** Botón principal de una lista («Nuevo proveedor»): en su sitio en el computador y fijo abajo en el celular. */
export function BotonNuevo({ t, i = 'mas', onClick, a = null }) {
  const b = a ? <Link className="btn btn-primario" to={a}><Icon n={i} />{t}</Link> : <button type="button" className="btn btn-primario" onClick={onClick}><Icon n={i} />{t}</button>;
  return <><span className="solo-escritorio">{b}</span><div className="solo-movil barra-accion con-nav"><div className="barra-accion-fila">{b}</div></div></>;
}

/** Botón que guarda: mientras trabaja dice «Guardando…» y no se puede tocar dos veces; inactivo, dice al lado por qué. */
export function BotonGuardar({ enviando = false, falta = null, texto = 'Guardar', textoEnviando = 'Guardando…', icono = null, clase = 'btn-primario', onClick, ...resto }) {
  return (
    <span className="boton-guardar">
      {falta && !enviando && <small className="falta-texto">{falta}</small>}
      <button type="button" className={`btn ${clase}`} disabled={enviando || !!falta} aria-busy={enviando} onClick={onClick} {...resto}>
        {enviando ? <i className="girando" aria-hidden="true" /> : icono && <Icon n={icono} />}{enviando ? textoEnviando : texto}
      </button>
    </span>
  );
}

/** §3.6 Tarjeta que se desliza hacia la derecha para la acción que sigue. El mismo botón está siempre a la vista. */
export function Deslizar({ texto, onAccion, children }) {
  const ref = useRef(null);
  const s = useRef({ x: null, y: 0, d: 0, firme: false });
  const [d, setD] = useState(0);
  const accion = useRef(onAccion);
  accion.current = onAccion;
  useEffect(() => {
    const el = ref.current;
    if (!el || !onAccion) return undefined;
    const UMBRAL = 96;
    const inicio = (e) => { const t = e.touches[0]; s.current = { x: e.touches.length === 1 ? t.clientX : null, y: t.clientY, d: 0, firme: false }; };
    const mover = (e) => {
      const c = s.current;
      if (c.x == null) return;
      const dx = e.touches[0].clientX - c.x, dy = e.touches[0].clientY - c.y;
      if (!c.firme) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { c.x = null; return; }
        if (dx < 14) return;
        c.firme = true;
      }
      e.preventDefault();
      const antes = c.d;
      c.d = Math.max(0, Math.min(140, dx));
      if (antes < UMBRAL && c.d >= UMBRAL) vibrar(10);
      setD(c.d);
    };
    const fin = () => { const listo = s.current.d >= UMBRAL; s.current = { x: null, y: 0, d: 0, firme: false }; setD(0); if (listo) accion.current?.(); };
    el.addEventListener('touchstart', inicio, { passive: true });
    el.addEventListener('touchmove', mover, { passive: false });
    el.addEventListener('touchend', fin); el.addEventListener('touchcancel', fin);
    return () => { el.removeEventListener('touchstart', inicio); el.removeEventListener('touchmove', mover); el.removeEventListener('touchend', fin); el.removeEventListener('touchcancel', fin); };
  }, [onAccion]);
  return (
    <div className={`deslizar ${d >= 96 ? 'listo' : ''}`} ref={ref}>
      {d > 0 && <span className="deslizar-fondo" aria-hidden="true"><Icon n="play" t={18} />{texto}</span>}
      <div className="deslizar-cuerpo" style={d ? { transform: `translateX(${d}px)`, transition: 'none' } : undefined}>{children}</div>
    </div>
  );
}

/** Dictar por voz (Chrome en Android y Safari en iPhone). Si el celular no lo tiene, el botón no aparece. */
const Voz = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export function BotonDictar({ onTexto }) {
  const [oye, setOye] = useState(null);
  useEffect(() => () => oye?.abort?.(), [oye]);
  if (!Voz) return null;
  const empezar = () => {
    if (oye) { oye.stop(); return; }
    const r = new Voz();
    r.lang = 'es-CO'; r.interimResults = false; r.maxAlternatives = 1;
    r.onresult = (e) => { const t = [...e.results].map((x) => x[0].transcript).join(' ').trim(); if (t) onTexto(t[0].toUpperCase() + t.slice(1)); };
    r.onend = () => setOye(null); r.onerror = () => setOye(null);
    try { r.start(); setOye(r); vibrar(10); } catch { setOye(null); }
  };
  return <button type="button" className={`btn ${oye ? 'btn-escuchando' : ''}`} onClick={empezar} aria-pressed={!!oye}><Icon n="microfono" />{oye ? 'Escuchando…' : 'Dictar'}</button>;
}

/** Frases de un toque. */
export function Frases({ lista, onElegir, elegida = null }) {
  if (!lista?.length) return null;
  return <div className="chips chips-envueltos" role="group" aria-label="Frases frecuentes">{lista.map((f) => <button key={f} type="button" className="chip" aria-pressed={elegida === f} onClick={() => { vibrar(10); onElegir(f); }}>{f}</button>)}</div>;
}

const soloNumeros = (t) => String(t || '').replace(/[^\d+]/g, '');
/** Número de WhatsApp: a un celular colombiano de 10 dígitos se le pone el 57. */
export const paraWhatsapp = (t) => { const n = soloNumeros(t).replace(/^\+/, ''); return /^3\d{9}$/.test(n) ? `57${n}` : n; };
/** §10 «Llamar» y «WhatsApp» a un proveedor. */
export function Contacto({ telefono, texto = '' }) {
  if (!soloNumeros(telefono)) return null;
  return (
    <span className="fila envolver contacto">
      <a className="btn" href={`tel:${soloNumeros(telefono)}`}><Icon n="telefono" t={17} />Llamar</a>
      <a className="btn" href={`https://wa.me/${paraWhatsapp(telefono)}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`} target="_blank" rel="noreferrer"><Icon n="chat" t={17} />WhatsApp</a>
    </span>
  );
}

/** Fila que se toca y abre una ficha: título, detalle y flecha. */
export function FilaEnlace({ to, onClick, icono, titulo, nota, der = null, serie, style, className = '' }) {
  const c = <>{icono && <Icon n={icono} t={18} />}<span className="crece"><strong className="fila-titulo">{titulo}</strong>{nota && <small>{nota}</small>}</span>{der}<Icon n="der" t={16} /></>;
  return to ? <Enlace className={`fila-enlace ${className}`} to={to} serie={serie} style={style} onClick={onClick}>{c}</Enlace> : <button type="button" className={`fila-enlace ${className}`} style={style} onClick={onClick}>{c}</button>;
}

/** §9.6 Avisos bloqueados: los pasos para activarlos en el celular que la persona tiene en la mano. */
export function PasosAvisos() {
  const [p, setP] = useState(null);
  useEffect(() => { pasosAvisos().then(setP); }, []);
  if (!p) return null;
  return <div className="peq"><strong>Los avisos están bloqueados. Para activarlos en {p.equipo}:</strong><ol className="pasos-guia">{p.pasos.map((x) => <li key={x}>{x}</li>)}</ol></div>;
}

/** §16.4 y §3.5 Hoja que sube desde abajo para elegir una opción (en lugar de la lista desplegable del navegador). */
export function HojaOpciones({ titulo, opciones, valor, onElegir, onCerrar }) {
  useCapa(onCerrar);
  return createPortal(
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="modal hoja-opciones" role="dialog" aria-modal="true" aria-label={titulo}>
        <div className="modal-cab"><h2>{titulo}</h2><button className="btn btn-fantasma btn-icono" onClick={onCerrar} aria-label="Cerrar"><Icon n="cerrar" /></button></div>
        <div className="modal-cuerpo menu-lista" role="listbox" aria-label={titulo}>
          {opciones.map(([k, t, nota]) => <button key={k} type="button" role="option" aria-selected={String(valor ?? '') === String(k)} onClick={() => { onCerrar(); alLiberar(() => onElegir(k)); }}>
            <span className="crece">{t}{nota && <small>{nota}</small>}</span>{String(valor ?? '') === String(k) && <Icon n="check" t={18} />}</button>)}
        </div>
      </div>
    </div>, document.body);
}
/** Botón que muestra lo elegido y abre la hoja. `opciones`: [[valor, texto, nota]]. */
export function Elegir({ titulo, opciones, valor, onCambio, className = 'btn', icono = null }) {
  const [abierto, setAbierto] = useState(false);
  const o = opciones.find(([k]) => String(k) === String(valor ?? ''));
  return (<>
    <button type="button" className={className} aria-haspopup="listbox" aria-label={`${titulo}: ${o?.[1] || 'sin elegir'}`} onClick={() => setAbierto(true)}>{icono && <Icon n={icono} t={18} />}<span className="cortar">{o?.[1] || titulo}</span><Icon n="abajo" t={16} /></button>
    {abierto && <HojaOpciones titulo={titulo} opciones={opciones} valor={valor} onElegir={onCambio} onCerrar={() => setAbierto(false)} />}
  </>);
}

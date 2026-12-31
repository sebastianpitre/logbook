// §10 Buscador general: una lupa que encuentra a la vez habitaciones, pendientes, activos, repuestos y personas.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, esCancelada } from '../api.js';
import { useApp } from '../estado.jsx';
import Icon from './Icon.jsx';
import { NombreMotel } from './motel.jsx';
import { nombreLugar } from './lugares.jsx';
import { BotonDictar, useCapa, useIr } from './piezas.jsx';
import { LectorQR, rutaDeQR } from './lectorQR.jsx';
import { recientes } from './recientes.js';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { buscador, textoBusqueda, textoLugar } from '@logica/busqueda.js';
import { compararLugares, sinSigla } from '@logica/orden.js';
import { lugarCorto } from '@logica/unidades.js';
import { plural } from '@logica/texto.js';

export const abrirBuscador = () => window.dispatchEvent(new CustomEvent('logbook:buscar'));

export function BuscadorGeneral() {
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    const abrir = () => setAbierto(true);
    const tecla = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setAbierto(true); } };
    window.addEventListener('logbook:buscar', abrir); window.addEventListener('keydown', tecla);
    return () => { window.removeEventListener('logbook:buscar', abrir); window.removeEventListener('keydown', tecla); };
  }, []);
  return abierto ? <Hoja onCerrar={() => setAbierto(false)} /> : null;
}

function Hoja({ onCerrar }) {
  const { catalogo, unidad, usuario, enLinea } = useApp();
  const ir = useIr();
  useCapa(onCerrar);
  const [q, setQ] = useState('');
  const [r, setR] = useState(null);
  const [qr, setQr] = useState(false);
  const caja = useRef(null);
  useEffect(() => { caja.current?.focus(); }, []);
  // Los lugares se buscan en el celular (también sin señal); lo demás, en el servidor
  const lugares = useMemo(() => {
    if (!q.trim()) return [];
    const cumple = buscador(q);
    return catalogo.ubicaciones.filter((u) => { const m = unidad(u.unidadId); return u.activa && m?.activa && cumple(textoBusqueda(textoLugar(u.clase, u.nombre), u.tipo, m.nombre, m.sigla)); }).sort(compararLugares).slice(0, 12);
  }, [q, catalogo.ubicaciones, unidad]);
  useEffect(() => {
    if (q.trim().length < 2) { setR(null); return undefined; }
    const c = new AbortController();
    const t = setTimeout(() => api.get(`/api/buscar?q=${encodeURIComponent(q.trim())}`, { signal: c.signal }).then(setR).catch((e) => { if (!esCancelada(e)) setR({ error: true }); }), 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [q]);
  const abiertos = new Map((r?.lugares || []).map((x) => [x.id, x.abiertos]));
  const fila = (clave, icono, titulo, nota, ruta) => (
    <button key={clave} type="button" className="fila-enlace" onClick={() => { onCerrar(); ir(ruta); }}>
      <Icon n={icono} t={20} /><span className="crece"><strong className="fila-titulo">{titulo}</strong><small>{nota}</small></span><Icon n="der" t={16} />
    </button>
  );
  const lugar = (u) => fila(`l${u.id}`, u.clase === 'habitacion' ? 'cama' : 'puerta', `${nombreLugar(u, unidad(u.unidadId))}`,
    <><NombreMotel id={u.unidadId} />{abiertos.get(u.id) > 0 && ` · ${plural(abiertos.get(u.id), 'pendiente abierto', 'pendientes abiertos')}`}</>, `/ubicacion/${u.id}`);
  const primero = lugares.length === 1 ? `/ubicacion/${lugares[0].id}` : r?.pendientes?.length === 1 && !lugares.length ? `/pendiente/${r.pendientes[0].id}` : r?.activos?.length === 1 && !lugares.length ? `/activos/${r.activos[0].id}` : null;
  const ultimos = recientes(usuario.id).map((id) => catalogo.ubicaciones.find((u) => u.id === id && u.activa)).filter(Boolean);
  const nada = q.trim().length >= 2 && !lugares.length && r && !r.error && !['pendientes', 'activos', 'repuestos', 'personas'].some((k) => r[k].length);
  return createPortal(
    <div className="velo-buscador" role="dialog" aria-modal="true" aria-label="Buscar en todo Logbook" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <form className="buscador-caja" onSubmit={(e) => { e.preventDefault(); if (primero) { onCerrar(); ir(primero); } }}>
        <button type="button" className="btn btn-icono btn-fantasma" onClick={onCerrar} aria-label="Cerrar"><Icon n="izq" /></button>
        <input ref={caja} className="entrada crece" type="search" placeholder="hol 29, aire, recepción…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar en todo Logbook" enterKeyHint="search" autoComplete="off" />
        <button type="button" className="btn btn-icono btn-fantasma" onClick={() => setQr(true)} aria-label="Escanear QR" title="Escanear QR"><Icon n="qr" /></button>
      </form>
      <div className="buscador-res">
        {!q.trim() && <>
          <p className="tenue peq" style={{ marginTop: '1rem' }}>Encuentra habitaciones, pendientes, activos, repuestos y personas. Por ejemplo, «hol 29» abre la habitación 29 de Hollywood.</p>
          <div className="fila" style={{ marginTop: '.75rem' }}><button type="button" className="btn" onClick={() => setQr(true)}><Icon n="qr" />Escanear QR</button><BotonDictar onTexto={setQ} /></div>
          {ultimos.length > 0 && <><h3>Últimos lugares</h3>{ultimos.map(lugar)}</>}
        </>}
        {lugares.length > 0 && <><h3>Habitaciones y áreas</h3>{lugares.map(lugar)}</>}
        {r?.pendientes?.length > 0 && <><h3>Pendientes</h3>{r.pendientes.map((x) => fila(`p${x.id}`, 'tareas', x.titulo, <><NombreMotel id={x.unidadId} nombre={x.unidad} /> · {lugarCorto(x)} · {NOMBRE_ESTADO[x.estado]} · {x.codigo}</>, `/pendiente/${x.id}`))}</>}
        {r?.activos?.length > 0 && <><h3>Activos</h3>{r.activos.map((x) => fila(`a${x.id}`, 'activo', [x.nombre, x.marca].filter(Boolean).join(' · '), <><NombreMotel id={x.unidadId} nombre={x.unidad} /> · {x.ubicacion ? (x.ubicacionClase === 'habitacion' ? `Hab. ${sinSigla(x.ubicacion, unidad(x.unidadId))}` : x.ubicacion) : 'Sin lugar'} · {x.codigo}</>, `/activos/${x.id}`))}</>}
        {r?.repuestos?.length > 0 && <><h3>Repuestos</h3>{r.repuestos.map((x) => fila(`r${x.id}`, 'caja', x.nombre, `${x.hay > 0 ? `Hay ${x.hay} ${x.unidadMedida || ''}` : 'Agotado'} · ${x.codigo}`, `/repuestos?q=${encodeURIComponent(x.codigo)}`))}</>}
        {r?.personas?.length > 0 && <><h3>Personas (sus pendientes)</h3>{r.personas.map((x) => fila(`u${x.id}`, 'persona', x.nombre, x.rol, `/?vista=todos&responsable=${x.id}`))}</>}
        {nada && <p className="tenue" style={{ marginTop: '1.5rem' }}>Nada coincide con «{q.trim()}». Pruebe con el motel y el número: «ald 12».</p>}
        {(r?.error || !enLinea) && q.trim() && <p className="tenue peq" style={{ marginTop: '1rem' }}>Sin señal solo se buscan habitaciones y áreas.</p>}
      </div>
      {qr && <LectorQR onCerrar={() => setQr(false)} onLeer={(t) => { const ruta = rutaDeQR(t); if (!ruta) return false; setQr(false); onCerrar(); ir(ruta); return true; }} />}
    </div>, document.body);
}

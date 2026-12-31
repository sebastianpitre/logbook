// Tablero de pendientes: agrupados por motel, por prioridad y antigüedad, con filtros a la vista, búsqueda y tiempo real.
// §8 Abre siempre en «Todas»; el motel y los filtros van en la dirección y no cambian las demás pantallas.
import { useJalarParaActualizar } from '../ui/jalar.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, esCancelada, qs } from '../api.js';
import { useApp, useEvento, useUnidadPantalla, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { abrirDocumento } from '../ui/documentos.jsx';
import { TareasProximas } from '../ui/cronograma.jsx';
import { ChipsMotel, FranjaMotel, GruposMotel, TituloMotel } from '../ui/motel.jsx';
import { SelectorUbicacion, nombreLugar } from '../ui/lugares.jsx';
import { Enlace, useAbrir } from '../ui/ventana.jsx';
import { BarraSeleccion } from '../ui/piezas.jsx';
import { guardarCopia, leerCopia } from '../ui/copia.js';
import { alLiberar } from '../ui/historia.js';
import { Cargando, Modal, PillEstado, PillPrioridad, Semaforo, TarjetaReporte, Vacio, fechaHora, pesos, useAvisos, useEscritorio } from '../ui/componentes.jsx';
import { estadoPush, activarPush } from '../pwa.js';
import { NOMBRE_ESTADO, PENDIENTES } from '@logica/constantes.js';
import { semaforo } from '@logica/tiempos.js';
import { lugarCorto } from '@logica/unidades.js';
import { quitarTildes } from '@logica/busqueda.js';
import { compararNombres } from '@logica/orden.js';
import { formatoFecha } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

// Estados (chips). Los de lo abierto salen de una sola consulta y `filtro` los separa aquí, por eso muestran cuántos hay.
const enCurso = (r) => PENDIENTES.includes(r.estado);
const VISTAS = [
  { k: 'abiertos', t: 'Abiertos', q: { estado: 'abiertos' }, filtro: () => true },
  { k: 'sin', t: 'Sin asignar', q: { estado: 'pendientes', responsable: 'sin' }, filtro: (r) => enCurso(r) && !r.responsableId },
  { k: 'vencidos', t: 'Vencidos', q: { estado: 'pendientes' }, filtro: (r, ahora) => enCurso(r) && semaforo(r, ahora)?.estado === 'vencido' },
  { k: 'espera', t: 'En espera', q: { estado: 'en_espera' }, filtro: (r) => r.estado === 'en_espera' },
  { k: 'verificar', t: 'Por verificar', q: { estado: 'terminado' }, filtro: (r) => r.estado === 'terminado' },
  { k: 'fuera', t: 'Fuera de servicio', q: { estado: 'abiertos', fuera: '1' }, filtro: (r) => r.fueraDeServicio },
  { k: 'cerrados', t: 'Cerrados', q: { estado: 'cerrados', orden: 'recientes' } },
  { k: 'todos', t: 'Todos', q: { estado: 'todos', orden: 'recientes' } },
  // Solo desde «Vistas»
  { k: 'repuesto', t: 'Esperando repuesto', q: { estado: 'en_espera' }, filtro: (r) => r.estado === 'en_espera' && /repuesto|material/.test(quitarTildes(r.esperaMotivo)), oculta: true },
];
const CAMPOS = ['estado', 'prioridad', 'categoria', 'ubicacion', 'responsable', 'reportadoPor', 'desde', 'hasta'];
const VISTAS_FIJAS = [
  { n: 'Míos', i: 'persona', p: 'responsable=yo' }, { n: 'Vencidos', i: 'reloj', p: 'vista=vencidos' },
  { n: 'Muy urgentes', i: 'alerta', p: 'prioridad=muy_urgente' }, { n: 'Esperando repuesto', i: 'caja', p: 'vista=repuesto' },
];

export default function Tablero() {
  const { catalogo, ahora, ordenPrioridad, puede, tiene, usuario, unidad, prioridad, categoria, ubicacion } = useApp();
  const [unidadId, setUnidadId] = useUnidadPantalla();
  const escritorio = useEscritorio();
  // 7.7 Vista en tabla para escritorio (gerencia la abre por defecto; quien supervisa o ve informes puede elegirla)
  const puedeTabla = puede('informes') || puede('tablero') && usuario.rol !== 'recepcion' && usuario.rol !== 'operador';
  const [modo, setModoRaw] = useState(() => leerLocal('logbook:tablero-modo', usuario.rol === 'gerencia' ? 'tabla' : 'tarjetas'));
  const setModo = (m) => { setModoRaw(m); guardarLocal('logbook:tablero-modo', m); };
  const enTabla = escritorio && puedeTabla && modo === 'tabla';
  const avisar = useAvisos();
  const [params, setParams] = useSearchParams();
  const vista = VISTAS.find((v) => v.k === params.get('vista')) || VISTAS[0];
  const filtros = Object.fromEntries(CAMPOS.map((c) => [c, params.get(c) || '']));
  const q = params.get('q') || '';
  const [texto, setTexto] = useState(q);
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [verFiltros, setVerFiltros] = useState(false);
  const [verVistas, setVerVistas] = useState(false);
  const [responsables, setResponsables] = useState([]);
  const [nuevos, setNuevos] = useState(new Set());
  // §11.1 Elegir varios para asignarlos o cambiarles la prioridad (null: no se está eligiendo)
  const [sel, setSel] = useState(null);
  const [lote, setLote] = useState('');
  const puedeAsignar = tiene('pendientes.asignar'), puedePrioridad = tiene('pendientes.prioridad');
  const conLote = puedeAsignar || puedePrioridad;
  const anteriores = useRef(null);
  const pedido = useRef(null);

  // Lo abierto se trae de todos los moteles (así se sabe cuántos hay en cada uno); cambiar de motel o de estado no consulta de nuevo
  const local = !!vista.filtro && !filtros.estado;
  const conUnidad = local ? null : unidadId;
  const kFiltros = qs(filtros);
  const consulta = useMemo(() => qs({ ...(local ? { estado: 'abiertos' } : vista.q), ...Object.fromEntries(new URLSearchParams(kFiltros)), unidad: conUnidad, q, limite: local ? 1000 : null }),
    [local, vista, kFiltros, conUnidad, q]);
  const documento = qs({ ...vista.q, ...Object.fromEntries(new URLSearchParams(kFiltros)), unidad: unidadId, q });

  const cargar = useCallback(async () => {
    pedido.current?.abort();
    const c = new AbortController();
    pedido.current = c;
    try {
      const r = await api.get(`/api/reportes?${consulta}`, { signal: c.signal });
      // Resalta lo que llegó en vivo
      if (anteriores.current) {
        const antes = anteriores.current;
        const n = new Set(r.filas.filter((x) => !antes.has(`${x.id}|${x.actualizado}`)).map((x) => x.id));
        if (n.size) { setNuevos(n); setTimeout(() => setNuevos(new Set()), 2000); }
      }
      anteriores.current = new Set(r.filas.map((x) => `${x.id}|${x.actualizado}`));
      setDatos(r); setError('');
      guardarCopia(usuario.id, 'tablero', consulta, r);
    } catch (e) { if (!esCancelada(e)) setError(e.message); }
  }, [consulta, usuario.id]);
  // §13 Primero lo último que se vio; lo de ahora llega por detrás
  useEffect(() => { anteriores.current = null; setDatos(leerCopia(usuario.id, 'tablero', consulta)?.d || null); setSel((s) => (s ? new Set() : s)); cargar(); return () => pedido.current?.abort(); }, [cargar]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get('/api/responsables').then(setResponsables).catch(() => {}); }, []);
  const indicadorJalar = useJalarParaActualizar(cargar);
  const espera = useRef(null);
  useEvento((e) => !e || e.tipo === 'reporte', () => { clearTimeout(espera.current); espera.current = setTimeout(cargar, 300); });

  // Búsqueda con pausa al escribir
  const fijar = useCallback((cambios) => setParams((p) => {
    const n = new URLSearchParams(p);
    for (const [k, v] of Object.entries(cambios)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace: true }), [setParams]);
  useEffect(() => {
    const t = setTimeout(() => { if (q !== texto.trim()) fijar({ q: texto.trim() }); }, 300);
    return () => clearTimeout(t);
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  const delMotel = useCallback((r) => !unidadId || r.unidadId === unidadId, [unidadId]);
  const todas = useMemo(() => (datos?.filas || []).filter((r) => !local || vista.filtro(r, ahora)), [datos, vista, ahora, local]);
  const filas = useMemo(() => todas.filter(delMotel), [todas, delMotel]);
  const porMotel = useMemo(() => { if (!local || !datos) return null; const m = new Map(); for (const r of todas) m.set(r.unidadId, (m.get(r.unidadId) || 0) + 1); return m; }, [todas, local, datos]);
  const porEstado = useMemo(() => {
    if (!local || !datos) return {};
    const l = datos.filas.filter(delMotel);
    return Object.fromEntries(VISTAS.filter((v) => v.filtro).map((v) => [v.k, l.filter((r) => v.filtro(r, ahora)).length]));
  }, [datos, delMotel, ahora, local]);
  const ordenadas = useMemo(() => {
    const m = (id) => catalogo.unidades.findIndex((u) => u.id === id);
    return [...filas].sort((a, b) => (unidadId ? 0 : m(a.unidadId) - m(b.unidadId))
      || (vista.q.orden === 'recientes' ? 0 : (ordenPrioridad[a.prioridad] ?? 9) - (ordenPrioridad[b.prioridad] ?? 9) || new Date(a.creado) - new Date(b.creado)));
  }, [filas, vista, ordenPrioridad, catalogo.unidades, unidadId]);
  const serie = ordenadas.map((r) => `/pendiente/${r.id}`);
  const otros = local && unidadId ? todas.length - filas.length : 0;

  const ub = filtros.ubicacion && ubicacion(Number(filtros.ubicacion));
  const fichas = [
    filtros.estado && ['estado', NOMBRE_ESTADO[filtros.estado] || filtros.estado],
    filtros.prioridad && ['prioridad', filtros.prioridad.split(',').map((x) => prioridad(x)?.nombre || x).join(', ')],
    filtros.categoria && ['categoria', categoria(Number(filtros.categoria))?.nombre || 'Categoría'],
    filtros.ubicacion && ['ubicacion', ub ? nombreLugar(ub, unidad(ub.unidadId)) : 'Ubicación'],
    filtros.responsable && ['responsable', filtros.responsable === 'yo' ? 'Míos' : filtros.responsable === 'sin' ? 'Sin asignar' : responsables.find((x) => String(x.id) === filtros.responsable)?.nombre || 'Responsable'],
    filtros.reportadoPor && ['reportadoPor', filtros.reportadoPor === String(usuario.id) ? 'Reportados por mí' : `Reportó: ${todas.find((r) => String(r.reportadoPorId) === filtros.reportadoPor)?.reportadoPor || 'otra persona'}`],
    filtros.desde && ['desde', `Desde ${formatoFecha(filtros.desde)}`],
    filtros.hasta && ['hasta', `Hasta ${formatoFecha(filtros.hasta)}`],
  ].filter(Boolean);

  const elegir = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const exportar = async () => {
    const { exportarLista } = await import('../ui/exportar.js');
    exportarLista(filas, catalogo).catch((e) => avisar(e.message, 'error'));
  };

  return (
    <>
      {indicadorJalar}
      <Cabecera titulo="Pendientes" sub={datos ? `${plural(filas.length, 'pendiente', 'pendientes')} · ${vista.t.toLowerCase()}` : ' '} sinBuscar sinBarra
        principal={{ t: 'Reportar daño', i: 'camara', a: '/reportar', clase: 'btn-accion' }}
        mas={[
          conLote && filas.length > 0 && { i: 'lista', t: sel ? 'Dejar de elegir' : 'Elegir varios', onClick: () => setSel(sel ? null : new Set()) },
          { i: 'etiqueta', t: 'Vistas guardadas', onClick: () => setVerVistas(true) },
          { i: 'tabla', t: 'Descargar Excel', onClick: exportar, off: filas.length ? null : 'No hay pendientes en la lista' },
          { i: 'descargar', t: 'Descargar PDF', onClick: () => abrirDocumento(`/api/reportes/pdf?${documento}`, { descargar: true }).catch((e) => avisar(e.message, 'error')), off: filas.length ? null : 'No hay pendientes en la lista' },
          { i: 'imprimir', t: 'Imprimir', onClick: () => abrirDocumento(`/api/reportes/pdf?${documento}`).catch((e) => avisar(e.message, 'error')), off: filas.length ? null : 'No hay pendientes en la lista' },
        ]} />
      <div className="contenido">
        <TareasProximas unidad={unidadId} />
        <BannerAvisos />
        <div className="barra-pegada pila-chica">
          <div className="fila">
            <label className="crece" style={{ position: 'relative' }}>
              <span className="oculto-visual">Buscar</span>
              <Icon n="buscar" t={18} style={{ position: 'absolute', left: 12, top: 13, color: 'var(--tinta-3)' }} />
              <input className="entrada" type="search" placeholder="Buscar: hab 29, ducha, recepción…" title="Buscar por motel, habitación, daño, persona o número" value={texto} onChange={(e) => setTexto(e.target.value)} style={{ paddingLeft: 38 }} />
            </label>
            <button className="btn" onClick={() => setVerFiltros(true)} aria-label="Filtros">
              <Icon n="filtro" /><span className="solo-escritorio">Filtros</span>{fichas.length > 0 && <span>({fichas.length})</span>}
            </button>
            {puedeTabla && escritorio && (
              <div className="segmentado" role="radiogroup" aria-label="Forma de ver">
                <button aria-pressed={!enTabla} onClick={() => setModo('tarjetas')}><Icon n="lista" t={16} />Tarjetas</button>
                <button aria-pressed={enTabla} onClick={() => setModo('tabla')}><Icon n="tabla" t={16} />Tabla</button>
              </div>
            )}
          </div>
          <ChipsMotel valor={unidadId} onCambio={setUnidadId} conteos={porMotel} />
          <div className="chips" role="toolbar" aria-label="Estado">
            {VISTAS.filter((v) => !v.oculta || v === vista).map((v) => (
              <button key={v.k} className="chip chip-estado" aria-pressed={v.k === vista.k} onClick={() => fijar({ vista: v.k === 'abiertos' ? '' : v.k, estado: '' })}>{v.t}{porEstado[v.k] != null && <span className="cuenta">{porEstado[v.k]}</span>}</button>
            ))}
          </div>
          {fichas.length > 0 && (
            <div className="chips" aria-label="Filtros puestos">
              {fichas.map(([k, t]) => <button key={k} className="chip chip-puesto" onClick={() => fijar({ [k]: '' })} aria-label={`Quitar filtro ${t}`}>{t}<Icon n="cerrar" t={14} /></button>)}
              {fichas.length > 1 && <button className="chip chip-texto" onClick={() => fijar(Object.fromEntries(CAMPOS.map((c) => [c, ''])))}>Quitar todos</button>}
            </div>
          )}
        </div>
        <FranjaMotel valor={unidadId} onCambio={setUnidadId} otros={otros} />
        {error && <div className="banda peligro"><Icon n="alerta" />{error}</div>}
        {!datos && !error ? <Cargando /> : filas.length === 0 ? (
          <div className="panel"><Vacio titulo={fichas.length || q ? 'Nada coincide con la búsqueda' : vista.k === 'abiertos' ? 'Todo al día' : 'No hay pendientes aquí'}
            texto={otros > 0 ? `Hay ${plural(otros, 'pendiente', 'pendientes')} en otros moteles.` : vista.k === 'abiertos' && !fichas.length && !q ? 'No hay daños pendientes. Cuando alguien reporte uno, aparecerá aquí al instante.' : null}
            accion={fichas.length || q ? <button className="btn" onClick={() => { setTexto(''); fijar({ q: '', ...Object.fromEntries(CAMPOS.map((c) => [c, ''])) }); }}>Limpiar</button>
              : vista.k === 'abiertos' ? <Link to="/reportar" className="btn btn-accion"><Icon n="camara" />Reportar daño</Link> : null} /></div>
        ) : enTabla ? <TablaPendientes filas={filas} nuevos={nuevos} agrupar={!unidadId && catalogo.unidades.length > 1} sel={conLote ? sel || new Set() : null} onElegir={elegir} onVarios={(ids, si) => setSel((s) => { const n = new Set(s); for (const id of ids) if (si) n.add(id); else n.delete(id); return n.size ? n : null; })} /> : (
          <GruposMotel filas={ordenadas} agrupar={!unidadId} texto={(n) => (vista.k === 'abiertos' ? plural(n, 'abierto', 'abiertos') : n)}>
            {(l) => <div className="lista-tarjetas">{l.map((r) => (sel ? <label key={r.id} className={`tarjeta-elegir ${sel.has(r.id) ? 'elegida' : ''}`}><input type="checkbox" checked={sel.has(r.id)} onChange={() => elegir(r.id)} aria-label={`Elegir ${r.codigo}`} /><span className="crece" inert=""><TarjetaReporte r={r} conMotel={false} /></span></label>
              : <TarjetaReporte key={r.id} r={r} conMotel={false} nueva={nuevos.has(r.id)} serie={serie} />))}</div>}
          </GruposMotel>
        )}
        {datos && datos.total > (datos.filas?.length || 0) && <p className="tenue peq" style={{ textAlign: 'center' }}>Se muestran los primeros {datos.filas.length} de {datos.total}. Use los filtros para ver el resto.</p>}
        {sel && <BarraSeleccion n={sel.size} total={filas.length} onTodos={() => setSel(new Set(filas.map((r) => r.id)))} onCerrar={() => setSel(null)}
          principal={puedeAsignar ? { t: 'Asignar', i: 'persona', onClick: () => setLote('asignar') } : null} segunda={puedePrioridad ? { t: 'Prioridad', i: 'bandera', onClick: () => setLote('prioridad') } : null} />}
      </div>
      {lote && <DialogoLote accion={lote} filas={filas.filter((r) => sel?.has(r.id))} onCerrar={() => setLote('')} onListo={() => { setLote(''); setSel(null); cargar(); }} />}
      {verFiltros && <Filtros filtros={filtros} unidadId={unidadId} vista={vista} q={q} responsables={responsables} filas={datos?.filas || []} onCerrar={() => setVerFiltros(false)} onAplicar={(f) => { setVerFiltros(false); alLiberar(() => fijar(f)); }} />}
      {verVistas && <Vistas actual={params} onCerrar={() => setVerVistas(false)} onElegir={(p) => { setVerVistas(false); alLiberar(() => { const n = new URLSearchParams(p); setTexto(n.get('q') || ''); setParams(n, { replace: true }); }); }} />}
    </>
  );
}

/** §11.1 Asignar o cambiar la prioridad de los elegidos. */
function DialogoLote({ accion, filas, onCerrar, onListo }) {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [valor, setValor] = useState('');
  const [personas, setPersonas] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [omitidos, setOmitidos] = useState(null);
  const moteles = [...new Set(filas.map((r) => r.unidadId))];
  // Solo quien puede trabajar en todos los moteles elegidos
  useEffect(() => {
    if (accion !== 'asignar') return;
    Promise.all(moteles.map((id) => api.get(`/api/responsables?unidad=${id}`))).then((l) => setPersonas((l[0] || []).filter((p) => l.every((x) => x.some((y) => y.id === p.id))))).catch((e) => { avisar(e.message, 'error'); setPersonas([]); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await api.post('/api/pendientes/lote', { ids: filas.map((x) => x.id), accion, ...(accion === 'asignar' ? { responsableId: Number(valor) } : { prioridad: valor }) });
      avisar(r.cambiados ? `${plural(r.cambiados, 'pendiente cambiado', 'pendientes cambiados')}.` : 'Ya estaban así.');
      if (r.omitidos.length) { setOmitidos(r.omitidos); setEnviando(false); } else onListo();
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  if (omitidos) return <Modal titulo="Estos no se cambiaron" onCerrar={onListo} sinPreguntar pie={<button className="btn btn-primario" onClick={onListo}>Entendido</button>}><ul className="lista-simple">{omitidos.map((x, i) => <li key={i}><span className="crece"><strong>{x.codigo || 'Pendiente'}</strong> {x.motivo}</span></li>)}</ul></Modal>;
  return (
    <Modal titulo={`${accion === 'asignar' ? 'Asignar' : 'Cambiar la prioridad de'} ${plural(filas.length, 'pendiente', 'pendientes')}`} onCerrar={onCerrar} sinPreguntar
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!valor || enviando || filas.length > 200} onClick={enviar}>{enviando ? 'Guardando…' : accion === 'asignar' ? 'Asignar' : 'Cambiar'}</button></>}>
      {accion === 'asignar' ? (
        <label className="campo"><span>Responsable</span><select className="entrada" value={valor} disabled={!personas} onChange={(e) => setValor(e.target.value)}><option value="">{personas ? 'Elegir…' : 'Cargando…'}</option>{(personas || []).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
          {personas && !personas.length && <small className="tenue">Nadie trabaja en todos esos moteles. Elija pendientes de un solo motel.</small>}</label>
      ) : <label className="campo"><span>Prioridad nueva</span><select className="entrada" value={valor} onChange={(e) => setValor(e.target.value)}><option value="">Elegir…</option>{catalogo.prioridades.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}</select></label>}
      {filas.length > 200 && <p className="texto-alta">Máximo 200 a la vez: elija menos.</p>}
    </Modal>
  );
}

/** §8.5 Hoja de filtros: dice cuántos va a mostrar antes de cerrarla. */
function Filtros({ filtros, unidadId, vista, q, responsables, filas, onCerrar, onAplicar }) {
  const { catalogo, ahora } = useApp();
  const [f, setF] = useState(filtros);
  const [n, setN] = useState(null);
  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(() => {
      const local = !!vista.filtro && !f.estado;
      const puestos = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
      api.get(`/api/reportes?${qs({ ...(local ? { estado: 'abiertos' } : vista.q), ...puestos, unidad: unidadId, q, limite: local && vista.k !== 'abiertos' ? 1000 : 1 })}`, { signal: c.signal })
        .then((r) => setN(local && vista.k !== 'abiertos' ? r.filas.filter((x) => vista.filtro(x, ahora)).length : r.total)).catch(() => {});
    }, 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [f]); // eslint-disable-line react-hooks/exhaustive-deps
  const reportadores = [...new Map(filas.filter((r) => r.reportadoPorId).map((r) => [r.reportadoPorId, r.reportadoPor])).entries()];
  const sel = (k, opciones, vacio = 'Todos') => (
    <select className="entrada" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
      <option value="">{vacio}</option>
      {opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  );
  return (
    <Modal titulo="Filtros" onCerrar={onCerrar} sinPreguntar
      pie={<><button className="btn" onClick={() => setF(Object.fromEntries(CAMPOS.map((k) => [k, ''])))}>Limpiar</button>
        <button className="btn btn-primario" onClick={() => onAplicar(f)}>{n == null ? 'Ver pendientes' : `Ver ${plural(n, 'pendiente', 'pendientes')}`}</button></>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Prioridad</span>{sel('prioridad', catalogo.prioridades.map((p) => [p.codigo, p.nombre]), 'Todas')}</label>
        <label className="campo"><span>Categoría</span>{sel('categoria', catalogo.categorias.map((c) => [c.id, c.nombre]), 'Todas')}</label>
        <label className="campo"><span>Responsable</span>{sel('responsable', [['yo', 'Yo'], ['sin', 'Sin asignar'], ...responsables.map((p) => [p.id, p.nombre])])}</label>
        <div className="campo"><span>Habitación o área</span><SelectorUbicacion unidadId={unidadId} valor={Number(f.ubicacion) || null} libre vacio="Todas" onCambio={(id) => setF({ ...f, ubicacion: id ? String(id) : '' })} /></div>
        <label className="campo"><span>Desde</span><input className="entrada" type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} /></label>
        <label className="campo"><span>Hasta</span><input className="entrada" type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} /></label>
        <label className="campo"><span>Reportado por</span>{sel('reportadoPor', reportadores)}</label>
      </div>
    </Modal>
  );
}

/** §8.6 Vistas guardadas: las de siempre y las que cada persona guarda en este equipo. */
function Vistas({ actual, onCerrar, onElegir }) {
  const { usuario } = useApp();
  const clave = `logbook:vistas:${usuario.id}`;
  const [mias, setMias] = useState(() => leerLocal(clave, []) || []);
  const [nombre, setNombre] = useState('');
  const poner = (l) => { setMias(l); guardarLocal(clave, l); };
  const p = actual.toString();
  return (
    <Modal titulo="Vistas" descripcion="Un toque y queda el tablero filtrado." onCerrar={onCerrar} sinPreguntar>
      <div className="pila-chica">
        {VISTAS_FIJAS.map((v) => <button key={v.n} className="btn btn-bloque btn-izq" onClick={() => onElegir(v.p)}><Icon n={v.i} />{v.n}</button>)}
        {mias.map((v) => (
          <div key={v.n} className="fila">
            <button className="btn crece btn-izq" onClick={() => onElegir(v.p)}><Icon n="etiqueta" />{v.n}</button>
            <button className="btn btn-icono btn-fantasma" onClick={() => poner(mias.filter((x) => x !== v))} aria-label={`Borrar la vista ${v.n}`}><Icon n="cerrar" /></button>
          </div>
        ))}
      </div>
      {p ? (
        <div className="campo"><span>Guardar lo que está viendo ahora</span>
          <div className="fila"><input className="entrada crece" value={nombre} maxLength={40} placeholder="Ej.: Plomería de Aladdin" onChange={(e) => setNombre(e.target.value)} />
            <button className="btn btn-primario" disabled={!nombre.trim()} onClick={() => { poner([...mias.filter((x) => x.n !== nombre.trim()), { n: nombre.trim(), p }].slice(-12)); setNombre(''); }}>Guardar</button></div>
        </div>
      ) : <p className="tenue peq">Para guardar una vista, primero filtre el tablero (motel, estado o búsqueda) y vuelva aquí.</p>}
    </Modal>
  );
}

/** Invita a activar los avisos en el celular (una vez; se puede cerrar). */
function BannerAvisos() {
  const avisar = useAvisos();
  const [estado, setEstado] = useState(null);
  const [cerrado, setCerrado] = useState(() => leerLocal('logbook:banner-avisos', false));
  useEffect(() => { if (!cerrado) estadoPush().then(setEstado); }, [cerrado]);
  if (cerrado || !estado || ['activo', 'bloqueado'].includes(estado.estado)) return null;
  const cerrar = () => { setCerrado(true); guardarLocal('logbook:banner-avisos', true); };
  const activar = async () => {
    try { await activarPush(); avisar('Avisos activados en este dispositivo.'); cerrar(); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <div className="banda info" style={{ alignItems: 'flex-start' }}>
      <Icon n="campana" />
      <span className="crece" style={{ fontWeight: 400 }}>{estado.estado === 'no-soportado' ? estado.motivo : 'Active los avisos para enterarse de lo muy urgente y de lo que le asignen, sin tener la app abierta.'}</span>
      {estado.estado === 'inactivo' && <button className="btn" onClick={activar}>Activar</button>}
      <button className="btn btn-chico btn-icono btn-fantasma" onClick={cerrar} aria-label="Cerrar aviso"><Icon n="cerrar" t={15} /></button>
    </div>
  );
}

/** Tabla densa para escritorio: se ordena por cualquier columna (y se recuerda) y cada fila abre el pendiente. */
function TablaPendientes({ filas, nuevos, agrupar, sel = null, onElegir, onVarios }) {
  const { ordenPrioridad, ahora, catalogo, unidad } = useApp();
  const casilla = (l, t, Celda = 'td') => <Celda className="celda-elegir"><label><input type="checkbox" checked={l.length > 0 && l.every((r) => sel.has(r.id))} onChange={(e) => onVarios(l.map((r) => r.id), e.target.checked)} aria-label={t} /></label></Celda>;
  const abrir = useAbrir();
  const [orden, setOrdenRaw] = useState(() => leerLocal('logbook:tablero-orden', { k: 'prioridad', asc: true }));
  const setOrden = (o) => { setOrdenRaw(o); guardarLocal('logbook:tablero-orden', o); };
  // §17.4 Sin ningún costo en la lista, la columna no se muestra: el ancho es para el daño
  const conCosto = filas.some((r) => Number(r.costo) > 0);
  const COLS = [
    { k: 'ubicacion', t: 'Lugar', v: (r) => r.ubicacion, cmp: compararNombres },
    { k: 'titulo', t: 'Daño', v: (r) => r.titulo },
    { k: 'prioridad', t: 'Prioridad', v: (r) => ordenPrioridad[r.prioridad] ?? 9 },
    { k: 'estado', t: 'Estado', v: (r) => r.estado },
    { k: 'responsable', t: 'Responsable', v: (r) => r.responsable || '~' },
    { k: 'tiempo', t: 'Tiempo', v: (r) => semaforo(r, ahora)?.restante ?? Infinity },
    { k: 'creado', t: 'Reportado', v: (r) => new Date(r.creado).getTime() },
    conCosto && { k: 'costo', t: 'Costo', v: (r) => Number(r.costo) || 0, der: true },
    { k: 'codigo', t: 'Número', v: (r) => r.codigo },
  ].filter(Boolean);
  const col = COLS.find((c) => c.k === orden.k) || COLS[2];
  const comparar = (a, b) => {
    const x = col.v(a), y = col.v(b);
    const c = col.cmp ? col.cmp(x, y) : typeof x === 'string' ? x.localeCompare(y, 'es', { numeric: true }) : x === y ? 0 : x - y;
    return (orden.asc ? c : -c) || new Date(a.creado) - new Date(b.creado);
  };
  const grupos = agrupar ? catalogo.unidades.map((u) => [u.id, filas.filter((r) => r.unidadId === u.id).sort(comparar)]).filter(([, l]) => l.length) : [[null, [...filas].sort(comparar)]];
  const serie = grupos.flatMap(([, l]) => l.map((r) => `/pendiente/${r.id}`));
  const cab = (c) => (
    <th key={c.k} className={c.der ? 'der' : ''} aria-sort={orden.k === c.k ? (orden.asc ? 'ascending' : 'descending') : 'none'}>
      <button className="enlace" style={{ color: 'inherit' }} onClick={() => setOrden({ k: c.k, asc: orden.k === c.k ? !orden.asc : true })}>
        {c.t}{orden.k === c.k ? (orden.asc ? ' ▲' : ' ▼') : ''}</button>
    </th>
  );
  return (
    <div className="panel tabla-envoltura">
      <table className="tabla tabla-pendientes">
        <thead><tr>{sel && casilla(filas, 'Elegir todos', 'th')}{COLS.map(cab)}</tr></thead>
        {grupos.map(([id, l]) => (
          <tbody key={id || 0}>
            {id && <tr className="fila-motel">{sel && casilla(l, `Elegir los de ${unidad(id)?.nombre}`)}<td colSpan={COLS.length}><TituloMotel id={id} nota={l.length} /></td></tr>}
            {l.map((r) => (
              <tr key={r.id} className={`${nuevos.has(r.id) ? 'nueva' : ''} ${sel?.has(r.id) ? 'elegida' : ''}`} onClick={() => abrir(`/pendiente/${r.id}`, serie)} style={{ cursor: 'pointer' }}>
                {sel && <td className="celda-elegir" onClick={(e) => e.stopPropagation()}><label><input type="checkbox" checked={sel.has(r.id)} onChange={() => onElegir(r.id)} aria-label={`Elegir ${r.codigo}`} /></label></td>}
                <td><strong>{lugarCorto(r)}</strong>{r.fueraDeServicio && !['verificado', 'anulado'].includes(r.estado) && <span className="pill fuera" style={{ marginLeft: 6 }}><Icon n="bloqueo" t={12} />F. S.</span>}</td>
                <td className="ancho" title={r.titulo}><span className="cortar" style={{ display: 'block' }}>{r.titulo}</span></td>
                <td><PillPrioridad codigo={r.prioridad} /></td>
                <td><PillEstado estado={r.estado} /></td>
                <td>{r.responsable || <span className="tenue">Sin asignar</span>}</td>
                <td className="tiempo"><Semaforo r={r} corto /></td>
                <td className="peq" title={fechaHora(r.creado)}>{fechaCorta(r.creado)}</td>
                {conCosto && <td className="der num">{Number(r.costo) > 0 ? pesos(r.costo) : ''}</td>}
                <td><Enlace to={`/pendiente/${r.id}`} serie={serie} className="codigo">{r.codigo}</Enlace></td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
const fechaCorta = (v) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' }).format(new Date(v));

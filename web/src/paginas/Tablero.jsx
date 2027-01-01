// Tablero de pendientes: por atender, por revisar y cerrados. Lo por atender va por urgencia y, en cada una, primero lo vencido
// (solicitud del 01/01/2027, §5). Abre siempre en «Todos»; el motel y los filtros van en la dirección y no cambian las demás pantallas.
import { useJalarParaActualizar } from '../ui/jalar.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, esCancelada, qs } from '../api.js';
import { useApp, useEvento, useUnidadPantalla, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { abrirDocumento } from '../ui/documentos.jsx';
import { TareasProximas } from '../ui/cronograma.jsx';
import { ChipsMotel, FranjaMotel, PillMotel, TituloMotel } from '../ui/motel.jsx';
import { SelectorUbicacion, nombreLugar } from '../ui/lugares.jsx';
import { Enlace, useAbrir } from '../ui/ventana.jsx';
import { BarraSeleccion, Pestanas } from '../ui/piezas.jsx';
import { EtiquetaUrgencia, PillDevuelto, Tiempo, estiloUrgencia } from '../ui/urgencia.jsx';
import { useAcciones } from '../ui/acciones.jsx';
import { guardarCopia, leerCopia } from '../ui/copia.js';
import { alLiberar } from '../ui/historia.js';
import { Cargando, Modal, PillEstado, TarjetaReporte, Vacio, fechaHora, pesos, useAvisos, useEscritorio } from '../ui/componentes.jsx';
import { estadoPush, activarPush } from '../pwa.js';
import { NOMBRE_ESTADO, PENDIENTES } from '@logica/constantes.js';
import { semaforo } from '@logica/tiempos.js';
import { accionesDisponibles } from '@logica/flujo.js';
import { SOLO, URGENCIAS, compararUrgencia, cumpleSolo, tiempoCorto } from '@logica/urgencia.js';
import { lugarCorto } from '@logica/unidades.js';
import { compararNombres } from '@logica/orden.js';
import { formatoFecha } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

// Tres pestañas. Lo abierto sale de una sola consulta y cada pestaña toma lo suyo, por eso muestran cuántos hay.
const VISTAS = [
  { k: 'abiertos', t: 'Por atender', q: { estado: 'pendientes' }, filtro: (r) => PENDIENTES.includes(r.estado) },
  { k: 'verificar', t: 'Por revisar', q: { estado: 'terminado' }, filtro: (r) => r.estado === 'terminado' },
  { k: 'cerrados', t: 'Cerrados', q: { estado: 'cerrados', orden: 'recientes' } },
  { k: 'todos', t: 'Todos los estados', q: { estado: 'todos', orden: 'recientes' }, oculta: true }, // desde el buscador: todo lo de una persona
];
const CAMPOS = ['estado', 'prioridad', 'categoria', 'ubicacion', 'responsable', 'reportadoPor', 'desde', 'hasta', 'solo'];
const DE_AQUI = ['prioridad', 'solo']; // en lo abierto no van al servidor: se filtran aquí, para poder decir cuántos hay en cada urgencia
const VISTAS_FIJAS = [
  { n: 'Míos', i: 'persona', p: 'responsable=yo' }, { n: 'Sin asignar', i: 'mano', p: 'solo=sin' }, { n: 'Vencidos', i: 'reloj', p: 'solo=vencidos' },
  { n: 'Muy urgentes', i: 'alerta', p: 'prioridad=muy_urgente' }, { n: 'Esperando repuesto', i: 'caja', p: 'solo=repuesto' }, { n: 'Fuera de servicio', i: 'bloqueo', p: 'solo=fuera' },
];

export default function Tablero() {
  const { catalogo, ahora, puede, tiene, usuario, unidad, prioridad, categoria, ubicacion } = useApp();
  const [unidadId, setUnidadId] = useUnidadPantalla();
  const escritorio = useEscritorio();
  // 7.7 Tabla para el computador: se ordena por cualquier columna. Se elige en «⋯»
  const puedeTabla = escritorio && (puede('informes') || (puede('tablero') && usuario.rol !== 'recepcion' && usuario.rol !== 'operador'));
  const [modo, setModoRaw] = useState(() => leerLocal('logbook:tablero-ver', 'lista'));
  const setModo = (m) => { setModoRaw(m); guardarLocal('logbook:tablero-ver', m); };
  const enTabla = puedeTabla && modo === 'tabla';
  // §5.2 Por urgencia o por motel: se recuerda por persona
  const [agrupar, setAgruparRaw] = useState(() => leerLocal(`logbook:tablero-agrupar:${usuario.id}`, 'urgencia'));
  const setAgrupar = (a) => { setAgruparRaw(a); guardarLocal(`logbook:tablero-agrupar:${usuario.id}`, a); };
  const avisar = useAvisos();
  const [params, setParams] = useSearchParams();
  const vista = VISTAS.find((v) => v.k === params.get('vista')) || VISTAS[0];
  // Las direcciones de antes («?vista=vencidos») siguen sirviendo: ahora son un filtro
  const filtros = Object.fromEntries(CAMPOS.map((c) => [c, params.get(c) || (c === 'solo' && SOLO[params.get('vista')] ? params.get('vista') : '')]));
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
  const kFiltros = qs(local ? { ...filtros, ...Object.fromEntries(DE_AQUI.map((k) => [k, ''])) } : filtros);
  const consulta = useMemo(() => qs({ ...(local ? { estado: 'abiertos' } : vista.q), ...Object.fromEntries(new URLSearchParams(kFiltros)), unidad: conUnidad, q, limite: local ? 1000 : null }),
    [local, vista, kFiltros, conUnidad, q]);
  const documento = qs({ ...vista.q, ...Object.fromEntries(Object.entries(filtros).filter(([, v]) => v)), unidad: unidadId, q });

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
    if ('solo' in cambios && SOLO[n.get('vista')]) n.delete('vista');
    for (const [k, v] of Object.entries(cambios)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace: true }), [setParams]);
  useEffect(() => {
    const t = setTimeout(() => { if (q !== texto.trim()) fijar({ q: texto.trim() }); }, 300);
    return () => clearTimeout(t);
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  const delMotel = useCallback((r) => !unidadId || r.unidadId === unidadId, [unidadId]);
  const deUrgencia = useCallback((r) => !local || !filtros.prioridad || filtros.prioridad.split(',').includes(r.prioridad), [local, filtros.prioridad]);
  const deEstaVista = useMemo(() => (datos?.filas || []).filter((r) => !local || (vista.filtro(r) && cumpleSolo(r, filtros.solo, ahora))), [datos, vista, ahora, local, filtros.solo]);
  const todas = useMemo(() => deEstaVista.filter(deUrgencia), [deEstaVista, deUrgencia]);
  const filas = useMemo(() => todas.filter(delMotel), [todas, delMotel]);
  const porMotel = useMemo(() => { if (!local || !datos) return null; const m = new Map(); for (const r of todas) m.set(r.unidadId, (m.get(r.unidadId) || 0) + 1); return m; }, [todas, local, datos]);
  const porUrgencia = useMemo(() => { const m = {}; for (const r of deEstaVista) if (delMotel(r)) m[r.prioridad] = (m[r.prioridad] || 0) + 1; return m; }, [deEstaVista, delMotel]);
  const cuantos = (v) => (local && datos && v.filtro ? datos.filas.filter((r) => delMotel(r) && v.filtro(r)).length : 0);
  const recientes = vista.q.orden === 'recientes';
  const grupos = useMemo(() => {
    if (recientes) return [[null, filas]];
    const l = [...filas].sort((a, b) => compararUrgencia(a, b, ahora));
    const de = (campo, ids) => ids.map((id) => [id, l.filter((r) => r[campo] === id)]).filter(([, x]) => x.length);
    if (agrupar === 'motel') return unidadId ? [[unidadId, l]] : de('unidadId', catalogo.unidades.map((u) => u.id));
    return de('prioridad', URGENCIAS.map((u) => u.codigo));
  }, [filas, recientes, agrupar, unidadId, catalogo.unidades, ahora]);
  const ordenadas = grupos.flatMap(([, l]) => l);
  const serie = ordenadas.map((r) => `/pendiente/${r.id}`);
  const otros = local && unidadId ? todas.length - filas.length : 0;

  const ub = filtros.ubicacion && ubicacion(Number(filtros.ubicacion));
  const fichas = [
    filtros.estado && ['estado', NOMBRE_ESTADO[filtros.estado] || filtros.estado],
    filtros.prioridad && !local && ['prioridad', filtros.prioridad.split(',').map((x) => prioridad(x)?.nombre || x).join(', ')],
    filtros.categoria && ['categoria', categoria(Number(filtros.categoria))?.nombre || 'Categoría'],
    filtros.ubicacion && ['ubicacion', ub ? nombreLugar(ub, unidad(ub.unidadId)) : 'Ubicación'],
    filtros.responsable && ['responsable', filtros.responsable === 'yo' ? 'Míos' : filtros.responsable === 'sin' ? 'Sin asignar' : responsables.find((x) => String(x.id) === filtros.responsable)?.nombre || 'Responsable'],
    filtros.reportadoPor && ['reportadoPor', filtros.reportadoPor === String(usuario.id) ? 'Reportados por mí' : `Reportó: ${todas.find((r) => String(r.reportadoPorId) === filtros.reportadoPor)?.reportadoPor || 'otra persona'}`],
    filtros.desde && ['desde', `Desde ${formatoFecha(filtros.desde)}`],
    filtros.hasta && ['hasta', `Hasta ${formatoFecha(filtros.hasta)}`],
    filtros.solo && ['solo', filtros.solo.split(',').map((k) => SOLO[k]?.t).filter(Boolean).join(' y ')],
    vista.oculta && ['vista', vista.t],
  ].filter(Boolean);

  const [ejecutar, dialogo] = useAcciones(() => cargar(), (x) => setDatos((d) => d && ({ ...d, filas: d.filas.map((y) => (y.id === x.id ? { ...y, ...x } : y)) })));
  const filtrado = fichas.length > 0 || !!q || !!filtros.prioridad;
  const elegir = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const exportar = async () => {
    const { exportarLista } = await import('../ui/exportar.js');
    exportarLista(filas, catalogo).catch((e) => avisar(e.message, 'error'));
  };

  return (
    <>
      {indicadorJalar}
      <Cabecera titulo="Pendientes" sinBuscar sinBarra
        principal={{ t: 'Reportar daño', i: 'camara', a: '/reportar', clase: 'btn-accion' }}
        mas={[
          conLote && filas.length > 0 && { i: 'lista', t: sel ? 'Dejar de elegir' : 'Elegir varios', onClick: () => setSel(sel ? null : new Set()) },
          puedeTabla && { i: enTabla ? 'lista' : 'tabla', t: enTabla ? 'Ver como lista' : 'Ver como tabla', onClick: () => setModo(enTabla ? 'lista' : 'tabla') },
          { i: 'etiqueta', t: 'Vistas guardadas', onClick: () => setVerVistas(true) },
          { i: 'tabla', t: 'Descargar Excel', onClick: exportar, off: filas.length ? null : 'No hay pendientes en la lista' },
          { i: 'descargar', t: 'Descargar PDF', onClick: () => abrirDocumento(`/api/reportes/pdf?${documento}`, { descargar: true }).catch((e) => avisar(e.message, 'error')), off: filas.length ? null : 'No hay pendientes en la lista' },
          { i: 'imprimir', t: 'Imprimir', onClick: () => abrirDocumento(`/api/reportes/pdf?${documento}`).catch((e) => avisar(e.message, 'error')), off: filas.length ? null : 'No hay pendientes en la lista' },
        ]} />
      <div className="contenido">
        <LoDeArriba d={datos?.arriba} sinRevisar={vista.k === 'verificar'} onVer={() => fijar(Object.fromEntries([...CAMPOS, 'vista', 'q'].map((k) => [k, k === 'vista' ? 'verificar' : ''])))} onAsignar={ejecutar} />
        <BannerAvisos />
        <Pestanas nombre="Pendientes" className="pestanas-tablero" valor={filtros.estado ? '' : vista.k} onCambio={(k) => fijar({ vista: k === 'abiertos' ? '' : k, estado: '', solo: '' })}
          opciones={VISTAS.filter((v) => !v.oculta).map((v) => [v.k, v.t, cuantos(v)])} />
        {local && <CajasUrgencia cuenta={porUrgencia} valor={filtros.prioridad} onCambio={(p) => fijar({ prioridad: p })} />}
        <div className="barra-pegada pila-chica">
          <div className="fila barra-tablero">
            <label className="crece buscar-tablero">
              <span className="oculto-visual">Buscar</span>
              <Icon n="buscar" t={18} />
              <input className="entrada" type="search" placeholder="Buscar: hab 29, ducha, recepción…" title="Buscar por motel, habitación, daño, persona o número" value={texto} onChange={(e) => setTexto(e.target.value)} />
            </label>
            {catalogo.unidades.length > 1 && !enTabla && !recientes && <label className="agrupar"><span className="solo-escritorio">Agrupar:</span>
              <select value={agrupar} onChange={(e) => setAgrupar(e.target.value)} aria-label="Agrupar por"><option value="urgencia">Urgencia</option><option value="motel">Motel</option></select><Icon n="abajo" t={16} /></label>}
            <button className="btn" onClick={() => setVerFiltros(true)} aria-label="Filtros">
              <Icon n="filtro" /><span className="solo-escritorio">Filtros</span>{fichas.length > 0 && <span>({fichas.length})</span>}
            </button>
          </div>
          <ChipsMotel valor={unidadId} onCambio={setUnidadId} conteos={porMotel} todas="Todos" soloCon />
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
          <div className="panel"><Vacio titulo={filtrado ? 'Nada coincide con la búsqueda' : vista.k === 'abiertos' ? 'Todo al día' : 'No hay pendientes aquí'}
            texto={otros > 0 ? `Hay ${plural(otros, 'pendiente', 'pendientes')} en otros moteles.` : vista.k === 'abiertos' && !filtrado ? 'No hay daños pendientes. Cuando alguien reporte uno, aparecerá aquí al instante.' : null}
            accion={filtrado ? <button className="btn" onClick={() => { setTexto(''); fijar({ q: '', ...Object.fromEntries(CAMPOS.map((c) => [c, ''])) }); }}>Limpiar</button>
              : vista.k === 'abiertos' ? <Link to="/reportar" className="btn btn-accion"><Icon n="camara" />Reportar daño</Link> : null} /></div>
        ) : enTabla ? <TablaPendientes filas={filas} nuevos={nuevos} agrupar={!unidadId && catalogo.unidades.length > 1} sel={conLote ? sel || new Set() : null} onElegir={elegir} onVarios={(ids, si) => setSel((s) => { const n = new Set(s); for (const id of ids) if (si) n.add(id); else n.delete(id); return n.size ? n : null; })} /> : (
          grupos.map(([k, l]) => (
            <section key={k || 'todo'} className={`grupo-lista ${k && agrupar === 'urgencia' ? 'grupo-urgencia' : ''}`} style={k && agrupar === 'urgencia' ? estiloUrgencia(k) : null}>
              {k && !(agrupar === 'motel' && unidadId) && (agrupar === 'motel' ? <TituloMotel id={k} nota={plural(l.length, 'pendiente', 'pendientes')} />
                : <h2 className="titulo-urgencia"><EtiquetaUrgencia codigo={k} /><small><b>{l.length}</b><span className="solo-escritorio"> {l.length === 1 ? 'pendiente' : 'pendientes'}</span></small></h2>)}
              {escritorio ? <div className="filas-pendientes">{l.map((r) => <FilaPendiente key={r.id} r={r} nueva={nuevos.has(r.id)} serie={serie} conUrgencia={!k || agrupar === 'motel'} conMotel={!unidadId && agrupar !== 'motel'} sel={sel} onElegir={elegir} onAsignar={puedeAsignar ? ejecutar : null} />)}</div>
                : <div className="lista-tarjetas">{l.map((r) => (sel ? <label key={r.id} className={`tarjeta-elegir ${sel.has(r.id) ? 'elegida' : ''}`}><input type="checkbox" checked={sel.has(r.id)} onChange={() => elegir(r.id)} aria-label={`Elegir ${r.codigo}`} /><span className="crece" inert=""><TarjetaReporte r={r} conMotel={agrupar !== 'motel'} conUrgencia={!k || agrupar === 'motel'} /></span></label>
                  : <TarjetaReporte key={r.id} r={r} conMotel={agrupar !== 'motel'} conUrgencia={!k || agrupar === 'motel'} nueva={nuevos.has(r.id)} serie={serie} />))}</div>}
            </section>
          ))
        )}
        {datos && datos.total > (datos.filas?.length || 0) && <p className="tenue peq" style={{ textAlign: 'center' }}>Se muestran los primeros {datos.filas.length} de {datos.total}. Use los filtros para ver el resto.</p>}
        <TareasProximas unidad={unidadId} />
        {sel && <BarraSeleccion n={sel.size} total={filas.length} onTodos={() => setSel(new Set(filas.map((r) => r.id)))} onCerrar={() => setSel(null)}
          principal={puedeAsignar ? { t: 'Asignar', i: 'persona', onClick: () => setLote('asignar') } : null} segunda={puedePrioridad ? { t: 'Urgencia', i: 'bandera', onClick: () => setLote('prioridad') } : null} />}
      </div>
      {dialogo}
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
    <Modal titulo={`${accion === 'asignar' ? 'Asignar' : 'Cambiar la urgencia de'} ${plural(filas.length, 'pendiente', 'pendientes')}`} onCerrar={onCerrar} sinPreguntar
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!valor || enviando || filas.length > 200} onClick={enviar}>{enviando ? 'Guardando…' : accion === 'asignar' ? 'Asignar' : 'Cambiar'}</button></>}>
      {accion === 'asignar' ? (
        <label className="campo"><span>Responsable</span><select className="entrada" value={valor} disabled={!personas} onChange={(e) => setValor(e.target.value)}><option value="">{personas ? 'Elegir…' : 'Cargando…'}</option>{(personas || []).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
          {personas && !personas.length && <small className="tenue">Nadie trabaja en todos esos moteles. Elija pendientes de un solo motel.</small>}</label>
      ) : <label className="campo"><span>Urgencia nueva</span><select className="entrada" value={valor} onChange={(e) => setValor(e.target.value)}><option value="">Elegir…</option>{catalogo.prioridades.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}</select></label>}
      {filas.length > 200 && <p className="texto-alta">Máximo 200 a la vez: elija menos.</p>}
    </Modal>
  );
}

/** §8.5 Hoja de filtros: dice cuántos va a mostrar antes de cerrarla. */
function Filtros({ filtros, unidadId, vista, q, responsables, filas, onCerrar, onAplicar }) {
  const { catalogo } = useApp();
  const [f, setF] = useState(filtros);
  const solo = f.solo ? f.solo.split(',') : [];
  const alternar = (k) => setF({ ...f, solo: (solo.includes(k) ? solo.filter((x) => x !== k) : [...solo, k]).join(',') });
  const [n, setN] = useState(null);
  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(() => {
      const puestos = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
      api.get(`/api/reportes?${qs({ ...vista.q, ...puestos, unidad: unidadId, q, limite: f.solo ? 1000 : 1 })}`, { signal: c.signal }).then((r) => setN(r.total)).catch(() => {});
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
      {vista.filtro && <div className="campo"><span>Mostrar solo</span><div className="chips chips-envueltos">
        {Object.entries(SOLO).filter(([k]) => vista.k === 'abiertos' || k === 'fuera').map(([k, x]) => <button key={k} type="button" className="chip" aria-pressed={solo.includes(k)} onClick={() => alternar(k)}>{x.t}</button>)}</div></div>}
      <div className="rejilla-campos">
        <label className="campo"><span>Urgencia</span>{sel('prioridad', catalogo.prioridades.map((p) => [p.codigo, p.nombre]), 'Todas')}</label>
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

/** §5.2 Siempre arriba: lo muy urgente que nadie ha tomado (hasta que alguien lo tome) y, para Recepción y Administrador, lo que espera su visto bueno. */
function LoDeArriba({ d, sinRevisar, onVer, onAsignar }) {
  const { ahora, usuario } = useApp();
  if (!d) return null;
  const { sinAsignar: s, revisar: v } = d;
  const acciones = s.length ? accionesDisponibles(s[0], usuario) : [];
  const serie = v.filas.map((r) => `/pendiente/${r.id}`);
  return (<>
    {s.length > 0 && (
      <section className="aviso-urgente" role="status">
        <Icon n="alerta" t={22} />
        <div className="crece"><strong>{s.length} muy urgente{s.length > 1 ? 's' : ''} sin asignar</strong>{s.slice(0, 3).map((r) => <Enlace key={r.id} to={`/pendiente/${r.id}`} serie={s.map((x) => `/pendiente/${x.id}`)}>{r.unidad}, {lugarCorto(r)}: {r.titulo}</Enlace>)}</div>
        {s.length === 1 && (acciones.includes('asignar') || acciones.includes('tomar')) && <button className="btn" onClick={() => onAsignar(acciones.includes('asignar') ? 'asignar' : 'tomar', s[0])}>{acciones.includes('asignar') ? 'Asignar' : 'Tomar'}</button>}
      </section>
    )}
    {v.n > 0 && !sinRevisar && (
      <section className="panel por-revisar">
        <div className="panel-cab"><div><h2>Por revisar <span className="cuenta-seccion">{v.n}</span></h2><p>{v.n === 1 ? 'Espera' : 'El más antiguo espera'} hace {tiempoCorto(ahora - new Date(v.desde))}. Diga si quedó bien.</p></div>
          {v.n > v.filas.length && <button className="btn" onClick={onVer}>Ver los {v.n}</button>}</div>
        <div className="filas-revisar">{v.filas.map((r) => (
          <Enlace key={r.id} to={`/pendiente/${r.id}`} serie={serie}><PillMotel id={r.unidadId} nombre={r.unidad} className="suave" /><strong>{lugarCorto(r)}</strong><span className="crece">{r.titulo}</span><Tiempo r={r} /><Icon n="der" t={16} /></Enlace>
        ))}</div>
      </section>
    )}
  </>);
}

/** §5.2 Las cuatro urgencias con su cuenta: un toque filtra, otro lo quita. En cero, atenuada. */
function CajasUrgencia({ cuenta, valor, onCambio }) {
  return (
    <div className="cajas-urgencia" role="group" aria-label="Filtrar por urgencia">
      {URGENCIAS.map((u) => {
        const n = cuenta[u.codigo] || 0;
        return <button key={u.codigo} type="button" className={n ? '' : 'en-cero'} style={estiloUrgencia(u.codigo)} aria-pressed={valor === u.codigo} onClick={() => onCambio(valor === u.codigo ? '' : u.codigo)}><EtiquetaUrgencia codigo={u.codigo} /><b>{n}</b></button>;
      })}
    </div>
  );
}

/** Una línea por pendiente en el computador: motel, lugar, daño, tiempo, responsable y número. */
function FilaPendiente({ r, nueva, serie, conUrgencia, conMotel, sel, onElegir, onAsignar }) {
  const { usuario } = useApp();
  const cerrado = ['verificado', 'anulado'].includes(r.estado);
  const asignar = !r.responsableId && onAsignar && accionesDisponibles(r, usuario).includes('asignar');
  return (
    <div className={`fila-pendiente ${nueva ? 'nueva' : ''} ${sel?.has(r.id) ? 'elegida' : ''} ${conUrgencia ? 'con-urgencia' : ''} ${conMotel ? '' : 'sin-motel'}`}>
      {sel && <label className="celda-elegir"><input type="checkbox" checked={sel.has(r.id)} onChange={() => onElegir(r.id)} aria-label={`Elegir ${r.codigo}`} /></label>}
      {conUrgencia && <span><EtiquetaUrgencia codigo={r.prioridad} /></span>}
      {conMotel && <span><PillMotel id={r.unidadId} nombre={r.unidad} className="suave" /></span>}
      <strong className="lugar-fila">{lugarCorto(r)}{r.fueraDeServicio && !cerrado && <span className="pill fuera" title="Fuera de servicio"><Icon n="bloqueo" t={12} />F. S.</span>}</strong>
      <Enlace to={`/pendiente/${r.id}`} serie={serie} className="dano-fila" title={r.titulo}><span className="cortar">{r.titulo}</span><PillDevuelto r={r} /></Enlace>
      <Tiempo r={r} />
      {r.estado === 'terminado' ? <span className="cortar tenue" title={r.revisa ? `Espera a ${r.revisa}` : ''}>{r.revisa ? `Espera a ${r.revisa}` : ''}</span>
        : asignar ? <span><button type="button" className="enlace" onClick={() => onAsignar('asignar', r)}>Asignar</button></span> : <span className="cortar" title={r.responsable || ''}>{r.responsable || <span className="tenue">Sin asignar</span>}</span>}
      <span className="codigo">{r.codigo}</span>
    </div>
  );
}

/** Tabla densa para escritorio: se ordena por cualquier columna (y se recuerda) y cada fila abre el pendiente. */
function TablaPendientes({ filas, nuevos, agrupar, sel = null, onElegir, onVarios }) {
  const { ahora, catalogo, unidad } = useApp();
  const casilla = (l, t, Celda = 'td') => <Celda className="celda-elegir"><label><input type="checkbox" checked={l.length > 0 && l.every((r) => sel.has(r.id))} onChange={(e) => onVarios(l.map((r) => r.id), e.target.checked)} aria-label={t} /></label></Celda>;
  const abrir = useAbrir();
  const [orden, setOrdenRaw] = useState(() => leerLocal('logbook:tablero-orden', { k: 'prioridad', asc: true }));
  const setOrden = (o) => { setOrdenRaw(o); guardarLocal('logbook:tablero-orden', o); };
  // §17.4 Sin ningún costo en la lista, la columna no se muestra: el ancho es para el daño
  const conCosto = filas.some((r) => Number(r.costo) > 0);
  const COLS = [
    { k: 'ubicacion', t: 'Lugar', v: (r) => r.ubicacion, cmp: compararNombres },
    { k: 'titulo', t: 'Daño', v: (r) => r.titulo },
    { k: 'prioridad', t: 'Urgencia', cmp: (a, b) => compararUrgencia(a, b, ahora), v: (r) => r },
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
                <td><EtiquetaUrgencia codigo={r.prioridad} /></td>
                <td><PillEstado estado={r.estado} /></td>
                <td>{r.responsable || <span className="tenue">Sin asignar</span>}</td>
                <td><Tiempo r={r} /></td>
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

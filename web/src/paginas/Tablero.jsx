// Tablero de pendientes: tarjetas ordenadas por prioridad y antigüedad, filtros, búsqueda y tiempo real.
import { useJalarParaActualizar } from '../ui/jalar.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera, SelectorUnidad } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { BotonDocumento } from '../ui/documentos.jsx';
import { TareasProximas } from '../ui/cronograma.jsx';
import { Cargando, Modal, PillEstado, PillPrioridad, Semaforo, TarjetaReporte, Vacio, fechaHora, pesos, useAvisos } from '../ui/componentes.jsx';
import { estadoPush, activarPush } from '../pwa.js';
import { leerLocal, guardarLocal } from '../estado.jsx';
import { ESTADOS, NOMBRE_ESTADO } from '@logica/constantes.js';
import { semaforo } from '@logica/tiempos.js';

// Vistas rápidas (chips). `filtro` se aplica en la web sobre lo que devuelve el servidor.
const VISTAS = [
  { k: 'abiertos', t: 'Abiertos', q: { estado: 'abiertos' } },
  { k: 'sin', t: 'Sin asignar', q: { estado: 'pendientes', responsable: 'sin' } },
  { k: 'vencidos', t: 'Vencidos', q: { estado: 'pendientes' }, filtro: (r, ahora) => semaforo(r, ahora)?.estado === 'vencido' },
  { k: 'espera', t: 'En espera', q: { estado: 'en_espera' } },
  { k: 'verificar', t: 'Por verificar', q: { estado: 'terminado' } },
  { k: 'fuera', t: 'Fuera de servicio', q: { estado: 'abiertos', fuera: '1' } },
  { k: 'cerrados', t: 'Cerrados', q: { estado: 'cerrados', orden: 'recientes' } },
  { k: 'todos', t: 'Todos', q: { estado: 'todos', orden: 'recientes' } },
];
const CAMPOS = ['estado', 'prioridad', 'categoria', 'ubicacion', 'responsable', 'reportadoPor', 'desde', 'hasta'];

export default function Tablero() {
  const { unidadSel, setUnidadSel, catalogo, ahora, ordenPrioridad, puede, usuario } = useApp();
  // 7.7 Vista en tabla para escritorio (gerencia la abre por defecto; quien supervisa o ve informes puede elegirla)
  const puedeTabla = puede('informes') || puede('tablero') && usuario.rol !== 'recepcion' && usuario.rol !== 'operador';
  const [modo, setModoRaw] = useState(() => leerLocal('logbook:tablero-modo', usuario.rol === 'gerencia' ? 'tabla' : 'tarjetas'));
  const setModo = (m) => { setModoRaw(m); guardarLocal('logbook:tablero-modo', m); };
  const enTabla = puedeTabla && modo === 'tabla';
  const avisar = useAvisos();
  const [params, setParams] = useSearchParams();
  const vista = VISTAS.find((v) => v.k === params.get('vista')) || VISTAS[0];
  const filtros = Object.fromEntries(CAMPOS.map((c) => [c, params.get(c) || '']));
  const nFiltros = CAMPOS.filter((c) => filtros[c]).length;
  const [texto, setTexto] = useState(params.get('q') || '');
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [verFiltros, setVerFiltros] = useState(false);
  const [nuevos, setNuevos] = useState(new Set());
  const anteriores = useRef(null);

  const consulta = useMemo(() => ({ ...vista.q, ...Object.fromEntries(Object.entries(filtros).filter(([, v]) => v)), unidad: unidadSel, q: params.get('q') }),
    [params, unidadSel]); // eslint-disable-line react-hooks/exhaustive-deps

  const cargar = useCallback(async () => {
    try {
      const r = await api.get(`/api/reportes?${qs(consulta)}`);
      // Resalta lo que llegó en vivo
      if (anteriores.current) {
        const antes = anteriores.current;
        const n = new Set(r.filas.filter((x) => !antes.has(`${x.id}|${x.actualizado}`)).map((x) => x.id));
        if (n.size) { setNuevos(n); setTimeout(() => setNuevos(new Set()), 2000); }
      }
      anteriores.current = new Set(r.filas.map((x) => `${x.id}|${x.actualizado}`));
      setDatos(r); setError('');
    } catch (e) { setError(e.message); }
  }, [consulta]);
  useEffect(() => { anteriores.current = null; setDatos(null); cargar(); }, [cargar]);
  const indicadorJalar = useJalarParaActualizar(cargar);
  const espera = useRef(null);
  useEvento((e) => !e || e.tipo === 'reporte', () => { clearTimeout(espera.current); espera.current = setTimeout(cargar, 300); });

  // Búsqueda con pausa al escribir
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') || '') === texto.trim()) return;
      setParams((p) => { const n = new URLSearchParams(p); if (texto.trim()) n.set('q', texto.trim()); else n.delete('q'); return n; }, { replace: true });
    }, 350);
    return () => clearTimeout(t);
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  const fijar = (cambios) => setParams((p) => {
    const n = new URLSearchParams(p);
    for (const [k, v] of Object.entries(cambios)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace: true });

  const filas = useMemo(() => {
    const l = (datos?.filas || []).filter((r) => !vista.filtro || vista.filtro(r, ahora));
    return l;
  }, [datos, vista, ahora]);
  const resumen = useMemo(() => {
    const c = {};
    for (const r of filas) c[r.prioridad] = (c[r.prioridad] || 0) + 1;
    return { porPrioridad: c, vencidos: filas.filter((r) => semaforo(r, ahora)?.estado === 'vencido').length };
  }, [filas, ahora]);

  const exportar = async () => {
    const { exportarLista } = await import('../ui/exportar.js');
    exportarLista(filas, catalogo).catch((e) => avisar(e.message, 'error'));
  };

  return (
    <>
      {indicadorJalar}
      <Cabecera titulo="Pendientes" sub={datos ? `${filas.length}${datos.total > filas.length && !vista.filtro ? ` de ${datos.total}` : ''} ${vista.t.toLowerCase()}` : ' '}>
        <SelectorUnidad valor={unidadSel} onCambio={setUnidadSel} compacto />
        <Link to="/reportar" className="btn btn-accion solo-escritorio"><Icon n="camara" />Reportar daño</Link>
      </Cabecera>
      <div className="contenido">
        <TareasProximas unidad={unidadSel} />
        <BannerAvisos />
        <div className="barra-pegada pila-chica">
        <div className="fila">
          <label className="crece" style={{ position: 'relative' }}>
            <span className="oculto-visual">Buscar</span>
            <Icon n="buscar" t={18} style={{ position: 'absolute', left: 12, top: 13, color: 'var(--tinta-3)' }} />
            <input className="entrada" type="search" placeholder="Buscar" title="Buscar por número, título o habitación" value={texto} onChange={(e) => setTexto(e.target.value)} style={{ paddingLeft: 38 }} />
          </label>
          <button className="btn" onClick={() => setVerFiltros(true)} aria-label="Filtros">
            <Icon n="filtro" />{nFiltros > 0 ? <span>Filtros ({nFiltros})</span> : <span className="solo-escritorio">Filtros</span>}
          </button>
          <div className="solo-escritorio fila">
            {puedeTabla && (
              <div className="segmentado" role="group" aria-label="Forma de ver">
                <button aria-pressed={!enTabla} onClick={() => setModo('tarjetas')} title="Tarjetas"><Icon n="lista" t={15} />Tarjetas</button>
                <button aria-pressed={enTabla} onClick={() => setModo('tabla')} title="Tabla"><Icon n="tabla" t={15} />Tabla</button>
              </div>
            )}
            <button className="btn btn-icono" onClick={exportar} disabled={!filas.length} title="Descargar Excel" aria-label="Descargar Excel"><Icon n="descargar" /></button>
            <BotonDocumento className="btn btn-icono" ruta={`/api/reportes/pdf?${qs(consulta)}`} modo="descargar" icono="imprimir" texto="Lista en PDF" soloIcono />
          </div>
        </div>
        <div className="chips" role="toolbar" aria-label="Vistas rápidas">
          {VISTAS.map((v) => (
            <button key={v.k} className="chip" aria-pressed={v.k === vista.k} onClick={() => fijar({ vista: v.k === 'abiertos' ? '' : v.k })}>{v.t}</button>
          ))}
        </div>
        </div>
        {filas.length > 0 && vista.k !== 'cerrados' && vista.k !== 'todos' && (
          <div className="chips" aria-label="Resumen por prioridad">
            {catalogo.prioridades.filter((p) => resumen.porPrioridad[p.codigo]).map((p) => (
              <button key={p.codigo} className="chip" aria-pressed={filtros.prioridad === p.codigo} onClick={() => fijar({ prioridad: filtros.prioridad === p.codigo ? '' : p.codigo })}
                style={{ borderColor: p.color }}><span className="punto" style={{ width: 9, height: 9, borderRadius: '50%', background: p.color, display: 'inline-block' }} />{p.nombre}<span className="cuenta">{resumen.porPrioridad[p.codigo]}</span></button>
            ))}
            {resumen.vencidos > 0 && <span className="chip" style={{ color: 'var(--alta)', borderColor: 'var(--alta)', cursor: 'default' }}><Icon n="reloj" t={15} />{resumen.vencidos} vencidos</span>}
          </div>
        )}
        {error && <div className="banda peligro"><Icon n="alerta" />{error}</div>}
        {!datos && !error ? <Cargando /> : filas.length === 0 ? (
          <div className="panel"><Vacio titulo={nFiltros || params.get('q') ? 'Nada coincide con la búsqueda' : vista.k === 'abiertos' ? 'Todo al día' : 'No hay pendientes aquí'}
            texto={vista.k === 'abiertos' && !nFiltros ? 'No hay daños pendientes. Cuando alguien reporte uno, aparecerá aquí al instante.' : null}
            accion={vista.k === 'abiertos' ? <Link to="/reportar" className="btn btn-accion"><Icon n="camara" />Reportar daño</Link> : null} /></div>
        ) : (
          <>
            {enTabla && <div className="solo-escritorio-bloque"><TablaPendientes filas={filas} nuevos={nuevos} variasUnidades={!unidadSel && catalogo.unidades.length > 1} /></div>}
            <div className={`lista-tarjetas ${enTabla ? 'solo-movil-bloque' : ''}`}>
              {[...filas].sort((a, b) => (vista.q.orden === 'recientes' ? 0 : (ordenPrioridad[a.prioridad] ?? 9) - (ordenPrioridad[b.prioridad] ?? 9) || new Date(a.creado) - new Date(b.creado)))
                .map((r) => <TarjetaReporte key={r.id} r={r} nueva={nuevos.has(r.id)} />)}
            </div>
          </>
        )}
        {filas.length > 0 && (
          <div className="fila solo-movil" style={{ justifyContent: 'center' }}>
            <button className="btn btn-chico btn-fantasma" onClick={exportar}><Icon n="descargar" t={15} />Excel</button>
            <a className="btn btn-chico btn-fantasma" href={`/imprimir/lista?${qs(consulta)}`} target="_blank" rel="noreferrer"><Icon n="imprimir" t={15} />PDF</a>
            {puede('informes') && <Link className="btn btn-chico btn-fantasma" to="/informes"><Icon n="informes" t={15} />Informes</Link>}
          </div>
        )}
        {datos && datos.total > (datos.filas?.length || 0) && <p className="tenue peq" style={{ textAlign: 'center' }}>Se muestran los primeros {datos.filas.length}. Use los filtros para ver el resto.</p>}
      </div>
      {verFiltros && <Filtros filtros={filtros} onCerrar={() => setVerFiltros(false)} onAplicar={(f) => { fijar(f); setVerFiltros(false); }} filas={datos?.filas || []} />}
    </>
  );
}

function Filtros({ filtros, onCerrar, onAplicar, filas }) {
  const { catalogo, unidadSel, setUnidadSel } = useApp();
  const [f, setF] = useState(filtros);
  const [responsables, setResponsables] = useState([]);
  useEffect(() => { api.get(`/api/responsables?${qs({ unidad: unidadSel })}`).then(setResponsables).catch(() => {}); }, [unidadSel]);
  const ubicaciones = catalogo.ubicaciones.filter((u) => !unidadSel || u.unidadId === unidadSel);
  const reportadores = [...new Map(filas.filter((r) => r.reportadoPorId).map((r) => [r.reportadoPorId, r.reportadoPor])).entries()];
  const sel = (k, opciones, vacio = 'Todos') => (
    <select className="entrada" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
      <option value="">{vacio}</option>
      {opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  );
  const limpio = Object.fromEntries(Object.keys(f).map((k) => [k, '']));
  return (
    <Modal titulo="Filtros" onCerrar={onCerrar}
      pie={<><button className="btn" onClick={() => onAplicar(limpio)}>Quitar filtros</button><button className="btn btn-primario" onClick={() => onAplicar(f)}>Aplicar</button></>}>
      {catalogo.unidades.length > 1 && (
        <label className="campo"><span>Unidad</span>
          <select className="entrada" value={unidadSel ?? ''} onChange={(e) => setUnidadSel(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Todas</option>
            {catalogo.unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
        </label>
      )}
      <div className="rejilla-campos">
        <label className="campo"><span>Estado</span>{sel('estado', ESTADOS.map((e) => [e, NOMBRE_ESTADO[e]]), 'Según la vista')}</label>
        <label className="campo"><span>Prioridad</span>{sel('prioridad', catalogo.prioridades.map((p) => [p.codigo, p.nombre]))}</label>
        <label className="campo"><span>Categoría</span>{sel('categoria', catalogo.categorias.map((c) => [c.id, c.nombre]), 'Todas')}</label>
        <label className="campo"><span>Ubicación</span>{sel('ubicacion', ubicaciones.map((u) => [u.id, `${u.clase === 'habitacion' ? 'Hab. ' : ''}${u.nombre}${catalogo.unidades.length > 1 && !unidadSel ? ` (${catalogo.unidades.find((x) => x.id === u.unidadId)?.sigla})` : ''}`]), 'Todas')}</label>
        <label className="campo"><span>Responsable</span>{sel('responsable', [['sin', 'Sin asignar'], ...responsables.map((p) => [p.id, p.nombre])])}</label>
        <label className="campo"><span>Reportado por</span>{sel('reportadoPor', reportadores)}</label>
        <label className="campo"><span>Desde</span><input className="entrada" type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} /></label>
        <label className="campo"><span>Hasta</span><input className="entrada" type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} /></label>
      </div>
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
      {estado.estado === 'inactivo' && <button className="btn btn-chico btn-primario" onClick={activar}>Activar</button>}
      <button className="btn btn-chico btn-icono btn-fantasma" onClick={cerrar} aria-label="Cerrar aviso"><Icon n="cerrar" t={15} /></button>
    </div>
  );
}

/** Tabla densa para escritorio: se ordena por cualquier columna y cada fila abre el pendiente. */
function TablaPendientes({ filas, nuevos, variasUnidades }) {
  const { ordenPrioridad, ahora } = useApp();
  const nav = useNavigate();
  const [orden, setOrden] = useState({ k: 'prioridad', asc: true });
  const COLS = [
    { k: 'codigo', t: 'Número', v: (r) => r.codigo },
    ...(variasUnidades ? [{ k: 'unidad', t: 'Unidad', v: (r) => r.sigla }] : []),
    { k: 'ubicacion', t: 'Ubicación', v: (r) => r.ubicacion },
    { k: 'titulo', t: 'Daño', v: (r) => r.titulo },
    { k: 'prioridad', t: 'Prioridad', v: (r) => ordenPrioridad[r.prioridad] ?? 9 },
    { k: 'estado', t: 'Estado', v: (r) => r.estado },
    { k: 'responsable', t: 'Responsable', v: (r) => r.responsable || '~' },
    { k: 'tiempo', t: 'Tiempo', v: (r) => semaforo(r, ahora)?.restante ?? Infinity },
    { k: 'creado', t: 'Reportado', v: (r) => new Date(r.creado).getTime() },
    { k: 'costo', t: 'Costo', v: (r) => Number(r.costo) || 0, der: true },
  ];
  const col = COLS.find((c) => c.k === orden.k) || COLS[0];
  const lista = [...filas].sort((a, b) => {
    const x = col.v(a), y = col.v(b);
    const c = typeof x === 'string' ? x.localeCompare(y, 'es', { numeric: true }) : x - y;
    return (orden.asc ? c : -c) || new Date(a.creado) - new Date(b.creado);
  });
  const cab = (c) => (
    <th key={c.k} className={c.der ? 'der' : ''} aria-sort={orden.k === c.k ? (orden.asc ? 'ascending' : 'descending') : 'none'}>
      <button className="enlace" style={{ color: 'inherit', fontWeight: 700 }} onClick={() => setOrden({ k: c.k, asc: orden.k === c.k ? !orden.asc : true })}>
        {c.t}{orden.k === c.k ? (orden.asc ? ' ▲' : ' ▼') : ''}</button>
    </th>
  );
  return (
    <div className="panel tabla-envoltura">
      <table className="tabla tabla-pendientes">
        <thead><tr>{COLS.map(cab)}</tr></thead>
        <tbody>
          {lista.map((r) => (
            <tr key={r.id} className={nuevos.has(r.id) ? 'nueva' : ''} onClick={() => nav(`/pendiente/${r.id}`)} style={{ cursor: 'pointer' }}>
              <td><Link to={`/pendiente/${r.id}`} className="codigo" onClick={(e) => e.stopPropagation()}>{r.codigo}</Link></td>
              {variasUnidades && <td title={r.unidad}>{r.sigla}</td>}
              <td>{r.ubicacionClase === 'habitacion' ? `Hab. ${r.ubicacion}` : r.ubicacion}{r.fueraDeServicio && !['verificado', 'anulado'].includes(r.estado) && <span className="pill fuera" style={{ marginLeft: 6 }}><Icon n="bloqueo" t={12} />F. S.</span>}</td>
              <td className="ancho" title={r.titulo}><span className="cortar" style={{ display: 'block' }}>{r.titulo}</span></td>
              <td><PillPrioridad codigo={r.prioridad} /></td>
              <td><PillEstado estado={r.estado} /></td>
              <td>{r.responsable || <span className="tenue">Sin asignar</span>}</td>
              <td className="tiempo"><Semaforo r={r} /></td>
              <td className="peq" title={fechaHora(r.creado)}>{fechaCorta(r.creado)}</td>
              <td className="der num">{Number(r.costo) > 0 ? pesos(r.costo) : <span className="tenue">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const fechaCorta = (v) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' }).format(new Date(v));

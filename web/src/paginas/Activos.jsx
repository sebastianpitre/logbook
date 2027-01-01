// Activos de cada motel: equipos, mobiliario e instalaciones con su código, estado y hoja de vida.
// En el celular, tarjetas; en el computador, tabla con columnas. Carga masiva por Excel y etiquetas QR en PDF.
// §16.2 Los filtros van en la dirección y la hoja de vida se abre encima: al cerrarla, la lista sigue igual.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApp, useEvento, useUnidadPantalla } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Modal, Vacio, useAvisos, useEscritorio } from '../ui/componentes.jsx';
import { DialogoLoteActivos, FormActivo, ImportarActivos, DialogoEtiquetas, PillEstadoActivo, lugarActivo, MiniaturaActivo } from '../ui/activos.jsx';
import { guardarCopia, leerCopia } from '../ui/copia.js';
import { ChipsMotel, FranjaMotel, NombreMotel, PillMotel, estiloMotel } from '../ui/motel.jsx';
import { ElegirUbicaciones } from '../ui/lugares.jsx';
import { Enlace, useAbrir } from '../ui/ventana.jsx';
import { alLiberar } from '../ui/historia.js';
import { abrirDocumento } from '../ui/documentos.jsx';
import { BarraSeleccion, CargarAlBajar, FilaEnlace, useIr } from '../ui/piezas.jsx';
import { LectorQR, rutaDeQR } from '../ui/lectorQR.jsx';
import { exportarHojasUbicacion } from '../ui/exportar.js';
import { ESTADOS_ACTIVO, NOMBRE_ESTADO_ACTIVO, NOMBRE_GRUPO, GRUPOS_ACTIVO } from '@logica/activos.js';
import { compararLugares } from '@logica/orden.js';
import { plural } from '@logica/texto.js';

const CAMPOS = ['clase', 'grupo', 'estado', 'ubicacion', 'faltantes'];
const PAGINA = 50;
// Lo que se alcanzó a bajar, para volver a la lista en el mismo punto sin pedirlo otra vez
let memoria = { k: null, d: null };
const consultaDe = (f, unidad, porLugar) => qs({ unidad, clase: f.clase, grupo: f.grupo, estado: f.estado, ubicaciones: f.ubicaciones.join(','), sinUbicacion: f.sinLugar ? 1 : null, faltantes: f.faltantes ? 1 : null, q: f.q, orden: porLugar ? 'lugar' : null });

export default function Activos() {
  const { puede, catalogo, unidadesActivas, unidad: unidadDe, usuario } = useApp();
  const avisar = useAvisos();
  const abrir = useAbrir();
  const escritorio = useEscritorio();
  const [params, setParams] = useSearchParams();
  const [unidadSel, setUnidadSel] = useUnidadPantalla();
  const [nuevo, setNuevo] = useState(false);
  const [importar, setImportar] = useState(false);
  const [etiquetas, setEtiquetas] = useState(null);
  const [lector, setLector] = useState(false);
  const [sel, setSel] = useState(null); // null: no se está eligiendo; Set de ids
  const [lote, setLote] = useState(false);
  const ir = useIr();
  const [verFiltros, setVerFiltros] = useState(false);
  const unidad = unidadSel || (unidadesActivas.length === 1 ? unidadesActivas[0].id : null);
  const f = useMemo(() => ({ q: params.get('q') || '', clase: params.get('clase') || '', grupo: params.get('grupo') || '', estado: params.get('estado') || '',
    ubicaciones: (params.get('ubicacion') || '').split(',').map(Number).filter(Boolean), sinLugar: params.get('ubicacion') === 'sin', faltantes: params.get('faltantes') === '1' }), [params]);
  const [texto, setTexto] = useState(f.q);
  const fijar = useCallback((c) => setParams((p) => {
    const n = new URLSearchParams(p);
    for (const [k, v] of Object.entries(c)) { const x = k === 'ubicaciones' ? v.join(',') : v === true ? '1' : v; const kk = k === 'ubicaciones' ? 'ubicacion' : k; if (x) n.set(kk, x); else n.delete(kk); }
    return n;
  }, { replace: true }), [setParams]);
  // La habitación queda en el historial: «Atrás» vuelve a la lista de lugares, en el mismo punto
  const abrirLugar = (id) => setParams((p) => { const n = new URLSearchParams(p); n.set('ubicacion', String(id)); return n; });
  const limpiar = () => fijar({ ...Object.fromEntries(CAMPOS.map((k) => [k, ''])) });
  useEffect(() => { const t = setTimeout(() => { if (texto.trim() !== f.q) fijar({ q: texto.trim() }); }, 250); return () => clearTimeout(t); }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  // §13 Una sola consulta con las primeras 50 filas y las cuentas; el resto se pide al bajar. Lo último visto sale enseguida.
  const porLugar = !escritorio || f.ubicaciones.length > 0 || f.sinLugar;
  const consulta = consultaDe(f, unidad, porLugar);
  const clave = `${usuario.id}|${consulta}`;
  const inicial = () => (memoria.k === clave ? memoria.d : leerCopia(usuario.id, 'activos', consulta)?.d || null);
  const [d, setD] = useState(inicial);
  const vuelta = useRef(0);
  const cargadas = useRef(0);
  cargadas.current = d?.filas.length || 0;
  const [bajando, setBajando] = useState(false);
  const [cambiando, setCambiando] = useState(false);
  const cargar = useCallback(async () => {
    const n = ++vuelta.current;
    try {
      const r = await api.get(`/api/activos/lista?${consulta}&limite=${Math.min(500, Math.max(PAGINA, memoria.k === clave ? cargadas.current : 0))}`);
      if (n !== vuelta.current) return;
      setD(r); memoria = { k: clave, d: r };
      guardarCopia(usuario.id, 'activos', consulta, { ...r, filas: r.filas.slice(0, PAGINA) });
    } catch (e) { if (n === vuelta.current) avisar(e.message, 'error'); } finally { if (n === vuelta.current) setCambiando(false); }
  }, [consulta, clave, usuario.id, avisar]);
  useEffect(() => { const x = inicial(); if (x) setD(x); setCambiando(!x); setSel((s) => (s ? new Set() : s)); cargar(); }, [cargar]); // eslint-disable-line react-hooks/exhaustive-deps
  useEvento((e) => !e || e.tipo === 'activo', cargar);
  const bajar = useCallback(async () => {
    if (!d || bajando || cambiando || d.filas.length >= d.total) return;
    const n = vuelta.current;
    setBajando(true);
    try {
      const r = await api.get(`/api/activos/lista?${consulta}&desde=${d.filas.length}&limite=${PAGINA}`);
      if (n !== vuelta.current) return;
      setD((x) => { const hay = new Set(x.filas.map((a) => a.id)); const y = { ...x, filas: [...x.filas, ...r.filas.filter((a) => !hay.has(a.id))] }; memoria = { k: clave, d: y }; return y; });
    } catch (e) { avisar(e.message, 'error'); } finally { setBajando(false); }
  }, [d, bajando, cambiando, consulta, clave, avisar]);
  const ubsQs = f.ubicaciones.join(',');
  const filas = d?.filas || [];
  const total = d?.total || 0;
  const conteos = useMemo(() => (d ? new Map(Object.entries(d.porUnidad || {}).map(([k, v]) => [Number(k), v])) : null), [d]);
  const serie = useMemo(() => (d?.ids || []).map((id) => `/activos/${id}`), [d]);
  const conFaltas = d?.incompletos || 0;
  // Al buscar «television» van primero los televisores; lo demás que también lo dice, después
  const otros = d?.primeros ? `También dice «${f.q}» (${total - d.primeros})` : '';
  const puedeLote = puede('editarActivos') || puede('etiquetasActivo');
  const elegir = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const completa = puede('valoresActivo');
  const hojasExcel = async () => {
    try { await exportarHojasUbicacion(await api.get(`/api/ubicaciones/hojas?ids=${ubsQs}`)); } catch (e) { avisar(e.message, 'error'); }
  };
  const ubs = catalogo.ubicaciones.filter((u) => f.ubicaciones.includes(u.id));
  const motelDe = (u) => unidadDe(u.unidadId)?.nombre || '';
  const nombreUb = (u) => (u.clase === 'habitacion' ? `Hab. ${u.nombre}` : u.nombre);
  const deQue = ubs.length === 1 ? `${motelDe(ubs[0])} · ${nombreUb(ubs[0])}`
    : `${new Set(ubs.map((u) => u.unidadId)).size === 1 ? `${motelDe(ubs[0])} · ` : ''}${ubs.length <= 3 ? ubs.map(nombreUb).join(', ') : `${ubs.length} lugares`}`;

  const campos = (x, set) => <>
    <select className="entrada" style={{ width: 'auto' }} value={x.clase} onChange={(e) => set({ clase: e.target.value })} aria-label="Clase">
      <option value="">Todas las clases</option>
      {GRUPOS_ACTIVO.map((g) => <optgroup key={g} label={NOMBRE_GRUPO[g]}>{catalogo.clasesActivo.filter((c) => c.grupo === g && (c.activa || String(c.id) === String(x.clase))).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</optgroup>)}
    </select>
    <ElegirUbicaciones unidadId={unidad} valor={x.ubicaciones} onCambio={(v) => set({ ubicaciones: v, sinLugar: false })} />
    <select className="entrada" style={{ width: 'auto' }} value={x.estado} onChange={(e) => set({ estado: e.target.value })} aria-label="Estado">
      <option value="">Activos en uso</option>{ESTADOS_ACTIVO.map((e) => <option key={e} value={e}>{NOMBRE_ESTADO_ACTIVO[e]}</option>)}<option value="todos">Todos (con dados de baja)</option>
    </select>
    {completa && <label className="casilla-check peq"><input type="checkbox" checked={x.faltantes} onChange={(e) => set({ faltantes: e.target.checked })} />Solo con datos por completar</label>}
  </>;
  const fichas = [
    f.clase && { k: 'clase', t: catalogo.clasesActivo.find((c) => String(c.id) === String(f.clase))?.nombre || 'Clase' },
    f.grupo && { k: 'grupo', t: NOMBRE_GRUPO[f.grupo] || f.grupo },
    f.ubicaciones.length > 0 && { k: 'ubicacion', t: ubs.length === 1 ? nombreUb(ubs[0]) : plural(f.ubicaciones.length, 'lugar', 'lugares') },
    f.sinLugar && { k: 'ubicacion', t: 'Sin ubicación fija' },
    f.estado && { k: 'estado', t: f.estado === 'todos' ? 'Con dados de baja' : NOMBRE_ESTADO_ACTIVO[f.estado] },
    f.faltantes && { k: 'faltantes', t: 'Datos por completar' },
  ].filter(Boolean);
  const agrupado = !escritorio && !f.q && !fichas.length && !sel;

  return (
    <>
      <Cabecera titulo="Activos" sub={d ? plural(total, 'activo', 'activos') : ' '} sinBuscar
        principal={puede('crearActivos') ? { t: 'Nuevo activo', i: 'mas', onClick: () => setNuevo(true) } : null}
        mas={[
          completa && puede('editarActivos') && conFaltas > 0 && { i: 'editar', t: `Completar datos (${conFaltas})`, a: '/activos/completar' },
          puedeLote && total > 0 && { i: 'lista', t: sel ? 'Dejar de elegir' : 'Elegir varios', onClick: () => setSel(sel ? null : new Set()) },
          puede('etiquetasActivo') && { i: 'qr', t: 'Etiquetas QR', onClick: () => setEtiquetas({}) },
          puede('crearActivos') && { i: 'subir', t: 'Importar Excel', onClick: () => setImportar(true) },
          f.ubicaciones.length > 0 && { i: 'descargar', t: `Descargar PDF de ${deQue}`, onClick: () => abrirDocumento(`/api/ubicaciones/hojas/pdf?ids=${ubsQs}`, { descargar: true }).catch((e) => avisar(e.message, 'error')) },
          f.ubicaciones.length > 0 && { i: 'tabla', t: `Descargar Excel de ${deQue}`, onClick: hojasExcel },
        ]} />
      <div className="contenido" aria-busy={cambiando}>
        {/* 13.5 En el celular, la búsqueda y un botón «Filtros» (hoja inferior); los filtros puestos se ven como fichas */}
        <div className="barra-pegada pila-chica">
          <div className="fila envolver">
            <input className="entrada crece" type="search" placeholder="Buscar: tv 1b, aire, serie…" title="Buscar por motel, habitación, nombre, clase, código, marca o serie" value={texto} onChange={(e) => setTexto(e.target.value)} style={{ minWidth: 140 }} aria-label="Buscar activos" />
            <button className="btn btn-icono" onClick={() => setLector(true)} aria-label="Escanear QR" title="Escanear QR"><Icon n="qr" /></button>
            {escritorio ? <div className="fila envolver">{campos(f, (c) => alLiberar(() => fijar(c)))}</div>
              : <button className="btn" onClick={() => setVerFiltros(true)} aria-label="Filtros"><Icon n="filtro" />{fichas.length > 0 && <span>({fichas.length})</span>}</button>}
          </div>
          <ChipsMotel valor={unidadSel} onCambio={setUnidadSel} conteos={conteos} />
          {fichas.length > 0 && (
            <div className="chips" aria-label="Filtros puestos">
              {fichas.map((x) => <button key={x.k} className="chip chip-puesto" onClick={() => fijar({ [x.k]: '' })} aria-label={`Quitar filtro ${x.t}`}>{x.t}<Icon n="cerrar" t={14} /></button>)}
              {fichas.length > 1 && <button className="chip chip-texto" onClick={limpiar}>Quitar todos</button>}
            </div>
          )}
        </div>
        <FranjaMotel valor={unidadSel} onCambio={setUnidadSel} otros={d && unidadSel ? d.enTodos - total : 0} cosa={['activo', 'activos']} />
        {completa && puede('editarActivos') && conFaltas > 0 && !f.q && !f.ubicaciones.length && !sel && (
          <Link to="/activos/completar" className="fila-enlace panel completar-aviso"><span className="punto-falta" /><span className="crece"><strong className="fila-titulo">Completar datos</strong><small>{plural(conFaltas, 'equipo', 'equipos')} con datos por completar o por confirmar</small></span><Icon n="der" t={16} /></Link>
        )}
        {!d ? <Cargando /> : !total ? (
          <div className="panel">{fichas.length || f.q || d.enTodos ? <Vacio icono="activo" titulo="Nada coincide" texto={d.enTodos ? `Hay ${plural(d.enTodos, 'activo', 'activos')} en otros moteles.` : 'Pruebe con otra palabra o quite filtros.'} accion={<button className="btn" onClick={() => { setTexto(''); setParams({}, { replace: true }); }}>Limpiar</button>} />
            : <Vacio icono="activo" titulo="Sin activos" texto="Registre aires, colchones, muebles, tanques y extintores (uno por uno o con la plantilla de Excel) para llevar su hoja de vida y pegarles su QR."
              accion={puede('crearActivos') ? <div className="fila envolver" style={{ justifyContent: 'center' }}><button className="btn btn-primario" onClick={() => setNuevo(true)}><Icon n="mas" />Nuevo activo</button><button className="btn" onClick={() => setImportar(true)}><Icon n="subir" />Importar activos</button></div> : null} />}</div>
        ) : agrupado ? <PorLugar lugares={d.lugares} unidad={unidad} onUnidad={setUnidadSel} onLugar={(id) => abrirLugar(id)} />
          : porLugar ? <>
            <GruposUbicacion filas={d.primeros ? filas.slice(0, d.primeros) : filas} serie={serie} sel={sel} onElegir={elegir} />
            {d.primeros > 0 && filas.length > d.primeros && <><h2 className="corte-busqueda">{otros}</h2><GruposUbicacion filas={filas.slice(d.primeros)} serie={serie} sel={sel} onElegir={elegir} /></>}
          </>
          : (
          <section className="panel tabla-envoltura">
            <table className="tabla">
              <thead><tr>{puedeLote && <th className="celda-elegir"><label><input type="checkbox" checked={!!sel?.size && filas.every((a) => sel.has(a.id))} onChange={(e) => setSel(e.target.checked ? new Set(filas.map((a) => a.id)) : null)} aria-label="Elegir los que se ven" /></label></th>}{!unidad && <th>Motel</th>}<th>Lugar</th><th>Equipo</th><th>Serie</th><th>Código</th><th /></tr></thead>
              <tbody>
                {filas.map((a, i) => (<Fragment key={a.id}>
                  {i > 0 && i === d.primeros && <tr className="corte-busqueda"><td colSpan={7}>{otros}</td></tr>}
                  <tr className={`${a.estado === 'dado_de_baja' ? 'inactivo' : ''} ${sel?.has(a.id) ? 'elegida' : ''}`} onClick={() => abrir(`/activos/${a.id}`, serie)} style={{ cursor: 'pointer' }}>
                    {puedeLote && <td className="celda-elegir" onClick={(e) => e.stopPropagation()}><label><input type="checkbox" checked={!!sel?.has(a.id)} onChange={() => elegir(a.id)} aria-label={`Elegir ${a.codigo}`} /></label></td>}
                    {!unidad && <td><NombreMotel id={a.unidadId} nombre={a.unidad} /></td>}
                    <td>{lugarActivo(a)}</td>
                    <td className="ancho"><strong>{a.nombre || a.clase}</strong><span className="tenue peq" style={{ display: 'block' }}>{[a.marca, a.modelo].filter(Boolean).join(' ') || a.clase}</span></td>
                    <td>{a.serie}{(!a.serie || a.porConfirmar) && porCompletar(a) && <span className="fila peq tenue"><Punto a={a} />{a.porConfirmar ? 'Por confirmar' : 'Faltan datos'}</span>}</td>
                    <td><Enlace to={`/activos/${a.id}`} serie={serie} className="codigo-activo">{a.codigo}</Enlace></td>
                    <td><span className="fila envolver">{a.estado !== 'operativo' && <PillEstadoActivo estado={a.estado} />}{a.abiertos > 0 && <span className="peq texto-alta">{plural(a.abiertos, 'daño abierto', 'daños abiertos')}</span>}</span></td>
                  </tr>
                </Fragment>))}
              </tbody>
            </table>
          </section>
        )}
        {d && !agrupado && filas.length < total && <CargarAlBajar key={filas.length} onVer={bajar} ocupado={bajando} texto={`Ver más (${total - filas.length})`} />}
        {sel && <BarraSeleccion n={sel.size} total={total} onTodos={() => setSel(new Set(d.ids))} onCerrar={() => setSel(null)}
          principal={puede('editarActivos') ? { t: 'Cambiar datos', i: 'editar', onClick: () => setLote(true) } : null}
          segunda={puede('etiquetasActivo') ? { t: 'Etiquetas QR', i: 'qr', onClick: () => setEtiquetas({ ids: [...sel].join(',') }) } : null} />}
      </div>
      {lector && <LectorQR onCerrar={() => setLector(false)} onLeer={(t) => { const r = rutaDeQR(t); if (!r) return false; setLector(false); ir(r); return true; }} />}
      {verFiltros && <HojaFiltros f={f} campos={campos} contar={(x) => api.get(`/api/activos/lista?${consultaDe(x, unidad)}&limite=1`).then((r) => r.total)} onCerrar={() => setVerFiltros(false)} onAplicar={(x) => { setVerFiltros(false); alLiberar(() => fijar(x)); }} />}
      {nuevo && <FormActivo d0={{ unidadId: unidad || (ubs.length === 1 ? ubs[0].unidadId : ''), ...(ubs.length === 1 ? { ubicacionId: ubs[0].id } : {}) }} onCerrar={() => setNuevo(false)} onListo={(r) => { setNuevo(false); cargar(); alLiberar(() => abrir(`/activos/${r.id}`)); }} />}
      {importar && <ImportarActivos onCerrar={() => setImportar(false)} onListo={() => { setImportar(false); cargar(); }} />}
      {etiquetas && <DialogoEtiquetas inicial={etiquetas.ids ? etiquetas : { unidad, ubicacion: f.ubicaciones.length === 1 ? f.ubicaciones[0] : null, clase: f.clase }} onCerrar={() => setEtiquetas(null)} />}
      {lote && <DialogoLoteActivos ids={[...sel]} onCerrar={() => setLote(false)} onListo={() => { setLote(false); setSel(null); cargar(); }} />}
    </>
  );
}

function HojaFiltros({ f, campos, contar, onCerrar, onAplicar }) {
  const [x, setX] = useState(f);
  const [n, setN] = useState(null);
  useEffect(() => { let vivo = true; const t = setTimeout(() => contar(x).then((v) => { if (vivo) setN(v); }).catch(() => {}), 200); return () => { vivo = false; clearTimeout(t); }; }, [x]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal titulo="Filtros" onCerrar={onCerrar} sinPreguntar
      pie={<><button className="btn" onClick={() => setX({ ...x, clase: '', grupo: '', estado: '', ubicaciones: [], sinLugar: false, faltantes: false })}>Limpiar</button>
        <button className="btn btn-primario" onClick={() => { const { sinLugar, ...y } = x; onAplicar(sinLugar ? { ...y, ubicaciones: ['sin'] } : y); }}>{n == null ? 'Ver activos' : `Ver ${plural(n, 'activo', 'activos')}`}</button></>}>
      <div className="pila filtros-hoja">{campos(x, (c) => setX((y) => ({ ...y, ...c })))}</div>
    </Modal>
  );
}

const porCompletar = (a) => a.faltantes?.length > 0 || !!a.porConfirmar;
const queFalta = (a) => [a.faltantes?.length > 0 && `Falta: ${a.faltantes.join(', ')}`, a.porConfirmar && `Por confirmar: ${a.porConfirmar}`].filter(Boolean).join(' · ');
const Punto = ({ a }) => (porCompletar(a) ? <span className="punto-falta" role="img" aria-label={queFalta(a)} title={queFalta(a)} /> : null);

/** §9.7 En el celular se entra por motel y habitación, no por una lista larga. */
function PorLugar({ lugares, unidad, onUnidad, onLugar }) {
  const { unidadesActivas, ubicacion } = useApp();
  if (!unidad) {
    return <div className="unidades-crono">{unidadesActivas.map((u) => { const l = lugares.filter((x) => x.unidadId === u.id); return (
      <button key={u.id} className="unidad-crono con-motel" style={estiloMotel(u.color)} onClick={() => onUnidad(u.id)}><strong>{u.nombre}</strong><span>{plural(l.reduce((n, x) => n + x.activos, 0), 'activo', 'activos')} en {plural(l.length, 'lugar', 'lugares')}</span></button>); })}</div>;
  }
  const l = lugares.map((x) => ({ ...x, u: x.ubicacionId ? ubicacion(x.ubicacionId) : null })).filter((x) => x.u || !x.ubicacionId);
  const nota = (x) => <>{plural(x.activos, 'activo', 'activos')}{x.sinOperar > 0 && <span className="texto-alta"> · {x.sinOperar} sin operar</span>}</>;
  const falta = (x) => (x.incompletos ? <span className="punto-falta" role="img" aria-label="Faltan datos" /> : null);
  return (
    <div className="panel panel-cuerpo">
      {l.filter((x) => x.u).sort((x, y) => compararLugares(x.u, y.u)).map((x) => <FilaEnlace key={x.ubicacionId} icono={x.u.clase === 'habitacion' ? 'cama' : 'puerta'}
        titulo={lugarActivo({ ubicacion: x.u.nombre, ubicacionClase: x.u.clase })} onClick={() => onLugar(x.ubicacionId)} nota={nota(x)} der={falta(x)} />)}
      {l.filter((x) => !x.u).map((x) => <FilaEnlace key="sin" icono="activo" titulo="Sin ubicación fija" nota={nota(x)} onClick={() => onLugar('sin')} der={falta(x)} />)}
    </div>
  );
}

function FilaActivo({ a, serie, sel, onElegir }) {
  const c = <>
    <MiniaturaActivo a={a} />
    <span style={{ minWidth: 0 }}>
      <strong style={{ display: 'block' }} className="cortar">{a.nombre || a.clase}</strong>
      <span className="tenue peq">{[a.marca, a.modelo].filter(Boolean).join(' ') || a.clase} · <span className="codigo-activo">{a.codigo}</span></span>
    </span>
    <span className="pills">
      {a.estado !== 'operativo' && <PillEstadoActivo estado={a.estado} />}
      {a.abiertos > 0 && <span className="pill estado-reabierto">{plural(a.abiertos, 'daño abierto', 'daños abiertos')}</span>}
      <Punto a={a} />
    </span>
  </>;
  if (sel) return <label className={`activo-fila eligiendo ${sel.has(a.id) ? 'elegida' : ''}`}><input type="checkbox" checked={sel.has(a.id)} onChange={() => onElegir(a.id)} aria-label={`Elegir ${a.nombre}`} />{c}</label>;
  return <Enlace to={`/activos/${a.id}`} serie={serie} className="activo-fila">{c}</Enlace>;
}

/** 12.5.1 Activos agrupados por ubicación, con el enlace a la ficha de la habitación o área. Ya vienen en orden de lugar. */
function GruposUbicacion({ filas, serie, sel, onElegir }) {
  const { unidadesActivas } = useApp();
  const grupos = new Map();
  for (const a of filas) { const k = `${a.unidadId}|${a.ubicacionId || 0}`; grupos.set(k, [...(grupos.get(k) || []), a]); }
  return [...grupos.entries()].map(([k, l]) => (
    <section key={k} className="panel">
      <div className="panel-cab"><h2 className="fila envolver">{lugarActivo(l[0])}{unidadesActivas.length > 1 && <PillMotel id={l[0].unidadId} />}</h2>{l[0].ubicacionId ? <Enlace className="btn btn-fantasma" to={`/ubicacion/${l[0].ubicacionId}`}>Ver ficha</Enlace> : null}</div>
      {l.map((a) => <FilaActivo key={a.id} a={a} serie={serie} sel={sel} onElegir={onElegir} />)}
    </section>
  ));
}

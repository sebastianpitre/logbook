// Activos de cada motel: equipos, mobiliario e instalaciones con su código, estado y hoja de vida.
// En el celular, tarjetas; en el computador, tabla con columnas. Carga masiva por Excel y etiquetas QR en PDF.
// §16.2 Los filtros van en la dirección y la hoja de vida se abre encima: al cerrarla, la lista sigue igual.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApp, useEvento, useUnidadPantalla } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Modal, Vacio, pesos, useAvisos, useEscritorio } from '../ui/componentes.jsx';
import { FormActivo, ImportarActivos, DialogoEtiquetas, PillEstadoActivo, lugarActivo, MiniaturaActivo } from '../ui/activos.jsx';
import { ChipsMotel, FranjaMotel, GruposMotel, NombreMotel, PillMotel } from '../ui/motel.jsx';
import { ElegirUbicaciones } from '../ui/lugares.jsx';
import { Enlace, useAbrir } from '../ui/ventana.jsx';
import { alLiberar } from '../ui/historia.js';
import { BotonDocumento } from '../ui/documentos.jsx';
import { exportarHojasUbicacion } from '../ui/exportar.js';
import { ESTADOS_ACTIVO, NOMBRE_ESTADO_ACTIVO, NOMBRE_GRUPO, GRUPOS_ACTIVO } from '@logica/activos.js';
import { buscador, textoBusqueda, textoLugar } from '@logica/busqueda.js';
import { compararLugares } from '@logica/orden.js';
import { plural } from '@logica/texto.js';

const CAMPOS = ['clase', 'grupo', 'estado', 'ubicacion', 'faltantes'];
const PAGINA = 150;

export default function Activos() {
  const { puede, catalogo, unidadesActivas, unidad: unidadDe } = useApp();
  const avisar = useAvisos();
  const abrir = useAbrir();
  const escritorio = useEscritorio();
  const [params, setParams] = useSearchParams();
  const [unidadSel, setUnidadSel] = useUnidadPantalla();
  const [lista, setLista] = useState(null);
  const [nuevo, setNuevo] = useState(false);
  const [importar, setImportar] = useState(false);
  const [etiquetas, setEtiquetas] = useState(false);
  const [verFiltros, setVerFiltros] = useState(false);
  const [tope, setTope] = useState(PAGINA);
  const unidad = unidadSel || (unidadesActivas.length === 1 ? unidadesActivas[0].id : null);
  const f = useMemo(() => ({ q: params.get('q') || '', clase: params.get('clase') || '', grupo: params.get('grupo') || '', estado: params.get('estado') || '',
    ubicaciones: (params.get('ubicacion') || '').split(',').map(Number).filter(Boolean), faltantes: params.get('faltantes') === '1' }), [params]);
  const [texto, setTexto] = useState(f.q);
  const fijar = useCallback((c) => setParams((p) => {
    const n = new URLSearchParams(p);
    for (const [k, v] of Object.entries(c)) { const x = k === 'ubicaciones' ? v.join(',') : v === true ? '1' : v; const kk = k === 'ubicaciones' ? 'ubicacion' : k; if (x) n.set(kk, x); else n.delete(kk); }
    return n;
  }, { replace: true }), [setParams]);
  const limpiar = () => fijar({ ...Object.fromEntries(CAMPOS.map((k) => [k, ''])) });
  useEffect(() => { const t = setTimeout(() => { if (texto.trim() !== f.q) fijar({ q: texto.trim() }); }, 250); return () => clearTimeout(t); }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  // Se trae la lista una vez; motel, clase, lugar y búsqueda se filtran aquí, al instante
  const cargar = useCallback(() => api.get(`/api/activos?${qs({ estado: f.estado })}`).then(setLista).catch((e) => avisar(e.message, 'error')), [f.estado, avisar]);
  useEffect(() => { setLista(null); cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'activo', cargar);
  const ubsQs = f.ubicaciones.join(',');
  const indice = useMemo(() => new Map((lista || []).map((a) => [a.id, textoBusqueda(a.unidad, a.sigla, a.ubicacion ? textoLugar(a.ubicacionClase, a.ubicacion) : 'sin ubicacion', a.codigo, a.nombre, a.clase, a.marca, a.modelo, a.serie)])), [lista]);
  const contar = useCallback((x) => {
    const cumple = buscador(x.q);
    return (lista || []).filter((a) => (!x.clase || String(a.claseId) === String(x.clase)) && (!x.grupo || a.grupo === x.grupo) && (!x.faltantes || a.faltantes?.length)
      && (!x.ubicaciones.length || x.ubicaciones.includes(a.ubicacionId)) && (!x.q || cumple(indice.get(a.id))));
  }, [lista, indice]);
  const todas = useMemo(() => contar(f), [contar, f]);
  const filas = useMemo(() => todas.filter((a) => !unidad || a.unidadId === unidad), [todas, unidad]);
  const conteos = useMemo(() => { const m = new Map(); for (const a of todas) m.set(a.unidadId, (m.get(a.unidadId) || 0) + 1); return m; }, [todas]);
  const serie = useMemo(() => filas.map((a) => `/activos/${a.id}`), [filas]);
  useEffect(() => { setTope(PAGINA); }, [params]);
  const conFaltas = filas.filter((a) => a.faltantes?.length).length;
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
      {GRUPOS_ACTIVO.map((g) => <optgroup key={g} label={NOMBRE_GRUPO[g]}>{catalogo.clasesActivo.filter((c) => c.grupo === g).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</optgroup>)}
    </select>
    <ElegirUbicaciones unidadId={unidad} valor={x.ubicaciones} onCambio={(v) => set({ ubicaciones: v })} />
    <select className="entrada" style={{ width: 'auto' }} value={x.estado} onChange={(e) => set({ estado: e.target.value })} aria-label="Estado">
      <option value="">Activos en uso</option>{ESTADOS_ACTIVO.map((e) => <option key={e} value={e}>{NOMBRE_ESTADO_ACTIVO[e]}</option>)}<option value="todos">Todos (con dados de baja)</option>
    </select>
    {completa && <label className="casilla-check peq"><input type="checkbox" checked={x.faltantes} onChange={(e) => set({ faltantes: e.target.checked })} />Solo con datos por completar</label>}
  </>;
  const fichas = [
    f.clase && { k: 'clase', t: catalogo.clasesActivo.find((c) => String(c.id) === String(f.clase))?.nombre || 'Clase' },
    f.grupo && { k: 'grupo', t: NOMBRE_GRUPO[f.grupo] || f.grupo },
    f.ubicaciones.length > 0 && { k: 'ubicacion', t: ubs.length === 1 ? nombreUb(ubs[0]) : plural(f.ubicaciones.length, 'lugar', 'lugares') },
    f.estado && { k: 'estado', t: f.estado === 'todos' ? 'Con dados de baja' : NOMBRE_ESTADO_ACTIVO[f.estado] },
    f.faltantes && { k: 'faltantes', t: 'Datos por completar' },
  ].filter(Boolean);
  const visibles = filas.slice(0, tope);

  return (
    <>
      <Cabecera titulo="Activos" sub={lista ? `${plural(filas.length, 'activo', 'activos')}${conFaltas ? ` · ${conFaltas} con datos por completar` : ''}` : ' '}>
        {puede('etiquetasActivo') && <button className="btn btn-icono" onClick={() => setEtiquetas(true)} title="Etiquetas QR" aria-label="Etiquetas QR"><Icon n="qr" /></button>}
        {puede('crearActivos') && <button className="btn btn-icono" onClick={() => setImportar(true)} title="Importar activos (Excel o .zip con fotos)" aria-label="Importar activos"><Icon n="subir" /></button>}
        {puede('crearActivos') && <button className="btn btn-primario" onClick={() => setNuevo(true)}><Icon n="mas" /><span className="solo-escritorio">Nuevo activo</span></button>}
      </Cabecera>
      <div className="contenido">
        {/* 13.5 En el celular, la búsqueda y un botón «Filtros» (hoja inferior); los filtros puestos se ven como fichas */}
        <div className="barra-pegada pila-chica">
          <div className="fila envolver">
            <input className="entrada crece" type="search" placeholder="Buscar: tv 1b, aire, serie…" title="Buscar por motel, habitación, nombre, clase, código, marca o serie" value={texto} onChange={(e) => setTexto(e.target.value)} style={{ minWidth: 140 }} aria-label="Buscar activos" />
            {escritorio ? <div className="fila envolver">{campos(f, (c) => alLiberar(() => fijar(c)))}</div>
              : <button className="btn" onClick={() => setVerFiltros(true)}><Icon n="filtro" />Filtros{fichas.length ? ` (${fichas.length})` : ''}</button>}
          </div>
          <ChipsMotel valor={unidadSel} onCambio={setUnidadSel} conteos={lista ? conteos : null} />
          {fichas.length > 0 && (
            <div className="chips" aria-label="Filtros puestos">
              {fichas.map((x) => <button key={x.k} className="chip chip-puesto" onClick={() => fijar({ [x.k]: '' })} aria-label={`Quitar filtro ${x.t}`}>{x.t}<Icon n="cerrar" t={14} /></button>)}
              {fichas.length > 1 && <button className="chip chip-texto" onClick={limpiar}>Quitar todos</button>}
            </div>
          )}
        </div>
        <FranjaMotel valor={unidadSel} onCambio={setUnidadSel} otros={lista && unidadSel ? todas.length - filas.length : 0} cosa={['activo', 'activos']} />
        {f.ubicaciones.length > 0 && ubs.length > 0 && (
          <div className="banda info" style={{ flexWrap: 'wrap' }}><Icon n="documento" /><span className="crece">Hoja de vida de {deQue}{f.ubicaciones.length > 1 ? ' (un PDF con índice)' : ''}:</span>
            <BotonDocumento ruta={`/api/ubicaciones/hojas/pdf?ids=${ubsQs}`} modo="descargar" texto="PDF" className="btn btn-chico" />
            <button className="btn btn-chico" onClick={hojasExcel}><Icon n="tabla" t={15} />Excel</button></div>
        )}
        {!lista ? <Cargando /> : !filas.length ? (
          <div className="panel">{lista.length ? <Vacio icono="activo" titulo="Nada coincide" texto={todas.length ? `Hay ${plural(todas.length, 'activo', 'activos')} en otros moteles.` : 'Pruebe con otra palabra o quite filtros.'} accion={<button className="btn" onClick={() => { setTexto(''); setParams({}, { replace: true }); }}>Limpiar</button>} />
            : <Vacio icono="activo" titulo="Sin activos" texto="Registre aires, colchones, muebles, tanques y extintores (uno por uno o con la plantilla de Excel) para llevar su hoja de vida y pegarles su QR."
              accion={puede('crearActivos') ? <div className="fila envolver" style={{ justifyContent: 'center' }}><button className="btn btn-primario" onClick={() => setNuevo(true)}><Icon n="mas" />Nuevo activo</button><button className="btn" onClick={() => setImportar(true)}><Icon n="subir" />Importar activos</button></div> : null} />}</div>
        ) : f.ubicaciones.length > 0 ? <GruposUbicacion filas={filas} serie={serie} /> : !escritorio ? (
          <GruposMotel filas={visibles} agrupar={!unidad} texto={() => null}>
            {(l) => <section className="panel">{l.map((a) => <FilaActivo key={a.id} a={a} serie={serie} />)}</section>}
          </GruposMotel>
        ) : (
          <section className="panel tabla-envoltura">
            <table className="tabla">
              <thead><tr>{!unidad && <th>Motel</th>}<th>Lugar</th><th>Nombre</th><th>Clase</th><th>Marca y serie</th><th>Estado</th><th className="der">Daños</th>{completa && <th className="der">Costo</th>}<th /><th>Código</th></tr></thead>
              <tbody>
                {visibles.map((a) => (
                  <tr key={a.id} className={a.estado === 'dado_de_baja' ? 'inactivo' : ''} onClick={() => abrir(`/activos/${a.id}`, serie)} style={{ cursor: 'pointer' }}>
                    {!unidad && <td><NombreMotel id={a.unidadId} nombre={a.unidad} /></td>}
                    <td><strong>{lugarActivo(a)}</strong></td>
                    <td>{a.nombre}</td><td>{a.clase}</td>
                    <td>{[a.marca, a.serie].filter(Boolean).join(' · ') || '—'}</td>
                    <td><PillEstadoActivo estado={a.estado} /></td>
                    <td className="der">{a.fallas}{a.abiertos ? <span className="texto-alta"> ({a.abiertos})</span> : ''}</td>
                    {completa && <td className="der">{a.costo ? pesos(a.costo) : '—'}</td>}
                    <td>{a.faltantes?.length > 0 && <span className="pill falta" title={`Falta: ${a.faltantes.join(', ')}`}><Icon n="alerta" t={12} />{a.faltantes.length}</span>}</td>
                    <td><Enlace to={`/activos/${a.id}`} serie={serie} className="codigo-activo">{a.codigo}</Enlace></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        {!f.ubicaciones.length && filas.length > tope && <button className="btn" onClick={() => setTope(tope + 500)}>Ver más ({filas.length - tope})</button>}
      </div>
      {verFiltros && <HojaFiltros f={f} campos={campos} contar={(x) => contar(x).filter((a) => !unidad || a.unidadId === unidad).length} onCerrar={() => setVerFiltros(false)} onAplicar={(x) => { setVerFiltros(false); alLiberar(() => fijar(x)); }} />}
      {nuevo && <FormActivo d0={{ unidadId: unidad || (ubs.length === 1 ? ubs[0].unidadId : ''), ...(ubs.length === 1 ? { ubicacionId: ubs[0].id } : {}) }} onCerrar={() => setNuevo(false)} onListo={(r) => { setNuevo(false); cargar(); alLiberar(() => abrir(`/activos/${r.id}`)); }} />}
      {importar && <ImportarActivos onCerrar={() => setImportar(false)} onListo={() => { setImportar(false); cargar(); }} />}
      {etiquetas && <DialogoEtiquetas inicial={{ unidad, ubicacion: f.ubicaciones.length === 1 ? f.ubicaciones[0] : null, clase: f.clase }} onCerrar={() => setEtiquetas(false)} />}
    </>
  );
}

function HojaFiltros({ f, campos, contar, onCerrar, onAplicar }) {
  const [x, setX] = useState(f);
  return (
    <Modal titulo="Filtros" onCerrar={onCerrar} sinPreguntar
      pie={<><button className="btn" onClick={() => setX({ ...x, clase: '', grupo: '', estado: '', ubicaciones: [], faltantes: false })}>Limpiar</button>
        <button className="btn btn-primario" onClick={() => onAplicar(x)}>{x.estado !== f.estado ? 'Ver activos' : `Ver ${plural(contar(x), 'activo', 'activos')}`}</button></>}>
      <div className="pila filtros-hoja">{campos(x, (c) => setX((y) => ({ ...y, ...c })))}</div>
    </Modal>
  );
}

function FilaActivo({ a, serie, conLugar = true }) {
  return (
    <Enlace to={`/activos/${a.id}`} serie={serie} className="activo-fila">
      <MiniaturaActivo a={a} />
      <span style={{ minWidth: 0 }}>
        {conLugar && <strong className="lugar">{lugarActivo(a)}</strong>}
        <strong style={{ display: 'block' }} className="cortar">{a.nombre}</strong>
        <span className="tenue peq">{a.clase}{!conLugar && a.marca ? ` · ${a.marca}` : ''} · <span className="codigo-activo">{a.codigo}</span></span>
      </span>
      <span className="pills">
        {(a.estado !== 'operativo' || !conLugar) && <PillEstadoActivo estado={a.estado} />}
        {a.abiertos > 0 && <span className="pill estado-reabierto">{plural(a.abiertos, 'daño abierto', 'daños abiertos')}</span>}
        {a.faltantes?.length > 0 && <span className="pill falta" title={`Falta: ${a.faltantes.join(', ')}`}><Icon n="alerta" t={12} />Faltan datos</span>}
      </span>
    </Enlace>
  );
}

/** 12.5.1 Activos agrupados por ubicación, con un contador por grupo y el enlace a la ficha de la habitación o área. */
function GruposUbicacion({ filas, serie }) {
  const { unidadesActivas } = useApp();
  const grupos = new Map();
  for (const a of filas) grupos.set(a.ubicacionId || 0, [...(grupos.get(a.ubicacionId || 0) || []), a]);
  const orden = [...grupos.values()].sort((x, y) => x[0].unidad.localeCompare(y[0].unidad, 'es') || compararLugares({ clase: x[0].ubicacionClase, nombre: x[0].ubicacion }, { clase: y[0].ubicacionClase, nombre: y[0].ubicacion }));
  return orden.map((l) => (
    <section key={l[0].ubicacionId || 0} className="panel">
      <div className="panel-cab"><h2 className="fila envolver">{lugarActivo(l[0])}{unidadesActivas.length > 1 && <PillMotel id={l[0].unidadId} />}<span className="pill">{l.length}</span></h2>{l[0].ubicacionId ? <Enlace className="btn btn-chico" to={`/ubicacion/${l[0].ubicacionId}`}>Ficha</Enlace> : null}</div>
      {l.map((a) => <FilaActivo key={a.id} a={a} serie={serie} conLugar={false} />)}
    </section>
  ));
}

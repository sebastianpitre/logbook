// Activos de cada motel: equipos, mobiliario e instalaciones con su código, estado y hoja de vida.
// En el celular, tarjetas; en el computador, tabla con columnas. Carga masiva por Excel y etiquetas QR en PDF.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera, SelectorUnidad } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Vacio, pesos, useAvisos } from '../ui/componentes.jsx';
import { FormActivo, ImportarActivos, DialogoEtiquetas, PillEstadoActivo, lugarActivo, ElegirUbicaciones, MiniaturaActivo } from '../ui/activos.jsx';
import { Modal } from '../ui/componentes.jsx';
import { BotonDocumento } from '../ui/documentos.jsx';
import { exportarHojasUbicacion } from '../ui/exportar.js';
import { ESTADOS_ACTIVO, NOMBRE_ESTADO_ACTIVO, NOMBRE_GRUPO, GRUPOS_ACTIVO } from '@logica/activos.js';
import { plural } from '@logica/texto.js';

export default function Activos() {
  const { unidadSel, setUnidadSel, puede, catalogo, unidadesActivas } = useApp();
  const avisar = useAvisos();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const ubParam = catalogo.ubicaciones.find((u) => u.id === Number(params.get('ubicacion')));
  const [lista, setLista] = useState(null);
  const [f, setF] = useState({ q: '', clase: '', grupo: '', estado: '', ubicaciones: ubParam ? [ubParam.id] : [], faltantes: false });
  const [nuevo, setNuevo] = useState(false);
  const [importar, setImportar] = useState(false);
  const [etiquetas, setEtiquetas] = useState(false);
  const unidad = unidadSel || (unidadesActivas.length === 1 ? unidadesActivas[0].id : null);
  const ubsQs = f.ubicaciones.join(',');
  const cargar = useCallback(() => api.get(`/api/activos?${qs({ unidad: ubsQs ? null : unidad, clase: f.clase, grupo: f.grupo, estado: f.estado, ubicaciones: ubsQs, faltantes: f.faltantes ? '1' : '' })}`)
    .then(setLista).catch((e) => avisar(e.message, 'error')), [unidad, f.clase, f.grupo, f.estado, ubsQs, f.faltantes, avisar]);
  const hojasExcel = async () => {
    try { await exportarHojasUbicacion(await api.get(`/api/ubicaciones/hojas?ids=${ubsQs}`)); } catch (e) { avisar(e.message, 'error'); }
  };
  useEffect(() => { setLista(null); cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'activo', cargar);
  const filas = useMemo(() => {
    const t = f.q.trim().toLowerCase();
    if (!lista || !t) return lista || [];
    return lista.filter((a) => `${a.codigo} ${a.nombre} ${a.serie || ''} ${a.marca || ''} ${a.ubicacion || ''} ${a.clase}`.toLowerCase().includes(t));
  }, [lista, f.q]);
  const conFaltas = (lista || []).filter((a) => a.faltantes?.length).length;
  const completa = puede('valoresActivo');
  const [verFiltros, setVerFiltros] = useState(false);
  const camposFiltro = <>
    <select className="entrada" style={{ width: 'auto' }} value={f.clase} onChange={(e) => setF({ ...f, clase: e.target.value })} aria-label="Clase">
      <option value="">Todas las clases</option>
      {GRUPOS_ACTIVO.map((g) => <optgroup key={g} label={NOMBRE_GRUPO[g]}>{catalogo.clasesActivo.filter((c) => c.grupo === g).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</optgroup>)}
    </select>
    <ElegirUbicaciones unidadId={unidad} valor={f.ubicaciones} onCambio={(v) => setF({ ...f, ubicaciones: v })} />
    <select className="entrada" style={{ width: 'auto' }} value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })} aria-label="Estado">
      <option value="">Activos en uso</option>{ESTADOS_ACTIVO.map((e) => <option key={e} value={e}>{NOMBRE_ESTADO_ACTIVO[e]}</option>)}<option value="todos">Todos (con dados de baja)</option>
    </select>
    {completa && <label className="casilla-check peq"><input type="checkbox" checked={f.faltantes} onChange={(e) => setF({ ...f, faltantes: e.target.checked })} />Solo con datos por completar</label>}
  </>;
  const fichas = [
    f.clase && { k: 'clase', t: catalogo.clasesActivo.find((c) => String(c.id) === String(f.clase))?.nombre || 'Clase', quitar: () => setF({ ...f, clase: '' }) },
    f.ubicaciones.length > 0 && { k: 'ub', t: plural(f.ubicaciones.length, 'ubicación', 'ubicaciones'), quitar: () => setF({ ...f, ubicaciones: [] }) },
    f.estado && { k: 'estado', t: f.estado === 'todos' ? 'Con dados de baja' : NOMBRE_ESTADO_ACTIVO[f.estado], quitar: () => setF({ ...f, estado: '' }) },
    f.faltantes && { k: 'falta', t: 'Datos por completar', quitar: () => setF({ ...f, faltantes: false }) },
  ].filter(Boolean);
  const nActivos = fichas.length;

  return (
    <>
      <Cabecera titulo="Activos" sub={lista ? `${plural(filas.length, 'activo', 'activos')}${conFaltas ? ` · ${plural(conFaltas, 'con datos por completar', 'con datos por completar')}` : ''}` : ' '}>
        <SelectorUnidad valor={unidadSel} onCambio={setUnidadSel} compacto />
        {puede('etiquetasActivo') && <button className="btn btn-icono" onClick={() => setEtiquetas(true)} title="Etiquetas QR" aria-label="Etiquetas QR"><Icon n="qr" /></button>}
        {puede('crearActivos') && <button className="btn btn-icono solo-escritorio" onClick={() => setImportar(true)} title="Importar activos (Excel o .zip con fotos)" aria-label="Importar activos"><Icon n="subir" /></button>}
        {puede('crearActivos') && <button className="btn btn-primario" onClick={() => setNuevo(true)}><Icon n="mas" /><span className="solo-escritorio">Nuevo activo</span></button>}
      </Cabecera>
      <div className="contenido">
        {/* 13.5 En el celular, la búsqueda y un botón «Filtros» (hoja inferior); los filtros puestos se ven como fichas */}
        <div className="fila envolver barra-pegada">
          <input className="entrada crece" type="search" placeholder="Buscar" title="Buscar por código, nombre, serie, marca o habitación" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} style={{ minWidth: 140 }} aria-label="Buscar activos" />
          <div className="solo-escritorio fila envolver">{camposFiltro}</div>
          <button className="btn solo-movil" onClick={() => setVerFiltros(true)}><Icon n="filtro" />Filtros{nActivos ? ` (${nActivos})` : ''}</button>
        </div>
        {fichas.length > 0 && (
          <div className="chips solo-movil" aria-label="Filtros puestos">
            {fichas.map((x) => <button key={x.k} className="chip activo" onClick={x.quitar} aria-label={`Quitar filtro ${x.t}`}>{x.t}<Icon n="cerrar" t={14} /></button>)}
          </div>
        )}
        {verFiltros && (
          <Modal titulo="Filtros" onCerrar={() => setVerFiltros(false)}
            pie={<><button className="btn" onClick={() => setF({ ...f, clase: '', estado: '', ubicaciones: [], faltantes: false })}>Quitar todos</button><button className="btn btn-primario" onClick={() => setVerFiltros(false)}>Ver {plural(filas.length, 'activo', 'activos')}</button></>}>
            <div className="pila filtros-hoja">{camposFiltro}</div>
          </Modal>
        )}
        {f.ubicaciones.length > 0 && (
          <div className="banda info" style={{ flexWrap: 'wrap' }}><Icon n="documento" /><span className="crece">Hoja de vida de {f.ubicaciones.length === 1 ? 'la ubicación elegida' : `las ${f.ubicaciones.length} ubicaciones elegidas`}{f.ubicaciones.length > 1 ? ' (un PDF con índice)' : ''}:</span>
            <BotonDocumento ruta={`/api/ubicaciones/hojas/pdf?ids=${ubsQs}`} modo="descargar" texto="PDF" className="btn btn-chico btn-primario" />
            <button className="btn btn-chico" onClick={hojasExcel}><Icon n="tabla" t={15} />Excel</button></div>
        )}
        {!lista ? <Cargando /> : !filas.length ? (
          <div className="panel"><Vacio icono="activo" titulo="Sin activos" texto="Registre aires, colchones, muebles, tanques y extintores (uno por uno o con la plantilla de Excel) para llevar su hoja de vida y pegarles su QR."
            accion={puede('crearActivos') ? <div className="fila envolver" style={{ justifyContent: 'center' }}><button className="btn btn-primario" onClick={() => setNuevo(true)}><Icon n="mas" />Nuevo activo</button><button className="btn" onClick={() => setImportar(true)}><Icon n="subir" />Importar activos</button></div> : null} /></div>
        ) : (
          <>
            {f.ubicaciones.length > 0 && <GruposUbicacion filas={filas} />}
            {f.ubicaciones.length === 0 && <>
            <section className="panel solo-movil-bloque">
              {filas.map((a) => (
                <Link key={a.id} to={`/activos/${a.id}`} className="activo-fila">
                  <MiniaturaActivo a={a} />
                  <span style={{ minWidth: 0 }}>
                    <span className="codigo-activo peq">{a.codigo}</span>
                    <strong style={{ display: 'block' }} className="cortar">{a.nombre}</strong>
                    <span className="tenue peq">{a.clase} · {lugarActivo(a)}{!unidad ? ` · ${a.sigla}` : ''}</span>
                  </span>
                  <span className="pills">
                    {a.estado !== 'operativo' && <PillEstadoActivo estado={a.estado} />}
                    {a.abiertos > 0 && <span className="pill estado-reabierto">{plural(a.abiertos, 'daño abierto', 'daños abiertos')}</span>}
                    {a.faltantes?.length > 0 && <span className="pill falta" title={`Falta: ${a.faltantes.join(', ')}`}><Icon n="alerta" t={12} />Faltan datos</span>}
                  </span>
                </Link>
              ))}
            </section>
            <section className="panel tabla-envoltura solo-escritorio-bloque">
              <table className="tabla">
                <thead><tr><th>Código</th><th>Nombre</th><th>Clase</th><th>Ubicación</th>{!unidad && <th>Unidad</th>}<th>Marca y serie</th><th>Estado</th><th className="der">Daños</th>{completa && <th className="der">Costo</th>}<th /></tr></thead>
                <tbody>
                  {filas.map((a) => (
                    <tr key={a.id} className={a.estado === 'dado_de_baja' ? 'inactivo' : ''} onClick={() => nav(`/activos/${a.id}`)} style={{ cursor: 'pointer' }}>
                      <td><Link to={`/activos/${a.id}`} className="codigo-activo">{a.codigo}</Link></td>
                      <td>{a.nombre}</td><td>{a.clase}</td><td>{lugarActivo(a)}</td>{!unidad && <td>{a.sigla}</td>}
                      <td>{[a.marca, a.serie].filter(Boolean).join(' · ') || '—'}</td>
                      <td><PillEstadoActivo estado={a.estado} /></td>
                      <td className="der">{a.fallas}{a.abiertos ? <span className="texto-alta"> ({a.abiertos})</span> : ''}</td>
                      {completa && <td className="der">{a.costo ? pesos(a.costo) : '—'}</td>}
                      <td>{a.faltantes?.length > 0 && <span className="pill falta" title={`Falta: ${a.faltantes.join(', ')}`}><Icon n="alerta" t={12} />{a.faltantes.length}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            </>}
          </>
        )}
      </div>
      {nuevo && <FormActivo d0={{ unidadId: unidad || unidadesActivas[0]?.id }} onCerrar={() => setNuevo(false)} onListo={(r) => { setNuevo(false); nav(`/activos/${r.id}`); }} />}
      {importar && <ImportarActivos onCerrar={() => setImportar(false)} onListo={() => { setImportar(false); cargar(); }} />}
      {etiquetas && <DialogoEtiquetas inicial={{ unidad, ubicacion: f.ubicaciones.length === 1 ? f.ubicaciones[0] : null, clase: f.clase }} onCerrar={() => setEtiquetas(false)} />}
    </>
  );
}


/** 12.5.1 Activos agrupados por ubicación, con un contador por grupo y el enlace a la ficha de la habitación o área. */
function GruposUbicacion({ filas }) {
  const grupos = [];
  for (const a of filas) {
    const k = a.ubicacionId || 0;
    let g = grupos.find((x) => x.k === k);
    if (!g) { g = { k, nombre: lugarActivo(a), activos: [] }; grupos.push(g); }
    g.activos.push(a);
  }
  return grupos.map((g) => (
    <section key={g.k} className="panel">
      <div className="panel-cab"><h2>{g.nombre} <span className="pill">{g.activos.length}</span></h2>{g.k ? <Link className="btn btn-chico" to={`/ubicacion/${g.k}`}>Ficha</Link> : null}</div>
      {g.activos.map((a) => (
        <Link key={a.id} to={`/activos/${a.id}`} className="activo-fila">
          <MiniaturaActivo a={a} />
          <span style={{ minWidth: 0 }}><span className="codigo-activo peq">{a.codigo}</span><strong style={{ display: 'block' }} className="cortar">{a.nombre}</strong>
            <span className="tenue peq">{a.clase}{a.marca ? ` · ${a.marca}` : ''}{a.serie ? ` · ${a.serie}` : ''}</span></span>
          <span className="pills"><PillEstadoActivo estado={a.estado} />{a.abiertos > 0 && <span className="pill estado-reabierto">{plural(a.abiertos, 'daño abierto', 'daños abiertos')}</span>}</span>
        </Link>
      ))}
    </section>
  ));
}

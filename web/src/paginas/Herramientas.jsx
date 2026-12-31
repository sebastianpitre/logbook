// 12.7 Herramientas del área de mantenimiento: quién las tiene y en qué estado están. Lista con vistas «Todas»,
// «Prestadas» (con días en poder de cada persona) y «Calibración»; ficha con entrega, devolución, calibración e historial.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApp, useEvento, useUnidadPantalla } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Modal, Vacio, fechaHora, pesos, useAvisos } from '../ui/componentes.jsx';
import { ChipsMotel, FranjaMotel, NombreMotel, PillMotel } from '../ui/motel.jsx';
import { Enlace, useAbrir } from '../ui/ventana.jsx';
import { alLiberar } from '../ui/historia.js';
import { BotonDocumento } from '../ui/documentos.jsx';
import { comprimirFoto } from '../ui/fotos.js';
import { leerXlsx, crearXlsx, descargar } from '../ui/xlsx.js';
import { excelEstandar } from '../ui/exportar.js';
import { CodigoQR } from './CodigosQR.jsx';
import { NoDisponible } from './Configuracion.jsx';
import { TIPOS_HERRAMIENTA, ESTADOS_HERRAMIENTA, ESTADOS_DEVOLUCION } from '@logica/inventario.js';
import { formatoFecha, hoyBogota, sumarDias } from '@logica/fechas.js';
import { buscador, textoBusqueda } from '@logica/busqueda.js';
import { plural } from '@logica/texto.js';

const PILL = { disponible: 'estado-verificado', prestada: 'estado-en_proceso', en_reparacion: 'estado-reabierto', de_baja: 'estado-anulado' };
export const PillHerramienta = ({ estado }) => <span className={`pill ${PILL[estado] || ''}`}>{ESTADOS_HERRAMIENTA[estado] || estado}</span>;
const VISTAS = [['', 'Todas'], ['prestadas', 'Prestadas'], ['calibracion', 'Calibración']];

export default function Herramientas() {
  const { puede, unidadesActivas, catalogo } = useApp();
  const [unidadSel, setUnidadSel] = useUnidadPantalla();
  const avisar = useAvisos();
  const abrir = useAbrir();
  const [params, setParams] = useSearchParams();
  const vista = params.get('vista') || '';
  const [f, setF] = useState({ tipo: params.get('tipo') || '', estado: params.get('estado') || '', q: params.get('q') || '' });
  // Los filtros quedan en la dirección: al cerrar la ficha o volver, la lista sigue igual
  const fijar = (c) => setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(c)) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });
  const [d, setD] = useState(null);
  const [nueva, setNueva] = useState(false);
  const [importar, setImportar] = useState(false);
  const unidad = unidadSel || (unidadesActivas.length === 1 ? unidadesActivas[0].id : null);
  const cargar = useCallback(() => api.get(`/api/herramientas?${qs({ vista, tipo: f.tipo, estado: f.estado })}`).then(setD).catch((e) => avisar(e.message, 'error')), [vista, f.tipo, f.estado, avisar]);
  useEffect(() => { setD(null); cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'inventario', cargar);
  const todas = useMemo(() => { const cumple = buscador(f.q); return (d?.filas || []).filter((h) => !f.q.trim() || cumple(textoBusqueda(h.codigo, h.nombre, h.marca, h.serie, h.prestadaANombre, h.unidad, h.sigla))); }, [d, f.q]);
  const filas = useMemo(() => todas.filter((h) => !unidad || h.unidadId === unidad), [todas, unidad]);
  const conteos = useMemo(() => { const m = new Map(); for (const h of todas) m.set(h.unidadId, (m.get(h.unidadId) || 0) + 1); return m; }, [todas]);
  const serie = useMemo(() => filas.map((h) => `/herramienta/${h.codigo}`), [filas]);
  if (!puede('verHerramientas')) return <><Cabecera titulo="Herramientas" /><div className="contenido"><NoDisponible /></div></>;
  const nUnidad = catalogo.unidades.find((u) => u.id === unidad)?.nombre;
  const hoy = hoyBogota();
  const excel = () => excelEstandar([{ nombre: 'Herramientas', filas: [['Código', 'Herramienta', 'Tipo', 'Marca', 'Modelo', 'Serie', 'Unidad', 'Bodega', 'Estado', 'Prestada a', 'Días prestada', 'Fecha de compra', 'Valor', 'Última calibración', 'Próxima calibración'],
    ...filas.map((h) => [h.codigo, h.nombre, h.nombreTipo, h.marca || '', h.modelo || '', h.serie || '', h.sigla, h.bodega || '', h.nombreEstado, h.prestadaANombre || '', h.diasPrestada ?? '',
      h.fechaCompra ? formatoFecha(h.fechaCompra) : '', h.valor ?? '', h.ultimaCalibracion ? formatoFecha(h.ultimaCalibracion) : '', h.proximaCalibracion ? formatoFecha(h.proximaCalibracion) : ''])] }],
  { titulo: vista === 'prestadas' ? 'Herramientas prestadas' : 'Inventario de herramientas', unidad: nUnidad || 'Todas las unidades', archivo: `Herramientas ${nUnidad || 'todas las unidades'}` }).catch((e) => avisar(e.message, 'error'));
  return (
    <>
      <Cabecera titulo="Herramientas" sub={d ? plural(filas.length, 'herramienta', 'herramientas') : ' '}>
        <BotonDocumento ruta={`/api/herramientas/etiquetas/pdf?${qs({ unidad })}`} modo="imprimir" icono="qr" texto="Etiquetas QR" className="btn btn-icono" soloIcono />
        {puede('herramientas') && <button className="btn btn-icono solo-escritorio" onClick={() => setImportar(true)} title="Importar Excel" aria-label="Importar Excel"><Icon n="subir" /></button>}
        {puede('herramientas') && <button className="btn btn-primario" onClick={() => setNueva(true)}><Icon n="mas" /><span className="solo-escritorio">Nueva herramienta</span></button>}
      </Cabecera>
      <div className="contenido">
        <div className="fila envolver filtros-herramientas">
          <div className="segmentado" role="tablist" aria-label="Vista">
            {VISTAS.map(([k, t]) => <button key={k} role="tab" aria-selected={vista === k} className={vista === k ? 'activo' : ''} onClick={() => fijar({ vista: k })}>{t}</button>)}
          </div>
          <input className="entrada crece" type="search" placeholder="Buscar" title="Buscar por código, nombre, serie o persona" aria-label="Buscar herramientas" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); fijar({ q: e.target.value }); }} style={{ minWidth: 140 }} />
          <select className="entrada" style={{ width: 'auto' }} value={f.tipo} onChange={(e) => { setF({ ...f, tipo: e.target.value }); fijar({ tipo: e.target.value }); }} aria-label="Tipo"><option value="">Todos los tipos</option>{Object.entries(TIPOS_HERRAMIENTA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          {!vista && <select className="entrada" style={{ width: 'auto' }} value={f.estado} onChange={(e) => { setF({ ...f, estado: e.target.value }); fijar({ estado: e.target.value }); }} aria-label="Estado"><option value="">En uso</option>{Object.entries(ESTADOS_HERRAMIENTA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="todas">Todas (con dadas de baja)</option></select>}
          <span className="fila">
            <button className="btn btn-icono" onClick={excel} title="Excel" aria-label="Descargar Excel" disabled={!filas.length}><Icon n="tabla" /></button>
            <BotonDocumento ruta={`/api/herramientas/lista/pdf?${qs({ unidad, vista: vista === 'prestadas' ? 'prestadas' : '' })}`} modo="descargar" icono="imprimir" texto="Lista en PDF" className="btn btn-icono" soloIcono />
          </span>
        </div>
        <ChipsMotel valor={unidadSel} onCambio={setUnidadSel} conteos={d ? conteos : null} />
        <FranjaMotel valor={unidadSel} onCambio={setUnidadSel} otros={todas.length - filas.length} cosa={['herramienta', 'herramientas']} />
        {vista === 'prestadas' && d && <p className="tenue peq">Se avisa al jefe y a quien la tiene cuando pasan {plural(d.diasAviso, 'día', 'días')} sin devolverla (se cambia en Configuración › Tiempos).</p>}
        {!d ? <Cargando /> : !filas.length ? (
          <div className="panel"><Vacio icono="martillo" titulo={vista === 'prestadas' ? 'Ninguna herramienta prestada' : 'Sin herramientas'} texto={vista ? '' : 'Registre taladros, multímetros, escaleras y equipos de seguridad para saber quién los tiene y cuándo calibrarlos.'} /></div>
        ) : (<>
          {/* 13.5 En el celular, una lista (no una tabla que se corta) */}
          <section className="panel solo-movil-bloque">
            {filas.map((h) => (
              <Enlace key={h.id} to={`/herramienta/${h.codigo}`} serie={serie} className="activo-fila">
                <span className="miniatura"><Icon n="martillo" t={22} /></span>
                <span style={{ minWidth: 0 }}>
                  {!unidad && <NombreMotel id={h.unidadId} nombre={h.unidad} />}
                  <strong style={{ display: 'block' }} className="cortar">{h.nombre}</strong>
                  <span className="tenue peq"><span className="codigo-activo">{h.codigo}</span> · {h.nombreTipo}{h.estado === 'prestada' ? ` · ${h.prestadaANombre} (${plural(h.diasPrestada, 'día', 'días')})` : ''}
                    {vista === 'calibracion' && h.proximaCalibracion ? ` · calibrar ${formatoFecha(h.proximaCalibracion)}` : ''}</span>
                </span>
                <span className="pills"><PillHerramienta estado={h.estado} /></span>
              </Enlace>
            ))}
          </section>
          <section className="panel tabla-envoltura solo-escritorio-bloque">
            <table className="tabla">
              <thead><tr><th>Código</th><th>Herramienta</th><th>Tipo</th>{!unidad && <th>Motel</th>}<th>Estado</th><th>{vista === 'calibracion' ? 'Próxima calibración' : 'En poder de'}</th></tr></thead>
              <tbody>{filas.map((h) => {
                const vencida = h.proximaCalibracion && h.proximaCalibracion < hoy;
                const pronto = h.proximaCalibracion && !vencida && h.proximaCalibracion <= sumarDias(hoy, 15);
                return (
                  <tr key={h.id} onClick={() => abrir(`/herramienta/${h.codigo}`, serie)} style={{ cursor: 'pointer' }} className={h.estado === 'de_baja' ? 'inactivo' : ''}>
                    <td><Enlace to={`/herramienta/${h.codigo}`} serie={serie} className="codigo-activo">{h.codigo}</Enlace></td>
                    <td><strong>{h.nombre}</strong><span className="tenue mini" style={{ display: 'block' }}>{[h.marca, h.modelo, h.serie].filter(Boolean).join(' · ')}</span></td>
                    <td>{h.nombreTipo}</td>{!unidad && <td><NombreMotel id={h.unidadId} nombre={h.unidad} /></td>}<td><PillHerramienta estado={h.estado} /></td>
                    <td>{vista === 'calibracion' ? <span className={vencida ? 'texto-alta negrita' : pronto ? 'texto-media negrita' : ''}>{formatoFecha(h.proximaCalibracion)}{vencida ? ' (vencida)' : ''}</span>
                      : h.estado === 'prestada' ? <span className={h.diasPrestada > (d.diasAviso || 7) ? 'texto-alta negrita' : ''}>{h.prestadaANombre} · {plural(h.diasPrestada, 'día', 'días')}</span> : '—'}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </section>
        </>)}
      </div>
      {nueva && <FormHerramienta d0={{ unidadId: unidad || (unidadesActivas.length === 1 ? unidadesActivas[0].id : ''), tipo: 'manual' }} onCerrar={() => setNueva(false)} onListo={(r) => { setNueva(false); cargar(); alLiberar(() => abrir(`/herramienta/${r.codigo}`)); }} />}
      {importar && <ImportarHerramientas onCerrar={() => setImportar(false)} onListo={() => { setImportar(false); cargar(); }} />}
    </>
  );
}

function FormHerramienta({ d0, onCerrar, onListo }) {
  const { unidadesActivas, puede } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState(() => ({ nombre: '', marca: '', modelo: '', serie: '', bodega: '', fechaCompra: '', valor: '', notas: '', proximaCalibracion: '', ultimaCalibracion: '', ...Object.fromEntries(Object.entries(d0).map(([k, v]) => [k, v ?? ''])) }));
  const [subiendo, setSubiendo] = useState(false);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const subirFoto = async (archivo) => {
    if (!archivo) return;
    setSubiendo(true);
    try { const f = await comprimirFoto(archivo); const r = await api.fotoInventario(f.archivo); set('fotoArchivo', r.archivo); set('foto', URL.createObjectURL(f.archivo)); } catch (e) { avisar(e.message, 'error'); } finally { setSubiendo(false); }
  };
  const guardar = async () => {
    const t = (v) => String(v ?? '').trim() || null;
    const cuerpo = { nombre: String(d.nombre).trim(), tipo: d.tipo, marca: t(d.marca), modelo: t(d.modelo), serie: t(d.serie), unidadId: Number(d.unidadId), bodega: t(d.bodega),
      fechaCompra: t(d.fechaCompra), notas: t(d.notas), ...(puede('valoresActivo') && { valor: d.valor === '' || d.valor == null ? null : Number(d.valor) }),
      ...(d.tipo === 'medicion' && { ultimaCalibracion: t(d.ultimaCalibracion), proximaCalibracion: t(d.proximaCalibracion) }), ...(d.fotoArchivo && { foto: d.fotoArchivo }) };
    try {
      const r = d.id ? await api.put(`/api/herramientas/${d.id}`, cuerpo) : await api.post('/api/herramientas', cuerpo);
      avisar('Herramienta guardada.'); onListo(d.id ? d : r);
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo={d.id ? `Editar ${d.codigo}` : 'Nueva herramienta'} descripcion={d.id ? null : 'El código (HER-0001…) se asigna solo.'} ancho onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" onClick={guardar} disabled={subiendo || !d.unidadId || String(d.nombre).trim().length < 2}>Guardar</button></>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre} onChange={(e) => set('nombre', e.target.value)} maxLength={120} placeholder="Taladro percutor" /></label>
        <label className="campo"><span>Tipo</span><select className="entrada" value={d.tipo} onChange={(e) => set('tipo', e.target.value)}>{Object.entries(TIPOS_HERRAMIENTA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="campo"><span>Marca</span><input className="entrada" value={d.marca} onChange={(e) => set('marca', e.target.value)} maxLength={60} /></label>
        <label className="campo"><span>Modelo</span><input className="entrada" value={d.modelo} onChange={(e) => set('modelo', e.target.value)} maxLength={60} /></label>
        <label className="campo"><span>Serie</span><input className="entrada" value={d.serie} onChange={(e) => set('serie', e.target.value)} maxLength={60} /></label>
        {unidadesActivas.length > 1 && <label className="campo"><span>Motel donde se guarda</span><select className="entrada" value={d.unidadId} onChange={(e) => set('unidadId', e.target.value)}><option value="">Elegir…</option>{unidadesActivas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
        <label className="campo"><span>Bodega o lugar</span><input className="entrada" value={d.bodega} onChange={(e) => set('bodega', e.target.value)} maxLength={80} placeholder="Taller, estante 1" /></label>
        <label className="campo"><span>Fecha de compra</span><input className="entrada" type="date" value={d.fechaCompra || ''} onChange={(e) => set('fechaCompra', e.target.value)} /></label>
        {puede('valoresActivo') && <label className="campo"><span>Valor</span><input className="entrada" type="number" min="0" step="1000" value={d.valor ?? ''} onChange={(e) => set('valor', e.target.value)} /></label>}
        {d.tipo === 'medicion' && <>
          <label className="campo"><span>Última calibración o revisión</span><input className="entrada" type="date" value={d.ultimaCalibracion || ''} onChange={(e) => set('ultimaCalibracion', e.target.value)} /></label>
          <label className="campo"><span>Próxima calibración</span><input className="entrada" type="date" value={d.proximaCalibracion || ''} onChange={(e) => set('proximaCalibracion', e.target.value)} /></label>
        </>}
      </div>
      <label className="campo"><span>Notas</span><textarea className="entrada" rows={2} value={d.notas || ''} onChange={(e) => set('notas', e.target.value)} maxLength={1000} /></label>
      <div className="fila">
        {d.foto && <img src={d.foto} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8 }} />}
        <label className="btn"><Icon n="camara" />{subiendo ? 'Subiendo…' : d.foto ? 'Cambiar foto' : 'Agregar foto'}<input type="file" accept="image/*" hidden onChange={(e) => subirFoto(e.target.files?.[0])} /></label>
      </div>
    </Modal>
  );
}

function ImportarHerramientas({ onCerrar, onListo }) {
  const { unidadesActivas } = useApp();
  const avisar = useAvisos();
  const [filas, setFilas] = useState(null);
  const [vista, setVista] = useState(null);
  const COLS = ['Nombre', 'Tipo', 'Unidad', 'Marca', 'Modelo', 'Serie', 'Bodega', 'Fecha de compra', 'Valor', 'Próxima calibración', 'Notas'];
  const plantilla = () => descargar(crearXlsx([{ nombre: 'Herramientas', filas: [COLS, ['Taladro percutor', 'Eléctrica', unidadesActivas[0]?.sigla || 'ALD', 'Marca', 'Modelo', 'SERIE-1', 'Taller', '15/03/2025', '350000', '', ''],
    ['Multímetro digital', 'Medición', unidadesActivas[0]?.sigla || 'ALD', '', '', '', 'Taller', '', '', '30/06/2027', '']] }]), 'Plantilla herramientas.xlsx');
  const elegir = async (archivo) => {
    if (!archivo) return;
    try {
      const [h] = await leerXlsx(archivo);
      const [cab, ...resto] = h.filas;
      const l = resto.filter((f) => f.some((x) => String(x).trim())).map((f) => Object.fromEntries(cab.map((c, i) => [c, f[i] ?? ''])));
      setFilas(l);
      setVista(await api.post('/api/herramientas/importar', { filas: l }));
    } catch (e) { avisar(e.message, 'error'); }
  };
  const confirmar = async () => {
    try { const r = await api.post('/api/herramientas/importar', { filas, confirmar: true }); avisar(`${plural(r.creadas, 'herramienta creada', 'herramientas creadas')}.`); onListo(); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo="Importar herramientas desde Excel" onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button>{vista && !vista.errores.length && vista.validas > 0 && <button className="btn btn-primario" onClick={confirmar}>Crear {vista.validas}</button>}</>}>
      <p className="peq">Descargue la plantilla, llénela (una fila por herramienta) y súbala. Tipo: Manual, Eléctrica, Medición o Seguridad. Unidad: la sigla del motel.</p>
      <div className="fila envolver"><button className="btn" onClick={plantilla}><Icon n="descargar" />Plantilla</button>
        <label className="btn btn-primario"><Icon n="subir" />Elegir archivo<input type="file" accept=".xlsx" hidden onChange={(e) => elegir(e.target.files?.[0])} /></label></div>
      {vista && (vista.errores.length ? (
        <div className="banda peligro" style={{ display: 'block' }}><strong>Corrija estas filas y vuelva a subir el archivo:</strong>
          <ul style={{ margin: '.4rem 0 0', paddingLeft: '1.1rem' }}>{vista.errores.slice(0, 30).map((e) => <li key={e.fila}>Fila {e.fila}: {e.error}</li>)}</ul></div>
      ) : <div className="banda ok"><Icon n="check" />{plural(vista.validas, 'herramienta lista', 'herramientas listas')} para crear.</div>)}
    </Modal>
  );
}

/** Ficha de la herramienta (al escanear su QR): entregar o recibir, calibración, reparación, baja e historial. */
export function Herramienta() {
  const { ref } = useParams();
  const { puede } = useApp();
  const avisar = useAvisos();
  const nav = useNavigate();
  const [h, setH] = useState(null);
  const [error, setError] = useState('');
  const [dialogo, setDialogo] = useState(null);
  const cargar = useCallback(() => api.get(`/api/herramientas/${encodeURIComponent(ref)}`).then(setH).catch((e) => setError(e.message)), [ref]);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'inventario', cargar);
  if (!puede('verHerramientas')) return <><Cabecera titulo="Herramienta" /><div className="contenido"><NoDisponible /></div></>;
  if (error) return <><Cabecera titulo="Herramienta" volver="/herramientas" /><div className="contenido"><div className="banda peligro">{error}</div></div></>;
  if (!h) return <><Cabecera titulo="Herramienta" volver="/herramientas" /><Cargando /></>;
  const listo = (msg) => { setDialogo(null); if (msg) avisar(msg); cargar(); };
  const estado = async (accion, motivo = null) => { try { await api.post(`/api/herramientas/${h.id}/estado`, { accion, motivo }); listo('Listo.'); } catch (e) { avisar(e.message, 'error'); } };
  const dato = (t, v) => <div><span>{t}</span><strong>{v == null || v === '' ? 'Sin dato' : v}</strong></div>;
  const MOV = { creada: 'Registrada', editada: 'Datos editados', entrega: 'Entregada', devolucion: 'Devuelta', calibracion: 'Calibración', reparada: 'Reparada', reparacion: 'A reparación', baja: 'Dada de baja', reactivar: 'Reactivada' };
  return (
    <>
      <Cabecera titulo={h.codigo} marca={<PillMotel id={h.unidadId} nombre={h.unidad} />} sub={h.nombreTipo} volver="/herramientas">
        {h.acciones.editar && <button className="btn" onClick={() => setDialogo('editar')}><Icon n="editar" /><span className="solo-escritorio">Editar</span></button>}
      </Cabecera>
      <div className="contenido hoja-activo">
        <div className="hoja-columnas">
          <div className="hoja-principal">
            <section className="panel panel-cuerpo pila">
              <div className="pila-chica">
                <h2 style={{ fontSize: '1.3rem' }}>{h.nombre}</h2>
                <div className="fila envolver"><PillHerramienta estado={h.estado} />{h.bodega && <span className="pill">{h.bodega}</span>}</div>
                {h.estado === 'prestada' && <div className={`banda ${h.diasPrestada > 7 ? 'alerta' : 'info'}`}><Icon n="persona" />En poder de <strong>{h.prestadaANombre}</strong> desde {fechaHora(h.prestadaDesde)} ({plural(h.diasPrestada, 'día', 'días')})
                  {h.prestadaReporteId && <> · para <Enlace to={`/pendiente/${h.prestadaReporteId}`}>{h.prestadaReporte}</Enlace></>}{h.prestadaTareaId && <> · para <Link to={`/cronograma/tarea/${h.prestadaTareaId}`}>{h.prestadaTarea}</Link></>}</div>}
                {h.proximaCalibracion && <div className={`banda ${h.proximaCalibracion < hoyBogota() ? 'peligro' : 'info'}`}><Icon n="medidor" />Próxima calibración: {formatoFecha(h.proximaCalibracion)}{h.ultimaCalibracion ? ` (la última fue el ${formatoFecha(h.ultimaCalibracion)})` : ''}</div>}
              </div>
            </section>
            <div className="acciones-grandes">
              {h.acciones.prestar && <button className="btn btn-grande btn-primario" onClick={() => setDialogo('entregar')}><Icon n="persona" />Entregar</button>}
              {h.acciones.recibir && <button className="btn btn-grande btn-primario" onClick={() => setDialogo('recibir')}><Icon n="check" />Recibir</button>}
              {h.acciones.calibrar && h.tipo === 'medicion' && <button className="btn btn-grande" onClick={() => setDialogo('calibrar')}><Icon n="medidor" />Calibración</button>}
              {h.acciones.reparada && <button className="btn btn-grande" onClick={() => estado('reparada')}><Icon n="check" />Ya está reparada</button>}
              {h.estado === 'en_reparacion' && puede('reportar') && <button className="btn btn-grande btn-accion" onClick={() => nav(`/reportar?titulo=${encodeURIComponent(`Herramienta dañada: ${h.codigo} ${h.nombre}`)}`)}><Icon n="camara" />Reportar el daño</button>}
              {h.acciones.baja && <button className="btn btn-grande btn-peligro" onClick={() => setDialogo('baja')}><Icon n="anular" />Dar de baja</button>}
              {h.acciones.reactivar && <button className="btn btn-grande" onClick={() => estado('reactivar')}><Icon n="deshacer" />Reactivar</button>}
            </div>
            <section className="panel panel-cuerpo">
              <div className="datos">
                {dato('Código', <span className="codigo-activo">{h.codigo}</span>)}{dato('Tipo', h.nombreTipo)}{dato('Marca', h.marca)}{dato('Modelo', h.modelo)}{dato('Serie', h.serie)}
                {dato('Unidad', h.unidad)}{dato('Fecha de compra', h.fechaCompra ? formatoFecha(h.fechaCompra) : null)}{puede('valoresActivo') && dato('Valor', h.valor != null ? pesos(h.valor) : null)}
              </div>
              {h.notas && <p className="suave" style={{ whiteSpace: 'pre-wrap', marginTop: '.75rem' }}>{h.notas}</p>}
            </section>
            <section className="panel">
              <div className="panel-cab"><h2>Historial de movimientos</h2></div>
              <div className="panel-cuerpo">
                <ol className="linea-tiempo">{h.historial.map((m) => (
                  <li key={m.id} className={m.tipo === 'baja' || m.estadoDevolucion === 'danada' ? 'malo' : m.tipo === 'devolucion' ? 'bueno' : ''}>
                    <div className="que">{MOV[m.tipo] || m.tipo}{m.tecnico && ` · ${m.tipo === 'entrega' ? 'a' : 'por'} ${m.tecnico}`}{m.nombreDevolucion && ` · ${m.nombreDevolucion}`}</div>
                    <div className="cuando">{fechaHora(m.creado)} · {m.actor}</div>
                    {(m.nota || m.reporte || m.tarea) && <div className="texto">{[m.reporte && `Pendiente ${m.reporte}`, m.tarea && `Tarea ${m.tarea}`, m.nota].filter(Boolean).join(' · ')}</div>}
                  </li>
                ))}</ol>
              </div>
            </section>
          </div>
          <aside className="hoja-lateral">
            <section className="panel panel-cuerpo pila-chica">
              {h.foto ? <img className="foto-activo" src={h.foto} alt={`Foto de ${h.nombre}`} /> : <div className="foto-activo vacia"><Icon n="martillo" t={28} /><span className="tenue peq">Sin foto</span></div>}
              <div className="qr-lateral"><CodigoQR texto={`${window.location.origin}/herramienta/${h.codigo}`} tam={104} />
                <BotonDocumento ruta={`/api/herramientas/etiquetas/pdf?ids=${h.id}`} modo="imprimir" texto="Etiqueta QR" className="btn btn-chico" /></div>
            </section>
          </aside>
        </div>
      </div>
      {dialogo === 'editar' && <FormHerramienta d0={{ ...h, foto: h.foto }} onCerrar={() => setDialogo(null)} onListo={() => listo('Herramienta guardada.')} />}
      {dialogo === 'entregar' && <Entregar h={h} onCerrar={() => setDialogo(null)} onListo={() => listo('Herramienta entregada.')} />}
      {dialogo === 'recibir' && <Recibir h={h} onCerrar={() => setDialogo(null)} onListo={(r) => listo(r.estado === 'en_reparacion' ? 'Recibida dañada: quedó en reparación. Puede reportar el daño.' : 'Herramienta recibida.')} />}
      {dialogo === 'calibrar' && <Calibrar h={h} onCerrar={() => setDialogo(null)} onListo={() => listo('Calibración registrada.')} />}
      {dialogo === 'baja' && <ConMotivo titulo="Dar de baja" etiqueta="Motivo" onCerrar={() => setDialogo(null)} onAceptar={(m) => estado('baja', m)} />}
    </>
  );
}

function ConMotivo({ titulo, etiqueta, onCerrar, onAceptar }) {
  const [m, setM] = useState('');
  return (
    <Modal titulo={titulo} onCerrar={onCerrar} pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!m.trim()} onClick={() => onAceptar(m.trim())}>Aceptar</button></>}>
      <label className="campo"><span>{etiqueta}</span><textarea className="entrada" rows={3} value={m} onChange={(e) => setM(e.target.value)} maxLength={300} /></label>
    </Modal>
  );
}

function Entregar({ h, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [personas, setPersonas] = useState([]);
  const [pendientes, setPendientes] = useState([]);
  const [d, setD] = useState({ tecnicoId: '', reporteId: '', nota: '' });
  useEffect(() => {
    api.get(`/api/responsables?unidad=${h.unidadId}`).then(setPersonas).catch(() => {});
    api.get(`/api/reportes?${qs({ unidad: h.unidadId, estado: 'pendientes', limite: 100 })}`).then((r) => setPendientes(r.filas)).catch(() => {});
  }, [h.unidadId]);
  const guardar = async () => {
    try { await api.post(`/api/herramientas/${h.id}/entregar`, { tecnicoId: Number(d.tecnicoId), reporteId: Number(d.reporteId) || null, nota: d.nota.trim() || null }); onListo(); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo={`Entregar ${h.codigo}`} descripcion={h.nombre} onCerrar={onCerrar} pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!d.tecnicoId} onClick={guardar}>Entregar</button></>}>
      <label className="campo"><span>A quién</span><select className="entrada" value={d.tecnicoId} onChange={(e) => setD({ ...d, tecnicoId: e.target.value })}><option value="">Elija</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.turno ? ` · ${p.turno}` : ''}</option>)}</select></label>
      <label className="campo"><span>Para qué pendiente (opcional)</span><select className="entrada" value={d.reporteId} onChange={(e) => setD({ ...d, reporteId: e.target.value })}><option value="">Ninguno</option>{pendientes.map((r) => <option key={r.id} value={r.id}>{r.codigo} · {r.titulo}</option>)}</select></label>
      <label className="campo"><span>Nota (opcional)</span><input className="entrada" value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} maxLength={300} /></label>
    </Modal>
  );
}

function Recibir({ h, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [d, setD] = useState({ estadoDevolucion: 'bien', nota: '' });
  const guardar = async () => {
    try { onListo(await api.post(`/api/herramientas/${h.id}/recibir`, { estadoDevolucion: d.estadoDevolucion, nota: d.nota.trim() || null })); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo={`Recibir ${h.codigo}`} descripcion={`La tenía ${h.prestadaANombre} (${plural(h.diasPrestada, 'día', 'días')}).`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" onClick={guardar}>Recibir</button></>}>
      <div className="campo"><span>¿En qué estado vuelve?</span>
        <div className="segmentado" role="radiogroup">{Object.entries(ESTADOS_DEVOLUCION).map(([k, v]) => <button key={k} role="radio" aria-checked={d.estadoDevolucion === k} className={d.estadoDevolucion === k ? 'activo' : ''} onClick={() => setD({ ...d, estadoDevolucion: k })}>{v}</button>)}</div></div>
      {d.estadoDevolucion !== 'bien' && <label className="campo"><span>Describa el estado</span><textarea className="entrada" rows={3} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} maxLength={300} /></label>}
      {d.estadoDevolucion === 'danada' && <p className="tenue peq">Quedará «En reparación». Desde la ficha puede reportar el daño.</p>}
    </Modal>
  );
}

function Calibrar({ h, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [d, setD] = useState({ fecha: hoyBogota(), proxima: sumarDias(hoyBogota(), 365), nota: '' });
  const guardar = async () => {
    try { await api.post(`/api/herramientas/${h.id}/calibracion`, { fecha: d.fecha, proxima: d.proxima || null, nota: d.nota.trim() || null }); onListo(); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo="Registrar calibración o revisión" descripcion={`${h.codigo} · ${h.nombre}`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" onClick={guardar}>Guardar</button></>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Fecha en que se hizo</span><input className="entrada" type="date" value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} /></label>
        <label className="campo"><span>Próxima</span><input className="entrada" type="date" value={d.proxima} onChange={(e) => setD({ ...d, proxima: e.target.value })} /></label>
      </div>
      <label className="campo"><span>Quién la hizo o certificado (opcional)</span><input className="entrada" value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} maxLength={300} /></label>
    </Modal>
  );
}

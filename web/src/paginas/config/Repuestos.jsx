// 12.8 Repuestos: inventario por bodega (cada motel), entradas por compra, ajustes por conteo, traslados, kardex con
// costo promedio, reservas para pendientes en espera, lista de compras (Excel y PDF) e informes de consumo.
// La salida por uso se registra desde el pendiente o la tarea del cronograma («Agregar repuesto»), ligada al activo.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../../api.js';
import { useApp, useEvento, useUnidadPantalla } from '../../estado.jsx';
import { ChipsMotel, NombreMotel } from '../../ui/motel.jsx';
import { Enlace } from '../../ui/ventana.jsx';
import { BotonNuevo, Contacto, MenuPuntos, Pestanas, vibrar } from '../../ui/piezas.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, Vacio, fechaHora, numero, pesos, useAvisos } from '../../ui/componentes.jsx';
import { abrirDocumento } from '../../ui/documentos.jsx';
import { comprimirFoto } from '../../ui/fotos.js';
import { excelEstandar } from '../../ui/exportar.js';
import { CATEGORIAS_REPUESTO, UNIDADES_MEDIDA, cantidadTexto } from '@logica/inventario.js';
import { buscador, textoBusqueda } from '@logica/busqueda.js';
import { formatoFecha, hoyBogota, sumarDias } from '@logica/fechas.js';

const VISTAS = [['inventario', 'Inventario'], ['compras', 'Lista de compras'], ['reservas', 'Reservas'], ['informes', 'Consumo']];

export default function Repuestos() {
  const { puede, unidadesActivas } = useApp();
  const [unidadSel, setUnidadSel] = useUnidadPantalla();
  const [params, setParams] = useSearchParams();
  const vista = VISTAS.some(([k]) => k === params.get('vista')) ? params.get('vista') : 'inventario';
  const unidad = unidadSel || (unidadesActivas.length === 1 ? unidadesActivas[0].id : null);
  const cambiarVista = (k) => { const p = new URLSearchParams(params); p.set('vista', k); setParams(p, { replace: true }); };
  return (
    <div className="pila">
      <Pestanas valor={vista} opciones={VISTAS} onCambio={cambiarVista} />
      <ChipsMotel valor={unidadSel} onCambio={setUnidadSel} />
      {vista === 'inventario' && <Inventario unidad={unidad} />}
      {vista === 'compras' && <Compras unidad={unidad} />}
      {vista === 'reservas' && <Reservas unidad={unidad} puedeLiberar={puede('materiales') || puede('movimientosRepuestos')} />}
      {vista === 'informes' && <Consumo unidad={unidad} />}
    </div>
  );
}

function Inventario({ unidad }) {
  const { puede, catalogo } = useApp();
  const editable = puede('repuestos'), mueve = puede('movimientosRepuestos');
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [cat, setCat] = useState('');
  const [editar, setEditar] = useState(null);
  const [mover, setMover] = useState(null);
  const [kardex, setKardex] = useState(null);
  const cargar = useCallback(() => api.get('/api/repuestos?todos=1').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'inventario', cargar);
  const ex = (r) => (unidad ? r.existencias[unidad] || { cantidad: 0, reservada: 0 } : Object.values(r.existencias).reduce((s, x) => ({ cantidad: s.cantidad + x.cantidad, reservada: s.reservada + x.reservada }), { cantidad: 0, reservada: 0 }));
  const filas = useMemo(() => { const cumple = buscador(q); return (lista || []).filter((r) => (!cat || r.categoria === cat) && (!q.trim() || cumple(textoBusqueda(r.codigo, r.nombre, r.marca, r.categoria)))); }, [lista, q, cat]);
  const nUnidad = catalogo.unidades.find((u) => u.id === unidad)?.nombre;
  const excel = () => excelEstandar([{ nombre: 'Repuestos', filas: [['Código', 'Repuesto', 'Categoría', 'Marca o referencia', 'Unidad de medida', 'Existencia', 'Reservada', 'Mínimo', 'Costo promedio', 'Valor en bodega', 'Ubicación en bodega', 'Proveedor'],
    ...filas.map((r) => { const e = ex(r); return [r.codigo, r.nombre, r.categoria || '', r.marca || '', UNIDADES_MEDIDA[r.unidadMedida] || r.unidadMedida, e.cantidad, e.reservada, r.minimo, r.valorUnitario, Math.round(e.cantidad * r.valorUnitario), r.ubicacionBodega || '', r.proveedor || '']; })] }],
  { titulo: 'Inventario de repuestos', unidad: nUnidad || 'Todas las unidades', archivo: `Repuestos ${nUnidad || 'todas las unidades'}` }).catch((e) => avisar(e.message, 'error'));
  return (
    <section className="panel">
      <div className="panel-cab sin-salto"><div><h2>Inventario{nUnidad ? ` · ${nUnidad}` : ''}</h2><p>Existencia por bodega. Se descuenta al usar un repuesto en un pendiente o en el cronograma.</p></div>
        <div className="fila" style={{ flex: 'none' }}>
          {editable && <BotonNuevo t="Nuevo repuesto" onClick={() => setEditar({ unidadMedida: 'und', minimo: 0, valorUnitario: '', existencia: '', compatiblesClases: [], unidadId: unidad })} />}
          {lista?.length > 0 && <MenuPuntos opciones={[{ i: 'tabla', t: 'Descargar Excel', onClick: excel }]} />}
        </div>
      </div>
      {/* §17.4 Sin nada registrado no hay qué buscar ni filtrar */}
      {lista?.length > 0 && <div className="panel-cuerpo fila envolver">
        <input className="entrada crece" type="search" placeholder="Buscar por código, nombre o referencia" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 180 }} />
        <select className="entrada" style={{ width: 'auto' }} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoría"><option value="">Todas las categorías</option>{CATEGORIAS_REPUESTO.map((c) => <option key={c}>{c}</option>)}</select>
      </div>}
      {!lista ? <Cargando /> : lista.length > 0 && !filas.length ? <Vacio icono="caja" titulo="Nada coincide" texto="Pruebe con otra palabra o categoría." /> : !filas.length ? <Vacio icono="caja" titulo="Sin repuestos" texto="Registre filtros, breakers, grifería, chapas… con su existencia mínima para recibir avisos y generar la lista de compras." /> : (
        <div className="tabla-envoltura"><table className="tabla">
          <thead><tr><th>Código</th><th>Repuesto</th><th>Categoría</th><th className="der">{unidad ? 'Existencia' : 'Total'}</th><th className="der">Reservada</th><th className="der">Mínimo</th><th className="der">Costo prom.</th><th /></tr></thead>
          <tbody>{filas.map((r) => {
            const e = ex(r);
            const bajo = r.minimo > 0 && e.cantidad <= r.minimo;
            return (
              <tr key={r.id} className={r.activo ? '' : 'inactivo'}>
                <td className="codigo">{r.codigo}</td>
                <td><strong>{r.nombre}</strong>{(r.marca || r.ubicacionBodega) && <span className="tenue mini" style={{ display: 'block' }}>{[r.marca, r.ubicacionBodega && `Bodega: ${r.ubicacionBodega}`].filter(Boolean).join(' · ')}</span>}</td>
                <td>{r.categoria || '—'}</td>
                <td className={`der ${bajo ? 'texto-alta negrita' : ''}`}>{cantidadTexto(e.cantidad)} {r.unidadMedida}{bajo && <span className="pill estado-reabierto" style={{ marginLeft: 6 }}>Mínimo</span>}</td>
                <td className="der">{e.reservada ? cantidadTexto(e.reservada) : '—'}</td>
                <td className="der">{cantidadTexto(r.minimo)}</td>
                <td className="der">{pesos(r.valorUnitario)}</td>
                <td className="der"><div className="fila" style={{ justifyContent: 'flex-end' }}>
                  {mueve && r.activo && <button className="btn btn-chico" onClick={() => setMover({ r, tipo: 'entrada' })}>Movimiento</button>}
                  <button className="btn btn-chico" onClick={() => setKardex(r)}>Kardex</button>
                  {editable && <button className="btn btn-chico btn-icono" onClick={() => setEditar({ ...r })} aria-label={`Editar ${r.nombre}`}><Icon n="editar" t={15} /></button>}
                </div></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      {editar && <FormRepuesto d0={editar} onCerrar={() => setEditar(null)} onListo={() => { setEditar(null); cargar(); }} />}
      {mover && <Movimiento r={mover.r} tipo0={mover.tipo} unidad={unidad} onCerrar={() => setMover(null)} onListo={() => { setMover(null); cargar(); }} />}
      {kardex && <Kardex r={kardex} unidad={unidad} onCerrar={() => setKardex(null)} />}
    </section>
  );
}

function FormRepuesto({ d0, onCerrar, onListo }) {
  const { catalogo, unidadesActivas } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState({ ...d0, categoria: d0.categoria || '', marca: d0.marca || '', ubicacionBodega: d0.ubicacionBodega || '', proveedorId: d0.proveedorId || '', compatiblesClases: d0.compatiblesClases || [] });
  const [proveedores, setProveedores] = useState([]);
  const [subiendo, setSubiendo] = useState(false);
  useEffect(() => { api.get('/api/proveedores').then((l) => setProveedores(l.filter((p) => p.activo))).catch(() => {}); }, []);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const subirFoto = async (archivo) => {
    if (!archivo) return;
    setSubiendo(true);
    try { const f = await comprimirFoto(archivo); const r = await api.fotoInventario(f.archivo); set('fotoArchivo', r.archivo); set('foto', URL.createObjectURL(f.archivo)); } catch (e) { avisar(e.message, 'error'); } finally { setSubiendo(false); }
  };
  const guardar = async () => {
    const cuerpo = { nombre: String(d.nombre || '').trim(), categoria: d.categoria || null, unidadMedida: d.unidadMedida || 'und', marca: d.marca.trim() || null, proveedorId: Number(d.proveedorId) || null,
      ubicacionBodega: d.ubicacionBodega.trim() || null, minimo: Number(d.minimo) || 0, compatiblesClases: d.compatiblesClases, ...(d.fotoArchivo && { foto: d.fotoArchivo }) };
    try {
      if (d.id) await api.put(`/api/repuestos/${d.id}`, { ...cuerpo, activo: d.activo, ...(d.valorUnitario !== '' && { valorUnitario: Number(d.valorUnitario) || 0 }) });
      else await api.post('/api/repuestos', { ...cuerpo, valorUnitario: Number(d.valorUnitario) || 0, existencia: Number(d.existencia) || 0, unidadId: Number(d.unidadId) || null });
      avisar('Repuesto guardado.'); onListo();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const clases = catalogo.clasesActivo.filter((c) => c.activa);
  return (
    <Modal titulo={d.id ? `Editar ${d.codigo}` : 'Nuevo repuesto'} onCerrar={onCerrar} ancho pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" onClick={guardar} disabled={subiendo}>Guardar</button></>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre || ''} onChange={(e) => set('nombre', e.target.value)} maxLength={120} placeholder="Filtro de aire 12×24" /></label>
        <label className="campo"><span>Categoría</span><select className="entrada" value={d.categoria} onChange={(e) => set('categoria', e.target.value)}><option value="">Sin categoría</option>{CATEGORIAS_REPUESTO.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="campo"><span>Unidad de medida</span><select className="entrada" value={d.unidadMedida} onChange={(e) => set('unidadMedida', e.target.value)}>{Object.entries(UNIDADES_MEDIDA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="campo"><span>Marca o referencia</span><input className="entrada" value={d.marca} onChange={(e) => set('marca', e.target.value)} maxLength={80} /></label>
        <label className="campo"><span>Proveedor habitual</span><select className="entrada" value={d.proveedorId} onChange={(e) => set('proveedorId', e.target.value)}><option value="">Sin proveedor</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        <label className="campo"><span>Ubicación en bodega</span><input className="entrada" value={d.ubicacionBodega} onChange={(e) => set('ubicacionBodega', e.target.value)} maxLength={80} placeholder="Estante 2, caja azul" /></label>
        <label className="campo"><span>Existencia mínima</span><input className="entrada" type="number" min="0" step="any" value={d.minimo} onChange={(e) => set('minimo', e.target.value)} /></label>
        <label className="campo"><span>Costo unitario</span><input className="entrada" type="number" min="0" step="any" value={d.valorUnitario} onChange={(e) => set('valorUnitario', e.target.value)} />
          {d.id && <small>Las compras lo actualizan solas (costo promedio).</small>}</label>
        {!d.id && <>
          <label className="campo"><span>Existencia inicial</span><input className="entrada" type="number" min="0" step="any" value={d.existencia} onChange={(e) => set('existencia', e.target.value)} /></label>
          {unidadesActivas.length > 1 && <label className="campo"><span>En la bodega de</span><select className="entrada" value={d.unidadId || ''} onChange={(e) => set('unidadId', e.target.value)}><option value="">Elija</option>{unidadesActivas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
        </>}
      </div>
      <div className="campo"><span>Compatible con (clases de activo)</span>
        <div className="chips" style={{ flexWrap: 'wrap' }}>{clases.map((c) => <button key={c.id} type="button" className="chip" aria-pressed={d.compatiblesClases.includes(c.id)}
          onClick={() => set('compatiblesClases', d.compatiblesClases.includes(c.id) ? d.compatiblesClases.filter((x) => x !== c.id) : [...d.compatiblesClases, c.id])}>{c.nombre}</button>)}</div>
      </div>
      <div className="fila">
        {d.foto && <img src={d.foto} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8 }} />}
        <label className="btn"><Icon n="camara" />{subiendo ? 'Subiendo…' : d.foto ? 'Cambiar foto' : 'Agregar foto'}<input type="file" accept="image/*" hidden onChange={(e) => subirFoto(e.target.files?.[0])} /></label>
      </div>
      {d.id && <label className="casilla-check"><input type="checkbox" checked={d.activo} onChange={(e) => set('activo', e.target.checked)} />Activo (si lo desactiva, ya no se ofrece al registrar materiales)</label>}
    </Modal>
  );
}

function Movimiento({ r, tipo0, unidad, onCerrar, onListo }) {
  const { unidadesActivas } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState({ tipo: tipo0, unidadId: unidad || unidadesActivas[0]?.id, cantidad: '', costoUnitario: r.valorUnitario || '', factura: '', proveedorId: r.proveedorId || '', conteo: '', motivo: '', destinoId: '' });
  const [proveedores, setProveedores] = useState([]);
  useEffect(() => { api.get('/api/proveedores').then((l) => setProveedores(l.filter((p) => p.activo))).catch(() => {}); }, []);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const hay = r.existencias[d.unidadId]?.cantidad || 0;
  const guardar = async () => {
    const b = { tipo: d.tipo, unidadId: Number(d.unidadId) };
    if (d.tipo === 'entrada') Object.assign(b, { cantidad: Number(d.cantidad), costoUnitario: d.costoUnitario === '' ? null : Number(d.costoUnitario), factura: d.factura.trim() || null, proveedorId: Number(d.proveedorId) || null });
    if (d.tipo === 'ajuste') Object.assign(b, { conteo: d.conteo === '' ? null : Number(d.conteo), motivo: d.motivo.trim() || null });
    if (d.tipo === 'traslado') Object.assign(b, { cantidad: Number(d.cantidad), destinoId: Number(d.destinoId) || null, motivo: d.motivo.trim() || null });
    try { await api.post(`/api/repuestos/${r.id}/movimientos`, b); avisar('Movimiento registrado.'); onListo(); } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <Modal titulo={`${r.codigo} · ${r.nombre}`} descripcion={`Hay ${cantidadTexto(hay)} ${r.unidadMedida} en esta bodega.`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" onClick={guardar}>Registrar</button></>}>
      <div className="segmentado" role="tablist">
        {[['entrada', 'Entrada por compra'], ['ajuste', 'Ajuste por conteo'], ...(unidadesActivas.length > 1 ? [['traslado', 'Traslado']] : [])].map(([k, t]) =>
          <button key={k} role="tab" aria-selected={d.tipo === k} className={d.tipo === k ? 'activo' : ''} onClick={() => set('tipo', k)}>{t}</button>)}
      </div>
      {unidadesActivas.length > 1 && <label className="campo"><span>{d.tipo === 'traslado' ? 'Sale de' : 'Bodega'}</span><select className="entrada" value={d.unidadId} onChange={(e) => set('unidadId', e.target.value)}>{unidadesActivas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
      {d.tipo === 'entrada' && <div className="rejilla-campos">
        <label className="campo"><span>Cantidad ({r.unidadMedida})</span><input className="entrada" type="number" min="0" step="any" inputMode="decimal" value={d.cantidad} onChange={(e) => set('cantidad', e.target.value)} /></label>
        <label className="campo"><span>Costo unitario</span><input className="entrada" type="number" min="0" step="any" inputMode="decimal" value={d.costoUnitario} onChange={(e) => set('costoUnitario', e.target.value)} /></label>
        <label className="campo"><span>Proveedor</span><select className="entrada" value={d.proveedorId} onChange={(e) => set('proveedorId', e.target.value)}><option value="">Sin proveedor</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        <label className="campo"><span>Número de factura</span><input className="entrada" value={d.factura} onChange={(e) => set('factura', e.target.value)} maxLength={60} /></label>
      </div>}
      {d.tipo === 'ajuste' && <div className="rejilla-campos">
        <label className="campo"><span>Lo que contó en la bodega</span><input className="entrada" type="number" min="0" step="any" inputMode="decimal" value={d.conteo} onChange={(e) => set('conteo', e.target.value)} /></label>
        <label className="campo"><span>Motivo</span><input className="entrada" value={d.motivo} onChange={(e) => set('motivo', e.target.value)} maxLength={300} placeholder="Conteo mensual" /></label>
      </div>}
      {d.tipo === 'traslado' && <div className="rejilla-campos">
        <label className="campo"><span>Llega a</span><select className="entrada" value={d.destinoId} onChange={(e) => set('destinoId', e.target.value)}><option value="">Elija</option>{unidadesActivas.filter((u) => u.id !== Number(d.unidadId)).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>
        <label className="campo"><span>Cantidad</span><input className="entrada" type="number" min="0" step="any" value={d.cantidad} onChange={(e) => set('cantidad', e.target.value)} /></label>
      </div>}
    </Modal>
  );
}

function Kardex({ r, unidad, onCerrar }) {
  const avisar = useAvisos();
  const [k, setK] = useState(null);
  useEffect(() => { api.get(`/api/repuestos/${r.id}/kardex?${qs({ unidad })}`).then(setK).catch((e) => avisar(e.message, 'error')); }, [r.id, unidad, avisar]);
  const excel = () => excelEstandar([{ nombre: 'Kardex', filas: [['Fecha', 'Movimiento', 'Bodega', 'Entrada', 'Salida', 'Saldo', 'Costo unitario', 'Costo promedio', 'Valor', 'Detalle', 'Registró'],
    ...k.filas.map((f) => [formatoFecha(f.fecha), f.nombreTipo, f.unidad, f.entrada, f.salida, f.saldo, f.costoUnitario ?? 0, f.costoPromedio ?? 0, Math.round(f.valor), f.detalle, f.actor || ''])] }],
  { titulo: `Kardex ${r.codigo} · ${r.nombre}`, archivo: `Kardex ${r.codigo}` }).catch((e) => avisar(e.message, 'error'));
  return (
    <Modal titulo={`Kardex · ${r.nombre}`} descripcion={`${r.codigo} · costo promedio ${pesos(r.valorUnitario)}`} ancho onCerrar={onCerrar}
      pie={<><button className="btn" onClick={excel} disabled={!k}><Icon n="tabla" />Excel</button><button className="btn" onClick={onCerrar}>Cerrar</button></>}>
      {!k ? <Cargando /> : !k.filas.length ? <p className="tenue">Sin movimientos.</p> : (
        <div className="tabla-envoltura"><table className="tabla">
          <thead><tr><th>Fecha</th><th>Movimiento</th><th className="der">Entra</th><th className="der">Sale</th><th className="der">Saldo</th><th className="der">Costo</th><th>Detalle</th></tr></thead>
          <tbody>{k.filas.map((f) => (
            <tr key={f.id}><td>{fechaHora(f.fecha)}</td><td>{f.nombreTipo}{!unidad && <span className="tenue mini"> · {f.unidad}</span>}</td>
              <td className="der">{f.entrada ? cantidadTexto(f.entrada) : ''}</td><td className="der">{f.salida ? cantidadTexto(f.salida) : ''}</td><td className="der negrita">{cantidadTexto(f.saldo)}</td>
              <td className="der">{f.costoUnitario != null ? pesos(f.costoUnitario) : ''}</td>
              <td className="peq">{f.reporteId ? <Enlace to={`/pendiente/${f.reporteId}`}>{f.detalle}</Enlace> : f.tareaId ? <Link to={`/cronograma/tarea/${f.tareaId}`}>{f.detalle}</Link> : f.detalle}<span className="tenue mini" style={{ display: 'block' }}>{f.actor}</span></td></tr>
          ))}</tbody>
          <tfoot><tr><th colSpan={2}>Totales</th><th className="der">{cantidadTexto(k.totales.entradas)}</th><th className="der">{cantidadTexto(k.totales.salidas)}</th><th className="der">{cantidadTexto(k.totales.saldo)}</th><th colSpan={2} /></tr></tfoot>
        </table></div>
      )}
    </Modal>
  );
}

function Compras({ unidad }) {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [l, setL] = useState(null);
  // §5 Lo que piden los pendientes en espera por repuesto: al llegar, el pendiente vuelve solo a «Para hacer»
  const { puede } = useApp();
  const [pedidos, setPedidos] = useState(null);
  const cargar = useCallback(() => {
    api.get(`/api/repuestos/compras?${qs({ unidad })}`).then(setL).catch((e) => avisar(e.message, 'error'));
    api.get(`/api/compras?${qs({ unidad })}`).then(setPedidos).catch((e) => avisar(e.message, 'error'));
  }, [unidad, avisar]);
  useEffect(() => { setPedidos(null); cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'inventario' || e.tipo === 'reporte', cargar);
  const cerrar = async (x, accion) => {
    try { await api.post(`/api/compras/${x.id}/${accion}`); vibrar(); avisar(accion === 'llego' ? 'Listo: el pendiente vuelve a «Para hacer» y se le avisa al técnico.' : 'Quitado de la lista.'); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const hoy = hoyBogota();
  const nUnidad = catalogo.unidades.find((u) => u.id === unidad)?.nombre;
  const excel = () => excelEstandar([{ nombre: 'Lista de compras', filas: [['Unidad', 'Código', 'Repuesto', 'Marca o referencia', 'Proveedor', 'Existencia', 'Mínimo', 'Cantidad a comprar', 'Unidad de medida', 'Costo estimado'],
    ...l.map((r) => [r.sigla, r.codigo, r.nombre, r.marca || '', r.proveedor || '', r.existencia, r.minimo, r.sugerido, r.unidadMedida, Math.round(r.costoEstimado)])] }],
  { titulo: 'Lista de compras de repuestos', unidad: nUnidad || 'Todas las unidades', archivo: `Lista de compras ${nUnidad || 'todas las unidades'}` }).catch((e) => avisar(e.message, 'error'));
  return (<>
    <section className="panel">
      <div className="panel-cab"><div><h2>Los espera un pendiente</h2><p>Se piden solos al poner un pendiente en espera por repuesto.</p></div></div>
      {!pedidos ? <Cargando /> : !pedidos.length ? <p className="panel-cuerpo tenue">Ningún trabajo está esperando un repuesto.</p> : (
        <ul className="lista-simple panel-cuerpo pedidos">{pedidos.map((x) => (
          <li key={x.id}><span className="crece">
            {!unidad && <NombreMotel id={x.unidadId} nombre={x.unidad} />}
            <strong style={{ display: 'block' }}>{cantidadTexto(x.cantidad)} {x.unidadMedida} de {x.descripcion}</strong>
            <span className="peq suave" style={{ display: 'block' }}><Enlace to={`/pendiente/${x.reporteId}`}>{x.titulo}</Enlace> · {x.ubicacionClase === 'habitacion' ? `Hab. ${x.ubicacion}` : x.ubicacion}</span>
            {x.compromiso && <span className={`peq ${x.compromiso < hoy ? 'texto-alta' : 'tenue'}`} style={{ display: 'block' }}>{x.compromiso < hoy ? 'Debía llegar el' : 'Llega el'} {formatoFecha(x.compromiso)}{x.proveedor ? ` · ${x.proveedor}` : ''}</span>}
            {x.telefono && <Contacto telefono={x.telefono} texto={`Buen día. ¿Cómo va el pedido de ${cantidadTexto(x.cantidad)} ${x.unidadMedida} de ${x.descripcion}?`} />}
          </span>
            {puede('movimientosRepuestos') && <span className="fila"><button className="btn" onClick={() => cerrar(x, 'llego')}><Icon n="check" t={16} />Llegó</button><MenuPuntos opciones={[{ i: 'cerrar', t: 'Quitar de la lista', onClick: () => cerrar(x, 'quitar') }]} /></span>}</li>
        ))}</ul>
      )}
    </section>
    <section className="panel">
      <div className="panel-cab sin-salto"><div><h2>Bajo el mínimo en bodega</h2><p>La cantidad sugerida deja la bodega en el doble del mínimo.</p></div>
        {l?.length > 0 && <MenuPuntos opciones={[{ i: 'tabla', t: 'Descargar Excel', onClick: excel }, { i: 'descargar', t: 'Descargar PDF', onClick: () => abrirDocumento(`/api/repuestos/compras/pdf?${qs({ unidad })}`, { descargar: true }).catch((e) => avisar(e.message, 'error')) }]} />}</div>
      {!l ? <Cargando /> : !l.length ? <Vacio titulo="Nada por comprar" texto="Ningún repuesto está en su mínimo." /> : (
        <div className="tabla-envoltura"><table className="tabla">
          <thead><tr><th>Motel</th><th>Repuesto</th><th>Proveedor</th><th className="der">Hay</th><th className="der">Mínimo</th><th className="der">Comprar</th><th className="der">Costo est.</th></tr></thead>
          <tbody>{l.map((r) => <tr key={`${r.id}-${r.unidadId}`}><td><NombreMotel id={r.unidadId} nombre={r.unidad} /></td><td><span className="codigo">{r.codigo}</span> {r.nombre}</td><td>{r.proveedor || '—'}</td>
            <td className="der texto-alta">{cantidadTexto(r.existencia)}</td><td className="der">{cantidadTexto(r.minimo)}</td><td className="der negrita">{cantidadTexto(r.sugerido)} {r.unidadMedida}</td><td className="der">{pesos(r.costoEstimado)}</td></tr>)}</tbody>
          <tfoot><tr><th colSpan={6}>Total estimado</th><th className="der">{pesos(l.reduce((s, r) => s + r.costoEstimado, 0))}</th></tr></tfoot>
        </table></div>
      )}
    </section>
  </>);
}

function Reservas({ unidad, puedeLiberar }) {
  const avisar = useAvisos();
  const [l, setL] = useState(null);
  const cargar = useCallback(() => api.get('/api/repuestos/reservas').then((x) => setL(x)).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const { catalogo } = useApp();
  const sigla = catalogo.unidades.find((u) => u.id === unidad)?.sigla;
  const filas = (l || []).filter((x) => !sigla || x.unidad === sigla);
  const liberar = async (x) => { try { await api.del(`/api/repuestos/reservas/${x.id}`); avisar('Reserva liberada.'); cargar(); } catch (e) { avisar(e.message, 'error'); } };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Reservas</h2><p>Repuestos apartados para un pendiente (normalmente en espera). No se pueden usar en otro trabajo. Se liberan al usarlos, al verificar o anular el pendiente.</p></div></div>
      {!l ? <Cargando /> : !filas.length ? <Vacio titulo="Sin reservas" texto="Reserve desde el pendiente: «Reservar repuesto»." /> : (
        <ul className="lista-simple panel-cuerpo">{filas.map((x) => (
          <li key={x.id}><Icon n="caja" /><span className="crece"><strong>{cantidadTexto(x.cantidad)} {x.unidadMedida} de {x.repuesto}</strong>
            <span className="tenue peq" style={{ display: 'block' }}><Enlace to={`/pendiente/${x.reporteId}`}>{x.reporte}</Enlace> · {x.titulo} · {x.unidad} · {fechaHora(x.creado)}</span></span>
            {puedeLiberar && <button className="btn btn-chico" onClick={() => liberar(x)}>Liberar</button>}</li>
        ))}</ul>
      )}
    </section>
  );
}

function Consumo({ unidad }) {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [f, setF] = useState({ desde: sumarDias(hoyBogota(), -365), hasta: hoyBogota() });
  const [d, setD] = useState(null);
  useEffect(() => { setD(null); api.get(`/api/repuestos/informe?${qs({ ...f, unidad })}`).then(setD).catch((e) => avisar(e.message, 'error')); }, [f, unidad, avisar]);
  const nUnidad = catalogo.unidades.find((u) => u.id === unidad)?.nombre;
  const tabla = (titulo, filas, etiqueta) => (
    <section className="panel">
      <div className="panel-cab"><h2>{titulo}</h2></div>
      {!filas.length ? <div className="panel-cuerpo tenue">Sin consumo en el periodo.</div> : (
        <div className="tabla-envoltura"><table className="tabla"><thead><tr><th>{etiqueta}</th><th className="der">Cantidad</th><th className="der">Costo</th></tr></thead>
          <tbody>{filas.map((x) => <tr key={x.clave}><td>{x.nombre}</td><td className="der">{numero(x.cantidad, 2)}</td><td className="der">{pesos(x.costo)}</td></tr>)}</tbody></table></div>
      )}
    </section>
  );
  const excel = () => excelEstandar([
    { nombre: 'Por mes', filas: [['Mes', 'Cantidad', 'Costo'], ...d.porMes.map((x) => [x.nombre, x.cantidad, x.costo])] },
    { nombre: 'Por motel', filas: [['Unidad', 'Cantidad', 'Costo'], ...d.porUnidad.map((x) => [x.nombre, x.cantidad, x.costo])] },
    { nombre: 'Por activo', filas: [['Activo', 'Cantidad', 'Costo'], ...d.porActivo.map((x) => [x.nombre, x.cantidad, x.costo])] },
    { nombre: 'Por categoría', filas: [['Categoría', 'Cantidad', 'Costo'], ...d.porCategoria.map((x) => [x.nombre, x.cantidad, x.costo])] },
    { nombre: 'Más usados', filas: [['Repuesto', 'Cantidad', 'Costo'], ...d.masUsados.map((x) => [x.nombre, x.cantidad, x.costo])] },
  ], { titulo: 'Consumo de repuestos', unidad: nUnidad || 'Todas las unidades', rango: `${formatoFecha(d.desde)} a ${formatoFecha(d.hasta)}`, archivo: `Consumo de repuestos ${formatoFecha(d.desde).replace(/\//g, '-')} a ${formatoFecha(d.hasta).replace(/\//g, '-')}` })
    .catch((e) => avisar(e.message, 'error'));
  return (
    <div className="pila">
      <div className="fila envolver">
        <label className="campo"><span>Desde</span><input className="entrada" type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} /></label>
        <label className="campo"><span>Hasta</span><input className="entrada" type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} /></label>
        {d && <button className="btn" style={{ alignSelf: 'flex-end' }} onClick={excel}><Icon n="tabla" />Excel</button>}
      </div>
      {!d ? <Cargando /> : <>
        <div className="indicadores"><div className="indicador"><span className="etiqueta">Consumo del periodo</span><span className="valor">{pesos(d.total)}</span></div></div>
        <div className="rejilla-2">
          {tabla('Por mes', d.porMes.map((x) => ({ ...x, nombre: `${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(x.clave.slice(5, 7)) - 1]} ${x.clave.slice(0, 4)}` })), 'Mes')}
          {tabla('Por motel', d.porUnidad, 'Unidad')}
          {tabla('Por categoría', d.porCategoria, 'Categoría')}
          {tabla('Más usados', d.masUsados, 'Repuesto')}
        </div>
        {tabla('Por activo (los 20 de mayor costo)', d.porActivo, 'Activo')}
      </>}
    </div>
  );
}


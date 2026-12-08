// 7.3 Inventario de repuestos (opcional). Al registrar materiales de un daño se escogen de aquí y se descuentan solos.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, Vacio, fechaHora, numero, pesos, useAvisos } from '../../ui/componentes.jsx';

const MOTIVO = { consumo: 'Usado en', devolucion: 'Devuelto de', inicial: 'Existencia inicial', entrada: 'Entrada', ajuste: 'Ajuste por conteo' };

export default function Repuestos() {
  const { puede } = useApp();
  const editable = puede('repuestos'), mueve = puede('movimientosRepuestos');
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [editar, setEditar] = useState(null);
  const [mover, setMover] = useState(null);
  const [ver, setVer] = useState(null);
  const cargar = useCallback(() => api.get('/api/repuestos?todos=1').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const guardar = async (d) => {
    const cuerpo = { nombre: d.nombre.trim(), unidadMedida: d.unidadMedida.trim() || 'und', minimo: Number(d.minimo) || 0, valorUnitario: Number(d.valorUnitario) || 0 };
    try {
      if (d.id) await api.put(`/api/repuestos/${d.id}`, { ...cuerpo, activo: d.activo }); else await api.post('/api/repuestos', { ...cuerpo, existencia: Number(d.existencia) || 0 });
      avisar('Repuesto guardado.'); setEditar(null); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const bajos = (lista || []).filter((r) => r.activo && r.bajo).length;
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Repuestos</h2><p>Opcional. Si un material del cierre coincide con un repuesto, se descuenta del inventario. Avisa cuando algo llega al mínimo.{bajos > 0 && <strong className="texto-alta"> {bajos} por agotarse.</strong>}</p></div>
        {editable && <button className="btn btn-primario" onClick={() => setEditar({ nombre: '', unidadMedida: 'und', minimo: '', valorUnitario: '', existencia: '', activo: true })}><Icon n="mas" />Nuevo</button>}</div>
      {!lista ? <Cargando /> : !lista.length ? <div className="panel-cuerpo"><Vacio titulo="Sin repuestos" texto="Cree los repuestos que guarda en bodega (filtros, capacitores, chapas…). Si no los usa, los materiales se escriben a mano como siempre." /></div> : (
        <div className="tabla-envoltura">
          <table className="tabla">
            <thead><tr><th>Repuesto</th><th className="der">Existencia</th><th className="der">Mínimo</th><th className="der">Valor c/u</th><th /></tr></thead>
            <tbody>
              {lista.map((r) => (
                <tr key={r.id} className={r.activo ? '' : 'inactivo'}>
                  <td><button className="enlace" onClick={() => setVer(r)}>{r.nombre}</button>{!r.activo && <span className="pill" style={{ marginLeft: 6 }}>Inactivo</span>}</td>
                  <td className={`der num ${r.bajo ? 'texto-alta negrita' : ''}`}>{numero(r.existencia, 2)} {r.unidadMedida}</td>
                  <td className="der num">{numero(r.minimo, 2)}</td>
                  <td className="der num">{pesos(r.valorUnitario)}</td>
                  <td className="der"><span className="fila" style={{ justifyContent: 'flex-end' }}>
                    {mueve && <button className="btn btn-chico" onClick={() => setMover({ r, tipo: 'entrada', cantidad: '', valorUnitario: '', nota: '' })}><Icon n="mas" t={15} />Entrada</button>}
                    {editable && <button className="btn btn-chico btn-icono" onClick={() => setEditar({ ...r })} aria-label={`Editar ${r.nombre}`}><Icon n="editar" t={15} /></button>}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editar && (
        <Modal titulo={editar.id ? editar.nombre : 'Nuevo repuesto'} onCerrar={() => setEditar(null)}
          pie={<><button className="btn" onClick={() => setEditar(null)}>Cancelar</button><button className="btn btn-primario" disabled={editar.nombre.trim().length < 2} onClick={() => guardar(editar)}>Guardar</button></>}>
          <div className="rejilla-campos">
            <label className="campo"><span>Nombre</span><input className="entrada" value={editar.nombre} maxLength={120} onChange={(e) => setEditar({ ...editar, nombre: e.target.value })} placeholder="Filtro de aire 12x24" /></label>
            <label className="campo"><span>Unidad de medida</span><input className="entrada" value={editar.unidadMedida} maxLength={12} onChange={(e) => setEditar({ ...editar, unidadMedida: e.target.value })} placeholder="und, m, gal" /></label>
            {!editar.id && <label className="campo"><span>Existencia actual</span><input className="entrada" type="number" min="0" step="any" value={editar.existencia} onChange={(e) => setEditar({ ...editar, existencia: e.target.value })} /></label>}
            <label className="campo"><span>Mínimo (avisa al llegar)</span><input className="entrada" type="number" min="0" step="any" value={editar.minimo} onChange={(e) => setEditar({ ...editar, minimo: e.target.value })} /></label>
            <label className="campo"><span>Valor unitario</span><input className="entrada" type="number" min="0" value={editar.valorUnitario} onChange={(e) => setEditar({ ...editar, valorUnitario: e.target.value })} /></label>
          </div>
          {editar.id && <label className="casilla-check"><input type="checkbox" checked={editar.activo} onChange={(e) => setEditar({ ...editar, activo: e.target.checked })} />Activo</label>}
        </Modal>
      )}
      {mover && <Movimiento m={mover} setM={setMover} onListo={() => { setMover(null); cargar(); }} />}
      {ver && <Kardex r={ver} onCerrar={() => setVer(null)} onAjustar={!mueve ? null : () => { setMover({ r: ver, tipo: 'ajuste', cantidad: String(ver.existencia), valorUnitario: '', nota: '' }); setVer(null); }} />}
    </section>
  );
}

function Movimiento({ m, setM, onListo }) {
  const avisar = useAvisos();
  const guardar = async () => {
    try {
      await api.post(`/api/repuestos/${m.r.id}/movimientos`, { tipo: m.tipo, cantidad: Number(m.cantidad), valorUnitario: m.valorUnitario === '' ? null : Number(m.valorUnitario), nota: m.nota.trim() || null });
      avisar(m.tipo === 'entrada' ? 'Entrada registrada.' : 'Existencia ajustada.'); onListo();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const valido = m.cantidad !== '' && Number(m.cantidad) >= 0 && (m.tipo === 'ajuste' || Number(m.cantidad) > 0);
  return (
    <Modal titulo={`${m.tipo === 'entrada' ? 'Entrada' : 'Ajuste'}: ${m.r.nombre}`} descripcion={`Hay ${numero(m.r.existencia, 2)} ${m.r.unidadMedida}`} onCerrar={() => setM(null)}
      pie={<><button className="btn" onClick={() => setM(null)}>Cancelar</button><button className="btn btn-primario" disabled={!valido} onClick={guardar}>Guardar</button></>}>
      <div className="segmentado" style={{ marginBottom: '.6rem' }}>
        <button aria-pressed={m.tipo === 'entrada'} onClick={() => setM({ ...m, tipo: 'entrada', cantidad: '' })}>Entrada (compra)</button>
        <button aria-pressed={m.tipo === 'ajuste'} onClick={() => setM({ ...m, tipo: 'ajuste', cantidad: String(m.r.existencia) })}>Ajuste por conteo</button>
      </div>
      <div className="rejilla-campos">
        <label className="campo"><span>{m.tipo === 'entrada' ? 'Cantidad que entra' : 'Existencia contada'}</span><input className="entrada" type="number" min="0" step="any" value={m.cantidad} onChange={(e) => setM({ ...m, cantidad: e.target.value })} /></label>
        {m.tipo === 'entrada' && <label className="campo"><span>Nuevo valor c/u (opcional)</span><input className="entrada" type="number" min="0" value={m.valorUnitario} onChange={(e) => setM({ ...m, valorUnitario: e.target.value })} placeholder={String(m.r.valorUnitario)} /></label>}
      </div>
      <label className="campo"><span>Nota (opcional)</span><input className="entrada" value={m.nota} maxLength={200} onChange={(e) => setM({ ...m, nota: e.target.value })} placeholder="Factura, proveedor…" /></label>
    </Modal>
  );
}

function Kardex({ r, onCerrar, onAjustar }) {
  const avisar = useAvisos();
  const [l, setL] = useState(null);
  useEffect(() => { api.get(`/api/repuestos/${r.id}/movimientos`).then(setL).catch((e) => avisar(e.message, 'error')); }, [r.id, avisar]);
  return (
    <Modal ancho titulo={r.nombre} descripcion={`Existencia: ${numero(r.existencia, 2)} ${r.unidadMedida}`} onCerrar={onCerrar}
      pie={<>{onAjustar && <button className="btn" onClick={onAjustar}>Ajustar por conteo</button>}<button className="btn" onClick={onCerrar}>Cerrar</button></>}>
      {!l ? <Cargando /> : !l.length ? <p className="tenue">Sin movimientos.</p> : (
        <table className="tabla"><tbody>
          {l.map((m) => (
            <tr key={m.id}><td className="peq">{fechaHora(m.creado)}</td>
              <td>{MOTIVO[m.motivo.split(':')[0]] || m.motivo}{m.reporte ? <> <a href={`/pendiente/${m.reporteId}`}>{m.reporte}</a></> : ''}{m.motivo.includes(':') ? ` · ${m.motivo.split(':').slice(1).join(':').trim()}` : ''}<span className="tenue mini" style={{ display: 'block' }}>{m.actor}</span></td>
              <td className={`der num negrita ${m.cantidad < 0 ? 'texto-alta' : 'texto-bien'}`}>{m.cantidad > 0 ? '+' : ''}{numero(m.cantidad, 2)}</td></tr>
          ))}
        </tbody></table>
      )}
    </Modal>
  );
}

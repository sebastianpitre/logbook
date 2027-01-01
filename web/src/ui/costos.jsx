// Repuestos, materiales y costos de un trabajo: los mismos campos al terminar, después y en el cronograma.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { pesos } from './componentes.jsx';
import { cantidadTexto } from '@logica/inventario.js';

// 12.8.4 Repuestos del inventario: se buscan con su existencia disponible en la unidad; lo que no está en el inventario
// se registra como «Material comprado aparte», con descripción y valor. Sin señal, solo se puede lo comprado aparte.
let repuestosCache = null;
export function useRepuestos() {
  const [l, setL] = useState(repuestosCache || []);
  useEffect(() => {
    api.get('/api/repuestos').then((x) => { repuestosCache = x; setL(x); }).catch(() => {});
  }, []);
  return l;
}

export function Materiales({ lista, setLista, unidadId = null, conActivo = false }) {
  const repuestos = useRepuestos();
  const [buscando, setBuscando] = useState(false);
  const [q, setQ] = useState('');
  const disponible = (r) => { const e = unidadId ? r.existencias?.[unidadId] : null; return e ? e.cantidad - e.reservada : 0; };
  const cambiar = (i, k, v) => setLista(lista.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const encontrados = repuestos.filter((r) => r.activo && (!q.trim() || `${r.codigo} ${r.nombre} ${r.marca || ''}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((x, y) => disponible(y) - disponible(x)).slice(0, 30);
  const agregar = (r) => { setLista([...lista, { descripcion: r.nombre, cantidad: 1, valorUnitario: r.valorUnitario, repuestoId: r.id, instalado: false }]); setBuscando(false); setQ(''); };
  return (
    <div className="pila-chica">
      {lista.map((m, i) => {
        const rep = m.repuestoId && repuestos.find((x) => x.id === m.repuestoId);
        return (
          <div key={i} className="linea-material">
            {m.repuestoId ? (
              <div className="crece"><strong>{m.descripcion}</strong><span className="tenue mini" style={{ display: 'block' }}>Del inventario{rep ? ` · ${rep.codigo} · disponibles ${cantidadTexto(disponible(rep))} ${rep.unidadMedida}` : ''} · {pesos(m.valorUnitario)} c/u</span>
                {conActivo && <label className="casilla-check mini"><input type="checkbox" checked={!!m.instalado} onChange={(e) => cambiar(i, 'instalado', e.target.checked)} />Queda instalado como parte del activo</label>}</div>
            ) : (
              <input className="entrada crece" placeholder="Material comprado aparte" value={m.descripcion} onChange={(e) => cambiar(i, 'descripcion', e.target.value)} aria-label="Material comprado aparte" />
            )}
            <input className="entrada" style={{ width: 76 }} type="number" inputMode="decimal" min="0" step="any" placeholder="Cant." value={m.cantidad} onChange={(e) => cambiar(i, 'cantidad', e.target.value)} aria-label="Cantidad" />
            {!m.repuestoId && <input className="entrada" style={{ width: 110 }} type="number" inputMode="numeric" min="0" step="any" placeholder="Valor c/u" value={m.valorUnitario} onChange={(e) => cambiar(i, 'valorUnitario', e.target.value)} aria-label="Valor unitario" />}
            <button className="btn btn-icono btn-fantasma" onClick={() => setLista(lista.filter((_, j) => j !== i))} aria-label="Quitar"><Icon n="cerrar" /></button>
          </div>
        );
      })}
      {buscando && (
        <div className="buscador-repuestos">
          <input className="entrada" type="search" autoFocus placeholder="Buscar repuesto por nombre o código" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul>{encontrados.map((r) => {
            const d = disponible(r);
            return <li key={r.id}><button type="button" onClick={() => agregar(r)} disabled={d <= 0}><span className="crece"><strong>{r.nombre}</strong> <span className="tenue mini">{r.codigo}</span></span>
              <span className={d > 0 ? 'peq' : 'peq texto-alta'}>{d > 0 ? `${cantidadTexto(d)} ${r.unidadMedida}` : 'Agotado'}</span></button></li>;
          })}{!encontrados.length && <li className="tenue peq" style={{ padding: '.5rem' }}>No hay repuestos con ese nombre: regístrelo como comprado aparte.</li>}</ul>
        </div>
      )}
      <div className="fila envolver">
        {repuestos.length > 0 && <button type="button" className="btn btn-chico" onClick={() => setBuscando(!buscando)}><Icon n="caja" t={16} />Agregar repuesto</button>}
        <button type="button" className="btn btn-chico" onClick={() => setLista([...lista, { descripcion: '', cantidad: 1, valorUnitario: '', repuestoId: null }])}><Icon n="mas" t={16} />Material comprado aparte</button>
      </div>
    </div>
  );
}
export const totalMateriales = (l) => l.reduce((s, m) => s + (Number(m.cantidad) || 0) * (Number(m.valorUnitario) || 0), 0);
export const materialesValidos = (l) => l.filter((m) => String(m.descripcion || '').trim() && Number(m.cantidad) > 0)
  .map((m) => ({ descripcion: String(m.descripcion).trim(), cantidad: Number(m.cantidad), valorUnitario: Number(m.valorUnitario) || 0, ...(m.repuestoId ? { repuestoId: m.repuestoId, instalado: !!m.instalado } : {}) }));
/** Lo que se envía al servidor desde el bloque de costos. */
export const cuerpoCostos = (c) => ({ materiales: materialesValidos(c.materiales), contratista: c.contratista.trim() || null, costoContratista: Number(c.costoContratista) || 0,
  costoManoObra: Number(c.costoManoObra) || 0 });

/** Bloque de costos: materiales, mano de obra propia y contratista externo (en el cierre o después). */
export function CamposCostos({ costos, setCostos, reporte = null, sinMateriales = false }) {
  return (
    <div className="pila-chica">
      {!sinMateriales && <Materiales lista={costos.materiales} setLista={(materiales) => setCostos({ ...costos, materiales })} unidadId={reporte?.unidadId} conActivo={!!reporte?.equipoId} />}
      <div className="rejilla-campos" style={{ marginTop: '.5rem' }}>
        <label className="campo"><span>Mano de obra propia</span><input className="entrada" type="number" inputMode="numeric" min="0" value={costos.costoManoObra ?? ''} onChange={(e) => setCostos({ ...costos, costoManoObra: e.target.value })} placeholder="0" /></label>
        <label className="campo"><span>Contratista externo</span><input className="entrada" value={costos.contratista} onChange={(e) => setCostos({ ...costos, contratista: e.target.value })} placeholder="Nombre (opcional)" /></label>
        <label className="campo"><span>Valor del contratista</span><input className="entrada" type="number" inputMode="numeric" min="0" value={costos.costoContratista} onChange={(e) => setCostos({ ...costos, costoContratista: e.target.value })} placeholder="0" /></label>
      </div>
      <p className="peq suave">Total: <strong>{pesos((sinMateriales ? 0 : totalMateriales(costos.materiales)) + (Number(costos.costoContratista) || 0) + (Number(costos.costoManoObra) || 0))}</strong></p>
    </div>
  );
}

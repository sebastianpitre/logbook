// 7.2 Tarifa por hora de cada motel (y de las habitaciones que cuestan distinto): con ella los informes calculan la venta perdida
// por habitaciones bloqueadas. Solo gerencia la ve.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import { Cargando, pesos, useAvisos } from '../../ui/componentes.jsx';

export default function Tarifas() {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [t, setT] = useState(null);
  const [abierta, setAbierta] = useState(null);
  useEffect(() => {
    api.get('/api/tarifas').then((x) => setT({
      unidades: Object.fromEntries(x.unidades.map((u) => [u.id, u.tarifaHora ?? ''])),
      ubicaciones: Object.fromEntries(x.ubicaciones.map((u) => [u.id, u.tarifaHora])),
    })).catch((e) => avisar(e.message, 'error'));
  }, [avisar]);
  const habitaciones = useMemo(() => catalogo.ubicaciones.filter((u) => u.clase === 'habitacion' && u.activa), [catalogo.ubicaciones]);
  if (!t) return <Cargando />;
  const guardar = async () => {
    try {
      await api.put('/api/tarifas', {
        unidades: Object.entries(t.unidades).map(([id, v]) => ({ id: Number(id), tarifaHora: v === '' ? null : Number(v) })),
        ubicaciones: habitaciones.map((h) => ({ id: h.id, tarifaHora: t.ubicaciones[h.id] === '' || t.ubicaciones[h.id] == null ? null : Number(t.ubicaciones[h.id]) })),
      });
      avisar('Tarifas guardadas. Los informes ya calculan la venta perdida con ellas.');
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Tarifas y venta perdida</h2><p>Valor de una hora de habitación. Venta perdida = horas que una habitación estuvo fuera de servicio × su tarifa. Solo gerencia ve estos valores.</p></div></div>
      <div className="panel-cuerpo pila">
        {catalogo.unidades.filter((u) => u.activa).map((u) => {
          const hs = habitaciones.filter((h) => h.unidadId === u.id);
          const distintas = hs.filter((h) => t.ubicaciones[h.id] != null && t.ubicaciones[h.id] !== '').length;
          return (
            <div key={u.id} className="pila-chica" style={{ borderBottom: '1px solid var(--linea)', paddingBottom: '.8rem' }}>
              <label className="fila-entre">
                <span><strong>{u.nombre}</strong><span className="tenue peq" style={{ display: 'block' }}>{hs.length} habitaciones{distintas ? ` · ${distintas} con tarifa propia` : ''}</span></span>
                <span className="fila"><span className="tenue peq">$</span><input className="entrada" type="number" min="0" style={{ width: 130 }} value={t.unidades[u.id] ?? ''} placeholder="Por hora"
                  onChange={(e) => setT({ ...t, unidades: { ...t.unidades, [u.id]: e.target.value } })} aria-label={`Tarifa por hora de ${u.nombre}`} /><span className="tenue peq">/h</span></span>
              </label>
              <button className="enlace peq" onClick={() => setAbierta(abierta === u.id ? null : u.id)}>{abierta === u.id ? 'Ocultar habitaciones' : 'Habitaciones con otra tarifa (suites, jacuzzi…)'}</button>
              {abierta === u.id && (
                <div className="rejilla-campos">
                  {hs.map((h) => (
                    <label key={h.id} className="campo"><span>Hab. {h.nombre}{h.tipo ? ` · ${h.tipo}` : ''}</span>
                      <input className="entrada" type="number" min="0" value={t.ubicaciones[h.id] ?? ''} placeholder={t.unidades[u.id] ? `${pesos(t.unidades[u.id])} (del motel)` : 'Del motel'}
                        onChange={(e) => setT({ ...t, ubicaciones: { ...t.ubicaciones, [h.id]: e.target.value } })} /></label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <div><button className="btn btn-primario" onClick={guardar}>Guardar tarifas</button></div>
      </div>
    </section>
  );
}

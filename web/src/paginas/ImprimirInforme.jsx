// Informe de gestión preparado para imprimir o guardar como PDF (hoja carta).
import { useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { useApp } from '../estado.jsx';
import { useFiltrosInforme, textoFiltros } from './Informes.jsx';
import { formatoFecha, formatoFechaHora } from '@logica/fechas.js';
import { horas, numero, pesos } from '../ui/componentes.jsx';
import { plural } from '@logica/texto.js';

function Barras({ datos, formato = (v) => numero(v), max }) {
  const tope = max ?? Math.max(1, ...datos.map((d) => d.n));
  return (
    <table><tbody>
      {datos.map((d) => (
        <tr key={d.clave}><td style={{ width: '38%' }}>{d.nombre}</td>
          <td><div style={{ background: '#e8edf2', height: 10, borderRadius: 5 }}><div style={{ width: `${Math.max(1, (100 * d.n) / tope)}%`, height: 10, borderRadius: 5, background: d.color || '#257de0', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }} /></div></td>
          <td style={{ width: 90, textAlign: 'right', fontWeight: 700 }}>{formato(d.n)}</td></tr>
      ))}
      {!datos.length && <tr><td colSpan={3}>Sin datos.</td></tr>}
    </tbody></table>
  );
}

export default function ImprimirInforme() {
  const { catalogo } = useApp();
  const [f] = useFiltrosInforme();
  const [i, setI] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`/api/informes?${qs(f)}`).then(setI).catch((e) => setError(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.documentElement.dataset.tema = 'claro'; document.title = `Informe Logbook ${f.desde} a ${f.hasta}`; }, [f.desde, f.hasta]);
  if (error) return <p style={{ padding: 24 }}>{error}</p>;
  if (!i) return <p style={{ padding: 24 }}>Preparando informe…</p>;
  const filtros = textoFiltros(f, catalogo, i.operadoresFiltro);
  const color = Object.fromEntries(catalogo.prioridades.map((p) => [p.codigo, p.color]));
  return (
    <div className="hoja">
      <div className="no-imprimir" style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn btn-primario" onClick={() => window.print()}>Imprimir o guardar PDF</button>
        <button className="btn" onClick={() => window.close()}>Cerrar</button>
        <span style={{ color: '#555' }}>Hoja carta. Para PDF elija «Guardar como PDF» y active «Gráficos de fondo».</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderBottom: '2px solid #14222C', paddingBottom: 8 }}>
        <div><h1>Informe de mantenimiento</h1><div>{formatoFecha(i.rango.desde)} a {formatoFecha(i.rango.hasta)}{filtros ? ` · ${filtros}` : ' · Todas las unidades'}</div></div>
        <div style={{ textAlign: 'right' }}><strong>Logbook · Ocloudev</strong><div style={{ color: '#666' }}>Generado {formatoFechaHora(Date.now())}</div></div>
      </div>
      <div className="bloque cifras">
        <div>Abiertos<strong>{i.resumen.abiertos}</strong>{i.resumen.porVerificar} por verificar</div>
        <div>Vencidos<strong>{i.resumen.vencidos}</strong>hoy</div>
        <div>Cerrados este mes<strong>{i.resumen.cerradosMes}</strong>{i.resumen.cerrados} en el periodo</div>
        <div>Tiempo promedio de solución<strong>{horas(i.resumen.promedioSolucion)}</strong>mediana {horas(i.tiempos.solucion.mediana)}</div>
        <div>Cumplimiento<strong>{i.resumen.cumplimiento == null ? '—' : `${numero(i.resumen.cumplimiento, 1)} %`}</strong>{i.cumplimiento.cumplidos} de {i.cumplimiento.n}</div>
      </div>
      <div className="bloque" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div><h3>Reportados vs. cerrados</h3>
          <table><thead><tr><th>Periodo</th><th>Reportados</th><th>Cerrados</th></tr></thead>
            <tbody>{i.serie.slice(-16).map((p) => <tr key={p.clave}><td>{p.etiqueta}</td><td>{p.reportados}</td><td>{p.cerrados}</td></tr>)}</tbody></table>
          {i.serie.length > 16 && <small>Se muestran los últimos 16 periodos.</small>}
        </div>
        <div>
          <h3>Tiempos (horas)</h3>
          <table><thead><tr><th>Tiempo</th><th>Promedio</th><th>Mediana</th><th>Casos</th></tr></thead>
            <tbody>{[['Respuesta', i.tiempos.respuesta], ['Solución', i.tiempos.solucion], ['Total', i.tiempos.total]].map(([t, e]) => <tr key={t}><td>{t}</td><td>{horas(e.promedio)}</td><td>{horas(e.mediana)}</td><td>{e.n}</td></tr>)}</tbody></table>
          <h3 style={{ marginTop: 10 }}>Cumplimiento por prioridad</h3>
          <Barras max={100} formato={(v) => `${numero(v, 1)} %`} datos={i.cumplimiento.porPrioridad.filter((p) => p.n).map((p) => ({ clave: p.prioridad, nombre: `${p.nombre} (${p.cumplidos}/${p.n})`, n: p.pct ?? 0, color: p.color }))} />
          <p>Retrabajo: <strong>{i.retrabajo.pct == null ? '—' : `${numero(i.retrabajo.pct, 1)} %`}</strong> ({i.retrabajo.reabiertos} de {i.retrabajo.terminados})</p>
        </div>
      </div>
      <div className="bloque" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div><h3>Abiertos por prioridad</h3><Barras datos={i.abiertosPor.prioridad.map((x) => ({ ...x, color: color[x.clave] }))} /></div>
        <div><h3>Abiertos por estado</h3><Barras datos={i.abiertosPor.estado} /></div>
        <div><h3>Antigüedad de lo pendiente</h3><Barras datos={i.antiguedad} /></div>
        <div><h3>Abiertos por categoría</h3><Barras datos={i.abiertosPor.categoria} /></div>
        <div><h3>Ubicaciones con más fallas</h3><Barras datos={i.topUbicaciones.map((u) => ({ ...u, nombre: `${u.nombre} (${u.unidad})` }))} /></div>
        <div><h3>Categorías más frecuentes</h3><Barras datos={i.categorias} /></div>
      </div>
      <div className="bloque"><h3>Desempeño por operador</h3>
        <table><thead><tr><th>Operador</th><th>Terminados</th><th>Promedio solución</th><th>Mediana</th><th>Reaperturas</th></tr></thead>
          <tbody>{i.operadores.map((o) => <tr key={o.responsableId}><td>{o.responsable}</td><td>{o.cerrados}</td><td>{horas(o.promedioSolucion)}</td><td>{horas(o.medianaSolucion)}</td><td>{o.reabiertos} ({o.pctReapertura ?? 0} %)</td></tr>)}
            {!i.operadores.length && <tr><td colSpan={5}>Sin trabajos terminados en el periodo.</td></tr>}</tbody></table>
      </div>
      <div className="bloque"><h3>Fuera de servicio: {plural(i.fueraServicio.habitaciones, 'habitación', 'habitaciones')}, {numero(i.fueraServicio.horas, 1)} h bloqueadas</h3>
        <table><thead><tr><th>Habitación</th><th>Unidad</th><th>Veces</th><th>Horas</th></tr></thead>
          <tbody>{i.fueraServicio.detalle.map((d) => <tr key={d.ubicacionId}><td>{d.ubicacion}</td><td>{d.unidad}</td><td>{d.veces}</td><td>{numero(d.horas, 1)}</td></tr>)}
            {!i.fueraServicio.detalle.length && <tr><td colSpan={4}>Ninguna.</td></tr>}</tbody></table>
      </div>
      <div className="bloque"><h3>Vencidos ({i.resumen.vencidos})</h3>
        <table><thead><tr><th>Número</th><th>Daño</th><th>Ubicación</th><th>Responsable</th><th>Vencido hace</th></tr></thead>
          <tbody>{i.vencidos.map((v) => <tr key={v.id}><td>{v.codigo}</td><td>{v.titulo}</td><td>{v.ubicacion} ({v.unidad})</td><td>{v.responsable || 'Sin asignar'}</td><td>{horas(v.horasVencido)}</td></tr>)}
            {!i.vencidos.length && <tr><td colSpan={5}>Nada vencido.</td></tr>}</tbody></table>
      </div>
      <div className="bloque"><h3>Costos: {pesos(i.costos.total)}</h3>
        <table><thead><tr><th>Agrupado por</th><th>Nombre</th><th>Pendientes</th><th>Total</th></tr></thead>
          <tbody>{[...i.costos.porUnidad.map((x) => ['Unidad', x]), ...i.costos.porCategoria.map((x) => ['Categoría', x])].map(([g, x]) => <tr key={g + x.clave}><td>{g}</td><td>{x.nombre}</td><td>{x.n}</td><td>{pesos(x.total)}</td></tr>)}
            {!i.costos.total && <tr><td colSpan={4}>Sin costos registrados.</td></tr>}</tbody></table>
      </div>
    </div>
  );
}

// Lista de pendientes (con los filtros del tablero) lista para imprimir o guardar como PDF.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { NOMBRE_SEMAFORO, semaforo } from '@logica/tiempos.js';
import { duracion, formatoFechaHora, ms } from '@logica/fechas.js';

export default function ImprimirLista() {
  const { prioridad } = useApp();
  const [p] = useSearchParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const q = new URLSearchParams(p); q.set('limite', '1000');
    api.get(`/api/reportes?${q}`).then(setD).catch((e) => setError(e.message));
  }, [p]);
  useEffect(() => { document.documentElement.dataset.tema = 'claro'; document.title = 'Pendientes Logbook'; }, []);
  if (error) return <p style={{ padding: 24 }}>{error}</p>;
  if (!d) return <p style={{ padding: 24 }}>Preparando lista…</p>;
  const ahora = Date.now();
  return (
    <div className="hoja">
      <div className="no-imprimir" style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn btn-primario" onClick={() => window.print()}>Imprimir o guardar PDF</button>
        <button className="btn" onClick={() => window.close()}>Cerrar</button>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #14222C', paddingBottom: 8, marginBottom: 10 }}>
        <h1>Pendientes ({d.filas.length})</h1>
        <div style={{ textAlign: 'right' }}><strong>Logbook · Ocloudev</strong><div style={{ color: '#666' }}>{formatoFechaHora(ahora)}</div></div>
      </div>
      <table>
        <thead><tr><th>Número</th><th>Ubicación</th><th>Daño</th><th>Prioridad</th><th>Estado</th><th>Responsable</th><th>Reportado</th><th>Tiempo</th><th>Semáforo</th></tr></thead>
        <tbody>
          {d.filas.map((r) => {
            const s = semaforo(r, ahora);
            const pr = prioridad(r.prioridad);
            return (
              <tr key={r.id}>
                <td><strong>{r.codigo}</strong></td>
                <td>{r.ubicacionClase === 'habitacion' ? `Hab. ${r.ubicacion}` : r.ubicacion}{r.fueraDeServicio && !['verificado', 'anulado'].includes(r.estado) ? ' (F. S.)' : ''}</td>
                <td>{r.titulo}<div style={{ color: '#666' }}>{r.categoria}</div></td>
                <td><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 5, background: pr?.color, marginRight: 4, printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }} />{pr?.nombre}</td>
                <td>{NOMBRE_ESTADO[r.estado]}</td>
                <td>{r.responsable || '—'}</td>
                <td>{formatoFechaHora(r.creado)}</td>
                <td>{duracion((r.terminadoEn ? ms(r.terminadoEn) : ahora) - ms(r.creado))}</td>
                <td>{s ? NOMBRE_SEMAFORO[s.estado] : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

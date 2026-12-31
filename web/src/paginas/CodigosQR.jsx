// Códigos QR por habitación y área, para imprimir en hoja y pegar. Al escanearlo se abre «Reportar daño» con la ubicación elegida.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import qrcode from 'qrcode-generator';
import { useApp } from '../estado.jsx';
import { nombreLugar } from '../ui/lugares.jsx';
import { compararLugares } from '@logica/orden.js';

/** Dibuja el QR como un solo trazo SVG (sin HTML incrustado). */
export function CodigoQR({ texto, tam = 150 }) {
  const { n, d } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(texto);
    q.make();
    const total = q.getModuleCount();
    let camino = '';
    for (let r = 0; r < total; r++) for (let c = 0; c < total; c++) if (q.isDark(r, c)) camino += `M${c + 2},${r + 2}h1v1h-1z`;
    return { n: total + 4, d: camino };
  }, [texto]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={tam} height={tam} role="img" aria-label={`Código QR: ${texto}`} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" /><path d={d} fill="#000" />
    </svg>
  );
}

export default function CodigosQR() {
  const { catalogo } = useApp();
  const [p] = useSearchParams();
  const [unidadId, setUnidadId] = useState(Number(p.get('unidad')) || catalogo.unidades.find((u) => u.activa)?.id || null);
  const [clase, setClase] = useState('todas');
  const unidad = catalogo.unidades.find((u) => u.id === unidadId);
  const lista = catalogo.ubicaciones.filter((u) => u.activa && u.unidadId === unidadId && (clase === 'todas' || u.clase === clase)).sort(compararLugares);
  const origen = window.location.origin;
  return (
    <div className="hoja">
      <div className="no-imprimir" style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="entrada" style={{ width: 'auto' }} value={unidadId ?? ''} onChange={(e) => setUnidadId(Number(e.target.value))} aria-label="Unidad">
          {catalogo.unidades.filter((u) => u.activa).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
        </select>
        <div className="segmentado">
          {[['todas', 'Todas'], ['habitacion', 'Habitaciones'], ['area', 'Áreas']].map(([k, t]) => <button key={k} aria-pressed={clase === k} onClick={() => setClase(k)}>{t}</button>)}
        </div>
        <button className="btn btn-primario" onClick={() => window.print()}>Imprimir ({lista.length})</button>
        <button className="btn" onClick={() => window.history.back()}>Volver</button>
        <span style={{ color: '#555' }}>Hoja carta, 12 por hoja. Recorte por la línea punteada.</span>
      </div>
      <div className="qr-hoja">
        {lista.map((u) => (
          <div key={u.id} className="qr-ficha" style={{ borderTop: `6px solid ${unidad?.color || '#555'}` }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: unidad?.color || '#555' }}>{unidad?.nombre.toUpperCase()}</div>
            <CodigoQR texto={`${origen}/reportar?ubicacion=${u.id}`} />
            <strong>{nombreLugar(u, unidad)}</strong>
            <div style={{ fontSize: 10, color: '#777' }}>Para reportar un daño, escanee con la cámara del celular · Logbook</div>
          </div>
        ))}
      </div>
      {!lista.length && <p>No hay ubicaciones activas en esta unidad.</p>}
    </div>
  );
}

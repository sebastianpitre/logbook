// Códigos QR por habitación y área, para imprimir en hoja y pegar. Al escanearlo se abre «Reportar daño» con la ubicación elegida.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import qrcode from 'qrcode-generator';
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { ChipsMotel } from '../ui/motel.jsx';
import { lugarCorto } from '@logica/unidades.js';
import { plural } from '@logica/texto.js';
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

const NOMBRE_CLASE = [['todas', 'Todas'], ['habitacion', 'Habitaciones'], ['area', 'Áreas']];

export default function CodigosQR() {
  const { catalogo, unidadesActivas } = useApp();
  const [p] = useSearchParams();
  const [unidadId, setUnidadId] = useState(Number(p.get('unidad')) || unidadesActivas[0]?.id || null);
  const [clase, setClase] = useState('todas');
  const unidad = catalogo.unidades.find((u) => u.id === unidadId);
  const lista = catalogo.ubicaciones.filter((u) => u.activa && u.unidadId === unidadId && (clase === 'todas' || u.clase === clase)).sort(compararLugares);
  const origen = window.location.origin;
  return (
    <>
      <Cabecera titulo="Códigos QR" sub={unidad ? `${unidad.nombre} · ${plural(lista.length, 'etiqueta', 'etiquetas')}` : ''}
        principal={{ t: 'Imprimir', i: 'imprimir', onClick: () => window.print(), off: !lista.length }} />
      <div className="contenido contenido-qr">
        <div className="pila-chica no-imprimir">
          <ChipsMotel valor={unidadId} onCambio={(id) => id && setUnidadId(id)} todas={null} />
          <div className="chips" role="group" aria-label="Qué imprimir">
            {NOMBRE_CLASE.map(([k, t]) => <button key={k} type="button" className="chip" aria-pressed={clase === k} onClick={() => setClase(k)}>{t}</button>)}
          </div>
          <p className="peq suave">Hoja carta, 12 por hoja. Recorte por la línea punteada y pegue cada una en su lugar: al escanearla se abre «Reportar daño» con el sitio ya elegido.</p>
        </div>
        {/* La hoja siempre es blanca, también en tema oscuro: es lo que sale impreso */}
        {lista.length > 0 && (
          <div className="hoja hoja-qr" style={{ '--color-motel': unidad?.color || '#4B5B70' }}>
            <div className="qr-hoja">
              {lista.map((u) => (
                <div key={u.id} className="qr-ficha">
                  <div className="qr-motel">{unidad?.nombre}</div>
                  <CodigoQR texto={`${origen}/reportar?ubicacion=${u.id}`} />
                  <strong>{lugarCorto(u)}</strong>
                  <div className="qr-nota">¿Algo dañado? Escanee con la cámara</div>
                </div>
              ))}
            </div>
          </div>
        )}
        {!lista.length && <p className="tenue">No hay ubicaciones activas en este motel.</p>}
      </div>
    </>
  );
}

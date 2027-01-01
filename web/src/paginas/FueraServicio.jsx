// Habitaciones fuera de servicio: lista en vivo con el tiempo que llevan bloqueadas.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, useEvento, useUnidadPantalla } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, PillEstado, Vacio, fechaHora } from '../ui/componentes.jsx';
import { EtiquetaUrgencia } from '../ui/urgencia.jsx';
import { ChipsMotel, FranjaMotel, PillMotel, estiloMotel } from '../ui/motel.jsx';
import { Enlace } from '../ui/ventana.jsx';
import { plural } from '@logica/texto.js';
import { duracion, ms } from '@logica/fechas.js';

export default function FueraServicio() {
  const { ahora, unidad } = useApp();
  const [unidadSel, setUnidadSel] = useUnidadPantalla();
  const [lista, setLista] = useState(null);
  const [error, setError] = useState('');
  const cargar = useCallback(() => api.get('/api/fuera-de-servicio').then((l) => { setLista(l); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'reporte', cargar);
  const filas = (lista || []).filter((x) => !unidadSel || x.unidadId === unidadSel);

  const conteos = new Map();
  for (const x of lista || []) conteos.set(x.unidadId, (conteos.get(x.unidadId) || 0) + 1);

  return (
    <>
      <Cabecera titulo="Fuera de servicio" sub={lista ? plural(filas.length, 'habitación bloqueada', 'habitaciones bloqueadas') : ' '} />
      <div className="contenido">
        <ChipsMotel valor={unidadSel} onCambio={setUnidadSel} conteos={lista ? conteos : null} />
        <FranjaMotel valor={unidadSel} onCambio={setUnidadSel} otros={(lista || []).length - filas.length} cosa={['habitación bloqueada', 'habitaciones bloqueadas']} />
        {error && <div className="banda peligro">{error}</div>}
        {!lista ? <Cargando /> : !filas.length ? (
          <div className="panel"><Vacio titulo="Todas las habitaciones disponibles" texto="Cuando un reporte deje una habitación fuera de servicio, aparecerá aquí con el tiempo que lleva bloqueada." /></div>
        ) : (
          <div className="lista-tarjetas">
            {filas.map((x) => (
              <div key={x.ubicacionId} className="panel panel-cuerpo pila-chica con-motel borde-motel" style={estiloMotel(unidad(x.unidadId)?.color)}>
                <div className="fila-entre">
                  <Enlace to={`/ubicacion/${x.ubicacionId}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                    <PillMotel id={x.unidadId} nombre={x.unidad} />
                    <h2 style={{ fontSize: 24 }}>Hab. {x.ubicacion}</h2>
                    {x.tipo && <div className="tenue peq">{x.tipo}</div>}
                  </Enlace>
                  <div style={{ textAlign: 'right' }}>
                    <div className="num texto-alta" style={{ fontSize: 24, fontWeight: 700 }}>{duracion(ahora - ms(x.desde))}</div>
                    <div className="tenue mini">desde {fechaHora(x.desde)}</div>
                  </div>
                </div>
                {x.reportes.map((r) => (
                  <Enlace key={r.id} to={`/pendiente/${r.id}`} className="fila envolver fila-fuera" style={{ textDecoration: 'none', color: 'inherit', borderTop: '1px solid var(--linea)', paddingTop: '.45rem' }}>
                    <span className="crece negrita">{r.titulo}</span>
                    <EtiquetaUrgencia codigo={r.prioridad} /><PillEstado estado={r.estado} />
                    <span className="tenue peq"><Icon n="persona" t={13} /> {r.responsable || 'Sin asignar'}</span><span className="codigo">{r.codigo}</span>
                  </Enlace>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

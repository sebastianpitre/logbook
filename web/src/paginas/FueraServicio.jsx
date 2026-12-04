// Habitaciones fuera de servicio: lista en vivo con el tiempo que llevan bloqueadas.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera, SelectorUnidad } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, PillEstado, PillPrioridad, Vacio, fechaHora } from '../ui/componentes.jsx';
import { duracion, ms } from '@logica/fechas.js';

export default function FueraServicio() {
  const { ahora, unidadSel, setUnidadSel } = useApp();
  const [lista, setLista] = useState(null);
  const [error, setError] = useState('');
  const cargar = useCallback(() => api.get('/api/fuera-de-servicio').then((l) => { setLista(l); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'reporte', cargar);
  const filas = (lista || []).filter((x) => !unidadSel || x.unidadId === unidadSel);

  return (
    <>
      <Cabecera titulo="Fuera de servicio" sub={lista ? `${filas.length} habitación${filas.length === 1 ? '' : 'es'} bloqueada${filas.length === 1 ? '' : 's'}` : ' '}>
        <SelectorUnidad valor={unidadSel} onCambio={setUnidadSel} compacto />
      </Cabecera>
      <div className="contenido">
        {error && <div className="banda peligro">{error}</div>}
        {!lista ? <Cargando /> : !filas.length ? (
          <div className="panel"><Vacio titulo="Todas las habitaciones disponibles" texto="Cuando un reporte deje una habitación fuera de servicio, aparecerá aquí con el tiempo que lleva bloqueada." /></div>
        ) : (
          <div className="lista-tarjetas">
            {filas.map((x) => (
              <div key={x.ubicacionId} className="panel panel-cuerpo pila-chica" style={{ borderLeft: '5px solid var(--alta)' }}>
                <div className="fila-entre">
                  <Link to={`/ubicacion/${x.ubicacionId}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                    <div className="tenue peq negrita">{x.unidad}</div>
                    <h2 style={{ fontSize: '1.5rem' }}>Hab. {x.ubicacion}</h2>
                    {x.tipo && <div className="tenue peq">{x.tipo}</div>}
                  </Link>
                  <div style={{ textAlign: 'right' }}>
                    <div className="num texto-alta" style={{ fontSize: '1.45rem', fontWeight: 700 }}>{duracion(ahora - ms(x.desde))}</div>
                    <div className="tenue mini">desde {fechaHora(x.desde)}</div>
                  </div>
                </div>
                {x.reportes.map((r) => (
                  <Link key={r.id} to={`/pendiente/${r.id}`} className="fila envolver" style={{ textDecoration: 'none', color: 'inherit', borderTop: '1px solid var(--linea)', paddingTop: '.45rem' }}>
                    <span className="codigo">{r.codigo}</span><span className="crece negrita">{r.titulo}</span>
                    <PillPrioridad codigo={r.prioridad} /><PillEstado estado={r.estado} />
                    <span className="tenue peq"><Icon n="persona" t={13} /> {r.responsable || 'Sin asignar'}</span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

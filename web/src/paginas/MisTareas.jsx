// Mis tareas (operador y jefe): lo suyo con acciones de un toque, lo disponible para tomar y lo que espera verificación.
import { useJalarParaActualizar } from '../ui/jalar.jsx';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { TareasProximas } from '../ui/cronograma.jsx';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { Cargando, TarjetaReporte, Vacio } from '../ui/componentes.jsx';
import { BotonesAccion, useAcciones } from '../ui/acciones.jsx';
import { accionesDisponibles } from '@logica/flujo.js';

export default function MisTareas() {
  const { usuario } = useApp();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const cargar = useCallback(() => api.get('/api/mis-tareas').then((x) => { setD({ mias: [], disponibles: [], porVerificar: [], ...x }); setError(''); }).catch((e) => setError(e.message)), []);
  const indicadorJalar = useJalarParaActualizar(cargar);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'reporte', cargar);
  const [ejecutar, dialogo] = useAcciones(cargar);
  const rapidas = (r) => accionesDisponibles(r, usuario).filter((a) => ['tomar', 'iniciar', 'esperar', 'reanudar', 'terminar'].includes(a));

  return (
    <>
      {indicadorJalar}
      <Cabecera titulo="Mis tareas" sub={d ? `${d.mias.length} en curso · ${d.disponibles.length} sin asignar` : ' '} />
      <div className="contenido">
        <TareasProximas unidad={null} />
        {error && <div className="banda peligro">{error}</div>}
        {!d ? <Cargando /> : (
          <>
            <h2 className="seccion-titulo">Asignadas a mí</h2>
            {!d.mias.length ? <div className="panel"><Vacio titulo="No tiene tareas en curso" texto="Tome una de las disponibles o espere a que el jefe le asigne." /></div> : (
              <div className="lista-tarjetas">
                {d.mias.map((r) => (
                  <TarjetaReporte key={r.id} r={r}>
                    <div style={{ padding: '.45rem 0 .2rem' }}><BotonesAccion reporte={r} acciones={rapidas(r)} onAccion={ejecutar} grande /></div>
                  </TarjetaReporte>
                ))}
              </div>
            )}
            {d.disponibles.length > 0 && (
              <>
                <h2 className="seccion-titulo">Disponibles para tomar</h2>
                <div className="lista-tarjetas">
                  {d.disponibles.map((r) => (
                    <TarjetaReporte key={r.id} r={r}>
                      <div style={{ padding: '.45rem 0 .2rem' }}><BotonesAccion reporte={r} acciones={rapidas(r)} onAccion={ejecutar} grande /></div>
                    </TarjetaReporte>
                  ))}
                </div>
              </>
            )}
            {d.porVerificar.length > 0 && (
              <>
                <h2 className="seccion-titulo">Terminadas, esperando verificación</h2>
                <div className="lista-tarjetas">{d.porVerificar.map((r) => <TarjetaReporte key={r.id} r={r} />)}</div>
              </>
            )}
          </>
        )}
      </div>
      {dialogo}
    </>
  );
}

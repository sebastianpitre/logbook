// Inicio de quien trabaja sin ver el Tablero (el contratista externo): sus daños, sus rutinas y sus mantenimientos.
// Para el Jefe de mantenimiento y los operarios, «Mis tareas» es la vista «Míos» del Tablero.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { TareasProximas } from '../ui/cronograma.jsx';
import { useJalarParaActualizar } from '../ui/jalar.jsx';
import { Cargando, Vacio } from '../ui/componentes.jsx';
import { TarjetaReporte } from '../ui/tareas.jsx';
import { RutinasHoy } from '../ui/rutinas.jsx';
import { useAcciones } from '../ui/acciones.jsx';
import { useCierresPorEnviar } from '../ui/cola.js';
import { guardarCopia, leerCopia } from '../ui/copia.js';
import { accionTarjeta } from '@logica/flujo.js';

export default function MisTareas() {
  const { usuario } = useApp();
  const [d, setD] = useState(() => leerCopia(usuario.id, 'mis-tareas', '')?.d || null);
  const [error, setError] = useState('');
  const porEnviar = useCierresPorEnviar();
  const cargar = useCallback(() => api.get('/api/mis-tareas').then((x) => { setD(x); setError(''); guardarCopia(usuario.id, 'mis-tareas', '', x); }).catch((e) => setError(e.message)), [usuario.id]);
  const indicadorJalar = useJalarParaActualizar(cargar);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'reporte', cargar);
  const [ejecutar, dialogo] = useAcciones(cargar);
  const grupos = d ? [['A mi cargo', d.mias], ['Sin tomar', d.disponibles], ['Terminados por mí', d.porVerificar]].filter(([, l]) => l?.length) : [];
  return (
    <>
      {indicadorJalar}
      <Cabecera titulo="Mis tareas" />
      <div className="contenido">
        {error && <div className="banda peligro">{error}</div>}
        {!d && !error ? <Cargando /> : (
          <>
            <RutinasHoy />
            {grupos.map(([t, l]) => (
              <section key={t} className="pila-chica">
                <h2 className="seccion-titulo">{t} <span className="cuenta-seccion">{l.length}</span></h2>
                <div className="lista-tarjetas">{l.map((r) => <TarjetaReporte key={r.id} r={r} accion={accionTarjeta(r, usuario)} onAccion={ejecutar} porEnviar={porEnviar.get(r.id)} serie={l.map((x) => `/pendiente/${x.id}`)} />)}</div>
              </section>
            ))}
            <TareasProximas />
            {!grupos.length && <Vacio titulo="No tiene daños a su cargo" texto="Cuando le asignen un trabajo aparecerá aquí al instante." />}
          </>
        )}
      </div>
      {dialogo}
    </>
  );
}

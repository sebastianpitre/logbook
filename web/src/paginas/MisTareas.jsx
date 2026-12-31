// Mis tareas: rutinas de hoy, lo suyo con acciones de un toque, lo que puede tomar y lo que debe revisar, agrupado por motel.
import { useJalarParaActualizar } from '../ui/jalar.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { TareasProximas } from '../ui/cronograma.jsx';
import { useApp, useEvento, useUnidadPantalla } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { Cargando, TarjetaReporte, Vacio } from '../ui/componentes.jsx';
import { BotonesAccion, useAcciones } from '../ui/acciones.jsx';
import { ChipsMotel, FranjaMotel, GruposMotel } from '../ui/motel.jsx';
import { DialogoRutina, TarjetaRutina } from '../ui/rutinas.jsx';
import { accionesDisponibles } from '@logica/flujo.js';
import { plural } from '@logica/texto.js';

const VACIO = { mias: [], disponibles: [], porVerificar: [], porRevisar: [] };

export default function MisTareas() {
  const { usuario } = useApp();
  const [unidadId, setUnidadId] = useUnidadPantalla();
  const [d, setD] = useState(null);
  const [rutinas, setRutinas] = useState([]);
  const [hacer, setHacer] = useState(null);
  const [error, setError] = useState('');
  const cargar = useCallback(() => Promise.all([
    api.get('/api/mis-tareas').then((x) => { setD({ ...VACIO, ...x }); setError(''); }).catch((e) => setError(e.message)),
    api.get('/api/rutinas/hoy').then(setRutinas).catch(() => {}),
  ]), []);
  const indicadorJalar = useJalarParaActualizar(cargar);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'reporte' || e.tipo === 'rutina', cargar);
  const [ejecutar, dialogo] = useAcciones(cargar);
  const rapidas = (r, cuales) => accionesDisponibles(r, usuario).filter((a) => cuales.includes(a));
  const TRABAJO = ['tomar', 'iniciar', 'esperar', 'reanudar', 'terminar'];

  const conteos = useMemo(() => {
    const m = new Map();
    for (const r of [...rutinas.filter((x) => x.estado === 'pendiente'), ...(d ? [...d.mias, ...d.disponibles, ...d.porRevisar] : [])]) m.set(r.unidadId, (m.get(r.unidadId) || 0) + 1);
    return m;
  }, [d, rutinas]);
  const solo = (l) => l.filter((r) => !unidadId || r.unidadId === unidadId);
  const otros = unidadId ? [...conteos.entries()].filter(([k]) => k !== unidadId).reduce((s, [, n]) => s + n, 0) : 0;
  const deHoy = solo(rutinas);
  const porHacer = deHoy.filter((r) => r.estado === 'pendiente').length;

  const bloque = (titulo, filas, acciones = null, cosa = ['pendiente', 'pendientes']) => {
    const l = solo(filas);
    if (!l.length) return null;
    const serie = l.map((r) => `/pendiente/${r.id}`);
    return (
      <section className="pila-chica">
        <h2 className="seccion-titulo">{titulo} <span className="cuenta-seccion">{l.length}</span></h2>
        <GruposMotel filas={l} agrupar={!unidadId} texto={(n) => plural(n, ...cosa)}>
          {(g) => (
            <div className="lista-tarjetas">
              {g.map((r) => {
                const a = acciones ? rapidas(r, acciones) : [];
                return <TarjetaReporte key={r.id} r={r} serie={serie}>{a.length > 0 && <div className="tarjeta-acciones"><BotonesAccion reporte={r} acciones={a} onAccion={ejecutar} grande /></div>}</TarjetaReporte>;
              })}
            </div>
          )}
        </GruposMotel>
      </section>
    );
  };

  return (
    <>
      {indicadorJalar}
      <Cabecera titulo="Mis tareas" sub={d ? `${d.mias.length} en curso · ${d.disponibles.length} sin asignar${rutinas.length ? ` · ${plural(rutinas.filter((r) => r.estado === 'pendiente').length, 'rutina por hacer', 'rutinas por hacer')}` : ''}` : ' '} />
      <div className="contenido">
        <ChipsMotel valor={unidadId} onCambio={setUnidadId} conteos={d ? conteos : null} />
        <FranjaMotel valor={unidadId} onCambio={setUnidadId} otros={otros} cosa={['tarea', 'tareas']} />
        <TareasProximas unidad={unidadId} />
        {error && <div className="banda peligro">{error}</div>}
        {!d ? <Cargando /> : (
          <>
            {deHoy.length > 0 && (
              <section className="pila-chica">
                <h2 className="seccion-titulo">Rutinas de hoy <span className="cuenta-seccion">{porHacer ? `${porHacer} por hacer` : 'todas hechas'}</span></h2>
                <GruposMotel filas={deHoy} agrupar={!unidadId} texto={(n) => plural(n, 'rutina', 'rutinas')}>
                  {(g) => <div className="lista-tarjetas">{g.map((r) => <TarjetaRutina key={r.id} r={r} onHacer={setHacer} />)}</div>}
                </GruposMotel>
              </section>
            )}
            {bloque('Para revisar: ¿quedó bien?', d.porRevisar, ['verificar', 'reabrir'])}
            {bloque('Asignadas a mí', d.mias, TRABAJO)}
            {!solo(d.mias).length && <div className="panel"><Vacio titulo="No tiene tareas en curso" texto={otros ? `Tiene ${plural(otros, 'tarea', 'tareas')} en otros moteles.` : 'Tome una de las disponibles o espere a que el jefe le asigne.'} /></div>}
            {bloque('Disponibles para tomar', d.disponibles, TRABAJO)}
            {bloque('Terminadas por mí, esperando que alguien las revise', d.porVerificar)}
          </>
        )}
      </div>
      {dialogo}
      {hacer && <DialogoRutina r={hacer} onCerrar={() => setHacer(null)} onListo={() => { setHacer(null); cargar(); }} />}
    </>
  );
}

// §5 Mis tareas, en el orden de lo que se puede hacer ya: rutinas de hoy, para hacer, en proceso, en espera y disponibles.
import { useJalarParaActualizar } from '../ui/jalar.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { TareasProximas } from '../ui/cronograma.jsx';
import { useApp, useEvento, useUnidadPantalla } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { Cargando, Vacio } from '../ui/componentes.jsx';
import { ListaTareas } from '../ui/tareas.jsx';
import { guardarCopia, leerCopia } from '../ui/copia.js';
import { useAcciones } from '../ui/acciones.jsx';
import { useCierresPorEnviar } from '../ui/cola.js';
import { ChipsMotel, FranjaMotel, GruposMotel } from '../ui/motel.jsx';
import { DialogoRutina, TarjetaRutina } from '../ui/rutinas.jsx';
import { accionPrincipal, accionesDisponibles } from '@logica/flujo.js';
import { plural } from '@logica/texto.js';

const TRABAJO = ['tomar', 'iniciar', 'esperar', 'reanudar', 'terminar'];
const aMano = (r) => !['en_proceso', 'en_espera'].includes(r.estado);
const VACIO = { mias: [], disponibles: [], porVerificar: [], porRevisar: [] };

export default function MisTareas() {
  const { usuario, unidadesActivas } = useApp();
  const [unidadId, setUnidadId] = useUnidadPantalla();
  const [d, setD] = useState(() => { const c = leerCopia(usuario.id, 'mis-tareas', ''); return c ? { ...VACIO, ...c.d } : null; });
  const [rutinas, setRutinas] = useState([]);
  const [hacer, setHacer] = useState(null);
  const porEnviar = useCierresPorEnviar();
  const [error, setError] = useState('');
  const cargar = useCallback(() => Promise.all([
    api.get('/api/mis-tareas').then((x) => { setD({ ...VACIO, ...x }); setError(''); guardarCopia(usuario.id, 'mis-tareas', '', x); }).catch((e) => setError(e.message)),
    api.get('/api/rutinas/hoy').then(setRutinas).catch(() => {}),
  ]), [usuario.id]);
  const indicadorJalar = useJalarParaActualizar(cargar);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'reporte' || e.tipo === 'rutina', cargar);
  // §3.7 El cambio se ve al instante; si el servidor no lo acepta, se vuelve a cargar
  const optimista = (r) => setD((x) => x && ({ ...x, mias: x.mias.some((y) => y.id === r.id) ? x.mias.map((y) => (y.id === r.id ? r : y)) : r.responsableId === usuario.id ? [...x.mias, r] : x.mias, disponibles: x.disponibles.filter((y) => y.id !== r.id || r.responsableId !== usuario.id) }));
  const [ejecutar, dialogo] = useAcciones(cargar, optimista);
  const sigue = (r) => accionPrincipal(r, accionesDisponibles(r, usuario).filter((a) => TRABAJO.includes(a)));
  const tomarPrimero = (r) => (accionesDisponibles(r, usuario).includes('tomar') ? 'tomar' : sigue(r));

  const conteos = useMemo(() => {
    const m = new Map();
    for (const r of [...rutinas.filter((x) => x.estado === 'pendiente'), ...(d ? [...d.mias, ...d.disponibles, ...d.porRevisar] : [])]) m.set(r.unidadId, (m.get(r.unidadId) || 0) + 1);
    return m;
  }, [d, rutinas]);
  const solo = (l) => l.filter((r) => !unidadId || r.unidadId === unidadId);
  const otros = unidadId ? [...conteos.entries()].filter(([k]) => k !== unidadId).reduce((s, [, n]) => s + n, 0) : 0;
  const deHoy = solo(rutinas);
  const porHacer = deHoy.filter((r) => r.estado === 'pendiente').length;

  const mias = d ? solo(d.mias) : [];
  const grupos = d ? [
    ['Para hacer hoy', mias.filter(aMano), sigue],
    ['En proceso', mias.filter((r) => r.estado === 'en_proceso'), sigue],
    ['En espera', mias.filter((r) => r.estado === 'en_espera'), sigue],
    ['Para revisar: ¿quedó bien?', solo(d.porRevisar), null],
    ['Disponibles para tomar', solo(d.disponibles), tomarPrimero],
    ['Terminadas por mí, esperando revisión', solo(d.porVerificar), null],
  ] : [];
  const serie = grupos.flatMap(([, l]) => l.map((r) => `/pendiente/${r.id}`));
  const porHacerHoy = grupos.length ? grupos[0][1].length : 0;

  return (
    <>
      {indicadorJalar}
      <Cabecera titulo="Mis tareas" sub={d ? [`${porHacerHoy} para hacer`, grupos[1][1].length && `${grupos[1][1].length} en proceso`, grupos[2][1].length && `${grupos[2][1].length} en espera`, porHacer && plural(porHacer, 'rutina', 'rutinas')].filter(Boolean).join(' · ') : ' '} />
      <div className="contenido">
        <ChipsMotel valor={unidadId} onCambio={setUnidadId} conteos={d ? conteos : null} />
        <FranjaMotel valor={unidadId} onCambio={setUnidadId} otros={otros} cosa={['tarea', 'tareas']} />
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
            {grupos.map(([t, l, accion]) => l.length > 0 && (
              <section key={t} className="pila-chica">
                <h2 className="seccion-titulo">{t} <span className="cuenta-seccion">{l.length}</span></h2>
                <ListaTareas filas={l} conTitulo={!unidadId && unidadesActivas.length > 1} accionDe={accion || (() => null)} onAccion={ejecutar} serie={serie} porEnviar={porEnviar} />
              </section>
            ))}
            {!mias.length && !solo(d.disponibles).length && <Vacio titulo="No tiene tareas por hacer" texto={otros ? `Tiene ${plural(otros, 'tarea', 'tareas')} en otros moteles.` : 'Cuando le asignen un daño aparecerá aquí al instante.'}
              accion={otros ? <button className="btn" onClick={() => setUnidadId(null)}>Ver todos los moteles</button> : null} />}
            <TareasProximas unidad={unidadId} />
          </>
        )}
      </div>
      {dialogo}
      {hacer && <DialogoRutina r={hacer} onCerrar={() => setHacer(null)} onListo={() => { setHacer(null); cargar(); }} />}
    </>
  );
}

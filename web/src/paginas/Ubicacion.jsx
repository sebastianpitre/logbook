// Historial de una habitación o área: para detectar fallas que se repiten.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { NombreMotel } from '../ui/motel.jsx';
import { Enlace } from '../ui/ventana.jsx';
import Icon from '../ui/Icon.jsx';
import { TarjetaReporte } from '../ui/tareas.jsx';
import { Cargando, fechaHora, numero, pesos, useAvisos } from '../ui/componentes.jsx';
import { abrirDocumento } from '../ui/documentos.jsx';
import { PillEstadoActivo } from '../ui/activos.jsx';
import { exportarHojasUbicacion } from '../ui/exportar.js';
import { plural } from '@logica/texto.js';
import { FilaEnlace } from '../ui/piezas.jsx';
import { PillRutina } from '../ui/rutinas.jsx';
import { duracion, formatoFecha, ms } from '@logica/fechas.js';

export default function Ubicacion() {
  const { id } = useParams();
  const { ahora, puede } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [verTodos, setVerTodos] = useState(false);
  const [hoja, setHoja] = useState(null);
  const verHoja = puede('activos');
  const cargar = useCallback(() => {
    api.get(`/api/ubicaciones/${id}/historial`).then(setD).catch((e) => setError(e.message));
    if (verHoja) api.get(`/api/ubicaciones/hojas?ids=${id}`).then((x) => setHoja(x[0] || null)).catch(() => {});
  }, [id, verHoja]);
  useEffect(() => { cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'reporte', cargar);
  if (error) return <><Cabecera titulo="Historial" volver="/" /><div className="contenido"><div className="banda peligro">{error}</div></div></>;
  if (!d) return <><Cabecera titulo="Historial" volver="/" /><Cargando /></>;
  const u = d.ubicacion;
  const nombre = u.clase === 'habitacion' ? `Habitación ${u.nombre}` : u.nombre;
  const abiertos = d.reportes.filter((r) => !['verificado', 'anulado'].includes(r.estado));
  const cerrados = d.reportes.filter((r) => ['verificado', 'anulado'].includes(r.estado));
  const activos = hoja?.activos.length ? hoja.activos : d.equipos;
  const documento = (descargar) => abrirDocumento(`/api/ubicaciones/hojas/pdf?ids=${u.id}`, { descargar }).catch((e) => avisar(e.message, 'error'));

  return (
    <>
      <Cabecera titulo={nombre} sub={<><NombreMotel id={u.unidadId} nombre={u.unidad} /> · {u.tipo}</>} volver="/"
        principal={{ t: 'Reportar daño', i: 'camara', a: `/reportar?ubicacion=${u.id}&nuevo=1`, clase: 'btn-accion' }}
        mas={[
          { i: 'lista', t: 'Hacer la lista de chequeo', a: `/chequeo?ubicacion=${u.id}` },
          verHoja && { i: 'descargar', t: 'Descargar PDF', onClick: () => documento(true) },
          verHoja && { i: 'imprimir', t: 'Imprimir', onClick: () => documento(false) },
          hoja && { i: 'tabla', t: 'Descargar Excel', onClick: () => exportarHojasUbicacion([hoja]).catch((e) => avisar(e.message, 'error')) },
        ]} />
      <div className="contenido">
        {u.fueraDesde && <div className="banda peligro"><Icon n="bloqueo" />Fuera de servicio hace {duracion(ahora - ms(u.fueraDesde))} (desde {fechaHora(u.fueraDesde)})</div>}
        {d.resumen.repetidas.length > 0 && (
          <div className="banda alerta"><Icon n="repetir" />Falla que se repite (90 días): {d.resumen.repetidas.map((x) => `${x.categoria} ×${x.n}`).join(', ')}</div>
        )}
        <h2 className="seccion-titulo">Pendientes abiertos {abiertos.length > 0 && <span className="cuenta-seccion">{abiertos.length}</span>}</h2>
        {!abiertos.length ? <p className="tenue">Todo al día: no hay pendientes abiertos aquí.</p> : <div className="lista-tarjetas">{abiertos.map((r) => <TarjetaReporte key={r.id} r={r} conMotel={false} />)}</div>}
        {activos.length > 0 && (
          <>
            <div className="fila-entre"><h2 className="seccion-titulo">Activos <span className="cuenta-seccion">{activos.length}</span></h2>{verHoja && <Link className="btn btn-fantasma" to={`/activos?ubicacion=${u.id}`}>Ver en Activos</Link>}</div>
            <div className="panel panel-cuerpo filas-dobles">
              {activos.map((q) => (
                <FilaEnlace key={q.id} to={`/activos/${q.id}`} icono="activo" titulo={q.nombre || q.tipo}
                  nota={[[q.marca, q.modelo].filter(Boolean).join(' '), q.proximoMantenimiento ? `próximo mantenimiento ${formatoFecha(q.proximoMantenimiento)}` : ''].filter(Boolean).join(' · ') || q.codigo}
                  der={q.estado !== 'operativo' ? <PillEstadoActivo estado={q.estado} /> : null} />
              ))}
            </div>
          </>
        )}
        {d.rutinas.length > 0 && (
          <>
            <h2 className="seccion-titulo">Rutinas</h2>
            <div className="panel panel-cuerpo">{d.rutinas.slice(0, 5).map((r) => <FilaEnlace key={r.id} to={`/rutina/${r.id}`} icono="repetir" titulo={r.titulo} nota={formatoFecha(r.fecha)} der={<PillRutina estado={r.estado} />} />)}</div>
          </>
        )}
        {d.proximos.length > 0 && puede('cronograma') && (
          <>
            <h2 className="seccion-titulo">Próximos mantenimientos</h2>
            <div className="panel panel-cuerpo">{d.proximos.map((t) => <FilaEnlace key={t.id} to={`/cronograma/tarea/${t.id}`} icono="calendario" titulo={t.nombre} nota={`${formatoFecha(t.fecha)} · ${plural(t.activos, 'activo', 'activos')} de aquí`} />)}</div>
          </>
        )}
        <h2 className="seccion-titulo">Historial</h2>
        {!cerrados.length ? <p className="tenue">Todavía no hay arreglos cerrados aquí.</p> : (
          <div className="panel tabla-envoltura">
            <table className="tabla">
              <thead><tr><th>Número</th><th>Daño</th><th>Categoría</th><th>Reportado</th><th>Estado</th><th>Responsable</th></tr></thead>
              <tbody>
                {(verTodos ? cerrados : cerrados.slice(0, 15)).map((r) => (
                  <tr key={r.id}><td><Enlace to={`/pendiente/${r.id}`} className="codigo">{r.codigo}</Enlace></td><td>{r.titulo}</td><td>{r.categoria}</td>
                    <td>{formatoFecha(r.creado)}</td><td>{r.estado === 'anulado' ? 'Anulado' : `Cerrado ${formatoFecha(r.verificadoEn)}`}</td><td>{r.responsable || '—'}</td></tr>
                ))}
              </tbody>
            </table>
            {cerrados.length > 15 && !verTodos && <div className="panel-cuerpo"><button className="btn btn-chico" onClick={() => setVerTodos(true)}>Ver los {cerrados.length}</button></div>}
          </div>
        )}
        {d.chequeos.length > 0 && (
          <>
            <h2 className="seccion-titulo">Listas de chequeo</h2>
            <ul className="panel lista-simple panel-cuerpo">
              {d.chequeos.map((c) => <li key={c.id}><Icon n="lista" /><span className="crece">{fechaHora(c.creado)} · {c.usuario}</span><span className={c.malos ? 'texto-alta negrita' : 'texto-bien negrita'}>{c.malos ? `${c.malos} malo${c.malos > 1 ? 's' : ''}` : 'Todo bien'}</span></li>)}
            </ul>
          </>
        )}
        <p className="linea-numeros">
          <span>{plural(d.resumen.total, 'daño reportado', 'daños reportados')}, {d.resumen.ultimos90} en los últimos 90 días</span>
          {puede('costos') && <span>Costo acumulado {pesos(d.resumen.costo)}</span>}
          {hoja && <span>Fuera de servicio {numero(hoja.resumen.horasFueraServicio, 1)} h en 12 meses{hoja.resumen.ventaPerdida != null && hoja.resumen.ventaPerdida > 0 ? ` (venta perdida estimada ${pesos(hoja.resumen.ventaPerdida)})` : ''}</span>}
          {hoja?.resumen.costoAnio != null && <span>Mantenimiento del año {pesos(hoja.resumen.costoAnio)}</span>}
        </p>
      </div>
    </>
  );
}

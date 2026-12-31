// Historial de una habitación o área: para detectar fallas que se repiten.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { PillMotel } from '../ui/motel.jsx';
import { Enlace } from '../ui/ventana.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Indicador, TarjetaReporte, Vacio, fechaHora, numero, pesos, useAvisos } from '../ui/componentes.jsx';
import { BotonDocumento } from '../ui/documentos.jsx';
import { PillEstadoActivo } from '../ui/activos.jsx';
import { exportarHojasUbicacion } from '../ui/exportar.js';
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

  return (
    <>
      <Cabecera titulo={nombre} marca={<PillMotel id={u.unidadId} nombre={u.unidad} />} sub={u.tipo} volver="/">
        {verHoja && <BotonDocumento ruta={`/api/ubicaciones/hojas/pdf?ids=${u.id}`} modo="descargar" texto="Hoja de vida (PDF)" className="btn solo-escritorio" />}
        <Link to={`/chequeo?ubicacion=${u.id}`} className="btn" title="Lista de chequeo"><Icon n="lista" /><span className="solo-escritorio">Revisar</span></Link>
        <Link to={`/reportar?ubicacion=${u.id}`} className="btn btn-accion"><Icon n="camara" /><span className="solo-escritorio">Reportar aquí</span></Link>
      </Cabecera>
      <div className="contenido">
        {u.fueraDesde && <div className="banda peligro"><Icon n="bloqueo" />Fuera de servicio hace {duracion(ahora - ms(u.fueraDesde))} (desde {fechaHora(u.fueraDesde)})</div>}
        <div className="indicadores">
          <Indicador etiqueta="Daños reportados" valor={d.resumen.total} />
          <Indicador etiqueta="Últimos 90 días" valor={d.resumen.ultimos90} estado={d.resumen.ultimos90 >= 4 ? 'malo' : ''} />
          <Indicador etiqueta="Abiertos ahora" valor={abiertos.length} />
          {puede('costos') && <Indicador etiqueta="Costo acumulado" valor={pesos(d.resumen.costo)} />}
        </div>
        {d.resumen.repetidas.length > 0 && (
          <div className="banda alerta"><Icon n="repetir" />Falla que se repite (90 días): {d.resumen.repetidas.map((x) => `${x.categoria} ×${x.n}`).join(', ')}</div>
        )}
        {hoja && (
          <>
            <div className="indicadores">
              <Indicador etiqueta="Fuera de servicio (12 meses)" valor={`${numero(hoja.resumen.horasFueraServicio, 1)} h`} />
              {hoja.resumen.ventaPerdida != null && <Indicador etiqueta="Venta perdida estimada" valor={pesos(hoja.resumen.ventaPerdida)} />}
              {hoja.resumen.costoAnio != null && <Indicador etiqueta="Costo de mantenimiento del año" valor={pesos(hoja.resumen.costoAnio)} />}
              <Indicador etiqueta="Activos" valor={hoja.resumen.activos} nota={`${hoja.resumen.operativos} operativos · ${hoja.resumen.enReparacion} en reparación`} />
            </div>
            <div className="fila envolver">
              <BotonDocumento ruta={`/api/ubicaciones/hojas/pdf?ids=${u.id}`} modo="descargar" texto="Hoja de vida de la habitación (PDF)" className="btn btn-primario" />
              <BotonDocumento ruta={`/api/ubicaciones/hojas/pdf?ids=${u.id}`} modo="imprimir" texto="Imprimir" />
              <button className="btn" onClick={() => exportarHojasUbicacion([hoja]).catch((e) => avisar(e.message, 'error'))}><Icon n="tabla" />Excel</button>
            </div>
          </>
        )}
        {hoja?.activos.length > 0 ? (
          <section className="panel">
            <div className="panel-cab"><h2>Activos aquí ({hoja.activos.length})</h2></div>
            <div className="tabla-envoltura"><table className="tabla">
              <thead><tr><th>Código</th><th>Nombre</th><th>Marca y modelo</th><th>Estado</th><th>Último mantenimiento</th><th>Próximo</th></tr></thead>
              <tbody>{hoja.activos.map((q) => <tr key={q.id}><td><Enlace to={`/activos/${q.id}`} className="codigo-activo">{q.codigo}</Enlace></td><td>{q.nombre}</td>
                <td>{[q.marca, q.modelo].filter(Boolean).join(' ') || '—'}</td><td><PillEstadoActivo estado={q.estado} /></td>
                <td>{q.ultimoMantenimiento ? formatoFecha(q.ultimoMantenimiento) : '—'}</td><td>{q.proximoMantenimiento ? formatoFecha(q.proximoMantenimiento) : '—'}</td></tr>)}</tbody>
            </table></div>
          </section>
        ) : d.equipos.length > 0 && (
          <section className="panel">
            <div className="panel-cab"><h2>Activos aquí</h2><Link className="btn btn-chico" to={`/activos?ubicacion=${d.ubicacion.id}`}>Ver todos</Link></div>
            <ul className="lista-simple panel-cuerpo">
              {d.equipos.map((q) => (
                <li key={q.id}><Icon n="activo" /><Enlace to={`/activos/${q.id}`} className="crece"><span className="codigo-activo peq">{q.codigo}</span> {q.nombre || q.tipo}</Enlace>
                  <span className="tenue peq">{[q.marca, q.modelo].filter(Boolean).join(' ')}{q.garantia_hasta ? ` · garantía hasta ${formatoFecha(q.garantia_hasta)}` : ''}</span></li>
              ))}
            </ul>
          </section>
        )}
        <h2 className="seccion-titulo">Abiertos</h2>
        {!abiertos.length ? <div className="panel"><Vacio titulo="Sin pendientes abiertos" /></div> : <div className="lista-tarjetas">{abiertos.map((r) => <TarjetaReporte key={r.id} r={r} conMotel={false} />)}</div>}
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
      </div>
    </>
  );
}

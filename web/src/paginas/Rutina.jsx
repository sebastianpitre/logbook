// §7 Ficha de una rutina: su lista, quién la hizo y los daños que se reportaron mientras se hacía.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { BarraAccion } from '../ui/piezas.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Galeria, PillEstado, Vacio, fechaHora } from '../ui/componentes.jsx';
import { DialogoRutina, PillRutina, valorPunto } from '../ui/rutinas.jsx';
import { NombreMotel } from '../ui/motel.jsx';
import { Enlace } from '../ui/ventana.jsx';
import { lugarCorto } from '@logica/unidades.js';
import { formatoFecha } from '@logica/fechas.js';

export default function Rutina() {
  const { id } = useParams();
  const nav = useNavigate();
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [hacer, setHacer] = useState(false);
  const cargar = useCallback(() => api.get(`/api/rutinas/${id}`).then((x) => { setR(x); setError(''); }).catch((e) => setError(e.message)), [id]);
  useEffect(() => { setR(null); cargar(); }, [cargar]);
  useEvento((e) => !e || (e.tipo === 'rutina' && e.id === Number(id)) || e.tipo === 'reporte', cargar);
  if (error) return <><Cabecera titulo="Rutina" volver="/mis-tareas" /><div className="contenido"><div className="panel"><Vacio icono="alerta" titulo="No se pudo abrir" texto={error} accion={<Link className="btn" to="/">Ir al inicio</Link>} /></div></div></>;
  if (!r) return <><Cabecera titulo="Rutina" volver="/mis-tareas" /><Cargando /></>;
  return (
    <>
      <Cabecera titulo={r.codigo} sub={<NombreMotel id={r.unidadId} nombre={r.unidad} />} volver="/mis-tareas" />
      <div className="contenido estrecho">
        <section className="panel panel-cuerpo pila-chica">
          <Enlace to={`/ubicacion/${r.ubicacionId}`} className="lugar-grande">{lugarCorto(r)}<Icon n="der" t={18} /></Enlace>
          <h2>{r.titulo}</h2>
          <div className="fila envolver"><PillRutina estado={r.estado} /><span className="pill"><Icon n="calendario" t={12} />{r.fecha === r.hasta ? formatoFecha(r.fecha) : `${formatoFecha(r.fecha)} a ${formatoFecha(r.hasta)}`}</span>
            {r.responsable && <span className="pill"><Icon n="persona" t={12} />{r.responsable}</span>}</div>
          {r.descripcion && <p className="suave" style={{ whiteSpace: 'pre-wrap' }}>{r.descripcion}</p>}
          {r.estado === 'no_realizada' && <p className="peq tenue">Pasó su día y nadie la cerró. No se acumula: ya está o vendrá la siguiente.</p>}
          {r.reporteOrigen && <p className="peq tenue">Antes era el pendiente <Enlace to={`/pendiente/${r.reporteOrigenId}`}>{r.reporteOrigen}</Enlace>.</p>}
        </section>
        <section className="panel">
          <div className="panel-cab"><h2>Lista de verificación</h2></div>
          <ul className="lista-simple panel-cuerpo">{r.lista.map((p) => <li key={p.clave}><span className="crece">{p.texto}</span><strong className={p.valor === false ? 'texto-alta' : ''}>{valorPunto(p)}</strong></li>)}</ul>
          {r.estado === 'hecha' && <div className="panel-cuerpo pila-chica">
            <p className="peq suave">Hecha el {fechaHora(r.hechaEn)} por {r.hechaPor || '—'}.</p>
            {r.observaciones && <p>{r.observaciones}</p>}
            {r.fotos.length > 0 && <Galeria ids={r.fotos} />}</div>}
        </section>
        {r.danos.length > 0 && (
          <section className="panel"><div className="panel-cab"><h2>Daños reportados en esta rutina</h2></div>
            <ul className="lista-simple panel-cuerpo">{r.danos.map((x) => <li key={x.id}><Enlace to={`/pendiente/${x.id}`} className="crece">{x.titulo} <span className="codigo">{x.codigo}</span></Enlace><PillEstado estado={x.estado} /></li>)}</ul></section>
        )}
        {(r.puedeHacer || (r.puedeReportar && r.estado !== 'no_realizada')) && (
          <BarraAccion>
            {r.puedeReportar && <button className={`btn ${r.puedeHacer ? '' : 'btn-accion'}`} onClick={() => nav(`/reportar?ubicacion=${r.ubicacionId}&rutina=${r.id}${r.equipoId ? `&activo=${r.equipoId}` : ''}`)}><Icon n="camara" />Reportar daño</button>}
            {r.puedeHacer && <button className="btn btn-primario" onClick={() => setHacer(true)}><Icon n="check" />Hacer la rutina</button>}
          </BarraAccion>
        )}
      </div>
      {hacer && <DialogoRutina r={r} onCerrar={() => setHacer(false)} onListo={() => { setHacer(false); cargar(); }} />}
    </>
  );
}

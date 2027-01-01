// La tarjeta de un pendiente, igual en el Tablero, en «Míos» y en la ficha de la habitación: foto, lugar, motel, daño, tiempo y un
// solo botón (o el nombre de quien tiene el trabajo). Solicitud «El Tablero como inicio de mantenimiento», 01/01/2027.
import { useEffect, useState } from 'react';
import { urlFoto } from '../api.js';
import { useApp } from '../estado.jsx';
import Icon from './Icon.jsx';
import { Visor } from './componentes.jsx';
import { Enlace } from './ventana.jsx';
import { Deslizar } from './piezas.jsx';
import { nombreBoton } from './acciones.jsx';
import { PillMotel, estiloMotel } from './motel.jsx';
import { EtiquetaUrgencia, PillDevuelto, Tiempo } from './urgencia.jsx';
import { NOMBRE_ESTADO } from '@logica/constantes.js';
import { lugarCorto } from '@logica/unidades.js';

/** Cuadro con la primera foto del reporte: al tocarla se ve grande, sin abrir el pendiente. Sin foto, el ícono de la categoría. */
export function FotoTarjeta({ r }) {
  const [falla, setFalla] = useState(false);
  const [ver, setVer] = useState(false);
  // Sin señal solo salen las que ya se habían visto; al volver, se piden las que faltaron
  useEffect(() => {
    setFalla(false);
    const otra = () => setFalla(false);
    window.addEventListener('logbook:conectado', otra);
    return () => window.removeEventListener('logbook:conectado', otra);
  }, [r.fotoId]);
  if (!r.fotoId || falla) return <span className="foto-tarjeta" title={r.categoria || undefined}><Icon n={r.categoriaIcono || 'herramienta'} t={28} /></span>;
  return (
    <>
      <button type="button" className="foto-tarjeta" onClick={() => setVer(true)} aria-label={`Ver la foto: ${lugarCorto(r)}, ${r.titulo}`}>
        <img src={urlFoto(r.fotoId, 3)} alt="" width="72" height="72" loading="lazy" decoding="async" onError={() => setFalla(true)} />
      </button>
      {ver && <Visor id={r.fotoId} onCerrar={() => setVer(false)} />}
    </>
  );
}

/** A la derecha del tiempo: el botón que sigue o, si el trabajo lo tiene otra persona, su nombre y en qué va. */
export function BotonONombre({ r, accion = null, onAccion, porEnviar = null, conEstado = false }) {
  if (porEnviar) return <span className="pill por-enviar" title={porEnviar.error || 'Terminado. Se manda solo al volver la señal.'}><Icon n="nube" t={12} />Por enviar</span>;
  if (accion) return <button type="button" className="btn btn-tarjeta" onClick={() => onAccion(accion, r)} aria-label={`${nombreBoton(accion, r)}: ${lugarCorto(r)}, ${r.titulo}`}>{nombreBoton(accion, r)}</button>;
  if (r.estado === 'terminado') return null;
  // «Asignado» y «En espera» ya los dicen el nombre y el tiempo
  const estado = conEstado && !['reportado', 'asignado', 'en_espera'].includes(r.estado) && !(r.devuelto && r.estado === 'reabierto');
  return <span className={`a-cargo ${r.responsable ? '' : 'tenue'}`} title={r.responsable || undefined}>{r.responsable || 'Sin asignar'}{estado && <small>{NOMBRE_ESTADO[r.estado]}</small>}</span>;
}

/**
 * `accion`: la del botón (accionTarjeta). `menu`: el «⋯» de quien asigna. `porEnviar`: el cierre que espera señal.
 * `conUrgencia`: no hace falta donde la lista ya va agrupada por urgencia.
 */
export function TarjetaReporte({ r, nueva = false, serie = null, conMotel = true, conUrgencia = true, accion = null, onAccion = null, menu = null, porEnviar = null }) {
  const { unidad, unidadesActivas } = useApp();
  const u = unidad(r.unidadId) || {};
  const abierto = !['verificado', 'anulado'].includes(r.estado);
  const sigue = porEnviar ? null : accion;
  const tarjeta = (
    <article className={`tarjeta con-motel ${nueva ? 'nueva' : ''} ${menu ? 'con-menu' : ''}`} style={estiloMotel(u.color)}>
      <FotoTarjeta r={r} />
      <div className="tarjeta-cuerpo">
        <div className="linea1">
          <strong className="lugar cortar">{lugarCorto(r)}</strong>
          {conMotel && unidadesActivas.length > 1 && <PillMotel id={r.unidadId} nombre={u.nombre || r.unidad} className="suave" />}
        </div>
        <Enlace to={`/pendiente/${r.id}`} serie={serie} className="titulo" aria-label={`${lugarCorto(r)}: ${r.titulo}`}>{r.titulo}</Enlace>
        <div className="tarjeta-pie">
          <div className="crece">
            <Tiempo r={r} />{r.nComentarios > 0 && <small className="tenue"><Icon n="chat" t={13} /> {r.nComentarios}</small>}
            <div className="linea-datos">
              {conUrgencia && <EtiquetaUrgencia codigo={r.prioridad} />}
              {r.fueraDeServicio && abierto && <span className="pill fuera"><Icon n="bloqueo" t={12} />Fuera de servicio</span>}
              <PillDevuelto r={r} />
            </div>
          </div>
          <BotonONombre r={r} accion={sigue} onAccion={onAccion} porEnviar={porEnviar} conEstado />
        </div>
        {r.estado === 'terminado' && r.revisa && <div className="a-cargo">Espera a {r.revisa}</div>}
      </div>
      {menu}
    </article>
  );
  return sigue ? <Deslizar texto={nombreBoton(sigue, r)} onAccion={() => onAccion(sigue, r)}>{tarjeta}</Deslizar> : tarjeta;
}

// §7 Rutinas: tarjeta de «Rutinas de hoy» y la lista corta para cerrarla.
import { useState } from 'react';
import { api } from '../api.js';
import { useApp, leerLocal, guardarLocal } from '../estado.jsx';
import Icon from './Icon.jsx';
import { CampoFotos, Modal, fotosListas, idsFotos, fechaHora, useAvisos } from './componentes.jsx';
import { PillMotel, estiloMotel, useMotel } from './motel.jsx';
import { Enlace } from './ventana.jsx';
import { NOMBRE_ESTADO_RUTINA, validarCierre } from '@logica/rutinas.js';
import { lugarCorto } from '@logica/unidades.js';

const PILL = { pendiente: 'estado-asignado', hecha: 'estado-terminado', no_realizada: 'estado-reabierto' };
export const PillRutina = ({ estado }) => <span className={`pill ${PILL[estado] || ''}`}>{NOMBRE_ESTADO_RUTINA[estado] || estado}</span>;
export const valorPunto = (p) => (p.tipo === 'foto' ? (p.valor ? 'Con foto' : '—') : p.tipo === 'numero' ? (p.valor == null ? '—' : `${String(p.valor).replace('.', ',')}${p.unidad ? ` ${p.unidad}` : ''}`) : p.valor === true ? 'Bien' : p.valor === false ? 'No quedó bien' : '—');

export function TarjetaRutina({ r, onHacer, conMotel = true }) {
  const u = useMotel()(r.unidadId);
  return (
    <div className="tarjeta-caja">
      <Enlace to={`/rutina/${r.id}`} className={`tarjeta tarjeta-rutina con-motel ${r.estado === 'hecha' ? 'hecha' : ''}`} style={estiloMotel(u.color)}>
        <span className="mini-foto"><Icon n={r.estado === 'hecha' ? 'check' : 'repetir'} t={24} /></span>
        <div className="tarjeta-cuerpo">
          <div className="linea1"><strong className="lugar cortar">{lugarCorto(r)}</strong>{conMotel && <PillMotel id={r.unidadId} nombre={r.unidad} />}</div>
          <div className="titulo">{r.titulo}</div>
          <div className="linea-datos"><span>{r.estado === 'hecha' ? `Hecha ${fechaHora(r.hechaEn).split(' ').slice(-3).join(' ')} · ${r.hechaPor || ''}` : r.responsable || 'Cualquiera del equipo'}</span><span className="codigo">{r.codigo}</span></div>
        </div>
      </Enlace>
      {r.puedeHacer && <div className="tarjeta-acciones"><button className="btn btn-primario btn-grande btn-bloque" onClick={() => onHacer(r)}><Icon n="check" />Hacer</button></div>}
    </div>
  );
}

export function DialogoRutina({ r, onCerrar, onListo }) {
  const { usuario } = useApp();
  const avisar = useAvisos();
  const [v, setV] = useState({});
  const [fotos, setFotos] = useState([]);
  const [obs, setObs] = useState('');
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [enviando, setEnviando] = useState(false);
  const pideFoto = r.lista.some((p) => p.tipo === 'foto');
  const malo = Object.values(v).includes(false);
  const falta = validarCierre(r.lista, v, idsFotos(fotos), obs).error || (usuario.compartido && !nombre.trim() ? 'Escriba su nombre.' : null);
  const guardar = async () => {
    setEnviando(true);
    try {
      if (usuario.compartido) guardarLocal('logbook:nombre-reportante', nombre.trim());
      const x = await api.post(`/api/rutinas/${r.id}/hacer`, { respuestas: v, fotos: idsFotos(fotos), observaciones: obs.trim() || null, ...(usuario.compartido ? { nombre: nombre.trim() } : {}) });
      avisar(`${r.codigo}: rutina hecha.`);
      onListo(x);
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo={r.titulo} descripcion={`${r.unidad} · ${lugarCorto(r)} · ${r.codigo}`} onCerrar={onCerrar} sucio={fotos.length > 0 || Object.keys(v).length > 0}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!!falta || enviando || (fotos.length > 0 && !fotosListas(fotos))} onClick={guardar}><Icon n="check" />{enviando ? 'Guardando…' : 'Rutina hecha'}</button></>}>
      {r.descripcion && <p className="suave" style={{ whiteSpace: 'pre-wrap' }}>{r.descripcion}</p>}
      {r.lista.map((p) => (p.tipo === 'foto' ? null : p.tipo === 'numero' ? (
        <label key={p.clave} className="fila-entre punto-rutina"><strong>{p.texto}</strong>
          <span className="fila"><input className="entrada" inputMode="decimal" style={{ width: 110 }} value={v[p.clave] ?? ''} onChange={(e) => setV({ ...v, [p.clave]: e.target.value })} aria-label={p.texto} />{p.unidad && <span className="tenue">{p.unidad}</span>}</span></label>
      ) : (
        <div key={p.clave} className="fila-entre punto-rutina"><strong>{p.texto}</strong>
          <div className="segmentado" role="radiogroup" aria-label={p.texto}><button aria-pressed={v[p.clave] === true} onClick={() => setV({ ...v, [p.clave]: true })}>Bien</button><button aria-pressed={v[p.clave] === false} onClick={() => setV({ ...v, [p.clave]: false })}>No</button></div></div>
      )))}
      <div><strong className="peq">Foto{pideFoto ? '' : ' (opcional)'}</strong><CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={pideFoto ? 1 : 0} /></div>
      <label className="campo"><span>{malo ? '¿Qué no quedó bien?' : 'Observación (opcional)'}</span><textarea className="entrada" rows={2} maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} /></label>
      {usuario.compartido && <label className="campo"><span>Su nombre</span><input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} /></label>}
      {falta && <p className="tenue peq">{falta}</p>}
    </Modal>
  );
}

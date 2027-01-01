// §3 Terminar un trabajo: foto, qué se hizo, equipo (si el reporte no lo trae), repuestos y un resumen antes de cerrar.
// Es un borrador por pendiente: si se cierra la app, la foto y el texto siguen ahí. Sin señal queda «Por enviar» con la hora real.
import { useEffect, useRef, useState } from 'react';
import { api, esSinConexion } from '../api.js';
import { useApp } from '../estado.jsx';
import Icon from './Icon.jsx';
import { CampoFotos, Galeria, Modal, fechaHora, pesos, useAvisos } from './componentes.jsx';
import { BotonDictar, BotonGuardar, BotonesPaso, FilaResumen, Frases, Progreso, useCapa, vibrar } from './piezas.jsx';
import { CamposCostos, cuerpoCostos, materialesValidos } from './costos.jsx';
import { useBorrador } from './borrador.js';
import { guardarEnCola, listarCola, quitarDeCola } from './cola.js';
import { borrarFotosBorrador, descartarFotos, fotosParaBorrador, fotosParaCola, guardarFotoBorrador, leerFotosBorrador } from './fotosGuardadas.js';
import { iconoClase } from './iconoClase.js';
import { inicioDudoso } from '@logica/flujo.js';
import { clasesDeCategoria, frasesArreglo } from '@logica/frases.js';
import { hoyBogota } from '@logica/fechas.js';
import { cantidadTexto } from '@logica/inventario.js';
import { lugarCorto, tituloAviso } from '@logica/unidades.js';

const VACIO = { texto: '', equipo: null, uso: null, costos: { materiales: [], contratista: '', costoContratista: '', costoManoObra: '' }, verCostos: false, inicio: null, inicioEn: null, horaInicio: '', paso: 'foto' };
const NOMBRE = { foto: 'Foto', hecho: 'Qué se hizo', equipo: 'Equipo', repuestos: 'Repuestos', revise: 'Revise y termine' };
const PasoAtras = ({ onAtras }) => { useCapa(onAtras); return null; };

/** «14:30» de hoy en Bogotá; si todavía no ha llegado esa hora, fue ayer (turnos de noche). */
function horaABogota(h) {
  if (!/^\d{2}:\d{2}$/.test(h)) return null;
  const d = new Date(`${hoyBogota()}T${h}:00-05:00`);
  return d > new Date() ? new Date(d.getTime() - 864e5) : d;
}

export function DialogoTerminar({ reporte, onCerrar, onListo, deshacer }) {
  const { usuario } = useApp();
  const avisar = useAvisos();
  const borrador = useBorrador(`terminar:${reporte.id}`);
  const [guardado] = useState(() => borrador.leer());
  const [d, setD] = useState(() => ({ ...VACIO, ...guardado, fotos: undefined }));
  const [fotos, setFotos] = useState([]);
  const [retomando, setRetomando] = useState(!!guardado?.fotos?.length);
  const [retomado, setRetomado] = useState(!!guardado);
  const [volver, setVolver] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [equipos, setEquipos] = useState([]);
  const [antes, setAntes] = useState(() => (reporte.fotos ? reporte.fotos.filter((f) => f.tipo === 'antes').map((f) => f.id) : reporte.fotoId ? [reporte.fotoId] : []));
  // §6.3 Si inició hace menos de 5 minutos (o nunca), se pregunta a qué hora empezó
  const [dudoso] = useState(() => inicioDudoso(reporte));
  const fin = useRef(false);
  const fijar = (x) => setD((y) => ({ ...y, ...x }));
  const { texto, equipo, uso, costos, verCostos, inicio, horaInicio } = d;
  const inicioEn = d.inicioEn ? new Date(d.inicioEn) : null; // la hora queda fija al elegirla: el borrador se puede retomar más tarde

  useEffect(() => { if (guardado?.fotos?.length) leerFotosBorrador(guardado.fotos).then((l) => { setFotos(l); setRetomando(false); if (!l.length) fijar({ paso: 'foto' }); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!reporte.fotos) api.get(`/api/reportes/${reporte.id}`).then((r) => setAntes(r.fotos.filter((f) => f.tipo === 'antes').map((f) => f.id))).catch(() => {}); }, [reporte]);
  // §3.7 Sin equipo en el reporte: se pregunta a cuál se le hizo, así la hoja de vida queda completa
  useEffect(() => {
    if (reporte.equipoId) return;
    const suyos = clasesDeCategoria(reporte.categoria || '');
    api.get(`/api/activos?ubicacion=${reporte.ubicacionId}`).then((l) => setEquipos(l.filter((a) => a.estado !== 'dado_de_baja').sort((a, b) => suyos.includes(b.claseSigla) - suyos.includes(a.claseSigla)))).catch(() => {});
  }, [reporte]);

  const PASOS = ['foto', 'hecho', ...(equipos.length ? ['equipo'] : []), 'repuestos', 'revise'];
  const i = Math.max(0, PASOS.indexOf(d.paso));
  const paso = PASOS[i];
  const algo = !!(fotos.length || texto.trim() || equipo || uso !== null || inicio !== null || verCostos);
  useEffect(() => { if (!fin.current && !retomando && algo) borrador.guardar({ ...d, fotos: fotosParaBorrador(fotos) }); }, [d, fotos, algo, retomando, borrador]);
  const guardadas = useRef(new Set());
  useEffect(() => { for (const f of fotos) if (f.archivo && !guardadas.current.has(f.clave)) { guardadas.current.add(f.clave); guardarFotoBorrador(f); } }, [fotos]);

  const subiendo = fotos.some((f) => ['procesando', 'subiendo'].includes(f.estado));
  const faltaDe = {
    foto: fotos.length ? null : 'Falta la foto del arreglo.', hecho: texto.trim() ? null : 'Toque una frase o escriba.', equipo: equipo ? null : 'Elija el equipo o «No aplica».',
    repuestos: dudoso && !inicioEn ? 'Diga a qué hora empezó.' : uso === null ? 'Diga si usó repuestos.' : uso && !materialesValidos(costos.materiales).length ? 'Agregue el repuesto que usó.' : null,
  };
  const primero = PASOS.slice(0, -1).find((p) => faltaDe[p]);
  const falta = paso !== 'revise' ? faltaDe[paso] : primero ? faltaDe[primero] : fotos.some((f) => f.estado === 'error') ? 'Una foto no subió: toque Cambiar para verla.' : subiendo ? 'Subiendo la foto…' : null;
  const irA = (p) => fijar({ paso: p });
  const siguiente = () => { setRetomado(false); if (volver) { if (!primero) setVolver(false); irA(primero || 'revise'); } else irA(PASOS[i + 1]); };
  const anterior = () => { if (volver && !primero) { setVolver(false); irA('revise'); } else irA(PASOS[i - 1]); };
  const cambiar = (p) => { setVolver(true); irA(p); };

  const cerrar = () => { if (algo) avisar('Guardado en este equipo: al tocar Terminar sigue donde iba.'); onCerrar(); };
  const empezarDeNuevo = () => { borrador.borrar(); descartarFotos(fotos); setFotos([]); setD(VACIO); setRetomado(false); setVolver(false); };
  /** Lo llenado vuelve a quedar como borrador (al deshacer el cierre). */
  const restaurar = () => { fotos.forEach(guardarFotoBorrador); borrador.guardar({ ...d, paso: 'revise', fotos: fotosParaBorrador(fotos) }); };

  const enviar = async () => {
    if (falta || enviando) return;
    setEnviando(true);
    const elegido = equipos.find((a) => a.id === equipo);
    const cuerpo = {
      nota: texto.trim(), usoRepuestos: uso, ...(elegido ? { equipoId: elegido.id } : equipo === 'ninguno' ? { sinEquipo: true } : {}), ...(inicioEn ? { inicioEn: inicioEn.toISOString() } : {}),
      ...(uso || verCostos ? cuerpoCostos(uso ? costos : { ...costos, materiales: [] }) : {}),
    };
    const limpiar = () => { fin.current = true; borrador.borrar(); borrarFotosBorrador(fotos); };
    try {
      if (!navigator.onLine) throw Object.assign(new Error('sin señal'), { offline: true });
      const ids = [];
      for (const f of fotos) { if (!f.id) f.id = (await api.foto(f)).id; ids.push(f.id); }
      const r = await api.post(`/api/reportes/${reporte.id}/terminar`, { ...cuerpo, fotos: ids });
      limpiar();
      avisar(`${lugarCorto(reporte)}: terminado.${r.revisa ? ` Lo revisa ${r.revisa}.` : ''}`, 'ok', { deshacer: async () => { if (await deshacer(reporte)) restaurar(); } });
      onListo(r);
    } catch (e) {
      if (!e.offline && !esSinConexion(e)) { avisar(e.message, 'error'); setEnviando(false); return; }
      const id = await guardarEnCola({ tipo: 'terminar', url: `/api/reportes/${reporte.id}/terminar`, datos: { ...cuerpo, reporteId: reporte.id, usuarioId: usuario.id, terminadoEn: new Date().toISOString() },
        fotos: fotosParaCola(fotos), etiqueta: `Terminado: ${tituloAviso(reporte)}` });
      limpiar(); vibrar(25);
      avisar(`${lugarCorto(reporte)}: por enviar. Se manda solo al volver la señal.`, 'ok', { deshacer: async () => {
        if (!(await listarCola()).some((x) => x.id === id)) { avisar('Ya se envió.', 'error'); return; }
        await quitarDeCola(id); restaurar(); avisar('Deshecho: al tocar Terminar sigue donde iba.');
      } });
      onCerrar();
    }
  };

  const costoAparte = (Number(costos.costoContratista) || 0) + (Number(costos.costoManoObra) || 0);
  const elegido = equipos.find((a) => a.id === equipo);
  return (
    <Modal titulo={paso === 'revise' ? 'Revise y termine' : 'Terminar trabajo'} descripcion={`${tituloAviso(reporte)} · ${reporte.codigo}`} sinPreguntar onCerrar={cerrar}
      pie={<BotonesPaso onAnterior={i > 0 || (volver && !primero) ? anterior : null}>
        {paso === 'revise' ? <BotonGuardar texto="Terminar" icono="check" textoEnviando="Enviando…" enviando={enviando} falta={falta} onClick={enviar} /> : <BotonGuardar texto={volver ? 'Listo' : 'Siguiente'} falta={falta} onClick={siguiente} />}
      </BotonesPaso>}>
      {i > 0 && <PasoAtras key={paso} onAtras={anterior} />}
      <div className="fila pasos-modal"><Progreso pasos={PASOS.map((p) => [p, NOMBRE[p]])} actual={i} puede={(p) => PASOS.slice(0, PASOS.indexOf(p)).every((x) => !faltaDe[x])} onIr={(p) => { if (p === 'revise') setVolver(false); irA(p); }} /></div>
      {retomado && <div className="banda info"><Icon n="reloj" /><span className="crece">Sigue donde iba.</span><button type="button" className="enlace" onClick={empezarDeNuevo}>Empezar de nuevo</button></div>}

      {paso === 'foto' && <><h3>Foto del trabajo terminado</h3>{!retomando && <CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={1} />}</>}
      {paso === 'hecho' && <>
        <h3>¿Qué se hizo?</h3>
        <Frases lista={frasesArreglo(reporte.categoria)} elegida={texto} onElegir={(f) => fijar({ texto: f })} />
        <textarea className="entrada" rows={3} value={texto} onChange={(e) => fijar({ texto: e.target.value })} maxLength={1000} placeholder="O escríbalo aquí" aria-label="Qué se hizo" />
        <div><BotonDictar onTexto={(t) => setD((x) => ({ ...x, texto: x.texto.trim() ? `${x.texto.trim()} ${t}` : t }))} /></div>
      </>}
      {paso === 'equipo' && <>
        <h3>¿A qué equipo se le hizo?</h3>
        <div className="opciones-activo">{equipos.map((a) => (
          <button key={a.id} type="button" className="opcion-activo" aria-pressed={equipo === a.id} onClick={() => fijar({ equipo: a.id })}>
            {a.fotoId ? <img className="foto-equipo" src={`/api/documentos/${a.fotoId}?m=1`} alt="" loading="lazy" /> : <span className="foto-equipo"><Icon n={iconoClase(a.clase)} t={24} /></span>}
            <span className="crece">{a.clase}<small>{[a.marca, a.modelo].filter(Boolean).join(' ') || a.codigo}</small></span>{equipo === a.id && <Icon n="check" />}
          </button>))}
        <button type="button" className="opcion-activo" aria-pressed={equipo === 'ninguno'} onClick={() => fijar({ equipo: 'ninguno' })}><span className="foto-equipo"><Icon n="anular" t={24} /></span><span className="crece">No aplica<small>No fue a un equipo de la lista</small></span>{equipo === 'ninguno' && <Icon n="check" />}</button></div>
      </>}
      {paso === 'repuestos' && <>
        {dudoso && (
          <div className="campo"><h3>¿A qué hora empezó?</h3>
            <div className="opciones-grandes dos" role="radiogroup" aria-label="¿A qué hora empezó?">
              {[[15, 'Hace 15 min'], [30, 'Hace 30 min'], [60, 'Hace 1 hora'], ['otra', 'Otra hora']].map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={inicio === k} onClick={() => fijar({ inicio: k, horaInicio: '', inicioEn: k === 'otra' ? null : new Date(Date.now() - k * 60000).toISOString() })}>{t}</button>)}
            </div>
            {inicio === 'otra' && <input className="entrada" type="time" value={horaInicio} onChange={(e) => fijar({ horaInicio: e.target.value, inicioEn: horaABogota(e.target.value)?.toISOString() || null })} aria-label="Hora de inicio" />}
            {inicio === 'otra' && inicioEn && <small>Empezó el {fechaHora(inicioEn)}</small>}
          </div>
        )}
        <div className="campo"><h3>¿Se usaron repuestos?</h3>
          <div className="opciones-grandes dos" role="radiogroup" aria-label="¿Se usaron repuestos?">
            <button type="button" role="radio" aria-checked={uso === false} onClick={() => fijar({ uso: false })}>No</button>
            <button type="button" role="radio" aria-checked={uso === true} onClick={() => fijar({ uso: true })}>Sí</button>
          </div></div>
        {uso === true ? <CamposCostos costos={costos} setCostos={(c) => fijar({ costos: c })} reporte={reporte} /> : verCostos ? <CamposCostos costos={costos} setCostos={(c) => fijar({ costos: c })} reporte={reporte} sinMateriales /> : (
          <div><button type="button" className="btn btn-fantasma" style={{ paddingLeft: 0 }} onClick={() => fijar({ verCostos: true })}><Icon n="dinero" />Agregar mano de obra o contratista</button></div>
        )}
      </>}
      {paso === 'revise' && <>
        <div className="antes-despues">
          <div><h3>Antes</h3><Galeria ids={antes} grande vacio="Sin foto inicial" /></div>
          <div><h3 className="fila-entre">Después<button type="button" className="enlace" aria-label="Cambiar la foto" onClick={() => cambiar('foto')}>Cambiar</button></h3><div className="fotos-despues">{fotos.map((f) => <img key={f.clave} src={f.vista} alt="Trabajo terminado" />)}</div></div>
        </div>
        <div className="resumen">
          <FilaResumen etiqueta="Qué se hizo" onCambiar={() => cambiar('hecho')}>{texto}</FilaResumen>
          {equipo && <FilaResumen etiqueta="Equipo" onCambiar={equipos.length ? () => cambiar('equipo') : null}>{elegido ? [elegido.clase, elegido.marca].filter(Boolean).join(' ') : 'No aplica'}</FilaResumen>}
          <FilaResumen etiqueta="Repuestos" onCambiar={() => cambiar('repuestos')}>{uso ? materialesValidos(costos.materiales).map((m) => `${cantidadTexto(m.cantidad)} ${m.descripcion}`).join(', ') : 'No se usaron'}{costoAparte > 0 && <small>Mano de obra y contratista: {pesos(costoAparte)}</small>}</FilaResumen>
          {inicioEn && <FilaResumen etiqueta="Empezó" onCambiar={() => cambiar('repuestos')}>{fechaHora(inicioEn)}</FilaResumen>}
        </div>
      </>}
    </Modal>
  );
}

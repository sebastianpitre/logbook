// §9.9 Recorrido para completar los datos de los equipos («Aladdin: aires por completar»): uno tras otro, por habitación.
// La foto de la placa propone marca, modelo y serie; la persona siempre revisa antes de guardar.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import { NoDisponible } from './Configuracion.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Vacio, useAvisos } from '../ui/componentes.jsx';
import { lugarActivo, subirDocumento } from '../ui/activos.jsx';
import { BarraAccion, BotonGuardar, FilaEnlace, vibrar } from '../ui/piezas.jsx';
import { NombreMotel, TituloMotel } from '../ui/motel.jsx';
import { leerFotoPlaca } from '../ui/placa.js';
import { NOMBRE_CAMPO_BASE } from '@logica/activos.js';
import { compararLugares } from '@logica/orden.js';
import { plural } from '@logica/texto.js';

const FIJOS = ['marca', 'modelo', 'serie'];
const EXTRAS = ['capacidad', 'voltaje', 'refrigerante'];

export default function Completar() {
  const { catalogo, puede } = useApp();
  const avisar = useAvisos();
  const nav = useNavigate();
  const [p] = useSearchParams();
  const unidad = Number(p.get('unidad')) || null, clase = Number(p.get('clase')) || null;
  const [lista, setLista] = useState(null);
  const [ya, setYa] = useState(() => new Set()); // guardados o saltados en este recorrido
  useEffect(() => { api.get('/api/activos?faltantes=1').then(setLista).catch((e) => { setLista([]); avisar(e.message, 'error'); }); }, [avisar]);
  const grupos = useMemo(() => {
    const m = new Map();
    for (const a of lista || []) { const k = `${a.unidadId}-${a.claseId}`; if (!m.has(k)) m.set(k, { unidadId: a.unidadId, claseId: a.claseId, clase: a.clase, n: 0 }); if (!ya.has(a.id)) m.get(k).n += 1; }
    return [...m.values()];
  }, [lista, ya]);
  if (!puede('editarActivos')) return <NoDisponible />;
  if (!lista) return <><Cabecera titulo="Completar datos" volver="/activos" /><Cargando /></>;
  if (!unidad || !clase) {
    return (
      <>
        <Cabecera titulo="Completar datos" sub="Elija por dónde empezar" volver="/activos" />
        <div className="contenido estrecho">
          {!grupos.length ? <div className="panel"><Vacio icono="check" titulo="Todo completo" texto="Los equipos tienen sus datos importantes." /></div>
            : catalogo.unidades.filter((u) => grupos.some((g) => g.unidadId === u.id)).map((u) => (
              <section key={u.id} className="pila-chica"><TituloMotel id={u.id} />
                <div className="panel panel-cuerpo">{grupos.filter((g) => g.unidadId === u.id).map((g) => <FilaEnlace key={g.claseId} icono="activo" titulo={g.clase} nota={`${g.n} por completar`} onClick={() => nav(`/activos/completar?unidad=${u.id}&clase=${g.claseId}`)} />)}</div>
              </section>))}
        </div>
      </>
    );
  }
  const delRecorrido = lista.filter((a) => a.unidadId === unidad && a.claseId === clase)
    .sort((a, b) => compararLugares({ clase: a.ubicacionClase, nombre: a.ubicacion }, { clase: b.ubicacionClase, nombre: b.ubicacion }));
  const actual = delRecorrido.find((a) => !ya.has(a.id));
  const pasar = (id) => { setYa((s) => new Set(s).add(id)); window.scrollTo(0, 0); };
  return (
    <>
      <Cabecera titulo={actual ? `${delRecorrido.indexOf(actual) + 1} de ${delRecorrido.length}` : 'Completar datos'} volver="/activos/completar" sinBuscar
        sub={<><NombreMotel id={unidad} /> · {delRecorrido[0]?.clase || ''} por completar</>} />
      <div className="contenido estrecho">
        {!actual ? <div className="panel"><Vacio icono="check" titulo="Recorrido terminado" texto={delRecorrido.length ? `Pasó por ${plural(delRecorrido.length, 'equipo', 'equipos')}.` : 'Aquí no falta nada.'} accion={<button className="btn btn-primario" onClick={() => nav('/activos/completar', { replace: true })}>Seguir con otro</button>} /></div>
          : <Equipo key={actual.id} a={actual} puedeFoto={puede('documentosActivo')} onGuardado={() => pasar(actual.id)} onSaltar={() => pasar(actual.id)} />}
      </div>
    </>
  );
}

function Equipo({ a, puedeFoto, onGuardado, onSaltar }) {
  const avisar = useAvisos();
  const camara = useRef(null);
  const [d, setD] = useState(() => Object.fromEntries([...FIJOS, ...EXTRAS].map((k) => [k, a[k] || ''])));
  const [foto, setFoto] = useState(null);
  const [leyendo, setLeyendo] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => () => { if (foto) URL.revokeObjectURL(foto.vista); }, [foto]);
  const tomar = async (archivo) => {
    if (!archivo) return;
    setFoto({ archivo, vista: URL.createObjectURL(archivo) });
    setLeyendo('leyendo');
    try {
      const leido = await leerFotoPlaca(archivo);
      // No pisa lo que ya estaba escrito
      setD((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v || leido[k] || ''])));
      setLeyendo(Object.keys(leido).length ? 'listo' : 'nada');
    } catch { setLeyendo('nada'); }
  };
  const falta = a.faltantes || [];
  const [confirmado, setConfirmado] = useState(false);
  const extras = EXTRAS.filter((k) => falta.includes(NOMBRE_CAMPO_BASE[k]) || (d[k] && !a[k]));
  const otros = falta.filter((n) => ![...FIJOS, ...EXTRAS].some((k) => NOMBRE_CAMPO_BASE[k] === n));
  const cambios = Object.fromEntries(Object.entries(d).filter(([k, v]) => v.trim() !== (a[k] || '')).map(([k, v]) => [k, v.trim() || null]));
  if (confirmado) cambios.porConfirmar = null;
  const guardar = async () => {
    setEnviando(true);
    try {
      if (Object.keys(cambios).length) await api.put(`/api/activos/${a.id}`, cambios);
      if (foto && puedeFoto) await subirDocumento(a.id, foto.archivo, 'placa', `Placa ${a.codigo}.jpg`);
      vibrar(); avisar(`${lugarActivo(a)} guardado.`); onGuardado();
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  const campo = (k) => <label key={k} className="campo"><span>{NOMBRE_CAMPO_BASE[k]}</span><input className="entrada" value={d[k]} maxLength={k === 'voltaje' || k === 'refrigerante' ? 40 : 60} autoCapitalize={k === 'marca' ? 'words' : 'characters'} autoComplete="off" onChange={(e) => setD({ ...d, [k]: e.target.value })} /></label>;
  return (
    <>
      <div><p className="lugar-grande">{lugarActivo(a)}</p><p className="suave">{a.nombre} · <span className="codigo-activo">{a.codigo}</span></p></div>
      {foto ? <img className="foto-placa" src={foto.vista} alt="Foto de la placa" /> : null}
      <button className={foto ? 'btn' : 'boton-camara principal-camara'} onClick={() => camara.current.click()}><Icon n="camara" t={foto ? 18 : 30} />{foto ? 'Tomar otra foto' : 'Foto de la placa'}</button>
      <input ref={camara} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { tomar(e.target.files[0]); e.target.value = ''; }} />
      <p className="peq suave" role="status">{leyendo === 'leyendo' ? <><i className="girando" aria-hidden="true" /> Leyendo la placa… mientras tanto puede escribir.</>
        : leyendo === 'listo' ? 'Esto se leyó de la placa. Revíselo antes de guardar.' : leyendo === 'nada' ? 'No se pudo leer. Acérquese, sin brillo, o escríbalo.' : 'La foto llena marca, modelo y serie. También puede escribirlos.'}</p>
      {FIJOS.map(campo)}{extras.map(campo)}
      {a.porConfirmar && <label className="casilla-check"><input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} /><span><strong>Por confirmar:</strong> {a.porConfirmar}. Ya lo revisé y está bien.</span></label>}
      {otros.length > 0 && <p className="peq tenue">También falta: {otros.join(', ')}. Se completa desde su hoja de vida.</p>}
      <BarraAccion>
        <button className="btn" onClick={onSaltar} disabled={enviando}>Saltar</button>
        <BotonGuardar enviando={enviando} falta={!Object.keys(cambios).length && !foto ? 'Tome la foto o escriba un dato' : null} texto="Guardar y seguir" onClick={guardar} />
      </BarraAccion>
    </>
  );
}

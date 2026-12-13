// Reportar un daño en menos de un minuto: ubicación, foto, categoría, título y prioridad. Botones grandes, una mano.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, esSinConexion } from '../api.js';
import { useApp, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoFotos, PillEstado, idsFotos, normalizar, useAvisos } from '../ui/componentes.jsx';
import { guardarEnCola } from '../ui/cola.js';
import { P } from '@logica/permisos.js';
import { PRIORIDAD_FUERA_DE_SERVICIO } from '@logica/constantes.js';

// Títulos frecuentes por categoría (un toque los escribe)
const SUGERENCIAS = {
  'Eléctrico': ['No prende la luz', 'Toma corriente dañado', 'Breaker se dispara', 'Bombillo fundido'],
  'Plomería': ['Gotea la ducha', 'Sanitario tapado', 'Fuga en el lavamanos', 'Sin presión de agua'],
  'Aire acondicionado': ['El aire no enfría', 'El aire gotea', 'Hace ruido', 'Control no funciona'],
  'Jacuzzi o sauna': ['Jacuzzi no prende', 'No calienta el agua', 'Bomba hace ruido', 'Fuga en el jacuzzi'],
  'TV y señal': ['TV sin señal', 'TV no prende', 'Control dañado', 'Sin internet'],
  'Cerrajería': ['Cerradura dañada', 'Puerta no cierra', 'Llave trabada'],
  'Carpintería': ['Puerta descuadrada', 'Mueble roto', 'Cajón dañado'],
  'Pintura': ['Pared manchada', 'Pintura descascarada', 'Retocar pintura'],
  'Mobiliario': ['Cama dañada', 'Silla rota', 'Espejo roto', 'Cortina dañada'],
  'Electrodomésticos y equipos': ['Nevera no enfría', 'Secador dañado', 'Equipo no prende'],
};

export default function Reportar() {
  const { usuario, catalogo, unidadSel, unidadesActivas, prioridad } = useApp();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const avisar = useAvisos();
  const desdeQr = Number(params.get('ubicacion')) || null;
  const activoQr = Number(params.get('activo')) || null;
  const ubQr = desdeQr ? catalogo.ubicaciones.find((u) => u.id === desdeQr && u.activa) : null;

  const unidades = unidadesActivas;
  const [unidadId, setUnidadId] = useState(() => ubQr?.unidadId ?? (unidades.find((u) => u.id === unidadSel)?.id ?? (unidades.length === 1 ? unidades[0].id : null)));
  const [ubicacionId, setUbicacionId] = useState(ubQr?.id ?? null);
  const [buscar, setBuscar] = useState('');
  const [fotos, setFotos] = useState([]);
  const [categoriaId, setCategoriaId] = useState(null);
  const [titulo, setTitulo] = useState(() => String(params.get('titulo') || '').slice(0, 80));
  const [descripcion, setDescripcion] = useState('');
  const [verDescripcion, setVerDescripcion] = useState(false);
  const [prio, setPrio] = useState(null);
  const [fuera, setFuera] = useState(false);
  const [motivoPrioridad, setMotivoPrioridad] = useState('');
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [equipoId, setEquipoId] = useState(null);
  const [equipos, setEquipos] = useState([]);
  const [abiertos, setAbiertos] = useState([]);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => { if (!unidadId && unidades.length === 1) setUnidadId(unidades[0].id); }, [unidades, unidadId]);
  // Desde un código QR: cuando llega el catálogo se elige la ubicación (una sola vez)
  const [qrAplicado, setQrAplicado] = useState(!!ubQr);
  useEffect(() => {
    if (qrAplicado || !desdeQr) return;
    const u = catalogo.ubicaciones.find((x) => x.id === desdeQr && x.activa);
    if (u) { setUnidadId(u.unidadId); setUbicacionId(u.id); setQrAplicado(true); }
  }, [catalogo, desdeQr, qrAplicado]);
  const ubicacion = catalogo.ubicaciones.find((u) => u.id === ubicacionId) || null;
  const lista = useMemo(() => catalogo.ubicaciones.filter((u) => u.activa && u.unidadId === unidadId && (!buscar || normalizar(u.nombre).includes(normalizar(buscar)))), [catalogo, unidadId, buscar]);
  const habitaciones = lista.filter((u) => u.clase === 'habitacion');
  const areas = lista.filter((u) => u.clase === 'area');
  const categorias = catalogo.categorias.filter((c) => c.activa);
  const categoria = categorias.find((c) => c.id === categoriaId);

  // Pendientes abiertos en esa misma ubicación (para no repetir) y sus equipos
  useEffect(() => {
    setAbiertos([]); setEquipos([]); setEquipoId(null);
    if (!ubicacionId || !navigator.onLine) return;
    api.get(`/api/ubicaciones/${ubicacionId}/abiertos`).then(setAbiertos).catch(() => {});
    api.get(`/api/activos?ubicacion=${ubicacionId}`).then((l) => { setEquipos(l); if (activoQr && l.some((x) => x.id === activoQr)) setEquipoId(activoQr); }).catch(() => {});
  }, [ubicacionId, activoQr]);
  useEffect(() => { if (ubicacion?.clase !== 'habitacion') setFuera(false); }, [ubicacion]);

  const elegirUnidad = unidades.length > 1 && P.elegirUnidad(usuario);
  const faltan = [];
  if (!ubicacion) faltan.push('la ubicación');
  if (!fotos.length) faltan.push('una foto');
  if (!categoriaId) faltan.push('la categoría');
  if (titulo.trim().length < 3) faltan.push('el título');
  if (!prio) faltan.push('la prioridad');
  if (usuario.compartido && !nombre.trim()) faltan.push('su nombre');
  // 6.1: fuera de servicio es «Muy urgente»; otra prioridad pide el motivo
  const pideMotivo = fuera && prio && prio !== PRIORIDAD_FUERA_DE_SERVICIO;
  if (pideMotivo && motivoPrioridad.trim().length < 5) faltan.push('por qué no es muy urgente');
  const procesando = fotos.some((f) => ['procesando', 'subiendo'].includes(f.estado));
  const conError = fotos.some((f) => f.estado === 'error');

  const enviar = async () => {
    if (faltan.length || procesando || conError) return;
    setEnviando(true);
    const datos = {
      unidadId, ubicacionId, categoriaId, titulo: titulo.trim(), descripcion: descripcion.trim() || null, prioridad: prio,
      fueraDeServicio: fuera, equipoId: equipoId || null, nombreReportante: usuario.compartido ? nombre.trim() : null,
      motivoPrioridad: pideMotivo ? motivoPrioridad.trim() : null,
    };
    if (usuario.compartido) guardarLocal('logbook:nombre-reportante', nombre.trim());
    const sinSenal = !navigator.onLine || fotos.some((f) => f.estado === 'sin-senal');
    try {
      if (sinSenal) throw Object.assign(new Error('sin señal'), { status: 0, offline: true });
      const r = await api.post('/api/reportes', { ...datos, fotos: idsFotos(fotos) });
      avisar(`Reporte ${r.codigo} enviado.`);
      nav(`/pendiente/${r.id}`, { replace: true });
    } catch (e) {
      if (e.offline || esSinConexion(e)) {
        await guardarEnCola({ datos: { ...datos, capturadoEn: new Date().toISOString() }, fotos: fotos.map((f) => ({ id: f.estado === 'listo' ? f.id : null, archivo: f.archivo, miniatura: f.miniatura })), etiqueta: `${titulo.trim()} · ${ubicacion.nombre}` });
        avisar('Sin señal: el reporte quedó guardado en el celular y se enviará solo al volver la conexión.');
        nav('/', { replace: true });
      } else { avisar(e.message, 'error'); setEnviando(false); }
    }
  };

  const nUnidad = (id) => unidades.find((u) => u.id === id);
  return (
    <>
      <Cabecera titulo="Reportar daño" sub={nUnidad(unidadId)?.nombre} volver="/" />
      <div className="contenido estrecho">
        {elegirUnidad && (
          <div className="chips" role="radiogroup" aria-label="Unidad">
            {unidades.map((u) => <button key={u.id} className="chip" aria-pressed={u.id === unidadId} onClick={() => { setUnidadId(u.id); setUbicacionId(null); }}>{u.nombre}</button>)}
          </div>
        )}

        <section className="paso" aria-labelledby="p1">
          <h2 id="p1"><span className={`n ${ubicacion ? 'listo' : ''}`}>{ubicacion ? <Icon n="check" t={14} /> : 1}</span>¿Dónde?</h2>
          {!unidadId ? <p className="tenue">Elija primero la unidad.</p> : ubicacion ? (
            <div className="fila-entre">
              <div className="fila"><Icon n={ubicacion.clase === 'habitacion' ? 'cama' : 'puerta'} /><strong style={{ fontSize: '1.15rem' }}>{ubicacion.clase === 'habitacion' ? `Habitación ${ubicacion.nombre}` : ubicacion.nombre}</strong>
                {ubicacion.tipo && <span className="tenue peq">{ubicacion.tipo}</span>}</div>
              <button className="btn btn-chico" onClick={() => setUbicacionId(null)}>Cambiar</button>
            </div>
          ) : (
            <div className="pila">
              <input className="entrada" type="search" inputMode="search" placeholder="Buscar habitación o área" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar ubicación" />
              {habitaciones.length > 0 && <div className="rejilla-botones" aria-label="Habitaciones">
                {habitaciones.map((u) => <button key={u.id} onClick={() => setUbicacionId(u.id)} aria-pressed="false" title={u.fueraDeServicio ? 'Fuera de servicio' : u.tipo || ''}>{u.nombre}{u.fueraDeServicio && <span className="marca-fs" />}</button>)}
              </div>}
              {areas.length > 0 && <div className="rejilla-botones" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }} aria-label="Áreas">
                {areas.map((u) => <button key={u.id} className="area" onClick={() => setUbicacionId(u.id)} aria-pressed="false">{u.nombre}</button>)}
              </div>}
              {!lista.length && <p className="tenue">No hay ubicaciones que coincidan.</p>}
            </div>
          )}
          {abiertos.length > 0 && (
            <div className="aviso-duplicado" style={{ marginTop: '.75rem' }}>
              <strong><Icon n="alerta" t={16} style={{ verticalAlign: '-3px' }} /> Ya hay {abiertos.length === 1 ? 'un pendiente abierto' : `${abiertos.length} pendientes abiertos`} aquí.</strong> Revise que no sea el mismo daño:
              <ul style={{ margin: '.35rem 0 0', paddingLeft: '1.1rem' }}>
                {abiertos.slice(0, 5).map((r) => <li key={r.id}><Link to={`/pendiente/${r.id}`}>{r.codigo} · {r.titulo}</Link> <PillEstado estado={r.estado} /></li>)}
              </ul>
            </div>
          )}
        </section>

        <section className="paso" aria-labelledby="p2">
          <h2 id="p2"><span className={`n ${fotos.length ? 'listo' : ''}`}>{fotos.length ? <Icon n="check" t={14} /> : 2}</span>Foto del daño</h2>
          <CampoFotos fotos={fotos} setFotos={setFotos} max={3} min={1} />
        </section>

        <section className="paso" aria-labelledby="p3">
          <h2 id="p3"><span className={`n ${categoriaId ? 'listo' : ''}`}>{categoriaId ? <Icon n="check" t={14} /> : 3}</span>¿Qué se dañó?</h2>
          <div className="categorias" role="radiogroup" aria-label="Categoría">
            {categorias.map((c) => <button key={c.id} role="radio" aria-checked={c.id === categoriaId} aria-pressed={c.id === categoriaId} onClick={() => setCategoriaId(c.id)}><Icon n={c.icono} t={26} />{c.nombre}</button>)}
          </div>
          <label className="campo" style={{ marginTop: '.8rem' }}><span>Título corto</span>
            <input className="entrada" maxLength={80} placeholder="Ej.: Gotea la ducha" value={titulo} onChange={(e) => setTitulo(e.target.value)} enterKeyHint="done" />
          </label>
          {categoria && SUGERENCIAS[categoria.nombre] && (
            <div className="chips" style={{ marginTop: '.45rem' }}>
              {SUGERENCIAS[categoria.nombre].map((s) => <button key={s} className="chip" onClick={() => setTitulo(s)}>{s}</button>)}
            </div>
          )}
          {verDescripcion ? (
            <label className="campo" style={{ marginTop: '.7rem' }}><span>Detalle (opcional)</span>
              <textarea className="entrada" rows={3} maxLength={1000} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Lo que vio, desde cuándo, qué se intentó…" />
            </label>
          ) : <button className="btn btn-fantasma btn-chico" style={{ marginTop: '.5rem' }} onClick={() => setVerDescripcion(true)}><Icon n="mas" t={16} />Agregar detalle</button>}
          {equipos.length > 0 && (
            <label className="campo" style={{ marginTop: '.7rem' }}><span>Activo (opcional)</span>
              <select className="entrada" value={equipoId ?? ''} onChange={(e) => setEquipoId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Ninguno en particular</option>
                {equipos.map((q) => <option key={q.id} value={q.id}>{q.codigo} · {q.nombre}{q.marca ? ` (${q.marca})` : ''}</option>)}
              </select>
            </label>
          )}
        </section>

        <section className="paso" aria-labelledby="p4">
          <h2 id="p4"><span className={`n ${prio ? 'listo' : ''}`}>{prio ? <Icon n="check" t={14} /> : 4}</span>¿Qué tan urgente?</h2>
          <div className="prioridades" role="radiogroup" aria-label="Prioridad">
            {catalogo.prioridades.map((p) => (
              <button key={p.codigo} role="radio" aria-checked={prio === p.codigo} aria-pressed={prio === p.codigo} onClick={() => setPrio(p.codigo)} style={{ '--pc': p.color }}>
                <strong>{p.nombre}</strong><small>{p.uso}</small>
              </button>
            ))}
          </div>
          {ubicacion?.clase === 'habitacion' && P.fueraServicio(usuario) && (
            <label className="interruptor" style={{ marginTop: '.75rem' }}>
              <span><strong>¿Habitación fuera de servicio?</strong><span className="tenue peq" style={{ display: 'block' }}>Queda bloqueada hasta que se verifique el arreglo.</span></span>
              <input type="checkbox" checked={fuera} onChange={(e) => { setFuera(e.target.checked); if (e.target.checked) setPrio(PRIORIDAD_FUERA_DE_SERVICIO); }} />
            </label>
          )}
          {pideMotivo && (
            <label className="campo" style={{ marginTop: '.75rem' }}><span>La habitación queda fuera de servicio: ¿por qué no es «Muy urgente»?</span>
              <textarea className="entrada" rows={2} maxLength={300} value={motivoPrioridad} onChange={(e) => setMotivoPrioridad(e.target.value)} placeholder="Ej.: es la última habitación que se vende; hay otras libres" />
              <small>Sin motivo, se reporta como «Muy urgente».</small>
            </label>
          )}
        </section>

        {usuario.compartido && (
          <section className="paso">
            <label className="campo"><span>¿Quién reporta?</span>
              <input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Su nombre" autoComplete="name" maxLength={80} />
              <small>Cuenta compartida: queda «{nombre.trim() || 'su nombre'} ({usuario.nombre})» en el historial.</small>
            </label>
          </section>
        )}

        <div className="enviar-fijo pila-chica">
          <button className="btn btn-grande btn-bloque" style={{ background: 'var(--alta)', borderColor: 'var(--alta)', color: '#fff', boxShadow: 'var(--sombra-flotante)' }}
            disabled={!!faltan.length || procesando || conError || enviando} onClick={enviar}>
            <Icon n="subir" />{enviando ? 'Enviando…' : procesando ? 'Subiendo fotos…' : 'Enviar reporte'}
          </button>
          {faltan.length > 0 && <p className="tenue mini cortar" style={{ textAlign: 'center' }}>Falta {faltan.join(', ')}.</p>}
          {prio && prioridad(prio) && !faltan.length && <p className="tenue peq" style={{ textAlign: 'center' }}>Tiempo objetivo: {prioridad(prio).horasObjetivo} h</p>}
        </div>
      </div>
    </>
  );
}

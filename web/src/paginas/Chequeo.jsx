// Lista de chequeo de habitación: cada ítem marcado como malo crea un pendiente.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, esSinConexion } from '../api.js';
import { useApp, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoFotos, Cargando, fotosListas, idsFotos, normalizar, useAvisos } from '../ui/componentes.jsx';
import { guardarEnCola } from '../ui/cola.js';

export default function Chequeo() {
  const { catalogo, usuario, unidadesActivas, unidadSel } = useApp();
  const avisar = useAvisos();
  const nav = useNavigate();
  const [p] = useSearchParams();
  const [items, setItems] = useState(null);
  const [unidadId, setUnidadId] = useState(Number(p.get('pendientes')) || unidadSel || unidadesActivas[0]?.id || null);
  const [atrasadas, setAtrasadas] = useState(null);
  const [soloAtrasadas, setSoloAtrasadas] = useState(!!p.get('pendientes'));
  const [ubicacionId, setUbicacionId] = useState(Number(p.get('ubicacion')) || null);
  const [buscar, setBuscar] = useState('');
  const [res, setRes] = useState({});
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(null);
  // Los ítems quedan guardados en el celular para poder hacer la revisión sin señal (11.1.4)
  useEffect(() => {
    api.get('/api/chequeo/items').then((l) => { setItems(l); guardarLocal('logbook:chequeo-items', l); })
      .catch((e) => { const l = leerLocal('logbook:chequeo-items', null); if (l) setItems(l); else avisar(e.message, 'error'); });
  }, [avisar]);
  // 7.5 Chequeo programado: habitaciones que se pasaron del plazo de revisión
  useEffect(() => {
    if (!catalogo.ajustes.chequeoCadaDias || !unidadId) { setAtrasadas(null); return; }
    api.get(`/api/chequeos/pendientes?unidad=${unidadId}`).then((r) => setAtrasadas(new Map(r.filas.map((f) => [f.ubicacionId, f])))).catch(() => setAtrasadas(null));
  }, [unidadId, catalogo.ajustes.chequeoCadaDias, listo]);
  useEffect(() => { if (!unidadId && unidadesActivas.length) setUnidadId(unidadSel || unidadesActivas[0].id); }, [unidadId, unidadesActivas, unidadSel]);
  const ubicacion = catalogo.ubicaciones.find((u) => u.id === ubicacionId);
  const lista = useMemo(() => (items || []).filter((i) => i.activo && (!ubicacion || i.clase === 'ambas' || i.clase === ubicacion.clase)), [items, ubicacion]);
  const habitaciones = catalogo.ubicaciones.filter((u) => u.activa && u.unidadId === unidadId && (!buscar || normalizar(u.nombre).includes(normalizar(buscar))));
  const marcar = (id, cambios) => setRes((r) => ({ ...r, [id]: { estado: 'bien', nota: '', fotos: [], ...r[id], ...cambios } }));
  const malos = lista.filter((i) => res[i.id]?.estado === 'malo');
  const completo = lista.length > 0 && lista.every((i) => res[i.id]?.estado);
  const fotosOk = malos.every((i) => !res[i.id].fotos.length || fotosListas(res[i.id].fotos) || res[i.id].fotos.every((f) => ['listo', 'sin-senal'].includes(f.estado)));

  const guardar = async () => {
    setEnviando(true);
    try {
      if (usuario.compartido) guardarLocal('logbook:nombre-reportante', nombre.trim());
      const r = await api.post('/api/chequeos', {
        ubicacionId, nombre: usuario.compartido ? nombre.trim() : null,
        resultados: lista.map((i) => ({ itemId: i.id, estado: res[i.id].estado, nota: res[i.id].nota?.trim() || null, fotos: res[i.id].estado === 'malo' ? idsFotos(res[i.id].fotos) : [] })),
      });
      setListo(r);
      avisar(r.creados.length ? `Revisión guardada: ${r.creados.length} pendiente${r.creados.length > 1 ? 's' : ''} nuevo${r.creados.length > 1 ? 's' : ''}.` : 'Revisión guardada.');
    } catch (e) {
      if (!esSinConexion(e)) { avisar(e.message, 'error'); return; }
      // Sin señal: queda en el celular con sus fotos y se envía sola cuando vuelva la señal
      const fotos = malos.flatMap((i) => res[i.id].fotos.map((f) => ({ id: f.estado === 'listo' ? f.id : null, archivo: f.archivo, miniatura: f.miniatura, grupo: i.id })));
      await guardarEnCola({ tipo: 'chequeo', url: '/api/chequeos', fotos, etiqueta: `Lista de chequeo · ${ubicacion?.clase === 'habitacion' ? `Hab. ${ubicacion.nombre}` : ubicacion?.nombre || ''}`,
        datos: { ubicacionId, nombre: usuario.compartido ? nombre.trim() : null, capturadoEn: new Date().toISOString(),
          resultados: lista.map((i) => ({ itemId: i.id, estado: res[i.id].estado, nota: res[i.id].nota?.trim() || null, fotos: [] })) } });
      setListo({ creados: [], existentes: [], enCola: true });
      avisar('Sin señal: la revisión quedó guardada en el celular y se envía sola cuando vuelva la señal.');
    } finally { setEnviando(false); }
  };

  if (listo) return (
    <>
      <Cabecera titulo="Lista de chequeo" sub={ubicacion?.nombre} />
      <div className="contenido estrecho">
        <section className="panel panel-cuerpo pila">
          <div className="banda ok"><Icon n="check" />Revisión de {ubicacion.clase === 'habitacion' ? `la habitación ${ubicacion.nombre}` : ubicacion.nombre} guardada.</div>
          {listo.creados.length > 0 && <div><strong>Pendientes creados:</strong><ul>{listo.creados.map((r) => <li key={r.id}><Link to={`/pendiente/${r.id}`} className="codigo">{r.codigo}</Link></li>)}</ul></div>}
          {listo.existentes.length > 0 && <div><strong>Ya estaban reportados:</strong><ul>{listo.existentes.map((r) => <li key={r.id}><Link to={`/pendiente/${r.id}`} className="codigo">{r.codigo}</Link></li>)}</ul></div>}
          {listo.enCola ? <p>Sin señal: la revisión quedó guardada en el celular y se envía sola cuando vuelva la señal.</p> : !listo.creados.length && !listo.existentes.length && <p>Todo quedó bien.</p>}
          <div className="fila envolver">
            <button className="btn btn-primario" onClick={() => { setListo(null); setRes({}); setUbicacionId(null); }}><Icon n="lista" />Revisar otra</button>
            <button className="btn" onClick={() => nav('/')}>Ir al tablero</button>
          </div>
        </section>
      </div>
    </>
  );

  return (
    <>
      <Cabecera titulo="Lista de chequeo" sub={ubicacion ? (ubicacion.clase === 'habitacion' ? `Habitación ${ubicacion.nombre}` : ubicacion.nombre) : 'Elija la habitación'} />
      <div className="contenido estrecho">
        {!ubicacion ? (
          <section className="paso">
            <h2>¿Qué habitación va a revisar?</h2>
            {unidadesActivas.length > 1 && <div className="chips" style={{ marginBottom: '.6rem' }}>{unidadesActivas.map((u) => <button key={u.id} className="chip" aria-pressed={u.id === unidadId} onClick={() => setUnidadId(u.id)}>{u.nombre}</button>)}</div>}
            <input className="entrada" type="search" placeholder="Buscar" value={buscar} onChange={(e) => setBuscar(e.target.value)} style={{ marginBottom: '.6rem' }} aria-label="Buscar ubicación" />
            {atrasadas && (
              <div className={`banda ${atrasadas.size ? 'alerta' : 'ok'}`} style={{ marginBottom: '.6rem' }}>
                <Icon n={atrasadas.size ? 'calendario' : 'check'} />
                <span className="crece">{atrasadas.size ? `${atrasadas.size} ${atrasadas.size === 1 ? 'habitación lleva' : 'habitaciones llevan'} más de ${catalogo.ajustes.chequeoCadaDias} días sin chequeo.` : `Todas las habitaciones están al día (cada ${catalogo.ajustes.chequeoCadaDias} días).`}</span>
                {atrasadas.size > 0 && <button className="btn btn-chico" onClick={() => setSoloAtrasadas(!soloAtrasadas)}>{soloAtrasadas ? 'Ver todas' : 'Ver solo esas'}</button>}
              </div>
            )}
            <div className="rejilla-botones">{habitaciones.filter((u) => u.clase === 'habitacion' && (!soloAtrasadas || !atrasadas || atrasadas.has(u.id))).map((u) => {
              const a = atrasadas?.get(u.id);
              return <button key={u.id} className={a ? 'atrasada' : ''} onClick={() => setUbicacionId(u.id)} title={a ? (a.dias == null ? 'Nunca revisada' : `Última revisión hace ${a.dias} días`) : undefined}>{u.nombre}{a && <span className="mini" style={{ display: 'block', fontWeight: 500 }}>{a.dias == null ? 'sin revisar' : `hace ${a.dias} d`}</span>}</button>;
            })}</div>
            <p className="tenue peq" style={{ marginTop: '.6rem' }}>Áreas:</p>
            <div className="rejilla-botones" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>{habitaciones.filter((u) => u.clase === 'area').map((u) => <button key={u.id} className="area" onClick={() => setUbicacionId(u.id)}>{u.nombre}</button>)}</div>
          </section>
        ) : !items ? <Cargando /> : (
          <>
            <div className="fila-entre">
              <button className="btn btn-chico" onClick={() => { setUbicacionId(null); setRes({}); }}><Icon n="izq" t={15} />Cambiar</button>
              <button className="btn btn-chico" onClick={() => setRes((r) => Object.fromEntries(lista.map((i) => [i.id, r[i.id]?.estado ? r[i.id] : { estado: 'bien', nota: '', fotos: [] }])))}><Icon n="check" t={15} />Marcar el resto como bien</button>
            </div>
            {lista.map((i) => {
              const r = res[i.id] || {};
              return (
                <section key={i.id} className="paso" style={{ borderLeft: `5px solid ${r.estado === 'malo' ? 'var(--alta)' : r.estado === 'bien' ? 'var(--bien)' : 'var(--linea)'}` }}>
                  <div className="fila-entre envolver">
                    <div><strong>{i.nombre}</strong><span className="tenue mini" style={{ display: 'block' }}>{i.categoria}</span></div>
                    <div className="segmentado" role="radiogroup" aria-label={i.nombre}>
                      <button aria-pressed={r.estado === 'bien'} onClick={() => marcar(i.id, { estado: 'bien' })}>Bien</button>
                      <button aria-pressed={r.estado === 'malo'} onClick={() => marcar(i.id, { estado: 'malo' })} style={r.estado === 'malo' ? { background: 'var(--alta)' } : null}>Malo</button>
                      <button aria-pressed={r.estado === 'na'} onClick={() => marcar(i.id, { estado: 'na' })}>No aplica</button>
                    </div>
                  </div>
                  {r.estado === 'malo' && (
                    <div className="pila-chica" style={{ marginTop: '.6rem' }}>
                      <input className="entrada" placeholder="¿Qué tiene? (opcional)" value={r.nota} onChange={(e) => marcar(i.id, { nota: e.target.value })} maxLength={60} />
                      <CampoFotos fotos={r.fotos} setFotos={(f) => setRes((x) => ({ ...x, [i.id]: { ...x[i.id], fotos: typeof f === 'function' ? f(x[i.id].fotos) : f } }))} max={2} min={0} etiqueta="Foto (opcional)" />
                    </div>
                  )}
                </section>
              );
            })}
            {usuario.compartido && <label className="campo paso"><span>Su nombre</span><input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} /></label>}
            <div className="enviar-fijo">
              <button className="btn btn-primario btn-grande btn-bloque" disabled={!completo || enviando || !fotosOk || (usuario.compartido && !nombre.trim())} onClick={guardar}>
                <Icon n="check" />{enviando ? 'Guardando…' : malos.length ? `Guardar y crear ${malos.length} pendiente${malos.length > 1 ? 's' : ''}` : 'Guardar revisión'}
              </button>
              {!completo && <p className="tenue mini" style={{ textAlign: 'center' }}>Marque todos los ítems ({lista.filter((i) => res[i.id]?.estado).length} de {lista.length}).</p>}
            </div>
          </>
        )}
      </div>
    </>
  );
}

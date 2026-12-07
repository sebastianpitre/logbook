// Lista de chequeo de habitación: cada ítem marcado como malo crea un pendiente.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, leerLocal, guardarLocal } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoFotos, Cargando, fotosListas, idsFotos, normalizar, useAvisos } from '../ui/componentes.jsx';

export default function Chequeo() {
  const { catalogo, usuario, unidadesActivas, unidadSel } = useApp();
  const avisar = useAvisos();
  const nav = useNavigate();
  const [p] = useSearchParams();
  const [items, setItems] = useState(null);
  const [unidadId, setUnidadId] = useState(unidadSel || unidadesActivas[0]?.id || null);
  const [ubicacionId, setUbicacionId] = useState(Number(p.get('ubicacion')) || null);
  const [buscar, setBuscar] = useState('');
  const [res, setRes] = useState({});
  const [nombre, setNombre] = useState(() => usuario.persona || leerLocal('logbook:nombre-reportante', ''));
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(null);
  useEffect(() => { api.get('/api/chequeo/items').then(setItems).catch((e) => avisar(e.message, 'error')); }, [avisar]);
  useEffect(() => { if (!unidadId && unidadesActivas.length) setUnidadId(unidadSel || unidadesActivas[0].id); }, [unidadId, unidadesActivas, unidadSel]);
  const ubicacion = catalogo.ubicaciones.find((u) => u.id === ubicacionId);
  const lista = useMemo(() => (items || []).filter((i) => i.activo && (!ubicacion || i.clase === 'ambas' || i.clase === ubicacion.clase)), [items, ubicacion]);
  const habitaciones = catalogo.ubicaciones.filter((u) => u.activa && u.unidadId === unidadId && (!buscar || normalizar(u.nombre).includes(normalizar(buscar))));
  const marcar = (id, cambios) => setRes((r) => ({ ...r, [id]: { estado: 'bien', nota: '', fotos: [], ...r[id], ...cambios } }));
  const malos = lista.filter((i) => res[i.id]?.estado === 'malo');
  const completo = lista.length > 0 && lista.every((i) => res[i.id]?.estado);
  const fotosOk = malos.every((i) => !res[i.id].fotos.length || fotosListas(res[i.id].fotos));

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
    } catch (e) { avisar(e.message, 'error'); } finally { setEnviando(false); }
  };

  if (listo) return (
    <>
      <Cabecera titulo="Lista de chequeo" sub={ubicacion?.nombre} />
      <div className="contenido estrecho">
        <section className="panel panel-cuerpo pila">
          <div className="banda ok"><Icon n="check" />Revisión de {ubicacion.clase === 'habitacion' ? `la habitación ${ubicacion.nombre}` : ubicacion.nombre} guardada.</div>
          {listo.creados.length > 0 && <div><strong>Pendientes creados:</strong><ul>{listo.creados.map((r) => <li key={r.id}><Link to={`/pendiente/${r.id}`} className="codigo">{r.codigo}</Link></li>)}</ul></div>}
          {listo.existentes.length > 0 && <div><strong>Ya estaban reportados:</strong><ul>{listo.existentes.map((r) => <li key={r.id}><Link to={`/pendiente/${r.id}`} className="codigo">{r.codigo}</Link></li>)}</ul></div>}
          {!listo.creados.length && !listo.existentes.length && <p>Todo quedó bien.</p>}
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
            <div className="rejilla-botones">{habitaciones.filter((u) => u.clase === 'habitacion').map((u) => <button key={u.id} onClick={() => setUbicacionId(u.id)}>{u.nombre}</button>)}</div>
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

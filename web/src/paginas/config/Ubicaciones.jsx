// Habitaciones y áreas por unidad. Se pueden agregar varias de una vez (101-120). Se puede borrar una que nunca se usó; si ya tiene historia, se desactiva.
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import Icon from '../../ui/Icon.jsx';
import { ChipsMotel, NombreMotel, TituloMotel } from '../../ui/motel.jsx';
import { Enlace } from '../../ui/ventana.jsx';
import { buscador, textoBusqueda, textoLugar } from '@logica/busqueda.js';
import { plural } from '@logica/texto.js';
import { compararLugares } from '@logica/orden.js';
import { Modal, useAvisos, useConfirmar } from '../../ui/componentes.jsx';

/** «101-110, 201, 203» → ['101', …, '110', '201', '203'] */
export function expandirNombres(texto) {
  const out = [];
  for (const parte of texto.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+)\s*-\s*(\d+)$/.exec(parte);
    if (m && Number(m[2]) >= Number(m[1]) && Number(m[2]) - Number(m[1]) <= 300) for (let i = Number(m[1]); i <= Number(m[2]); i++) out.push(String(i));
    else out.push(parte);
  }
  return out;
}

export default function Ubicaciones() {
  const { catalogo, cargarCatalogo, unidadesActivas, puede } = useApp();
  const avisar = useAvisos();
  const [params] = useSearchParams();
  const [unidadId, setUnidadId] = useState(Number(params.get('unidad')) || unidadesActivas[0]?.id || null);
  const [q, setQ] = useState('');
  // §16.3 «hol 29» encuentra la 29 de Hollywood, esté en el motel que esté
  const hallados = useMemo(() => {
    if (!q.trim()) return null;
    const cumple = buscador(q), un = new Map(catalogo.unidades.map((u) => [u.id, u]));
    return catalogo.ubicaciones.filter((u) => cumple(textoBusqueda(un.get(u.unidadId)?.nombre, un.get(u.unidadId)?.sigla, textoLugar(u.clase, u.nombre), u.tipo))).sort((a, b) => a.unidadId - b.unidadId || compararLugares(a, b));
  }, [q, catalogo]);
  const [lista, setLista] = useState([]);
  const [repetidas, setRepetidas] = useState([]);
  const [agregar, setAgregar] = useState(null);
  const [editar, setEditar] = useState(null);
  const [confirmar, nodoConfirmar] = useConfirmar();
  const cargar = () => unidadId && api.get(`/api/ubicaciones?unidad=${unidadId}`).then(setLista).catch((e) => avisar(e.message, 'error'));
  useEffect(() => { cargar(); }, [unidadId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get('/api/ubicaciones/repetidas').then(setRepetidas).catch(() => {}); }, [lista]);
  const habitaciones = useMemo(() => lista.filter((u) => u.clase === 'habitacion').sort(compararLugares), [lista]);
  const areas = useMemo(() => lista.filter((u) => u.clase === 'area').sort(compararLugares), [lista]);

  const guardarLote = async ({ clase, texto, tipo }) => {
    const nombres = expandirNombres(texto);
    if (!nombres.length) return;
    try {
      const r = await api.post('/api/ubicaciones/lote', { unidadId, clase, nombres, tipo: tipo || null });
      avisar(`${r.creadas} agregada${r.creadas === 1 ? '' : 's'}${r.omitidas ? `, ${r.omitidas} ya existían` : ''}.`);
      setAgregar(null); cargar(); cargarCatalogo();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const guardar = async (u) => {
    try { await api.put(`/api/ubicaciones/${u.id}`, { nombre: u.nombre, tipo: u.tipo || null, activa: u.activa }); setEditar(null); cargar(); cargarCatalogo(); avisar('Guardado.'); }
    catch (e) { avisar(e.message, 'error'); }
  };
  const borrar = async (u) => {
    if (!(await confirmar(`Borrar ${u.clase === 'habitacion' ? 'la habitación' : 'el área'} «${u.nombre}»`, 'Solo se puede borrar si nunca tuvo activos, pendientes ni historial. Esto no se puede deshacer.', 'Borrar'))) return;
    try { await api.del(`/api/ubicaciones/${u.id}`); setEditar(null); cargar(); cargarCatalogo(); avisar('Borrada.'); } catch (e) { avisar(e.message, 'error'); }
  };

  if (!catalogo.unidades.length) return <div className="banda info"><Icon n="info" />Primero cree una unidad en «Unidades».</div>;
  const serie = [...habitaciones, ...areas].map((u) => `/ubicacion/${u.id}`);
  const bloque = (titulo, clase, l) => (
    <section className="panel">
      <div className="panel-cab"><h2>{titulo} <span className="tenue peq">({l.filter((x) => x.activa).length})</span></h2>
        <button className="btn btn-primario btn-chico" onClick={() => setAgregar({ clase, texto: '', tipo: '' })}><Icon n="mas" t={16} />Agregar</button></div>
      <ul className="lista-simple panel-cuerpo">
        {l.map((u) => (
          <li key={u.id} className={u.activa ? '' : 'inactivo'}>
            <Icon n={clase === 'habitacion' ? 'cama' : 'puerta'} />
            <Enlace to={`/ubicacion/${u.id}`} serie={serie} className="crece negrita">{clase === 'habitacion' ? `Hab. ${u.nombre}` : u.nombre}</Enlace>
            {u.tipo && <span className="tenue peq">{u.tipo}</span>}
            {u.fueraDeServicio && <span className="pill fuera">F. S.</span>}
            {!u.activa && <span className="pill">Inactiva</span>}
            <button className="btn btn-chico btn-icono" onClick={() => setEditar({ ...u })} aria-label={`Editar ${u.nombre}`}><Icon n="editar" t={15} /></button>
          </li>
        ))}
        {!l.length && <li className="tenue">Sin {titulo.toLowerCase()} todavía.</li>}
      </ul>
    </section>
  );
  return (
    <>
      {nodoConfirmar}
      <div className="fila envolver">
        <input className="entrada crece" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar: hol 29, lobby…" aria-label="Buscar habitación o área" style={{ minWidth: 180 }} />
        {puede('qr') && <Link to={`/qr?unidad=${unidadId}`} className="btn btn-chico" style={{ marginLeft: 'auto' }}><Icon n="qr" t={16} />Códigos QR</Link>}
      </div>
      {hallados ? (
        <section className="panel"><ul className="lista-simple panel-cuerpo">
          {hallados.map((u, i) => [
            u.unidadId !== hallados[i - 1]?.unidadId && <li key={`m${u.unidadId}`} style={{ display: 'block' }}><TituloMotel id={u.unidadId} /></li>,
            <li key={u.id} className={u.activa ? '' : 'inactivo'}><Icon n={u.clase === 'habitacion' ? 'cama' : 'puerta'} />
              <Enlace to={`/ubicacion/${u.id}`} serie={hallados.map((x) => `/ubicacion/${x.id}`)} className="crece negrita">{u.clase === 'habitacion' ? `Hab. ${u.nombre}` : u.nombre}</Enlace>{u.tipo && <span className="tenue peq">{u.tipo}</span>}</li>,
          ])}
          {!hallados.length && <li className="tenue">Ninguna habitación o área coincide.</li>}
        </ul></section>
      ) : <>
        {repetidas.map((r) => (
          <div key={r.nombres[0].id} className="banda alerta"><Icon n="alerta" />
            <span className="crece"><NombreMotel id={r.unidadId} /> tiene la misma habitación escrita de varias formas: {r.nombres.map((x, i) => <span key={x.id}>{i > 0 && ' y '}<Enlace to={`/ubicacion/${x.id}`}>«{x.nombre}»</Enlace> ({plural(x.activos, 'activo', 'activos')})</span>)}.
              Pase los activos a una sola y desactive la otra.</span></div>
        ))}
        <ChipsMotel valor={unidadId} onCambio={(id) => id && setUnidadId(id)} todas={null} />
        <div className="rejilla-informe">
          {bloque('Habitaciones', 'habitacion', habitaciones)}
          {bloque('Áreas', 'area', areas)}
        </div>
      </>}
      {agregar && (
        <Modal titulo={agregar.clase === 'habitacion' ? 'Agregar habitaciones' : 'Agregar áreas'} onCerrar={() => setAgregar(null)}
          pie={<><button className="btn" onClick={() => setAgregar(null)}>Cancelar</button><button className="btn btn-primario" disabled={!expandirNombres(agregar.texto).length} onClick={() => guardarLote(agregar)}>Agregar {expandirNombres(agregar.texto).length || ''}</button></>}>
          <label className="campo"><span>{agregar.clase === 'habitacion' ? 'Números o nombres' : 'Nombres'}</span>
            <textarea className="entrada" rows={3} value={agregar.texto} onChange={(e) => setAgregar({ ...agregar, texto: e.target.value })}
              placeholder={agregar.clase === 'habitacion' ? '101-120, 201-215, Suite presidencial' : 'Terraza, Bodega'} />
            <small>Separe con comas. Para un rango escriba 101-120.</small></label>
          {agregar.clase === 'habitacion' && (
            <label className="campo"><span>Tipo (opcional)</span>
              <input className="entrada" list="tipos-hab" value={agregar.tipo} onChange={(e) => setAgregar({ ...agregar, tipo: e.target.value })} maxLength={40} />
              <datalist id="tipos-hab">{catalogo.tiposHabitacion.map((t) => <option key={t} value={t} />)}</datalist></label>
          )}
        </Modal>
      )}
      {editar && (
        <Modal titulo={`Editar ${editar.clase === 'habitacion' ? 'habitación' : 'área'}`} onCerrar={() => setEditar(null)}
          pie={<><button className="btn btn-peligro" style={{ marginRight: 'auto' }} onClick={() => borrar(editar)}>Borrar</button><button className="btn" onClick={() => setEditar(null)}>Cancelar</button><button className="btn btn-primario" disabled={!editar.nombre.trim()} onClick={() => guardar(editar)}>Guardar</button></>}>
          <label className="campo"><span>Nombre</span><input className="entrada" value={editar.nombre} onChange={(e) => setEditar({ ...editar, nombre: e.target.value })} maxLength={60} /></label>
          {editar.clase === 'habitacion' && (
            <label className="campo"><span>Tipo</span><input className="entrada" list="tipos-hab2" value={editar.tipo || ''} onChange={(e) => setEditar({ ...editar, tipo: e.target.value })} maxLength={40} />
              <datalist id="tipos-hab2">{catalogo.tiposHabitacion.map((t) => <option key={t} value={t} />)}</datalist></label>
          )}
          <label className="casilla-check"><input type="checkbox" checked={editar.activa} onChange={(e) => setEditar({ ...editar, activa: e.target.checked })} />Activa (si la desactiva, ya no aparece al reportar; su historial se conserva)</label>
        </Modal>
      )}
    </>
  );
}

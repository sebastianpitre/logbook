// Piezas de la hoja de vida de activos: formulario con los campos de cada clase, diálogos (traslado, estado, baja,
// mantenimiento, documentos), etiquetas QR en PDF e importación desde Excel.
import { useEffect, useMemo, useState } from 'react';
import { api, qs } from '../api.js';
import { useApp } from '../estado.jsx';
import Icon from './Icon.jsx';
import { iconoClase } from './iconoClase.js';
import { BotonDocumento } from './documentos.jsx';
import { Modal, normalizar, pesos, useAvisos } from './componentes.jsx';
import { SelectorUbicacion } from './lugares.jsx';
import { useBorrador } from './borrador.js';
import { comprimirFoto } from './fotos.js';
import { crearXlsx, leerXlsx, descargar } from './xlsx.js';
import { unzipSync } from 'fflate';
import { CAMPOS_BASE, camposDeClase, NOMBRE_ESTADO_ACTIVO, NOMBRE_DOCUMENTO, NOMBRE_GRUPO, GRUPOS_ACTIVO, TAMANOS_ETIQUETA, nombreObligatorio } from '@logica/activos.js';
import { hoyBogota } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

export const lugarActivo = (a) => (!a?.ubicacion ? 'Sin ubicación fija' : a.ubicacionClase === 'habitacion' ? `Hab. ${a.ubicacion}` : a.ubicacion);
export function MiniaturaActivo({ a, t = 22 }) {
  return <span className="miniatura">{a.fotoId ? <img src={`/api/documentos/${a.fotoId}?m=1`} alt="" loading="lazy" decoding="async" /> : <Icon n={iconoClase(a.clase)} t={t} />}</span>;
}
export const PillEstadoActivo = ({ estado }) => <span className={`pill act-${estado}`}>{NOMBRE_ESTADO_ACTIVO[estado] || estado}</span>;

/** Texto de un campo propio de la clase (con su unidad). */
export function valorCampoClase(c, v) {
  if (v == null || v === '') return '—';
  if (c.tipo === 'fecha') return String(v).split('-').reverse().join('/');
  return `${v}${c.unidad ? ` ${c.unidad}` : ''}`;
}

const vacioForm = (unidadId) => ({ unidadId, claseId: '', ubicacionId: null, nombre: '', marca: '', modelo: '', serie: '', capacidad: '', voltaje: '', refrigerante: '',
  dimensiones: '', material: '', accesorios: '', proveedorId: null, fechaCompra: '', factura: '', valor: '', garantiaHasta: '', vidaUtilAnos: '', notas: '', porConfirmar: '', datos: {} });

export function FormActivo({ d0, onCerrar, onListo }) {
  const { catalogo, unidadesActivas, puede } = useApp();
  const avisar = useAvisos();
  const [foto, setFoto] = useState(null);
  const inicial = useState(() => ({ ...vacioForm(d0?.unidadId || (unidadesActivas.length === 1 ? unidadesActivas[0].id : '')), ...Object.fromEntries(Object.entries(d0 || {}).map(([k, v]) => [k, v ?? (k === 'datos' ? {} : '')])) }))[0];
  const [d, setD] = useState(inicial);
  // §16.4 Lo escrito queda en borrador mientras no se guarde
  const borrador = useBorrador('activo');
  const [pendiente, setPendiente] = useState(() => (d0?.id ? null : borrador.leer()));
  const cambio = d !== inicial;
  useEffect(() => { if (!d0?.id && cambio) borrador.guardar(d); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const [proveedores, setProveedores] = useState(null);
  const [enviando, setEnviando] = useState(false);
  if (proveedores === null) { setProveedores([]); api.get('/api/proveedores').then((l) => setProveedores(l.filter((p) => p.activo))).catch(() => {}); }
  const clases = catalogo.clasesActivo.filter((c) => c.activa || c.id === d0?.claseId);
  const clase = clases.find((c) => c.id === Number(d.claseId));
  const obligatorio = (k) => clase?.obligatorios?.includes(k);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const setDato = (k, v) => setD((x) => ({ ...x, datos: { ...x.datos, [k]: v } }));
  const etiqueta = (k, t) => <span>{t}{obligatorio(k) && <span className="texto-media" title="Dato importante para esta clase"> *</span>}</span>;
  const campo = (k, extra = {}) => {
    const c = CAMPOS_BASE.find((x) => x.clave === k);
    return <label className="campo">{etiqueta(k, c.nombre)}<input className="entrada" type={c.tipo === 'fecha' ? 'date' : c.tipo === 'numero' ? 'number' : 'text'} inputMode={c.tipo === 'numero' ? 'decimal' : undefined}
      value={d[k] ?? ''} onChange={(e) => set(k, e.target.value)} placeholder={c.ayuda || ''} {...extra} /></label>;
  };
  const ponerFoto = async (archivo) => { if (archivo) try { setFoto(await comprimirFoto(archivo)); } catch (e) { avisar(e.message, 'error'); } };
  const valido = d.nombre.trim().length >= 2 && clase && d.unidadId;
  const guardar = async () => {
    setEnviando(true);
    const t = (v) => (String(v ?? '').trim() || null);
    const n = (v) => (v === '' || v == null ? null : Number(v));
    const cuerpo = { unidadId: Number(d.unidadId), claseId: clase.id, ubicacionId: d.ubicacionId || null, nombre: d.nombre.trim(), marca: t(d.marca), modelo: t(d.modelo), serie: t(d.serie),
      capacidad: t(d.capacidad), voltaje: t(d.voltaje), refrigerante: t(d.refrigerante), dimensiones: t(d.dimensiones), material: t(d.material), accesorios: t(d.accesorios), proveedorId: d.proveedorId || null,
      fechaCompra: t(d.fechaCompra), factura: t(d.factura), valor: n(d.valor), garantiaHasta: t(d.garantiaHasta), vidaUtilAnos: n(d.vidaUtilAnos), notas: t(d.notas), porConfirmar: t(d.porConfirmar),
      datos: Object.fromEntries(Object.entries(d.datos || {}).filter(([, v]) => v !== '' && v != null)) };
    try {
      const r = d0?.id ? await api.put(`/api/activos/${d0.id}`, cuerpo) : await api.post('/api/activos', cuerpo);
      avisar(d0?.id ? 'Hoja de vida guardada.' : `Activo creado: ${r.codigo}.`);
      borrador.borrar();
      // El activo ya quedó: si la foto no sube, se avisa y se puede agregar después
      if (foto) await api.documento(r.id, { archivo: foto.archivo, tipo: 'foto', nombre: `Foto ${r.codigo}.jpg` }).catch((e) => avisar(`El activo quedó, pero la foto no subió: ${e.message}`, 'error'));
      onListo(r);
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  const nombreSugerido = (cl, ubId) => {
    const ub = catalogo.ubicaciones.find((u) => u.id === ubId);
    return cl ? `${cl.nombre}${ub ? ` ${ub.clase === 'habitacion' ? `hab. ${ub.nombre}` : ub.nombre.toLowerCase()}` : ''}` : '';
  };
  const actualizarNombre = (cambios) => setD((x) => {
    const n = { ...x, ...cambios };
    const antes = nombreSugerido(clases.find((c) => c.id === Number(x.claseId)), x.ubicacionId);
    if (!x.nombre || x.nombre === antes) n.nombre = nombreSugerido(clases.find((c) => c.id === Number(n.claseId)), n.ubicacionId);
    return n;
  });
  // §11.4 Primero qué es, dónde está y su foto; después, solo los datos de esa clase. El resto queda en «Más datos».
  const deLaClase = camposDeClase(clase);
  const principales = CAMPOS_BASE.filter((c) => c.clave !== 'proveedorId' && (deLaClase.includes(c.clave) || (d0?.id && c.grupo === 'tecnicos' && inicial[c.clave] !== '')));
  const resto = CAMPOS_BASE.filter((c) => c.clave !== 'proveedorId' && !principales.includes(c));
  const EXTRA = { vidaUtilAnos: { min: 0, max: 100, step: 0.5, placeholder: clase?.vidaUtilAnos ? `${clase.vidaUtilAnos} (de la clase)` : '' }, valor: { min: 0, step: 1000 }, marca: { list: 'marcas-conocidas', maxLength: 60, autoComplete: 'off' } };
  const uno = (c) => <div key={c.clave}>{campo(c.clave, EXTRA[c.clave] || { maxLength: 60 })}</div>;
  const proveedor = (
    <label className="campo">{etiqueta('proveedorId', 'Proveedor')}
      <select className="entrada" value={d.proveedorId ?? ''} onChange={(e) => set('proveedorId', e.target.value ? Number(e.target.value) : null)}>
        <option value="">—</option>{(proveedores || []).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
  );
  const listoInicio = !!clase && !!d.unidadId;
  return (
    <Modal ancho titulo={d0?.id ? `Editar ${d0.codigo}` : d0?.copiaDe ? `Duplicar ${d0.copiaDe}` : 'Nuevo activo'} onCerrar={onCerrar} sucio={cambio || !!foto}
      descripcion={d0?.id ? 'El código interno y el QR no cambian.' : d0?.copiaDe ? 'Quedan los mismos datos, menos el lugar, la serie y las fotos. Recibe un código y un QR nuevos.' : 'El código interno (ej. ALD-AA-0012) se asigna solo al guardar.'}
      nota={d0?.id ? null : 'Lo que escribió queda como borrador en este equipo y puede seguir después.'}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!valido || enviando} onClick={guardar}>{enviando ? 'Guardando…' : 'Guardar'}</button></>}>
      {pendiente && !cambio && (
        <div className="banda info" style={{ flexWrap: 'wrap' }}><Icon n="editar" /><span className="crece">Quedó un activo sin guardar{pendiente.nombre ? `: «${pendiente.nombre}»` : ''}.</span>
          <button className="btn btn-primario" onClick={() => { setD(pendiente); setPendiente(null); }}>Seguir con ese</button><button className="btn" onClick={() => { borrador.borrar(); setPendiente(null); }}>Descartar</button></div>
      )}
      <ListaMarcas />
      <div className="grupo-datos"><h3>{d0?.id ? 'Identificación' : '1. Qué es y dónde está'}</h3>
        <div className="rejilla-campos">
          <label className="campo"><span>Clase</span>
            <select className="entrada" value={d.claseId} onChange={(e) => actualizarNombre({ claseId: Number(e.target.value), datos: {} })}>
              <option value="">Elegir…</option>
              {GRUPOS_ACTIVO.map((g) => <optgroup key={g} label={NOMBRE_GRUPO[g]}>{clases.filter((c) => c.grupo === g).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</optgroup>)}
            </select></label>
          {unidadesActivas.length > 1 && <label className="campo"><span>Motel</span>
            <select className="entrada" value={d.unidadId} onChange={(e) => setD({ ...d, unidadId: Number(e.target.value) || '', ubicacionId: null })} disabled={!!d0?.id}>
              <option value="">Elegir…</option>
              {unidadesActivas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
          <div className="campo"><span>Habitación o área</span><SelectorUbicacion unidadId={d.unidadId || null} libre={!d0?.id} valor={d.ubicacionId} onCambio={(v, u) => actualizarNombre({ ubicacionId: v, ...(u ? { unidadId: u.unidadId } : {}) })} /></div>
          {!d0?.id && puede('documentosActivo') && (
            <div className="campo"><span>Foto</span>
              <label className={`btn boton-foto ${foto ? 'con-foto' : ''}`}>{foto ? <img src={foto.vista} alt="Foto del activo" /> : <Icon n="camara" />}{foto ? 'Cambiar la foto' : 'Tomar o elegir foto'}
                <input type="file" accept="image/*" className="oculto-visual" onChange={(e) => { ponerFoto(e.target.files?.[0]); e.target.value = ''; }} /></label></div>
          )}
        </div>
      </div>
      {!listoInicio ? <p className="tenue">Elija la clase{d.unidadId ? '' : ' y el lugar'} para ver los datos que se piden.</p> : (<>
        <div className="grupo-datos"><h3>{d0?.id ? `Datos de ${clase.nombre.toLowerCase()}` : `2. Datos de ${clase.nombre.toLowerCase()}`}</h3>
          <div className="rejilla-campos campos-clase">
            <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre} onChange={(e) => set('nombre', e.target.value)} maxLength={80} placeholder="Aire hab. 101" /></label>
            {principales.map(uno)}
            {deLaClase.includes('proveedorId') && proveedor}
            {(clase.campos || []).map((c) => (
              <label key={c.clave} className="campo">{etiqueta(`datos.${c.clave}`, `${c.nombre}${c.unidad ? ` (${c.unidad})` : ''}`)}
                {c.tipo === 'lista' ? (
                  <select className="entrada" value={d.datos?.[c.clave] ?? ''} onChange={(e) => setDato(c.clave, e.target.value)}><option value="">—</option>{c.opciones.map((o) => <option key={o}>{o}</option>)}</select>
                ) : <input className="entrada" type={c.tipo === 'fecha' ? 'date' : c.tipo === 'numero' ? 'number' : 'text'} value={d.datos?.[c.clave] ?? ''} onChange={(e) => setDato(c.clave, e.target.value)} />}
              </label>
            ))}
            <label className="campo"><span>Dato por confirmar</span><input className="entrada" value={d.porConfirmar || ''} onChange={(e) => set('porConfirmar', e.target.value)} maxLength={300} placeholder="Ej.: la serie no se lee bien" /></label>
          </div>
          {clase.obligatorios?.length > 0 && <p className="tenue peq">* Datos importantes de esta clase. Si faltan, la hoja de vida lo avisa.</p>}
        </div>
        <details className="mas-datos" open={!!d0?.id && resto.some((c) => c.grupo === 'compra' && inicial[c.clave] !== '')}>
          <summary>Más datos: compra, garantía y notas</summary>
          <div className="rejilla-campos">
            {!deLaClase.includes('proveedorId') && proveedor}{resto.map(uno)}
            <label className="campo"><span>Accesorios</span><input className="entrada" value={d.accesorios || ''} onChange={(e) => set('accesorios', e.target.value)} maxLength={300} placeholder="Control remoto, soporte, base…" /></label>
          </div>
          <label className="campo" style={{ marginTop: 8 }}><span>Notas</span><textarea className="entrada" rows={2} maxLength={1000} value={d.notas} onChange={(e) => set('notas', e.target.value)} /></label>
        </details>
      </>)}
    </Modal>
  );
}

/** §11.6 Marcas ya usadas, para escribirlas siempre igual. Se piden una vez por formulario abierto. */
function ListaMarcas() {
  const [l, setL] = useState([]);
  useEffect(() => { api.get('/api/marcas').then((r) => setL(r.marcas)).catch(() => {}); }, []);
  return <datalist id="marcas-conocidas">{l.map((m) => <option key={m.nombre} value={m.nombre} />)}</datalist>;
}

/** §11.4 Cambiar la marca, la clase o el estado de los activos elegidos. */
export function DialogoLoteActivos({ ids, onCerrar, onListo }) {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [campo, setCampo] = useState('marca');
  const [valor, setValor] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [omitidos, setOmitidos] = useState(null);
  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await api.post('/api/activos/lote', { ids, campo, valor: campo === 'clase' ? Number(valor) : valor.trim() });
      avisar(r.cambiados ? `${plural(r.cambiados, 'activo cambiado', 'activos cambiados')}.` : 'Ya estaban así.');
      if (r.omitidos.length) { setOmitidos(r.omitidos); setEnviando(false); } else onListo();
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  if (omitidos) return <Modal titulo="Estos no se cambiaron" onCerrar={onListo} sinPreguntar pie={<button className="btn btn-primario" onClick={onListo}>Entendido</button>}><ul className="lista-simple">{omitidos.map((x, i) => <li key={i}><span className="crece"><strong>{x.codigo || 'Activo'}</strong> {x.motivo}</span></li>)}</ul></Modal>;
  return (
    <Modal titulo={`Cambiar ${plural(ids.length, 'activo', 'activos')}`} descripcion="Queda anotado en la hoja de vida de cada uno." onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!String(valor).trim() || enviando || ids.length > 500} onClick={enviar}>{enviando ? 'Guardando…' : `Cambiar ${ids.length}`}</button></>}>
      <ListaMarcas />
      <div className="segmentado" role="radiogroup" aria-label="Qué cambiar">{[['marca', 'Marca'], ['clase', 'Clase'], ['estado', 'Estado']].map(([k, t]) => <button key={k} role="radio" aria-checked={campo === k} aria-pressed={campo === k} onClick={() => { setCampo(k); setValor(''); }}>{t}</button>)}</div>
      {campo === 'marca' ? <label className="campo"><span>Marca nueva</span><input className="entrada" list="marcas-conocidas" autoComplete="off" value={valor} maxLength={60} onChange={(e) => setValor(e.target.value)} /></label>
        : campo === 'clase' ? <label className="campo"><span>Clase nueva</span><select className="entrada" value={valor} onChange={(e) => setValor(e.target.value)}><option value="">Elegir…</option>{catalogo.clasesActivo.filter((c) => c.activa).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
          : <label className="campo"><span>Estado nuevo</span><select className="entrada" value={valor} onChange={(e) => setValor(e.target.value)}><option value="">Elegir…</option>{['operativo', 'en_reparacion', 'fuera_de_servicio'].map((e) => <option key={e} value={e}>{NOMBRE_ESTADO_ACTIVO[e]}</option>)}</select></label>}
      {campo === 'clase' && <p className="tenue peq">El código y el QR no cambian. Los datos propios de la clase anterior quedan en el historial.</p>}
      {campo === 'estado' && <p className="tenue peq">La baja se hace uno por uno, porque pide motivo y foto.</p>}
      {ids.length > 500 && <p className="texto-alta">Máximo 500 a la vez: elija menos.</p>}
    </Modal>
  );
}

/** Sube una foto (comprimida) o un PDF como documento del activo. Devuelve { id }. */
export async function subirDocumento(activoId, archivo, tipo, nombre) {
  const esPdf = archivo.type === 'application/pdf' || /\.pdf$/i.test(archivo.name || '');
  if (esPdf) {
    if (archivo.size > 8 * 1024 * 1024) throw new Error('El PDF pesa más de 8 MB.');
    return api.documento(activoId, { archivo, tipo, nombre: nombre || archivo.name });
  }
  const f = await comprimirFoto(archivo);
  return api.documento(activoId, { archivo: f.archivo, tipo, nombre: nombre || (archivo.name || 'foto').replace(/\.[^.]+$/, '') + '.jpg' });
}

export function DialogoDocumento({ activo, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [tipo, setTipo] = useState('foto');
  const [nombre, setNombre] = useState('');
  const [archivo, setArchivo] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    try { await subirDocumento(activo.id, archivo, tipo, nombre.trim() || null); avisar('Documento agregado.'); onListo(); } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo="Agregar documento" descripcion={`${activo.codigo} · ${activo.nombre}`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!archivo || enviando} onClick={enviar}><Icon n="subir" />{enviando ? 'Subiendo…' : 'Agregar'}</button></>}>
      <div className="chips envolver" style={{ flexWrap: 'wrap' }}>
        {['foto', 'placa', 'factura', 'manual', 'certificado', 'ficha', 'otro'].map((t) => <button key={t} className="chip" aria-pressed={tipo === t} onClick={() => setTipo(t)}>{NOMBRE_DOCUMENTO[t]}</button>)}
      </div>
      <label className="campo"><span>Archivo (foto o PDF)</span>
        <input className="entrada" type="file" accept="image/*,application/pdf" onChange={(e) => setArchivo(e.target.files?.[0] || null)} /></label>
      <label className="campo"><span>Nombre (opcional)</span><input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} placeholder="Ej.: Factura de compra 2025" /></label>
      <p className="tenue peq">Las fotos se reducen y se les quita la ubicación GPS. PDF hasta 8 MB.</p>
    </Modal>
  );
}

export function DialogoTraslado({ activo, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [ubicacionId, setUbicacionId] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    try { await api.post(`/api/activos/${activo.id}/traslado`, { ubicacionId, motivo: motivo.trim() || null }); avisar('Traslado registrado.'); onListo(); } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo="Trasladar activo" descripcion={`${activo.codigo} · hoy en ${lugarActivo(activo)}. El QR sigue siendo el mismo.`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!ubicacionId || enviando} onClick={enviar}><Icon n="traslado" />Trasladar</button></>}>
      <div className="campo"><span>¿A dónde?</span><SelectorUbicacion unidadId={activo.unidadId} valor={ubicacionId} onCambio={(v) => setUbicacionId(v)} vacio="Elegir…" excluir={activo.ubicacionId} /></div>
      <label className="campo"><span>Motivo (opcional)</span><input className="entrada" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej.: cambio por uno nuevo" /></label>
    </Modal>
  );
}

export function DialogoEstado({ activo, onCerrar, onListo }) {
  const avisar = useAvisos();
  const reactivar = activo.estado === 'dado_de_baja';
  const [estado, setEstado] = useState(reactivar ? 'operativo' : '');
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    try { await api.post(`/api/activos/${activo.id}/estado`, { estado, motivo: motivo.trim() || null }); avisar('Estado actualizado.'); onListo(); } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo={reactivar ? 'Reactivar activo' : 'Cambiar estado'} descripcion={`${activo.codigo} · hoy: ${NOMBRE_ESTADO_ACTIVO[activo.estado]}`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!estado || enviando || (reactivar && motivo.trim().length < 5)} onClick={enviar}>Guardar</button></>}>
      <div className="chips envolver" style={{ flexWrap: 'wrap' }}>
        {['operativo', 'en_reparacion', 'fuera_de_servicio'].filter((e) => e !== activo.estado).map((e) => <button key={e} className="chip" aria-pressed={estado === e} onClick={() => setEstado(e)}>{NOMBRE_ESTADO_ACTIVO[e]}</button>)}
      </div>
      <label className="campo"><span>{reactivar ? '¿Por qué se reactiva?' : 'Motivo (opcional)'}</span><input className="entrada" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} /></label>
      {!reactivar && <p className="tenue peq">Con un daño abierto ligado al activo, el sistema lo pasa solo a «En reparación» y lo regresa a «Operativo» al cerrarse.</p>}
    </Modal>
  );
}

export function DialogoBaja({ activo, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [motivo, setMotivo] = useState('');
  const [foto, setFoto] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    try {
      const d = await subirDocumento(activo.id, foto, 'baja', `Baja ${activo.codigo}.jpg`);
      await api.post(`/api/activos/${activo.id}/baja`, { motivo: motivo.trim(), documentoId: d.id });
      avisar(`${activo.codigo} quedó dado de baja.`); onListo();
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo="Dar de baja" descripcion={`${activo.codigo} · ${activo.nombre}`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-peligro-solido" disabled={motivo.trim().length < 5 || !foto || enviando} onClick={enviar}>{enviando ? 'Guardando…' : 'Dar de baja'}</button></>}>
      <label className="campo"><span>Motivo</span><textarea className="entrada" rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} placeholder="Ej.: compresor dañado, no conviene repararlo" /></label>
      <label className="campo"><span>Foto del activo (obligatoria)</span><input className="entrada" type="file" accept="image/*" capture="environment" onChange={(e) => setFoto(e.target.files?.[0] || null)} /></label>
      <p className="tenue peq">Deja de salir en el cronograma y en la lista, pero su hoja de vida se conserva.</p>
    </Modal>
  );
}

export function DialogoMantenimiento({ activo, onCerrar, onListo }) {
  const { usuario } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState({ tipo: 'preventivo', descripcion: '', materiales: '', costo: '', ejecutor: '', fecha: hoyBogota() });
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    try {
      await api.post(`/api/activos/${activo.id}/mantenimientos`, { tipo: d.tipo, descripcion: d.descripcion.trim(), materiales: d.materiales.trim() || null, costo: Number(d.costo) || 0,
        ejecutor: d.ejecutor.trim() || null, fecha: d.fecha || null, ...(usuario.compartido ? { nombre: usuario.persona } : {}) });
      avisar('Mantenimiento registrado en la hoja de vida.'); onListo();
    } catch (e) { avisar(e.message, 'error'); setEnviando(false); }
  };
  return (
    <Modal titulo="Registrar mantenimiento" descripcion={`${activo.codigo} · ${activo.nombre}`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={d.descripcion.trim().length < 3 || enviando} onClick={enviar}><Icon n="herramienta" />Registrar</button></>}>
      <div className="segmentado"><button aria-pressed={d.tipo === 'preventivo'} onClick={() => setD({ ...d, tipo: 'preventivo' })}>Preventivo</button><button aria-pressed={d.tipo === 'correctivo'} onClick={() => setD({ ...d, tipo: 'correctivo' })}>Correctivo</button></div>
      <label className="campo"><span>¿Qué se hizo?</span><textarea className="entrada" rows={3} value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} maxLength={1000} placeholder="Ej.: lavado de filtros y limpieza del serpentín" /></label>
      <div className="rejilla-campos">
        <label className="campo"><span>Fecha</span><input className="entrada" type="date" max={hoyBogota()} value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} /></label>
        <label className="campo"><span>Costo</span><input className="entrada" type="number" min="0" inputMode="numeric" value={d.costo} onChange={(e) => setD({ ...d, costo: e.target.value })} placeholder="0" /></label>
        <label className="campo"><span>Materiales (opcional)</span><input className="entrada" value={d.materiales} onChange={(e) => setD({ ...d, materiales: e.target.value })} maxLength={500} /></label>
        <label className="campo"><span>Quién lo hizo (si es externo)</span><input className="entrada" value={d.ejecutor} onChange={(e) => setD({ ...d, ejecutor: e.target.value })} maxLength={120} /></label>
      </div>
    </Modal>
  );
}

/** Etiquetas QR en PDF: por unidad, ubicación o clase; tamaño configurable. */
export function DialogoEtiquetas({ inicial = {}, onCerrar }) {
  const { catalogo, unidadesActivas } = useApp();
  const [f, setF] = useState({ unidad: inicial.unidad || unidadesActivas[0]?.id || '', ubicacion: inicial.ubicacion || null, clase: inicial.clase || '', ids: inicial.ids || '', tam: '5x3', ancho: 5, alto: 3 });
  const tam = TAMANOS_ETIQUETA.find((t) => t.clave === f.tam);
  const ancho = tam ? tam.ancho : Number(f.ancho) || 5, alto = tam ? tam.alto : Number(f.alto) || 3;
  const porHoja = Math.max(1, Math.floor((21.59 - 2 + 0.25) / (ancho + 0.25))) * Math.max(1, Math.floor((27.94 - 2 + 0.25) / (alto + 0.25)));
  const url = `/api/activos/etiquetas.pdf?${qs(f.ids ? { ids: f.ids, ancho, alto } : { unidad: f.unidad, ubicacion: f.ubicacion, clase: f.clase, ancho, alto })}`;
  return (
    <Modal titulo="Etiquetas QR" descripcion="Un PDF en hoja carta para imprimir y pegar en cada activo." onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cerrar</button><BotonDocumento className="btn btn-primario" ruta={url} modo="imprimir" texto="Generar PDF" /></>}>
      {f.ids ? <p className="peq"><strong>{plural(String(f.ids).split(',').length, 'activo elegido', 'activos elegidos')}</strong></p> : (
        <div className="rejilla-campos">
          {unidadesActivas.length > 1 && <label className="campo"><span>Motel</span><select className="entrada" value={f.unidad} onChange={(e) => setF({ ...f, unidad: Number(e.target.value), ubicacion: null })}>
            {unidadesActivas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
          <div className="campo"><span>Habitación o área</span><SelectorUbicacion unidadId={f.unidad} valor={f.ubicacion} onCambio={(v) => setF({ ...f, ubicacion: v })} vacio="Todas" /></div>
          <label className="campo"><span>Clase</span><select className="entrada" value={f.clase} onChange={(e) => setF({ ...f, clase: e.target.value })}><option value="">Todas</option>
            {catalogo.clasesActivo.filter((c) => c.activa).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        </div>
      )}
      <div className="campo"><span>Tamaño de cada etiqueta</span>
        <div className="chips envolver" style={{ flexWrap: 'wrap' }}>
          {TAMANOS_ETIQUETA.map((t) => <button key={t.clave} className="chip" aria-pressed={f.tam === t.clave} onClick={() => setF({ ...f, tam: t.clave })}>{t.nombre}</button>)}
          <button className="chip" aria-pressed={f.tam === 'otro'} onClick={() => setF({ ...f, tam: 'otro' })}>Otro</button>
        </div>
      </div>
      {f.tam === 'otro' && (
        <div className="rejilla-campos">
          <label className="campo"><span>Ancho (cm)</span><input className="entrada" type="number" min="2.5" max="15" step="0.5" value={f.ancho} onChange={(e) => setF({ ...f, ancho: e.target.value })} /></label>
          <label className="campo"><span>Alto (cm)</span><input className="entrada" type="number" min="1.5" max="15" step="0.5" value={f.alto} onChange={(e) => setF({ ...f, alto: e.target.value })} /></label>
        </div>
      )}
      <p className="tenue peq">{porHoja} etiquetas por hoja carta. Para aires y cuartos de máquinas use papel adhesivo resistente a humedad y calor. Imprima al 100 % (sin «ajustar a la página»).</p>
    </Modal>
  );
}

const COLS_PLANTILLA = ['Unidad', 'Clase', 'Ubicación', 'Nombre', 'Marca', 'Modelo', 'Serie', 'Capacidad', 'Voltaje', 'Refrigerante', 'Dimensiones', 'Material',
  'Fecha de compra', 'Valor', 'Factura', 'Proveedor', 'Garantía hasta', 'Vida útil (años)', 'Notas', 'Estado', 'Fotos', 'Fotos de placa'];

const ES_FOTO = /\.(jpe?g|png|heic|heif|webp)$/i;
const base = (ruta) => ruta.split('/').pop();
/** Abre un .zip con el Excel y las fotos: devuelve { libroArchivo, fotos: Map(nombre en minúsculas → Blob) }. */
async function abrirPaquete(archivo) {
  let z;
  try { z = unzipSync(new Uint8Array(await archivo.arrayBuffer()), { filter: (f) => !f.name.startsWith('__MACOSX/') && !base(f.name).startsWith('.') }); }
  catch { throw new Error('El archivo .zip está dañado o no se pudo abrir.'); }
  const nombres = Object.keys(z);
  const xlsx = nombres.find((n) => /\.xlsx$/i.test(n));
  if (!xlsx) throw new Error('El .zip no trae el Excel (.xlsx) con la lista de activos.');
  const fotos = new Map();
  for (const n of nombres) if (ES_FOTO.test(n)) fotos.set(base(n).toLowerCase(), new Blob([z[n]], { type: /\.png$/i.test(n) ? 'image/png' : 'image/jpeg' }));
  return { libroArchivo: new Blob([z[xlsx]]), fotos };
}

/** Carga masiva desde Excel: plantilla, vista previa con errores por fila y confirmación. */
export function ImportarActivos({ onCerrar, onListo }) {
  const { catalogo, unidadesActivas } = useApp();
  const avisar = useAvisos();
  const [filas, setFilas] = useState(null);
  const [vista, setVista] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const plantilla = () => {
    const u = unidadesActivas[0]?.sigla || 'ALD';
    descargar(crearXlsx([
      { nombre: 'Activos', filas: [COLS_PLANTILLA,
        [u, 'Aire acondicionado', '101', 'Aire hab. 101', 'Marca', 'Modelo', 'SERIE-0001', '12.000 BTU', '220 V', 'R-410A', '', '', '2025-03-15', '1650000', 'FV-001', '', '2027-03-15', '10', ''],
        [u, 'Colchón', '101', 'Colchón hab. 101', 'Marca', '', '', '', '', '', '', '', '2025-01-10', '1200000', '', '', '', '8', '']] },
      { nombre: 'Clases', filas: [['Clase', 'Sigla', 'Grupo', 'Datos importantes'], ...catalogo.clasesActivo.filter((c) => c.activa).map((c) => [c.nombre, c.sigla, NOMBRE_GRUPO[c.grupo], c.obligatorios.map((k) => nombreObligatorio(k, c)).join(', ')])] },
      { nombre: 'Ubicaciones', filas: [['Unidad', 'Ubicación'], ...catalogo.ubicaciones.filter((x) => x.activa).map((x) => [catalogo.unidades.find((y) => y.id === x.unidadId)?.sigla, x.nombre])] },
    ]), 'plantilla-activos-logbook.xlsx');
  };
  const [fotos, setFotos] = useState(null);
  const [crearFaltantes, setCrearFaltantes] = useState(true);
  const [actualizar, setActualizar] = useState(true);
  const [progreso, setProgreso] = useState(null);
  const revisar = (f, crear = crearFaltantes, act = actualizar) => api.post('/api/activos/importar', { filas: f, crearFaltantes: crear, actualizar: act });
  const elegir = async (archivo) => {
    if (!archivo) return;
    setOcupado(true); setVista(null); setFotos(null);
    try {
      let libroArchivo = archivo, mapa = null;
      // En el celular el archivo puede llegar sin la extensión .zip (WhatsApp, Drive): se reconoce también por el tipo
      const esZip = /\.zip$/i.test(archivo.name) || /zip/i.test(archivo.type) || !/\.xlsx$/i.test(archivo.name);
      if (esZip) ({ libroArchivo, fotos: mapa } = await abrirPaquete(archivo));
      const libro = await leerXlsx(libroArchivo);
      const hoja = libro.find((h) => normalizar(h.nombre) === 'activos') || libro[0];
      if (!hoja) throw new Error('El archivo no tiene hojas.');
      setFilas(hoja.filas); setFotos(mapa);
      setVista(await revisar(hoja.filas));
    } catch (e) { avisar(e.message, 'error'); } finally { setOcupado(false); }
  };
  const cambiarCrear = async (v) => {
    setCrearFaltantes(v);
    if (!filas) return;
    setOcupado(true);
    try { setVista(await revisar(filas, v)); } catch (e) { avisar(e.message, 'error'); } finally { setOcupado(false); }
  };
  const cambiarActualizar = async (v) => {
    setActualizar(v);
    if (!filas) return;
    setOcupado(true);
    try { setVista(await revisar(filas, crearFaltantes, v)); } catch (e) { avisar(e.message, 'error'); } finally { setOcupado(false); }
  };
  // Fotos que el Excel nombra y no vienen en el .zip (o que se nombran sin enviar el .zip)
  const fotosFaltantes = useMemo(() => {
    if (!vista?.registros) return [];
    const nombradas = vista.registros.flatMap((x) => [...(x.fotos || []), ...(x.placas || [])]);
    return nombradas.filter((n) => !fotos?.has(n.toLowerCase()));
  }, [vista, fotos]);
  const totalFotos = useMemo(() => (vista?.registros || []).reduce((s, x) => s + (x.fotos?.length || 0) + (x.placas?.length || 0), 0) - fotosFaltantes.length, [vista, fotosFaltantes]);
  const confirmar = async () => {
    setOcupado(true);
    try {
      const r = await api.post('/api/activos/importar', { filas, confirmar: true, crearFaltantes, actualizar });
      // Después de crear los activos se suben sus fotos, una por una (se reducen a 1600 px y se les quitan los datos EXIF)
      let subidas = 0, fallidas = 0;
      const tareas = fotos ? r.creados.flatMap((c) => [...(c.fotos || []).map((n) => [c, n, 'foto']), ...(c.placas || []).map((n) => [c, n, 'placa'])])
        .filter(([, n]) => fotos.has(n.toLowerCase())) : [];
      for (const [i, [c, n, tipo]] of tareas.entries()) {
        setProgreso({ hechas: i, total: tareas.length });
        try {
          const blob = fotos.get(n.toLowerCase());
          const { archivo } = await comprimirFoto(new File([blob], n, { type: blob.type }));
          await api.documento(c.id, { archivo, tipo, nombre: tipo === 'placa' ? 'Placa' : 'Foto' });
          subidas++;
        } catch { fallidas++; }
      }
      setProgreso(null);
      const nAct = r.creados.filter((c) => c.actualizado).length, nNue = r.creados.length - nAct;
      avisar(`${[nNue && `Se importaron ${plural(nNue, 'activo', 'activos')}`, nAct && `${nNue ? 'se' : 'Se'} actualizaron ${plural(nAct, 'activo', 'activos')}`].filter(Boolean).join(' y ')}${tareas.length ? ` con ${plural(subidas, 'foto', 'fotos')}` : ''}.${fallidas ? ` ${plural(fallidas, 'foto no se pudo subir', 'fotos no se pudieron subir')}.` : ''}`, fallidas ? 'error' : undefined);
      onListo(r);
    } catch (e) { avisar(e.message, 'error'); setOcupado(false); setProgreso(null); }
  };
  const total = useMemo(() => vista?.registros?.reduce((s, x) => s + (Number(x.valor) || 0), 0) || 0, [vista]);
  return (
    <Modal ancho titulo="Importar activos" descripcion="Excel con una fila por activo, o un .zip con el Excel y sus fotos. Las series no se repiten: las que ya existen se omiten." onCerrar={onCerrar} sinCerrar={!!progreso}
      pie={<><button className="btn" disabled={!!progreso} onClick={onCerrar}>Cerrar</button>{vista && <button className="btn btn-primario" disabled={ocupado || vista.errores.length > 0 || !vista.registros.length} onClick={confirmar}>
        <Icon n="check" />{progreso ? `Subiendo fotos ${progreso.hechas} de ${progreso.total}…` : `${vista.registros.every((x) => x.actualizarId) ? 'Actualizar' : 'Importar'} ${plural(vista.registros.length, 'activo', 'activos')}`}</button>}</>}>
      <div className="fila envolver">
        <button className="btn" onClick={plantilla}><Icon n="descargar" />Descargar plantilla</button>
        <label className="btn btn-primario"><Icon n="subir" />{ocupado ? 'Leyendo…' : 'Elegir archivo'}<input type="file" accept=".xlsx,.zip,application/zip,application/x-zip-compressed,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => elegir(e.target.files?.[0])} /></label>
      </div>
      <p className="tenue peq">Columnas mínimas: Unidad (sigla) y Clase. La ubicación es el número de la habitación o el nombre del área. Fechas en AAAA-MM-DD o DD/MM/AAAA.
        Estado: Operativo, En reparación o Fuera de servicio. Para cargar fotos, ponga el Excel y las fotos en un .zip y escriba en «Fotos» y «Fotos de placa» los nombres de los archivos separados por punto y coma. Para completar activos ya cargados, use el mismo nombre y habitación, o la columna «Código».</p>
      <label className="fila"><input type="checkbox" checked={actualizar} disabled={ocupado} onChange={(e) => cambiarActualizar(e.target.checked)} />Si el activo ya existe (mismo código, o mismo nombre en la misma habitación o área), actualizar sus datos y agregarle las fotos en vez de crear otro</label>
      <label className="fila"><input type="checkbox" checked={crearFaltantes} disabled={ocupado} onChange={(e) => cambiarCrear(e.target.checked)} />Crear las habitaciones, áreas y clases que no existan</label>
      {progreso && <div className="banda alerta" style={{ fontWeight: 400 }}>Subiendo fotos {progreso.hechas} de {progreso.total}. No cierre esta ventana.</div>}
      {vista && (
        <div className="pila">
          <div className="fila envolver">
            <span className="pill estado-terminado">{plural(vista.registros.filter((x) => !x.actualizarId).length, 'activo nuevo', 'activos nuevos')}</span>
            {vista.registros.some((x) => x.actualizarId) && <span className="pill">{plural(vista.registros.filter((x) => x.actualizarId).length, 'para actualizar', 'para actualizar')}</span>}
            {vista.errores.length > 0 && <span className="pill estado-reabierto">{plural(vista.errores.length, 'fila con error', 'filas con error')}</span>}
            {vista.avisos.length > 0 && <span className="pill">{plural(vista.avisos.length, 'aviso', 'avisos')}</span>}
            {total > 0 && <span className="pill">Valor total {pesos(total)}</span>}
            {totalFotos > 0 && <span className="pill">{plural(totalFotos, 'foto', 'fotos')}</span>}
            {fotosFaltantes.length > 0 && <span className="pill estado-reabierto">{plural(fotosFaltantes.length, 'foto no encontrada', 'fotos no encontradas')}</span>}
          </div>
          {fotosFaltantes.length > 0 && <div className="banda alerta" style={{ fontWeight: 400 }}>{fotos ? 'No vienen en el .zip' : 'Para subir fotos elija el .zip, no solo el Excel. Faltan'}: {fotosFaltantes.slice(0, 8).join(', ')}{fotosFaltantes.length > 8 ? '…' : ''}. Los activos se guardan igual, sin esas fotos.</div>}
          {[...vista.errores.map((e) => ({ ...e, error: true })), ...vista.avisos].sort((a, b) => a.fila - b.fila).slice(0, 80).map((e, i) => (
            <div key={i} className={`banda ${e.error ? 'peligro' : 'alerta'}`} style={{ fontWeight: 400 }}><strong>Fila {e.fila}</strong>{e.mensaje}</div>
          ))}
          {vista.registros.length > 0 && (
            <div className="tabla-envoltura"><table className="tabla">
              <thead><tr><th>Fila</th><th>Acción</th><th>Clase</th><th>Nombre</th><th>Ubicación</th><th>Serie</th><th>Marca</th><th>Estado</th><th>Fotos</th></tr></thead>
              <tbody>{vista.registros.slice(0, 60).map((x) => <tr key={x.fila}><td>{x.fila}</td><td>{x.actualizarId ? `Actualiza ${x.codigo}` : 'Nuevo'}</td><td>{x.clase}{x.claseNueva ? ' (nueva)' : ''}</td><td>{x.nombre}</td>
                <td>{catalogo.ubicaciones.find((u) => u.id === x.ubicacionId)?.nombre || (x.ubicacionNueva ? `${x.ubicacionNueva.nombre} (nueva)` : '—')}</td><td>{x.serie || '—'}</td><td>{x.marca || '—'}</td>
                <td>{NOMBRE_ESTADO_ACTIVO[x.estado] || '—'}</td><td>{(x.fotos?.length || 0) + (x.placas?.length || 0) || '—'}</td></tr>)}</tbody>
            </table></div>
          )}
        </div>
      )}
    </Modal>
  );
}

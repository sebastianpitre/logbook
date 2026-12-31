// Formatos (plantillas de registro): el código, la versión y lo que pide cada formato de mantenimiento. Lo usan los planes del cronograma y los PDF.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import { BotonNuevo } from '../../ui/piezas.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, useAvisos } from '../../ui/componentes.jsx';
import { formatoFecha, hoyBogota } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

const FOTOS = { no: 'No pide fotos', opcionales: 'Fotos opcionales', obligatorias: 'Fotos obligatorias (antes y después)' };
const subirVersion = (v) => String((parseInt(v, 10) || 0) + 1).padStart(2, '0');

export default function Formatos() {
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [editar, setEditar] = useState(null);
  const cargar = useCallback(() => api.get('/api/plantillas').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const guardar = async (d) => {
    const cuerpo = { nombre: d.nombre.trim(), codigo: d.codigo.trim(), version: d.version.trim() || '01', fechaVersion: d.fechaVersion || null, claseId: d.claseId ? Number(d.claseId) : null,
      actividades: d.actividades.filter((a) => a.texto.trim()), mediciones: d.mediciones.filter((m) => m.nombre.trim()), campos: d.campos || [], fotos: d.fotos,
      requiereCertificado: d.requiereCertificado, referencia: d.referencia?.trim() || null };
    try {
      if (d.id) await api.put(`/api/plantillas/${d.id}`, { ...cuerpo, activa: d.activa }); else await api.post('/api/plantillas', cuerpo);
      avisar('Formato guardado.'); setEditar(null); cargar();
    } catch (e) { avisar(e.message, 'error'); }
  };
  const nuevo = { nombre: '', codigo: 'FMT-MT-', version: '01', fechaVersion: hoyBogota(), claseId: '', actividades: [{ clave: '', texto: '' }], mediciones: [], campos: [], fotos: 'opcionales', requiereCertificado: false, referencia: '', activa: true };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Formatos de mantenimiento</h2><p>Lo que se registra en cada activo y el encabezado controlado del PDF (código, versión y fecha). Si cambia el contenido, suba la versión.</p></div>
        <BotonNuevo t="Nuevo formato" onClick={() => setEditar(nuevo)} /></div>
      {!lista ? <Cargando /> : (
        <ul className="lista-simple panel-cuerpo">
          {lista.map((p) => (
            <li key={p.id} className={p.activa ? '' : 'inactivo'}>
              <span className="pill codigo-activo">{p.codigo}</span>
              <span className="crece"><strong>{p.nombre}</strong>
                <span className="tenue peq" style={{ display: 'block' }}>Versión {p.version} · {formatoFecha(p.fechaVersion)} · {plural(p.actividades.length, 'actividad', 'actividades')}{p.mediciones.length ? ` · ${plural(p.mediciones.length, 'medición', 'mediciones')}` : ''}{p.requiereCertificado ? ' · pide certificado' : ''}</span></span>
              <button className="btn btn-chico" onClick={() => setEditar({ ...p, claseId: p.claseId ?? '', referencia: p.referencia || '' })}><Icon n="editar" t={15} />Editar</button>
            </li>
          ))}
        </ul>
      )}
      {editar && <FormFormato d0={editar} onCerrar={() => setEditar(null)} onGuardar={guardar} />}
    </section>
  );
}

function FormFormato({ d0, onCerrar, onGuardar }) {
  const { catalogo } = useApp();
  const [d, setD] = useState(d0);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const fila = (k, i, cambios) => set(k, d[k].map((x, j) => (j === i ? { ...x, ...cambios } : x)));
  const quitar = (k, i) => set(k, d[k].filter((_, j) => j !== i));
  const versionSubida = d0.id && d.version !== d0.version;
  const valido = d.nombre.trim().length >= 2 && d.codigo.trim().length >= 2 && d.actividades.some((a) => a.texto.trim());
  return (
    <Modal ancho titulo={d0.id ? `Formato ${d0.codigo}` : 'Nuevo formato'} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!valido} onClick={() => onGuardar(d)}>Guardar</button></>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre} maxLength={80} onChange={(e) => set('nombre', e.target.value)} placeholder="Mantenimiento preventivo de aires" /></label>
        <label className="campo"><span>Código</span><input className="entrada codigo-activo" value={d.codigo} maxLength={30} onChange={(e) => set('codigo', e.target.value.toUpperCase())} /></label>
        <label className="campo"><span>Versión</span>
          <span className="fila"><input className="entrada" value={d.version} maxLength={10} onChange={(e) => set('version', e.target.value)} style={{ maxWidth: 90 }} />
            {d0.id && !versionSubida && <button type="button" className="btn btn-chico" onClick={() => setD({ ...d, version: subirVersion(d.version), fechaVersion: hoyBogota() })}>Subir versión</button>}</span></label>
        <label className="campo"><span>Fecha de la versión</span><input className="entrada" type="date" value={d.fechaVersion || ''} onChange={(e) => set('fechaVersion', e.target.value)} /></label>
        <label className="campo"><span>Clase de activo</span><select className="entrada" value={d.claseId} onChange={(e) => set('claseId', e.target.value)}>
          <option value="">Cualquiera</option>{catalogo.clasesActivo.filter((c) => c.activa !== false).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label className="campo"><span>Fotos</span><select className="entrada" value={d.fotos} onChange={(e) => set('fotos', e.target.value)}>{Object.entries(FOTOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      </div>
      <div className="campo"><span>Actividades (casillas que el técnico marca en cada activo)</span>
        <div className="pila-chica">
          {d.actividades.map((a, i) => (
            <div key={i} className="fila"><input className="entrada crece" value={a.texto} maxLength={150} onChange={(e) => fila('actividades', i, { texto: e.target.value })} placeholder="Limpiar filtros" aria-label={`Actividad ${i + 1}`} />
              <button className="btn btn-icono btn-fantasma" onClick={() => quitar('actividades', i)} aria-label="Quitar actividad"><Icon n="cerrar" t={15} /></button></div>
          ))}
          <button className="btn btn-chico" onClick={() => set('actividades', [...d.actividades, { clave: '', texto: '' }])}><Icon n="mas" t={15} />Agregar actividad</button>
        </div>
      </div>
      <div className="campo"><span>Mediciones (valores que se anotan)</span>
        <div className="pila-chica">
          {d.mediciones.map((m, i) => (
            <div key={i} className="fila envolver">
              <input className="entrada crece" value={m.nombre} maxLength={80} onChange={(e) => fila('mediciones', i, { nombre: e.target.value })} placeholder="Presión de succión" aria-label={`Medición ${i + 1}`} />
              <input className="entrada" value={m.unidad || ''} maxLength={12} onChange={(e) => fila('mediciones', i, { unidad: e.target.value })} placeholder="psi" style={{ maxWidth: 90 }} aria-label="Unidad" />
              <label className="casilla-check peq"><input type="checkbox" checked={!!m.obligatoria} onChange={(e) => fila('mediciones', i, { obligatoria: e.target.checked })} />Obligatoria</label>
              <button className="btn btn-icono btn-fantasma" onClick={() => quitar('mediciones', i)} aria-label="Quitar medición"><Icon n="cerrar" t={15} /></button>
            </div>
          ))}
          <button className="btn btn-chico" onClick={() => set('mediciones', [...d.mediciones, { clave: '', nombre: '', unidad: '', obligatoria: false }])}><Icon n="mas" t={15} />Agregar medición</button>
        </div>
      </div>
      <label className="campo"><span>Norma o referencia (sale en el PDF)</span><input className="entrada" value={d.referencia} maxLength={500} onChange={(e) => set('referencia', e.target.value)} placeholder="Manual del fabricante, NTC…" /></label>
      <label className="casilla-check"><input type="checkbox" checked={d.requiereCertificado} onChange={(e) => set('requiereCertificado', e.target.checked)} />Pide certificado del contratista al terminar</label>
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activa} onChange={(e) => set('activa', e.target.checked)} />Activo (desactivado no se ofrece en planes nuevos)</label>}
      {d0.id && <p className="tenue peq">Los registros ya hechos conservan la versión con la que se hicieron.</p>}
    </Modal>
  );
}

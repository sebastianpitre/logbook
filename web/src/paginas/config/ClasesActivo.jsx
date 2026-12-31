// Clases de activo (gerencia): qué campos pide cada clase y cuáles son importantes. Nada está fijo en el código.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import { BotonNuevo } from '../../ui/piezas.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, useAvisos } from '../../ui/componentes.jsx';
import { CAMPOS_BASE, GRUPOS_ACTIVO, NOMBRE_GRUPO, TIPOS_CAMPO, claveDesdeNombre } from '@logica/activos.js';
import { plural } from '@logica/texto.js';

const NOMBRE_TIPO = { texto: 'Texto', numero: 'Número', fecha: 'Fecha', lista: 'Lista de opciones' };

export default function ClasesActivo() {
  const { cargarCatalogo } = useApp();
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [editar, setEditar] = useState(null);
  const cargar = useCallback(() => api.get('/api/clases-activo').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const guardar = async (d) => {
    const cuerpo = { nombre: d.nombre.trim(), sigla: d.sigla.trim().toUpperCase(), grupo: d.grupo, vidaUtilAnos: d.vidaUtilAnos === '' || d.vidaUtilAnos == null ? null : Number(d.vidaUtilAnos),
      campos: d.campos.map((c) => ({ ...c, opciones: c.tipo === 'lista' ? String(c.opcionesTexto ?? (c.opciones || []).join(', ')).split(',').map((x) => x.trim()).filter(Boolean) : undefined, opcionesTexto: undefined })),
      obligatorios: d.obligatorios };
    try {
      if (d.id) await api.put(`/api/clases-activo/${d.id}`, { ...cuerpo, activa: d.activa }); else await api.post('/api/clases-activo', cuerpo);
      avisar('Clase guardada.'); setEditar(null); cargar(); cargarCatalogo();
    } catch (e) { avisar(e.message, 'error'); }
  };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Clases de activo</h2><p>Cada clase define sus campos propios y los datos importantes que el sistema exige completar. La sigla forma el código (ALD-<strong>AA</strong>-0012).</p></div>
        <BotonNuevo t="Nueva clase" onClick={() => setEditar({ nombre: '', sigla: '', grupo: 'equipos', vidaUtilAnos: '', campos: [], obligatorios: ['marca'], activa: true })} /></div>
      {!lista ? <Cargando /> : GRUPOS_ACTIVO.map((g) => {
        const l = lista.filter((c) => c.grupo === g);
        if (!l.length) return null;
        return (
          <div key={g} className="panel-cuerpo" style={{ borderTop: '1px solid var(--linea)' }}>
            <h3 className="peq tenue" style={{ textTransform: 'uppercase', letterSpacing: '.06em' }}>{NOMBRE_GRUPO[g]}</h3>
            <ul className="lista-simple">
              {l.map((c) => (
                <li key={c.id} className={c.activa ? '' : 'inactivo'}>
                  <span className="pill codigo-activo">{c.sigla}</span>
                  <span className="crece"><strong>{c.nombre}</strong>
                    <span className="tenue peq" style={{ display: 'block' }}>{c.campos.length ? `Campos propios: ${c.campos.map((x) => x.nombre).join(', ')}` : 'Sin campos propios'}{c.vidaUtilAnos ? ` · vida útil ${c.vidaUtilAnos} años` : ''}</span>
                    <span className="tenue mini" style={{ display: 'block' }}>{plural(c.activos || 0, 'activo', 'activos')}</span></span>
                  <button className="btn btn-chico" onClick={() => setEditar({ ...c, vidaUtilAnos: c.vidaUtilAnos ?? '' })}><Icon n="editar" t={15} />Editar</button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {editar && <FormClase d0={editar} onCerrar={() => setEditar(null)} onGuardar={guardar} />}
    </section>
  );
}

function FormClase({ d0, onCerrar, onGuardar }) {
  const [d, setD] = useState({ ...d0, campos: d0.campos.map((c) => ({ ...c, opcionesTexto: (c.opciones || []).join(', ') })) });
  const setCampo = (i, cambios) => setD({ ...d, campos: d.campos.map((c, j) => (j === i ? { ...c, ...cambios } : c)) });
  const quitarCampo = (i) => { const k = `datos.${d.campos[i].clave}`; setD({ ...d, campos: d.campos.filter((_, j) => j !== i), obligatorios: d.obligatorios.filter((x) => x !== k) }); };
  const marcar = (k, si) => setD({ ...d, obligatorios: si ? [...new Set([...d.obligatorios, k])] : d.obligatorios.filter((x) => x !== k) });
  const valido = d.nombre.trim().length >= 2 && /^[A-Za-z0-9]{2,4}$/.test(d.sigla.trim()) && d.campos.every((c) => c.nombre.trim() && (c.tipo !== 'lista' || c.opcionesTexto.trim()));
  return (
    <Modal ancho titulo={d0.id ? `Clase: ${d0.nombre}` : 'Nueva clase'} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!valido} onClick={() => onGuardar(d)}>Guardar</button></>}>
      <div className="rejilla-campos">
        <label className="campo"><span>Nombre</span><input className="entrada" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} maxLength={60} placeholder="Aire acondicionado" /></label>
        <label className="campo"><span>Sigla (2 a 4)</span><input className="entrada codigo-activo" value={d.sigla} onChange={(e) => setD({ ...d, sigla: e.target.value.toUpperCase() })} maxLength={4} placeholder="AA" />
          {d0.id && <small>Cambiarla solo afecta los activos nuevos.</small>}</label>
        <label className="campo"><span>Grupo</span><select className="entrada" value={d.grupo} onChange={(e) => setD({ ...d, grupo: e.target.value })}>{GRUPOS_ACTIVO.map((g) => <option key={g} value={g}>{NOMBRE_GRUPO[g]}</option>)}</select></label>
        <label className="campo"><span>Vida útil (años)</span><input className="entrada" type="number" min="0" max="100" step="0.5" value={d.vidaUtilAnos} onChange={(e) => setD({ ...d, vidaUtilAnos: e.target.value })} /></label>
      </div>
      <div className="campo"><span>Campos propios de la clase</span>
        <div className="pila-chica">
          {d.campos.map((c, i) => (
            <div key={i} className="campos-clase">
              <div className="rejilla-campos">
                <label className="campo"><span>Nombre del campo</span><input className="entrada" value={c.nombre} onChange={(e) => setCampo(i, { nombre: e.target.value, clave: c.clave && d0.campos.some((x) => x.clave === c.clave) ? c.clave : claveDesdeNombre(e.target.value) })} maxLength={60} /></label>
                <label className="campo"><span>Tipo</span><select className="entrada" value={c.tipo} onChange={(e) => setCampo(i, { tipo: e.target.value })}>{TIPOS_CAMPO.map((t) => <option key={t} value={t}>{NOMBRE_TIPO[t]}</option>)}</select></label>
                {c.tipo === 'numero' && <label className="campo"><span>Unidad</span><input className="entrada" value={c.unidad || ''} onChange={(e) => setCampo(i, { unidad: e.target.value })} maxLength={12} placeholder="L, psi, HP" /></label>}
              </div>
              {c.tipo === 'lista' && <label className="campo"><span>Opciones (separadas por coma)</span><input className="entrada" value={c.opcionesTexto || ''} onChange={(e) => setCampo(i, { opcionesTexto: e.target.value })} placeholder="Sencillo, Doble, Queen, King" /></label>}
              <div className="fila-entre">
                <label className="casilla-check peq"><input type="checkbox" checked={d.obligatorios.includes(`datos.${c.clave}`)} onChange={(e) => marcar(`datos.${c.clave}`, e.target.checked)} />Dato importante</label>
                <button className="btn btn-chico btn-fantasma" onClick={() => quitarCampo(i)}><Icon n="cerrar" t={14} />Quitar</button>
              </div>
            </div>
          ))}
          <button className="btn btn-chico" onClick={() => setD({ ...d, campos: [...d.campos, { clave: '', nombre: '', tipo: 'texto', opcionesTexto: '' }] })}><Icon n="mas" t={15} />Agregar campo</button>
        </div>
      </div>
      <div className="campo"><span>Datos importantes comunes (si faltan, la hoja de vida avisa)</span>
        <div className="fila envolver">{CAMPOS_BASE.map((c) => <label key={c.clave} className="casilla-check peq"><input type="checkbox" checked={d.obligatorios.includes(c.clave)} onChange={(e) => marcar(c.clave, e.target.checked)} />{c.nombre}</label>)}</div>
      </div>
      {d0.id && <label className="casilla-check"><input type="checkbox" checked={d.activa} onChange={(e) => setD({ ...d, activa: e.target.checked })} />Activa (desactivada no se usa para activos nuevos)</label>}
    </Modal>
  );
}

// Clases de activo (gerencia): qué campos pide cada clase y cuáles son importantes. Nada está fijo en el código.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import { BotonNuevo, MenuPuntos } from '../../ui/piezas.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, Modal, useAvisos, useConfirmar } from '../../ui/componentes.jsx';
import { CAMPOS_BASE, GRUPOS_ACTIVO, NOMBRE_GRUPO, TIPOS_CAMPO, claveDesdeNombre } from '@logica/activos.js';
import { plural } from '@logica/texto.js';

const NOMBRE_TIPO = { texto: 'Texto', numero: 'Número', fecha: 'Fecha', lista: 'Lista de opciones' };

export default function ClasesActivo() {
  const { cargarCatalogo } = useApp();
  const avisar = useAvisos();
  const [lista, setLista] = useState(null);
  const [editar, setEditar] = useState(null);
  const [unir, setUnir] = useState(null);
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
        const l = lista.filter((c) => c.grupo === g).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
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
                  <MenuPuntos className="btn btn-icono btn-fantasma" titulo={`Opciones de ${c.nombre}`} opciones={[{ t: 'Editar', i: 'editar', onClick: () => setEditar({ ...c, vidaUtilAnos: c.vidaUtilAnos ?? '' }) },
                    c.activa && { t: 'Unir con otra clase', i: 'traslado', onClick: () => setUnir(c) }]} />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <Marcas />
      {unir && <UnirClase clase={unir} lista={lista} onCerrar={() => setUnir(null)} onListo={() => { setUnir(null); cargar(); cargarCatalogo(); }} />}
      {editar && <FormClase d0={editar} onCerrar={() => setEditar(null)} onGuardar={guardar} />}
    </section>
  );
}

/** §11.5 Dos clases que son lo mismo: los activos pasan a la que queda y la otra se desactiva. */
function UnirClase({ clase, lista, onCerrar, onListo }) {
  const avisar = useAvisos();
  const [con, setCon] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const otras = lista.filter((c) => c.activa && c.id !== clase.id).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const destino = otras.find((c) => c.id === Number(con));
  const unir = async () => {
    setOcupado(true);
    try { await api.post(`/api/clases-activo/${clase.id}/unir`, { con: destino.id }); avisar(`«${clase.nombre}» quedó unida con «${destino.nombre}».`); onListo(); } catch (e) { avisar(e.message, 'error'); setOcupado(false); }
  };
  return (
    <Modal titulo={`Unir «${clase.nombre}» con otra clase`} onCerrar={onCerrar}
      pie={<><button className="btn" onClick={onCerrar}>Cancelar</button><button className="btn btn-primario" disabled={!destino || ocupado} onClick={unir}>Unir</button></>}>
      <label className="campo"><span>Clase que queda</span>
        <select className="entrada" value={con} onChange={(e) => setCon(e.target.value)}><option value="">Elija la clase</option>{otras.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.sigla}) · {plural(c.activos || 0, 'activo', 'activos')}</option>)}</select></label>
      {destino && <p className="peq suave">{plural(clase.activos || 0, 'activo pasa', 'activos pasan')} a «{destino.nombre}» con su historia y sus datos. Conservan el código que ya tienen pegado. «{clase.nombre}» queda desactivada.</p>}
    </Modal>
  );
}

/** §11.6 Marcas: una sola forma de escribir cada una. Muestra primero las que se parecen. */
function Marcas() {
  const avisar = useAvisos();
  const [confirmar, nodo] = useConfirmar();
  const [m, setM] = useState(null);
  const [editar, setEditar] = useState(null);
  const cargar = useCallback(() => api.get('/api/marcas').then(setM).catch(() => setM({ marcas: [], parecidas: [] })), []);
  useEffect(() => { cargar(); }, [cargar]);
  if (!m) return null;
  const de = (n) => m.marcas.find((x) => x.nombre === n)?.activos || 0;
  const mandar = async (cuerpo, texto) => { try { await api.post('/api/marcas/unir', cuerpo); avisar(texto); setEditar(null); cargar(); } catch (e) { avisar(e.message, 'error'); } };
  const unir = async (sobra, queda) => {
    if (await confirmar(`Unir «${sobra}» con «${queda}»`, `${plural(de(sobra), 'activo queda', 'activos quedan')} con la marca «${queda}».`, 'Unir')) mandar({ de: sobra, a: queda }, `Ahora todos dicen «${queda}».`);
  };
  const existe = editar && m.marcas.some((x) => x.nombre !== editar.de && x.nombre.toLowerCase() === editar.a.trim().toLowerCase());
  return (
    <div className="panel-cuerpo pila-chica" style={{ borderTop: '1px solid var(--linea)' }}>
      {nodo}
      <h3>Marcas <span className="tenue peq">({m.marcas.length})</span></h3>
      {m.parecidas.map(([a, b]) => (
        <div key={`${a}|${b}`} className="banda alerta marcas-parecidas"><Icon n="alerta" /><span className="crece">«{a}» ({de(a)}) y «{b}» ({de(b)}) se parecen. ¿Son la misma?</span>
          <span className="fila envolver"><button className="btn btn-chico" onClick={() => unir(a, b)}>Dejar «{b}»</button><button className="btn btn-chico" onClick={() => unir(b, a)}>Dejar «{a}»</button></span></div>
      ))}
      <details className="grupo-permisos"><summary><strong className="crece">Ver todas las marcas</strong><Icon n="der" t={16} /></summary>
        <ul className="lista-simple">
          {m.marcas.map((x) => <li key={x.nombre}><span className="crece">{x.nombre}</span><span className="tenue peq">{plural(x.activos, 'activo', 'activos')}</span>
            <button className="btn btn-chico btn-icono" onClick={() => setEditar({ de: x.nombre, a: x.nombre })} aria-label={`Corregir ${x.nombre}`}><Icon n="editar" t={15} /></button></li>)}
          {!m.marcas.length && <li className="tenue">Todavía no hay marcas.</li>}
        </ul></details>
      {editar && (
        <Modal titulo={`Corregir la marca «${editar.de}»`} onCerrar={() => setEditar(null)}
          pie={<><button className="btn" onClick={() => setEditar(null)}>Cancelar</button><button className="btn btn-primario" disabled={editar.a.trim().length < 2 || editar.a.trim() === editar.de}
            onClick={() => mandar({ de: editar.de, a: editar.a.trim(), renombrar: !existe }, 'Marca corregida.')}>{existe ? 'Unir' : 'Guardar'}</button></>}>
          <label className="campo"><span>Cómo se debe escribir</span><input className="entrada" value={editar.a} onChange={(e) => setEditar({ ...editar, a: e.target.value })} maxLength={60} />
            <small>{existe ? 'Esa marca ya existe: se unen en una sola.' : `Cambia en ${plural(de(editar.de), 'activo', 'activos')}.`}</small></label>
        </Modal>
      )}
    </div>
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

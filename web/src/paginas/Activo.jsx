// Hoja de vida de un activo. Se abre desde la lista o escaneando su QR (/activo/ALD-AA-0012).
// Según el rol: mantenimiento ve todo y registra mantenimientos, traslados y documentos; recepción y administración
// ven los datos básicos y pueden reportar un daño ya ligado al activo.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Indicador, Modal, PillEstado, Vacio, fechaHora, numero, pesos } from '../ui/componentes.jsx';
import { BotonDocumento } from '../ui/documentos.jsx';
import { CodigoQR } from './CodigosQR.jsx';
import { FormActivo, DialogoTraslado, DialogoEstado, DialogoBaja, DialogoMantenimiento, DialogoDocumento, DialogoEtiquetas, PillEstadoActivo, lugarActivo, valorCampoClase } from '../ui/activos.jsx';
import { NOMBRE_DOCUMENTO } from '@logica/activos.js';
import { formatoFecha, hoyBogota } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

const ICONO_HISTORIAL = { cronograma: 'gantt', creado: 'mas', codigo: 'etiqueta', editado: 'editar', traslado: 'traslado', estado: 'bandera', baja: 'anular', mantenimiento: 'herramienta', documento: 'documento', dano: 'alerta' };

export default function Activo() {
  const { id, codigo } = useParams();
  const ref = codigo || id;
  const nav = useNavigate();
  const [a, setA] = useState(null);
  const [error, setError] = useState('');
  const [dialogo, setDialogo] = useState(null);
  // 13.5 En el celular la hoja va por pestañas; en el computador se ve todo
  const [pest, setPest] = useState('resumen');
  const cargar = useCallback(() => api.get(`/api/activos/${encodeURIComponent(ref)}`).then((d) => { setA(d); setError(''); }).catch((e) => setError(e.message)), [ref]);
  useEffect(() => { setA(null); cargar(); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'activo' || (e.tipo === 'reporte'), cargar);
  const cerrar = () => setDialogo(null);
  const listo = () => { setDialogo(null); cargar(); };

  if (error) return <><Cabecera titulo="Activo" volver="/activos" /><div className="contenido"><div className="panel"><Vacio icono="alerta" titulo="No se pudo abrir" texto={error} accion={<Link className="btn" to="/">Ir al tablero</Link>} /></div></div></>;
  if (!a) return <><Cabecera titulo="Activo" volver="/activos" /><Cargando /></>;
  const reportar = () => nav(`/reportar?ubicacion=${a.ubicacionId || ''}&activo=${a.id}`);
  const dato = (t, v) => <div><span>{t}</span><strong>{v == null || v === '' ? '—' : v}</strong></div>;
  const garantia = a.garantiaHasta ? (a.garantiaHasta >= hoyBogota() ? `Hasta ${formatoFecha(a.garantiaHasta)}` : `Vencida (${formatoFecha(a.garantiaHasta)})`) : null;
  const fotos = (a.documentos || []).filter((d) => d.mime.startsWith('image/'));
  const otras = [a.acciones.trasladar && ['traslado', 'traslado', 'Trasladar'], (a.acciones.estado || a.acciones.mantenimiento) && ['estado', 'bandera', 'Estado'],
    a.acciones.documentos && ['documento', 'documento', 'Documento'], a.acciones.reactivar && ['estado', 'deshacer', 'Reactivar'],
    a.acciones.baja && ['baja', 'anular', 'Dar de baja', true]].filter(Boolean);

  return (
    <>
      <Cabecera titulo={a.codigo} sub={`${a.clase} · ${a.unidad}`} volver="/activos">
        {a.acciones.editar && <button className="btn" onClick={() => setDialogo('editar')}><Icon n="editar" /><span className="solo-escritorio">Editar</span></button>}
      </Cabecera>
      <div className="contenido hoja-activo" data-pest={pest}>
        <nav className="segmentado pestanas-activo solo-movil" role="tablist" aria-label="Secciones del activo">
          {[['resumen', 'Resumen'], ['datos', 'Datos'], ...(a.basico ? [] : [['historial', 'Historial'], ['documentos', 'Documentos']])].map(([k, t]) => (
            <button key={k} role="tab" aria-selected={pest === k} className={pest === k ? 'activo' : ''} onClick={() => { setPest(k); window.scrollTo?.(0, 0); }}>{t}</button>
          ))}
        </nav>
        <div className="hoja-columnas">
        <div className="hoja-principal">
        <section className="panel panel-cuerpo pila sec-resumen">
          <div className="hoja-cab">
            <div className="pila-chica">
              <h2 style={{ fontSize: '1.3rem' }}>{a.nombre}</h2>
              <div className="fila envolver">
                <PillEstadoActivo estado={a.estado} />
                <span className="pill"><Icon n="activo" t={12} />{a.clase}</span>
                {a.ubicacionId ? <Link className="pill" to={`/ubicacion/${a.ubicacionId}`}><Icon n={a.ubicacionClase === 'habitacion' ? 'cama' : 'puerta'} t={12} />{lugarActivo(a)}</Link> : <span className="pill">{lugarActivo(a)}</span>}
              </div>
              {a.abiertos > 0 && <div className="banda alerta"><Icon n="alerta" />{plural(a.abiertos, 'daño abierto', 'daños abiertos')} en este activo.</div>}
              {a.estado === 'dado_de_baja' && <div className="banda"><Icon n="anular" />Dado de baja {a.bajaEn ? `el ${formatoFecha(a.bajaEn)}` : ''}{a.bajaMotivo ? `: ${a.bajaMotivo}` : ''}</div>}
              {a.faltantes?.length > 0 && <div className="banda alerta"><Icon n="info" /><span>Faltan datos importantes: {a.faltantes.join(', ')}.{a.acciones.editar && <> <button className="btn btn-chico" style={{ marginLeft: 6 }} onClick={() => setDialogo('editar')}>Completar</button></>}</span></div>}
            </div>
          </div>
          {a.acciones.pdf && (
            <div className="fila envolver solo-escritorio">
              <BotonDocumento ruta={`/api/activos/${a.id}/pdf`} modo="descargar" texto="Descargar hoja de vida (PDF)" className="btn btn-primario" />
              <BotonDocumento ruta={`/api/activos/${a.id}/pdf`} modo="imprimir" texto="Imprimir" />
            </div>
          )}
        </section>

        {a.tareasEnCurso?.length > 0 && a.acciones.mantenimiento && (
          <div className="banda info sec-resumen" style={{ flexWrap: 'wrap' }}><Icon n="gantt" /><span className="crece">Está en {a.tareasEnCurso.length === 1 ? 'una tarea programada' : 'tareas programadas'} sin marcar:</span>
            {a.tareasEnCurso.map((t) => <Link key={t.id} className="btn btn-chico btn-primario" to={`/cronograma/tarea/${t.id}?activo=${a.id}`}>Marcar en {t.nombre.split(' – ').slice(0, 2).join(' – ')}</Link>)}</div>
        )}
        <div className="acciones-grandes solo-escritorio-bloque">
          {a.acciones.reportar && <button className="btn btn-grande btn-accion" onClick={reportar}><Icon n="camara" />Reportar daño</button>}
          {a.acciones.mantenimiento && <button className="btn btn-grande btn-primario" onClick={() => setDialogo('mantenimiento')}><Icon n="herramienta" />Mantenimiento</button>}
          {a.acciones.trasladar && <button className="btn btn-grande" onClick={() => setDialogo('traslado')}><Icon n="traslado" />Trasladar</button>}
          {(a.acciones.estado || a.acciones.mantenimiento) && <button className="btn btn-grande" onClick={() => setDialogo('estado')}><Icon n="bandera" />Estado</button>}
          {a.acciones.documentos && <button className="btn btn-grande" onClick={() => setDialogo('documento')}><Icon n="documento" />Documento</button>}
          {a.acciones.reactivar && <button className="btn btn-grande" onClick={() => setDialogo('estado')}><Icon n="deshacer" />Reactivar</button>}
          {a.acciones.baja && <button className="btn btn-grande btn-peligro" onClick={() => setDialogo('baja')}><Icon n="anular" />Dar de baja</button>}
        </div>

        {a.indicadores?.evaluarReemplazo && <div className="banda alerta sec-resumen"><Icon n="dinero" />El mantenimiento ya cuesta la mitad o más de lo que costó el activo: evalúe reemplazarlo.</div>}

        <section className="panel panel-cuerpo pila sec-datos">
          <div className="grupo-datos"><h3>Identificación y datos técnicos</h3>
            <div className="datos">
              {dato('Código interno', <span className="codigo-activo">{a.codigo}</span>)}{dato('Unidad', a.unidad)}
              {dato('Marca', a.marca)}{dato('Modelo', a.modelo)}{dato('Serie', a.serie)}{dato('Capacidad', a.capacidad)}
              {(a.voltaje || !a.basico) && dato('Voltaje', a.voltaje)}{(a.refrigerante || a.claseSigla === 'AA') && dato('Refrigerante', a.refrigerante)}
              {a.dimensiones && dato('Dimensiones', a.dimensiones)}{a.material && dato('Material', a.material)}{a.accesorios && dato('Accesorios', a.accesorios)}
            </div>
          </div>
          {a.camposClase?.length > 0 && (
            <div className="grupo-datos"><h3>Datos de {a.clase.toLowerCase()}</h3>
              <div className="datos">{a.camposClase.map((c) => <div key={c.clave}><span>{c.nombre}</span><strong>{valorCampoClase(c, a.datos?.[c.clave])}</strong></div>)}</div>
            </div>
          )}
          {!a.basico && (
            <div className="grupo-datos"><h3>Compra y garantía</h3>
              <div className="datos">
                {dato('Proveedor', a.proveedor)}{dato('Fecha de compra', a.fechaCompra ? formatoFecha(a.fechaCompra) : null)}{dato('Factura', a.factura)}
                {dato('Valor', a.valor != null ? pesos(a.valor) : null)}{dato('Garantía', garantia)}{dato('Vida útil', a.vidaUtilAnos != null ? `${numero(a.vidaUtilAnos, 1)} años` : null)}
              </div>
            </div>
          )}
          {a.notas && <p className="suave" style={{ whiteSpace: 'pre-wrap' }}>{a.notas}</p>}
        </section>

        <section className="panel sec-resumen">
          <div className="panel-cab"><h2>{a.basico ? 'Daños abiertos' : 'Daños y reparaciones'}</h2></div>
          {!a.reportes.length ? <div className="panel-cuerpo tenue">{a.basico ? 'No hay daños abiertos.' : 'Sin daños registrados.'}</div> : (
            <div className="tabla-envoltura"><table className="tabla">
              <thead><tr><th>Número</th><th>Daño</th><th>Fecha</th><th>Estado</th>{!a.basico && <th className="der">Costo</th>}</tr></thead>
              <tbody>{a.reportes.map((r) => <tr key={r.id}><td><Link to={`/pendiente/${r.id}`} className="codigo">{r.codigo}</Link></td><td>{r.titulo}{r.notaCierre && <span className="tenue mini" style={{ display: 'block' }}>{r.notaCierre}</span>}</td>
                <td>{formatoFecha(r.creado)}</td><td><PillEstado estado={r.estado} /></td>{!a.basico && <td className="der">{r.costo ? pesos(r.costo) : '—'}</td>}</tr>)}</tbody>
            </table></div>
          )}
        </section>

        {!a.basico && (
          <section className="panel sec-historial">
            <div className="panel-cab"><h2>Historial</h2></div>
            <div className="panel-cuerpo">
              {!a.historial.length ? <p className="tenue peq">Sin movimientos.</p> : (
                <ol className="linea-tiempo">
                  {a.historial.map((h) => (
                    <li key={h.id} className={h.tipo === 'baja' ? 'malo' : h.tipo === 'mantenimiento' ? 'bueno' : ''}>
                      <span className="icono-evento"><Icon n={ICONO_HISTORIAL[h.tipo] || 'info'} t={14} /></span>
                      <div className="que">{h.tipo === 'mantenimiento' ? `Mantenimiento ${h.datos?.tipo || ''}` : h.tipo === 'cronograma' ? <Link to={`/cronograma/tarea/${h.datos.tareaId}`}>{h.descripcion}</Link> : h.descripcion}</div>
                      <div className="cuando">{h.tipo === 'mantenimiento' && h.datos?.fecha ? formatoFecha(h.datos.fecha) : fechaHora(h.creado)} · {h.usuario || 'Sistema'}</div>
                      {h.tipo === 'cronograma' && <div className="texto">{{ realizado: 'Realizado', observacion: 'Realizado con observación', no_realizado: 'No realizado' }[h.datos.resultado]}{h.datos.motivo ? `: ${h.datos.motivo}` : ''}{h.datos.observaciones ? ` · ${h.datos.observaciones}` : ''}{h.costo ? ` · ${pesos(h.costo)}` : ''}</div>}
                      {h.tipo === 'mantenimiento' && <div className="texto">{h.descripcion}{h.datos?.materiales ? ` · Materiales: ${h.datos.materiales}` : ''}{h.datos?.ejecutor ? ` · Ejecutó: ${h.datos.ejecutor}` : ''}{h.costo ? ` · ${pesos(h.costo)}` : ''}</div>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        )}
        {!a.basico && a.repuestos?.length > 0 && (
          <section className="panel sec-historial">
            <div className="panel-cab"><h2>Repuestos usados</h2></div>
            <div className="tabla-envoltura"><table className="tabla">
              <thead><tr><th>Fecha</th><th>Repuesto</th><th className="der">Cantidad</th><th>Trabajo</th><th className="der">Costo</th></tr></thead>
              <tbody>{a.repuestos.map((m, i) => <tr key={i}><td>{formatoFecha(m.creado)}</td><td>{m.repuesto}{m.instalado && <span className="pill" style={{ marginLeft: 6 }}>Instalado</span>}</td>
                <td className="der">{numero(m.cantidad, 2)} {m.unidadMedida}</td><td className="tenue peq">{m.origen}</td><td className="der">{pesos(m.costo)}</td></tr>)}</tbody>
            </table></div>
          </section>
        )}
        </div>
        <aside className="hoja-lateral">
          <section className="panel panel-cuerpo pila-chica solo-escritorio">
            {fotos[0] ? <img className="foto-activo" src={`/api/documentos/${fotos[0].id}`} alt={`Foto de ${a.nombre}`} /> : <div className="foto-activo vacia"><Icon n="camara" t={28} /><span className="tenue peq">Sin foto</span></div>}
            <button className="qr-lateral" onClick={() => setDialogo('etiqueta')} title="Imprimir etiqueta" aria-label="Imprimir etiqueta QR">
              <CodigoQR texto={`${window.location.origin}/activo/${a.codigo}`} tam={104} /><span className="tenue peq">Etiqueta QR</span>
            </button>
          </section>
        {!a.basico && (
          <div className="indicadores indicadores-lateral sec-resumen">
            <Indicador etiqueta="Fallas" valor={a.indicadores.fallas} />
            <Indicador etiqueta="Tiempo sin operar" valor={a.indicadores.horasNoOperativo < 48 ? `${numero(a.indicadores.horasNoOperativo, 1)} h` : `${numero(a.indicadores.horasNoOperativo / 24, 1)} d`} />
            <Indicador etiqueta="Costo de mantenimiento" valor={pesos(a.indicadores.costoTotal)} nota={a.indicadores.pctValor != null ? `${numero(a.indicadores.pctValor, 1)} % del valor de compra` : null}
              estado={a.indicadores.evaluarReemplazo ? 'malo' : ''} />
            <Indicador etiqueta="Próximo mantenimiento" valor={a.proximo ? formatoFecha(a.proximo.fecha) : '—'} nota={a.proximo?.titulo} />
          </div>
        )}
        {!a.basico && (
          <section className="panel sec-documentos">
            <div className="panel-cab"><h2>Documentos y fotos</h2>{a.acciones.documentos && <button className="btn btn-chico" onClick={() => setDialogo('documento')}><Icon n="mas" t={15} />Agregar</button>}</div>
            <div className="panel-cuerpo">
              {!a.documentos.length ? <p className="tenue peq">Sin documentos. Agregue fotos del activo y de su placa, la factura, el manual o los certificados.</p> : (
                <div className="documentos">
                  {a.documentos.map((d) => (
                    <a key={d.id} className="documento" href={`/api/documentos/${d.id}`} target="_blank" rel="noreferrer">
                      <span className="vista">{d.mime.startsWith('image/') ? <img src={`/api/documentos/${d.id}`} alt="" loading="lazy" /> : <Icon n="documento" t={30} />}</span>
                      <span className="pie"><strong>{NOMBRE_DOCUMENTO[d.tipo] || d.tipo}</strong><span className="tenue" style={{ display: 'block' }}>{d.nombre || formatoFecha(d.creado)}</span></span>
                    </a>
                  ))}
                </div>
              )}
              {fotos.length === 0 && a.documentos.length > 0 && <p className="tenue mini" style={{ marginTop: '.5rem' }}>Aún no hay foto del activo.</p>}
            </div>
          </section>
        )}

          {/* 13.5 Celular: la etiqueta QR va al final del resumen, no junto al título */}
          <section className="panel panel-cuerpo sec-resumen solo-movil-bloque etiqueta-activo">
            <h2>Etiqueta</h2>
            <button className="qr-lateral" onClick={() => setDialogo('etiqueta')} aria-label="Imprimir etiqueta QR">
              <CodigoQR texto={`${window.location.origin}/activo/${a.codigo}`} tam={120} /><span className="tenue peq">Tocar para imprimir la etiqueta</span>
            </button>
            {a.acciones.pdf && <BotonDocumento ruta={`/api/activos/${a.id}/pdf`} modo="descargar" texto="Hoja de vida (PDF)" className="btn" />}
          </section>
        </aside>
        </div>
      </div>
      {/* 13.5 Celular: acciones fijas abajo; lo menos usado va en «⋯» */}
      {(a.acciones.reportar || a.acciones.mantenimiento || otras.length > 0) && (
        <div className="barra-acciones-activo solo-movil">
          {a.acciones.reportar && <button className="btn btn-accion" onClick={reportar}><Icon n="camara" />Reportar daño</button>}
          {a.acciones.mantenimiento && <button className="btn btn-primario" onClick={() => setDialogo('mantenimiento')}><Icon n="herramienta" />Mantenimiento</button>}
          {otras.length > 0 && <button className="btn btn-icono" onClick={() => setDialogo('mas')} aria-label="Más acciones"><Icon n="puntos" /></button>}
        </div>
      )}
      {dialogo === 'mas' && (
        <Modal titulo="Más acciones" onCerrar={cerrar}>
          <div className="pila-chica">{otras.map(([k, n, t, peligro]) => <button key={t} className={`btn btn-grande ${peligro ? 'btn-peligro' : ''}`} onClick={() => setDialogo(k)}><Icon n={n} />{t}</button>)}</div>
        </Modal>
      )}
      {dialogo === 'editar' && <FormActivo d0={a} onCerrar={cerrar} onListo={listo} />}
      {dialogo === 'traslado' && <DialogoTraslado activo={a} onCerrar={cerrar} onListo={listo} />}
      {dialogo === 'estado' && <DialogoEstado activo={a} onCerrar={cerrar} onListo={listo} />}
      {dialogo === 'baja' && <DialogoBaja activo={a} onCerrar={cerrar} onListo={listo} />}
      {dialogo === 'mantenimiento' && <DialogoMantenimiento activo={a} onCerrar={cerrar} onListo={listo} />}
      {dialogo === 'documento' && <DialogoDocumento activo={a} onCerrar={cerrar} onListo={listo} />}
      {dialogo === 'etiqueta' && <DialogoEtiquetas inicial={{ ids: String(a.id) }} onCerrar={cerrar} />}
    </>
  );
}

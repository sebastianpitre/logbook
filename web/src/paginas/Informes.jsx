// Informes de gestión: cuántos pendientes hay, cuántos se cierran y cuánto tarda el equipo.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Indicador, Modal, PillEstado, Vacio, horas, numero, pesos, useAvisos } from '../ui/componentes.jsx';
import { BarrasLista, LineaSeries, Leyenda } from '../ui/graficas.jsx';
import { NombreMotel, estiloMotel } from '../ui/motel.jsx';
import { Elegir, FilaEnlace, Pestanas } from '../ui/piezas.jsx';
import { Enlace, useAbrir } from '../ui/ventana.jsx';
import { lugarCorto } from '@logica/unidades.js';
import { hoyBogota, sumarDias, sumarMeses, primeroDeMes, formatoFecha } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

export const RANGOS = [
  { k: 'mes', t: 'Este mes', r: () => [primeroDeMes(hoyBogota()), hoyBogota()] },
  { k: '30', t: 'Últimos 30 días', r: () => [sumarDias(hoyBogota(), -29), hoyBogota()] },
  { k: 'anterior', t: 'Mes anterior', r: () => { const p = sumarMeses(primeroDeMes(hoyBogota()), -1); return [p, sumarDias(primeroDeMes(hoyBogota()), -1)]; } },
  { k: '90', t: 'Últimos 90 días', r: () => [sumarDias(hoyBogota(), -89), hoyBogota()] },
  { k: 'anio', t: 'Este año', r: () => [`${hoyBogota().slice(0, 4)}-01-01`, hoyBogota()] },
];
const SERIES = [{ clave: 'reportados', nombre: 'Reportados', color: 'var(--serie-1)' }, { clave: 'cerrados', nombre: 'Cerrados', color: 'var(--serie-2)' }];

/** Los primeros 7 días del mes todavía no dicen nada: se abre en los últimos 30 días. */
const rangoInicial = () => RANGOS[Number(hoyBogota().slice(8)) <= 7 ? 1 : 0].r();

/** Filtros del informe guardados en la dirección (?desde&hasta&unidad…). */
export function useFiltrosInforme() {
  const [p, setP] = useSearchParams();
  const [d0, h0] = rangoInicial();
  const f = { desde: p.get('desde') || d0, hasta: p.get('hasta') || h0, unidad: p.get('unidad') || '', categoria: p.get('categoria') || '', prioridad: p.get('prioridad') || '', operador: p.get('operador') || '', agrupacion: p.get('agrupacion') || '' };
  const fijar = (c) => setP((x) => { const n = new URLSearchParams(x); for (const [k, v] of Object.entries(c)) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });
  return [f, fijar];
}

export function textoFiltros(f, catalogo, operadores = []) {
  const partes = [];
  if (f.unidad) partes.push(catalogo.unidades.find((u) => String(u.id) === String(f.unidad))?.nombre);
  if (f.categoria) partes.push(catalogo.categorias.find((c) => String(c.id) === String(f.categoria))?.nombre);
  if (f.prioridad) partes.push(catalogo.prioridades.find((x) => x.codigo === f.prioridad)?.nombre);
  if (f.operador) partes.push(operadores.find((o) => String(o.id) === String(f.operador))?.nombre);
  return partes.filter(Boolean).join(' · ');
}

function Panel({ titulo, nota, children, accion }) {
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>{titulo}</h2>{nota && <p>{nota}</p>}</div>{accion}</div>
      <div className="panel-cuerpo">{children}</div>
    </section>
  );
}

const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombrePrevio = (a) => (a.mes ? MES[Number(a.desde.slice(5, 7)) - 1] : 'el periodo anterior');
/** §11.3 Cuánto cambió frente al mes anterior. `mejor`: 'alto' o 'bajo' (para el color); sin él, solo informa. */
function Cambio({ ahora, antes, mejor = null, formato = (v) => numero(v), previo }) {
  if (antes == null || ahora == null) return <span className="cambio">{antes == null ? `Sin dato en ${previo}` : ''}</span>;
  const d = ahora - antes;
  if (Math.abs(d) < 0.05) return <span className="cambio">Igual que en {previo}</span>;
  const bien = mejor && (d > 0) === (mejor === 'alto');
  return <span className={`cambio ${mejor ? (bien ? 'texto-bien' : 'texto-alta') : ''}`} title={`En ${previo}: ${formato(antes)}`}><span aria-hidden="true">{d > 0 ? '▲' : '▼'}</span> {formato(Math.abs(d))} {d > 0 ? 'más' : 'menos'} que en {previo}</span>;
}

/** §11.3 Lo primero del informe: cómo va cada motel, con su color y su nombre. Un toque deja el informe solo de ese motel. */
function ResumenMoteles({ filas, anterior, onElegir }) {
  const { unidad } = useApp();
  const pc = (v) => `${numero(v, 0)} %`;
  return (
    <section className="resumen-moteles" aria-label="Resumen por motel">
      {filas.map((x) => {
        const a = anterior.porMotel[x.unidadId] || {};
        return (
          <button key={x.unidadId} type="button" className="motel-resumen con-motel" style={estiloMotel(unidad(x.unidadId)?.color)} onClick={() => onElegir(x.unidadId)} title={`Ver solo ${x.unidad}`}>
            <strong className="motel-resumen-nombre">{x.unidad}</strong>
            <span className="motel-resumen-cifras"><span><b className="num">{x.abiertos}</b> {x.abiertos === 1 ? 'abierto' : 'abiertos'}</span>{x.porVerificar > 0 && <span><b className="num">{x.porVerificar}</b> por revisar</span>}{x.vencidos > 0 && <span className="texto-alta"><b className="num">{x.vencidos}</b> {x.vencidos === 1 ? 'vencido' : 'vencidos'}</span>}</span>
            <span className="motel-resumen-linea"><span>{plural(x.reportados, 'reportado', 'reportados')}</span><Cambio ahora={x.reportados} antes={a.reportados} mejor="bajo" previo={nombrePrevio(anterior)} /></span>
            <span className="motel-resumen-linea"><span>{x.cumplimiento == null ? 'Cumplimiento: sin cierres' : `Cumplimiento ${pc(x.cumplimiento)}`}</span>{x.cumplimiento != null && <Cambio ahora={x.cumplimiento} antes={a.cumplimiento} mejor="alto" formato={(v) => `${numero(v, 0)} puntos`} previo={nombrePrevio(anterior)} />}</span>
          </button>
        );
      })}
    </section>
  );
}

export default function Informes() {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [f, fijar] = useFiltrosInforme();
  const [i, setI] = useState(null);
  const [error, setError] = useState('');
  const [tablaSerie, setTablaSerie] = useState(false);
  const [verFiltros, setVerFiltros] = useState(false);
  const nav = useNavigate();
  const ver = (titulo, grupo, clave = null, con = {}) => nav(`/informes/lista?${qs({ ...f, ...con, grupo, clave, titulo })}`);
  const barra = (grupo, texto = (d) => d.nombre) => (d) => ver(texto(d), grupo, d.clave);
  const abrir = useAbrir();
  const nFiltros = ['unidad', 'categoria', 'prioridad', 'operador'].filter((k) => f[k]).length;
  const consulta = qs(f);
  const cargar = () => api.get(`/api/informes?${consulta}`).then((x) => { setI(x); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { setI(null); cargar(); }, [consulta]); // eslint-disable-line react-hooks/exhaustive-deps
  const espera = useRef(null);
  useEvento((e) => !e || e.tipo === 'reporte', () => { clearTimeout(espera.current); espera.current = setTimeout(cargar, 1500); });
  const rango = RANGOS.find((r) => { const [a, b] = r.r(); return a === f.desde && b === f.hasta; });
  const colorPri = useMemo(() => Object.fromEntries(catalogo.prioridades.map((p) => [p.codigo, p.color])), [catalogo]);

  const exportar = async () => {
    const { exportarInforme } = await import('../ui/exportar.js');
    try { await exportarInforme(i, textoFiltros(f, catalogo, i.operadoresFiltro)); } catch (e) { avisar(e.message, 'error'); }
  };
  const previo = i?.anterior?.resumen || {};
  const estadoCumple = (p) => (p == null ? '' : p >= 85 ? 'bueno' : p >= 65 ? 'regular' : 'malo');

  return (
    <>
      <Cabecera titulo="Informes" sub={`${formatoFecha(f.desde)} a ${formatoFecha(f.hasta)}`}
        mas={i?.puedeExportar ? [{ i: 'tabla', t: 'Descargar Excel', onClick: exportar }, { i: 'imprimir', t: 'Imprimir o guardar PDF', href: `/imprimir/informe?${consulta}`, nueva: true }] : []} />
      <div className="contenido">
        {/* §17.4 El periodo siempre a la vista; en el celular, lo demás va en «Filtros» */}
        <div className="fila envolver">
          <Elegir titulo="Periodo" icono="calendario" valor={rango?.k || 'otro'} opciones={[...RANGOS.map((r) => [r.k, r.t]), ['otro', 'Elegir fechas']]}
            onCambio={(k) => { const r = RANGOS.find((x) => x.k === k); if (r) { const [desde, hasta] = r.r(); fijar({ desde, hasta, agrupacion: '' }); } else setVerFiltros(true); }} />
          <button className="btn" onClick={() => setVerFiltros(true)}><Icon n="filtro" />Filtros{nFiltros > 0 && ` (${nFiltros})`}</button>
          {nFiltros > 0 && <span className="peq suave">{textoFiltros(f, catalogo, i?.operadoresFiltro)}</span>}
        </div>
        {i && <p className="peq suave">Comparado con {i.anterior.mes ? `${nombrePrevio(i.anterior)}: del ` : 'los días anteriores: del '}{formatoFecha(i.anterior.desde)} al {formatoFecha(i.anterior.hasta)}.</p>}
        {error && <div className="banda peligro"><Icon n="alerta" />{error}</div>}
        {!i ? !error && <Cargando texto="Calculando indicadores…" /> : (
          <>
            {i.comparativo?.length > 1 && !f.unidad && <ResumenMoteles filas={i.comparativo} anterior={i.anterior} onElegir={(id) => fijar({ unidad: String(id) })} />}
            <div className="indicadores">
              <Indicador etiqueta="Pendientes abiertos" valor={numero(i.resumen.abiertos)} nota="Por atender, igual que en el Tablero" onClick={() => ver('Pendientes abiertos', 'abiertos')} />
              <Indicador etiqueta="Por revisar" valor={numero(i.resumen.porVerificar)} nota="Terminados: falta decir si quedaron bien" onClick={() => ver('Por revisar', 'porVerificar')} />
              <Indicador etiqueta="Vencidos hoy" valor={numero(i.resumen.vencidos)} estado={i.resumen.vencidos ? 'malo' : 'bueno'} onClick={() => ver('Vencidos hoy', 'vencidos')} />
              <Indicador etiqueta="Reportados" valor={numero(i.resumen.reportados)} nota={<Cambio ahora={i.resumen.reportados} antes={previo.reportados} mejor="bajo" previo={nombrePrevio(i.anterior)} />} onClick={() => ver('Reportados', 'reportados')} />
              <Indicador etiqueta="Cerrados" valor={numero(i.resumen.cerrados)} nota={<Cambio ahora={i.resumen.cerrados} antes={previo.cerrados} mejor="alto" previo={nombrePrevio(i.anterior)} />} onClick={() => ver('Cerrados', 'cerrados')} />
              <Indicador etiqueta="Tiempo promedio de solución" valor={horas(i.resumen.promedioSolucion)} nota={<Cambio ahora={i.resumen.promedioSolucion} antes={previo.promedioSolucion} mejor="bajo" formato={horas} previo={nombrePrevio(i.anterior)} />} onClick={() => ver('Ya solucionados', 'solucion')} />
              <Indicador etiqueta="Cumplimiento" valor={i.resumen.cumplimiento == null ? '—' : `${numero(i.resumen.cumplimiento, 1)} %`} estado={estadoCumple(i.resumen.cumplimiento)} nota={i.resumen.cumplimiento == null ? 'Nada resuelto en el periodo' : <Cambio ahora={i.resumen.cumplimiento} antes={previo.cumplimiento} mejor="alto" formato={(v) => `${numero(v, 1)} puntos`} previo={nombrePrevio(i.anterior)} />} onClick={() => ver('Pasaron del tiempo objetivo', 'incumplidos')} />
            </div>

            <Panel titulo="Reportados vs. cerrados" nota={`Por ${i.rango.agrupacion === 'dia' ? 'día' : i.rango.agrupacion}. ${i.resumen.reportados} reportados y ${i.resumen.cerrados} cerrados en el periodo.`}
              accion={<div className="segmentado">{['dia', 'semana', 'mes'].map((a) => <button key={a} aria-pressed={i.rango.agrupacion === a} onClick={() => fijar({ agrupacion: a })}>{a === 'dia' ? 'Día' : a === 'semana' ? 'Semana' : 'Mes'}</button>)}</div>}>
              <div className="fila-entre"><Leyenda series={SERIES} /><button className="btn btn-fantasma" onClick={() => setTablaSerie(!tablaSerie)}>{tablaSerie ? 'Ver gráfica' : 'Ver tabla'}</button></div>
              {tablaSerie ? (
                <div className="tabla-envoltura" style={{ maxHeight: 320 }}><table className="tabla"><thead><tr><th>Periodo</th><th className="der">Reportados</th><th className="der">Cerrados</th></tr></thead>
                  <tbody>{i.serie.map((p) => <tr key={p.clave}><td>{p.etiqueta}</td><td className="der">{p.reportados}</td><td className="der">{p.cerrados}</td></tr>)}</tbody></table></div>
              ) : <LineaSeries puntos={i.serie} series={SERIES} titulo="Pendientes reportados y cerrados por periodo" onPunto={(p) => ver(p.etiqueta, 'serieReportados', p.clave, { series: '1' })} />}
            </Panel>

            <div className="rejilla-informe">
              <Panel titulo="Tiempos" nota="De los pendientes reportados en el periodo">
                <div className="tabla-envoltura"><table className="tabla">
                  <thead><tr><th>Tiempo</th><th className="der">Promedio</th><th className="der">Mediana</th><th className="der">Casos</th></tr></thead>
                  <tbody>
                    {[['Respuesta', 'reporte → inicio', i.tiempos.respuesta], ['Solución', 'reporte → terminado', i.tiempos.solucion], ['Total', 'reporte → verificado', i.tiempos.total]].map(([t, d, e]) => (
                      <tr key={t}><td><strong>{t}</strong><span className="tenue mini" style={{ display: 'block' }}>{d}</span></td><td className="der num">{horas(e.promedio)}</td><td className="der num">{horas(e.mediana)}</td><td className="der">{e.n}</td></tr>
                    ))}
                  </tbody>
                </table></div>
              </Panel>
              <Panel titulo="Cumplimiento por urgencia" nota={`${i.cumplimiento.cumplidos} de ${plural(i.cumplimiento.n, 'resuelto', 'resueltos')} dentro de su tiempo objetivo (sin contar el tiempo en espera)`}>
                <BarrasLista max={100} formato={(v) => `${numero(v, 1)} %`} onAbrir={(d) => ver(`${d.nombre}: dentro del tiempo objetivo`, 'cumplidos', d.clave)}
                  datos={i.cumplimiento.porPrioridad.filter((p) => p.n).map((p) => ({ clave: p.prioridad, urgencia: p.prioridad, nombre: p.nombre, n: p.pct ?? 0, color: p.color, detalle: `${p.nombre}: ${p.cumplidos} de ${p.n}` }))} />
                <p className="peq suave" style={{ marginTop: '.75rem' }}><Icon n="deshacer" t={14} /> Retrabajo: <strong>{i.retrabajo.pct == null ? '—' : `${numero(i.retrabajo.pct, 1)} %`}</strong> <button className="enlace" onClick={() => ver('Reabiertos', 'reabiertos')}>reabiertos ({i.retrabajo.reabiertos} de {i.retrabajo.terminados})</button></p>
              </Panel>
              <Panel titulo="Quién revisó los arreglos" nota="De lo cerrado en el periodo">
                <p className="num cifra">{i.cierreAutomatico.pct == null ? '—' : `${numero(i.cierreAutomatico.pct, 1)} %`} <button className="enlace peq" onClick={() => ver('Se cerraron solos', 'autoCerrados')}>cierre automático</button></p>
                <p className="peq suave">{i.cierreAutomatico.cerrados ? `${i.cierreAutomatico.n} de ${plural(i.cierreAutomatico.cerrados, 'pendiente se cerró solo', 'pendientes se cerraron solos')} a las ${i.cierreAutomatico.horas || 48} h, porque nadie dijo si quedó bien.` : 'Nada cerrado en el periodo.'}</p>
                <p className="peq suave" style={{ marginTop: '.6rem' }}>Repuestos: de {plural(i.repuestos.terminados, 'arreglo terminado', 'arreglos terminados')}, <button className="enlace" onClick={() => ver('Con repuestos', 'conRepuestos')}>{i.repuestos.si} con repuestos</button>, <button className="enlace" onClick={() => ver('Sin repuestos', 'noRepuestos')}>{i.repuestos.no} sin repuestos</button>{i.repuestos.sinRegistrar ? <> y <button className="enlace" onClick={() => ver('Sin registrar si hubo repuestos', 'sinRepuestos')}>{i.repuestos.sinRegistrar} sin registrar</button></> : ''}.</p>
              </Panel>
              {i.rutinas && <Panel titulo="Rutinas" nota="Van aparte: no cuentan como fallas ni en el cumplimiento de los daños" accion={<Link className="btn" to="/cronograma?vista=preventivos">Ver rutinas</Link>}>
                {!i.rutinas.total ? <p className="tenue peq">No hubo rutinas en el periodo.</p> : <>
                  <p className="num cifra">{i.rutinas.pct == null ? '—' : `${numero(i.rutinas.pct, 1)} %`} <span className="peq suave" style={{ fontWeight: 500 }}>hechas</span></p>
                  <p className="peq suave">{plural(i.rutinas.hechas, 'hecha', 'hechas')} · {plural(i.rutinas.noRealizadas, 'no realizada', 'no realizadas')} · {i.rutinas.porHacer} por hacer</p>
                  <BarrasLista max={100} formato={(v) => `${numero(v, 0)} %`} datos={i.rutinas.detalle.filter((x) => x.pct != null).slice(0, 12).map((x, k) => ({ clave: k, nombre: `${x.unidad} · ${x.titulo} (${x.ubicacion})`, n: x.pct, detalle: `${x.hechas} de ${x.hechas + x.noRealizadas}` }))} />
                </>}
              </Panel>}
              <Panel titulo="Pendientes abiertos por estado">
                <BarrasLista onAbrir={barra('estado')} datos={i.abiertosPor.estado} vacio="No hay pendientes abiertos." />
              </Panel>
              <Panel titulo="Abiertos por urgencia">
                <BarrasLista onAbrir={barra('prioridad')} datos={i.abiertosPor.prioridad.map((x) => ({ ...x, urgencia: x.clave, color: colorPri[x.clave] }))} vacio="No hay pendientes abiertos." />
              </Panel>
              {catalogo.unidades.length > 1 && !f.unidad && <Panel titulo="Abiertos por motel"><BarrasLista onAbrir={barra('unidad')} datos={i.abiertosPor.unidad} vacio="No hay pendientes abiertos." /></Panel>}
              <Panel titulo="Abiertos por categoría"><BarrasLista onAbrir={barra('categoria')} datos={i.abiertosPor.categoria} vacio="No hay pendientes abiertos." /></Panel>
              <Panel titulo="Antigüedad de lo pendiente" nota="Días desde el reporte">
                <BarrasLista onAbrir={barra('antiguedad')} datos={i.antiguedad.map((a) => ({ clave: a.clave, nombre: a.nombre, n: a.n }))} />
              </Panel>
              <Panel titulo="Habitaciones fuera de servicio" nota={`${plural(i.fueraServicio.habitaciones, 'habitación', 'habitaciones')}, ${numero(i.fueraServicio.horas, 1)} h bloqueadas en el periodo · ${plural(i.fueraServicio.ahora, 'bloqueada', 'bloqueadas')} ahora`}
                accion={<Link className="btn" to="/fuera-de-servicio">Ver ahora</Link>}>
                <BarrasLista onAbrir={(d) => abrir(`/ubicacion/${d.clave}`)} datos={i.fueraServicio.detalle.slice(0, 10).map((d) => ({ clave: d.ubicacionId, nombre: `Hab. ${d.ubicacion} (${d.unidad})`, n: d.horas, detalle: plural(d.veces, 'vez', 'veces') }))} formato={(v) => `${numero(v, 1)} h`} vacio="Ninguna habitación estuvo fuera de servicio." />
              </Panel>
              <Panel titulo="Ubicaciones con más fallas" nota="Top 10 del periodo">
                <BarrasLista onAbrir={barra('ubicacion')} datos={i.topUbicaciones.map((u) => ({ ...u, nombre: `${u.nombre} (${u.unidad})` }))} />
              </Panel>
              <Panel titulo="Categorías más frecuentes"><BarrasLista onAbrir={barra('categoriaReportados')} datos={i.categorias} /></Panel>
            </div>

            {i.comparativo?.length > 1 && <Comparativo filas={i.comparativo} ver={ver} />}

            {i.fueraServicio.ventaPerdida != null && (
              <Panel titulo="Venta perdida por habitaciones bloqueadas" nota={i.fueraServicio.habitacionesSinTarifa ? `${plural(i.fueraServicio.habitacionesSinTarifa, 'habitación bloqueada no tiene', 'habitaciones bloqueadas no tienen')} tarifa: no suman` : 'Horas fuera de servicio × tarifa por hora'}
                accion={<Link className="btn" to="/configuracion/tarifas">Tarifas</Link>}>
                <p className="num cifra">{pesos(i.fueraServicio.ventaPerdida)}</p>
                {i.fueraServicio.ventaPerdida > 0 && (
                  <div className="rejilla-informe" style={{ marginTop: '.75rem' }}>
                    {i.fueraServicio.ventaPerdidaPorUnidad.length > 1 && <div><h3 className="seccion-titulo">Por motel</h3><BarrasLista datos={i.fueraServicio.ventaPerdidaPorUnidad.map((x) => ({ ...x, n: x.total, detalle: `${numero(x.horas, 1)} h` }))} formato={pesos} /></div>}
                    <div><h3 className="seccion-titulo">Por habitación (top 10)</h3><BarrasLista onAbrir={(d) => abrir(`/ubicacion/${d.clave}`)} datos={[...i.fueraServicio.detalle].filter((d) => d.ventaPerdida > 0).sort((a, b) => b.ventaPerdida - a.ventaPerdida).slice(0, 10)
                      .map((d) => ({ clave: d.ubicacionId, nombre: `Hab. ${d.ubicacion} (${d.unidad})`, n: d.ventaPerdida, detalle: `${numero(d.horas, 1)} h` }))} formato={pesos} /></div>
                  </div>
                )}
              </Panel>
            )}

            <Panel titulo="Desempeño por técnico" nota="Trabajos terminados en el periodo">
              {!i.operadores.length ? <p className="tenue peq">Nadie terminó trabajos en el periodo.</p> : (
                <div className="tabla-envoltura"><table className="tabla">
                  <thead><tr><th>Técnico</th><th className="der">Terminados</th><th className="der">Promedio solución</th><th className="der">Mediana</th><th className="der">Reaperturas</th></tr></thead>
                  <tbody>{i.operadores.map((o) => <tr key={o.responsableId}><td>{o.responsable}</td><td className="der"><button className="enlace" onClick={() => ver(`Terminados por ${o.responsable}`, 'operador', o.responsableId)}>{o.cerrados}</button></td><td className="der">{horas(o.promedioSolucion)}</td><td className="der">{horas(o.medianaSolucion)}</td>
                    <td className="der">{o.reabiertos} ({o.pctReapertura == null ? '—' : `${numero(o.pctReapertura, 1)} %`})</td></tr>)}</tbody>
                </table></div>
              )}
            </Panel>

            <Panel titulo="Vencidos" nota={`${plural(i.resumen.vencidos, 'pendiente pasó', 'pendientes pasaron')} su tiempo objetivo`}>
              {!i.vencidos.length ? <p className="tenue peq">Nada vencido.</p> : (
                <div className="tabla-envoltura"><table className="tabla">
                  <thead><tr><th>Número</th><th>Daño</th><th>Ubicación</th><th>Responsable</th><th className="der">Vencido hace</th></tr></thead>
                  <tbody>{i.vencidos.map((v) => <tr key={v.id}><td><Enlace to={`/pendiente/${v.id}`} className="codigo">{v.codigo}</Enlace></td><td>{v.titulo}</td><td>{v.ubicacion} ({v.unidad})</td><td>{v.responsable || 'Sin asignar'}</td><td className="der texto-alta negrita">{horas(v.horasVencido)}</td></tr>)}</tbody>
                </table></div>
              )}
            </Panel>

            {i.costos && <Panel titulo="Costos" nota="Daños (materiales, mano de obra y contratistas) y mantenimientos del cronograma terminados en el periodo">
              <div className="fila envolver" style={{ gap: '1.5rem', alignItems: 'baseline' }}>
                <p className="num cifra">{pesos(i.costos.total)}</p>
                {i.costos.cronograma > 0 && <p className="peq suave">Daños {pesos(i.costos.danos)} · Cronograma {pesos(i.costos.cronograma)}</p>}
              </div>
              {i.costos.total > 0 && (
                <div className="rejilla-informe" style={{ marginTop: '.75rem' }}>
                  {i.costos.porMes.length > 1 && <div><h3 className="seccion-titulo">Por mes</h3><BarrasLista onAbrir={barra('costoMes')} datos={i.costos.porMes.map((x) => ({ ...x, nombre: nombreMes(x.clave), n: x.total }))} formato={pesos} /></div>}
                  <div><h3 className="seccion-titulo">Por motel</h3><BarrasLista onAbrir={barra('costoUnidad')} datos={i.costos.porUnidad.map((x) => ({ ...x, n: x.total }))} formato={pesos} /></div>
                  <div><h3 className="seccion-titulo">Por categoría</h3><BarrasLista onAbrir={barra('costoCategoria')} datos={i.costos.porCategoria.map((x) => ({ ...x, n: x.total }))} formato={pesos} /></div>
                  <div><h3 className="seccion-titulo">Por ubicación (top 10)</h3><BarrasLista onAbrir={(d) => abrir(`/ubicacion/${d.clave}`)} datos={i.costos.porUbicacion.map((x) => ({ ...x, n: x.total }))} formato={pesos} /></div>
                  {i.costos.porActivo.length > 0 && <div><h3 className="seccion-titulo">Por activo (top 10)</h3><BarrasLista onAbrir={(d) => abrir(`/activos/${d.clave}`)} datos={i.costos.porActivo.map((x) => ({ ...x, n: x.total }))} formato={pesos} /></div>}
                </div>
              )}
            </Panel>}
          </>
        )}
      </div>
      {verFiltros && (
        <Modal titulo="Filtros" sinPreguntar onCerrar={() => setVerFiltros(false)} pie={<><button className="btn" onClick={() => fijar({ unidad: '', categoria: '', prioridad: '', operador: '' })}>Limpiar</button><button className="btn btn-primario" onClick={() => setVerFiltros(false)}>Ver informe</button></>}>
          <div className="rejilla-campos">
            <label className="campo"><span>Desde</span><input className="entrada" type="date" value={f.desde} max={f.hasta} onChange={(e) => e.target.value && fijar({ desde: e.target.value })} /></label>
            <label className="campo"><span>Hasta</span><input className="entrada" type="date" value={f.hasta} min={f.desde} onChange={(e) => e.target.value && fijar({ hasta: e.target.value })} /></label>
          </div>
          {catalogo.unidades.length > 1 && <label className="campo"><span>Motel</span>
            <select className="entrada" value={f.unidad} onChange={(e) => fijar({ unidad: e.target.value })}><option value="">Todos</option>{catalogo.unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
          <label className="campo"><span>Categoría</span>
            <select className="entrada" value={f.categoria} onChange={(e) => fijar({ categoria: e.target.value })}><option value="">Todas</option>{catalogo.categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
          <label className="campo"><span>Urgencia</span>
            <select className="entrada" value={f.prioridad} onChange={(e) => fijar({ prioridad: e.target.value })}><option value="">Todas</option>{catalogo.prioridades.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}</select></label>
          <label className="campo"><span>Técnico</span>
            <select className="entrada" value={f.operador} onChange={(e) => fijar({ operador: e.target.value })}><option value="">Todos</option>{(i?.operadoresFiltro || []).map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
        </Modal>
      )}
    </>
  );
}

/** §10 Los pendientes que forman un número o una barra. Es una pantalla propia: «Atrás» vuelve al informe, en el mismo punto. */
export function ListaInforme() {
  const { catalogo } = useApp();
  const [p, setP] = useSearchParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const { titulo, series, ...f } = Object.fromEntries(p);
  const consulta = qs(f);
  useEffect(() => { setD(null); api.get(`/api/informes/lista?${consulta}`).then((x) => { setD(x); setError(''); }).catch((e) => setError(e.message)); }, [consulta]);
  const filtros = textoFiltros(f, catalogo);
  return (
    <>
      <Cabecera titulo={titulo || 'Pendientes'} volver="/informes" sub={`${formatoFecha(f.desde)} a ${formatoFecha(f.hasta)}${filtros ? ` · ${filtros}` : ''}`} />
      <div className="contenido estrecho">
        {series && <Pestanas valor={f.grupo} onCambio={(k) => { p.set('grupo', k); setP(p, { replace: true }); }} opciones={[['serieReportados', 'Reportados'], ['serieCerrados', 'Cerrados']]} />}
        {error ? <div className="banda peligro">{error}</div> : !d ? <Cargando /> : !d.filas.length ? <div className="panel"><Vacio titulo="Ningún pendiente" /></div> : <>
          <p className="peq suave">{plural(d.total, 'pendiente', 'pendientes')}{d.total > d.filas.length ? `, se ven los ${d.filas.length} más recientes` : ''}</p>
          <div className="panel panel-cuerpo">{d.filas.map((r) => <FilaEnlace key={r.id} to={`/pendiente/${r.id}`} serie={d.filas.map((x) => `/pendiente/${x.id}`)} titulo={r.titulo}
            nota={<><NombreMotel id={r.unidadId} nombre={r.unidad} /> · {lugarCorto(r)} · {formatoFecha(r.creado)}{r.costo > 0 ? ` · ${pesos(r.costo)}` : ''}</>} der={<PillEstado estado={r.estado} />} />)}</div>
        </>}
      </div>
    </>
  );
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const nombreMes = (c) => `${MESES_CORTOS[Number(c.slice(5, 7)) - 1]} ${c.slice(0, 4)}`;

/** 7.8 Comparación entre moteles: mismas métricas lado a lado; se resalta el mejor y el peor de cada columna. */
function Comparativo({ filas, ver }) {
  const COLS = [
    { k: 'reportados', t: 'Reportados', f: (v) => numero(v) },
    { k: 'cerrados', t: 'Cerrados', f: (v) => numero(v), mejor: 'alto' },
    { k: 'abiertos', t: 'Abiertos', f: (v) => numero(v), mejor: 'bajo' },
    { k: 'porVerificar', t: 'Por revisar', f: (v) => numero(v), mejor: 'bajo' },
    { k: 'vencidos', t: 'Vencidos', f: (v) => numero(v), mejor: 'bajo' },
    { k: 'cumplimiento', t: 'Cumplimiento', f: (v) => (v == null ? '—' : `${numero(v, 1)} %`), mejor: 'alto' },
    { k: 'promedioSolucion', t: 'Solución prom.', f: (v) => horas(v), mejor: 'bajo' },
    { k: 'reabiertos', t: 'Reabiertos', f: (v) => numero(v), mejor: 'bajo' },
    { k: 'horasFueraServicio', t: 'Fuera de serv.', f: (v) => `${numero(v, 1)} h`, mejor: 'bajo' },
    ...(filas.some((x) => x.ventaPerdida != null) ? [{ k: 'ventaPerdida', t: 'Venta perdida', f: pesos, mejor: 'bajo' }] : []),
    ...(filas.some((x) => x.costo != null) ? [{ k: 'costo', t: 'Costo', f: pesos }] : []),
  ];
  const marca = (c, v) => {
    if (!c.mejor || v == null) return '';
    const vals = filas.map((x) => x[c.k]).filter((x) => x != null);
    if (vals.length < 2 || Math.min(...vals) === Math.max(...vals)) return '';
    const mejor = c.mejor === 'alto' ? Math.max(...vals) : Math.min(...vals), peor = c.mejor === 'alto' ? Math.min(...vals) : Math.max(...vals);
    return v === mejor ? 'texto-bien negrita' : v === peor ? 'texto-alta negrita' : '';
  };
  return (
    <Panel titulo="Comparación entre moteles" nota="Verde: el mejor de la columna · rojo: el que más necesita atención">
      <div className="tabla-envoltura"><table className="tabla apretada">
        <thead><tr><th>Motel</th>{COLS.map((c) => <th key={c.k} className="der">{c.t}</th>)}</tr></thead>
        <tbody>{filas.map((x) => <tr key={x.unidadId}><td><NombreMotel id={x.unidadId} nombre={x.unidad} /></td>{COLS.map((c) => <td key={c.k} className={`der num ${marca(c, x[c.k])}`}>{['reportados', 'cerrados', 'abiertos', 'porVerificar', 'vencidos', 'reabiertos'].includes(c.k) && x[c.k] > 0 ? <button className="enlace" onClick={() => ver(`${x.unidad}: ${c.t.toLowerCase()}`, c.k, null, { unidad: x.unidadId })}>{c.f(x[c.k])}</button> : c.f(x[c.k])}</td>)}</tr>)}</tbody>
      </table></div>
    </Panel>
  );
}

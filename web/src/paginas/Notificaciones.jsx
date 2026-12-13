// Campanita: las mismas notificaciones del push, por si el celular no lo permite.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, useEvento } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Vacio, useAvisos } from '../ui/componentes.jsx';
import { hace } from '@logica/fechas.js';
import { estadoPush, activarPush } from '../pwa.js';

const ICONO = { muy_urgente: 'alerta', asignado: 'persona', terminado: 'check', vencido: 'reloj', reabierto: 'deshacer', sin_asignar: 'personas', compromiso: 'pausa',
  tarea_proxima: 'calendario', tarea_vencida: 'calendario', tarea_terminada: 'check', repuesto_bajo: 'caja', herramienta_sin_devolver: 'martillo', calibracion: 'medidor' };
const GRUPOS = [['', 'Todos'], ['pendientes', 'Pendientes'], ['cronograma', 'Cronograma'], ['inventario', 'Repuestos y herramientas']];

export default function Notificaciones() {
  const { setNoLeidas, ahora } = useApp();
  const nav = useNavigate();
  const avisar = useAvisos();
  const [d, setD] = useState(null);
  const [push, setPush] = useState(null);
  const [grupo, setGrupo] = useState('');
  const [unidad, setUnidad] = useState('');
  const [soloNoLeidas, setSoloNoLeidas] = useState(false);
  const cargar = useCallback(() => {
    const q = new URLSearchParams({ ...(grupo && { grupo }), ...(unidad && { unidad }), ...(soloNoLeidas && { noLeidas: '1' }) });
    return api.get(`/api/notificaciones?${q}`).then((x) => { setD(x); setNoLeidas(x.noLeidas); }).catch(() => {});
  }, [setNoLeidas, grupo, unidad, soloNoLeidas]);
  useEffect(() => { cargar(); estadoPush().then(setPush); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'notificacion', cargar);

  const abrir = async (n) => {
    if (!n.leida) api.post('/api/notificaciones/leer', { ids: [n.id] }).then(cargar).catch(() => {});
    if (n.reporteId) nav(`/pendiente/${n.reporteId}`);
    else if (n.enlace?.startsWith('/')) nav(n.enlace);
  };
  const leerTodas = async () => { await api.post('/api/notificaciones/leer', {}); cargar(); };
  const leerUna = async (n) => { await api.post('/api/notificaciones/leer', { ids: [n.id] }).catch(() => {}); cargar(); };
  const activar = async () => {
    try { await activarPush(); setPush(await estadoPush()); avisar('Avisos activados en este celular.'); } catch (e) { avisar(e.message, 'error'); }
  };

  return (
    <>
      <Cabecera titulo="Avisos" sub={d ? (d.noLeidas ? `${d.noLeidas} sin leer` : 'Todo leído') : ' '}>
        {d?.noLeidas > 0 && <button className="btn btn-chico" onClick={leerTodas}><Icon n="doblecheck" t={16} />Marcar leídas</button>}
      </Cabecera>
      <div className="contenido estrecho">
        {push && push.estado !== 'activo' && (
          <div className="panel panel-cuerpo pila-chica">
            <strong><Icon n="campana" t={18} style={{ verticalAlign: '-3px' }} /> Avisos en el celular</strong>
            {push.estado === 'no-soportado' ? <p className="peq suave">{push.motivo}</p>
              : push.estado === 'bloqueado' ? <p className="peq suave">Los avisos están bloqueados para esta página. Actívelos en los permisos del navegador.</p>
                : <><p className="peq suave">Reciba los pendientes muy urgentes, lo que le asignen y lo que termine sin tener la app abierta.</p>
                  <button className="btn btn-primario" onClick={activar}><Icon n="campana" />Activar avisos</button></>}
          </div>
        )}
        <div className="fila envolver filtros-avisos">
          <div className="segmentado" role="tablist" aria-label="Tipo de aviso">
            {GRUPOS.map(([k, t]) => <button key={k} role="tab" aria-selected={grupo === k} className={grupo === k ? 'activo' : ''} onClick={() => setGrupo(k)}>{t}</button>)}
          </div>
          {d?.unidades?.length > 1 && (
            <select className="entrada" style={{ width: 'auto' }} value={unidad} onChange={(e) => setUnidad(e.target.value)} aria-label="Unidad de negocio">
              <option value="">Todas las unidades</option>{d.unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
          )}
          <label className="check-linea"><input type="checkbox" checked={soloNoLeidas} onChange={(e) => setSoloNoLeidas(e.target.checked)} />Solo sin leer</label>
        </div>
        {!d ? <Cargando /> : !d.filas.length ? <div className="panel"><Vacio icono="campana" titulo="Sin avisos" texto="Aquí verá los pendientes muy urgentes, lo que le asignen, lo terminado por verificar y lo vencido." /></div> : (
          <div className="panel notis">
            {d.filas.map((n) => (
              <div key={n.id} className={`noti ${n.leida ? '' : 'no-leida'} ${n.resuelta ? 'resuelta' : ''} ${n.tipo}`}>
                <button className="noti-abrir" onClick={() => abrir(n)}>
                  <span className="icono-noti"><Icon n={ICONO[n.tipo] || 'campana'} t={18} /></span>
                  <span className="crece"><strong style={{ display: 'block' }}>{n.titulo}</strong><span className="peq suave">{n.texto}</span>
                    <span className="mini tenue" style={{ display: 'block' }}>
                      {n.resuelta && <span className="pill estado-verificado" style={{ marginRight: 6 }}>Resuelto</span>}
                      {n.unidad && `${n.unidad} · `}{n.veces > 1 ? `Actualizado ${hace(n.actualizado, ahora)}` : hace(n.creado, ahora)}
                    </span></span>
                </button>
                {!n.leida && <button className="btn btn-chico noti-leer" onClick={() => leerUna(n)} aria-label={`Marcar como leído: ${n.titulo}`}><Icon n="check" t={16} />Leído</button>}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

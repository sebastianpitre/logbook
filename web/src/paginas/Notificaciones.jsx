// Campanita: las mismas notificaciones del push, por si el celular no lo permite.
import { useJalarParaActualizar } from '../ui/jalar.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, useEvento, useUnidadPantalla } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Vacio, useAvisos } from '../ui/componentes.jsx';
import { NombreMotel, estiloMotel } from '../ui/motel.jsx';
import { useAbrir } from '../ui/ventana.jsx';
import { hace } from '@logica/fechas.js';
import { estadoPush, activarPush } from '../pwa.js';

const ICONO = { muy_urgente: 'alerta', asignado: 'persona', terminado: 'check', vencido: 'reloj', reabierto: 'deshacer', sin_asignar: 'personas', compromiso: 'pausa',
  tarea_proxima: 'calendario', tarea_vencida: 'calendario', tarea_terminada: 'check', repuesto_bajo: 'caja', herramienta_sin_devolver: 'martillo', calibracion: 'medidor', usuario_bloqueado: 'candado' };
const GRUPOS = [['', 'Todos'], ['pendientes', 'Pendientes'], ['cronograma', 'Cronograma'], ['inventario', 'Repuestos y herramientas']];

/** El título llega empezando por el motel (así se ve en el celular); aquí el motel ya va aparte, con su color. */
const sinMotel = (n) => (n.unidad && n.titulo.toLowerCase().startsWith(`${n.unidad.toLowerCase()} · `) ? n.titulo.slice(n.unidad.length + 3) : n.titulo);

export default function Notificaciones() {
  const { setNoLeidas, ahora } = useApp();
  const abrirFicha = useAbrir();
  const nav = useNavigate();
  const avisar = useAvisos();
  const [d, setD] = useState(null);
  const [push, setPush] = useState(null);
  const [grupo, setGrupo] = useState('');
  const [unidadId, setUnidad] = useUnidadPantalla();
  const unidad = unidadId ? String(unidadId) : '';
  const [soloNoLeidas, setSoloNoLeidas] = useState(false);
  const cargar = useCallback(() => {
    const q = new URLSearchParams({ ...(grupo && { grupo }), ...(unidad && { unidad }), ...(soloNoLeidas && { noLeidas: '1' }) });
    return api.get(`/api/notificaciones?${q}`).then((x) => { setD(x); setNoLeidas(x.noLeidas); }).catch(() => {});
  }, [setNoLeidas, grupo, unidad, soloNoLeidas]);
  useEffect(() => { cargar(); estadoPush().then(setPush); }, [cargar]);
  const indicadorJalar = useJalarParaActualizar(cargar);
  useEvento((e) => !e || e.tipo === 'notificacion', cargar);

  // Las fichas se abren en ventana sobre los avisos; las demás, como página
  const irA = (ruta) => (/^\/(pendiente|activos|herramienta|rutina|ubicacion)\//.test(ruta) ? abrirFicha(ruta) : nav(ruta));
  const abrir = async (n) => {
    if (!n.leida) api.post('/api/notificaciones/leer', { ids: [n.id] }).then(cargar).catch(() => {});
    const ruta = n.reporteId ? `/pendiente/${n.reporteId}` : n.enlace;
    if (ruta?.startsWith('/')) irA(ruta);
  };
  const desbloquear = async (n) => {
    const id = Number(new URLSearchParams(n.enlace.split('?')[1]).get('id'));
    try { await api.post(`/api/usuarios/${id}/desbloquear`); avisar('Usuario desbloqueado: ya puede volver a intentar.'); await api.post('/api/notificaciones/leer', { ids: [n.id] }); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const leerTodas = async () => { await api.post('/api/notificaciones/leer', {}); cargar(); };
  const leerUna = async (n) => { await api.post('/api/notificaciones/leer', { ids: [n.id] }).catch(() => {}); cargar(); };
  const activar = async () => {
    try { await activarPush(); setPush(await estadoPush()); avisar('Avisos activados en este celular.'); } catch (e) { avisar(e.message, 'error'); }
  };

  return (
    <>
      {indicadorJalar}
      <Cabecera titulo="Avisos" sub={d ? (d.noLeidasVista ? `${d.noLeidasVista} sin leer` : 'Todo leído') : ' '}>
        {d?.noLeidas > 0 && <button className="btn btn-chico" onClick={leerTodas}><Icon n="doblecheck" t={16} />Marcar leídas</button>}
      </Cabecera>
      <div className="contenido estrecho">
        {/* 13.4 Mientras los avisos no estén activados, una franja corta (no una tarjeta grande); activados, no se muestra */}
        {push && push.estado !== 'activo' && (
          <div className="panel aviso-push">
            <Icon n="campana" t={20} />
            <span className="crece peq">{push.estado === 'no-soportado' ? push.motivo
              : push.estado === 'bloqueado' ? 'Avisos en el celular bloqueados: actívelos en los permisos del navegador.'
                : 'Reciba los avisos urgentes aunque no tenga la app abierta.'}</span>
            {push.estado !== 'no-soportado' && push.estado !== 'bloqueado' && <button className="btn btn-primario btn-chico" onClick={activar}>Activar</button>}
          </div>
        )}
        <div className="filtros-avisos">
          <div className="segmentado" role="tablist" aria-label="Tipo de aviso">
            {GRUPOS.map(([k, t]) => <button key={k} role="tab" aria-selected={grupo === k} className={grupo === k ? 'activo' : ''} onClick={() => setGrupo(k)}>{t}</button>)}
          </div>
          {d?.unidades?.length > 1 && (
            <select className="entrada" style={{ width: 'auto' }} value={unidad} onChange={(e) => setUnidad(Number(e.target.value) || null)} aria-label="Motel">
              <option value="">Todos los moteles</option>{d.unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
          )}
          <label className="interruptor compacto"><span>Solo sin leer</span><input type="checkbox" role="switch" checked={soloNoLeidas} onChange={(e) => setSoloNoLeidas(e.target.checked)} /></label>
        </div>
        {!d ? <Cargando /> : !d.filas.length ? <div className="panel"><Vacio icono="campana" titulo={soloNoLeidas ? 'Nada sin leer' : 'Sin avisos'} texto="Aquí verá los pendientes muy urgentes, lo que le asignen, lo terminado por verificar y lo vencido." /></div> : (
          <div className="panel notis">
            {d.filas.map((n) => (
              <div key={n.id} className={`noti ${n.leida ? '' : 'no-leida'} ${n.resuelta ? 'resuelta' : ''} ${n.tipo} ${n.color ? 'con-motel' : ''}`} style={n.color ? estiloMotel(n.color) : undefined} data-ir={n.reporteId ? `/pendiente/${n.reporteId}` : undefined}>
                <button className="noti-abrir" onClick={() => abrir(n)}>
                  <span className="icono-noti"><Icon n={ICONO[n.tipo] || 'campana'} t={18} /></span>
                  <span className="crece">{n.unidad && <NombreMotel id={n.unidadId} nombre={n.unidad} color={n.color} />}<strong style={{ display: 'block' }}>{sinMotel(n)}</strong><span className="peq suave">{n.texto}</span>
                    <span className="mini tenue" style={{ display: 'block' }}>
                      {n.resuelta && <span className="pill estado-verificado" style={{ marginRight: 6 }}>Resuelto</span>}
                      {n.veces > 1 ? `Actualizado ${hace(n.actualizado, ahora)}` : hace(n.creado, ahora)}
                    </span></span>
                </button>
                {n.tipo === 'usuario_bloqueado' && !n.resuelta && <button className="btn btn-chico btn-primario noti-leer" onClick={() => desbloquear(n)}><Icon n="bloqueo" t={16} />Desbloquear</button>}
                {!n.leida && <button className="btn btn-chico noti-leer" onClick={() => leerUna(n)} aria-label={`Marcar como leído: ${n.titulo}`}><Icon n="check" t={16} />Leído</button>}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

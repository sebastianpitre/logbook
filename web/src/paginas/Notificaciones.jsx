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
import { EtiquetaUrgencia } from '../ui/urgencia.jsx';
import { useAbrir } from '../ui/ventana.jsx';
import { Elegir, PasosAvisos, Pestanas } from '../ui/piezas.jsx';
import { fechaBogota, hace, hoyBogota, sumarDias } from '@logica/fechas.js';
import { estadoPush, activarPush } from '../pwa.js';

const ICONO = { muy_urgente: 'alerta', asignado: 'persona', terminado: 'check', vencido: 'reloj', reabierto: 'deshacer', devuelto: 'deshacer', sin_asignar: 'personas', compromiso: 'pausa',
  tarea_proxima: 'calendario', tarea_vencida: 'calendario', tarea_terminada: 'check', repuesto_bajo: 'caja', herramienta_sin_devolver: 'martillo', calibracion: 'medidor', usuario_bloqueado: 'candado', error_app: 'alerta', respaldo: 'nube' };
const GRUPOS = [['', 'Todos'], ['pendientes', 'Pendientes'], ['cronograma', 'Cronograma'], ['inventario', 'Repuestos y herramientas']];

/** El título llega empezando por el motel (así se ve en el celular); aquí el motel ya va aparte, con su color. */
const sinMotel = (n) => (n.unidad && n.titulo.toLowerCase().startsWith(`${n.unidad.toLowerCase()} · `) ? n.titulo.slice(n.unidad.length + 3) : n.titulo);

/** §9.5 Hoy, Ayer y Antes, según el último movimiento del aviso. */
function porDia(filas) {
  const hoy = hoyBogota(), ayer = sumarDias(hoy, -1);
  const dia = (n) => { const f = fechaBogota(n.actualizado || n.creado); return f >= hoy ? 'Hoy' : f === ayer ? 'Ayer' : 'Antes'; };
  return ['Hoy', 'Ayer', 'Antes'].map((k) => [k, filas.filter((n) => dia(n) === k)]).filter(([, l]) => l.length);
}

export default function Notificaciones() {
  const { setNoLeidas, ahora } = useApp();
  const abrirFicha = useAbrir();
  const nav = useNavigate();
  const avisar = useAvisos();
  const [d, setD] = useState(null);
  const [push, setPush] = useState(null);
  const [vista, setVista] = useState('activas');
  const [grupo, setGrupo] = useState('');
  const [unidadId, setUnidad] = useUnidadPantalla();
  const unidad = unidadId ? String(unidadId) : '';
  const [soloNoLeidas, setSoloNoLeidas] = useState(false);
  const cargar = useCallback(() => {
    const q = new URLSearchParams({ vista, ...(grupo && { grupo }), ...(unidad && { unidad }), ...(soloNoLeidas && { noLeidas: '1' }) });
    return api.get(`/api/notificaciones?${q}`).then((x) => { setD(x); setNoLeidas(x.noLeidas); }).catch(() => {});
  }, [setNoLeidas, vista, grupo, unidad, soloNoLeidas]);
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
      <Cabecera titulo="Avisos" sub={d ? (d.noLeidas ? `${d.noLeidas} sin leer` : 'Todo leído') : ' '}
        mas={[{ i: 'doblecheck', t: 'Marcar todos como leídos', onClick: leerTodas, off: d?.noLeidas ? null : 'Todo leído' },
          { i: 'filtro', t: soloNoLeidas ? 'Ver también los leídos' : 'Ver solo sin leer', onClick: () => setSoloNoLeidas(!soloNoLeidas) }]} />
      <div className="contenido estrecho">
        {/* 13.4 Mientras los avisos no estén activados, una franja corta; activados, no se muestra */}
        {push && push.estado !== 'activo' && (push.estado === 'bloqueado' ? <div className="panel panel-cuerpo"><PasosAvisos /></div> : (
          <div className="panel aviso-push">
            <Icon n="campana" t={20} />
            <span className="crece peq">{push.estado === 'no-soportado' ? push.motivo : 'Reciba los avisos urgentes aunque no tenga la app abierta.'}</span>
            {push.estado !== 'no-soportado' && <button className="btn" onClick={activar}>Activar</button>}
          </div>
        ))}
        <Pestanas nombre="Avisos" valor={vista} onCambio={setVista} opciones={[['activas', 'Activos'], ['historial', 'Historial']]} />
        <div className="fila envolver">
          <Elegir titulo="Tipo de aviso" opciones={GRUPOS} valor={grupo} onCambio={setGrupo} icono="filtro" />
          {d?.unidades?.length > 1 && <Elegir titulo="Motel" opciones={[['', 'Todos los moteles'], ...d.unidades.map((u) => [u.id, u.nombre])]} valor={unidad} onCambio={(v) => setUnidad(Number(v) || null)} />}
          {soloNoLeidas && <button className="btn btn-fantasma" onClick={() => setSoloNoLeidas(false)}><Icon n="cerrar" t={14} />Solo sin leer</button>}
        </div>
        {!d ? <Cargando /> : !d.filas.length ? <div className="panel"><Vacio icono="campana" titulo={vista === 'historial' ? 'El historial está vacío' : soloNoLeidas ? 'Nada sin leer' : 'Todo al día'}
          texto={vista === 'historial' ? 'Aquí queda cada aviso cuando su pendiente se resuelve.' : 'Aquí verá lo muy urgente, lo que le asignen, lo terminado por revisar y lo vencido.'} /></div> : porDia(d.filas).map(([dia, filas]) => (
          <section key={dia} className="pila-chica">
          <h2 className="dia-avisos">{dia}</h2>
          <div className="panel notis">
            {filas.map((n) => (
              <div key={n.id} className={`noti ${n.leida ? '' : 'no-leida'} ${n.resuelta ? 'resuelta' : ''} ${n.tipo} ${n.color ? 'con-motel' : ''}`} style={n.color ? estiloMotel(n.color) : undefined} data-ir={n.reporteId ? `/pendiente/${n.reporteId}` : undefined}>
                <button className="noti-abrir" onClick={() => abrir(n)}>
                  <span className="icono-noti"><Icon n={ICONO[n.tipo] || 'campana'} t={18} /></span>
                  <span className="crece">{n.unidad && <NombreMotel id={n.unidadId} nombre={n.unidad} color={n.color} />}<strong style={{ display: 'block' }}>{sinMotel(n)}</strong><span className="peq suave">{n.texto}</span>{n.prioridad && <span className="noti-urgencia"><EtiquetaUrgencia codigo={n.prioridad} /></span>}
                    <span className="mini tenue" style={{ display: 'block' }}>
                      {n.veces > 1 ? `Actualizado ${hace(n.actualizado, ahora)}` : hace(n.creado, ahora)}
                    </span></span>
                </button>
                {n.tipo === 'usuario_bloqueado' && !n.resuelta && <button className="btn btn-chico noti-leer" onClick={() => desbloquear(n)}><Icon n="bloqueo" t={16} />Desbloquear</button>}
                {!n.leida && <button className="btn btn-chico noti-leer" onClick={() => leerUna(n)} aria-label={`Marcar como leído: ${n.titulo}`}><Icon n="check" t={16} />Leído</button>}
              </div>
            ))}
          </div>
          </section>
        ))}
      </div>
    </>
  );
}

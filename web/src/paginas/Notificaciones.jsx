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

const ICONO = { muy_urgente: 'alerta', asignado: 'persona', terminado: 'check', vencido: 'reloj', reabierto: 'deshacer', comentario: 'chat' };

export default function Notificaciones() {
  const { setNoLeidas, ahora } = useApp();
  const nav = useNavigate();
  const avisar = useAvisos();
  const [d, setD] = useState(null);
  const [push, setPush] = useState(null);
  const cargar = useCallback(() => api.get('/api/notificaciones').then((x) => { setD(x); setNoLeidas(x.noLeidas); }).catch(() => {}), [setNoLeidas]);
  useEffect(() => { cargar(); estadoPush().then(setPush); }, [cargar]);
  useEvento((e) => !e || e.tipo === 'notificacion', cargar);

  const abrir = async (n) => {
    if (!n.leida) api.post('/api/notificaciones/leer', { ids: [n.id] }).then(cargar).catch(() => {});
    if (n.reporteId) nav(`/pendiente/${n.reporteId}`);
    else if (n.enlace?.startsWith('/')) nav(n.enlace);
  };
  const leerTodas = async () => { await api.post('/api/notificaciones/leer', {}); cargar(); };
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
        {!d ? <Cargando /> : !d.filas.length ? <div className="panel"><Vacio icono="campana" titulo="Sin avisos" texto="Aquí verá los pendientes muy urgentes, lo que le asignen, lo terminado por verificar y lo vencido." /></div> : (
          <div className="panel notis">
            {d.filas.map((n) => (
              <button key={n.id} className={`noti ${n.leida ? '' : 'no-leida'} ${n.tipo}`} onClick={() => abrir(n)}>
                <span className="icono-noti"><Icon n={ICONO[n.tipo] || 'campana'} t={18} /></span>
                <span className="crece"><strong style={{ display: 'block' }}>{n.titulo}</strong><span className="peq suave">{n.texto}</span>
                  <span className="mini tenue" style={{ display: 'block' }}>{hace(n.creado, ahora)}</span></span>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

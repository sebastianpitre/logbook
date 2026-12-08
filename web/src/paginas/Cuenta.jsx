// Mi cuenta (todos): datos, tema, avisos, clave, WhatsApp y las sesiones abiertas en otros equipos (9.6).
// Desde la alerta de ingreso («No fui yo») llega aquí con ?nofui=<sesión>.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, Modal, fechaHora, useAvisos } from '../ui/componentes.jsx';
import { Cuenta as DatosCuenta } from './Configuracion.jsx';

export default function Cuenta() {
  return (
    <>
      <Cabecera titulo="Mi cuenta" />
      <div className="contenido pila">
        <DatosCuenta />
        <Sesiones />
      </div>
    </>
  );
}

function Sesiones() {
  const avisar = useAvisos();
  const { setUsuario } = useApp();
  const nav = useNavigate();
  const [p, setP] = useSearchParams();
  const [lista, setLista] = useState(null);
  const nofui = p.get('nofui');
  const cargar = useCallback(() => api.get('/api/auth/sesiones').then(setLista).catch((e) => avisar(e.message, 'error')), [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const cerrar = async (s) => {
    try { await api.del(`/api/auth/sesiones/${s.ref}`); avisar('Sesión cerrada en ese equipo.'); cargar(); } catch (e) { avisar(e.message, 'error'); }
  };
  const noFuiYo = async () => {
    try {
      await api.post('/api/auth/no-fui-yo', { ref: nofui });
      setUsuario(null);
      try { sessionStorage.setItem('logbook:aviso-ingreso', 'Cerramos ese ingreso y bloqueamos la cuenta por seguridad. La administración le ayudará a recuperarla.'); } catch { /* sin almacenamiento */ }
      nav('/ingresar');
    } catch (e) { avisar(e.message, 'error'); }
  };
  const sospechosa = nofui && lista?.find((s) => s.ref === nofui);
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Sesiones abiertas</h2><p>Puede tener una sesión en un computador y otra en un celular. Si entra desde otro equipo del mismo tipo, la anterior se cierra.</p></div></div>
      {!lista ? <Cargando /> : (
        <ul className="lista-simple panel-cuerpo">
          {lista.map((s) => (
            <li key={s.ref || s.creado}>
              <Icon n={s.tipo === 'celular' ? 'telefono' : 'tablero'} />
              <span className="crece"><strong>{s.dispositivo || 'Equipo desconocido'}</strong>{s.actual && <span className="pill estado-terminado" style={{ marginLeft: 6 }}>Este equipo</span>}
                <span className="tenue peq" style={{ display: 'block' }}>{s.tipo === 'celular' ? 'Celular' : 'Computador'} · desde {fechaHora(s.creado)}{s.ciudad ? ` · cerca de ${s.ciudad}` : ''} · último uso {fechaHora(s.ultimaActividad)}</span></span>
              {!s.actual && s.ref && <button className="btn btn-chico" onClick={() => cerrar(s)}>Cerrar</button>}
            </li>
          ))}
        </ul>
      )}
      {nofui && lista && (
        <Modal titulo="¿No fue usted?" onCerrar={() => setP({})}
          pie={<><button className="btn" onClick={() => setP({})}>Sí fui yo</button><button className="btn btn-peligro" onClick={noFuiYo}>No fui yo</button></>}>
          {sospechosa ? <p>Ingreso desde <strong>{sospechosa.dispositivo || 'un equipo desconocido'}</strong> ({sospechosa.tipo}) el {fechaHora(sospechosa.creado)}{sospechosa.ciudad ? `, cerca de ${sospechosa.ciudad}` : ''}.</p>
            : <p>Esa sesión ya no está abierta.</p>}
          <p className="peq suave" style={{ marginTop: '.5rem' }}>Si toca «No fui yo» se cierra esa sesión, su cuenta queda bloqueada y la administración del sistema recibe el aviso para ayudarle a recuperarla con una clave nueva.</p>
        </Modal>
      )}
    </section>
  );
}

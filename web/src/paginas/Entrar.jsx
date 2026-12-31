// §12 Enlace de primer ingreso (o QR): la persona crea su contraseña en su celular y, si quiere, su PIN o huella.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { recordarCuenta, useApp } from '../estado.jsx';
import { Logo } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoClave, IngresoRapido } from '../ui/ingresoRapido.jsx';
import { SegundoPaso } from './Ingreso.jsx';

export default function Entrar() {
  const { cargarSesion } = useApp();
  const nav = useNavigate();
  // El token va después del # para que no quede en registros del servidor; se borra de la dirección al abrir
  const [token] = useState(() => window.location.hash.slice(1));
  const [q, setQ] = useState(null);
  const [error, setError] = useState('');
  const [d, setD] = useState({ clave: '', repetir: '' });
  const [paso, setPaso] = useState('clave');
  const [dos, setDos] = useState(null);
  const [codigo, setCodigo] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    window.history.replaceState(window.history.state, '', '/entrar');
    api.post('/api/auth/enlace/ver', { token }).then(setQ).catch((e) => { setError(e.message); setPaso('malo'); });
  }, [token]);
  const seguir = async () => { await cargarSesion(); nav('/', { replace: true }); };
  const adentro = () => { if (q) recordarCuenta({ usuario: q.usuario, nombre: q.nombre }); setDos(null); setPaso('rapido'); };
  const hacer = async (e, fn) => {
    e.preventDefault(); setError(''); setEnviando(true);
    try { await fn(); } catch (x) { setError(x.message); } finally { setEnviando(false); }
  };
  const crear = (e) => hacer(e, async () => {
    if (d.clave.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
    if (d.clave !== d.repetir) throw new Error('Las dos contraseñas no son iguales.');
    const r = await api.post('/api/auth/enlace/usar', { token, clave: d.clave });
    if (r.dosPasos) setDos({ tipo: r.dosPasos, reto: r.reto, secreto: r.secreto, uri: r.uri }); else adentro();
  });
  return (
    <div className="ingreso">
      <section className="ingreso-arte"><h1>Bienvenido a Logbook.</h1></section>
      <section className="ingreso-forma">
        {dos ? <SegundoPaso paso={dos} codigo={codigo} setCodigo={setCodigo} error={error} enviando={enviando} onVolver={() => nav('/ingresar', { replace: true })}
          onEnviar={(e) => hacer(e, async () => { await api.post('/api/auth/dos-pasos', { reto: dos.reto, codigo: codigo.replace(/\D/g, '') }); adentro(); })} />
          : paso === 'rapido' ? <div className="pila"><div className="banda ok"><Icon n="check" /><span>Contraseña creada. Su usuario es <strong>{q.usuario}</strong>.</span></div><IngresoRapido inicial onListo={seguir} /></div>
            : paso === 'malo' ? <div className="pila"><div className="logo-ingreso"><Logo v="vertical" alto={112} alt="Logbook" /><Logo v="vertical-oscuro" alto={112} alt="Logbook" /></div><div className="banda alerta"><Icon n="info" /><span>{error}</span></div><button className="btn btn-grande" onClick={() => nav('/ingresar', { replace: true })}>Entrar con usuario y contraseña</button></div>
              : (
                <form onSubmit={crear} noValidate>
                  <div className="logo-ingreso"><Logo v="vertical" alto={112} alt="Logbook" /><Logo v="vertical-oscuro" alto={112} alt="Logbook" /></div>
                  <div><h2 style={{ fontSize: '1.45rem' }}>{q ? `Hola, ${q.nombre}` : 'Un momento…'}</h2>{q && <p className="tenue" style={{ marginTop: 4 }}>Su usuario es <strong>{q.usuario}</strong>. Cree la contraseña que solo usted conocerá.</p>}</div>
                  <input type="hidden" autoComplete="username" value={q?.usuario || ''} readOnly />
                  <CampoClave etiqueta="Nueva contraseña" valor={d.clave} onCambio={(clave) => setD({ ...d, clave })} autoComplete="new-password" nota="Mínimo 8 caracteres. No use su cédula ni su usuario." />
                  <CampoClave etiqueta="Repita la contraseña" valor={d.repetir} onCambio={(repetir) => setD({ ...d, repetir })} autoComplete="new-password" />
                  {error && <p role="alert" className="texto-alta negrita">{error}</p>}
                  <button className="btn btn-primario btn-grande" disabled={!q || enviando || !d.clave || !d.repetir}>{enviando ? 'Guardando…' : 'Crear contraseña y entrar'}</button>
                </form>
              )}
      </section>
    </div>
  );
}

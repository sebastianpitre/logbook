import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { Logo } from '../Marco.jsx';

export default function Ingreso() {
  const { usuario, cargarSesion } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const volver = typeof loc.state?.volver === 'string' && loc.state.volver.startsWith('/') && !loc.state.volver.startsWith('//') ? loc.state.volver : '/';
  const [datos, setDatos] = useState({ usuario: '', clave: '' });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  if (usuario && !usuario.sinConexion) return <Navigate to={volver} replace />;

  const enviar = async (e) => {
    e.preventDefault();
    setError(''); setEnviando(true);
    try {
      await api.post('/api/auth/login', datos);
      await cargarSesion();
      nav(volver, { replace: true });
    } catch (err) { setError(err.message); } finally { setEnviando(false); }
  };

  return (
    <div className="ingreso">
      <section className="ingreso-arte">
        <div className="fila"><Logo t={40} /><strong style={{ fontFamily: 'var(--fuente-titulo)', fontSize: '1.3rem', color: '#fff' }}>Logbook</strong></div>
        <div className="pila-chica">
          <h1>Ningún daño se pierde de vista.</h1>
          <p className="solo-escritorio" style={{ maxWidth: '46ch' }}>Reporte con foto en menos de un minuto, asigne, siga cada pendiente hasta la foto final y mida cuánto tarda el equipo en cada motel.</p>
        </div>
        <p className="peq solo-escritorio" style={{ color: '#7E8B9C' }}>Ocloudev · Mantenimiento de moteles</p>
      </section>
      <section className="ingreso-forma">
        <form onSubmit={enviar} noValidate>
          <div>
            <h2 style={{ fontSize: '1.45rem' }}>Ingresar</h2>
            <p className="tenue" style={{ marginTop: 4 }}>Su usuario es su número de cédula.</p>
          </div>
          <label className="campo"><span>Cédula</span>
            <input className="entrada" autoComplete="username" autoCapitalize="none" autoCorrect="off" value={datos.usuario} required
              onChange={(e) => setDatos({ ...datos, usuario: e.target.value })} aria-invalid={!!error} />
          </label>
          <label className="campo"><span>Contraseña</span>
            <input className="entrada" type="password" autoComplete="current-password" value={datos.clave} required
              onChange={(e) => setDatos({ ...datos, clave: e.target.value })} aria-invalid={!!error} />
          </label>
          {error && <p role="alert" style={{ color: 'var(--alta)', fontWeight: 700 }}>{error}</p>}
          <button className="btn btn-primario btn-grande" disabled={enviando || !datos.usuario || !datos.clave}>
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </button>
          <p className="tenue peq">¿Olvidó la contraseña? Pídale a gerencia (o al administrador de su motel) que la restablezca.</p>
        </form>
      </section>
    </div>
  );
}

// Ingreso: usuario (texto libre) y contraseña. Opcional: recordar el usuario en este dispositivo; las cuentas
// recordadas se muestran como accesos rápidos solo en este celular o computador (nunca una lista pública).
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, cuentasDelDispositivo, recordarCuenta, olvidarCuenta, leerLocal, guardarLocal } from '../estado.jsx';
import { Logo } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';

export default function Ingreso() {
  const { usuario, cargarSesion } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const volver = typeof loc.state?.volver === 'string' && loc.state.volver.startsWith('/') && !loc.state.volver.startsWith('//') ? loc.state.volver : '/';
  const [cuentas, setCuentas] = useState(cuentasDelDispositivo);
  const [datos, setDatos] = useState(() => ({ usuario: cuentasDelDispositivo()[0]?.usuario || '', clave: '' }));
  const [recordar, setRecordar] = useState(() => leerLocal('logbook:recordar', true) !== false);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  if (usuario && !usuario.sinConexion) return <Navigate to={volver} replace />;

  const enviar = async (e) => {
    e.preventDefault();
    setError(''); setEnviando(true);
    try {
      await api.post('/api/auth/login', datos);
      guardarLocal('logbook:recordar', recordar);
      const login = datos.usuario.trim().toLowerCase();
      if (recordar) {
        const yo = await api.get('/api/auth/yo').then((r) => r.usuario).catch(() => null);
        const previa = cuentasDelDispositivo().find((x) => x.usuario === (yo?.usuario || login));
        recordarCuenta({ usuario: yo?.usuario || login, nombre: yo?.nombre || login, compartido: yo?.compartido, nombres: previa?.nombres });
      } else olvidarCuenta(login);
      await cargarSesion();
      nav(volver, { replace: true });
    } catch (err) { setError(err.message); } finally { setEnviando(false); }
  };
  const quitar = (u) => { olvidarCuenta(u); setCuentas(cuentasDelDispositivo()); if (datos.usuario === u) setDatos({ ...datos, usuario: '' }); };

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
            <p className="tenue" style={{ marginTop: 4 }}>Use el usuario y la contraseña que le entregó gerencia.</p>
          </div>
          {cuentas.length > 0 && (
            <div className="pila-chica">
              <span className="negrita peq">Cuentas de este dispositivo</span>
              <div className="cuentas-dispositivo">
                {cuentas.map((c) => (
                  <div key={c.usuario} className="cuenta-dispositivo" aria-pressed={datos.usuario === c.usuario}>
                    <button type="button" onClick={() => { setDatos({ usuario: c.usuario, clave: '' }); setError(''); document.getElementById('clave')?.focus(); }}>
                      <Icon n={c.compartido ? 'personas' : 'persona'} t={18} />
                      <span><strong>{c.nombre}</strong><small>{c.usuario}</small></span>
                    </button>
                    <button type="button" className="quitar" onClick={() => quitar(c.usuario)} aria-label={`Olvidar ${c.usuario} en este dispositivo`}><Icon n="cerrar" t={14} /></button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <label className="campo"><span>Usuario</span>
            <input className="entrada" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={datos.usuario} required
              placeholder="ej. recepcion.aladdin" onChange={(e) => setDatos({ ...datos, usuario: e.target.value })} aria-invalid={!!error} />
          </label>
          <label className="campo"><span>Contraseña</span>
            <input id="clave" className="entrada" type="password" autoComplete="current-password" value={datos.clave} required
              onChange={(e) => setDatos({ ...datos, clave: e.target.value })} aria-invalid={!!error} />
          </label>
          <label className="casilla-check"><input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />Recordar usuario en este dispositivo</label>
          {error && <p role="alert" style={{ color: 'var(--alta)', fontWeight: 700 }}>{error}</p>}
          <button className="btn btn-primario btn-grande" disabled={enviando || !datos.usuario || !datos.clave}>
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </button>
          <p className="tenue peq">¿Olvidó la contraseña? Pídale a gerencia que la restablezca. Después de 5 intentos fallidos el usuario se bloquea 15 minutos.</p>
        </form>
      </section>
    </div>
  );
}

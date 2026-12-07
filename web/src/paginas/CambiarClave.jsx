import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { useAvisos } from '../ui/componentes.jsx';
import { Logo } from '../Marco.jsx';

/** Formulario de cambio de contraseña. `obligatorio`: primer ingreso o clave restablecida (pantalla completa). */
export function FormClave({ alTerminar }) {
  const avisar = useAvisos();
  const [d, setD] = useState({ actual: '', nueva: '', repetir: '' });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviar = async (e) => {
    e.preventDefault();
    setError('');
    if (d.nueva.length < 8) return setError('La nueva contraseña debe tener al menos 8 caracteres.');
    if (d.nueva !== d.repetir) return setError('Las dos contraseñas nuevas no coinciden.');
    setEnviando(true);
    try {
      await api.put('/api/auth/clave', { actual: d.actual, nueva: d.nueva });
      avisar('Contraseña cambiada.');
      setD({ actual: '', nueva: '', repetir: '' });
      await alTerminar?.();
    } catch (err) { setError(err.message); } finally { setEnviando(false); }
  };
  return (
    <form onSubmit={enviar} className="pila" noValidate>
      <label className="campo"><span>Contraseña actual</span>
        <input className="entrada" type="password" autoComplete="current-password" value={d.actual} onChange={(e) => setD({ ...d, actual: e.target.value })} />
      </label>
      <label className="campo"><span>Nueva contraseña</span>
        <input className="entrada" type="password" autoComplete="new-password" value={d.nueva} onChange={(e) => setD({ ...d, nueva: e.target.value })} />
        <small>Mínimo 8 caracteres. No use su cédula ni su usuario.</small>
      </label>
      <label className="campo"><span>Repita la nueva contraseña</span>
        <input className="entrada" type="password" autoComplete="new-password" value={d.repetir} onChange={(e) => setD({ ...d, repetir: e.target.value })} />
      </label>
      {error && <p role="alert" style={{ color: 'var(--alta)', fontWeight: 700 }}>{error}</p>}
      <button className="btn btn-primario btn-grande btn-bloque" disabled={enviando || !d.actual || !d.nueva}>{enviando ? 'Guardando…' : 'Cambiar contraseña'}</button>
    </form>
  );
}

export default function CambiarClave() {
  const { usuario, cargarSesion, setUsuario } = useApp();
  const salir = async () => { await api.post('/api/auth/logout').catch(() => {}); setUsuario(null); };
  return (
    <div className="ingreso">
      <section className="ingreso-arte">
        <div className="fila"><Logo t={40} /><strong style={{ fontFamily: 'var(--fuente-titulo)', fontSize: '1.3rem', color: '#fff' }}>Logbook</strong></div>
        <div className="pila-chica">
          <h1>Hola, {usuario?.nombre?.split(' ')[0]}.</h1>
          <p>Antes de empezar, cambie la contraseña inicial por una que solo usted conozca.</p>
        </div>
      </section>
      <section className="ingreso-forma">
        <div style={{ maxWidth: 380, margin: '0 auto', width: '100%' }} className="pila">
          <h2 style={{ fontSize: '1.35rem' }}>Cambiar contraseña</h2>
          <FormClave alTerminar={cargarSesion} />
          <button className="btn btn-fantasma btn-bloque" onClick={salir}>Salir</button>
        </div>
      </section>
    </div>
  );
}

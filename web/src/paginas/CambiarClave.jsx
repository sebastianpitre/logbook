import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../estado.jsx';
import { useAvisos } from '../ui/componentes.jsx';
import { CampoClave } from '../ui/ingresoRapido.jsx';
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
      <CampoClave etiqueta="Contraseña actual" valor={d.actual} onCambio={(actual) => setD({ ...d, actual })} autoComplete="current-password" />
      <CampoClave etiqueta="Nueva contraseña" valor={d.nueva} onCambio={(nueva) => setD({ ...d, nueva })} autoComplete="new-password" nota="Mínimo 8 caracteres. No use su cédula ni su usuario." />
      <CampoClave etiqueta="Repita la nueva contraseña" valor={d.repetir} onCambio={(repetir) => setD({ ...d, repetir })} autoComplete="new-password" />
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
        <Logo v="horizontal-oscuro" alto={48} alt="Logbook" />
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

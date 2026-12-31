// §12 Piezas del ingreso: contraseña con «ojo», PIN de 6 dígitos y activación de PIN y huella en este celular.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { useAvisos } from './componentes.jsx';
import { activarHuella, hayHuella } from './huella.js';

/** Campo de contraseña que se puede mostrar para revisar lo escrito. */
export function CampoClave({ etiqueta, valor, onCambio, nota, ...resto }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="campo">
      <label className="campo"><span>{etiqueta}</span>
        <span className="con-ojo">
          <input className="entrada" type={ver ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} value={valor} onChange={(e) => onCambio(e.target.value)} {...resto} />
          <button type="button" className="ojo" onClick={() => setVer(!ver)} aria-pressed={ver} aria-label={ver ? 'Ocultar la contraseña' : 'Mostrar la contraseña'}><Icon n={ver ? 'ojocerrado' : 'ojo'} t={20} /></button>
        </span>
      </label>
      {nota && <small className="tenue">{nota}</small>}
    </div>
  );
}

export function CampoPin({ etiqueta = 'PIN de 6 números', valor, onCambio, ...resto }) {
  return (
    <label className="campo"><span>{etiqueta}</span>
      <input className="entrada entrada-pin" type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={6} value={valor} onChange={(e) => onCambio(e.target.value.replace(/\D/g, '').slice(0, 6))} {...resto} />
    </label>
  );
}

/** Crear el PIN: se escribe dos veces. */
export function FormPin({ onListo, onCancelar }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [error, setError] = useState('');
  const guardar = async (e) => {
    e.preventDefault();
    if (a !== b) { setError('Los dos PIN no son iguales.'); return; }
    try { await api.put('/api/auth/pin', { pin: a }); onListo(); } catch (x) { setError(x.message); }
  };
  return (
    <form className="pila" onSubmit={guardar} noValidate>
      <CampoPin valor={a} onCambio={setA} autoFocus /><CampoPin etiqueta="Repita el PIN" valor={b} onCambio={setB} />
      {error && <p role="alert" className="texto-alta negrita">{error}</p>}
      <div className="fila envolver"><button className="btn btn-primario" disabled={a.length !== 6 || b.length !== 6}>Guardar PIN</button>{onCancelar && <button type="button" className="btn btn-fantasma" onClick={onCancelar}>Cancelar</button>}</div>
    </form>
  );
}

/** Panel de «Mi cuenta»: PIN y huella de este celular. En el computador no se ofrece. */
export function IngresoRapido({ inicial = false, onListo }) {
  const avisar = useAvisos();
  const [e, setE] = useState(null);
  const [huella, setHuella] = useState(false);
  const [creando, setCreando] = useState(false);
  const cargar = useCallback(() => api.get('/api/auth/rapido').then(setE).catch(() => setE({ disponible: false })), []);
  useEffect(() => { cargar(); hayHuella().then(setHuella); }, [cargar]);
  useEffect(() => { if (inicial && e && !e.disponible) onListo?.(); }, [e, inicial, onListo]);
  if (!e?.disponible) return null;
  const hacer = async (fn, ok) => { try { await fn(); avisar(ok); await cargar(); } catch (x) { avisar(x.message, 'error'); } };
  return (
    <section className={inicial ? 'pila' : 'panel panel-cuerpo pila'}>
      <div><h2>Entrar más rápido en este celular</h2><p className="peq suave">Solo sirve en este celular. La contraseña sigue funcionando.</p></div>
      {huella && (e.huella
        ? <div className="fila-entre"><span className="fila"><Icon n="check" />Huella o rostro activado</span><button className="btn btn-chico" onClick={() => hacer(() => api.del('/api/auth/huella'), 'Huella desactivada.')}>Quitar</button></div>
        : <button className="btn btn-grande btn-izq" onClick={() => hacer(activarHuella, 'Listo: la próxima vez entre con su huella o su rostro.')}><Icon n="huella" />Activar huella o rostro</button>)}
      {creando ? <FormPin onListo={() => { setCreando(false); avisar('PIN guardado.'); cargar(); }} onCancelar={() => setCreando(false)} />
        : e.pin ? <div className="fila-entre envolver"><span className="fila"><Icon n="check" />PIN activado</span><span className="fila"><button className="btn btn-chico" onClick={() => setCreando(true)}>Cambiar</button><button className="btn btn-chico" onClick={() => hacer(() => api.del('/api/auth/pin'), 'PIN quitado.')}>Quitar</button></span></div>
          : <button className="btn btn-grande btn-izq" onClick={() => setCreando(true)}><Icon n="candado" />Crear PIN de 6 números</button>}
      {inicial && <button className={`btn btn-grande ${e.pin || e.huella ? 'btn-primario' : 'btn-fantasma'}`} onClick={onListo}>{e.pin || e.huella ? 'Entrar a Logbook' : 'Ahora no'}</button>}
    </section>
  );
}

// Ingreso: usuario (texto libre) y contraseña. Opcional: recordar el usuario en este dispositivo; las cuentas
// recordadas se muestran como accesos rápidos solo en este celular o computador (nunca una lista pública).
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp, cuentasDelDispositivo, recordarCuenta, olvidarCuenta, leerLocal, guardarLocal } from '../estado.jsx';
import { Logo } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { CampoClave, CampoPin } from '../ui/ingresoRapido.jsx';
import { entrarConHuella, hayHuella } from '../ui/huella.js';
import { BotonApk, GuiaIphone } from '../ui/apk.jsx';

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
  // Segundo paso (9.6.6): { tipo: 'configurar' | 'codigo', reto, secreto?, uri? }
  const [paso, setPaso] = useState(null);
  const [codigo, setCodigo] = useState('');
  // §12 Con qué más puede entrar cada cuenta en este celular (PIN o huella)
  const [rapidas, setRapidas] = useState([]);
  const [conHuella, setConHuella] = useState(false);
  const [modo, setModo] = useState('auto');
  const [pin, setPin] = useState('');
  useEffect(() => { api.get('/api/publico/equipo').then((r) => setRapidas(r.cuentas || [])).catch(() => {}); hayHuella().then(setConHuella); }, []);
  // 9.6.4 Por qué se cerró la sesión de este equipo (otro dispositivo, administración, bloqueo)
  const [aviso] = useState(() => { try { const t = sessionStorage.getItem('logbook:aviso-ingreso'); sessionStorage.removeItem('logbook:aviso-ingreso'); return t; } catch { return null; } });
  if (usuario && !usuario.sinConexion) return <Navigate to={volver} replace />;

  const terminar = async () => {
    guardarLocal('logbook:recordar', recordar);
    const login = datos.usuario.trim().toLowerCase().replace(/\s+/g, ' ');
    const yo = await api.get('/api/auth/yo').then((r) => r.usuario).catch(() => null);
    if (recordar && yo?.rol !== 'superadmin') {
      const previa = cuentasDelDispositivo().find((x) => x.usuario === (yo?.usuario || login));
      recordarCuenta({ usuario: yo?.usuario || login, nombre: yo?.nombre || login, compartido: yo?.compartido, nombres: previa?.nombres });
    } else olvidarCuenta(login);
    await cargarSesion();
    nav(volver, { replace: true });
  };
  const cuenta = rapidas.find((c) => c.usuario === datos.usuario.trim().toLowerCase());
  const usaPin = !!cuenta?.pin && modo !== 'clave';
  const entrar = async (fn) => {
    setError(''); setEnviando(true);
    try {
      const r = await fn();
      if (r.dosPasos) { setPaso({ tipo: r.dosPasos, reto: r.reto, secreto: r.secreto, uri: r.uri }); setCodigo(''); return; }
      await terminar();
    } catch (err) {
      setError(err.message); setPin('');
      if (err.status === 401 && usaPin) { setModo('clave'); api.get('/api/publico/equipo').then((r) => setRapidas(r.cuentas || [])).catch(() => {}); }
    } finally { setEnviando(false); }
  };
  const enviar = (e) => { e.preventDefault(); entrar(() => (usaPin ? api.post('/api/auth/pin/entrar', { usuario: cuenta.usuario, pin }) : api.post('/api/auth/login', datos))); };
  const enviarCodigo = async (e) => {
    e.preventDefault();
    setError(''); setEnviando(true);
    try {
      await api.post('/api/auth/dos-pasos', { reto: paso.reto, codigo: codigo.replace(/\D/g, '') });
      await terminar();
    } catch (err) {
      setError(err.message);
      if (err.status === 401) { setPaso(null); setDatos({ ...datos, clave: '' }); }
    } finally { setEnviando(false); }
  };
  const quitar = (u) => { olvidarCuenta(u); setCuentas(cuentasDelDispositivo()); if (datos.usuario === u) setDatos({ ...datos, usuario: '' }); };

  return (
    <div className="ingreso">
      <section className="ingreso-arte">
        <div className="pila-chica">
          <h1>Ningún daño se pierde de vista.</h1>
          <p className="solo-escritorio" style={{ maxWidth: '46ch' }}>Reporte con foto en menos de un minuto, asigne, siga cada pendiente hasta la foto final y mida cuánto tarda el equipo en cada motel.</p>
        </div>
        <p className="peq solo-escritorio" style={{ color: '#7E8B9C' }}>Ocloudev · Mantenimiento de moteles</p>
      </section>
      <section className="ingreso-forma">
        {paso ? <SegundoPaso paso={paso} codigo={codigo} setCodigo={setCodigo} error={error} enviando={enviando} onEnviar={enviarCodigo}
          onVolver={() => { setPaso(null); setError(''); setDatos({ ...datos, clave: '' }); }} /> : (
        <form onSubmit={enviar} noValidate>
          <div className="logo-ingreso"><Logo v="vertical" alto={112} alt="Logbook" /><Logo v="vertical-oscuro" alto={112} alt="Logbook" /></div>
          <div>
            <h2 style={{ fontSize: '1.45rem' }}>Ingresar</h2>
            <p className="tenue" style={{ marginTop: 4 }}>Use el usuario y la contraseña que le entregaron.</p>
          </div>
          {aviso && <div className="banda alerta" role="status"><Icon n="info" /><span>{aviso}</span></div>}
          {cuentas.length > 0 && (
            <div className="pila-chica">
              <span className="negrita peq">Cuentas de este dispositivo</span>
              <div className="cuentas-dispositivo">
                {cuentas.map((c) => (
                  <div key={c.usuario} className="cuenta-dispositivo" aria-pressed={datos.usuario === c.usuario}>
                    <button type="button" onClick={() => { setDatos({ usuario: c.usuario, clave: '' }); setError(''); setPin(''); setModo('auto'); document.getElementById('clave')?.focus(); }}>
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
              placeholder="ej. recepcion.aladdin" onChange={(e) => { setDatos({ ...datos, usuario: e.target.value }); setModo('auto'); }} aria-invalid={!!error} />
          </label>
          {cuenta?.huella && conHuella && modo !== 'clave' && <button type="button" className="btn btn-grande" disabled={enviando} onClick={() => entrar(() => entrarConHuella(cuenta.usuario))}><Icon n="huella" />Entrar con huella o rostro</button>}
          {usaPin ? <CampoPin valor={pin} onCambio={setPin} aria-invalid={!!error} />
            : <CampoClave id="clave" etiqueta="Contraseña" valor={datos.clave} onCambio={(clave) => setDatos({ ...datos, clave })} autoComplete="current-password" required aria-invalid={!!error} />}
          {(cuenta?.pin || (cuenta?.huella && conHuella)) && <button type="button" className="enlace peq" onClick={() => { setModo(modo === 'clave' ? 'auto' : 'clave'); setError(''); }}>{modo === 'clave' ? 'Usar PIN o huella' : 'Usar la contraseña'}</button>}
          <label className="casilla-check"><input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />Recordar usuario en este dispositivo</label>
          {error && <p role="alert" style={{ color: 'var(--alta)', fontWeight: 700 }}>{error}</p>}
          <button className="btn btn-primario btn-grande" disabled={enviando || !datos.usuario || (usaPin ? pin.length !== 6 : !datos.clave)}>
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </button>
          <p className="tenue peq">¿Olvidó la contraseña? Pida a su administrador un enlace para crear una nueva.</p>
          <BotonApk />
          <GuiaIphone />
        </form>
        )}
      </section>
    </div>
  );
}

/** Código de la app autenticadora; la primera vez muestra el QR para agregar la cuenta. */
export function SegundoPaso({ paso, codigo, setCodigo, error, enviando, onEnviar, onVolver }) {
  const svg = useMemo(() => {
    if (!paso.uri) return null;
    const q = qrcode(0, 'M');
    q.addData(paso.uri);
    q.make();
    return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  }, [paso.uri]);
  return (
    <form onSubmit={onEnviar} noValidate>
      <div>
        <h2 style={{ fontSize: '1.45rem' }}>Verificación en dos pasos</h2>
        <p className="tenue" style={{ marginTop: 4 }}>{paso.tipo === 'configurar'
          ? 'Abra su app autenticadora (Google Authenticator, Microsoft Authenticator o Authy), toque «Agregar» y escanee este código. Luego escriba los 6 números que muestra.'
          : 'Escriba los 6 números que muestra su app autenticadora para Logbook.'}</p>
      </div>
      {svg && (
        <div className="pila-chica" style={{ alignItems: 'center' }}>
          <div className="qr-2p" dangerouslySetInnerHTML={{ __html: svg }} />
          <small className="tenue">¿No puede escanear? Escriba esta clave en la app: <span className="codigo" style={{ wordBreak: 'break-all' }}>{paso.secreto.replace(/(.{4})/g, '$1 ').trim()}</span></small>
        </div>
      )}
      <label className="campo"><span>Código</span>
        <input className="entrada" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={codigo} autoFocus
          onChange={(e) => setCodigo(e.target.value.replace(/[^\d ]/g, ''))} style={{ fontSize: '1.4rem', letterSpacing: '.3em', textAlign: 'center' }} aria-invalid={!!error} /></label>
      {error && <p role="alert" style={{ color: 'var(--alta)', fontWeight: 700 }}>{error}</p>}
      <button className="btn btn-primario btn-grande" disabled={enviando || codigo.replace(/\D/g, '').length !== 6}>{enviando ? 'Verificando…' : 'Verificar'}</button>
      <button type="button" className="btn btn-fantasma" onClick={onVolver}><Icon n="izq" t={16} />Volver</button>
    </form>
  );
}

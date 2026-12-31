// §12 Huella o rostro (WebAuthn): el celular guarda la llave y solo firma cuando la persona se identifica en él.
import { api } from '../api.js';

const aB64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** ¿Este celular tiene huella, rostro o bloqueo de pantalla que sirva? */
export async function hayHuella() {
  try { return !!window.PublicKeyCredential && await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}
const traducir = (e) => (['NotAllowedError', 'AbortError'].includes(e?.name) ? new Error('No se confirmó la huella o el rostro. Intente de nuevo o use otra forma de entrar.')
  : e?.name === 'InvalidStateError' ? new Error('La huella ya estaba activada en este celular.') : e);

export async function activarHuella() {
  const o = await api.post('/api/auth/huella/preparar', {});
  let c;
  try {
    c = await navigator.credentials.create({ publicKey: {
      challenge: deB64(o.reto), rp: { id: o.rpId, name: 'Logbook' }, user: { id: deB64(o.usuario.id), name: o.usuario.nombre, displayName: o.usuario.visible || o.usuario.nombre },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], timeout: 60000, attestation: 'none',
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' } } });
  } catch (e) { throw traducir(e); }
  const r = c.response, clave = r.getPublicKey?.();
  if (!clave) throw new Error('Este celular no permite usar la huella aquí. Use el PIN.');
  await api.post('/api/auth/huella/crear', { id: c.id, clientDataJSON: aB64(r.clientDataJSON), authenticatorData: aB64(r.getAuthenticatorData()), clavePublica: aB64(clave) });
}

/** Devuelve lo mismo que el ingreso con contraseña (puede pedir el segundo paso). */
export async function entrarConHuella(usuario) {
  const o = await api.post('/api/auth/huella/opciones', { usuario });
  let c;
  try {
    c = await navigator.credentials.get({ publicKey: { challenge: deB64(o.reto), rpId: o.rpId, userVerification: 'required', timeout: 60000,
      allowCredentials: o.llaves.map((id) => ({ type: 'public-key', id: deB64(id), transports: ['internal'] })) } });
  } catch (e) { throw traducir(e); }
  return api.post('/api/auth/huella/entrar', { id: c.id, clientDataJSON: aB64(c.response.clientDataJSON), authenticatorData: aB64(c.response.authenticatorData), signature: aB64(c.response.signature) });
}

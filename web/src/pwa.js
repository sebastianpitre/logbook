// PWA: service worker (app instalable, funciona sin señal) y avisos push (Web Push con claves VAPID).
import { api } from './api.js';

export function registrarServicio() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      // Guarda en el celular la página y los archivos que ya se cargaron, para abrir la app sin señal
      const urls = ['/', ...performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin) && !u.includes('/api/'))];
      (reg.active || navigator.serviceWorker.controller)?.postMessage({ tipo: 'precargar', urls });
    } catch { /* sin service worker: la app funciona igual con señal */ }
  });
}

const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/** Estado de los avisos en este dispositivo: activo, inactivo, bloqueado o no-soportado (con el motivo). */
export async function estadoPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { estado: 'no-soportado', motivo: esIOS() && !instalada()
      ? 'En iPhone los avisos solo llegan con Logbook agregado a la pantalla de inicio: toque Compartir › «Agregar a inicio» y abra la app desde ese ícono.'
      : 'Este navegador no permite avisos. Revise la campanita dentro de la app.' };
  }
  if (Notification.permission === 'denied') return { estado: 'bloqueado' };
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    return { estado: sub ? 'activo' : 'inactivo' };
  } catch { return { estado: 'inactivo' }; }
}

const aBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

export async function activarPush() {
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') throw new Error('No se dio permiso para mostrar avisos.');
  const reg = await navigator.serviceWorker.ready;
  const { clave } = await api.get('/api/push/clave');
  if (!clave) throw new Error('El servidor no tiene claves de avisos configuradas.');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(clave) });
  await api.post('/api/push/suscribir', sub.toJSON());
}

export async function desactivarPush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await api.post('/api/push/desuscribir', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
}

// PWA: service worker (app instalable, funciona sin señal) y avisos push (Web Push con claves VAPID).
import { api } from './api.js';

/** `diarias`: descarga las pantallas de todos los días, para tenerlas listas y para que abran sin señal. */
export function registrarServicio(diarias) {
  window.addEventListener('load', async () => {
    // Primero lo que la persona está abriendo; lo demás, cuando el celular esté libre
    await new Promise((si) => { if (window.requestIdleCallback) window.requestIdleCallback(si, { timeout: 4000 }); else setTimeout(si, 1500); });
    await diarias?.().catch(() => {});
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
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

/** §9.6 Pasos para volver a permitir los avisos en este equipo. Devuelve { equipo, pasos }. */
export async function pasosAvisos() {
  const ua = navigator.userAgent;
  if (esIOS()) return { equipo: 'iPhone', pasos: ['Abra Ajustes del iPhone.', 'Baje y toque Notificaciones, y busque Logbook.', 'Encienda «Permitir notificaciones», con sonido y globos.', 'Vuelva a abrir Logbook desde su ícono.'] };
  if (!/Android/i.test(ua)) return { equipo: 'este computador', pasos: ['En la barra de direcciones toque el ícono a la izquierda de la dirección (candado o controles).', 'En Notificaciones elija «Permitir».', 'Recargue la página con Ctrl + Shift + R.'] };
  let modelo = '';
  try { modelo = (await navigator.userAgentData?.getHighEntropyValues?.(['model']))?.model || ''; } catch { /* no lo dice */ }
  modelo ||= ua.match(/Android [^;]+; ([^;)]+?)(?: Build|\)|;)/)?.[1] || '';
  const de = [[/^SM-|samsung/i, 'Samsung'], [/redmi|xiaomi|poco|^M2|^2\d{3}|^22/i, 'Xiaomi'], [/moto|^XT/i, 'Motorola'], [/huawei|honor/i, 'Huawei u Honor'], [/oppo|^CPH|realme|^RMX/i, 'Oppo o Realme'], [/vivo|^V2/i, 'Vivo'], [/pixel/i, 'Pixel']].find(([r]) => r.test(modelo) || r.test(ua))?.[1];
  const nombre = de && modelo && modelo !== 'K' ? `${de} (${modelo})` : de || 'Android';
  const abrir = { Samsung: 'Abra Ajustes › Notificaciones › Notificaciones de aplicación.', Xiaomi: 'Abra Ajustes › Notificaciones y centro de control › Notificaciones de apps.', Motorola: 'Abra Configuración › Notificaciones › Notificaciones de la app.',
    'Huawei u Honor': 'Abra Ajustes › Notificaciones.', 'Oppo o Realme': 'Abra Ajustes › Notificaciones y barra de estado.', Vivo: 'Abra Ajustes › Notificaciones y barra de estado › Administrar notificaciones.' }[de] || 'Abra Ajustes › Notificaciones › Notificaciones de apps.';
  return { equipo: nombre, pasos: [abrir, `Busque ${instalada() ? 'Logbook' : 'Chrome'} y encienda «Permitir notificaciones».`,
    instalada() ? 'Si sigue bloqueado: abra Chrome › ⋮ › Configuración › Configuración de sitios › Notificaciones, y permita Logbook.' : 'En Logbook, toque el ícono a la izquierda de la dirección › Permisos › Notificaciones › Permitir.',
    ...(de === 'Xiaomi' || de === 'Huawei u Honor' || de === 'Oppo o Realme' || de === 'Vivo' ? ['En la misma pantalla de la app, quite el ahorro de batería («Sin restricciones»): si no, el celular apaga los avisos.'] : []), 'Cierre Logbook y vuelva a abrirlo.'] };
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

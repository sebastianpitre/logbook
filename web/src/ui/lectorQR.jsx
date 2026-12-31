// Lector de QR con la cámara, igual en Android y en iPhone. Lee sin señal: el código trae la dirección dentro.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';
import { useCapa, vibrar } from './piezas.jsx';

/** Ruta de Logbook que trae el código (`/reportar?ubicacion=12`, `/activo/ALD-AA-0012`), o null si no es de Logbook. */
export function rutaDeQR(texto) {
  try {
    const u = new URL(String(texto).trim(), window.location.origin);
    return /^\/(reportar|activo|activos|herramienta|ubicacion|pendiente|rutina)(\/|$|\?)/.test(u.pathname) ? u.pathname + u.search : null;
  } catch { return null; }
}
export const ubicacionDeQR = (texto) => { const r = rutaDeQR(texto); return Number(r?.match(/^\/reportar\?.*\bubicacion=(\d+)/)?.[1] || r?.match(/^\/ubicacion\/(\d+)/)?.[1]) || null; };

async function detector() {
  if ('BarcodeDetector' in window) {
    try {
      if ((await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
        const d = new window.BarcodeDetector({ formats: ['qr_code'] });
        return async (lienzo) => (await d.detect(lienzo))[0]?.rawValue || null;
      }
    } catch { /* se usa jsQR */ }
  }
  const { default: jsQR } = await import('jsqr');
  return async (lienzo) => { const x = lienzo.getContext('2d', { willReadFrequently: true }); const d = x.getImageData(0, 0, lienzo.width, lienzo.height); return jsQR(d.data, d.width, d.height)?.data || null; };
}
const dibujar = (fuente, w, h, max) => { const e = Math.min(1, max / Math.max(w, h)); const c = document.createElement('canvas'); c.width = Math.round(w * e); c.height = Math.round(h * e); c.getContext('2d', { willReadFrequently: true }).drawImage(fuente, 0, 0, c.width, c.height); return c; };

export function LectorQR({ titulo = 'Escanear QR', ayuda = 'Apunte al código de la puerta o del equipo.', onLeer, onCerrar }) {
  useCapa(onCerrar);
  const video = useRef(null), archivo = useRef(null);
  const leer = useRef(onLeer);
  leer.current = onLeer;
  const [error, setError] = useState('');
  useEffect(() => {
    let vivo = true, flujo = null, reloj = null;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('sin cámara');
      flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      if (!vivo) { flujo.getTracks().forEach((t) => t.stop()); return; }
      const v = video.current;
      v.srcObject = flujo; await v.play().catch(() => {});
      const leerCuadro = await detector();
      const paso = async () => {
        if (!vivo) return;
        if (v.videoWidth) {
          const t = await leerCuadro(dibujar(v, v.videoWidth, v.videoHeight, 720)).catch(() => null);
          if (t && vivo) { if (leer.current(t) !== false) { vivo = false; vibrar(20); return; } setError('Ese código no es de Logbook.'); }
        }
        reloj = setTimeout(paso, 160);
      };
      paso();
    })().catch(() => { if (vivo) setError('No se pudo abrir la cámara. Dé permiso a la cámara o tome una foto del código.'); });
    return () => { vivo = false; clearTimeout(reloj); flujo?.getTracks().forEach((t) => t.stop()); };
  }, []);
  const deFoto = async (f) => {
    if (!f) return;
    try {
      const img = await createImageBitmap(f);
      const t = await (await detector())(dibujar(img, img.width, img.height, 1200));
      if (!t) setError('No se ve un código en esa foto. Acérquese y enfoque.'); else if (leer.current(t) === false) setError('Ese código no es de Logbook.');
    } catch { setError('No se pudo leer la foto.'); }
  };
  return createPortal(
    <div className="lector" role="dialog" aria-modal="true" aria-label={titulo}>
      <video ref={video} muted playsInline />
      <div className="mira" aria-hidden="true" />
      <div className="lector-arriba"><strong>{titulo}</strong><button className="btn btn-icono" onClick={onCerrar} aria-label="Cerrar"><Icon n="cerrar" /></button></div>
      <div className="lector-abajo" role="status">
        <span>{error || ayuda}</span>
        <button className="btn" onClick={() => archivo.current.click()}><Icon n="camara" />Tomar foto del código</button>
        <input ref={archivo} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { deFoto(e.target.files[0]); e.target.value = ''; }} />
      </div>
    </div>, document.body);
}

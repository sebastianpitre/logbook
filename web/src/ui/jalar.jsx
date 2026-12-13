// 13.5 Deslizar hacia abajo desde el tope de la página para actualizar (Tablero, Avisos y Mis tareas).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';

const UMBRAL = 70;

export function useJalarParaActualizar(actualizar) {
  const [tiro, setTiro] = useState(0);
  const [cargando, setCargando] = useState(false);
  const ref = useRef({ inicio: null, tiro: 0, fn: actualizar });
  ref.current.fn = actualizar;
  useEffect(() => {
    if (!('ontouchstart' in window)) return undefined;
    const s = ref.current;
    const inicio = (e) => {
      if (window.scrollY > 0 || e.touches.length !== 1 || e.target.closest?.('.modal, .hoja-mas, .chips, .segmentado, .pestanas, .tabla-envoltura')) { s.inicio = null; return; }
      s.inicio = e.touches[0].clientY;
    };
    const mover = (e) => {
      if (s.inicio == null) return;
      const d = e.touches[0].clientY - s.inicio;
      if (d <= 0 || window.scrollY > 0) { s.tiro = 0; setTiro(0); return; }
      s.tiro = Math.min(110, d * 0.5); setTiro(s.tiro);
    };
    const fin = async () => {
      const listo = s.tiro >= UMBRAL;
      s.inicio = null; s.tiro = 0; setTiro(0);
      if (!listo) return;
      setCargando(true);
      try { await s.fn?.(); } finally { setCargando(false); }
    };
    window.addEventListener('touchstart', inicio, { passive: true });
    window.addEventListener('touchmove', mover, { passive: true });
    window.addEventListener('touchend', fin);
    return () => { window.removeEventListener('touchstart', inicio); window.removeEventListener('touchmove', mover); window.removeEventListener('touchend', fin); };
  }, []);
  const visible = cargando || tiro > 8;
  return visible ? createPortal(
    <div className={`jalar ${cargando ? 'cargando' : ''} ${tiro >= UMBRAL ? 'listo' : ''}`} style={{ transform: `translate(-50%, ${cargando ? 56 : tiro}px)` }} role="status" aria-label={cargando ? 'Actualizando' : 'Suelte para actualizar'}>
      <Icon n="actualizar" t={20} style={{ transform: cargando ? undefined : `rotate(${tiro * 3}deg)` }} />
    </div>, document.body) : null;
}

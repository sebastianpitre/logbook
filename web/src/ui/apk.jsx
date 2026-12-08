// App para Android (sección 11): botón de descarga del APK (solo en celulares Android, fuera de la app),
// guía corta de instalación y aviso de versión nueva dentro de la app.
import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { Modal } from './componentes.jsx';
import { leerLocal, guardarLocal } from '../estado.jsx';
import { formatoFecha } from '@logica/fechas.js';

/** ¿Corre dentro de la app de Android (Trusted Web Activity)? */
export function enApp() {
  try {
    return document.referrer.startsWith('android-app://') || !!leerLocal('logbook:apk-version');
  } catch { return false; }
}
const esAndroid = () => /Android/i.test(navigator.userAgent || '');

/** La app abre /?apk=<versionCode>: se guarda para saber si hay una versión nueva del APK. */
export function anotarVersionApk() {
  try {
    const v = new URLSearchParams(window.location.search).get('apk');
    if (v && /^\d+$/.test(v)) guardarLocal('logbook:apk-version', Number(v));
  } catch { /* sin almacenamiento */ }
}

function useInfoApk() {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    fetch('/descargas/app.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => setInfo(null));
  }, []);
  return info;
}

const PASOS = [
  { i: 'descargar', t: 'Descargue', d: 'Toque «Descargar app para Android». Chrome guarda el archivo logbook.apk.' },
  { i: 'escudo', t: 'Permita la instalación', d: 'Solo la primera vez: Chrome pide permiso para «instalar apps de origen desconocido». Toque Configuración, active el permiso y vuelva.' },
  { i: 'check', t: 'Instale y abra', d: 'Toque Instalar. Logbook queda en el celular con su ícono y abre a pantalla completa. Entre con su usuario.' },
];

/** Botón «Descargar app para Android»: solo en Android y si el servidor ya tiene el APK publicado. */
export function BotonApk({ siempre = false }) {
  const info = useInfoApk();
  const [guia, setGuia] = useState(false);
  if (!info || enApp() || (!siempre && !esAndroid())) return null;
  return (
    <div className="pila-chica apk-caja">
      <a className="btn btn-grande" href={info.archivo || '/descargas/logbook.apk'} download onClick={() => setGuia(true)}><Icon n="descargar" />Descargar app para Android</a>
      <span className="tenue mini">Versión {info.version} · {formatoFecha(info.fecha)} · {info.tamano || ''}{' '}
        <button type="button" className="enlace mini" onClick={() => setGuia(true)}>Cómo instalarla</button></span>
      {guia && (
        <Modal titulo="Instalar Logbook en Android" onCerrar={() => setGuia(false)} pie={<button className="btn btn-primario" onClick={() => setGuia(false)}>Entendido</button>}>
          <ol className="guia-apk">
            {PASOS.map((p, n) => (
              <li key={p.t}><span className="num-paso">{n + 1}</span><Icon n={p.i} t={22} /><span><strong>{p.t}</strong><span className="tenue peq" style={{ display: 'block' }}>{p.d}</span></span></li>
            ))}
          </ol>
          <p className="peq tenue">En iPhone no hay app: en Safari toque Compartir → «Agregar a inicio».</p>
        </Modal>
      )}
    </div>
  );
}

/** Dentro de la app: si el servidor tiene un APK más nuevo (cambió el ícono, el nombre o el empaquetado), invita a actualizar. */
export function AvisoActualizarApp() {
  const info = useInfoApk();
  const actual = leerLocal('logbook:apk-version');
  if (!info || !actual || !(Number(info.versionCode) > Number(actual))) return null;
  return (
    <a className="sin-senal apk-nueva" href={info.archivo || '/descargas/logbook.apk'} download>
      <Icon n="descargar" t={16} />Hay una nueva versión de la app, toque para actualizar
    </a>
  );
}

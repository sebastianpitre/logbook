// Descarga e impresión de documentos PDF (12.4): funciona igual en el computador, en Android, en iPhone, en la app
// instalada y en el APK. El servidor da un enlace firmado por 10 minutos, así el PDF se abre aunque el navegador o el
// visor que lo muestre no tenga la sesión de Logbook (la app de iPhone abre los archivos en Safari; el APK, en Chrome).
import { useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { useAvisos } from './componentes.jsx';

const tactil = () => typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent || ''));
const instalada = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true);

async function enlace(ruta, descargar) {
  const r = ruta + (descargar ? `${ruta.includes('?') ? '&' : '?'}descargar=1` : '');
  return (await api.post('/api/descargas/enlace', { ruta: r })).url;
}

/** Imprime en el computador sin salir de la página: el PDF se carga en un marco oculto y se abre el diálogo de impresión. */
async function imprimirEnMarco(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo generar el documento.');
  const blob = URL.createObjectURL(await r.blob());
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  f.src = blob;
  document.body.appendChild(f);
  await new Promise((ok) => { f.onload = ok; setTimeout(ok, 4000); });
  try { f.contentWindow.focus(); f.contentWindow.print(); } catch { window.open(blob, '_blank'); }
  setTimeout(() => { f.remove(); URL.revokeObjectURL(blob); }, 120000);
}

/**
 * Abre un documento. `descargar`: se guarda como archivo con su nombre legible. Si no, se abre listo para imprimir
 * (en el computador, el diálogo de impresión; en el celular, el visor del teléfono, que tiene «Imprimir» y «Compartir»).
 */
export async function abrirDocumento(ruta, { descargar = false } = {}) {
  // La ventana se abre antes de esperar al servidor: si no, el navegador del celular la bloquea
  const ventana = !descargar && tactil() && !instalada() ? window.open('', '_blank') : null;
  try {
    const url = await enlace(ruta, descargar);
    if (descargar) {
      const a = document.createElement('a');
      a.href = url; a.rel = 'noopener';
      if (instalada()) a.target = '_blank';
      document.body.appendChild(a); a.click(); a.remove();
    } else if (ventana) ventana.location.href = url;
    else if (tactil()) window.open(url, '_blank');
    else await imprimirEnMarco(url);
  } catch (e) {
    ventana?.close();
    throw e;
  }
}

/** Botón para un documento. `modo`: 'descargar' | 'imprimir'. */
export function BotonDocumento({ ruta, modo = 'descargar', texto, className = 'btn', icono, soloIcono = false }) {
  const avisar = useAvisos();
  const [ocupado, setOcupado] = useState(false);
  const etiqueta = texto || (modo === 'descargar' ? 'Descargar PDF' : 'Imprimir');
  const clic = async () => {
    setOcupado(true);
    try { await abrirDocumento(ruta, { descargar: modo === 'descargar' }); } catch (e) { avisar(e.message || 'No se pudo abrir el documento.', 'error'); } finally { setOcupado(false); }
  };
  return (
    <button type="button" className={className} onClick={clic} disabled={ocupado} aria-busy={ocupado} title={soloIcono ? etiqueta : undefined} aria-label={soloIcono ? etiqueta : undefined}>
      <Icon n={icono || (modo === 'descargar' ? 'descargar' : 'imprimir')} />{!soloIcono && (ocupado ? 'Preparando…' : etiqueta)}
    </button>
  );
}

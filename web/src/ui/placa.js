// §9.9 Lectura de la placa en el mismo celular: la foto no sale a ningún servicio. El lector (unos 7 MB) se descarga
// la primera vez que se usa y queda guardado.
import { leerPlaca } from '@logica/placa.js';

let obrero = null;
async function lector() {
  if (!obrero) {
    obrero = import('tesseract.js').then((m) => (m.createWorker || m.default.createWorker)('eng', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', workerBlobURL: false }));
    obrero.catch(() => { obrero = null; });
  }
  return obrero;
}
/** Gris y con más contraste: las placas suelen ser metálicas y con poca tinta. */
async function preparar(blob) {
  const img = await createImageBitmap(blob);
  const e = Math.min(2, 1800 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * e); c.height = Math.round(img.height * e);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  let min = 255, max = 0;
  for (let i = 0; i < p.length; i += 4) { const g = (p[i] * 3 + p[i + 1] * 6 + p[i + 2]) / 10; p[i] = g; if (g < min) min = g; if (g > max) max = g; }
  const k = 255 / Math.max(1, max - min);
  for (let i = 0; i < p.length; i += 4) { p[i] = p[i + 1] = p[i + 2] = (p[i] - min) * k; }
  x.putImageData(d, 0, 0);
  return c;
}
/** Devuelve { marca, modelo, serie, … } con lo que se alcanzó a leer (puede venir vacío). */
export async function leerFotoPlaca(blob) {
  const w = await lector();
  const { data } = await w.recognize(await preparar(blob));
  return leerPlaca(data.text);
}

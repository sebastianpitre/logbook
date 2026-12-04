// Utilidades para fotos JPEG sin librerías nativas.

export const esJpeg = (b) => b && b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * Quita los segmentos APP1 (EXIF/XMP, donde va la ubicación GPS) y APP13 (IPTC) de un JPEG.
 * Si el archivo no se puede recorrer, lo devuelve igual. Recibe y devuelve Uint8Array/Buffer.
 */
export function quitarMetadatos(b) {
  if (!esJpeg(b)) return b;
  const partes = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return b; // estructura inesperada: no se toca
    const marca = b[i + 1];
    if (marca === 0xd9) { partes.push(b.subarray(i, i + 2)); i += 2; break; }
    if (marca === 0xda) { partes.push(b.subarray(i)); i = b.length; break; } // datos de la imagen: se copia el resto
    if (marca >= 0xd0 && marca <= 0xd7) { partes.push(b.subarray(i, i + 2)); i += 2; continue; }
    const largo = (b[i + 2] << 8) | b[i + 3];
    if (largo < 2 || i + 2 + largo > b.length) return b;
    if (marca !== 0xe1 && marca !== 0xed) partes.push(b.subarray(i, i + 2 + largo));
    i += 2 + largo;
  }
  const total = partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let k = 0;
  for (const p of partes) { out.set(p, k); k += p.length; }
  return out;
}

/** ¿Trae metadatos EXIF? (para pruebas) */
export function tieneExif(b) {
  let i = 2;
  while (esJpeg(b) && i + 4 <= b.length && b[i] === 0xff) {
    const marca = b[i + 1];
    if (marca === 0xda || marca === 0xd9) return false;
    if (marca === 0xe1) return true;
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return false;
}

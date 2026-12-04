// Fotos en el celular: se reducen a 1600 px de lado y JPEG al 70 % antes de subirlas.
// Al redibujarlas en un lienzo se pierden los datos EXIF (incluida la ubicación GPS).

async function cargarImagen(archivo) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(archivo, { imageOrientation: 'from-image' }); } catch { /* se intenta con <img> */ }
  }
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function aJpeg(fuente, lado, calidad) {
  const w = fuente.width, h = fuente.height;
  const escala = Math.min(1, lado / Math.max(w, h));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(w * escala));
  lienzo.height = Math.max(1, Math.round(h * escala));
  const ctx = lienzo.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.drawImage(fuente, 0, 0, lienzo.width, lienzo.height);
  return new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo procesar la foto.'))), 'image/jpeg', calidad));
}

/** Devuelve { archivo, miniatura, vista } listos para subir. */
export async function comprimirFoto(archivo) {
  if (!archivo.type.startsWith('image/') && !/\.(jpe?g|png|heic|heif|webp)$/i.test(archivo.name || '')) throw new Error('El archivo no es una imagen.');
  const img = await cargarImagen(archivo);
  const [grande, mini] = await Promise.all([aJpeg(img, 1600, 0.7), aJpeg(img, 400, 0.6)]);
  img.close?.();
  return { archivo: grande, miniatura: mini, vista: URL.createObjectURL(mini) };
}

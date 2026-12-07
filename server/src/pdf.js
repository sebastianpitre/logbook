// PDF en el servidor (pdfkit): etiquetas QR, cronograma, formatos de mantenimiento y hojas de vida.
// Letra Helvetica (incluida en todo lector de PDF; trae tildes, ñ y «»). Medidas en puntos: 1 cm = 28,35 pt.
import PDFDocument from 'pdfkit';
import qrcode from 'qrcode-generator';

export const CM = 72 / 2.54;
export const CARTA = [612, 792];

export const COLOR = { tinta: '#16202B', tinta2: '#45505F', tenue: '#6B7686', linea: '#C1C9D3', suave: '#EEF1F4', acento: '#0B6477', alta: '#B42D23', bien: '#24784A', media: '#9A5800' };

/** Crea el documento. `horizontal`: carta acostada. Devuelve { doc, terminar() → Buffer }. */
export function crearPdf({ titulo = 'Logbook', autor = 'Logbook · Ocloudev', horizontal = false, margen = 1.5 * CM, bufferPages = true } = {}) {
  const doc = new PDFDocument({ size: 'LETTER', layout: horizontal ? 'landscape' : 'portrait', margin: margen, bufferPages,
    info: { Title: titulo, Author: autor, Creator: 'Logbook (Ocloudev)', Producer: 'Logbook' } });
  const partes = [];
  doc.on('data', (b) => partes.push(b));
  const fin = new Promise((ok, mal) => { doc.on('end', () => ok(Buffer.concat(partes))); doc.on('error', mal); });
  return { doc, terminar: () => { doc.end(); return fin; } };
}

/** Dibuja un QR (nivel M, con margen de 2 módulos) en un cuadrado de `tam` puntos. */
export function dibujarQR(doc, texto, x, y, tam) {
  const q = qrcode(0, 'M');
  q.addData(texto);
  q.make();
  const n = q.getModuleCount();
  const m = tam / (n + 4);
  doc.save().rect(x, y, tam, tam).fill('#FFFFFF');
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) doc.rect(x + (c + 2) * m, y + (r + 2) * m, m + 0.02, m + 0.02);
  doc.fill('#000000').restore();
}

/** Logo de Logbook (el mismo de la app, dibujado en vectores) en un cuadrado de `tam` puntos. */
export function dibujarLogo(doc, x, y, tam) {
  const k = tam / 64;
  doc.save().translate(x, y).scale(k);
  doc.roundedRect(0, 0, 64, 64, 14).fill('#14222C');
  doc.roundedRect(17, 14, 30, 38, 5).lineWidth(4).stroke('#5CC3D6');
  doc.roundedRect(25, 9.5, 14, 9, 3).fill('#5CC3D6');
  doc.moveTo(23.5, 33.5).lineTo(29.5, 39.5).lineTo(40.5, 27).lineWidth(4.6).lineCap('round').lineJoin('round').stroke('#FFFFFF');
  doc.circle(47, 50, 7).lineWidth(3).fillAndStroke('#E5533F', '#14222C');
  doc.restore();
}

/** Logo de la empresa (imagen JPEG o PNG guardada por gerencia) o, si no hay, el de Logbook. */
export function dibujarLogoEmpresa(doc, logo, x, y, tam) {
  if (logo) {
    try { doc.image(logo, x, y, { fit: [tam, tam], align: 'center', valign: 'center' }); return; } catch { /* imagen dañada: se usa el de Logbook */ }
  }
  dibujarLogo(doc, x, y, tam);
}

/** Recorta un texto para que quepa en `ancho` (con «…»). */
export function cortar(doc, texto, ancho) {
  let t = String(texto ?? '');
  if (doc.widthOfString(t) <= ancho) return t;
  while (t.length > 1 && doc.widthOfString(`${t}…`) > ancho) t = t.slice(0, -1);
  return `${t}…`;
}

/** Numera las páginas («Página X de Y») y escribe un pie en todas. `pie(doc, i, total)` dibuja lo propio. */
export function numerarPaginas(doc, pie) {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    pie(doc, i - start + 1, count);
  }
}

/**
 * Hoja de etiquetas: rejilla en carta con el tamaño pedido (cm). Cada etiqueta: QR a la izquierda; a la derecha,
 * el logo, el código interno, el nombre y la ubicación. Líneas de corte suaves.
 * activos: [{ codigo, nombre, clase, unidad, ubicacion }], url(codigo) → texto del QR.
 */
export async function pdfEtiquetas({ activos, url, ancho = 5, alto = 3, logo = null, empresa = '' }) {
  const { doc, terminar } = crearPdf({ titulo: 'Etiquetas de activos', margen: 0, bufferPages: false });
  const W = ancho * CM, H = alto * CM;
  const margen = 1 * CM, sep = 0.25 * CM;
  const cols = Math.max(1, Math.floor((CARTA[0] - 2 * margen + sep) / (W + sep)));
  const filas = Math.max(1, Math.floor((CARTA[1] - 2 * margen + sep) / (H + sep)));
  const x0 = (CARTA[0] - (cols * W + (cols - 1) * sep)) / 2;
  const y0 = (CARTA[1] - (filas * H + (filas - 1) * sep)) / 2;
  const porHoja = cols * filas;
  const pad = Math.min(W, H) * 0.07;
  activos.forEach((a, i) => {
    if (i > 0 && i % porHoja === 0) doc.addPage({ size: 'LETTER', margin: 0 });
    const k = i % porHoja;
    const x = x0 + (k % cols) * (W + sep), y = y0 + Math.floor(k / cols) * (H + sep);
    doc.save().roundedRect(x, y, W, H, 4).lineWidth(0.4).dash(2, { space: 2 }).stroke(COLOR.linea).undash().restore();
    const q = H - 2 * pad;
    const qrTam = Math.min(q, W * 0.42);
    dibujarQR(doc, url(a.codigo), x + pad, y + (H - qrTam) / 2, qrTam);
    const tx = x + pad * 1.6 + qrTam, tw = W - (tx - x) - pad;
    const escala = Math.min(1, H / (3 * CM));
    const logoTam = 0.55 * CM * escala;
    let ty = y + pad;
    dibujarLogoEmpresa(doc, logo, tx, ty, logoTam);
    doc.font('Helvetica-Bold').fontSize(6.5 * escala).fillColor(COLOR.tenue)
      .text(cortar(doc, empresa || 'Logbook', tw - logoTam - 3), tx + logoTam + 3, ty + logoTam / 2 - 3.5 * escala, { width: tw - logoTam - 3, lineBreak: false });
    ty += logoTam + 3 * escala;
    // El código siempre completo: la letra se achica hasta que quepa
    let tc = 10 * escala;
    doc.font('Helvetica-Bold').fontSize(tc);
    while (tc > 5 && doc.widthOfString(a.codigo) > tw) { tc -= 0.25; doc.fontSize(tc); }
    doc.fillColor(COLOR.tinta).text(a.codigo, tx, ty, { width: tw, lineBreak: false });
    ty += tc + 2.5 * escala;
    doc.font('Helvetica').fontSize(7 * escala).fillColor(COLOR.tinta);
    doc.text(a.nombre || a.clase || '', tx, ty, { width: tw, height: 17 * escala, ellipsis: true });
    doc.font('Helvetica').fontSize(6 * escala).fillColor(COLOR.tenue);
    doc.text(cortar(doc, a.ubicacion || a.unidad || '', tw), tx, y + H - pad - 7 * escala, { width: tw, lineBreak: false });
  });
  if (!activos.length) doc.font('Helvetica').fontSize(12).fillColor(COLOR.tinta).text('No hay activos con esos filtros.', 2 * CM, 2 * CM);
  return terminar();
}

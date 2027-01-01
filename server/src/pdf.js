// PDF en el servidor (pdfkit): estándar de documentos de Logbook (sección 12.6). Todos los documentos (hojas de vida,
// listas, formatos, cronograma, etiquetas) comparten encabezado, títulos, tablas, etiquetas de estado, firmas y pie.
// Letras Inter e Inter Display incrustadas. Medidas en puntos: 1 cm = 28,35 pt. Hoja carta, márgenes de 15 mm.
import { URGENCIAS } from './logic/urgencia.js';
import PDFDocument from 'pdfkit';
import qrcode from 'qrcode-generator';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICONO, TEXTO_HORIZONTAL, COLORES_LOGO } from './logo.js';
import { formatoNit } from './logic/texto.js';

export const CM = 72 / 2.54;
export const MM = CM / 10;
export const CARTA = [612, 792];
export const MARGEN = 15 * MM;

export const COLOR = {
  tinta: '#11313A', tinta2: '#3E5961', tenue: '#6B7F86', vacio: '#A9B6BB', linea: '#D8E1E3', suave: '#E3F1F2', alterna: '#F6F9F9',
  acento: '#0E6B75', alta: '#C62828', urgente: '#E06A00', bien: '#24784A', media: '#9A5800', coral: '#D2452A',
};
/** Etiquetas redondeadas de estado y prioridad: [texto, fondo, barras de la urgencia]. */
export const ETIQUETAS = {
  reportado: ['#0A535B', '#E3F1F2'], asignado: ['#3E5961', '#E9EEF0'], en_proceso: ['#9A5800', '#FCF0DC'], en_espera: ['#6B4FA0', '#EEE8F7'],
  terminado: ['#24784A', '#E2F2E8'], verificado: ['#1B5E38', '#D5EDDD'], reabierto: ['#B42D23', '#FBE9E7'], anulado: ['#6B7F86', '#EEF2F3'],
  ...Object.fromEntries(URGENCIAS.map((u) => [u.codigo, [u.letra, u.fondo, u.nivel]])),
  operativo: ['#24784A', '#E2F2E8'], en_reparacion: ['#9A5800', '#FCF0DC'], fuera_de_servicio: ['#B42D23', '#FBE9E7'], de_baja: ['#6B7F86', '#EEF2F3'],
  realizado: ['#24784A', '#E2F2E8'], observacion: ['#9A5800', '#FCF0DC'], no_realizado: ['#B42D23', '#FBE9E7'],
  programada: ['#0A535B', '#E3F1F2'], en_ejecucion: ['#9A5800', '#FCF0DC'], terminada: ['#24784A', '#E2F2E8'], verificada: ['#1B5E38', '#D5EDDD'], vencida: ['#B42D23', '#FBE9E7'],
  prestada: ['#9A5800', '#FCF0DC'], disponible: ['#24784A', '#E2F2E8'], en_calibracion: ['#6B4FA0', '#EEE8F7'], perdida: ['#B42D23', '#FBE9E7'],
  neutro: ['#3E5961', '#E9EEF0'],
};

// ---------- Letras: Inter (texto) e Inter Display (títulos), incrustadas
const DIR_FUENTES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fuentes');
export const F = { r: 'Inter', m: 'Inter-Medium', sb: 'Inter-SemiBold', b: 'Inter-Bold', d: 'Display', db: 'Display-Bold' };
const ARCHIVOS = { Inter: 'Inter-Regular', 'Inter-Medium': 'Inter-Medium', 'Inter-SemiBold': 'Inter-SemiBold', 'Inter-Bold': 'Inter-Bold', Display: 'InterDisplay-SemiBold', 'Display-Bold': 'InterDisplay-Bold' };
// Inter no trae flechas ni chulos: se cambian por equivalentes que sí tiene
export const txt = (v) => String(v ?? '').replace(/→/g, '›').replace(/[✓✔]/g, 'Sí').replace(/≥/g, '>=').replace(/≤/g, '<=');

/** Crea el documento. `horizontal`: carta acostada. Devuelve { doc, terminar() → Buffer }. */
export function crearPdf({ titulo = 'Logbook', autor = 'Logbook · Ocloudev', horizontal = false, margen = MARGEN, bufferPages = true } = {}) {
  const doc = new PDFDocument({ size: 'LETTER', layout: horizontal ? 'landscape' : 'portrait', margin: margen, bufferPages,
    info: { Title: titulo, Author: autor, Creator: 'Logbook (Ocloudev)', Producer: 'Logbook' } });
  for (const [n, a] of Object.entries(ARCHIVOS)) doc.registerFont(n, path.join(DIR_FUENTES, `${a}.ttf`));
  doc.font(F.r);
  // Todo texto pasa por txt(): caracteres que Inter no tiene
  const texto = doc.text.bind(doc);
  doc.text = (t, ...r) => texto(typeof t === 'string' || typeof t === 'number' ? txt(t) : t, ...r);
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

/** Ícono de Logbook (el del SVG entregado) en un cuadrado de `tam` puntos. `mono`: a una tinta (sellos e impresiones). */
export function dibujarIcono(doc, x, y, tam, { mono = false } = {}) {
  doc.save().translate(x, y).scale(tam / 512);
  doc.path(ICONO.fondo).fill(mono ? COLORES_LOGO.tinta : COLORES_LOGO.petroleo);
  doc.path(ICONO.esquina).fillOpacity(mono ? 0.55 : 1).fill(mono ? '#FFFFFF' : COLORES_LOGO.coral).fillOpacity(1);
  doc.path(ICONO.chulo).lineWidth(66).lineCap('round').lineJoin('round').stroke('#FFFFFF');
  doc.restore();
}

/** Logo horizontal (ícono + «Logbook») de `alto` puntos. Devuelve el ancho que ocupó. */
export function dibujarLogo(doc, x, y, alto) {
  const k = alto / 208;
  // El SVG trae 24 de margen alrededor del ícono: se recorta para alinear con el margen de la hoja
  doc.save().translate(x - 24 * k, y - 24 * k).scale(k);
  doc.save().translate(24, 24).scale(0.3125);
  doc.path(ICONO.fondo).fill(COLORES_LOGO.petroleo);
  doc.path(ICONO.esquina).fill(COLORES_LOGO.coral);
  doc.path(ICONO.chulo).lineWidth(66).lineCap('round').lineJoin('round').stroke('#FFFFFF');
  doc.restore();
  doc.translate(228, 148.4).path(TEXTO_HORIZONTAL).fill(COLORES_LOGO.tinta);
  doc.restore();
  return (722 - 48) * k;
}

/** Logo de la empresa (imagen JPEG o PNG guardada en Configuración) o, si no hay, el ícono de Logbook. */
export function dibujarLogoEmpresa(doc, logo, x, y, tam) {
  if (logo) {
    try { doc.image(logo, x, y, { fit: [tam, tam], align: 'center', valign: 'center' }); return; } catch { /* imagen dañada: se usa el de Logbook */ }
  }
  dibujarIcono(doc, x, y, tam);
}

/** Recorta un texto para que quepa en `ancho` (con «…»). */
export function cortar(doc, texto, ancho) {
  let t = txt(texto);
  if (doc.widthOfString(t) <= ancho) return t;
  while (t.length > 1 && doc.widthOfString(`${t}…`) > ancho) t = t.slice(0, -1);
  return `${t}…`;
}

// ---------- Formatos (12.6.6): dd/mm/aaaa, 12 h, $ 1.234.567, estados con mayúscula inicial
export const pesos = (n) => (n == null || n === '' ? '' : `$ ${Math.round(Number(n) || 0).toLocaleString('es-CO')}`);
export const fechaCorta = (f) => (f ? String(f instanceof Date ? f.toISOString() : f).slice(0, 10).split('-').reverse().join('/') : '');
export const mayuscula = (t) => (t ? String(t).charAt(0).toUpperCase() + String(t).slice(1) : t);
/** Ahora en Bogotá: «dd/mm/aaaa h:mm p. m.». */
export function ahoraBogota() {
  const d = new Date(Date.now() - 5 * 3600e3);
  const h = d.getUTCHours(), m = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.toISOString().slice(0, 10).split('-').reverse().join('/')} ${h % 12 || 12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}
export { formatoNit };

/** Numera las páginas («Página X de Y») y escribe un pie en todas. `pie(doc, i, total)` dibuja lo propio. */
export function numerarPaginas(doc, pie) {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    // El pie va dentro del margen inferior: sin esto pdfkit agregaría una página nueva al escribirlo
    const margen = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    pie(doc, i - start + 1, count);
    doc.page.margins.bottom = margen;
  }
}

// ---------- Piezas del estándar

/** Alto reservado al pie (línea, texto y QR pequeño). El contenido llega hasta H − MARGEN − PIE. */
export const PIE = 40;

/**
 * Encabezado estándar (12.6.2): logo horizontal a la izquierda; título (Inter Display 600, 16 pt); empresa, NIT y unidad
 * (Inter 9 pt); a la derecha código de formato, versión y fecha; debajo una línea fina en verde petróleo. Devuelve la y donde sigue.
 */
export function encabezadoEstandar(doc, { empresa = {}, unidad, direccion, titulo, codigo, version, fecha, x, y, ancho }) {
  const altoLogo = 26;
  const wLogo = dibujarLogo(doc, x, y + 2, altoLogo);
  const der = 124;
  const logoEmpresa = empresa.logo ? 34 : 0;
  const cx = x + wLogo + 14, cw = ancho - (cx - x) - der - (logoEmpresa ? logoEmpresa + 8 : 0) - 8;
  doc.font(F.d).fontSize(16).fillColor(COLOR.tinta).text(cortar(doc, titulo, cw), cx, y - 1, { width: cw, lineBreak: false });
  const lineaEmpresa = [empresa.razonSocial || 'Empresa (configure la razón social)', empresa.nit ? `NIT ${formatoNit(empresa.nit)}` : ''].filter(Boolean).join(' · ');
  doc.font(F.m).fontSize(9).fillColor(COLOR.tinta2).text(cortar(doc, lineaEmpresa, cw), cx, y + 19, { width: cw, lineBreak: false });
  // §2.6 El motel, con su color y su nombre completo
  const colorMotel = empresa.colores?.[unidad];
  if (colorMotel) {
    doc.save().roundedRect(cx, y + 31.5, 4, 9, 1.5).fill(colorMotel).restore();
    doc.font(F.b).fontSize(9).fillColor(colorMotel).text(cortar(doc, unidad, cw - 9), cx + 9, y + 31, { width: cw - 9, lineBreak: false });
    const wU = Math.min(cw, 9 + doc.widthOfString(unidad));
    if (direccion && cw - wU > 40) doc.font(F.r).fontSize(9).fillColor(COLOR.tenue).text(cortar(doc, ` · ${direccion}`, cw - wU), cx + wU, y + 31, { width: cw - wU, lineBreak: false });
  } else doc.font(F.r).fontSize(9).fillColor(COLOR.tenue).text(cortar(doc, [unidad, direccion].filter(Boolean).join(' · ') || ' ', cw), cx, y + 31, { width: cw, lineBreak: false });
  if (logoEmpresa) { try { doc.image(empresa.logo, x + ancho - der - logoEmpresa - 6, y, { fit: [logoEmpresa, logoEmpresa], align: 'center', valign: 'center' }); } catch { /* imagen dañada */ } }
  const rx = x + ancho - der;
  [['Código', codigo || 'Sin código'], ['Versión', version || '01'], ['Fecha', fecha || fechaCorta(new Date(Date.now() - 5 * 3600e3))]].forEach(([k, v], i) => {
    doc.font(F.r).fontSize(7.5).fillColor(COLOR.tenue).text(k, rx, y + i * 13, { width: 36, lineBreak: false });
    doc.font(F.sb).fontSize(8.5).fillColor(COLOR.tinta).text(cortar(doc, v, der - 36), rx + 36, y - 0.6 + i * 13, { width: der - 36, align: 'right', lineBreak: false });
  });
  const fin = y + 44;
  doc.save().moveTo(x, fin).lineTo(x + ancho, fin).lineWidth(0.9).strokeColor(COLOR.acento).stroke().restore();
  return fin + 12;
}

/** Título de sección (Inter Display 600, 11 pt, verde petróleo). Devuelve la y donde sigue. */
export function tituloSeccion(doc, texto, x, y) {
  doc.font(F.d).fontSize(11).fillColor(COLOR.acento).text(texto, x, y, { lineBreak: false });
  return y + 17;
}

/** Etiqueta redondeada (estado o prioridad). `clave` busca los colores en ETIQUETAS. Devuelve el ancho. */
export function pastilla(doc, texto, x, y, clave = 'neutro', { tam = 7 } = {}) {
  const [color, fondo, nivel] = ETIQUETAS[clave] || ETIQUETAS.neutro;
  doc.font(F.sb).fontSize(tam);
  const t = txt(texto);
  // La urgencia lleva sus barras (1 a 4), como en la pantalla: se reconoce también en blanco y negro
  const barras = nivel ? tam * 1.45 : 0;
  const w = doc.widthOfString(t) + 9 + barras, h = tam + 5;
  doc.save().roundedRect(x, y, w, h, nivel ? 3 : h / 2).fill(fondo).restore();
  if (nivel) {
    const a = tam * 0.2, paso = tam * 0.3, base = y + 2.5 + tam;
    for (let i = 0; i < 4; i++) {
      const alto = tam * (0.3 + 0.2 * i);
      doc.save().fillOpacity(i < nivel ? 1 : 0.35).rect(x + 4.5 + i * paso, base - alto, a, alto).fill(color).restore();
    }
  }
  doc.font(F.sb).fontSize(tam).fillColor(color).text(t, x + 4.5 + barras, y + 2.4, { lineBreak: false });
  return w;
}

/** Valor vacío: «Sin dato» en gris claro (12.4.4). */
const vacio = (v) => v == null || v === '' || (typeof v === 'number' && Number.isNaN(v));

/**
 * Campos «etiqueta / valor» en `cols` columnas, sin cajas: etiqueta en Inter 7,5 pt gris y valor en Inter 9 pt.
 * `pares`: [[etiqueta, valor]] (valor vacío → «Sin dato»). Devuelve la y donde sigue.
 */
export function campos(doc, { x, y, ancho, pares, cols = 3, titulo = null }) {
  if (titulo) y = tituloSeccion(doc, titulo, x, y);
  const w = ancho / cols;
  let fila = 0;
  while (fila * cols < pares.length) {
    const grupo = pares.slice(fila * cols, fila * cols + cols);
    doc.font(F.m).fontSize(9);
    const alto = Math.max(...grupo.map(([, v]) => (vacio(v) ? 11 : Math.min(36, doc.heightOfString(txt(v), { width: w - 10 })))));
    grupo.forEach(([k, v], i) => {
      const cx = x + i * w;
      doc.font(F.r).fontSize(7.5).fillColor(COLOR.tenue).text(cortar(doc, k, w - 10), cx, y, { width: w - 10, lineBreak: false });
      if (vacio(v)) doc.font(F.r).fontSize(9).fillColor(COLOR.vacio).text('Sin dato', cx, y + 10, { lineBreak: false });
      else doc.font(F.m).fontSize(9).fillColor(COLOR.tinta).text(txt(v), cx, y + 10, { width: w - 10, height: 36, ellipsis: true });
    });
    y += 10 + alto + 7;
    fila += 1;
  }
  return y + 3;
}

/**
 * Tabla del estándar: encabezado con fondo verde petróleo suave y texto oscuro en negrilla, líneas horizontales finas,
 * filas alternas muy suaves, números a la derecha y encabezado repetido en cada página.
 * columnas: [{ t, w, al: 'left'|'right'|'center' }]. Celdas: texto, número, o { pastilla: texto, clave } / { fuerte: texto } / { tenue: texto }.
 * `nuevaPagina()` agrega la página y devuelve la y donde sigue. Devuelve la y donde sigue.
 */
export function tabla(doc, { x, y, columnas, filas, limite, nuevaPagina, tam = 8.5, titulo = null, total = null }) {
  const ancho = columnas.reduce((s, c) => s + c.w, 0);
  const hCab = tam + 9;
  const cabecera = () => {
    doc.save().rect(x, y, ancho, hCab).fill(COLOR.suave).restore();
    let cx = x;
    for (const c of columnas) {
      doc.font(F.b).fontSize(tam - 0.5).fillColor(COLOR.tinta).text(cortar(doc, c.t, c.w - 8), cx + 4, y + (hCab - tam) / 2, { width: c.w - 8, align: c.al || 'left', lineBreak: false });
      cx += c.w;
    }
    y += hCab;
  };
  if (titulo) {
    if (y + 17 + hCab + 18 > limite) y = nuevaPagina();
    y = tituloSeccion(doc, titulo, x, y);
  }
  if (y + hCab + 18 > limite) y = nuevaPagina();
  cabecera();
  const textoDe = (v) => (v && typeof v === 'object' ? v.pastilla ?? v.fuerte ?? v.tenue ?? '' : v);
  filas.forEach((f, n) => {
    doc.font(F.r).fontSize(tam);
    const altos = columnas.map((c, i) => (f[i]?.pastilla != null ? tam + 5 : doc.heightOfString(txt(textoDe(f[i])), { width: c.w - 8 })));
    const h = Math.max(tam + 8, Math.min(70, Math.max(...altos) + 7));
    if (y + h > limite) { y = nuevaPagina(); cabecera(); }
    if (n % 2 === 1) doc.save().rect(x, y, ancho, h).fill(COLOR.alterna).restore();
    if (f.color) doc.save().rect(x, y, 2.5, h).fill(f.color).restore();
    let cx = x;
    columnas.forEach((c, i) => {
      const v = f[i];
      if (v && typeof v === 'object' && v.pastilla != null) {
        if (v.pastilla !== '') pastilla(doc, v.pastilla, c.al === 'right' ? cx + c.w - 4 - (doc.font(F.sb).fontSize(7).widthOfString(txt(v.pastilla)) + 9 + (ETIQUETAS[v.clave]?.[2] ? 7 * 1.45 : 0)) : cx + 4, y + 3.5, v.clave);
      } else {
        const t = txt(textoDe(v));
        const fuerte = v && typeof v === 'object' && v.fuerte != null;
        const tenue = v && typeof v === 'object' && v.tenue != null;
        doc.font(fuerte ? F.sb : F.r).fontSize(tam).fillColor(tenue ? COLOR.tenue : COLOR.tinta)
          .text(t, cx + 4, y + 4, { width: c.w - 8, height: h - 5, align: c.al || 'left', ellipsis: true });
      }
      cx += c.w;
    });
    doc.save().moveTo(x, y + h).lineTo(x + ancho, y + h).lineWidth(0.4).strokeColor(COLOR.linea).stroke().restore();
    y += h;
  });
  if (!filas.length) {
    doc.font(F.r).fontSize(tam).fillColor(COLOR.vacio).text('Sin registros', x + 4, y + 5, { lineBreak: false });
    y += tam + 10;
  }
  if (total) {
    if (y + tam + 10 > limite) { y = nuevaPagina(); }
    doc.save().moveTo(x, y).lineTo(x + ancho, y).lineWidth(0.8).strokeColor(COLOR.tinta).stroke().restore();
    let cx = x;
    columnas.forEach((c, i) => {
      if (total[i] != null) doc.font(F.b).fontSize(tam).fillColor(COLOR.tinta).text(txt(total[i]), cx + 4, y + 4, { width: c.w - 8, align: c.al || 'left', lineBreak: false });
      cx += c.w;
    });
    y += tam + 10;
  }
  return y + 8;
}

/** Bloques de firma (para firmar a mano). `firmas`: ['Revisó', 'Aprobó'] o [{ titulo, nombre, cargo }]. Devuelve la y donde sigue. */
export function bloqueFirmas(doc, firmas, x, y, ancho) {
  const n = firmas.length, sep = 0.6 * CM, w = (ancho - sep * (n - 1)) / n, alto = 2.2 * CM;
  firmas.forEach((f0, i) => {
    const f = typeof f0 === 'string' ? { titulo: f0 } : f0;
    const fx = x + i * (w + sep);
    doc.save().roundedRect(fx, y, w, alto, 4).lineWidth(0.6).strokeColor(COLOR.linea).stroke().restore();
    doc.font(F.d).fontSize(9).fillColor(COLOR.acento).text(cortar(doc, f.titulo, w - 12), fx + 6, y + 5, { width: w - 12, lineBreak: false });
    [['Nombre', f.nombre], ['Cargo', f.cargo], ['Firma', ''], ['Fecha', '']].forEach(([k, v], j) => {
      const ly = y + 19 + j * 11.5;
      doc.font(F.r).fontSize(7).fillColor(COLOR.tenue).text(k, fx + 6, ly, { width: 34, lineBreak: false });
      doc.save().lineWidth(0.4).strokeColor(COLOR.linea).moveTo(fx + 40, ly + 8).lineTo(fx + w - 8, ly + 8).stroke().restore();
      if (v) doc.font(F.r).fontSize(7.5).fillColor(COLOR.tinta).text(cortar(doc, v, w - 50), fx + 42, ly - 0.5, { width: w - 50, lineBreak: false });
    });
  });
  return y + alto + 6;
}

/**
 * Pie estándar en todas las páginas (12.6.7): «Generado por Logbook el dd/mm/aaaa h:mm por [usuario]», página X de Y
 * y un QR pequeño de verificación. `qrs`: un texto por página o uno solo para todas.
 */
export function pieEstandar(doc, { generadoPor = '', qr = null, qrs = [], texto = '' } = {}) {
  const cuando = ahoraBogota();
  numerarPaginas(doc, (d, i, total) => {
    const W = d.page.width, H = d.page.height, m = d.page.margins.left;
    const base = H - d.page.margins.top + 2; // el margen inferior es igual al superior
    const tam = 30;
    const q = qrs[i - 1] || qr;
    d.save().moveTo(m, base - PIE + 4).lineTo(W - m, base - PIE + 4).lineWidth(0.4).strokeColor(COLOR.linea).stroke().restore();
    if (q) dibujarQR(d, q, W - m - tam, base - tam - 1, tam);
    const ancho = W - 2 * m - (q ? tam + 10 : 0);
    d.font(F.r).fontSize(7.5).fillColor(COLOR.tenue)
      .text(cortar(d, `Generado por Logbook el ${cuando}${generadoPor ? ` por ${generadoPor}` : ''}${texto ? ` · ${texto}` : ''}`, ancho - 90), m, base - 18, { width: ancho - 90, lineBreak: false });
    d.font(F.m).fontSize(7.5).fillColor(COLOR.tinta2).text(`Página ${i} de ${total}`, m + ancho - 88, base - 18, { width: 88, align: 'right', lineBreak: false });
    if (q) d.font(F.r).fontSize(6).fillColor(COLOR.tenue).text('Verificar', W - m - tam - 44, base - 9, { width: 40, align: 'right', lineBreak: false });
  });
}

/**
 * Documento del estándar: páginas con encabezado y pie, y helpers para escribir de arriba abajo con saltos de página.
 * `cab`: datos del encabezado ({ titulo, empresa, unidad, direccion, codigo, version, fecha }).
 */
export function documentoEstandar({ titulo, horizontal = false, cab, generadoPor = '', qr = null }) {
  const { doc, terminar } = crearPdf({ titulo, horizontal });
  const W = horizontal ? CARTA[1] : CARTA[0], H = horizontal ? CARTA[0] : CARTA[1];
  const x = MARGEN, ancho = W - 2 * MARGEN;
  const limite = H - MARGEN - PIE;
  const qrs = [];
  let primera = true;
  const ctx = {
    doc, x, ancho, limite, W, H, cab, qr, y: MARGEN,
    /** Página nueva con encabezado (con otro encabezado o QR si se pasan). Devuelve la y donde sigue. */
    pagina(nuevaCab = null, nuevoQr = undefined) {
      if (nuevaCab) ctx.cab = nuevaCab;
      if (nuevoQr !== undefined) ctx.qr = nuevoQr;
      if (!primera) doc.addPage({ size: 'LETTER', layout: horizontal ? 'landscape' : 'portrait', margin: MARGEN });
      primera = false;
      qrs.push(ctx.qr);
      ctx.y = encabezadoEstandar(doc, { ...ctx.cab, x, y: MARGEN, ancho });
      return ctx.y;
    },
    /** Si no caben `h` puntos, pasa de página. */
    asegurar(h) { if (ctx.y + h > limite) ctx.pagina(); return ctx.y; },
    seccion(t) { ctx.asegurar(40); ctx.y = tituloSeccion(doc, t, x, ctx.y); return ctx.y; },
    campos(o) { ctx.asegurar(36); ctx.y = campos(doc, { x, ancho, ...o, y: ctx.y }); return ctx.y; },
    tabla(o) { ctx.y = tabla(doc, { x, limite, nuevaPagina: () => ctx.pagina(), ...o, y: ctx.y }); return ctx.y; },
    firmas(f, w = Math.min(ancho, 14 * CM)) { ctx.asegurar(2.6 * CM); ctx.y = bloqueFirmas(doc, f, x, ctx.y, w); return ctx.y; },
    parrafo(t, { tam = 9, color = COLOR.tinta2, fuente = F.r } = {}) {
      doc.font(fuente).fontSize(tam);
      ctx.asegurar(Math.min(80, doc.heightOfString(txt(t), { width: ancho })) + 6);
      doc.fillColor(color).text(t, x, ctx.y, { width: ancho });
      ctx.y = doc.y + 6;
      return ctx.y;
    },
    cerrar() { pieEstandar(doc, { generadoPor, qrs }); return terminar(); },
  };
  return ctx;
}

// Compatibilidad con los nombres anteriores (formatos y cronograma)
export function encabezadoControlado(doc, o) { return { y: encabezadoEstandar(doc, o) - 4, casillaPagina: null }; }
export function pieControlado(doc, { qrs = [], generadoPor = '' } = {}) { pieEstandar(doc, { qrs, generadoPor }); }

/**
 * Hoja de etiquetas: rejilla en carta con el tamaño pedido (cm). Cada etiqueta: QR a la izquierda; a la derecha,
 * el logo, el código interno, el nombre y la ubicación. Líneas de corte suaves.
 * activos: [{ codigo, nombre, clase, unidad, color, ubicacion }] (franja del color del motel y su nombre completo), url(codigo) → texto del QR.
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
    if (a.color) doc.save().roundedRect(x, y, W, H, 4).clip().rect(x, y, Math.max(3, W * 0.025), H).fill(a.color).restore();
    const q = H - 2 * pad;
    const qrTam = Math.min(q, W * 0.42);
    dibujarQR(doc, url(a.codigo), x + pad, y + (H - qrTam) / 2, qrTam);
    const tx = x + pad * 1.6 + qrTam, tw = W - (tx - x) - pad;
    const escala = Math.min(1, H / (3 * CM));
    const logoTam = 0.55 * CM * escala;
    let ty = y + pad;
    dibujarLogoEmpresa(doc, logo, tx, ty, logoTam);
    doc.font(F.sb).fontSize(6.5 * escala).fillColor(COLOR.tenue)
      .text(cortar(doc, empresa || 'Logbook', tw - logoTam - 3), tx + logoTam + 3, ty + logoTam / 2 - 3.5 * escala, { width: tw - logoTam - 3, lineBreak: false });
    ty += logoTam + 3 * escala;
    // El código siempre completo: la letra se achica hasta que quepa
    let tc = 10 * escala;
    doc.font(F.sb).fontSize(tc);
    while (tc > 5 && doc.widthOfString(a.codigo) > tw) { tc -= 0.25; doc.fontSize(tc); }
    doc.fillColor(COLOR.tinta).text(a.codigo, tx, ty, { width: tw, lineBreak: false });
    ty += tc + 2.5 * escala;
    doc.font(F.r).fontSize(7 * escala).fillColor(COLOR.tinta);
    doc.text(a.nombre || a.clase || '', tx, ty, { width: tw, height: 17 * escala, ellipsis: true });
    const yb = y + H - pad - 7 * escala;
    if (a.unidad) {
      doc.font(F.b).fontSize(6 * escala).fillColor(a.color || COLOR.tenue);
      doc.text(cortar(doc, String(a.unidad).toUpperCase(), tw), tx, a.ubicacion ? yb - 7.5 * escala : yb, { width: tw, lineBreak: false });
    }
    if (a.ubicacion) doc.font(F.sb).fontSize(6.5 * escala).fillColor(COLOR.tinta).text(cortar(doc, a.ubicacion, tw), tx, yb, { width: tw, lineBreak: false });
  });
  if (!activos.length) doc.font(F.r).fontSize(12).fillColor(COLOR.tinta).text('No hay activos con esos filtros.', 2 * CM, 2 * CM);
  return terminar();
}

const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
/**
 * Cronograma anual por unidad, en carta horizontal: una fila P (programado) y una E (ejecutado) por plan, 12 meses,
 * encabezado controlado y firmas de quien elabora y quien aprueba. `datos`: [{ unidad, planes, tareas, version }].
 */
export async function pdfCronograma({ anio, datos, empresa, filtros = '', generadoPor = '', qr = null }) {
  const { doc, terminar } = crearPdf({ titulo: `Cronograma anual de mantenimiento ${anio}`, horizontal: true });
  const m = MARGEN, W = CARTA[1], H = CARTA[0], ancho = W - 2 * m;
  const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const col = { n: 16, plan: 150, clase: 78, act: 34, frec: 58, resp: 84, pe: 14 };
  const fijo = Object.values(col).reduce((a, b) => a + b, 0);
  const mes = (ancho - fijo) / 12;
  const filaAlto = 11;
  datos.forEach((d, iu) => {
    if (iu > 0) doc.addPage({ size: 'LETTER', layout: 'landscape', margin: m });
    const cabecera = () => {
      const e = encabezadoControlado(doc, { empresa, unidad: d.unidad.nombre, direccion: empresa.unidades?.[d.unidad.id]?.direccion || empresa.direccion,
        titulo: `Cronograma anual de mantenimiento ${anio}`, codigo: `CRO-MTO-${d.unidad.sigla}`, version: String(d.version?.version || 1).padStart(2, '0'),
        fecha: d.version ? fechaCorta(new Date(new Date(d.version.actualizado).getTime() - 5 * 3600e3).toISOString()) : fechaCorta(hoy), x: m, y: m, ancho });
      let y = e.y + 2;
      if (filtros) { doc.font(F.r).fontSize(7).fillColor(COLOR.tenue).text(`Filtros: ${filtros}`, m, y, { width: ancho, lineBreak: false }); y += 10; }
      // Títulos de la tabla
      doc.save().rect(m, y, ancho, 16).fill(COLOR.suave).restore();
      let x = m;
      const th = (t, w, al = 'left') => { doc.font(F.sb).fontSize(7).fillColor(COLOR.tinta).text(t, x + 2, y + 4.5, { width: w - 4, align: al, lineBreak: false }); x += w; };
      th('N.º', col.n, 'center'); th('Mantenimiento', col.plan); th('Tipo de activo', col.clase); th('Activos', col.act, 'center'); th('Frecuencia', col.frec); th('Responsable', col.resp); th('', col.pe);
      MESES_CORTOS.forEach((mm) => th(mm, mes, 'center'));
      doc.save().lineWidth(0.5).strokeColor(COLOR.linea).rect(m, y, ancho, 16).stroke().restore();
      return y + 16;
    };
    let y = cabecera();
    const limite = H - m - PIE - 2.8 * CM;
    const tareasDe = (planId) => d.tareas.filter((t) => t.planId === planId);
    d.planes.forEach((p, i) => {
      if (y + 2 * filaAlto > limite) { doc.addPage({ size: 'LETTER', layout: 'landscape', margin: m }); y = cabecera(); }
      const ts = tareasDe(p.id);
      let x = m;
      const celda = (t, w, al = 'left', alto = 2 * filaAlto, negrita = false) => {
        doc.font(negrita ? F.sb : F.r).fontSize(7).fillColor(COLOR.tinta);
        doc.text(cortar(doc, t, w - 4), x + 2, y + alto / 2 - 3.5, { width: w - 4, align: al, lineBreak: false });
        x += w;
      };
      celda(String(i + 1), col.n, 'center'); celda(p.nombre, col.plan, 'left', 2 * filaAlto, true); celda(p.clase || 'Selección', col.clase);
      celda(String(p.nActivos ?? ''), col.act, 'center'); celda(p.nombreFrecuencia, col.frec); celda(p.responsable || '—', col.resp);
      const xPE = x;
      ['P', 'E'].forEach((k, j) => doc.font(F.sb).fontSize(7).fillColor(j ? COLOR.bien : COLOR.acento).text(k, xPE, y + j * filaAlto + 2, { width: col.pe, align: 'center', lineBreak: false }));
      for (let k = 0; k < 12; k++) {
        const mx = xPE + col.pe + k * mes;
        const delMes = ts.filter((t) => Number(t.fecha.slice(5, 7)) === k + 1);
        if (delMes.length) {
          const vencida = delMes.some((t) => t.estadoVisible === 'vencida');
          doc.save().rect(mx + 0.5, y + 0.5, mes - 1, filaAlto - 1).fill('#DCEEF1').restore();
          doc.font(F.r).fontSize(6.5).fillColor(COLOR.tinta).text(cortar(doc, delMes.map((t) => Number(t.fecha.slice(8, 10))).join(', '), mes - 2), mx + 1, y + 2.5, { width: mes - 2, align: 'center', lineBreak: false });
          const hechas = delMes.filter((t) => ['terminada', 'verificada'].includes(t.estado));
          if (hechas.length) {
            doc.save().rect(mx + 0.5, y + filaAlto + 0.5, mes - 1, filaAlto - 1).fill('#E2F2E8').restore();
            doc.font(F.sb).fontSize(6.5).fillColor(COLOR.bien).text(cortar(doc, hechas.map((t) => Number(String(t.terminadaDia || '').slice(8, 10)) || '✓').join(', '), mes - 2), mx + 1, y + filaAlto + 2.5, { width: mes - 2, align: 'center', lineBreak: false });
          } else if (vencida) {
            doc.save().rect(mx + 0.5, y + filaAlto + 0.5, mes - 1, filaAlto - 1).fill('#FBE9E7').restore();
            doc.font(F.sb).fontSize(6.5).fillColor(COLOR.alta).text(mes > 34 ? 'Vencida' : 'Venc.', mx + 1, y + filaAlto + 2.5, { width: mes - 2, align: 'center', lineBreak: false });
          } else if (delMes.some((t) => t.estado === 'en_ejecucion')) {
            doc.font(F.r).fontSize(6.5).fillColor(COLOR.media).text(mes > 34 ? 'En curso' : 'Curso', mx + 1, y + filaAlto + 2.5, { width: mes - 2, align: 'center', lineBreak: false });
          }
        }
      }
      // Líneas de la fila
      doc.save().lineWidth(0.4).strokeColor(COLOR.linea);
      doc.rect(m, y, ancho, 2 * filaAlto).stroke();
      doc.moveTo(xPE, y + filaAlto).lineTo(m + ancho, y + filaAlto).stroke();
      let lx = m;
      for (const w of [col.n, col.plan, col.clase, col.act, col.frec, col.resp, col.pe, ...Array(11).fill(mes)]) { lx += w; doc.moveTo(lx, y).lineTo(lx, y + 2 * filaAlto).stroke(); }
      doc.restore();
      y += 2 * filaAlto;
    });
    if (!d.planes.length) { doc.font(F.r).fontSize(9).fillColor(COLOR.tenue).text('Esta unidad no tiene planes de mantenimiento con esos filtros.', m, y + 8); y += 24; }
    // Convenciones, cumplimiento y firmas
    if (y + 3.2 * CM > H - m - PIE) { doc.addPage({ size: 'LETTER', layout: 'landscape', margin: m }); y = cabecera(); }
    y += 6;
    const c = d.cumplimiento;
    doc.font(F.r).fontSize(7).fillColor(COLOR.tinta2)
      .text(`P = programado (día del mes) · E = ejecutado (día en que se terminó) · Cumplimiento a la fecha: ${c.pct == null ? 'sin tareas vencibles' : `${String(c.pct).replace('.', ',')} % (${c.aTiempo} de ${c.total} a tiempo)`}`, m, y, { width: ancho, lineBreak: false });
    y += 14;
    bloqueFirmas(doc, ['Elaboró', 'Aprobó'], m, y, Math.min(ancho, 15 * CM));
  });
  pieEstandar(doc, { generadoPor, qr });
  return terminar();
}

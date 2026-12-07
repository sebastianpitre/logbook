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
    // El pie va dentro del margen inferior: sin esto pdfkit agregaría una página nueva al escribirlo
    const margen = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    pie(doc, i - start + 1, count);
    doc.page.margins.bottom = margen;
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

const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const fechaCorta = (f) => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : '');
const ahoraBogota = () => {
  const d = new Date(Date.now() - 5 * 3600e3);
  const h = d.getUTCHours(), m = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.toISOString().slice(0, 10).split('-').reverse().join('/')} ${h % 12 || 12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`;
};

/**
 * Encabezado controlado (formatos y cronograma): logo, razón social, NIT, unidad y dirección, título, y a la derecha
 * código, versión y fecha (la casilla «Página» se llena al final con numerarPaginas). Devuelve la y donde sigue.
 */
export function encabezadoControlado(doc, { empresa, unidad, direccion, titulo, codigo, version, fecha, x, y, ancho }) {
  const alto = 1.9 * CM;
  const der = 4.6 * CM;
  doc.save().lineWidth(0.7).strokeColor(COLOR.tinta);
  doc.rect(x, y, ancho, alto).stroke();
  doc.moveTo(x + alto, y).lineTo(x + alto, y + alto).stroke();
  doc.moveTo(x + ancho - der, y).lineTo(x + ancho - der, y + alto).stroke();
  dibujarLogoEmpresa(doc, empresa.logo, x + 0.2 * CM, y + 0.2 * CM, alto - 0.4 * CM);
  const cx = x + alto + 6, cw = ancho - alto - der - 12;
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLOR.tinta).text(cortar(doc, [empresa.razonSocial || 'Empresa (configure la razón social)', empresa.nit ? `NIT ${empresa.nit}` : ''].filter(Boolean).join(' · '), cw), cx, y + 6, { width: cw, align: 'center', lineBreak: false });
  doc.font('Helvetica').fontSize(8).fillColor(COLOR.tinta2).text(cortar(doc, [unidad, direccion].filter(Boolean).join(' · '), cw), cx, y + 18, { width: cw, align: 'center', lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(COLOR.tinta).text(titulo, cx, y + 31, { width: cw, align: 'center', height: alto - 33, ellipsis: true });
  const rx = x + ancho - der + 6, rw = der - 12;
  const filas = [['Código', codigo || '—'], ['Versión', version || '01'], ['Fecha', fecha || '—'], ['Página', '']];
  const fh = alto / filas.length;
  filas.forEach(([k, v], i) => {
    if (i) doc.moveTo(x + ancho - der, y + i * fh).lineTo(x + ancho, y + i * fh).stroke();
    doc.font('Helvetica-Bold').fontSize(7).fillColor(COLOR.tenue).text(k, rx, y + i * fh + fh / 2 - 3.5, { width: 40, lineBreak: false });
    doc.font('Helvetica').fontSize(7.5).fillColor(COLOR.tinta).text(cortar(doc, v, rw - 42), rx + 42, y + i * fh + fh / 2 - 3.8, { width: rw - 42, lineBreak: false });
  });
  doc.restore();
  return { y: y + alto, casillaPagina: { x: rx + 42, y: y + 3 * fh + fh / 2 - 3.8, w: rw - 42 } };
}

/** Bloque de firmas en blanco (para firmar a mano). `firmas`: ['Elaboró', 'Aprobó'] o con nombre: [{ titulo, nombre, cargo }]. */
export function bloqueFirmas(doc, firmas, x, y, ancho) {
  const n = firmas.length, sep = 0.6 * CM, w = (ancho - sep * (n - 1)) / n, alto = 2.3 * CM;
  firmas.forEach((f0, i) => {
    const f = typeof f0 === 'string' ? { titulo: f0 } : f0;
    const fx = x + i * (w + sep);
    doc.save().lineWidth(0.6).strokeColor(COLOR.tinta).rect(fx, y, w, alto).stroke().restore();
    doc.font('Helvetica-Bold').fontSize(8).fillColor(COLOR.tinta).text(f.titulo, fx + 5, y + 4, { width: w - 10, lineBreak: false });
    const lineas = [['Nombre', f.nombre], ['Cargo', f.cargo], ['Firma', ''], ['Fecha', '']];
    lineas.forEach(([k, v], j) => {
      const ly = y + 16 + j * 12;
      doc.font('Helvetica').fontSize(7).fillColor(COLOR.tenue).text(k, fx + 5, ly, { width: 34, lineBreak: false });
      doc.save().lineWidth(0.4).strokeColor(COLOR.linea).moveTo(fx + 40, ly + 8).lineTo(fx + w - 6, ly + 8).stroke().restore();
      if (v) doc.font('Helvetica').fontSize(7.5).fillColor(COLOR.tinta).text(cortar(doc, v, w - 48), fx + 42, ly, { width: w - 48, lineBreak: false });
    });
  });
  return y + alto;
}

/** Pie: fecha de generación, texto propio y «Página X de Y» (también en la casilla del encabezado). */
export function pieControlado(doc, { texto = '', casillas = [], qrs = [] } = {}) {
  numerarPaginas(doc, (d, i, total) => {
    const W = d.page.width, H = d.page.height, m = d.page.margins.left;
    // QR de verificación: lleva al registro en Logbook para comprobar que el documento es auténtico
    const qr = qrs[i - 1];
    if (qr) {
      const tam = 1.45 * CM;
      dibujarQR(d, qr, W - m - tam, H - 1.05 * CM - tam - 2, tam);
      d.font('Helvetica').fontSize(6).fillColor(COLOR.tenue).text('Verificar en Logbook', W - m - tam - 70, H - 1.05 * CM - tam / 2 - 3, { width: 66, align: 'right', lineBreak: false });
    }
    d.font('Helvetica').fontSize(7).fillColor(COLOR.tenue)
      .text(`Generado el ${ahoraBogota()} con Logbook (Ocloudev)${texto ? ` · ${texto}` : ''}`, m, H - 0.9 * CM, { width: W - 2 * m - 80, lineBreak: false });
    d.text(`Página ${i} de ${total}`, W - m - 80, H - 0.9 * CM, { width: 80, align: 'right', lineBreak: false });
    const c = casillas[i - 1];
    if (c) d.font('Helvetica').fontSize(7.5).fillColor(COLOR.tinta).text(`${i} de ${total}`, c.x, c.y, { width: c.w, lineBreak: false });
  });
}

/**
 * Cronograma anual por unidad, en carta horizontal: una fila P (programado) y una E (ejecutado) por plan, 12 meses,
 * encabezado controlado y firmas de quien elabora y quien aprueba. `datos`: [{ unidad, planes, tareas, version }].
 */
export async function pdfCronograma({ anio, datos, empresa, filtros = '' }) {
  const { doc, terminar } = crearPdf({ titulo: `Cronograma anual de mantenimiento ${anio}`, horizontal: true, margen: 1 * CM });
  const m = 1 * CM, W = CARTA[1], H = CARTA[0], ancho = W - 2 * m;
  const casillas = [];
  const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const col = { n: 16, plan: 150, clase: 78, act: 34, frec: 58, resp: 84, pe: 14 };
  const fijo = Object.values(col).reduce((a, b) => a + b, 0);
  const mes = (ancho - fijo) / 12;
  const filaAlto = 11;
  datos.forEach((d, iu) => {
    if (iu > 0) doc.addPage({ size: 'LETTER', layout: 'landscape', margin: m });
    const cabecera = () => {
      const e = encabezadoControlado(doc, { empresa, unidad: d.unidad.nombre, direccion: empresa.unidades?.[d.unidad.id]?.direccion || empresa.direccion,
        titulo: `CRONOGRAMA ANUAL DE MANTENIMIENTO ${anio}`, codigo: `CRO-MTO-${d.unidad.sigla}`, version: String(d.version?.version || 1).padStart(2, '0'),
        fecha: d.version ? fechaCorta(new Date(new Date(d.version.actualizado).getTime() - 5 * 3600e3).toISOString()) : fechaCorta(hoy), x: m, y: m, ancho });
      casillas.push(e.casillaPagina);
      let y = e.y + 6;
      if (filtros) { doc.font('Helvetica').fontSize(7).fillColor(COLOR.tenue).text(`Filtros: ${filtros}`, m, y, { width: ancho, lineBreak: false }); y += 10; }
      // Títulos de la tabla
      doc.save().rect(m, y, ancho, 16).fill(COLOR.suave).restore();
      let x = m;
      const th = (t, w, al = 'left') => { doc.font('Helvetica-Bold').fontSize(7).fillColor(COLOR.tinta).text(t, x + 2, y + 4.5, { width: w - 4, align: al, lineBreak: false }); x += w; };
      th('N.º', col.n, 'center'); th('Mantenimiento', col.plan); th('Tipo de activo', col.clase); th('Activos', col.act, 'center'); th('Frecuencia', col.frec); th('Responsable', col.resp); th('', col.pe);
      MESES_CORTOS.forEach((mm) => th(mm, mes, 'center'));
      doc.save().lineWidth(0.5).strokeColor(COLOR.linea).rect(m, y, ancho, 16).stroke().restore();
      return y + 16;
    };
    let y = cabecera();
    const limite = H - m - 3.4 * CM;
    const tareasDe = (planId) => d.tareas.filter((t) => t.planId === planId);
    d.planes.forEach((p, i) => {
      if (y + 2 * filaAlto > limite) { doc.addPage({ size: 'LETTER', layout: 'landscape', margin: m }); y = cabecera(); }
      const ts = tareasDe(p.id);
      let x = m;
      const celda = (t, w, al = 'left', alto = 2 * filaAlto, negrita = false) => {
        doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(7).fillColor(COLOR.tinta);
        doc.text(cortar(doc, t, w - 4), x + 2, y + alto / 2 - 3.5, { width: w - 4, align: al, lineBreak: false });
        x += w;
      };
      celda(String(i + 1), col.n, 'center'); celda(p.nombre, col.plan, 'left', 2 * filaAlto, true); celda(p.clase || 'Selección', col.clase);
      celda(String(p.nActivos ?? ''), col.act, 'center'); celda(p.nombreFrecuencia, col.frec); celda(p.responsable || '—', col.resp);
      const xPE = x;
      ['P', 'E'].forEach((k, j) => doc.font('Helvetica-Bold').fontSize(7).fillColor(j ? COLOR.bien : COLOR.acento).text(k, xPE, y + j * filaAlto + 2, { width: col.pe, align: 'center', lineBreak: false }));
      for (let k = 0; k < 12; k++) {
        const mx = xPE + col.pe + k * mes;
        const delMes = ts.filter((t) => Number(t.fecha.slice(5, 7)) === k + 1);
        if (delMes.length) {
          const vencida = delMes.some((t) => t.estadoVisible === 'vencida');
          doc.save().rect(mx + 0.5, y + 0.5, mes - 1, filaAlto - 1).fill('#DCEEF1').restore();
          doc.font('Helvetica').fontSize(6.5).fillColor(COLOR.tinta).text(cortar(doc, delMes.map((t) => Number(t.fecha.slice(8, 10))).join(', '), mes - 2), mx + 1, y + 2.5, { width: mes - 2, align: 'center', lineBreak: false });
          const hechas = delMes.filter((t) => ['terminada', 'verificada'].includes(t.estado));
          if (hechas.length) {
            doc.save().rect(mx + 0.5, y + filaAlto + 0.5, mes - 1, filaAlto - 1).fill('#E2F2E8').restore();
            doc.font('Helvetica-Bold').fontSize(6.5).fillColor(COLOR.bien).text(cortar(doc, hechas.map((t) => Number(String(t.terminadaDia || '').slice(8, 10)) || '✓').join(', '), mes - 2), mx + 1, y + filaAlto + 2.5, { width: mes - 2, align: 'center', lineBreak: false });
          } else if (vencida) {
            doc.save().rect(mx + 0.5, y + filaAlto + 0.5, mes - 1, filaAlto - 1).fill('#FBE9E7').restore();
            doc.font('Helvetica-Bold').fontSize(6.5).fillColor(COLOR.alta).text(mes > 34 ? 'Vencida' : 'Venc.', mx + 1, y + filaAlto + 2.5, { width: mes - 2, align: 'center', lineBreak: false });
          } else if (delMes.some((t) => t.estado === 'en_ejecucion')) {
            doc.font('Helvetica').fontSize(6.5).fillColor(COLOR.media).text('En curso', mx + 1, y + filaAlto + 2.5, { width: mes - 2, align: 'center', lineBreak: false });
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
    if (!d.planes.length) { doc.font('Helvetica').fontSize(9).fillColor(COLOR.tenue).text('Esta unidad no tiene planes de mantenimiento con esos filtros.', m, y + 8); y += 24; }
    // Convenciones, cumplimiento y firmas
    if (y + 3.2 * CM > H - m - 0.6 * CM) { doc.addPage({ size: 'LETTER', layout: 'landscape', margin: m }); y = cabecera(); }
    y += 6;
    const c = d.cumplimiento;
    doc.font('Helvetica').fontSize(7).fillColor(COLOR.tinta2)
      .text(`P = programado (día del mes) · E = ejecutado (día en que se terminó) · Cumplimiento a la fecha: ${c.pct == null ? 'sin tareas vencibles' : `${String(c.pct).replace('.', ',')} % (${c.aTiempo} de ${c.total} a tiempo)`}`, m, y, { width: ancho, lineBreak: false });
    y += 14;
    bloqueFirmas(doc, ['Elaboró', 'Aprobó'], m, y, Math.min(ancho, 15 * CM));
  });
  pieControlado(doc, { casillas });
  return terminar();
}

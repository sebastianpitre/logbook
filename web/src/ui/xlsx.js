// Lectura y escritura de Excel (.xlsx) sin librerías pesadas: un .xlsx es un ZIP con XML adentro.
// fflate (8 KB) comprime y descomprime; el XML se arma y se lee aquí.
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';

const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
const todos = (nodo, nombre) => [...nodo.getElementsByTagNameNS('*', nombre)];
const columna = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

/** Lee un .xlsx. Devuelve [{ nombre, filas: [[texto, …], …] }] (todas las celdas como texto). */
export async function leerXlsx(archivo) {
  const datos = new Uint8Array(await archivo.arrayBuffer());
  let z;
  try { z = unzipSync(datos); } catch { throw new Error('El archivo no es un Excel (.xlsx) válido. Guárdelo como «Libro de Excel (.xlsx)».'); }
  const texto = (ruta) => (z[ruta] ? strFromU8(z[ruta]) : null);
  const libro = texto('xl/workbook.xml');
  if (!libro) throw new Error('El archivo no es un Excel (.xlsx) válido.');
  const rels = {};
  for (const r of todos(xml(texto('xl/_rels/workbook.xml.rels') || '<x/>'), 'Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target');
  const compartidos = [];
  const ss = texto('xl/sharedStrings.xml');
  if (ss) for (const si of todos(xml(ss), 'si')) compartidos.push(todos(si, 't').map((t) => t.textContent).join(''));
  const hojas = [];
  for (const h of todos(xml(libro), 'sheet')) {
    const rid = h.getAttribute('r:id') || h.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let destino = rels[rid] || '';
    destino = destino.startsWith('/') ? destino.slice(1) : `xl/${destino.replace(/^\.\//, '')}`;
    const doc = texto(destino);
    if (!doc) continue;
    const filas = [];
    for (const fila of todos(xml(doc), 'row')) {
      const r = Number(fila.getAttribute('r')) - 1;
      const celdas = [];
      for (const c of todos(fila, 'c')) {
        const ref = c.getAttribute('r');
        const i = ref ? columna(ref) : celdas.length;
        const t = c.getAttribute('t');
        const v = todos(c, 'v')[0]?.textContent ?? '';
        let valor;
        if (t === 's') valor = compartidos[Number(v)] ?? '';
        else if (t === 'inlineStr') valor = todos(c, 't').map((x) => x.textContent).join('');
        else if (t === 'b') valor = v === '1' ? 'VERDADERO' : 'FALSO';
        else valor = v;
        celdas[i] = valor;
      }
      filas[Number.isNaN(r) ? filas.length : r] = Array.from(celdas, (x) => x ?? '');
    }
    hojas.push({ nombre: h.getAttribute('name'), filas: Array.from(filas, (x) => x ?? []) });
  }
  return hojas;
}

// Caracteres de control que Excel no acepta dentro del XML
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(CONTROL, '');
const letra = (i) => { let s = ''; i += 1; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

// ---------- Formatos de celda (12.6): fecha como fecha, pesos con separador de miles, horas como número
const FECHA = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ \u00a0](\d{1,2}):(\d{2})[ \u00a0]([ap])\.[ \u00a0]?m\.)?$/;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Número de serie de Excel para una fecha (y hora) local. */
const serie = (a, m, d, h = 0, mi = 0) => (Date.UTC(a, m - 1, d, h, mi) - Date.UTC(1899, 11, 30)) / 864e5;
function comoFecha(v) {
  if (v instanceof Date) { const b = new Date(v.getTime() - 5 * 3600e3); return { n: serie(b.getUTCFullYear(), b.getUTCMonth() + 1, b.getUTCDate(), b.getUTCHours(), b.getUTCMinutes()), hora: true }; }
  const s = String(v);
  let m = FECHA.exec(s);
  if (m) {
    let h = m[4] == null ? 0 : Number(m[4]) % 12;
    if (m[6] === 'p') h += 12;
    return { n: serie(+m[3], +m[2], +m[1], h, m[5] == null ? 0 : +m[5]), hora: m[4] != null };
  }
  m = ISO.exec(s);
  if (m) return { n: serie(+m[1], +m[2], +m[3]), hora: false };
  return null;
}
const PESOS = /(costo|valor|venta perdida|precio|total \(\$\)|\$)/i;
const HORAS = /(horas|\(h\)|promedio|mediana|días|%)/i;

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="4"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy h:mm AM/PM"/><numFmt numFmtId="166" formatCode="&quot;$&quot; #,##0"/><numFmt numFmtId="167" formatCode="#,##0.0"/></numFmts>
<fonts count="5"><font><sz val="10"/><color rgb="FF11313A"/><name val="Inter"/><family val="2"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Inter"/><family val="2"/></font><font><b/><sz val="14"/><color rgb="FF11313A"/><name val="Inter"/><family val="2"/></font><font><sz val="10"/><color rgb="FF5F757C"/><name val="Inter"/><family val="2"/></font><font><b/><sz val="10"/><color rgb="FF11313A"/><name val="Inter"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0E6B75"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FFDAE2E4"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="0"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const S = { cab: 1, titulo: 2, sub: 3, fecha: 4, fechaHora: 5, pesos: 6, decimal: 7, texto: 8, entero: 9 };

/** Logo horizontal en PNG para el encabezado de los Excel (se baja una vez). */
let logoCache = null;
export async function logoExcel() {
  if (logoCache) return logoCache;
  try { const r = await fetch('/marca/logo-horizontal.png'); if (r.ok) logoCache = new Uint8Array(await r.arrayBuffer()); } catch { /* sin logo */ }
  return logoCache;
}

/**
 * Crea un .xlsx. hojas: [{ nombre, filas: [[…]], anchos?: [n…] }]; la primera fila de `filas` es el encabezado de la tabla.
 * Con `reporte` ({ titulo, empresa, unidad, rango, generado, logo }) aplica el estándar 12.6: arriba el logo, el título,
 * la empresa, la unidad, el rango y la fecha de generación; luego la tabla con encabezado verde petróleo, filtros,
 * encabezado inmovilizado, formatos reales (fecha, pesos, número) e impresión horizontal ajustada al ancho.
 * Sin `reporte` (plantillas para importar) la tabla empieza en la fila 1.
 */
export function crearXlsx(hojas, reporte = null) {
  const archivos = {};
  const nombres = hojas.map((h, i) => (String(h.nombre || `Hoja${i + 1}`).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31)));
  const conLogo = !!reporte?.logo;
  const definidos = [];
  if (conLogo) archivos['xl/media/logo.png'] = reporte.logo;
  hojas.forEach((h, k) => {
    const meta = reporte ? [[reporte.titulo], [reporte.empresa || ''], [[reporte.unidad, reporte.rango].filter(Boolean).join(' · ')], [reporte.generado ? `Generado el ${reporte.generado}` : '']] : [];
    const inicio = reporte ? meta.length + 2 : 1; // fila (1 = primera) del encabezado de la tabla
    const encabezado = h.filas[0] || [];
    const ncol = Math.max(1, ...h.filas.map((f) => f.length));
    // Tipo de cada columna por su encabezado y sus valores
    const tipoCol = encabezado.map((t, c) => {
      const vals = h.filas.slice(1).map((f) => f[c]).filter((v) => v != null && v !== '');
      if (vals.length && vals.every((v) => typeof v === 'number')) return PESOS.test(String(t)) ? 'pesos' : HORAS.test(String(t)) || vals.some((v) => !Number.isInteger(v)) ? 'decimal' : 'entero';
      return 'texto';
    });
    const celda = (v, ref, r, c) => {
      if (v == null || v === '') return '';
      if (r < inicio) {
        const st = r === 1 ? S.titulo : S.sub;
        return `<c r="${ref}" t="inlineStr" s="${reporte ? st : 0}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }
      if (r === inicio) return `<c r="${ref}" t="inlineStr" s="${S.cab}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      if (typeof v === 'number' && Number.isFinite(v)) {
        const st = reporte ? S[tipoCol[c] || 'decimal'] ?? S.decimal : 0;
        return `<c r="${ref}" s="${st}"><v>${v}</v></c>`;
      }
      if (reporte) {
        const f = comoFecha(v);
        if (f) return `<c r="${ref}" s="${f.hora ? S.fechaHora : S.fecha}"><v>${f.n}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr"${reporte ? ` s="${S.texto}"` : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    };
    const filas = [...meta.map((m) => m.map((x) => x)), ...(reporte ? [[]] : []), ...h.filas];
    // Con título, el texto va desde la columna C para dejar el logo en A1:B4
    const desplazar = (f, r) => (reporte && r <= meta.length && conLogo ? ['', '', ...f] : f);
    const xmlFilas = filas.map((f0, i) => {
      const r = i + 1;
      const f = desplazar(f0, r);
      const alto = reporte && r === 1 ? ' ht="22" customHeight="1"' : reporte && r === inicio ? ' ht="20" customHeight="1"' : '';
      return `<row r="${r}"${alto}>${f.map((v, c) => celda(v, `${letra(c)}${r}`, r, c)).join('')}</row>`;
    }).join('');
    const anchos = h.anchos || Array.from({ length: ncol }, (_, i) => {
      const largo = Math.max(...h.filas.slice(0, 300).map((f) => {
        const v = f[i];
        if (typeof v === 'number') return tipoCol[i] === 'pesos' ? String(Math.round(v)).length + 5 : String(v).length + 2;
        if (v != null && comoFecha(v)) return comoFecha(v).hora ? 19 : 11;
        return String(v ?? '').length;
      }));
      return Math.min(60, Math.max(9, largo + 2));
    });
    const ultima = inicio + h.filas.length - 1;
    const rango = `A${inicio}:${letra(ncol - 1)}${Math.max(inicio, ultima)}`;
    const nombreHoja = `'${nombres[k].replace(/'/g, "''")}'`;
    if (reporte && h.filas.length > 1) definidos.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${k}" hidden="1">${esc(`${nombreHoja}!$A$${inicio}:$${letra(ncol - 1)}$${ultima}`)}</definedName>`);
    if (reporte) definidos.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${k}">${esc(`${nombreHoja}!$${inicio}:$${inicio}`)}</definedName>`);
    const pane = `<pane ySplit="${inicio}" topLeftCell="A${inicio + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${inicio + 1}" sqref="A${inicio + 1}"/>`;
    archivos[`xl/worksheets/sheet${k + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${reporte ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ''}<sheetViews><sheetView workbookViewId="0"${reporte ? ' showGridLines="0"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${anchos.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join('')}</cols><sheetData>${xmlFilas}</sheetData>${reporte && h.filas.length > 1 ? `<autoFilter ref="${rango}"/>` : ''}${reporte ? '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;L&amp;8Logbook&amp;R&amp;8Página &amp;P de &amp;N</oddFooter></headerFooter>' : ''}${conLogo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`);
    if (conLogo) {
      archivos[`xl/worksheets/_rels/sheet${k + 1}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${k + 1}.xml"/></Relationships>`);
      // 1,9 cm × 0,55 cm aprox. (proporción del logo 722 × 208)
      const cy = 500000, cx = Math.round(cy * 722 / 208);
      archivos[`xl/drawings/drawing${k + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>60000</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>60000</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo Logbook"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`);
      archivos[`xl/drawings/_rels/drawing${k + 1}.xml.rels`] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/></Relationships>');
    }
  });
  archivos['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${conLogo ? '<Default Extension="png" ContentType="image/png"/>' : ''}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${conLogo ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : ''}`).join('')}</Types>`);
  archivos['_rels/.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  archivos['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nombres.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${definidos.length ? `<definedNames>${definidos.join('')}</definedNames>` : ''}</workbook>`);
  archivos['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  archivos['xl/styles.xml'] = strToU8(ESTILOS.replace(/\n/g, ''));
  return new Blob([zipSync(archivos, { level: 6 })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function descargar(blob, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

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

/**
 * Crea un .xlsx. hojas: [{ nombre, filas: [[…]], anchos?: [n…] }]. La primera fila va en negrita y queda fija.
 * Los números se guardan como número; lo demás como texto.
 */
export function crearXlsx(hojas) {
  const archivos = {};
  const nombres = hojas.map((h, i) => (String(h.nombre || `Hoja${i + 1}`).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31)));
  archivos['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  archivos['_rels/.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  archivos['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nombres.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  archivos['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  archivos['xl/styles.xml'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCEEF1"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  hojas.forEach((h, k) => {
    const anchos = h.anchos || (h.filas[0] || []).map((_, i) => Math.min(60, Math.max(10, ...h.filas.slice(0, 200).map((f) => String(f[i] ?? '').length + 2))));
    const filas = h.filas.map((f, r) => `<row r="${r + 1}">${f.map((v, c) => {
      if (v == null || v === '') return '';
      const ref = `${letra(c)}${r + 1}`, s = r === 0 ? ' s="1"' : '';
      return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join('')}</row>`).join('');
    archivos[`xl/worksheets/sheet${k + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${anchos.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join('')}</cols><sheetData>${filas}</sheetData></worksheet>`);
  });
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

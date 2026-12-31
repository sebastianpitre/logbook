// §9.9 Lo que se puede sacar del texto de la placa de un equipo: marca, modelo, serie, refrigerante, voltaje y capacidad.
// La lectura propone; la persona siempre revisa antes de guardar.
const MARCAS = ['Samsung', 'LG', 'Panasonic', 'Sony', 'Philips', 'Hisense', 'TCL', 'Kalley', 'Challenger', 'Haceb', 'Mabe', 'Whirlpool', 'Electrolux', 'Midea', 'Carrier', 'York', 'Trane', 'Lennox',
  'Daikin', 'Gree', 'Mitsubishi', 'Fujitsu', 'Toshiba', 'Hitachi', 'Haier', 'Aux', 'Olimpo', 'Starlight', 'Comfortfresh', 'Confortfresh', 'Innovair', 'Hyundai', 'Rheem', 'Bosch', 'Centrales', 'Indurama',
  'Abba', 'Imbera', 'Pedrollo', 'Barnes', 'Evans', 'Pentair', 'Hayward', 'Weg', 'Siemens', 'Ihm', 'Altamira', 'Jacuzzi', 'Simply', 'Exclusiv', 'Caixun', 'Sharp', 'AOC', 'RCA', 'Sankey'];
const limpio = (s) => String(s || '').replace(/[|“”"']/g, '').replace(/\s+/g, ' ').trim();
/** El valor que sigue a la palabra, en la misma línea o en la de abajo. Debe tener al menos un número. */
function despuesDe(lineas, palabra, patron = /[A-Z0-9][A-Z0-9\-/.]{3,24}/gi) {
  for (let i = 0; i < lineas.length; i += 1) {
    const m = lineas[i].match(palabra);
    if (!m) continue;
    for (const t of [lineas[i].slice(m.index + m[0].length), lineas[i + 1] || '']) {
      const v = (t.match(patron) || []).find((x) => /\d/.test(x));
      if (v) return v.replace(/[-/.]+$/, '').toUpperCase();
    }
  }
  return null;
}
export function leerPlaca(texto) {
  const lineas = String(texto || '').split(/\r?\n/).map(limpio).filter(Boolean);
  const todo = lineas.join('\n');
  const marca = MARCAS.find((m) => new RegExp(`(^|[^a-z])${m}([^a-z]|$)`, 'i').test(todo)) || null;
  const serie = despuesDe(lineas, /\b(serial\s*(number|no|n[o°º])?|s\s*\/\s*n|(n[o°º]\.?\s*de\s*)?serie|ser\.?\s*no)\b[\s.:°º#-]*/i);
  const modelo = despuesDe(lineas, /\b(model[o]?|mod|m\s*\/\s*n|type\s*no)\b(\s*(no|n[o°º]|name|code))?[\s.:°º#-]*/i);
  const gas = todo.match(/\bR\s*-?\s*(22|32|134\s?a|290|404\s?a|407\s?c|410\s?a|600\s?a)\b/i);
  const btu = todo.match(/\b(\d{1,2}[.,]?\d{3})\s*BTU/i);
  const volt = todo.match(/\b(1[0-3]\d|2[0-4]\d|4[0-8]\d)(\s*[-/]\s*(1[0-3]\d|2[0-4]\d))?\s*V(\b|~|A)/i);
  return Object.fromEntries(Object.entries({
    marca, modelo: modelo === serie ? null : modelo, serie,
    refrigerante: gas ? `R${gas[1].replace(/\s/g, '').toUpperCase()}`.replace(/A$/, 'A') : null,
    capacidad: btu ? `${btu[1].replace(/[.,]/g, '')} BTU` : null,
    voltaje: volt ? `${volt[1]}${volt[3] ? `-${volt[3]}` : ''} V` : null,
  }).filter(([, v]) => v));
}

// Textos automáticos: singular y plural, y el dispositivo desde el que alguien ingresa.

/** «1 habitación», «3 habitaciones». `n` se escribe con separador de miles colombiano. */
export function plural(n, uno, varios) {
  const v = Number(n) || 0;
  return `${v.toLocaleString('es-CO')} ${v === 1 ? uno : varios}`;
}

/** Solo la palabra, sin el número: «vez» o «veces». */
export const palabra = (n, uno, varios) => (Number(n) === 1 ? uno : varios);

/** Descripción corta del dispositivo a partir del User-Agent: «Android · Chrome», «iPhone · Safari», «Windows · Edge». */
export function dispositivo(ua) {
  const t = String(ua || '');
  if (!t) return null;
  const so = /iPhone/.test(t) ? 'iPhone' : /iPad/.test(t) ? 'iPad' : /Android/.test(t) ? 'Android' : /Windows/.test(t) ? 'Windows'
    : /Mac OS X|Macintosh/.test(t) ? 'Mac' : /CrOS/.test(t) ? 'Chromebook' : /Linux/.test(t) ? 'Linux' : null;
  const nav = /Edg(A|iOS)?\//.test(t) ? 'Edge' : /OPR\//.test(t) ? 'Opera' : /SamsungBrowser/.test(t) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(t) ? 'Firefox' : /CriOS|Chrome\//.test(t) ? 'Chrome' : /Safari\//.test(t) ? 'Safari'
      : /curl|wget|python|node|axios|Go-http/i.test(t) ? 'Programa (no navegador)' : null;
  const partes = [so, nav].filter(Boolean);
  return partes.length ? partes.join(' · ') : t.slice(0, 60);
}

/** NIT con puntos y dígito de verificación de la DIAN: 901071539 → 901.071.539-1 (si ya trae el dígito, lo respeta). */
export function formatoNit(nit) {
  const t = String(nit || '').trim();
  if (!t) return '';
  const m = /^([\d.\s]+?)(?:\s*-\s*(\d))?$/.exec(t);
  if (!m) return t;
  const base = m[1].replace(/\D/g, '');
  if (!base || base.length > 15) return t;
  let dv = m[2];
  if (dv == null) {
    const pesosDian = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
    const suma = [...base].reverse().reduce((s, d, i) => s + Number(d) * pesosDian[i], 0) % 11;
    dv = String(suma > 1 ? 11 - suma : suma);
  }
  return `${base.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}

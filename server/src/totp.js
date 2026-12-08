// Verificación en dos pasos con app autenticadora (TOTP, RFC 6238: códigos de 6 dígitos cada 30 segundos).
// Compatible con Google Authenticator, Microsoft Authenticator, Authy y similares. Sin dependencias externas.
import crypto from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(buf) {
  let bits = 0, valor = 0, out = '';
  for (const b of buf) {
    valor = (valor << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(valor << (5 - bits)) & 31];
  return out;
}
export function desdeBase32(s) {
  const limpio = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, valor = 0;
  const out = [];
  for (const ch of limpio) {
    valor = (valor << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const nuevoSecreto = () => base32(crypto.randomBytes(20));

export function codigoTotp(secreto, ms = Date.now(), paso = 30) {
  const contador = Math.floor(ms / 1000 / paso);
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(contador));
  const h = crypto.createHmac('sha1', desdeBase32(secreto)).update(b).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}

/** Acepta el código actual y uno antes o después (relojes de celular algo desfasados). */
export function verificarTotp(secreto, codigo, ms = Date.now()) {
  const c = String(codigo || '').replace(/\D/g, '');
  if (!secreto || c.length !== 6) return false;
  return [-1, 0, 1].some((d) => {
    const esperado = codigoTotp(secreto, ms + d * 30000);
    return crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(c));
  });
}

/** Enlace que leen las apps autenticadoras desde un QR. */
export const uriTotp = ({ secreto, cuenta, emisor = 'Logbook' }) =>
  `otpauth://totp/${encodeURIComponent(`${emisor}:${cuenta}`)}?secret=${secreto}&issuer=${encodeURIComponent(emisor)}&algorithm=SHA1&digits=6&period=30`;

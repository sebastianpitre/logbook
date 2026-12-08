// Correo opcional (aviso de cada ingreso del Superadministrador). Se activa con SMTP_URL en el .env;
// sin él, los avisos quedan solo en la app.
import nodemailer from 'nodemailer';

export function crearCorreo({ url, de = 'Logbook <no-responder@ocloudev.lat>', log } = {}) {
  if (!url) return null;
  const t = nodemailer.createTransport(url);
  return async (para, asunto, texto) => {
    if (!para) return;
    try { await t.sendMail({ from: de, to: para, subject: asunto, text: texto }); } catch (e) { log?.warn?.({ err: e.message }, 'Correo no enviado'); }
  };
}

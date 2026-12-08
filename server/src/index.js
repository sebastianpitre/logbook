import { crearApp } from './app.js';

const app = await crearApp({
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/logbook',
  seguro: process.env.COOKIE_SEGURA === '1',
  webDir: process.env.WEB_DIR || null,
  admin: { usuario: process.env.ADMIN_USUARIO, clave: process.env.ADMIN_CLAVE },
  detrasDeProxy: process.env.DETRAS_DE_PROXY === '1',
  dirFotos: process.env.FOTOS_DIR || '/datos/fotos',
  vapid: { publica: process.env.VAPID_PUBLICA, privada: process.env.VAPID_PRIVADA, contacto: process.env.VAPID_CONTACTO },
  whatsapp: { token: process.env.WHATSAPP_TOKEN, telefonoId: process.env.WHATSAPP_TELEFONO_ID, plantilla: process.env.WHATSAPP_PLANTILLA || 'aviso_logbook',
    idioma: process.env.WHATSAPP_IDIOMA || 'es', urlBase: String(process.env.URL_PUBLICA || 'https://logbook.ocloudev.lat').replace(/\/+$/, '') },
  // Solo para la demo local: DOS_PASOS_SUPER=0 no pide el código al Superadministrador. En el servidor siempre se pide.
  dosPasosSuper: process.env.DOS_PASOS_SUPER !== '0',
  smtp: { url: process.env.SMTP_URL, de: process.env.SMTP_DE, superadmin: process.env.SUPERADMIN_CORREO },
  alfil: { url: process.env.ALFIL_URL || 'https://alfil.ocloudev.lat', token: process.env.ALFIL_TOKEN },
});

const cerrar = async () => { await app.close(); process.exit(0); };
process.on('SIGTERM', cerrar);
process.on('SIGINT', cerrar);

await app.listen({ host: process.env.HOST || '0.0.0.0', port: Number(process.env.PORT || 3000) });

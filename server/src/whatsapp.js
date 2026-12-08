// 7.1 Avisos por WhatsApp con la API oficial de Meta (WhatsApp Cloud API).
// Se activa solo si el .env trae WHATSAPP_TOKEN y WHATSAPP_TELEFONO_ID. Cada usuario decide en «Mi cuenta» si recibe avisos y a qué número.
// Fuera de una conversación abierta, Meta solo deja enviar plantillas aprobadas: la plantilla (WHATSAPP_PLANTILLA) tiene 3 variables:
// {{1}} título, {{2}} detalle y {{3}} enlace.

/** Tipos de aviso que justifican un WhatsApp (los demás se quedan en la campanita y el push). */
export const TIPOS_WHATSAPP = new Set(['asignado', 'sin_asignar', 'ingreso_nuevo', 'no_fui_yo', 'muy_urgente', 'vencido', 'reabierto', 'compromiso', 'tarea_vencida', 'tarea_proxima', 'certificacion', 'repuesto_bajo', 'chequeo_pendiente', 'garantia']);

export function crearCanalWhatsapp({ db, log, token, telefonoId, plantilla = 'aviso_logbook', idioma = 'es', urlBase = '', enviar = globalThis.fetch }) {
  if (!token || !telefonoId) return null;
  const recorte = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n) || '-';
  return async function canalWhatsapp({ usuarioId, tipo, titulo, texto, url }) {
    if (!TIPOS_WHATSAPP.has(tipo)) return;
    const { rows: [u] } = await db.query('select telefono from usuarios where id = $1 and activo and avisos_whatsapp and telefono is not null', [usuarioId]);
    if (!u) return;
    const cuerpo = {
      messaging_product: 'whatsapp', to: u.telefono, type: 'template',
      template: { name: plantilla, language: { code: idioma }, components: [{ type: 'body', parameters: [
        { type: 'text', text: recorte(titulo, 120) }, { type: 'text', text: recorte(texto, 400) }, { type: 'text', text: `${urlBase}${url || '/'}` }] }] },
    };
    const r = await enviar(`https://graph.facebook.com/v21.0/${telefonoId}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
    });
    if (!r.ok) log?.warn?.({ status: r.status, detalle: (await r.text().catch(() => '')).slice(0, 300) }, 'WhatsApp no enviado');
  };
}

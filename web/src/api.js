// Cliente de la API. Toda escritura lleva la cabecera propia (protección CSRF).
export class ErrorApi extends Error {
  constructor(status, mensaje, detalle, codigo) { super(mensaje); this.status = status; this.detalle = detalle; this.codigo = codigo; }
}
/** Sin conexión (el celular no tiene señal o el servidor no responde). */
export const esSinConexion = (e) => e instanceof ErrorApi && e.status === 0;

async function pedir(metodo, url, cuerpo, { formulario = null, signal } = {}) {
  const opciones = { method: metodo, credentials: 'same-origin', headers: { 'x-logbook': '1' }, signal };
  if (formulario) opciones.body = formulario;
  else if (cuerpo !== undefined) { opciones.headers['Content-Type'] = 'application/json'; opciones.body = JSON.stringify(cuerpo); }
  let r;
  try { r = await fetch(url, opciones); } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ErrorApi(0, 'Sin conexión con el servidor. Revise su señal e intente de nuevo.');
  }
  const tipo = r.headers.get('content-type') || '';
  const datos = tipo.includes('application/json') ? await r.json() : await r.text();
  if (!r.ok) {
    // 9.6.4 La sesión se cerró (otro dispositivo, administración, bloqueo): el mensaje se muestra en la pantalla de ingreso
    if (r.status === 401 && datos?.codigo === 'sesion_cerrada') { try { sessionStorage.setItem('logbook:aviso-ingreso', datos.error); } catch { /* sin almacenamiento */ } }
    if (r.status === 401 && (!url.includes('/auth/') || datos?.codigo === 'sesion_cerrada')) window.dispatchEvent(new CustomEvent('logbook:sesion-vencida'));
    if (r.status === 428) window.dispatchEvent(new CustomEvent('logbook:cambiar-clave'));
    if (r.status >= 502 && r.status <= 504) throw new ErrorApi(0, 'El servidor no responde. Intente en un momento.');
    throw new ErrorApi(r.status, datos?.error || 'No se pudo completar la acción.', datos?.detalle, datos?.codigo);
  }
  return datos;
}

// §13 La misma consulta pedida dos veces a la vez se hace una sola. Al guardar algo o al llegar un cambio en vivo se olvida lo
// que venía en camino, para no mostrar un dato de antes del cambio.
const enCamino = new Map();
export const olvidarEnCamino = () => enCamino.clear();
function leer(url, { signal } = {}) {
  let p = enCamino.get(url);
  if (!p) {
    p = pedir('GET', url);
    enCamino.set(url, p);
    const fin = () => { if (enCamino.get(url) === p) enCamino.delete(url); };
    p.then(fin, fin);
  }
  if (!signal) return p;
  // Quien se arrepiente deja de esperar; la consulta sigue por si otro la necesita
  return new Promise((si, no) => {
    const cancelar = () => no(new DOMException('Cancelada', 'AbortError'));
    if (signal.aborted) { cancelar(); return; }
    signal.addEventListener('abort', cancelar, { once: true });
    p.then(si, no);
  });
}
const escribir = (...a) => { enCamino.clear(); return pedir(...a).finally(olvidarEnCamino); };

export const api = {
  get: leer,
  post: (u, c = {}) => escribir('POST', u, c),
  put: (u, c = {}) => escribir('PUT', u, c),
  del: (u) => escribir('DELETE', u),
  /** Sube una foto ya comprimida (JPEG) con su miniatura. Devuelve { id }. */
  foto: ({ archivo, miniatura }) => {
    const f = new FormData();
    f.append('archivo', archivo, 'foto.jpg');
    if (miniatura) f.append('miniatura', miniatura, 'mini.jpg');
    return pedir('POST', '/api/fotos', undefined, { formulario: f });
  },
  /** Foto de un repuesto o una herramienta (JPEG ya comprimido). Devuelve { archivo }. */
  fotoInventario: (archivo) => {
    const f = new FormData();
    f.append('archivo', archivo, 'foto.jpg');
    return pedir('POST', '/api/inventario/fotos', undefined, { formulario: f });
  },
  /** Sube un documento de un activo (foto ya comprimida, PNG o PDF). */
  documento: (activoId, { archivo, tipo, nombre }) => {
    const f = new FormData();
    f.append('tipo', tipo);
    if (nombre) f.append('nombre', nombre);
    f.append('archivo', archivo, nombre || 'documento');
    return escribir('POST', `/api/activos/${activoId}/documentos`, undefined, { formulario: f });
  },
};

/** ¿La consulta se canceló porque ya se pidió otra? */
export const esCancelada = (e) => e?.name === 'AbortError';
export const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '' && v !== false)).toString();
/** `tam`: true o 1, la de las listas; 2, la de una ficha; sin él, la original (solo al ampliar). */
export const urlFoto = (id, tam = false) => `/api/fotos/${id}${tam ? `?m=${Number(tam)}` : ''}`;

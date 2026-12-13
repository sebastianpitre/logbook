// Herramientas (12.7) y repuestos (12.8): nombres y cálculos que comparten el servidor y la web.

export const TIPOS_HERRAMIENTA = { manual: 'Manual', electrica: 'Eléctrica', medicion: 'Medición', seguridad: 'Seguridad' };
export const ESTADOS_HERRAMIENTA = { disponible: 'Disponible', prestada: 'Prestada', en_reparacion: 'En reparación', de_baja: 'Dada de baja' };
export const ESTADOS_DEVOLUCION = { bien: 'En buen estado', danada: 'Dañada', incompleta: 'Incompleta o con faltantes' };

export const CATEGORIAS_REPUESTO = ['Eléctrico', 'Plomería', 'Aires', 'Cerrajería', 'Carpintería', 'Pintura', 'Ferretería', 'Lencería y dotación', 'Otros'];
export const UNIDADES_MEDIDA = { und: 'Unidad', m: 'Metro', l: 'Litro', kg: 'Kilo', gal: 'Galón', caja: 'Caja', rollo: 'Rollo', par: 'Par' };
export const TIPOS_MOVIMIENTO = {
  entrada: 'Entrada por compra', salida: 'Salida por uso', ajuste: 'Ajuste por conteo', traslado_salida: 'Traslado (sale)', traslado_entrada: 'Traslado (entra)',
  reverso: 'Devolución al inventario', inicial: 'Existencia inicial',
};

/** Código con consecutivo: HER-0001, REP-0001. */
export const codigoConsecutivo = (prefijo, n) => `${prefijo}-${String(n).padStart(4, '0')}`;

/**
 * Costo promedio ponderado después de una entrada: lo que había (cantidad y promedio) más lo que entra a su costo.
 * Si no había existencia, el promedio es el costo de la compra.
 */
export function costoPromedio({ existencia, promedio, cantidad, costo }) {
  const e = Math.max(0, Number(existencia) || 0), q = Number(cantidad) || 0;
  if (q <= 0 || costo == null) return Number(promedio) || 0;
  if (e <= 0) return Number(costo);
  return Math.round(((e * (Number(promedio) || 0) + q * Number(costo)) / (e + q)) * 100) / 100;
}

/** Días completos entre una fecha y ahora (préstamos). */
export const diasDesde = (v, ahora = Date.now()) => (v ? Math.max(0, Math.floor((ahora - new Date(v).getTime()) / 864e5)) : 0);

/** Cantidad con coma decimal y sin ceros sobrantes: 1.5 → «1,5». */
export const cantidadTexto = (n) => String(Math.round(Number(n || 0) * 1000) / 1000).replace('.', ',');

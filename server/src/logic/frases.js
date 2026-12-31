// Frases de un toque por categoría: para contar qué se dañó (§4) y qué se hizo al terminar (§5.5).
import { quitarTildes } from './busqueda.js';

const FRASES = [
  ['electric', ['No prende la luz', 'Bombillo fundido', 'Toma corriente dañado', 'Breaker se dispara', 'Interruptor dañado'], ['Se cambió el bombillo', 'Se cambió el toma', 'Se corrigió la conexión', 'Se cambió el breaker']],
  ['plomer', ['Fuga en el lavamanos', 'Gotea la ducha', 'Sanitario tapado', 'Sin presión de agua', 'No sale agua caliente'], ['Se destapó', 'Se cambió el empaque', 'Se cambió el sifón', 'Se corrigió la fuga', 'Se cambió la grifería']],
  ['aire', ['No enfría', 'Gotea agua', 'Hace ruido', 'No prende', 'Control no funciona'], ['Se lavaron filtros y serpentín', 'Se destapó el drenaje', 'Se recargó refrigerante', 'Se cambió el capacitor', 'Se cambió el control']],
  ['jacuzzi', ['Jacuzzi no prende', 'No calienta el agua', 'La bomba hace ruido', 'Fuga en el jacuzzi'], ['Se cambió el sello', 'Se reparó la bomba', 'Se corrigió la fuga', 'Se cambió la resistencia']],
  ['tv', ['No prende', 'Sin señal', 'Control dañado', 'Sin internet', 'Se ve mal'], ['Se configuró la señal', 'Se cambió el control', 'Se cambió el cable', 'Se cambió el televisor']],
  ['cerraj', ['Cerradura dañada', 'Puerta no cierra', 'Llave trabada', 'Chapa floja'], ['Se ajustó la cerradura', 'Se cambió la chapa', 'Se lubricó', 'Se cambió la llave']],
  ['carpint', ['Puerta descuadrada', 'Mueble roto', 'Cajón dañado', 'Bisagra suelta'], ['Se ajustó la puerta', 'Se cambió la bisagra', 'Se reparó el mueble']],
  ['pintur', ['Pared manchada', 'Pintura descascarada', 'Humedad en la pared', 'Retocar pintura'], ['Se pintó', 'Se resanó y se pintó', 'Se retocó']],
  ['mobiliar', ['Cama dañada', 'Silla rota', 'Espejo roto', 'Cortina dañada', 'Colchón hundido'], ['Se reparó', 'Se cambió por otro', 'Se ajustó y quedó firme']],
  ['electrodom', ['No enfría la nevera', 'No prende', 'Secador dañado', 'Hace ruido'], ['Se reparó', 'Se cambió por otro', 'Se corrigió la conexión']],
];
const DANOS = ['No funciona', 'Está roto', 'Hace ruido', 'Está suelto'];
const ARREGLOS = ['Se reparó', 'Se cambió la pieza', 'Se ajustó', 'Se limpió'];
const de = (categoria) => { const c = quitarTildes(categoria); return FRASES.find(([k]) => new RegExp(`(^|[^a-z])${k}`).test(c)); };

export const frasesDano = (categoria) => de(categoria)?.[1] || DANOS;
export const frasesArreglo = (categoria) => de(categoria)?.[2] || ARREGLOS;

/** ¿La categoría es de esta clase de activo? «Aire acondicionado» ↔ clase AA. Sirve para marcar solo el aire de la habitación. */
const CLASE_DE = [['aire', ['AA']], ['tv', ['TV']], ['jacuzzi', ['JC', 'SA']], ['electrodom', ['NV', 'LV', 'SC', 'VE']]];
export function clasesDeCategoria(categoria) {
  const c = quitarTildes(categoria);
  return CLASE_DE.find(([k]) => new RegExp(`(^|[^a-z])${k}`).test(c))?.[1] || [];
}
/** El activo que se marca solo: el único de esa clase en el lugar. */
export function activoUnico(activos, categoria) {
  const cl = clasesDeCategoria(categoria);
  const l = (activos || []).filter((a) => cl.includes(a.claseSigla));
  return l.length === 1 ? l[0] : null;
}

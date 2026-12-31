/** 13.5 Ícono por clase de activo (se elige por el nombre de la clase), para cuando el activo no tiene foto. */
const ICONOS_CLASE = [
  [/aire|split|minisplit|climatiz/, 'aire'], [/televis|\btv\b|pantalla|monitor/, 'tv'], [/cama|colch|base cama|somier/, 'cama'],
  [/nevera|refriger|minibar|congelad/, 'nevera'], [/tanque|agua|calentador|bomba|ducha|sanitari|lavaman/, 'agua'], [/extint|incendio|gabinete/, 'alerta'],
  [/lámpara|lampara|bombill|luminaria|ilumin/, 'bombillo'], [/planta eléctrica|planta electrica|tablero eléctr|electr|ups|regulador/, 'rayo'],
  [/ventilador/, 'ventilador'], [/puerta|cerradura|chapa/, 'puerta'], [/silla|sofá|sofa|mueble|mesa|escritorio|closet/, 'silla'],
  [/teléfono|telefono|citófono|citofono/, 'telefono'], [/cámara|camara|dvr|cctv/, 'camara'],
];
export const iconoClase = (nombre = '') => ICONOS_CLASE.find(([re]) => re.test(String(nombre).toLowerCase()))?.[1] || 'activo';

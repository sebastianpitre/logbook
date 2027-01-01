// Activos (equipos, mobiliario e instalaciones): clases con sus campos, código interno, estados, datos que faltan,
// indicadores de la hoja de vida e importación desde Excel. Lógica pura: la usan el servidor y la web (@logica).
import { normalizar } from './importar.js';
import { nombreHabitacion, separarDuda, sinCeros } from './nombres.js';

export const GRUPOS_ACTIVO = ['equipos', 'mobiliario', 'instalaciones', 'otros'];
export const NOMBRE_GRUPO = { equipos: 'Equipos', mobiliario: 'Mobiliario y lencería mayor', instalaciones: 'Instalaciones', otros: 'Otros' };

export const ESTADOS_ACTIVO = ['operativo', 'en_reparacion', 'fuera_de_servicio', 'dado_de_baja'];
export const NOMBRE_ESTADO_ACTIVO = { operativo: 'Operativo', en_reparacion: 'En reparación', fuera_de_servicio: 'Fuera de servicio', dado_de_baja: 'Dado de baja' };

export const TIPOS_DOCUMENTO = ['foto', 'placa', 'factura', 'manual', 'certificado', 'ficha', 'baja', 'otro'];
export const NOMBRE_DOCUMENTO = {
  foto: 'Foto del activo', placa: 'Foto de la placa', factura: 'Factura', manual: 'Manual', certificado: 'Certificado',
  ficha: 'Ficha técnica', baja: 'Foto de la baja', otro: 'Otro',
};

/** Campos comunes de la hoja de vida. `clave` es la columna de la tabla. */
export const CAMPOS_BASE = [
  { clave: 'marca', nombre: 'Marca', grupo: 'tecnicos' },
  { clave: 'modelo', nombre: 'Modelo', grupo: 'tecnicos' },
  { clave: 'serie', nombre: 'Serie', grupo: 'tecnicos' },
  { clave: 'capacidad', nombre: 'Capacidad', grupo: 'tecnicos', ayuda: 'BTU, litros, kVA, pulgadas…' },
  { clave: 'voltaje', nombre: 'Voltaje', grupo: 'tecnicos' },
  { clave: 'refrigerante', nombre: 'Tipo de refrigerante', grupo: 'tecnicos' },
  { clave: 'dimensiones', nombre: 'Dimensiones', grupo: 'tecnicos' },
  { clave: 'material', nombre: 'Material', grupo: 'tecnicos' },
  { clave: 'proveedorId', nombre: 'Proveedor', grupo: 'compra' },
  { clave: 'fechaCompra', nombre: 'Fecha de compra', grupo: 'compra', tipo: 'fecha' },
  { clave: 'factura', nombre: 'Número de factura', grupo: 'compra' },
  { clave: 'valor', nombre: 'Valor de compra', grupo: 'compra', tipo: 'numero' },
  { clave: 'garantiaHasta', nombre: 'Fin de la garantía', grupo: 'compra', tipo: 'fecha' },
  { clave: 'vidaUtilAnos', nombre: 'Vida útil estimada (años)', grupo: 'compra', tipo: 'numero' },
];
export const NOMBRE_CAMPO_BASE = Object.fromEntries(CAMPOS_BASE.map((c) => [c.clave, c.nombre]));
export const TIPOS_CAMPO = ['texto', 'numero', 'fecha', 'lista'];

const lista = (clave, nombre, opciones, extra = {}) => ({ clave, nombre, tipo: 'lista', opciones, ...extra });
const fecha = (clave, nombre, extra = {}) => ({ clave, nombre, tipo: 'fecha', ...extra });
const numero = (clave, nombre, unidad, extra = {}) => ({ clave, nombre, tipo: 'numero', unidad, ...extra });

/**
 * Clases iniciales (gerencia las puede editar). `obligatorios`: campos base o propios (`datos.clave`) que deben estar
 * para que la hoja de vida esté completa; si faltan, el sistema avisa.
 */
export const CLASES_INICIALES = [
  { nombre: 'Aire acondicionado', sigla: 'AA', grupo: 'equipos', vida: 10, campos: [lista('tipo', 'Tipo', ['Mini split', 'Ventana', 'Piso techo', 'Central'])], obligatorios: ['marca', 'serie', 'capacidad', 'refrigerante', 'fechaCompra'] },
  { nombre: 'TV', sigla: 'TV', grupo: 'equipos', vida: 7, campos: [], obligatorios: ['marca', 'serie', 'capacidad'] },
  { nombre: 'Nevera o minibar', sigla: 'NV', grupo: 'equipos', vida: 10, campos: [], obligatorios: ['marca', 'serie'] },
  { nombre: 'Planta eléctrica', sigla: 'PE', grupo: 'equipos', vida: 20, campos: [numero('horas_uso', 'Horas de uso', 'h'), lista('combustible', 'Combustible', ['Diésel', 'Gasolina', 'Gas'])], obligatorios: ['marca', 'serie', 'capacidad', 'fechaCompra'] },
  { nombre: 'Motobomba', sigla: 'MB', grupo: 'equipos', vida: 10, campos: [numero('potencia_hp', 'Potencia', 'HP')], obligatorios: ['marca', 'serie'] },
  { nombre: 'Calentador', sigla: 'CA', grupo: 'equipos', vida: 10, campos: [lista('tipo', 'Tipo', ['De paso', 'Acumulación', 'Solar', 'Eléctrico'])], obligatorios: ['marca', 'serie'] },
  { nombre: 'Jacuzzi', sigla: 'JC', grupo: 'equipos', vida: 15, campos: [], obligatorios: ['marca'] },
  { nombre: 'Sauna', sigla: 'SA', grupo: 'equipos', vida: 15, campos: [], obligatorios: ['marca'] },
  { nombre: 'Lavadora', sigla: 'LV', grupo: 'equipos', vida: 8, campos: [], obligatorios: ['marca', 'serie', 'capacidad'] },
  { nombre: 'Secadora', sigla: 'SC', grupo: 'equipos', vida: 8, campos: [], obligatorios: ['marca', 'serie', 'capacidad'] },
  { nombre: 'Ventilador', sigla: 'VE', grupo: 'equipos', vida: 5, campos: [], obligatorios: [] },
  { nombre: 'Extintor', sigla: 'EX', grupo: 'equipos', vida: 12, campos: [
    lista('agente', 'Tipo de agente', ['Polvo químico seco (PQS)', 'CO₂', 'Agua', 'Solkaflam', 'Espuma']),
    fecha('fecha_recarga', 'Fecha de recarga'), fecha('vence_recarga', 'Vencimiento de la recarga'), fecha('prueba_hidrostatica', 'Última prueba hidrostática'),
  ], obligatorios: ['capacidad', 'datos.agente', 'datos.vence_recarga'] },
  { nombre: 'Colchón', sigla: 'CO', grupo: 'mobiliario', vida: 8, campos: [
    lista('medida', 'Medida', ['Sencillo', 'Semidoble', 'Doble', 'Queen', 'King']), lista('tipo', 'Tipo', ['Resortes', 'Espuma', 'Mixto']),
    lista('firmeza', 'Firmeza', ['Suave', 'Media', 'Firme']), fecha('ultimo_volteo', 'Último volteo'),
  ], obligatorios: ['datos.medida', 'fechaCompra'] },
  { nombre: 'Base de cama', sigla: 'BC', grupo: 'mobiliario', vida: 10, campos: [], obligatorios: [] },
  { nombre: 'Sofá', sigla: 'SF', grupo: 'mobiliario', vida: 8, campos: [], obligatorios: [] },
  { nombre: 'Sillón', sigla: 'SL', grupo: 'mobiliario', vida: 8, campos: [], obligatorios: [] },
  { nombre: 'Mesa de noche', sigla: 'MN', grupo: 'mobiliario', vida: 10, campos: [], obligatorios: [] },
  { nombre: 'Espejo', sigla: 'ES', grupo: 'mobiliario', vida: 15, campos: [], obligatorios: ['dimensiones'] },
  { nombre: 'Cortinas', sigla: 'CT', grupo: 'mobiliario', vida: 5, campos: [], obligatorios: [] },
  { nombre: 'Tanque de agua', sigla: 'TA', grupo: 'instalaciones', vida: 25, campos: [numero('volumen', 'Volumen', 'L')], obligatorios: ['datos.volumen', 'material'] },
  { nombre: 'Tablero eléctrico', sigla: 'TE', grupo: 'instalaciones', vida: 25, campos: [], obligatorios: [] },
  { nombre: 'Red de gas', sigla: 'RG', grupo: 'instalaciones', vida: 25, campos: [], obligatorios: [] },
  { nombre: 'Otro', sigla: 'OT', grupo: 'otros', vida: null, campos: [], obligatorios: [] },
];

/** Código interno del activo: sigla de la unidad, sigla de la clase y consecutivo. ALD-AA-0012. */
export const codigoActivo = (siglaUnidad, siglaClase, n) => `${siglaUnidad}-${siglaClase}-${String(n).padStart(4, '0')}`;
export const siglaClaseValida = (s) => /^[A-Z0-9]{2,4}$/.test(String(s || ''));
export const claveCampoValida = (k) => /^[a-z][a-z0-9_]{0,29}$/.test(String(k || ''));

/** Clave de campo a partir de su nombre: «Fecha de recarga» → fecha_de_recarga. */
export const claveDesdeNombre = (n) => normalizar(n).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'c$1').slice(0, 30) || 'campo';

const vacio = (v) => v == null || (typeof v === 'string' && !v.trim());

/** Valor de un campo obligatorio ('marca' o 'datos.medida') en un activo. */
export function valorCampo(activo, clave) {
  if (clave.startsWith('datos.')) return activo.datos?.[clave.slice(6)];
  return activo[clave];
}

/** Nombre legible de un obligatorio, con la clase para los campos propios. */
export function nombreObligatorio(clave, clase) {
  if (clave.startsWith('datos.')) return (clase?.campos || []).find((c) => c.clave === clave.slice(6))?.nombre || clave.slice(6);
  return NOMBRE_CAMPO_BASE[clave] || clave;
}

/** §9.8 «Faltan datos» solo se marca en los equipos donde importa: aires, TV, neveras, motobombas, calentadores y jacuzzis. */
export const CLASES_CON_FALTANTES = ['AA', 'TV', 'NV', 'MB', 'CA', 'JC'];

/** §11.4 Datos comunes que se piden para una clase: los importantes y, en los equipos, marca, modelo y serie. Lo demás va en «Más datos». */
export function camposDeClase(clase) {
  if (!clase) return [];
  const pide = new Set([...(clase.grupo === 'equipos' ? ['marca', 'modelo', 'serie'] : clase.grupo === 'mobiliario' ? ['marca'] : []), ...(clase.obligatorios || []).filter((k) => !k.startsWith('datos.'))]);
  return CAMPOS_BASE.map((c) => c.clave).filter((k) => pide.has(k));
}

/** Datos importantes que le faltan al activo según su clase (dados de baja: ninguno). */
export function faltantes(activo, clase) {
  if (!clase || activo.estado === 'dado_de_baja' || !CLASES_CON_FALTANTES.includes(clase.sigla)) return [];
  return (clase.obligatorios || []).filter((k) => vacio(valorCampo(activo, k))).map((k) => nombreObligatorio(k, clase));
}

/**
 * §7 (01/01/2027) El punto del selector de habitaciones: solo si a un equipo importante le falta la marca, el modelo o la
 * serie. Un equipo cuya clase no pide serie (jacuzzi) se marca solo por lo que sí pide.
 */
export function faltaIdentificar(activo, clase) {
  if (!clase || activo.estado === 'dado_de_baja' || !CLASES_CON_FALTANTES.includes(clase.sigla)) return false;
  const pide = clase.obligatorios || [];
  return (pide.includes('serie') ? ['marca', 'modelo', 'serie'] : pide.filter((k) => ['marca', 'modelo'].includes(k))).some((k) => vacio(activo[k]));
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaReal = (f) => { const d = new Date(`${f}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f; };

/** Fecha desde Excel: AAAA-MM-DD, DD/MM/AAAA o número de serie de Excel. null si está vacía; undefined si no se entiende. */
export function fechaDesdeTexto(v) {
  if (vacio(v)) return null;
  const t = String(v).trim();
  if (FECHA.test(t)) return fechaReal(t) ? t : undefined;
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) {
    const f = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return fechaReal(f) ? f : undefined;
  }
  m = /^\d{4,5}(\.\d+)?$/.exec(t);
  if (m) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 864e5);
    return d.toISOString().slice(0, 10);
  }
  return undefined;
}

/** Número desde Excel: acepta «$ 1.250.000», «1250000», «2,5». null si está vacío; undefined si no se entiende. */
export function numeroDesdeTexto(v) {
  if (vacio(v)) return null;
  if (typeof v === 'number') return v;
  let t = String(v).replace(/[$\s]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d+$/.test(t)) t = t.replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Limpia los campos propios de la clase. Devuelve { datos } o { error }.
 * `campos`: [{ clave, nombre, tipo, opciones }].
 */
export function limpiarDatosClase(datos = {}, campos = []) {
  const out = {};
  for (const c of campos) {
    const v = datos?.[c.clave];
    if (vacio(v)) continue;
    if (c.tipo === 'numero') {
      const n = numeroDesdeTexto(v);
      if (n === undefined) return { error: `«${c.nombre}» debe ser un número.` };
      out[c.clave] = n;
    } else if (c.tipo === 'fecha') {
      const f = fechaDesdeTexto(v);
      if (f === undefined) return { error: `«${c.nombre}» debe ser una fecha.` };
      out[c.clave] = f;
    } else if (c.tipo === 'lista' && Array.isArray(c.opciones) && c.opciones.length) {
      const o = c.opciones.find((x) => normalizar(x) === normalizar(v));
      if (!o) return { error: `«${c.nombre}»: elija una de las opciones (${c.opciones.join(', ')}).` };
      out[c.clave] = o;
    } else out[c.clave] = String(v).trim().slice(0, 200);
  }
  return { datos: out };
}

/** Valida la definición de campos de una clase. */
export function validarCampos(campos) {
  if (!Array.isArray(campos)) return { error: 'Campos inválidos.' };
  const vistos = new Set();
  const out = [];
  for (const c of campos) {
    const nombre = String(c?.nombre || '').trim();
    if (!nombre) return { error: 'Cada campo necesita un nombre.' };
    const clave = c.clave && claveCampoValida(c.clave) ? c.clave : claveDesdeNombre(nombre);
    if (vistos.has(clave)) return { error: `El campo «${nombre}» está repetido.` };
    vistos.add(clave);
    const tipo = TIPOS_CAMPO.includes(c.tipo) ? c.tipo : 'texto';
    const opciones = tipo === 'lista' ? [...new Set((c.opciones || []).map((o) => String(o).trim()).filter(Boolean))].slice(0, 30) : undefined;
    if (tipo === 'lista' && !opciones.length) return { error: `La lista «${nombre}» necesita opciones.` };
    out.push({ clave, nombre: nombre.slice(0, 60), tipo, ...(opciones ? { opciones } : {}), ...(c.unidad ? { unidad: String(c.unidad).trim().slice(0, 12) } : {}) });
  }
  return { campos: out };
}

/**
 * Indicadores de la hoja de vida.
 * reportes: [{ estado, costo, creado }] daños ligados; mantenimientos: [{ costo }];
 * estados: [{ creado, a }] cambios de estado en orden; valor: valor de compra.
 */
export function indicadoresActivo({ reportes = [], mantenimientos = [], estados = [], valor = null, ahora = Date.now() }) {
  const validos = reportes.filter((r) => r.estado !== 'anulado');
  const costoDanos = validos.reduce((s, r) => s + (Number(r.costo) || 0), 0);
  const costoMantenimientos = mantenimientos.reduce((s, m) => s + (Number(m.costo) || 0), 0);
  const costoTotal = costoDanos + costoMantenimientos;
  // Tiempo no operativo: suma de los tramos en reparación o fuera de servicio
  let msNoOperativo = 0;
  let desde = null;
  const orden = [...estados].sort((a, b) => new Date(a.creado) - new Date(b.creado));
  let actual = 'operativo';
  for (const e of orden) {
    const t = new Date(e.creado).getTime();
    const malo = (x) => x === 'en_reparacion' || x === 'fuera_de_servicio';
    if (malo(actual) && desde != null) msNoOperativo += t - desde;
    actual = e.a;
    desde = malo(actual) ? t : null;
  }
  if (desde != null) msNoOperativo += ahora - desde;
  return {
    fallas: validos.length,
    abiertas: validos.filter((r) => !['verificado', 'terminado'].includes(r.estado)).length,
    costoDanos, costoMantenimientos, costoTotal,
    horasNoOperativo: Math.round((msNoOperativo / 36e5) * 10) / 10,
    pctValor: valor ? Math.round((costoTotal / Number(valor)) * 1000) / 10 : null,
    /** Si el mantenimiento ya cuesta la mitad o más de lo que costó, conviene evaluar reemplazarlo. */
    evaluarReemplazo: valor ? costoTotal >= Number(valor) * 0.5 : false,
  };
}

/** Columnas de la hoja «Activos» de la plantilla de Excel (cualquiera de los nombres sirve). */
export const COLUMNAS_ACTIVOS = {
  codigo: ['codigo', 'codigo interno', 'codigo del activo'],
  unidad: ['unidad', 'motel', 'sigla', 'unidad de negocio'],
  clase: ['clase', 'tipo', 'tipo de activo', 'clase de activo'],
  ubicacion: ['ubicacion', 'habitacion', 'habitacion o area', 'area', 'lugar'],
  nombre: ['nombre', 'descripcion', 'nombre descriptivo'],
  marca: ['marca'], modelo: ['modelo'], serie: ['serie', 'serial', 'numero de serie', 'no de serie'],
  capacidad: ['capacidad', 'btu', 'kva'], voltaje: ['voltaje', 'voltios'], refrigerante: ['refrigerante', 'tipo de refrigerante', 'gas'],
  dimensiones: ['dimensiones', 'medidas'], material: ['material'],
  fechaCompra: ['fecha de compra', 'compra', 'fecha compra'], valor: ['valor', 'valor de compra', 'costo', 'precio'],
  factura: ['factura', 'numero de factura', 'no de factura'], proveedor: ['proveedor'],
  garantiaHasta: ['garantia', 'garantia hasta', 'fin de la garantia', 'fin garantia'], vidaUtilAnos: ['vida util', 'vida util (anos)', 'vida util anos'],
  notas: ['notas', 'observaciones'],
  estado: ['estado', 'estado del activo'],
  fotos: ['fotos', 'foto', 'archivos de fotos'],
  placas: ['fotos de placa', 'foto de placa', 'placa', 'placas'],
};

const ESTADO_TEXTO = { operativo: 'operativo', bueno: 'operativo', 'en reparacion': 'en_reparacion', reparacion: 'en_reparacion', danado: 'en_reparacion', 'no sirve': 'en_reparacion',
  'fuera de servicio': 'fuera_de_servicio' };
/** Lista de nombres de archivo de una celda («a.jpg; b.jpg»): solo el nombre, sin carpetas, máximo 12. */
export const listaFotos = (v) => [...new Set(String(v ?? '').split(/[;,\n]+/).map((x) => x.trim().split(/[\\/]/).pop()).filter(Boolean))].slice(0, 12);
/** Sigla nueva (2 a 4 letras) para una clase creada desde la importación, sin chocar con las que ya existen. */
export function siglaNueva(nombre, usadas) {
  const letras = normalizar(nombre).toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(' ').filter(Boolean);
  const base = letras.length > 1 ? letras.map((w) => w[0]).join('').slice(0, 3) : (letras[0] || 'CL').slice(0, 3);
  const cands = [base.padEnd(2, 'X'), (letras.join('') + 'XXXX').slice(0, 3), (letras.join('') + 'XXXX').slice(0, 4)];
  for (let i = 1; i < 100; i++) cands.push(`${base.slice(0, 2).padEnd(2, 'X')}${i}`);
  return cands.find((c) => siglaClaseValida(c) && !usadas.has(c));
}

/** Lee la hoja «Activos»: busca los títulos en las primeras filas. */
export function leerTablaActivos(filas) {
  for (let i = 0; i < Math.min(filas.length, 15); i++) {
    const cab = (filas[i] || []).map(normalizar);
    const pos = {};
    for (const [campo, nombres] of Object.entries(COLUMNAS_ACTIVOS)) {
      const j = cab.findIndex((c) => nombres.includes(c));
      if (j >= 0) pos[campo] = j;
    }
    if (pos.unidad != null && pos.clase != null) {
      const datos = [];
      for (let k = i + 1; k < filas.length; k++) {
        const f = filas[k] || [];
        if (!f.some((v) => String(v ?? '').trim())) continue;
        const o = { fila: k + 1 };
        for (const [campo, j] of Object.entries(pos)) o[campo] = f[j] == null ? '' : String(f[j]).trim();
        datos.push(o);
      }
      return { encontrada: true, datos };
    }
  }
  return { encontrada: false, datos: [], error: 'No se encontró la fila de títulos de la hoja «Activos». Debe tener al menos: Unidad y Clase.' };
}

/**
 * Valida las filas de activos.
 * ctx: { unidades: [{id, sigla, nombre}], clases: [{id, nombre, sigla}], ubicaciones: [{id, unidadId, nombre, clase}],
 *        proveedores: [{id, nombre}], seriesExistentes: Set(serie normalizada),
 *        existentes: [{id, unidadId, ubicacionId, nombre, codigo, serie}], actualizar: boolean }
 * Una fila con «Código», o (si actualizar) con el mismo nombre en la misma ubicación que un activo que ya existe,
 * actualiza ese activo en vez de crear otro: lleva actualizarId.
 * Devuelve { registros, errores, avisos }.
 */
export function validarActivos(filas, ctx) {
  const errores = [], avisos = [], registros = [];
  const buscarUnidad = (t) => {
    const n = normalizar(t);
    return ctx.unidades.find((u) => normalizar(u.sigla) === n || normalizar(u.nombre) === n || normalizar(u.nombre).replace(/^motel /, '') === n) || null;
  };
  const buscarClase = (t) => ctx.clases.find((c) => normalizar(c.nombre) === normalizar(t) || normalizar(c.sigla) === normalizar(t)) || null;
  const series = new Set();
  for (const x of filas) {
    const e = (mensaje) => errores.push({ fila: x.fila, mensaje });
    const u = buscarUnidad(x.unidad);
    if (!u) { e(`Unidad «${x.unidad}» no existe. Use la sigla (ej. ALD).`); continue; }
    let clase = buscarClase(x.clase), claseNueva = null;
    if (!clase) {
      if (!ctx.crearClases || vacio(x.clase)) { e(`Clase «${x.clase}» no existe. Revise la lista de clases.`); continue; }
      claseNueva = String(x.clase).trim().slice(0, 60);
      clase = { id: null, nombre: claseNueva };
      avisos.push({ fila: x.fila, mensaje: `La clase «${claseNueva}» no existe: se creará.` });
    }
    let ubicacionId = null, ubicacionNueva = null;
    if (!vacio(x.ubicacion)) {
      const n = normalizar(x.ubicacion).replace(/^(habitacion|hab\.?|hab) #?/, '');
      const sin = (t) => normalizar(nombreHabitacion(t));
      const ub = ctx.ubicaciones.find((y) => y.unidadId === u.id && normalizar(y.nombre) === n)
        || ctx.ubicaciones.find((y) => y.unidadId === u.id && y.clase === 'habitacion' && sin(y.nombre) === sin(n)); // «05» y «5» son la misma
      if (ub) ubicacionId = ub.id;
      else if (ctx.crearUbicaciones) {
        const nombre = String(x.ubicacion).trim().replace(/^(habitaci[oó]n|hab\.?) *#? */i, '').slice(0, 60);
        const esHab = /^\d+[a-z]?$/i.test(nombre);
        ubicacionNueva = { nombre: esHab ? nombreHabitacion(nombre) : nombre, clase: esHab ? 'habitacion' : 'area' };
        avisos.push({ fila: x.fila, mensaje: `${ubicacionNueva.clase === 'habitacion' ? 'La habitación' : 'El área'} «${nombre}» no existe en ${u.sigla}: se creará.` });
      } else { e(`La ubicación «${x.ubicacion}» no existe en ${u.sigla}.`); continue; }
    }
    let estado = 'operativo';
    if (!vacio(x.estado)) {
      estado = ESTADO_TEXTO[normalizar(x.estado)] || ESTADOS_ACTIVO.find((k) => k === normalizar(x.estado).replace(/ /g, '_'));
      if (!estado || estado === 'dado_de_baja') { e(`Estado «${x.estado}» no válido. Use: Operativo, En reparación o Fuera de servicio.`); continue; }
    }
    // ¿Es un activo que ya existe? Por código, o por el mismo nombre en la misma habitación o área.
    const nombreFila = vacio(x.nombre) ? null : String(x.nombre).trim().slice(0, 120);
    let existente = null;
    if (!vacio(x.codigo)) {
      existente = (ctx.existentes || []).find((y) => y.unidadId === u.id && normalizar(y.codigo) === normalizar(x.codigo));
      if (!existente) { e(`El código ${x.codigo} no existe en ${u.sigla}.`); continue; }
    } else if (ctx.actualizar && nombreFila && ubicacionId) {
      existente = (ctx.existentes || []).find((y) => y.unidadId === u.id && y.ubicacionId === ubicacionId && normalizar(y.nombre) === normalizar(nombreFila)) || null;
    }
    // §11.6 «Lectura dudosa» no es parte del dato: va en «Dato por confirmar»
    const dudas = [];
    const limpio = (k, nombre, max = 120) => { const s = separarDuda(x[k]); if (s.duda) dudas.push(`${nombre}: ${s.duda}`); return s.valor?.slice(0, max) || null; };
    const marca = limpio('marca', 'Marca'), modelo = limpio('modelo', 'Modelo'), serie = limpio('serie', 'Serie');
    const propia = existente?.serie && serie && normalizar(existente.serie) === normalizar(serie);
    if (serie && !propia) {
      const k = normalizar(serie);
      if (series.has(k)) { e(`La serie ${serie} está repetida en el archivo.`); continue; }
      if (ctx.seriesExistentes?.has(k)) { avisos.push({ fila: x.fila, mensaje: `La serie ${serie} ya está registrada: se omite.` }); continue; }
      series.add(k);
    }
    const fechas = {};
    let malo = false;
    for (const k of ['fechaCompra', 'garantiaHasta']) {
      const f = fechaDesdeTexto(x[k]);
      if (f === undefined) { e(`«${x[k]}» no es una fecha válida (use AAAA-MM-DD o DD/MM/AAAA).`); malo = true; break; }
      fechas[k] = f;
    }
    if (malo) continue;
    const valor = numeroDesdeTexto(x.valor);
    if (valor === undefined || (valor != null && valor < 0)) { e(`Valor «${x.valor}» inválido.`); continue; }
    const vida = numeroDesdeTexto(x.vidaUtilAnos);
    if (vida === undefined) { e(`Vida útil «${x.vidaUtilAnos}» inválida.`); continue; }
    let proveedorId = null;
    if (!vacio(x.proveedor)) {
      const pv = (ctx.proveedores || []).find((p) => normalizar(p.nombre) === normalizar(x.proveedor));
      if (pv) proveedorId = pv.id;
      else avisos.push({ fila: x.fila, mensaje: `Proveedor «${x.proveedor}» no está en el directorio: se guarda en notas.` });
    }
    const t = (k, max = 120) => (vacio(x[k]) ? null : String(x[k]).trim().slice(0, max));
    registros.push({
      ...(existente ? { actualizarId: existente.id, codigo: existente.codigo } : {}),
      fila: x.fila, unidadId: u.id, unidad: u.sigla, claseId: clase.id, clase: clase.nombre, claseNueva, ubicacionId, ubicacionNueva, estado,
      fotos: listaFotos(x.fotos), placas: listaFotos(x.placas),
      nombre: sinCeros(t('nombre') || `${clase.nombre}${x.ubicacion ? ` ${String(x.ubicacion).trim()}` : ''}`), porConfirmar: dudas.join(' · ').slice(0, 300) || null,
      marca, modelo, serie, capacidad: t('capacidad', 60), voltaje: t('voltaje', 40), refrigerante: t('refrigerante', 40),
      dimensiones: t('dimensiones', 60), material: t('material', 60), fechaCompra: fechas.fechaCompra, garantiaHasta: fechas.garantiaHasta,
      valor, factura: t('factura', 60), vidaUtilAnos: vida, proveedorId,
      notas: [t('notas', 500), proveedorId == null && !vacio(x.proveedor) ? `Proveedor: ${String(x.proveedor).trim()}` : null].filter(Boolean).join(' · ') || null,
    });
  }
  return { registros, errores, avisos };
}

/** Tamaños de etiqueta sugeridos (en centímetros). */
export const TAMANOS_ETIQUETA = [
  { clave: '5x3', ancho: 5, alto: 3, nombre: '5 × 3 cm' },
  { clave: '4x2.5', ancho: 4, alto: 2.5, nombre: '4 × 2,5 cm' },
  { clave: '6x4', ancho: 6, alto: 4, nombre: '6 × 4 cm' },
  { clave: '7x5', ancho: 7, alto: 5, nombre: '7 × 5 cm' },
];

// Importación inicial desde Excel: habitaciones, áreas y usuarios.
// La web lee el archivo y envía las filas; aquí se buscan las columnas por su texto y se validan.
import { nombreHabitacion } from './nombres.js';
import { ROLES, NOMBRE_ROL, cedulaValida, limpiarCedula, limpiarUsuario, usuarioValido } from './constantes.js';

export const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Columnas que se buscan en cada hoja (cualquiera de los nombres sirve). */
export const COLUMNAS = {
  habitaciones: {
    unidad: ['unidad', 'motel', 'sigla', 'unidad de negocio'],
    nombre: ['habitacion', 'numero', 'nombre', 'habitacion o nombre', 'numero o nombre', 'n°', 'no'],
    tipo: ['tipo', 'tipo de habitacion'],
  },
  areas: {
    unidad: ['unidad', 'motel', 'sigla', 'unidad de negocio'],
    nombre: ['area', 'nombre', 'zona'],
  },
  usuarios: {
    usuario: ['usuario', 'nombre de usuario', 'login'],
    cedula: ['cedula', 'documento', 'cc', 'numero de cedula'],
    nombre: ['nombre', 'nombre completo', 'nombres'],
    rol: ['rol', 'perfil'],
    cargo: ['cargo', 'puesto'],
    unidades: ['unidades', 'unidad', 'moteles', 'motel', 'siglas'],
    compartido: ['compartido', 'usuario compartido'],
  },
};
// Un arreglo dentro de la lista significa «cualquiera de estas»: los archivos viejos traen solo la cédula (que pasa a ser el usuario)
const OBLIGATORIAS = { habitaciones: ['unidad', 'nombre'], areas: ['unidad', 'nombre'], usuarios: [['usuario', 'cedula'], 'nombre', 'rol'] };
const tiene = (pos, o) => (Array.isArray(o) ? o.some((c) => pos[c] != null) : pos[o] != null);
const textoObligatorias = (tipo) => OBLIGATORIAS[tipo].map((o) => (Array.isArray(o) ? o.join(' o ') : o)).join(', ');

/** Busca la fila de encabezados (la primera que tenga todas las columnas obligatorias) y arma objetos. */
export function leerTabla(filas, tipo) {
  const cols = COLUMNAS[tipo];
  for (let i = 0; i < Math.min(filas.length, 15); i++) {
    const cab = (filas[i] || []).map(normalizar);
    const pos = {};
    for (const [campo, nombres] of Object.entries(cols)) {
      const j = cab.findIndex((c) => nombres.includes(c));
      if (j >= 0) pos[campo] = j;
    }
    if (OBLIGATORIAS[tipo].every((o) => tiene(pos, o))) {
      const datos = [];
      for (let k = i + 1; k < filas.length; k++) {
        const f = filas[k] || [];
        if (!f.some((v) => String(v ?? '').trim())) continue;
        const o = { fila: k + 1 };
        for (const [campo, j] of Object.entries(pos)) o[campo] = String(f[j] ?? '').trim();
        datos.push(o);
      }
      return { encontrada: true, datos };
    }
  }
  return { encontrada: false, datos: [], error: `No se encontró la fila de títulos. Debe tener: ${textoObligatorias(tipo)}.` };
}

const SINONIMOS_ROL = {
  gerencia: 'gerencia', gerente: 'gerencia',
  jefe: 'jefe', 'jefe de mantenimiento': 'jefe',
  operador: 'operador', 'operador de mantenimiento': 'operador', mantenimiento: 'operador', tecnico: 'operador',
  admin: 'admin', administrador: 'admin', 'administrador de motel': 'admin', administradora: 'admin',
  recepcion: 'recepcion', recepcionista: 'recepcion',
};
export function rolDesdeTexto(t) {
  const n = normalizar(t);
  if (SINONIMOS_ROL[n]) return SINONIMOS_ROL[n];
  const r = ROLES.find((x) => normalizar(NOMBRE_ROL[x]) === n);
  return r || null;
}
const siNo = (v) => ['si', 's', 'x', '1', 'true', 'verdadero'].includes(normalizar(v));

/**
 * Valida las filas contra las unidades existentes ({id, sigla, nombre}).
 * Devuelve { registros, errores: [{hoja, fila, mensaje}] }. No consulta la base: los duplicados
 * contra lo ya guardado los revisa el servidor.
 */
export function validarImportacion({ habitaciones = [], areas = [], usuarios = [] }, unidades) {
  const errores = [];
  const buscarUnidad = (t) => {
    const n = normalizar(t);
    return unidades.find((u) => normalizar(u.sigla) === n || normalizar(u.nombre) === n || normalizar(u.nombre).replace(/^motel /, '') === n) || null;
  };
  const reg = { habitaciones: [], areas: [], usuarios: [] };

  for (const [hoja, lista] of [['habitaciones', habitaciones], ['areas', areas]]) {
    const vistos = new Set();
    for (const x0 of lista) {
      const x = hoja === 'habitaciones' && x0.nombre ? { ...x0, nombre: nombreHabitacion(x0.nombre) } : x0;
      const u = buscarUnidad(x.unidad);
      if (!u) { errores.push({ hoja, fila: x.fila, mensaje: `Unidad «${x.unidad}» no existe. Use la sigla (ej. ALD).` }); continue; }
      if (!x.nombre) { errores.push({ hoja, fila: x.fila, mensaje: 'Falta el nombre o número.' }); continue; }
      if (x.nombre.length > 60) { errores.push({ hoja, fila: x.fila, mensaje: 'El nombre es demasiado largo (máximo 60).' }); continue; }
      const k = `${u.id}|${normalizar(x.nombre)}`;
      if (vistos.has(k)) { errores.push({ hoja, fila: x.fila, mensaje: `«${x.nombre}» está repetida en el archivo.` }); continue; }
      vistos.add(k);
      reg[hoja].push({ fila: x.fila, unidadId: u.id, unidad: u.sigla, nombre: x.nombre, tipo: hoja === 'habitaciones' ? (x.tipo || null) : null });
    }
  }

  const cedulas = new Set(), logins = new Set();
  for (const x of usuarios) {
    const cedula = limpiarCedula(x.cedula);
    const compartido = siNo(x.compartido);
    const usuario = limpiarUsuario(x.usuario || cedula);
    if (!usuarioValido(usuario)) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: `Usuario «${x.usuario || x.cedula || ''}» inválido: de 3 a 40 letras minúsculas, números, punto o guion, sin espacios.` }); continue; }
    if (logins.has(usuario)) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: `El usuario «${usuario}» está repetido en el archivo.` }); continue; }
    if (cedula && !cedulaValida(cedula)) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: `Cédula «${x.cedula}» inválida (solo números, 5 a 12 dígitos).` }); continue; }
    if (cedula && cedulas.has(cedula)) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: `La cédula ${cedula} está repetida en el archivo.` }); continue; }
    if (!x.nombre) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: 'Falta el nombre.' }); continue; }
    const rol = rolDesdeTexto(x.rol);
    if (!rol) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: `Rol «${x.rol}» no reconocido. Use: ${ROLES.map((r) => NOMBRE_ROL[r]).join(', ')}.` }); continue; }
    const textos = String(x.unidades || '').split(/[,;/]+/).map((s) => s.trim()).filter(Boolean);
    const todas = rol === 'gerencia' || textos.some((t) => ['todas', 'todos'].includes(normalizar(t)));
    const encontradas = [];
    let malo = null;
    if (!todas) for (const t of textos) { const u = buscarUnidad(t); if (u) encontradas.push(u.id); else malo = t; }
    if (malo) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: `Unidad «${malo}» no existe.` }); continue; }
    if (!todas && !encontradas.length) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: 'Indique al menos una unidad (o «todas» para jefe de mantenimiento).' }); continue; }
    if (todas && !['gerencia', 'jefe'].includes(rol)) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: 'Solo gerencia y jefe de mantenimiento pueden ver todas las unidades.' }); continue; }
    if (rol === 'recepcion' && encontradas.length !== 1) { errores.push({ hoja: 'usuarios', fila: x.fila, mensaje: 'Recepción debe tener una sola unidad.' }); continue; }
    if (cedula) cedulas.add(cedula);
    logins.add(usuario);
    reg.usuarios.push({ fila: x.fila, usuario, cedula: compartido ? null : cedula || null, nombre: x.nombre, cargo: x.cargo || null, rol, todas, unidades: [...new Set(encontradas)], compartido });
  }
  return { registros: reg, errores };
}

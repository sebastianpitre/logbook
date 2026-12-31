// Últimos lugares que esta persona usó en este equipo (también sirven sin señal).
import { leerLocal, guardarLocal } from '../estado.jsx';
const clave = (usuarioId) => `logbook:lugares:${usuarioId}`;
export const recientes = (usuarioId) => leerLocal(clave(usuarioId), []) || [];
export const recordarLugar = (usuarioId, id) => guardarLocal(clave(usuarioId), [id, ...recientes(usuarioId).filter((x) => x !== id)].slice(0, 6));

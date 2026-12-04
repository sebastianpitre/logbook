// Errores con código HTTP y mensaje en español para el usuario.
export class ErrorHttp extends Error {
  constructor(status, mensaje) { super(mensaje); this.statusCode = status; }
}
export const prohibido = (m = 'No tiene permiso para esta acción.') => new ErrorHttp(403, m);
export const noEncontrado = (m = 'No encontrado.') => new ErrorHttp(404, m);
export const invalido = (m) => new ErrorHttp(400, m);

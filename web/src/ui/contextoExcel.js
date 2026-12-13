// Datos del encabezado de los Excel (12.6): la app los fija al cargar el catálogo y el usuario; las exportaciones los leen.
let contexto = { catalogo: null, usuario: null };
export const fijarContextoExcel = (c) => { contexto = c; };
export const contextoExcel = () => contexto;

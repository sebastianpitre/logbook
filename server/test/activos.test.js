// Activos (fase 2 de mejoras): clases, código, hoja de vida, traslados, estados, bajas, documentos, importación y etiquetas.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { iniciar, cliente, H, JPEG } from './ayuda.js';

let app, c, G, Ge, J, O, A, R, ald, hol, h101, h102, hHol, clases;
const clase = (sigla) => clases.find((x) => x.sigla === sigla);

async function subirDoc(s, id, contenido, tipo = 'foto', nombre = 'archivo') {
  const borde = '----logbook' + Math.random().toString(16).slice(2);
  const cuerpo = Buffer.concat([
    Buffer.from(`--${borde}\r\nContent-Disposition: form-data; name="tipo"\r\n\r\n${tipo}\r\n`),
    Buffer.from(`--${borde}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    contenido, Buffer.from(`\r\n--${borde}--\r\n`),
  ]);
  return app.inject({ method: 'POST', url: `/api/activos/${id}/documentos`, payload: cuerpo, headers: { ...H, cookie: s.cookie, 'content-type': `multipart/form-data; boundary=${borde}` } });
}

beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Aladdin', sigla: 'ALD' })).json();
  hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Hollywood', sigla: 'HOL' })).json();
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['101', '102'] });
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: hol.id, clase: 'habitacion', nombres: ['201'] });
  const cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  h101 = cat.ubicaciones.find((u) => u.unidadId === ald.id && u.nombre === '101');
  h102 = cat.ubicaciones.find((u) => u.unidadId === ald.id && u.nombre === '102');
  hHol = cat.ubicaciones.find((u) => u.unidadId === hol.id && u.nombre === '201');
  Ge = await c.crearUsuario(G, { usuario: 'gerente.a', nombre: 'Gerente A', rol: 'gerencia' });
  J = await c.crearUsuario(G, { usuario: 'jefe.a', nombre: 'Jefe A', rol: 'jefe', todas: true });
  O = await c.crearUsuario(G, { usuario: 'operador.a', nombre: 'Operador A', rol: 'operador', unidades: [ald.id] });
  A = await c.crearUsuario(G, { usuario: 'admin.a', nombre: 'Admin A', rol: 'admin', unidades: [ald.id] });
  R = await c.crearUsuario(G, { usuario: 'recepcion.a', nombre: 'Recepción A', rol: 'recepcion', unidades: [ald.id] });
  clases = (await c.pedir(G, 'GET', '/api/clases-activo')).json();
});
afterAll(async () => { await app?.close(); });

describe('clases de activo', () => {
  it('vienen las clases iniciales con sus campos, y solo la administración del sistema las edita', async () => {
    expect(clases.length).toBeGreaterThanOrEqual(20);
    expect(clase('CO').campos.map((x) => x.clave)).toEqual(['medida', 'tipo', 'firmeza', 'ultimo_volteo']);
    expect(clase('EX').obligatorios).toContain('datos.vence_recarga');
    const nueva = { nombre: 'Minibar de lujo', sigla: 'mb2', grupo: 'equipos', campos: [{ nombre: 'Litros', tipo: 'numero', unidad: 'L' }], obligatorios: ['marca', 'datos.litros', 'datos.no_existe'] };
    expect((await c.pedir(J, 'POST', '/api/clases-activo', nueva)).statusCode).toBe(403);
    expect((await c.pedir(Ge, 'POST', '/api/clases-activo', nueva)).statusCode).toBe(403);
    const r = (await c.pedir(G, 'POST', '/api/clases-activo', nueva)).json();
    expect(r).toMatchObject({ sigla: 'MB2', campos: [{ clave: 'litros', tipo: 'numero', unidad: 'L' }], obligatorios: ['marca', 'datos.litros'] });
    expect((await c.pedir(G, 'POST', '/api/clases-activo', { ...nueva, nombre: 'Otra' })).statusCode).toBe(400); // sigla repetida
    expect((await c.pedir(G, 'POST', '/api/clases-activo', { nombre: 'Mala', sigla: 'ML', campos: [{ nombre: 'Lista', tipo: 'lista', opciones: [] }] })).statusCode).toBe(400);
  });
});

describe('hoja de vida', () => {
  let aire, colchon;
  it('código automático por unidad y clase, campos por clase y series sin repetir', async () => {
    const base = { unidadId: ald.id, ubicacionId: h101.id, claseId: clase('AA').id, nombre: 'Aire hab. 101', marca: 'FríoMax', serie: 'SER-001', capacidad: '12.000 BTU',
      refrigerante: 'R-410A', fechaCompra: '2025-02-01', valor: 1500000, datos: { tipo: 'mini split' } };
    // 9.3: el jefe de mantenimiento no crea activos; el administrador solo en su motel
    expect((await c.pedir(J, 'POST', '/api/activos', base)).statusCode).toBe(403);
    expect((await c.pedir(A, 'POST', '/api/activos', { ...base, unidadId: hol.id, ubicacionId: hHol.id })).statusCode).toBe(403);
    const a = await c.pedir(A, 'POST', '/api/activos', base);
    expect(a.statusCode, a.body).toBe(200);
    expect(a.json().codigo).toBe('ALD-AA-0001');
    aire = a.json().id;
    const rep = await c.pedir(A, 'POST', '/api/activos', { ...base, serie: 'ser-001', nombre: 'Otro aire' });
    expect(rep.statusCode).toBe(400);
    expect(rep.json().error).toMatch(/serie SER-001|serie ser-001/);
    expect((await c.pedir(A, 'POST', '/api/activos', { ...base, serie: 'SER-002', datos: { tipo: 'Inventado' } })).statusCode).toBe(400);
    expect((await c.pedir(A, 'POST', '/api/activos', { ...base, serie: 'SER-002', nombre: 'Aire hab. 102', ubicacionId: h102.id })).json().codigo).toBe('ALD-AA-0002');
    expect((await c.pedir(Ge, 'POST', '/api/activos', { ...base, unidadId: hol.id, ubicacionId: hHol.id, serie: 'SER-003' })).json().codigo).toBe('HOL-AA-0001');
    const co = (await c.pedir(A, 'POST', '/api/activos', { unidadId: ald.id, ubicacionId: h101.id, claseId: clase('CO').id, nombre: 'Colchón hab. 101', datos: { medida: 'queen' } })).json();
    expect(co.codigo).toBe('ALD-CO-0001');
    colchon = co.id;
    const det = (await c.pedir(J, 'GET', `/api/activos/${colchon}`)).json();
    expect(det.datos).toEqual({ medida: 'Queen' });
    expect(det.faltantes).toEqual([]); // §9.8: solo aires, TV, neveras, motobombas, calentadores y jacuzzis
    expect(det.vidaUtilAnos).toBe(8); // de la clase
  });
  it('el QR abre la hoja de vida por código; el valor de compra solo con su permiso', async () => {
    const j = (await c.pedir(O, 'GET', '/api/activos/ald-aa-0001')).json();
    expect(j).toMatchObject({ id: aire, codigo: 'ALD-AA-0001', basico: false, valor: null, valoresOcultos: true });
    expect(j.acciones).toMatchObject({ reportar: true, mantenimiento: true, editar: false, trasladar: false, baja: false });
    const jj = (await c.pedir(J, 'GET', '/api/activos/ald-aa-0001')).json();
    expect(jj.acciones).toMatchObject({ mantenimiento: true, documentos: true, editar: false, trasladar: false, baja: false });
    const r = (await c.pedir(R, 'GET', '/api/activos/ALD-AA-0001')).json();
    expect(r.basico).toBe(false);
    expect(r.valor).toBeNull();
    expect((await c.pedir(A, 'GET', '/api/activos/ALD-AA-0001')).json()).toMatchObject({ basico: false, valor: 1500000 });
    // Sin sesión no se ve nada
    expect((await app.inject({ method: 'GET', url: '/api/activos/ALD-AA-0001' })).statusCode).toBe(401);
    // De otra unidad tampoco
    expect((await c.pedir(R, 'GET', '/api/activos/HOL-AA-0001')).statusCode).toBe(403);
  });
  it('traslado y cambios de estado quedan en el historial; el código no cambia', async () => {
    expect((await c.pedir(R, 'POST', `/api/activos/${colchon}/traslado`, { ubicacionId: h102.id })).statusCode).toBe(403);
    expect((await c.pedir(O, 'POST', `/api/activos/${colchon}/traslado`, { ubicacionId: h102.id })).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', `/api/activos/${colchon}/traslado`, { ubicacionId: h102.id })).statusCode).toBe(403);
    expect((await c.pedir(A, 'POST', `/api/activos/${colchon}/traslado`, { ubicacionId: hHol.id })).statusCode).toBe(400);
    expect((await c.pedir(A, 'POST', `/api/activos/${colchon}/traslado`, { ubicacionId: h102.id, motivo: 'Cambio por uno nuevo' })).statusCode).toBe(200);
    expect((await c.pedir(O, 'POST', `/api/activos/${aire}/estado`, { estado: 'fuera_de_servicio', motivo: 'No enciende' })).statusCode).toBe(200);
    expect((await c.pedir(O, 'POST', `/api/activos/${aire}/mantenimientos`, { descripcion: 'Lavado de filtros', costo: 30000, materiales: 'Desengrasante' })).statusCode).toBe(200);
    const d = (await c.pedir(J, 'GET', `/api/activos/${colchon}`)).json();
    expect(d).toMatchObject({ codigo: 'ALD-CO-0001', ubicacion: '102' });
    expect(d.historial[0]).toMatchObject({ tipo: 'traslado', descripcion: 'De Hab. 101 a Hab. 102: Cambio por uno nuevo', usuario: 'Admin A' });
    const a = (await c.pedir(J, 'GET', `/api/activos/${aire}`)).json();
    expect(a.estado).toBe('fuera_de_servicio');
    expect(a.indicadores).toMatchObject({ costoMantenimientos: 30000, costoTotal: 30000, pctValor: 2 });
  });
  it('documentos: fotos y PDF sí, otros archivos no; recepción solo ve fotos', async () => {
    expect((await subirDoc(O, aire, JPEG, 'placa', 'placa.jpg')).statusCode).toBe(403);
    expect((await subirDoc(J, aire, JPEG, 'placa', 'placa.jpg')).statusCode).toBe(200);
    const pdf = await subirDoc(J, aire, Buffer.from('%PDF-1.4\n%prueba\n'), 'factura', 'factura.pdf');
    expect(pdf.statusCode, pdf.body).toBe(200);
    expect((await subirDoc(J, aire, Buffer.from('<html></html>'), 'manual', 'x.html')).statusCode).toBe(400);
    expect((await subirDoc(R, aire, JPEG)).statusCode).toBe(403);
    const docs = (await c.pedir(A, 'GET', `/api/activos/${aire}`)).json().documentos;
    expect(docs.map((d) => d.tipo).sort()).toEqual(['factura', 'placa']);
    const factura = docs.find((d) => d.tipo === 'factura');
    expect((await c.pedir(J, 'GET', `/api/activos/${aire}`)).json().documentos.map((d) => d.tipo)).toEqual(['placa']); // sin permiso de valores
    expect((await c.pedir(J, 'GET', `/api/documentos/${factura.id}`)).statusCode).toBe(403);
    const g = await c.pedir(A, 'GET', `/api/documentos/${factura.id}`);
    expect(g.headers['content-type']).toBe('application/pdf');
    expect((await c.pedir(R, 'GET', `/api/documentos/${factura.id}`)).statusCode).toBe(403);
    expect((await c.pedir(R, 'GET', `/api/documentos/${docs.find((d) => d.tipo === 'placa').id}`)).statusCode).toBe(200);
  });
  it('dar de baja pide motivo y foto; conserva el historial y sale de la lista', async () => {
    expect((await c.pedir(O, 'POST', `/api/activos/${colchon}/baja`, { motivo: 'Está roto', documentoId: 1 })).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', `/api/activos/${colchon}/baja`, { motivo: 'Está roto', documentoId: 1 })).statusCode).toBe(403);
    expect((await c.pedir(A, 'POST', `/api/activos/${colchon}/baja`, { motivo: 'Resortes rotos', documentoId: 9999 })).statusCode).toBe(400);
    const foto = (await subirDoc(A, colchon, JPEG, 'baja', 'baja.jpg')).json();
    expect((await c.pedir(A, 'POST', `/api/activos/${colchon}/baja`, { motivo: 'Resortes rotos', documentoId: foto.id })).statusCode).toBe(200);
    const lista = (await c.pedir(J, 'GET', `/api/activos?unidad=${ald.id}`)).json();
    expect(lista.some((x) => x.id === colchon)).toBe(false);
    expect((await c.pedir(J, 'GET', `/api/activos?unidad=${ald.id}&estado=dado_de_baja`)).json().map((x) => x.codigo)).toEqual(['ALD-CO-0001']);
    const d = (await c.pedir(J, 'GET', `/api/activos/${colchon}`)).json();
    expect(d).toMatchObject({ estado: 'dado_de_baja', bajaMotivo: 'Resortes rotos', faltantes: [] });
    expect(d.historial.some((h) => h.tipo === 'traslado')).toBe(true);
    expect((await c.pedir(A, 'POST', `/api/activos/${colchon}/traslado`, { ubicacionId: h101.id })).statusCode).toBe(400);
    // Lo reactiva quien puede dar de baja, con motivo
    expect((await c.pedir(J, 'POST', `/api/activos/${colchon}/estado`, { estado: 'operativo', motivo: 'Error' })).statusCode).toBe(403);
    expect((await c.pedir(Ge, 'POST', `/api/activos/${colchon}/estado`, { estado: 'operativo' })).statusCode).toBe(400);
    expect((await c.pedir(Ge, 'POST', `/api/activos/${colchon}/estado`, { estado: 'operativo', motivo: 'Se dio de baja por error' })).statusCode).toBe(200);
  });
});

describe('carga masiva y etiquetas', () => {
  const filas = () => [
    ['Activos de Aladdin'],
    ['Unidad', 'Clase', 'Ubicación', 'Nombre', 'Marca', 'Serie', 'Capacidad', 'Fecha de compra', 'Valor', 'Proveedor'],
    ['ALD', 'Aire acondicionado', '101', '', 'FríoMax', 'IMP-1', '12000 BTU', '15/03/2025', '$ 1.650.000', 'Refrigeración Inventada'],
    ['ALD', 'AA', 'Hab. 102', 'Aire hab. 102 (nuevo)', 'FríoMax', 'IMP-2', '', '45730', '', ''],
    ['ALD', 'Aire acondicionado', '103', '', '', 'IMP-3', '', '', '', ''],
    ['ALD', 'Nave espacial', '101', '', '', '', '', '', '', ''],
    ['ALD', 'Aire acondicionado', '101', '', '', 'SER-001', '', '', '', ''],
    ['ALD', 'Aire acondicionado', '101', '', '', 'IMP-1', '', '', '', ''],
    ['ALD', 'Extintor', 'Recepción', 'Extintor recepción', '', '', '20 lb', '2025-31-12', '', ''],
  ];
  it('vista previa: errores por fila, series repetidas y existentes', async () => {
    expect((await c.pedir(O, 'POST', '/api/activos/importar', { filas: filas() })).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', '/api/activos/importar', { filas: filas() })).statusCode).toBe(403);
    const r = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: filas() })).json();
    expect(r.errores.map((e) => e.fila)).toEqual([5, 6, 8, 9]);
    expect(r.avisos.map((a) => a.fila)).toEqual([3, 7]); // proveedor fuera del directorio, serie ya registrada
    expect(r.registros.map((x) => x.nombre)).toEqual(['Aire acondicionado 101', 'Aire hab. 102 (nuevo)']);
    expect(r.registros[0]).toMatchObject({ fechaCompra: '2025-03-15', valor: 1650000, notas: 'Proveedor: Refrigeración Inventada' });
    expect(r.registros[1].fechaCompra).toBe('2025-03-14'); // número de serie de Excel
    expect((await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: filas(), confirmar: true })).statusCode).toBe(400);
  });
  it('importa sin errores y no duplica al repetir', async () => {
    const ok = filas().filter((_, i) => [0, 1, 2, 3].includes(i));
    const r = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: ok, confirmar: true })).json();
    expect(r.creados.map((x) => x.codigo)).toEqual(['ALD-AA-0003', 'ALD-AA-0004']);
    const otra = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: ok })).json();
    // La fila con nombre se reconoce como el mismo activo (se actualiza); la otra, sin nombre, se omite por la serie
    expect(otra.resumen).toMatchObject({ nuevos: 0, omitidos: 1, actualizados: 1 });
    expect(otra.registros[0]).toMatchObject({ actualizarId: r.creados[1].id, codigo: 'ALD-AA-0004' });
    const sinActualizar = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: ok, actualizar: false })).json();
    expect(sinActualizar.resumen).toMatchObject({ nuevos: 0, omitidos: 2, actualizados: 0 });
  });
  it('completar activos ya cargados: por nombre y habitación, o por código, sin borrar lo que no trae la fila', async () => {
    const f = [
      ['Unidad', 'Clase', 'Ubicación', 'Nombre', 'Marca', 'Modelo', 'Notas', 'Fotos'],
      ['ALD', 'Aire acondicionado', '101', 'Aire sin datos 101', '', '', 'Sin fotos', ''],
    ];
    const nuevo = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: f, confirmar: true })).json().creados[0];
    const completar = [f[0],
      ['ALD', 'Aire acondicionado', 'Hab. 101', 'aire sin datos 101', 'FríoMax', 'FM-12', '', 'x.jpg'],
      ['ALD', 'Aire acondicionado', '101', 'Otro aire 101', '', '', '', '']];
    const v = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: completar })).json();
    expect(v.resumen).toMatchObject({ nuevos: 1, actualizados: 1 });
    const r = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: completar.slice(0, 2), confirmar: true })).json();
    expect(r.creados).toEqual([expect.objectContaining({ id: nuevo.id, actualizado: true, fotos: ['x.jpg'] })]);
    const a = (await c.pedir(Ge, 'GET', `/api/activos/${nuevo.id}`)).json();
    expect(a).toMatchObject({ marca: 'FríoMax', modelo: 'FM-12', notas: 'Sin fotos' });
    // Por código: cambia las notas aunque el nombre sea otro
    const porCodigo = [['Código', 'Unidad', 'Clase', 'Nombre', 'Notas'], [nuevo.codigo, 'ALD', 'Aire acondicionado', 'Nombre distinto', 'Revisado'], ['ALD-AA-9999', 'ALD', 'Aire acondicionado', '', '']];
    const pc = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: porCodigo })).json();
    expect(pc.errores).toEqual([{ fila: 3, mensaje: expect.stringContaining('ALD-AA-9999') }]);
    await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: porCodigo.slice(0, 2), confirmar: true });
    expect((await c.pedir(Ge, 'GET', `/api/activos/${nuevo.id}`)).json()).toMatchObject({ notas: 'Revisado', marca: 'FríoMax', nombre: 'Aire sin datos 101' });
  });
  it('importación con fotos: estado, nombres de fotos y crear habitaciones, áreas y clases que falten', async () => {
    const f = [
      ['Unidad', 'Clase', 'Ubicación', 'Nombre', 'Serie', 'Estado', 'Fotos', 'Fotos de placa'],
      ['ALD', 'Aire acondicionado', '990', 'Aire hab. 990', 'FOTO-1', 'En reparación', 'a.jpg; carpeta/b.JPG', 'placa-a.jpg'],
      ['ALD', 'Teléfono fijo', 'Oficina de prueba', '', '', 'Operativo', '', ''],
      ['ALD', 'Teléfono fijo', 'Oficina de prueba', '', '', 'Roto del todo', '', ''],
    ];
    const sin = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: f })).json();
    expect(sin.errores.map((e) => e.fila)).toEqual([2, 3, 4]); // sin pedirlo: ubicación y clase no existen
    const sinPermiso = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: f, crearFaltantes: true })).json();
    expect(sinPermiso.errores.map((e) => e.fila)).toEqual([2, 3, 4]); // pedirlo sin el permiso delegado tampoco crea nada
    await app.db.query(`update usuarios set permisos_mas = array['catalogo.ubicaciones', 'catalogo.clasesActivo'] where usuario = 'gerente.a'`);
    const r = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: f, crearFaltantes: true })).json();
    expect(r.errores).toEqual([{ fila: 4, mensaje: expect.stringContaining('Estado') }]);
    expect(r.registros[0]).toMatchObject({ estado: 'en_reparacion', fotos: ['a.jpg', 'b.JPG'], placas: ['placa-a.jpg'], ubicacionNueva: { nombre: '990', clase: 'habitacion' } });
    expect(r.registros[1]).toMatchObject({ claseNueva: 'Teléfono fijo', ubicacionNueva: { nombre: 'Oficina de prueba', clase: 'area' } });
    const ok = (await c.pedir(Ge, 'POST', '/api/activos/importar', { filas: f.slice(0, 3), crearFaltantes: true, confirmar: true })).json();
    expect(ok.creados).toHaveLength(2);
    expect(ok.creados[0]).toMatchObject({ fila: 2, fotos: ['a.jpg', 'b.JPG'], placas: ['placa-a.jpg'] });
    expect(ok.creados[1].codigo).toMatch(/^ALD-TF-\d{4}$/);
    const aire = (await c.pedir(Ge, 'GET', `/api/activos/${ok.creados[0].id}`)).json();
    expect(aire.estado).toBe('en_reparacion');
    expect(aire.ubicacion).toBe('990');
    // Se sube una foto al activo recién creado, como hace la web después de importar
    expect((await subirDoc(Ge, ok.creados[0].id, JPEG, 'foto', 'a.jpg')).statusCode).toBe(200);
  });
  it('borrar habitaciones: solo las que nunca se usaron', async () => {
    const r = (await c.pedir(Ge, 'GET', '/api/ubicaciones')).json();
    const conHistoria = r.find((x) => x.nombre === '990');
    expect((await c.pedir(Ge, 'DELETE', `/api/ubicaciones/${conHistoria.id}`)).json().error).toMatch(/no se puede borrar/);
    const nueva = (await c.pedir(Ge, 'POST', '/api/ubicaciones', { unidadId: conHistoria.unidadId, clase: 'habitacion', nombre: '991' })).json();
    expect((await c.pedir(Ge, 'DELETE', `/api/ubicaciones/${nueva.id}`)).statusCode).toBe(200);
    expect((await c.pedir(Ge, 'GET', '/api/ubicaciones')).json().some((x) => x.id === nueva.id)).toBe(false);
  });
  it('hoja de etiquetas en PDF', async () => {
    expect((await c.pedir(O, 'GET', `/api/activos/etiquetas.pdf?unidad=${ald.id}`)).statusCode).toBe(403);
    const r = await c.pedir(A, 'GET', `/api/activos/etiquetas.pdf?unidad=${ald.id}&ancho=5&alto=3`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await c.pedir(R, 'GET', `/api/activos/etiquetas.pdf?unidad=${ald.id}`)).statusCode).toBe(403);
  });
});

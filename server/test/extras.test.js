// Mantenimiento preventivo, activos ligados a daños, lista de chequeo y costos en informes.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { iniciar, cliente } from './ayuda.js';
import { hoyBogota, sumarDias, sumarMeses } from '../src/logic/fechas.js';

let app, c, G, J, O, R, A, ald, hol, hab, habHol, cats, cocinaHol;
beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel A', sigla: 'MA' })).json();
  hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel B', sigla: 'MB' })).json();
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['1', '2'] });
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: hol.id, clase: 'habitacion', nombres: ['9'] });
  const cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  hab = cat.ubicaciones.find((u) => u.unidadId === ald.id && u.nombre === '1');
  habHol = cat.ubicaciones.find((u) => u.unidadId === hol.id && u.nombre === '9');
  cocinaHol = cat.ubicaciones.find((u) => u.unidadId === hol.id && u.nombre === 'Cocina');
  cats = Object.fromEntries(cat.categorias.map((x) => [x.nombre, x.id]));
  J = await c.crearUsuario(G, { usuario: 'jefe.x', cedula: '2000000001', nombre: 'Jefe Prueba', rol: 'jefe', todas: true });
  O = await c.crearUsuario(G, { usuario: 'operador.x', nombre: 'Operador Prueba', rol: 'operador', unidades: [ald.id] });
  R = await c.crearUsuario(G, { usuario: 'recepcion.x', nombre: 'Recepción Prueba', rol: 'recepcion', unidades: [ald.id] });
  A = await c.crearUsuario(G, { usuario: 'admin.x', nombre: 'Admin Prueba', rol: 'admin', unidades: [ald.id] });
});
afterAll(async () => { await app?.close(); });

describe('activos ligados a daños y costos', () => {
  let aire, claseAire;
  it('el administrador crea activos; jefe y operador los ven pero no los crean', async () => {
    claseAire = (await c.pedir(J, 'GET', '/api/clases-activo')).json().find((x) => x.sigla === 'AA').id;
    expect((await c.pedir(J, 'POST', '/api/activos', { unidadId: ald.id, claseId: claseAire, nombre: 'TV' })).statusCode).toBe(403);
    const r = await c.pedir(A, 'POST', '/api/activos', { unidadId: ald.id, ubicacionId: hab.id, claseId: claseAire, nombre: 'Aire hab. 1', marca: 'Marca X', fechaCompra: '2025-01-15', garantiaHasta: '2027-01-15' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().codigo).toBe('MA-AA-0001');
    aire = r.json().id;
    expect((await c.pedir(O, 'POST', '/api/activos', { unidadId: ald.id, claseId: claseAire, nombre: 'TV' })).statusCode).toBe(403);
    expect((await c.pedir(A, 'POST', '/api/activos', { unidadId: ald.id, ubicacionId: habHol.id, claseId: claseAire, nombre: 'TV' })).statusCode).toBe(400);
    expect((await c.pedir(A, 'POST', '/api/activos', { unidadId: ald.id, claseId: claseAire, nombre: 'TV', fechaCompra: '2025-13-40' })).statusCode).toBe(400);
    expect((await c.pedir(O, 'GET', '/api/activos')).json().map((e) => e.nombre)).toEqual(['Aire hab. 1']);
    expect((await c.pedir(R, 'GET', '/api/activos')).statusCode).toBe(200); // 9.3: recepción ve la hoja de vida (solo lectura)
    // al reportar, cualquiera ve los activos de esa ubicación
    expect((await c.pedir(R, 'GET', `/api/activos?ubicacion=${hab.id}`)).json()).toHaveLength(1);
  });
  it('los daños y costos quedan en la hoja de vida; el estado sigue a los daños', async () => {
    const f = await c.foto(R);
    const rep = (await c.pedir(R, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cats['Aire acondicionado'], equipoId: aire, titulo: 'El aire no enfría', prioridad: 'urgente', fotos: [f] })).json();
    expect((await c.pedir(J, 'GET', `/api/activos/${aire}`)).json().estado).toBe('en_reparacion');
    await c.pedir(O, 'POST', `/api/reportes/${rep.id}/iniciar`, {});
    await c.pedir(O, 'POST', `/api/reportes/${rep.id}/terminar`, { nota: 'Recargué gas', fotos: [await c.foto(O)], materiales: [{ descripcion: 'Gas refrigerante', cantidad: 1, valorUnitario: 120000 }], contratista: 'Frío SAS', costoContratista: 80000 });
    const e = (await c.pedir(J, 'GET', `/api/activos/${aire}`)).json();
    expect(e).toMatchObject({ fallas: 1, costo: 200000, garantiaHasta: '2027-01-15' });
    expect(e.reportes[0]).toMatchObject({ titulo: 'El aire no enfría', costo: 200000, contratista: 'Frío SAS' });
    await c.pedir(R, 'POST', `/api/reportes/${rep.id}/verificar`, {});
    const v = (await c.pedir(J, 'GET', `/api/activos/${aire}`)).json();
    expect(v.estado).toBe('operativo');
    expect(v.historial.filter((h) => h.tipo === 'estado').map((h) => h.datos.a)).toEqual(['operativo', 'en_reparacion']);
    expect(v.indicadores.horasNoOperativo).toBeGreaterThanOrEqual(0);
    expect((await c.pedir(R, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cats['TV y señal'], equipoId: 99999, titulo: 'TV', prioridad: 'normal', fotos: [await c.foto(R)] })).statusCode).toBe(400);
  });
  it('costos editables por jefe y por el operador responsable; no por recepción', async () => {
    const lista = (await c.pedir(J, 'GET', '/api/reportes?estado=todos')).json().filas;
    const id = lista[0].id;
    expect((await c.pedir(R, 'PUT', `/api/reportes/${id}/costos`, { materiales: [] })).statusCode).toBe(403);
    const r = await c.pedir(J, 'PUT', `/api/reportes/${id}/costos`, { materiales: [{ descripcion: 'Gas refrigerante', cantidad: 2, valorUnitario: 120000 }, { descripcion: '', cantidad: 1, valorUnitario: 1 }] });
    expect(r.json().costo).toBe(320000);
    const inf = (await c.pedir(G, 'GET', '/api/informes')).json();
    expect(inf.costos.total).toBe(320000);
    expect(inf.costos.porCategoria[0]).toMatchObject({ nombre: 'Aire acondicionado', total: 320000 });
  });
});

describe('mantenimiento preventivo', () => {
  it('solo jefe y gerencia lo programan; valida unidad del responsable', async () => {
    const base = { ubicacionId: cocinaHol.id, categoriaId: cats['Electrodomésticos y equipos'], titulo: 'Limpiar filtros de la campana', prioridad: 'normal', cada: 1, unidadTiempo: 'meses', proxima: sumarDias(hoyBogota(), -1) };
    expect((await c.pedir(O, 'POST', '/api/preventivos', base)).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', '/api/preventivos', { ...base, responsableId: O.id })).statusCode).toBe(400); // O no es de esa unidad
    const p = (await c.pedir(J, 'POST', '/api/preventivos', base)).json();
    expect(p).toMatchObject({ titulo: 'Limpiar filtros de la campana', unidad: 'Motel B', activo: true });
  });
  it('la tarea programada crea la rutina en la fecha y pasa la próxima al mes siguiente', async () => {
    const r = await app.tareas.ejecutar();
    expect(r.preventivos).toBe(1);
    const p = (await c.pedir(J, 'GET', '/api/preventivos')).json()[0];
    expect(p.proxima).toBe(sumarMeses(sumarDias(hoyBogota(), -1), 1));
    expect(p.ultimaRutina.codigo).toBe('RUT-MB-0001');
    const rut = (await c.pedir(J, 'GET', `/api/rutinas/${p.ultimaRutina.id}`)).json();
    expect(rut).toMatchObject({ estado: 'pendiente', fecha: sumarDias(hoyBogota(), -1), titulo: 'Limpiar filtros de la campana' });
    expect((await c.pedir(J, 'GET', '/api/reportes?estado=todos&q=campana')).json().total).toBe(0); // no es un daño
    expect((await app.tareas.ejecutar()).preventivos).toBe(0); // no repite
  });
  it('con responsable queda a su nombre; «crear ya» no mueve la programación', async () => {
    const p = (await c.pedir(J, 'POST', '/api/preventivos', { ubicacionId: hab.id, categoriaId: cats['Jacuzzi o sauna'], titulo: 'Revisar bomba del jacuzzi', prioridad: 'normal', cada: 2, unidadTiempo: 'semanas', proxima: sumarDias(hoyBogota(), 10), responsableId: O.id })).json();
    const r = (await c.pedir(J, 'POST', `/api/preventivos/${p.id}/generar`)).json();
    expect(r).toMatchObject({ estado: 'pendiente', responsable: 'Operador Prueba', fecha: hoyBogota() });
    expect((await c.pedir(J, 'POST', `/api/preventivos/${p.id}/generar`)).statusCode).toBe(400); // ya está por hacer
    expect((await c.pedir(J, 'GET', '/api/preventivos')).json().find((x) => x.id === p.id).proxima).toBe(sumarDias(hoyBogota(), 10));
    expect((await c.pedir(O, 'GET', '/api/rutinas/hoy')).json().map((x) => x.id)).toContain(r.id);
  });
});

describe('lista de chequeo', () => {
  it('trae los ítems iniciales y cada ítem malo crea un pendiente (sin repetir)', async () => {
    const items = (await c.pedir(R, 'GET', '/api/chequeo/items')).json();
    expect(items.length).toBeGreaterThan(8);
    const tv = items.find((x) => x.nombre.startsWith('TV'));
    const puerta = items.find((x) => x.nombre.startsWith('Puerta'));
    const resultados = items.map((x) => ({ itemId: x.id, estado: x.id === tv.id || x.id === puerta.id ? 'malo' : 'bien', nota: x.id === tv.id ? 'no hay señal en el canal 5' : null }));
    const f = await c.foto(O);
    resultados.find((x) => x.itemId === puerta.id).fotos = [f];
    expect((await c.pedir(R, 'POST', '/api/chequeos', { ubicacionId: hab.id, resultados })).statusCode).toBe(403); // 9.3: recepción no hace el chequeo
    const r = (await c.pedir(O, 'POST', '/api/chequeos', { ubicacionId: hab.id, resultados })).json();
    expect(r.creados).toHaveLength(2);
    const lista = (await c.pedir(R, 'GET', `/api/ubicaciones/${hab.id}/abiertos`)).json();
    const tvRep = lista.find((x) => x.titulo.startsWith('TV'));
    expect(tvRep).toMatchObject({ titulo: 'TV, control y señal: no hay señal en el canal 5', origen: 'chequeo', prioridad: 'normal' });
    expect(lista.find((x) => x.titulo.startsWith('Puerta')).fotoId).toBeTruthy();
    // segunda revisión (con otra foto): no repite, la foto va como comentario
    resultados.find((x) => x.itemId === puerta.id).fotos = [await c.foto(O)];
    const r2 = (await c.pedir(O, 'POST', '/api/chequeos', { ubicacionId: hab.id, resultados })).json();
    expect(r2.creados).toHaveLength(0);
    expect(r2.existentes).toHaveLength(2);
    const det = (await c.pedir(R, 'GET', `/api/reportes/${lista.find((x) => x.titulo.startsWith('Puerta')).id}`)).json();
    expect(det.comentarios[0].fotos).toHaveLength(1);
    const h = (await c.pedir(R, 'GET', `/api/ubicaciones/${hab.id}/historial`)).json();
    expect(h.chequeos[0]).toMatchObject({ malos: 2 });
  });
  it('los ítems los cambia la administración del sistema (o a quien se delegue)', async () => {
    expect((await c.pedir(R, 'POST', '/api/chequeo/items', { nombre: 'Minibar', categoriaId: cats['Electrodomésticos y equipos'] })).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', '/api/chequeo/items', { nombre: 'Minibar', categoriaId: cats['Electrodomésticos y equipos'] })).statusCode).toBe(403);
    expect((await c.pedir(G, 'POST', '/api/chequeo/items', { nombre: 'Minibar', categoriaId: cats['Electrodomésticos y equipos'] })).statusCode).toBe(200);
  });
});

// Fase 7 (sección 12): estándar de documentos, hoja de vida del activo y de la habitación, repuestos ligados a los
// trabajos, herramientas, descargas con enlace firmado y NIT con dígito de verificación. Datos de prueba ficticios.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { iniciar, cliente, H } from './ayuda.js';
import { formatoNit, txt } from '../src/pdf.js';
import { costoPromedio, codigoConsecutivo, diasDesde } from '../src/logic/inventario.js';
import { hoyBogota, sumarDias } from '../src/logic/fechas.js';

let app, c, G, Ge, J, O, R, ald, hol, h101, h102, clases, aire, cats;
const clase = (s) => clases.find((x) => x.sigla === s);
const pdfOk = (r) => { expect(r.statusCode, r.body.slice?.(0, 200)).toBe(200); expect(r.headers['content-type']).toMatch(/application\/pdf/); expect(r.rawPayload.subarray(0, 5).toString()).toBe('%PDF-'); return r; };
const guardar = (r, nombre) => { if (process.env.PDF_DIR) fs.writeFileSync(`${process.env.PDF_DIR}/${nombre}.pdf`, r.rawPayload); };

beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  await c.pedir(G, 'PUT', '/api/empresa', { razonSocial: 'Operaciones Demo S.A.S.', nit: '900123456', direccion: 'Calle 1 # 2-3' });
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Aladdin', sigla: 'ALD' })).json();
  hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Hollywood', sigla: 'HOL' })).json();
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['101', '102'] });
  const cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  cats = Object.fromEntries(cat.categorias.map((x) => [x.nombre, x.id]));
  h101 = cat.ubicaciones.find((u) => u.unidadId === ald.id && u.nombre === '101');
  h102 = cat.ubicaciones.find((u) => u.unidadId === ald.id && u.nombre === '102');
  Ge = await c.crearUsuario(G, { usuario: 'gerente.f', nombre: 'Gerente F', rol: 'gerencia' });
  J = await c.crearUsuario(G, { usuario: 'jefe.f', nombre: 'Jefe F', rol: 'jefe', todas: true });
  O = await c.crearUsuario(G, { usuario: 'tecnico.f', nombre: 'Técnico F', rol: 'operador', unidades: [ald.id] });
  R = await c.crearUsuario(G, { usuario: 'recepcion.f', nombre: 'Recepción F', rol: 'recepcion', unidades: [ald.id] });
  clases = (await c.pedir(G, 'GET', '/api/clases-activo')).json();
  const r = await c.pedir(Ge, 'POST', '/api/activos', { unidadId: ald.id, ubicacionId: h101.id, claseId: clase('AA').id, nombre: 'Aire hab. 101', marca: 'FríoMax', serie: 'SER-F1',
    capacidad: '12.000 BTU', fechaCompra: '2025-02-01', valor: 1500000, accesorios: 'Control remoto' });
  expect(r.statusCode, r.body).toBe(200);
  aire = r.json();
});
afterAll(async () => { await app?.close(); });

describe('lógica', () => {
  it('NIT con puntos y dígito de verificación de la DIAN', () => {
    expect(formatoNit('901071539')).toBe('901.071.539-1');
    expect(formatoNit('901.071.539-1')).toBe('901.071.539-1');
    expect(formatoNit('900123456')).toBe('900.123.456-8');
    expect(formatoNit('')).toBe('');
  });
  it('textos que Inter no trae, costo promedio y códigos', () => {
    expect(txt('Operativo → En reparación ✓')).toBe('Operativo › En reparación Sí');
    expect(costoPromedio({ existencia: 5, promedio: 8000, cantidad: 5, costo: 10000 })).toBe(9000);
    expect(costoPromedio({ existencia: 0, promedio: 8000, cantidad: 2, costo: 7000 })).toBe(7000);
    expect(codigoConsecutivo('HER', 7)).toBe('HER-0007');
    expect(diasDesde(Date.now() - 3.5 * 864e5)).toBe(3);
  });
});

describe('hoja de vida del activo (12.4)', () => {
  it('sale para todo rol que ve activos (también sin «formatos»), con nombre legible y sin valores para quien no los ve', async () => {
    for (const s of [Ge, J, O, R]) {
      const r = pdfOk(await c.pedir(s, 'GET', `/api/activos/${aire.id}/pdf?descargar=1`));
      expect(r.headers['content-disposition']).toMatch(/^attachment; filename="Hoja de vida ALD-AA-0001 Aire hab. 101\.pdf"; filename\*=UTF-8''Hoja%20de%20vida/);
    }
    const r = pdfOk(await c.pedir(Ge, 'GET', `/api/activos/${aire.id}/pdf`));
    expect(r.headers['content-disposition']).toMatch(/^inline;/);
    guardar(r, 'hoja-activo');
    expect((await c.pedir(O, 'GET', `/api/activos/${aire.id}`)).json().acciones.pdf).toBe(true);
  });
  it('enlace firmado: abre el PDF sin cookie (app de iPhone y APK), solo esa dirección y por 10 minutos', async () => {
    const { url } = (await c.pedir(R, 'POST', '/api/descargas/enlace', { ruta: `/api/activos/${aire.id}/pdf?descargar=1` })).json();
    expect(url).toMatch(/dl=/);
    pdfOk(await app.inject({ method: 'GET', url }));
    // Otra ruta con la misma firma no sirve
    expect((await app.inject({ method: 'GET', url: url.replace(`/activos/${aire.id}/`, '/activos/999/') })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: url.replace('/pdf', '') })).statusCode).toBe(401);
    // Solo para documentos
    expect((await c.pedir(R, 'POST', '/api/descargas/enlace', { ruta: '/api/usuarios' })).statusCode).toBe(400);
  });
});

describe('repuestos ligados al trabajo (12.8)', () => {
  let filtro, rep;
  it('reservar para un pendiente en espera: no se puede usar en otro', async () => {
    filtro = (await c.pedir(J, 'POST', '/api/repuestos', { nombre: 'Filtro F', categoria: 'Aires', unidadMedida: 'und', existencia: 4, unidadId: ald.id, minimo: 1, valorUnitario: 10000 })).json();
    rep = (await c.pedir(J, 'POST', '/api/reportes', { ubicacionId: h101.id, categoriaId: cats['Aire acondicionado'], titulo: 'Aire no enfría', prioridad: 'urgente', fotos: [await c.foto(J)], equipoId: aire.id })).json();
    expect((await c.pedir(J, 'POST', `/api/reportes/${rep.id}/reservas`, { repuestoId: filtro.id, cantidad: 5 })).statusCode).toBe(400);
    expect((await c.pedir(J, 'POST', `/api/reportes/${rep.id}/reservas`, { repuestoId: filtro.id, cantidad: 3 })).statusCode).toBe(200);
    const otro = (await c.pedir(J, 'POST', '/api/reportes', { ubicacionId: h102.id, categoriaId: cats['Aire acondicionado'], titulo: 'Otro aire', prioridad: 'normal', fotos: [await c.foto(J)] })).json();
    await c.pedir(J, 'POST', `/api/reportes/${otro.id}/asignar`, { responsableId: O.id });
    const t = await c.pedir(O, 'POST', `/api/reportes/${otro.id}/terminar`, { nota: 'x', fotos: [await c.foto(O)], materiales: [{ descripcion: 'Filtro F', cantidad: 2, repuestoId: filtro.id }] });
    expect(t.statusCode).toBe(400);
    expect(t.json().error).toMatch(/reservado/);
    expect((await c.pedir(O, 'GET', '/api/repuestos')).json().find((x) => x.id === filtro.id).existencias[ald.id]).toEqual({ cantidad: 4, reservada: 3 });
  });
  it('al usarlo en su pendiente se descuenta, la reserva queda usada y sale en la hoja de vida del activo', async () => {
    await c.pedir(J, 'POST', `/api/reportes/${rep.id}/asignar`, { responsableId: O.id });
    const t = await c.pedir(O, 'POST', `/api/reportes/${rep.id}/terminar`, { nota: 'Cambio', fotos: [await c.foto(O)], materiales: [{ descripcion: 'Filtro F', cantidad: 3, repuestoId: filtro.id, instalado: true }] });
    expect(t.statusCode, t.body).toBe(200);
    expect(t.json().costo).toBe(30000);
    expect((await c.pedir(J, 'GET', `/api/repuestos/reservas?reporte=${rep.id}`)).json()).toEqual([]);
    const ex = (await c.pedir(O, 'GET', '/api/repuestos')).json().find((x) => x.id === filtro.id).existencias[ald.id];
    expect(ex).toEqual({ cantidad: 1, reservada: 0 });
    const { repuestosDeActivo } = await import('../src/inventario.js');
    const usados = await repuestosDeActivo(app.db, aire.id);
    expect(usados[0]).toMatchObject({ repuesto: 'Filtro F', cantidad: 3, costo: 30000, instalado: true });
    expect(usados[0].origen).toMatch(/instalado como parte del activo/);
  });
  it('traslado entre moteles, lista de compras e informe de consumo', async () => {
    expect((await c.pedir(J, 'POST', `/api/repuestos/${filtro.id}/movimientos`, { tipo: 'traslado', unidadId: ald.id, destinoId: hol.id, cantidad: 2 })).statusCode).toBe(400); // solo queda 1
    expect((await c.pedir(J, 'POST', `/api/repuestos/${filtro.id}/movimientos`, { tipo: 'traslado', unidadId: ald.id, destinoId: hol.id, cantidad: 1 })).statusCode).toBe(200);
    const l = (await c.pedir(J, 'GET', '/api/repuestos')).json().find((x) => x.id === filtro.id);
    expect(l.existencias[ald.id].cantidad).toBe(0);
    expect(l.existencias[hol.id].cantidad).toBe(1);
    const compras = (await c.pedir(J, 'GET', '/api/repuestos/compras')).json();
    expect(compras.map((x) => [x.sigla, x.existencia, x.sugerido])).toEqual([['ALD', 0, 2], ['HOL', 1, 1]]);
    guardar(pdfOk(await c.pedir(J, 'GET', '/api/repuestos/compras/pdf')), 'lista-compras');
    const inf = (await c.pedir(Ge, 'GET', '/api/repuestos/informe')).json();
    expect(inf.total).toBe(30000);
    expect(inf.porCategoria[0]).toMatchObject({ clave: 'Aires', cantidad: 3, costo: 30000 });
    expect(inf.porActivo[0].nombre).toMatch(/^ALD-AA-0001/);
    expect(inf.masUsados[0].nombre).toBe('Filtro F (und)');
    // Hoja de vida del activo con el repuesto usado
    guardar(pdfOk(await c.pedir(Ge, 'GET', `/api/activos/${aire.id}/pdf`)), 'hoja-activo-con-repuestos');
  });
  it('en una tarea del cronograma el repuesto sale de la bodega ligado a la tarea y al activo', async () => {
    const ps = (await c.pedir(J, 'GET', '/api/plantillas')).json();
    const pl = ps.find((p) => p.codigo === 'FMT-MTO-AA-01');
    const plan = (await c.pedir(J, 'POST', '/api/planes', { unidadId: ald.id, nombre: 'Aires F', claseId: clase('AA').id, frecuencia: 'trimestral', inicio: sumarDias(hoyBogota(), 1), duracionDias: 5,
      responsableTipo: 'interno', responsableId: O.id, plantillaId: pl.id, actividades: pl.actividades.slice(0, 1), mediciones: [], diasAviso: 7 })).json();
    expect(plan.id).toBeGreaterThan(0);
    const cr = (await c.pedir(O, 'GET', `/api/cronograma?unidad=${ald.id}&anio=${sumarDias(hoyBogota(), 1).slice(0, 4)}`)).json();
    const tarea = cr.tareas.find((x) => x.planId === plan.id);
    await c.pedir(J, 'POST', `/api/repuestos/${filtro.id}/movimientos`, { tipo: 'entrada', unidadId: ald.id, cantidad: 2, costoUnitario: 12000 });
    const reg = (cant) => c.pedir(O, 'PUT', `/api/tareas/${tarea.id}/activos/${aire.id}`, { resultado: 'realizado', actividades: { [pl.actividades[0].clave]: 'si' },
      materiales: [{ descripcion: 'x', cantidad: cant, repuestoId: filtro.id }] });
    expect((await reg(3)).statusCode).toBe(400);
    const r = await reg(1);
    expect(r.statusCode, r.body).toBe(200);
    expect((await reg(2)).statusCode).toBe(200); // corrige: sale uno más
    const k = (await c.pedir(J, 'GET', `/api/repuestos/${filtro.id}/kardex?unidad=${ald.id}`)).json();
    expect(k.filas.slice(0, 2).map((f) => [f.tipo, f.salida, f.saldo])).toEqual([['salida', 1, 0], ['salida', 1, 1]]);
    expect(k.filas[0].detalle).toMatch(/Tarea .* · Activo ALD-AA-0001/);
  });
});

describe('herramientas (12.7)', () => {
  let her;
  it('permisos: el técnico la ve y la recibe, pero no la crea; código HER-0001', async () => {
    expect((await c.pedir(O, 'POST', '/api/herramientas', { nombre: 'Taladro', unidadId: ald.id })).statusCode).toBe(403);
    expect((await c.pedir(R, 'GET', '/api/herramientas')).statusCode).toBe(403);
    const r = await c.pedir(J, 'POST', '/api/herramientas', { nombre: 'Multímetro digital', tipo: 'medicion', marca: 'Medix', unidadId: ald.id, valor: 250000,
      proximaCalibracion: sumarDias(hoyBogota(), 10) });
    expect(r.statusCode, r.body).toBe(200);
    her = r.json();
    expect(her.codigo).toBe('HER-0001');
    expect((await c.pedir(O, 'GET', '/api/herramientas/HER-0001')).json()).toMatchObject({ nombre: 'Multímetro digital', estado: 'disponible', valor: null });
  });
  it('entrega para un pendiente, aviso cuando no se devuelve y devolución dañada (queda en reparación)', async () => {
    const otro = await c.pedir(O, 'POST', `/api/herramientas/${her.id}/recibir`, { estadoDevolucion: 'bien' });
    expect(otro.statusCode).toBe(400);
    expect((await c.pedir(J, 'POST', `/api/herramientas/${her.id}/entregar`, { tecnicoId: O.id })).statusCode).toBe(200);
    expect((await c.pedir(J, 'POST', `/api/herramientas/${her.id}/entregar`, { tecnicoId: O.id })).statusCode).toBe(400); // ya está prestada
    const prest = (await c.pedir(J, 'GET', '/api/herramientas?vista=prestadas')).json();
    expect(prest.filas.map((x) => [x.codigo, x.prestadaANombre, x.diasPrestada])).toEqual([['HER-0001', 'Técnico F', 0]]);
    await app.db.query(`update herramientas set prestada_desde = now() - interval '9 days' where id = $1`, [her.id]);
    const a = await app.inventario.avisos();
    expect(a).toMatchObject({ herramientas: 1, calibraciones: 1 });
    expect((await app.inventario.avisos()).herramientas).toBe(0); // una vez al día
    const n = (await c.pedir(O, 'GET', '/api/notificaciones?grupo=inventario')).json().filas;
    expect(n.find((x) => x.tipo === 'herramienta_sin_devolver')).toMatchObject({ titulo: 'MOTEL ALADDIN · Herramienta sin devolver: HER-0001', unidad: 'Motel Aladdin' });
    expect((await c.pedir(O, 'POST', `/api/herramientas/${her.id}/recibir`, { estadoDevolucion: 'danada' })).statusCode).toBe(400); // sin descripción
    const r = await c.pedir(O, 'POST', `/api/herramientas/${her.id}/recibir`, { estadoDevolucion: 'danada', nota: 'Pantalla rota' });
    expect(r.json()).toEqual({ ok: true, estado: 'en_reparacion' });
    const f = (await c.pedir(J, 'GET', `/api/herramientas/${her.id}`)).json();
    expect(f.historial.map((x) => x.tipo)).toEqual(['devolucion', 'entrega', 'creada']);
    expect(f.historial[0]).toMatchObject({ nombreDevolucion: 'Dañada', nota: 'Pantalla rota', tecnico: 'Técnico F' });
    expect(f.acciones).toMatchObject({ reparada: true, prestar: false });
  });
  it('calibración, importación por Excel, etiquetas QR y lista en PDF', async () => {
    expect((await c.pedir(J, 'POST', `/api/herramientas/${her.id}/calibracion`, { fecha: hoyBogota(), proxima: hoyBogota() })).statusCode).toBe(400);
    expect((await c.pedir(J, 'POST', `/api/herramientas/${her.id}/calibracion`, { fecha: hoyBogota(), proxima: sumarDias(hoyBogota(), 365) })).statusCode).toBe(200);
    const filas = [{ Nombre: 'Pinza amperimétrica', Tipo: 'Medición', Unidad: 'ALD', Valor: '$ 180.000', 'Fecha de compra': '15/03/2025' },
      { Nombre: 'Escalera', Tipo: 'Otra', Unidad: 'ALD' }, { Nombre: 'Arnés', Tipo: 'Seguridad', Unidad: 'XXX' }];
    const prev = (await c.pedir(J, 'POST', '/api/herramientas/importar', { filas })).json();
    expect(prev).toMatchObject({ validas: 1, errores: [{ fila: 3, error: expect.stringMatching(/Tipo desconocido/) }, { fila: 4, error: expect.stringMatching(/unidad/) }] });
    expect((await c.pedir(J, 'POST', '/api/herramientas/importar', { filas: [filas[0]], confirmar: true })).json()).toEqual({ creadas: 1, errores: [] });
    const l = (await c.pedir(Ge, 'GET', '/api/herramientas')).json().filas;
    expect(l.find((x) => x.codigo === 'HER-0002')).toMatchObject({ nombre: 'Pinza amperimétrica', valor: 180000, fechaCompra: '2025-03-15' });
    guardar(pdfOk(await c.pedir(J, 'GET', '/api/herramientas/etiquetas/pdf')), 'etiquetas-herramientas');
    guardar(pdfOk(await c.pedir(J, 'GET', '/api/herramientas/lista/pdf')), 'lista-herramientas');
  });
  it('permisos nuevos en la matriz y en los roles iniciales', async () => {
    const roles = (await c.pedir(G, 'GET', '/api/roles')).json();
    expect(roles.find((r) => r.codigo === 'operador').permisos).toEqual(expect.arrayContaining(['herramientas.ver', 'herramientas.prestar']));
    expect(roles.find((r) => r.codigo === 'operador').permisos).not.toContain('herramientas.editar');
  });
});

describe('hoja de vida por habitación y lista de pendientes (12.5, 12.6)', () => {
  it('una habitación: resumen, activos, daños abiertos e historial; varias: un PDF con índice', async () => {
    const [h] = (await c.pedir(Ge, 'GET', `/api/ubicaciones/hojas?ids=${h101.id}`)).json();
    expect(h).toMatchObject({ titulo: 'Habitación 101', unidad: 'Motel Aladdin', resumen: { activos: 1, danos12: 1 } });
    expect(h.activos[0]).toMatchObject({ codigo: 'ALD-AA-0001', anio: '2025', proximoMantenimiento: expect.any(String) });
    expect(h.historial.map((x) => x.tipo)).toEqual(expect.arrayContaining(['Daño', 'Mantenimiento']));
    // Recepción no ve plata
    expect((await c.pedir(R, 'GET', `/api/ubicaciones/hojas?ids=${h101.id}`)).json()[0].resumen.costoAnio).toBeNull();
    guardar(pdfOk(await c.pedir(Ge, 'GET', `/api/ubicaciones/hojas/pdf?ids=${h101.id}`)), 'hoja-habitacion');
    const r = pdfOk(await c.pedir(Ge, 'GET', `/api/ubicaciones/hojas/pdf?ids=${h101.id},${h102.id}`));
    expect(r.headers['content-disposition']).toMatch(/Hojas de vida 2 ubicaciones\.pdf/);
    guardar(r, 'hojas-habitaciones');
  });
  it('lista de pendientes con encabezado estándar y QR de verificación', async () => {
    guardar(pdfOk(await c.pedir(J, 'GET', '/api/reportes/pdf?estado=todos')), 'lista-pendientes');
    const { rows: [d] } = await app.db.query(`select id from documentos_generados where tipo = 'pendientes' order by id desc limit 1`);
    const { claveVerificacion, firmar } = await import('../src/formatos.js');
    const v = (await app.inject({ method: 'GET', url: `/api/publico/verificar/d/${d.id}/${firmar(await claveVerificacion(app.db), 'd', d.id)}`, headers: H })).json();
    expect(v).toMatchObject({ valido: true, tipo: expect.stringMatching(/^Lista de pendientes/), empresa: 'Operaciones Demo S.A.S.' });
  });
  it('cronograma anual con el estándar', async () => {
    guardar(pdfOk(await c.pedir(J, 'GET', `/api/cronograma/pdf?unidad=${ald.id}`)), 'cronograma');
  });
});

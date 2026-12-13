// Sección 7 del documento de mejoras: WhatsApp, venta perdida, costos con mano de obra y repuestos, certificaciones por vencer,
// chequeo programado, turnos de Alfil y comparación entre moteles. Datos de prueba ficticios.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { iniciar, cliente, URL } from './ayuda.js';
import { crearApp } from '../src/app.js';
import { telefonoWhatsapp, cruzarTurnos, ordenarPorTurno, textoTurno, normalizarNombre } from '../src/logic/mejoras.js';
import { crearCanalWhatsapp } from '../src/whatsapp.js';
import { crearClienteAlfil } from '../src/alfil.js';
import { calcularIndicadores } from '../src/logic/indicadores.js';
import { hoyBogota, sumarDias } from '../src/logic/fechas.js';

describe('lógica de la sección 7', () => {
  it('normaliza celulares para WhatsApp', () => {
    expect(telefonoWhatsapp('300 123 4567')).toBe('573001234567');
    expect(telefonoWhatsapp('+57 300-123-4567')).toBe('573001234567');
    expect(telefonoWhatsapp('+1 305 555 0100')).toBe('13055550100');
    expect(telefonoWhatsapp('6012345678')).toBeNull();
    expect(telefonoWhatsapp('123')).toBeNull();
  });
  it('cruza usuarios con turnos de Alfil por cédula o por nombre y los pone primero', () => {
    const usuarios = [{ id: 1, nombre: 'Persona Uno', cedula: '1001' }, { id: 2, nombre: 'José Ñandú Pérez', cedula: null }, { id: 3, nombre: 'Persona Tres', cedula: '1003' }];
    const turnos = [{ cedula: '1.001', nombre: 'Otro nombre', turno: 'Mañana', inicio: '06:00', fin: '14:00' }, { cedula: '999', nombre: 'jose ñandu  perez', turno: 'Noche' }];
    const m = cruzarTurnos(usuarios, turnos);
    expect([...m.keys()].sort()).toEqual([1, 2]);
    expect(normalizarNombre('  JOSÉ  Ñandú-Pérez ')).toBe('jose nandu perez');
    expect(textoTurno(m.get(1))).toBe('De turno · Mañana 6:00–14:00');
    const l = ordenarPorTurno(usuarios.map((u) => ({ ...u, enTurno: m.has(u.id) })).reverse());
    expect(l.map((x) => x.id)).toEqual([2, 1, 3]);
  });
  it('venta perdida, costos del cronograma y comparación entre moteles', () => {
    const ahora = Date.parse('2027-03-10T17:00:00Z');
    const r = (o) => ({ estado: 'verificado', creado: '2027-03-02T15:00:00Z', terminadoEn: '2027-03-03T15:00:00Z', verificadoEn: '2027-03-03T16:00:00Z', horasObjetivo: 24, vecesReabierto: 0, costo: 0, ...o });
    const i = calcularIndicadores({
      desde: '2027-03-01', hasta: '2027-03-10', ahora, conTarifas: true,
      unidades: [{ id: 1, nombre: 'Uno' }, { id: 2, nombre: 'Dos' }], activos: { 7: 'UNO-AA-0001 · Aire' },
      reportes: [r({ id: 1, unidadId: 1, unidad: 'Uno', ubicacionId: 10, ubicacion: '101', categoriaId: 1, categoria: 'Aire', costo: 50000, equipoId: 7 }),
        r({ id: 2, unidadId: 2, unidad: 'Dos', ubicacionId: 20, ubicacion: '201', categoriaId: 1, categoria: 'Aire', terminadoEn: '2027-03-06T15:00:00Z' })],
      bloqueos: [{ ubicacionId: 10, ubicacion: '101', unidadId: 1, unidad: 'Uno', desde: '2027-03-02T15:00:00Z', hasta: '2027-03-02T18:00:00Z', tarifa: 20000 },
        { ubicacionId: 20, ubicacion: '201', unidadId: 2, unidad: 'Dos', desde: '2027-03-02T15:00:00Z', hasta: '2027-03-02T16:00:00Z', tarifa: 0 }],
      costosCronograma: [{ fecha: '2027-03-05T15:00:00Z', costo: 15000, unidadId: 1, unidad: 'Uno', ubicacionId: 10, ubicacion: '101', equipoId: 7, activo: 'UNO-AA-0001 · Aire' }],
    });
    expect(i.fueraServicio).toMatchObject({ ventaPerdida: 60000, habitacionesSinTarifa: 1 });
    expect(i.costos).toMatchObject({ total: 65000, danos: 50000, cronograma: 15000 });
    expect(i.costos.porActivo[0]).toMatchObject({ nombre: 'UNO-AA-0001 · Aire', total: 65000, n: 2 });
    expect(i.costos.porMes).toEqual([expect.objectContaining({ clave: '2027-03', total: 65000 })]);
    const [uno, dos] = i.comparativo;
    expect(uno).toMatchObject({ unidad: 'Uno', cumplimiento: 100, horasFueraServicio: 3, ventaPerdida: 60000, costo: 65000 });
    expect(dos).toMatchObject({ unidad: 'Dos', cumplimiento: 0, ventaPerdida: 0 });
    // Sin permiso de tarifas no hay venta perdida
    expect(calcularIndicadores({ desde: '2027-03-01', hasta: '2027-03-10', ahora, reportes: [], bloqueos: [] }).fueraServicio.ventaPerdida).toBeNull();
  });
});

describe('canal de WhatsApp', () => {
  it('envía la plantilla solo a quien aceptó y solo avisos importantes', async () => {
    const enviar = vi.fn(async () => ({ ok: true }));
    const db = { query: vi.fn(async (_sql, [id]) => ({ rows: id === 1 ? [{ telefono: '573001234567' }] : [] })) };
    const canal = crearCanalWhatsapp({ db, token: 't', telefonoId: '123', urlBase: 'https://logbook.ejemplo', enviar });
    await canal({ usuarioId: 1, tipo: 'asignado', titulo: 'Le asignaron ALD-0001', texto: 'Aire no enfría', url: '/pendiente/1' });
    await canal({ usuarioId: 1, tipo: 'comentario', titulo: 'x', texto: 'y', url: '/' });
    await canal({ usuarioId: 2, tipo: 'asignado', titulo: 'x', texto: 'y', url: '/' });
    expect(enviar).toHaveBeenCalledTimes(1);
    const [url, op] = enviar.mock.calls[0];
    expect(url).toBe('https://graph.facebook.com/v21.0/123/messages');
    const cuerpo = JSON.parse(op.body);
    expect(cuerpo).toMatchObject({ to: '573001234567', type: 'template', template: { name: 'aviso_logbook' } });
    expect(cuerpo.template.components[0].parameters.map((p) => p.text)).toEqual(['Le asignaron ALD-0001', 'Aire no enfría', 'https://logbook.ejemplo/pendiente/1']);
    expect(crearCanalWhatsapp({ db, token: '', telefonoId: '' })).toBeNull();
  });
});

let app, c, G, J, O, ald, hab, cats;
const turnosAlfil = vi.fn(async () => ({ ok: true, json: async () => ({ turnos: [{ cedula: '10000002', nombre: 'Otro', turno: 'Mañana', inicio: '06:00', fin: '14:00' }] }) }));
beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Uno', sigla: 'UNO' })).json();
  await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Dos', sigla: 'DOS' });
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['101', '102'] });
  const cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  cats = Object.fromEntries(cat.categorias.map((x) => [x.nombre, x.id]));
  hab = cat.ubicaciones.find((u) => u.unidadId === ald.id && u.nombre === '101');
  J = await c.crearUsuario(G, { usuario: 'jefe.m', nombre: 'Jefe M', rol: 'jefe', todas: true });
  O = await c.crearUsuario(G, { usuario: 'tecnico.m', nombre: 'Técnico M', rol: 'operador', unidades: [ald.id], cedula: '10000002' });
});
afterAll(async () => { await app?.close(); });

describe('costos, repuestos y venta perdida', () => {
  let rep, filtro;
  it('repuestos: crear, descontar al cerrar un daño (bodega de la unidad), devolver al editar y avisar al llegar al mínimo', async () => {
    expect((await c.pedir(O, 'POST', '/api/repuestos', { nombre: 'Filtro' })).statusCode).toBe(403);
    const cr = await c.pedir(J, 'POST', '/api/repuestos', { nombre: 'Filtro 12x24', unidadMedida: 'und', existencia: 10, unidadId: ald.id, minimo: 3, valorUnitario: 8000, categoria: 'Aires' });
    expect(cr.statusCode, cr.body).toBe(200);
    filtro = cr.json();
    expect(filtro.codigo).toMatch(/^REP-\d{4}$/);
    rep = (await c.pedir(J, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cats['Aire acondicionado'], titulo: 'Aire no enfría', prioridad: 'urgente', fotos: [await c.foto(J)], fueraDeServicio: true })).json();
    expect((await c.pedir(J, 'POST', `/api/reportes/${rep.id}/asignar`, { responsableId: O.id })).statusCode).toBe(200);
    // No alcanza: no se descuenta nada
    const mucho = await c.pedir(O, 'POST', `/api/reportes/${rep.id}/terminar`, { nota: 'x', fotos: [await c.foto(O)], materiales: [{ descripcion: 'Filtro', cantidad: 11, repuestoId: filtro.id }] });
    expect(mucho.statusCode).toBe(400);
    expect(mucho.json().error).toMatch(/Solo hay 10 und/);
    const t = await c.pedir(O, 'POST', `/api/reportes/${rep.id}/terminar`, { nota: 'Cambio de filtros', fotos: [await c.foto(O)],
      materiales: [{ descripcion: 'Filtro 12x24', cantidad: 8, valorUnitario: 1, repuestoId: filtro.id }, { descripcion: 'Cinta aislante (comprada aparte)', cantidad: 1, valorUnitario: 4000 }], costoManoObra: 20000 });
    expect(t.statusCode, t.body).toBe(200);
    // El repuesto va a costo promedio (no al valor que se escriba); lo comprado aparte, con su valor
    expect(t.json()).toMatchObject({ costo: 88000, costoManoObra: 20000 });
    let l = (await c.pedir(O, 'GET', '/api/repuestos')).json();
    expect(l.find((x) => x.id === filtro.id).existencias[ald.id]).toEqual({ cantidad: 2, reservada: 0 });
    expect((await app.inventario.avisos()).repuestos).toBe(1);
    expect((await app.inventario.avisos()).repuestos).toBe(0);
    // Editar los materiales devuelve la diferencia
    expect((await c.pedir(J, 'PUT', `/api/reportes/${rep.id}/costos`, { materiales: [{ descripcion: 'Filtro 12x24', cantidad: 5, valorUnitario: 8000, repuestoId: filtro.id }] })).statusCode).toBe(200);
    l = (await c.pedir(J, 'GET', '/api/repuestos')).json();
    expect(l.find((x) => x.id === filtro.id).existencia).toBe(5);
    const k = (await c.pedir(J, 'GET', `/api/repuestos/${filtro.id}/kardex?unidad=${ald.id}`)).json();
    expect(k.filas.map((m) => [m.tipo, m.entrada, m.salida, m.saldo])).toEqual([['reverso', 3, 0, 5], ['salida', 0, 8, 2], ['inicial', 10, 0, 10]]);
    expect(k.filas[1].detalle).toMatch(/Pendiente UNO-0001/);
    // Entrada por compra (costo promedio ponderado) y ajuste por conteo con motivo
    expect((await c.pedir(J, 'POST', `/api/repuestos/${filtro.id}/movimientos`, { tipo: 'entrada', unidadId: ald.id, cantidad: 5, costoUnitario: 10000, factura: 'FV-1' })).json().saldo).toBe(10);
    l = (await c.pedir(J, 'GET', '/api/repuestos')).json();
    expect(l.find((x) => x.id === filtro.id).valorUnitario).toBe(9000);
    expect((await c.pedir(J, 'POST', `/api/repuestos/${filtro.id}/movimientos`, { tipo: 'ajuste', unidadId: ald.id, conteo: 9 })).statusCode).toBe(400); // sin motivo
    expect((await c.pedir(J, 'POST', `/api/repuestos/${filtro.id}/movimientos`, { tipo: 'ajuste', unidadId: ald.id, conteo: 9, motivo: 'Conteo mensual' })).json().saldo).toBe(9);
  });
  it('tarifas solo para la administración; el informe calcula la venta perdida y compara moteles', async () => {
    expect((await c.pedir(J, 'GET', '/api/tarifas')).statusCode).toBe(403);
    expect((await c.pedir(G, 'PUT', '/api/tarifas', { unidades: [{ id: ald.id, tarifaHora: 10000 }], ubicaciones: [{ id: hab.id, tarifaHora: 30000 }] })).statusCode).toBe(200);
    expect((await c.pedir(G, 'GET', '/api/tarifas')).json().ubicaciones).toEqual([{ id: hab.id, tarifaHora: 30000 }]);
    await app.db.query(`update bloqueos set desde = now() - interval '2 hours', hasta = now() where reporte_id = $1`, [rep.id]);
    const i = (await c.pedir(G, 'GET', '/api/informes')).json();
    expect(i.fueraServicio.ventaPerdida).toBeGreaterThanOrEqual(59000);
    expect(i.fueraServicio.ventaPerdida).toBeLessThanOrEqual(61000);
    expect(i.comparativo.map((x) => x.unidad)).toEqual(['Motel Dos', 'Motel Uno']);
    expect(i.costos.porActivo).toEqual([]);
    expect((await c.pedir(J, 'GET', '/api/informes')).json().fueraServicio.ventaPerdida).toBeGreaterThan(0); // el jefe la ve (9.3: V)
    // HSEQ ve informes operativos pero no plata
    const H = await c.crearUsuario(G, { usuario: 'hseq.m', nombre: 'HSEQ M', rol: 'hseq' });
    const ij = (await c.pedir(H, 'GET', '/api/informes')).json();
    expect(ij.fueraServicio.ventaPerdida).toBeNull();
    expect(ij.costos).toBeNull();
    expect(ij.comparativo.every((x) => x.ventaPerdida === null && x.costo === null)).toBe(true);
  });
});

describe('avisos diarios', () => {
  it('certificación de proveedor por vencer: avisa una vez a gerencia y jefe', async () => {
    const vence = sumarDias(hoyBogota(), 10);
    expect((await c.pedir(J, 'POST', '/api/proveedores', { nombre: 'Extintores Prueba', certificacion: 'Recarga NTC', certificacionVence: vence })).statusCode).toBe(200);
    await c.pedir(J, 'POST', '/api/proveedores', { nombre: 'Lejana Prueba', certificacion: 'X', certificacionVence: sumarDias(hoyBogota(), 90) });
    expect(await app.mejoras.avisarCertificaciones()).toBe(1);
    expect(await app.mejoras.avisarCertificaciones()).toBe(0);
    // 12.9: no es un aviso operativo; llega al celular (push y WhatsApp) pero no a la lista de Avisos
    const { rows } = await app.db.query(`select count(*)::int as n from notificaciones where tipo = 'certificacion'`);
    expect(rows[0].n).toBe(0);
  });
  it('chequeo programado: lista las habitaciones atrasadas y avisa una vez al día', async () => {
    expect((await c.pedir(O, 'GET', `/api/chequeos/pendientes?unidad=${ald.id}`)).json()).toEqual({ dias: 0, filas: [] });
    expect((await c.pedir(G, 'PUT', '/api/ajustes', { chequeoCadaDias: 7 })).statusCode).toBe(200);
    const items = (await c.pedir(J, 'GET', '/api/chequeo/items')).json().filter((x) => x.activo && x.clase !== 'area');
    expect((await c.pedir(O, 'POST', '/api/chequeos', { ubicacionId: hab.id, resultados: items.map((x) => ({ itemId: x.id, estado: 'bien' })) })).statusCode).toBe(200);
    const p = (await c.pedir(O, 'GET', `/api/chequeos/pendientes?unidad=${ald.id}`)).json();
    expect(p.dias).toBe(7);
    expect(p.filas.map((f) => f.ubicacion)).toEqual(['102']);
    expect(await app.mejoras.avisarChequeos()).toBe(1);
    expect(await app.mejoras.avisarChequeos()).toBe(0);
  });
});

describe('WhatsApp y Alfil en la cuenta', () => {
  it('cada persona activa sus avisos con su celular; las cuentas compartidas no', async () => {
    expect((await c.pedir(O, 'PUT', '/api/auth/whatsapp', { telefono: '12', avisos: true })).statusCode).toBe(400);
    expect((await c.pedir(O, 'PUT', '/api/auth/whatsapp', { telefono: null, avisos: true })).statusCode).toBe(400);
    expect((await c.pedir(O, 'PUT', '/api/auth/whatsapp', { telefono: '300 123 4567', avisos: true })).json()).toEqual({ telefono: '573001234567', avisosWhatsapp: true });
    expect((await c.pedir(O, 'GET', '/api/auth/yo')).json().usuario).toMatchObject({ telefono: '573001234567', avisosWhatsapp: true });
    expect((await c.pedir(O, 'GET', '/api/integraciones')).json()).toEqual({ whatsapp: false, alfil: false });
  });
  it('cliente de Alfil: guarda en caché, y si Alfil no responde no bloquea', async () => {
    const a = crearClienteAlfil({ url: 'https://alfil.ejemplo/', token: 'x', pedir: turnosAlfil });
    expect((await a.turnos('2027-01-05'))[0].cedula).toBe('10000002');
    await a.turnos('2027-01-05');
    expect(turnosAlfil).toHaveBeenCalledTimes(1);
    expect(turnosAlfil.mock.calls[0][0]).toBe('https://alfil.ejemplo/api/publico/integracion/turnos?fecha=2027-01-05');
    const caido = crearClienteAlfil({ url: 'https://alfil.ejemplo', token: 'x', pedir: async () => { throw new Error('sin red'); } });
    expect(await caido.turnos('2027-01-05')).toBeNull();
    expect(crearClienteAlfil({ url: 'https://alfil.ejemplo', token: '' })).toBeNull();
  });
  it('al asignar, el operador que está de turno en Alfil sale primero', async () => {
    const otro = await c.crearUsuario(G, { usuario: 'aaa.m', nombre: 'Aaa Primero', rol: 'operador', unidades: [ald.id] });
    const con = await crearApp({ databaseUrl: URL, logger: false, dirFotos: '/tmp', tareas: false, push: false, alfil: { url: 'https://alfil.ejemplo', token: 'x', pedir: turnosAlfil } });
    try {
      const l = (await con.inject({ method: 'GET', url: `/api/responsables?unidad=${ald.id}`, headers: { cookie: J.cookie } })).json();
      expect(l[0]).toMatchObject({ id: O.id, enTurno: true, turno: 'De turno · Mañana 6:00–14:00' });
      expect(l.find((x) => x.id === otro.id).enTurno).toBe(false);
      expect((await con.inject({ method: 'GET', url: '/api/integraciones', headers: { cookie: J.cookie } })).json().alfil).toBe(true);
    } finally { await con.close(); }
  });
});

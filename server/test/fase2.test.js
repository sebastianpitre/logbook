// Solicitud 30/12/2026, fase 2: espera por repuesto, avisos, cronograma en lista, buscador y enlaces. Datos ficticios.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { iniciar, cliente } from './ayuda.js';
import { migrar } from '../src/db.js';
import { accionPrincipal } from '../src/logic/flujo.js';
import { calcularIndicadores, pendientesDe } from '../src/logic/indicadores.js';
import { grupoLista, resumenLista } from '../src/logic/cronograma.js';
import { hoyBogota, sumarDias } from '../src/logic/fechas.js';

describe('lógica', () => {
  it('una sola acción principal por estado', () => {
    const p = (estado, a) => accionPrincipal({ estado }, a);
    expect(p('reportado', ['asignar', 'tomar', 'iniciar'])).toBe('iniciar');
    expect(p('en_proceso', ['asignar', 'esperar', 'terminar'])).toBe('terminar');
    expect(p('en_espera', ['reanudar', 'terminar'])).toBe('reanudar');
    expect(p('terminado', ['verificar', 'reabrir'])).toBe('verificar');
    expect(p('reportado', ['asignar', 'prioridad'])).toBe('asignar');
    expect(p('verificado', [])).toBe(null);
  });
  it('la lista del cronograma cruza el año', () => {
    const hoy = '2026-12-30'; // miércoles
    const t = (fecha, estadoVisible = 'programada', total = 1) => ({ fecha, estadoVisible, total, marcados: 0 });
    const l = [t('2026-12-01', 'vencida'), t('2026-12-31'), t('2027-01-15', 'programada', 33), t('2027-03-01')];
    expect(l.map((x) => grupoLista(x, hoy))).toEqual(['vencidas', 'semana', 'despues', 'despues']);
    expect(grupoLista(t('2027-01-03'), hoy)).toBe('semana');
    expect(resumenLista(l, hoy)).toEqual({ vencidas: 1, delMes: 1, proxima: '2026-12-31', proximos: 2, activosProximos: 34 });
  });
  it('cada número del informe es la cantidad de su lista', () => {
    const hoy = hoyBogota(), desde = sumarDias(hoy, -29), dia = (n) => new Date(Date.now() - n * 864e5).toISOString();
    const base = { unidadId: 1, unidad: 'A', ubicacionId: 1, ubicacion: '1', categoriaId: 1, categoria: 'Aire', prioridad: 'normal', horasObjetivo: 12, segundosEspera: 0, vecesReabierto: 0, costo: 0 };
    const reportes = [
      { ...base, id: 1, estado: 'reportado', creado: dia(5) },
      { ...base, id: 2, estado: 'en_proceso', creado: dia(0.1), prioridad: 'urgente', categoriaId: 2 },
      { ...base, id: 3, estado: 'terminado', creado: dia(3), terminadoEn: dia(2), responsableId: 7, vecesReabierto: 1 },
      { ...base, id: 4, estado: 'verificado', creado: dia(9), terminadoEn: dia(8.9), verificadoEn: dia(8), responsableId: 7, verificacionAuto: true, usoRepuestos: true, costo: 5 },
      { ...base, id: 5, estado: 'anulado', creado: dia(1) }];
    const i = calcularIndicadores({ reportes, prioridades: [{ codigo: 'normal', nombre: 'Normal', orden: 1 }], desde, hasta: hoy });
    const n = (grupo, clave) => pendientesDe({ reportes, desde, hasta: hoy, grupo, clave }).length;
    expect([n('abiertos'), n('porVerificar'), n('vencidos'), n('reportados'), n('cerrados')]).toEqual([i.resumen.abiertos, i.resumen.porVerificar, i.resumen.vencidos, i.resumen.reportados, i.resumen.cerrados]);
    for (const x of i.abiertosPor.estado) expect(n('estado', x.clave)).toBe(x.n);
    for (const x of i.abiertosPor.categoria) expect(n('categoria', x.clave)).toBe(x.n);
    for (const x of i.antiguedad) expect(n('antiguedad', x.clave)).toBe(x.n);
    for (const x of i.categorias) expect(n('categoriaReportados', x.clave)).toBe(x.n);
    for (const x of i.serie) expect([n('serieReportados', x.clave), n('serieCerrados', x.clave)]).toEqual([x.reportados, x.cerrados]);
    expect(n('operador', 7)).toBe(i.operadores[0].cerrados);
    expect([n('reabiertos'), n('autoCerrados'), n('sinRepuestos'), n('conRepuestos')]).toEqual([i.retrabajo.reabiertos, i.cierreAutomatico.n, i.repuestos.sinRegistrar, i.repuestos.si]);
    expect(pendientesDe({ reportes, desde, hasta: hoy, grupo: 'constructor' })).toBe(null);
  });
});

let app, c, G, J, O, O2, R, A, hol, ald, h29, h14, aldH, cat, catalogo;
const accion = (s, id, a, b = {}) => c.pedir(s, 'POST', `/api/reportes/${id}/${a}`, b);
const reportar = async (s, d = {}) => {
  const r = await c.pedir(s, 'POST', '/api/reportes', { ubicacionId: h29.id, categoriaId: cat, titulo: 'Fuga en el lavamanos', prioridad: 'normal', fotos: [await c.foto(s)], ...d });
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
};
const ver = async (s, id) => (await c.pedir(s, 'GET', `/api/reportes/${id}`)).json();
const avisos = async (s, q = '') => (await c.pedir(s, 'GET', `/api/notificaciones${q}`)).json();
const manana = () => sumarDias(hoyBogota(), 1);

beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Hollywood', sigla: 'HOL' })).json();
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Aladdin', sigla: 'ALD' })).json();
  const ub = async (unidadId, nombre) => (await c.pedir(G, 'POST', '/api/ubicaciones', { unidadId, clase: 'habitacion', nombre })).json();
  h29 = await ub(hol.id, '29'); h14 = await ub(hol.id, '14'); aldH = await ub(ald.id, '29');
  catalogo = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  cat = catalogo.categorias[1].id;
  J = await c.crearUsuario(G, { usuario: 'jefe.f', nombre: 'Jefe Prueba', rol: 'jefe', unidades: [hol.id, ald.id] });
  O = await c.crearUsuario(G, { usuario: 'tec.f', nombre: 'Técnico Prueba', rol: 'operador', unidades: [hol.id, ald.id] });
  O2 = await c.crearUsuario(G, { usuario: 'tec.a', nombre: 'Técnico Aladdin', rol: 'operador', unidades: [ald.id] });
  R = await c.crearUsuario(G, { usuario: 'rec.f', nombre: 'Recepción Hollywood', rol: 'recepcion', unidades: [hol.id], compartido: true });
  A = await c.crearUsuario(G, { usuario: 'adm.f', nombre: 'Administrador Hollywood', rol: 'admin', unidades: [hol.id] });
});
afterAll(async () => { await app?.close(); });

describe('§5.6 en espera por repuesto', () => {
  it('escrito a mano: crea la fila en la lista de compras y al llegar vuelve solo a «Para hacer»', async () => {
    const r = await reportar(R, { nombreReportante: 'Ana' });
    await accion(O, r.id, 'iniciar');
    expect((await accion(O, r.id, 'esperar', { repuesto: { cantidad: 1 }, compromiso: manana() })).json().error).toMatch(/repuesto/);
    const e = await accion(O, r.id, 'esperar', { repuesto: { descripcion: 'Sifón de 1 1/4', cantidad: 2 }, compromiso: manana() });
    expect(e.json()).toMatchObject({ estado: 'en_espera', esperaMotivo: 'Repuesto: Sifón de 1 1/4' });
    const l = (await c.pedir(J, 'GET', '/api/compras')).json();
    expect(l[0]).toMatchObject({ reporteId: r.id, descripcion: 'Sifón de 1 1/4', cantidad: 2, sigla: 'HOL', estado: 'pedida' });
    expect((await ver(O, r.id)).compras[0].descripcion).toBe('Sifón de 1 1/4');
    // Otro motel no lo ve ni lo cierra; quien no registra entradas, tampoco
    expect((await c.pedir(R, 'POST', `/api/compras/${l[0].id}/llego`)).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', `/api/compras/${l[0].id}/llego`)).json()).toEqual({ ok: true, volvio: r.id });
    const d = await ver(O, r.id);
    expect(d.estado).toBe('asignado');
    expect(d.historial.at(-1).comentario).toMatch(/Llegó el repuesto/);
    expect((await avisos(O)).filas.find((x) => x.reporteId === r.id).texto).toMatch(/Llegó el repuesto/);
    expect((await c.pedir(J, 'POST', `/api/compras/${l[0].id}/llego`)).statusCode).toBe(400);
    expect((await c.pedir(J, 'GET', '/api/compras')).json()).toEqual([]);
  });
  it('del inventario: la entrada a la bodega del mismo motel lo devuelve y lo aparta', async () => {
    const p = (await c.pedir(J, 'POST', '/api/repuestos', { nombre: 'Grifería lavamanos', unidadMedida: 'unidad' })).json();
    const r = await reportar(J);
    await accion(O, r.id, 'tomar');
    expect((await accion(O, r.id, 'esperar', { repuesto: { repuestoId: p.id, cantidad: 2 }, compromiso: manana() })).statusCode).toBe(200);
    const entra = (unidadId, cantidad) => c.pedir(J, 'POST', `/api/repuestos/${p.id}/movimientos`, { tipo: 'entrada', unidadId, cantidad, costoUnitario: 1000 });
    expect((await entra(ald.id, 5)).json().vuelven).toBe(0);
    expect((await entra(hol.id, 1)).json().vuelven).toBe(0); // no alcanza
    expect((await ver(O, r.id)).estado).toBe('en_espera');
    expect((await entra(hol.id, 2)).json().vuelven).toBe(1);
    expect((await ver(O, r.id)).estado).toBe('asignado');
    const res = (await c.pedir(J, 'GET', `/api/repuestos/reservas?reporte=${r.id}`)).json();
    expect(res[0]).toMatchObject({ repuestoId: p.id, cantidad: 2 });
    // Y al terminarlo se usa lo apartado
    const t = await accion(O, r.id, 'terminar', { nota: 'Cambiada', fotos: [await c.foto(O)], materiales: [{ descripcion: 'x', repuestoId: p.id, cantidad: 2, valorUnitario: 0 }] });
    expect(t.statusCode, t.body).toBe(200);
    expect((await c.pedir(J, 'GET', '/api/repuestos/compras/pdf')).statusCode).toBe(200);
  });
  it('se termina directo desde En espera y el pedido sale de la lista', async () => {
    const r = await reportar(J);
    await accion(O, r.id, 'iniciar');
    await accion(O, r.id, 'esperar', { repuesto: { descripcion: 'Empaque', cantidad: 1 }, compromiso: manana() });
    const t = await accion(O, r.id, 'terminar', { nota: 'Se arregló con uno que había', fotos: [await c.foto(O)] });
    expect(t.json(), t.body).toMatchObject({ estado: 'terminado', esperaDesde: null });
    expect((await ver(J, r.id)).compras[0].estado).toBe('cancelada');
  });
  it('fecha de compromiso vencida: le avisa al Administrador del motel y a quien compra', async () => {
    const r = await reportar(J);
    await accion(O, r.id, 'iniciar');
    await accion(O, r.id, 'esperar', { repuesto: { descripcion: 'Válvula', cantidad: 1 }, compromiso: hoyBogota() });
    await app.db.query(`update reportes set espera_compromiso = current_date - 3 where id = $1`, [r.id]);
    await app.tareas.ejecutar();
    for (const s of [A, J, O]) expect((await avisos(s)).filas.some((x) => x.reporteId === r.id && x.tipo === 'compromiso')).toBe(true);
    expect((await avisos(O2)).filas.length).toBe(0);
  });
});

describe('§9 avisos y cronograma', () => {
  it('vencido y sin responsable es un solo aviso; al resolverse pasa al historial', async () => {
    const r = await reportar(R, { nombreReportante: 'Ana', ubicacionId: h14.id });
    await app.db.query(`update reportes set creado = now() - interval '20 days' where id = $1`, [r.id]);
    await app.tareas.ejecutar(); await app.tareas.ejecutar();
    const de = async (q) => (await avisos(J, q)).filas.filter((x) => x.reporteId === r.id);
    const l = await de('?vista=activas');
    expect(l.map((x) => x.tipo)).toEqual(['sin_asignar']);
    expect(l[0].texto).toMatch(/Vencido y sin responsable hace 20 días/);
    await accion(O, r.id, 'tomar');
    expect(await de('?vista=activas')).toEqual([]);
    expect((await de('?vista=historial')).length).toBe(1);
    expect((await c.pedir(O, 'GET', '/api/insignia')).json().n).toBeGreaterThan(0);
  });
  it('lista del cronograma por motel, con resumen y la opción Todas', async () => {
    const aa = catalogo.clasesActivo.find((x) => x.sigla === 'AA').id;
    for (const [u, ub] of [[hol, h29], [ald, aldH]]) {
      expect((await c.pedir(G, 'POST', '/api/activos', { unidadId: u.id, ubicacionId: ub.id, claseId: aa, nombre: 'Aire' })).statusCode).toBe(200);
      const p = await c.pedir(G, 'POST', '/api/planes', { unidadId: u.id, nombre: 'Mantenimiento de aires', frecuencia: 'mensual', inicio: sumarDias(hoyBogota(), 16), claseId: aa, alcance: 'todos', responsableTipo: 'interno', responsableId: O.id });
      expect(p.statusCode, p.body).toBe(200);
    }
    const l = (await c.pedir(J, 'GET', '/api/cronograma/lista')).json();
    expect(l.unidades.map((x) => [x.nombre, x.proximos, x.proxima])).toEqual([['Aladdin', 1, sumarDias(hoyBogota(), 16)], ['Hollywood', 1, sumarDias(hoyBogota(), 16)]]);
    const uno = (await c.pedir(J, 'GET', `/api/cronograma/lista?unidad=${hol.id}`)).json();
    expect(uno.tareas.every((t) => t.unidadId === hol.id && t.grupo)).toBe(true);
    expect((await c.pedir(A, 'GET', `/api/cronograma/lista?unidad=${ald.id}`)).statusCode).toBe(403);
    // §10 La habitación y el activo dicen su próximo mantenimiento
    const hab = (await c.pedir(J, 'GET', `/api/ubicaciones/${h29.id}/historial`)).json();
    expect(hab.proximos[0]).toMatchObject({ fecha: sumarDias(hoyBogota(), 16), activos: 1 });
    const act = (await c.pedir(J, 'GET', `/api/activos/${hab.equipos[0].id}`)).json();
    expect(act.proximo).toMatchObject({ tipo: 'cronograma', plan: 'Mantenimiento de aires' });
  });
});

describe('§10 enlaces y buscador', () => {
  it('«hol 29» encuentra la habitación 29 de Hollywood y cada quien solo ve su motel', async () => {
    const b = async (s, q) => (await c.pedir(s, 'GET', `/api/buscar?q=${encodeURIComponent(q)}`)).json();
    const r = await b(J, 'hol 29');
    expect(r.lugares.map((x) => x.id)).toEqual([h29.id]);
    expect(r.pendientes.every((x) => x.unidadId === hol.id)).toBe(true);
    expect((await b(J, '29')).lugares.length).toBe(2);
    expect((await b(O2, '29')).lugares.map((x) => x.id)).toEqual([aldH.id]);
    expect((await b(O2, 'fuga')).pendientes).toEqual([]);
    expect((await b(J, 'griferia')).repuestos[0].nombre).toBe('Grifería lavamanos');
    expect((await b(J, 'tecnico')).personas.length).toBe(2);
    expect((await b(R, 'griferia')).repuestos).toEqual([]);
    expect(await b(J, '  ')).toEqual({ lugares: [], pendientes: [], activos: [], repuestos: [], personas: [] });
  });
  it('volvió a fallar: queda unido al anterior; el activo se puede elegir después', async () => {
    const r = await reportar(J, { titulo: 'No enfría' });
    await accion(O, r.id, 'iniciar');
    const activo = (await c.pedir(J, 'GET', `/api/activos?ubicacion=${h29.id}`)).json()[0];
    expect((await c.pedir(O2, 'PUT', `/api/reportes/${r.id}/activo`, { equipoId: activo.id })).statusCode).toBe(403);
    expect((await c.pedir(O, 'PUT', `/api/reportes/${r.id}/activo`, { equipoId: activo.id })).json().equipoId).toBe(activo.id);
    await accion(O, r.id, 'terminar', { nota: 'Listo', fotos: [await c.foto(O)] });
    await accion(A, r.id, 'verificar');
    const mal = await c.pedir(J, 'POST', '/api/reportes', { ubicacionId: h14.id, categoriaId: cat, titulo: 'No enfría', prioridad: 'normal', fotos: [await c.foto(J)], repiteId: r.id });
    expect(mal.statusCode).toBe(400);
    const n = await reportar(J, { titulo: 'No enfría', equipoId: activo.id, repiteId: r.id });
    const d = await ver(J, n.id);
    expect(d.repiteA).toMatchObject({ id: r.id, codigo: r.codigo });
    expect(d.fallasActivo.map((x) => x.id)).toEqual([r.id]);
    expect(d.otrosAbiertos.length).toBeGreaterThan(0);
    expect((await ver(J, r.id)).repetidoEn[0].id).toBe(n.id);
  });
  it('la lista de un número del informe respeta los permisos', async () => {
    const i = (await c.pedir(J, 'GET', '/api/informes')).json();
    const l = (await c.pedir(J, 'GET', '/api/informes/lista?grupo=abiertos')).json();
    expect(l.total).toBe(i.resumen.abiertos);
    expect((await c.pedir(J, 'GET', '/api/informes/lista?grupo=nada')).statusCode).toBe(400);
    expect((await c.pedir(O, 'GET', '/api/informes/lista?grupo=abiertos')).statusCode).toBe(403);
  });
  it('la migración se puede repetir sin perder nada', async () => {
    const n = async () => (await app.db.query('select (select count(*) from reportes)::int as r, (select count(*) from compras_pedidas)::int as c')).rows[0];
    const antes = await n();
    await migrar(app.db);
    expect(await n()).toEqual(antes);
  });
});

// Solicitud del 01/01/2027: ciclo del reporte (reportar, atender, aprobar) y tablero por urgencia. Datos ficticios.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { iniciar, cliente } from './ayuda.js';
import { compararTareas, compararUrgencia, etapaRevision, tiempoEnPalabras, urgencia } from '../src/logic/urgencia.js';
import { faltaIdentificar } from '../src/logic/activos.js';
import { nombraClase } from '../src/logic/busqueda.js';

const AHORA = Date.parse('2027-01-01T15:00:00Z');
const en = (h) => new Date(AHORA + h * 3600e3).toISOString();

describe('lógica', () => {
  it('orden por urgencia: vencido, lo que vence antes y al final lo que espera un repuesto', () => {
    const r = (id, prioridad, vence, estado = 'reportado', extra = {}) => ({ id, prioridad, estado, creado: en(-48), horasObjetivo: 48 + vence, ...extra });
    const l = [r(1, 'normal', 5), r(2, 'muy_urgente', 9), r(3, 'urgente', -1, 'en_espera'), r(4, 'urgente', 30), r(5, 'urgente', -3), r(6, 'urgente', 2), r(7, 'puede_esperar', -9), r(8, 'normal', 400, 'reabierto', { devuelto: true })];
    expect([...l].sort((a, b) => compararUrgencia(a, b, AHORA)).map((x) => x.id)).toEqual([2, 5, 6, 4, 3, 1, 8, 7]);
    expect([...l].sort((a, b) => compararTareas(a, b, AHORA))[0].id).toBe(8); // lo devuelto, de primero
  });
  it('el tiempo va en palabras y solo se resalta lo que vence en menos de 24 horas o ya venció', () => {
    const t = (h, estado = 'reportado') => tiempoEnPalabras({ estado, creado: en(-300), horasObjetivo: 300 + h, esperaMotivo: 'Repuesto' }, AHORA);
    expect(t(22)).toEqual({ texto: 'Vence en 22 h', resaltar: 'pronto' });
    expect(t(-3)).toEqual({ texto: 'Venció hace 3 h', resaltar: 'vencido' });
    expect(t(11 * 24)).toEqual({ texto: 'Vence en 11 días', resaltar: null });
    expect(t(5, 'en_espera').texto).toBe('Espera repuesto');
  });
  it('etiqueta de urgencia fija y etapas de la revisión', () => {
    expect(['muy_urgente', 'urgente', 'normal', 'puede_esperar'].map((c) => [urgencia(c).fondo, urgencia(c).nivel])).toEqual([['#C1272D', 4], ['#B84E00', 3], ['#FFE9A8', 2], ['#E6EBED', 1]]);
    const hace = (h) => etapaRevision({ terminadoEn: new Date(Date.now() - h * 3600e3).toISOString() });
    expect([1, 5, 13, 30].map(hace)).toEqual([0, 1, 2, 3]);
  });
  it('el punto de datos no cuenta la fecha de compra, y «television» nombra la clase TV', () => {
    const aa = { sigla: 'AA', obligatorios: ['marca', 'serie', 'fechaCompra'] };
    expect(faltaIdentificar({ estado: 'operativo', marca: 'X', modelo: 'Y', serie: 'Z' }, aa)).toBe(false);
    expect(faltaIdentificar({ estado: 'operativo', marca: 'X', serie: 'Z' }, aa)).toBe(true);
    expect(faltaIdentificar({ estado: 'operativo' }, { sigla: 'BC', obligatorios: [] })).toBe(false);
    expect(['TV', 'Mueble para TV', 'Aire acondicionado'].map(nombraClase('television'))).toEqual([true, false, false]);
    expect(['TV', 'Aire acondicionado'].map(nombraClase('aire 1b'))).toEqual([false, true]);
    expect(nombraClase('29')('29 pulgadas')).toBe(false);
  });
});

let app, c, G, J, A, O, O2, R, mot, otro, hab, lav, cat, equipo, equipoOtro;
const accion = (s, id, a, b = {}) => c.pedir(s, 'POST', `/api/reportes/${id}/${a}`, b);
const ver = async (s, id) => (await c.pedir(s, 'GET', `/api/reportes/${id}`)).json();
const avisos = async (s, id) => (await c.pedir(s, 'GET', '/api/notificaciones')).json().filas.filter((x) => x.reporteId === id);
const reportar = async (s, d = {}) => {
  const r = await c.pedir(s, 'POST', '/api/reportes', { ubicacionId: lav.id, categoriaId: cat, titulo: 'La secadora no calienta', prioridad: 'normal', fotos: [await c.foto(s)], ...(s === R ? { nombreReportante: 'Jenny' } : {}), ...d });
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
};
const terminar = async (s, id, d = {}) => accion(s, id, 'terminar', { nota: 'Cambié la resistencia', fotos: [await c.foto(s)], ...d });

beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  mot = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Capri', sigla: 'CAP' })).json();
  otro = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Aladdin', sigla: 'ALD' })).json();
  hab = (await c.pedir(G, 'POST', '/api/ubicaciones', { unidadId: mot.id, clase: 'habitacion', nombre: '12' })).json();
  const catalogo = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  lav = catalogo.ubicaciones.find((u) => u.unidadId === mot.id && u.nombre === 'Lavandería'); // cada motel nuevo ya trae sus áreas
  cat = catalogo.categorias[1].id;
  const claseId = catalogo.clasesActivo.find((x) => x.sigla === 'SC').id;
  equipo = (await c.pedir(G, 'POST', '/api/activos', { unidadId: mot.id, ubicacionId: lav.id, claseId, nombre: 'Secadora de prueba' })).json();
  equipoOtro = (await c.pedir(G, 'POST', '/api/activos', { unidadId: otro.id, claseId, nombre: 'Secadora ajena' })).json();
  J = await c.crearUsuario(G, { usuario: 'jefe.c', nombre: 'Jefe Ciclo', rol: 'jefe', unidades: [mot.id, otro.id] });
  A = await c.crearUsuario(G, { usuario: 'admin.c', nombre: 'Admin Ciclo', rol: 'admin', unidades: [mot.id] });
  O = await c.crearUsuario(G, { usuario: 'tec.c', nombre: 'Técnico Ciclo', rol: 'operador', unidades: [mot.id] });
  O2 = await c.crearUsuario(G, { usuario: 'tec.d', nombre: 'Técnico Otro', rol: 'operador', unidades: [mot.id] });
  R = await c.crearUsuario(G, { usuario: 'recepcion.c', nombre: 'Recepción Capri', rol: 'recepcion', unidades: [mot.id], compartido: true });
  await c.crearUsuario(G, { usuario: 'recepcion.d', nombre: 'Persona Recepción', rol: 'recepcion', unidades: [mot.id] });
});
afterAll(async () => { await app?.close(); });

describe('§2 deshacer el envío y descartar', () => {
  it('quien reportó lo deshace en los primeros 10 minutos: queda anulado, sin borrar, y las fotos vuelven a servir', async () => {
    const r = await reportar(R, { nombreReportante: 'Jenny' });
    expect((await ver(R, r.id)).deshacerEnvioHasta).toBeTruthy();
    expect((await ver(O, r.id)).deshacerEnvioHasta).toBeNull();
    expect((await accion(O, r.id, 'deshacer-envio')).statusCode).toBe(403);
    const d = await accion(R, r.id, 'deshacer-envio');
    expect(d.statusCode, d.body).toBe(200);
    expect(d.json().fotos).toHaveLength(1);
    expect(await ver(G, r.id)).toMatchObject({ estado: 'anulado', motivoAnulacion: expect.stringContaining('deshizo') });
    const otra = await reportar(R, { nombreReportante: 'Jenny', fotos: d.json().fotos }); // la misma foto, en el reporte corregido
    expect((await ver(R, otra.id)).fotos.map((f) => f.id)).toEqual(d.json().fotos);
  });
  it('no se puede si ya lo tomaron o si pasaron 10 minutos', async () => {
    const r = await reportar(R);
    await accion(O, r.id, 'tomar');
    expect((await accion(R, r.id, 'deshacer-envio')).json().error).toMatch(/Ya lo tomaron/);
    const s = await reportar(R);
    await app.db.query(`update reportes set creado = now() - interval '11 minutes' where id = $1`, [s.id]);
    expect((await ver(R, s.id)).deshacerEnvioHasta).toBeNull();
    expect((await accion(R, s.id, 'deshacer-envio')).json().error).toMatch(/10 minutos/);
  });
  it('descartar borra solo las fotos sueltas de quien las subió', async () => {
    const mia = await c.foto(R), ajena = await c.foto(O);
    const r = await reportar(R);
    const enviada = (await ver(R, r.id)).fotos[0].id;
    expect((await c.pedir(R, 'POST', '/api/fotos/descartar', { ids: [mia, ajena, enviada] })).json()).toEqual({ borradas: 1 });
    expect((await c.pedir(R, 'GET', `/api/fotos/${mia}`)).statusCode).toBe(404);
    expect((await ver(R, r.id)).fotos).toHaveLength(1);
  });
});

describe('§3 atender', () => {
  it('devolver a disponibles pide motivo, avisa al Jefe y otro lo puede tomar', async () => {
    const r = await reportar(R);
    await accion(O, r.id, 'tomar');
    await accion(O, r.id, 'iniciar');
    expect((await accion(O, r.id, 'devolver')).statusCode).toBe(400);
    expect((await accion(O2, r.id, 'devolver', { motivo: 'No es mío' })).statusCode).toBe(400);
    const d = await accion(O, r.id, 'devolver', { motivo: 'Es un trabajo de gas' });
    expect(d.json()).toMatchObject({ estado: 'reportado', responsableId: null, iniciadoEn: null });
    const aviso = (await avisos(J, r.id)).find((x) => x.tipo === 'devuelto');
    expect(aviso.texto).toMatch(/Técnico Ciclo lo devolvió a disponibles.*trabajo de gas/);
    expect((await c.pedir(O2, 'GET', '/api/mis-tareas')).json().disponibles.map((x) => x.id)).toContain(r.id);
    expect((await accion(O2, r.id, 'tomar')).json().responsableId).toBe(O2.id);
    const { rows: [n] } = await app.db.query(`select count(*)::int as n from notificaciones where reporte_id = $1 and tipo = 'devuelto' and resuelta is null`, [r.id]);
    expect(n.n).toBe(0); // ya lo tomó alguien: el aviso se resuelve
  });
  it('deshacer: tomar, iniciar y terminar vuelven a como estaba, solo para quien lo hizo', async () => {
    const r = await reportar(R);
    await accion(O, r.id, 'tomar');
    expect((await accion(O2, r.id, 'deshacer')).statusCode).toBe(400);
    expect((await accion(O, r.id, 'deshacer')).json()).toMatchObject({ estado: 'reportado', responsableId: null });
    expect((await accion(O, r.id, 'deshacer')).statusCode).toBe(400); // una sola vez
    await accion(O, r.id, 'tomar');
    await accion(O, r.id, 'iniciar');
    const t = await terminar(O, r.id, { equipoId: equipo.id, materiales: [{ descripcion: 'Resistencia', cantidad: 1, valorUnitario: 20000 }] });
    expect(t.json()).toMatchObject({ estado: 'terminado', equipoId: equipo.id });
    const antes = (await avisos(R, r.id)).filter((x) => x.tipo === 'terminado');
    expect(antes).toHaveLength(1);
    const d = await accion(O, r.id, 'deshacer');
    expect(d.statusCode, d.body).toBe(200);
    expect(d.json()).toMatchObject({ estado: 'en_proceso', responsableId: O.id, terminadoEn: null, equipoId: null, notaCierre: null });
    const x = await ver(O, r.id);
    expect(x.materiales).toHaveLength(0);
    expect(x.fotos.filter((f) => f.tipo === 'despues')).toHaveLength(0);
    expect((await avisos(R, r.id)).filter((y) => y.tipo === 'terminado' && !y.resuelta)).toHaveLength(0);
  });
  it('pasado el tiempo, o si ya pasó algo más, no se deshace', async () => {
    const r = await reportar(R);
    await accion(O, r.id, 'tomar');
    await app.db.query(`update acciones_deshacer set creado = now() - interval '2 minutes' where reporte_id = $1`, [r.id]);
    expect((await accion(O, r.id, 'deshacer')).json().error).toBe('Ya no se puede deshacer.');
    await accion(O, r.id, 'iniciar');
    await accion(J, r.id, 'asignar', { responsableId: O2.id });
    expect((await accion(O, r.id, 'deshacer')).statusCode).toBe(400);
  });
  it('lo terminado sin señal guarda la hora real; la espera de la revisión cuenta desde que llegó', async () => {
    const r = await reportar(R);
    await app.db.query(`update reportes set creado = now() - interval '60 hours' where id = $1`, [r.id]);
    await accion(O, r.id, 'tomar');
    const real = new Date(Date.now() - 50 * 3600e3);
    const t = (await terminar(O, r.id, { terminadoEn: real.toISOString(), sinEquipo: true })).json();
    expect(new Date(t.terminadoEn).getTime()).toBe(real.getTime());
    expect(t).toMatchObject({ sinEquipo: true, estado: 'terminado' });
    await app.tareas.ejecutar();
    expect((await ver(R, r.id)).estado).toBe('terminado'); // no se cierra solo apenas llega
    const s = await reportar(R);
    await accion(O, s.id, 'tomar');
    const futuro = (await terminar(O, s.id, { terminadoEn: new Date(Date.now() + 864e5).toISOString() })).json();
    expect(new Date(futuro.terminadoEn).getTime()).toBeLessThanOrEqual(Date.now());
  });
  it('el equipo del trabajo debe ser del mismo motel', async () => {
    const r = await reportar(R);
    await accion(O, r.id, 'tomar');
    expect((await terminar(O, r.id, { equipoId: equipoOtro.id })).json().error).toMatch(/no es de este motel/);
  });
});

describe('§4 aprobar', () => {
  it('primero a quien reportó; a las 4 horas a Recepción y al Administrador; recordatorios a las 12 y 24', async () => {
    const r = await reportar(O2);
    await accion(O, r.id, 'tomar');
    const t = (await terminar(O, r.id)).json();
    expect(t.revisa).toMatch(/Técnico Otro/);
    const para = async () => (await app.db.query(`select u.usuario, count(*)::int as n from notificaciones n join usuarios u on u.id = n.usuario_id where n.reporte_id = $1 and n.tipo = 'terminado' group by 1 order by 1`, [r.id])).rows.map((x) => `${x.usuario}:${x.n}`);
    expect(await para()).toEqual(['tec.d:1']);
    const [n] = (await avisos(O2, r.id)).filter((x) => x.tipo === 'terminado');
    expect(n).toMatchObject({ titulo: 'CAPRI · Lavandería: arreglaron «La secadora no calienta»', texto: expect.stringMatching(/^¿Quedó bien\?/) });
    const hace = (h) => app.db.query(`update reportes set terminado_en = now() - make_interval(hours => $2) where id = $1`, [r.id, h]);
    await hace(3); await app.tareas.ejecutar();
    expect(await para()).toEqual(['tec.d:1']);
    await hace(5); await app.tareas.ejecutar(); await app.tareas.ejecutar();
    expect((await para()).map((x) => x.split(':')[0])).toEqual(['admin.c', 'recepcion.c', 'recepcion.d', 'tec.d']);
    expect((await ver(A, r.id)).revisa).toMatch(/Admin Ciclo|y \d más/);
    const { rows: [e] } = await app.db.query('select etapa_revision as n from reportes where id = $1', [r.id]);
    expect(e.n).toBe(1);
    await hace(13); await app.tareas.ejecutar();
    await hace(25); await app.tareas.ejecutar(); await app.tareas.ejecutar();
    expect((await app.db.query('select etapa_revision as n, estado from reportes where id = $1', [r.id])).rows[0]).toEqual({ n: 3, estado: 'terminado' });
    await hace(49); await app.tareas.ejecutar();
    const f = await ver(G, r.id);
    expect(f.estado).toBe('verificado');
    expect(f.historial.at(-1).comentario).toMatch(/^Cierre automático/);
  });
  it('si quien reportó es el mismo técnico, revisa Recepción o el Administrador desde el comienzo', async () => {
    const r = await reportar(O);
    await accion(O, r.id, 'tomar');
    const t = (await terminar(O, r.id)).json();
    expect(t.revisa).not.toMatch(/Técnico Ciclo/);
    expect((await avisos(A, r.id)).some((x) => x.tipo === 'terminado')).toBe(true);
    expect((await accion(O, r.id, 'verificar')).statusCode).toBe(400);
    expect((await accion(A, r.id, 'verificar')).json().estado).toBe('verificado');
  });
  it('«Sigue dañado» pide foto y motivo, y vuelve al mismo técnico de primero', async () => {
    const viejo = await reportar(R, { prioridad: 'muy_urgente', motivoPrioridad: 'Huésped esperando' });
    await accion(O, viejo.id, 'tomar');
    const r = await reportar(R, { prioridad: 'puede_esperar' });
    await accion(O, r.id, 'tomar');
    await terminar(O, r.id);
    expect((await accion(R, r.id, 'reabrir', { nombre: 'Jenny', comentario: 'Sigue fría' })).statusCode).toBe(400);
    expect((await accion(R, r.id, 'reabrir', { nombre: 'Jenny', fotos: [await c.foto(R)] })).statusCode).toBe(400);
    const s = await accion(R, r.id, 'reabrir', { nombre: 'Jenny', comentario: 'Sigue fría', fotos: [await c.foto(R)] });
    expect(s.json()).toMatchObject({ estado: 'reabierto', responsableId: O.id, devuelto: true });
    const mias = (await c.pedir(O, 'GET', '/api/mis-tareas')).json().mias;
    expect(mias[0]).toMatchObject({ id: r.id, devuelto: true });
    expect((await terminar(O, r.id)).json().devuelto).toBe(false);
  });
});

describe('§5 y §7 tablero, informes y auditoría', () => {
  it('Tablero e Informes cuentan lo mismo: lo terminado va aparte', async () => {
    const abiertos = (await c.pedir(J, 'GET', '/api/reportes?limite=500')).json().filas.filter((x) => !['terminado', 'verificado', 'anulado'].includes(x.estado));
    const i = (await c.pedir(J, 'GET', '/api/informes')).json();
    expect(i.resumen.abiertos).toBe(abiertos.length);
    expect(i.abiertosPor.prioridad.reduce((s, x) => s + x.n, 0)).toBe(abiertos.length);
    expect(i.abiertosPor.estado.map((x) => x.clave)).not.toContain('terminado');
  });
  it('la lista sale en orden de urgencia', async () => {
    const l = (await c.pedir(J, 'GET', '/api/reportes?limite=500')).json().filas;
    const orden = ['muy_urgente', 'urgente', 'normal', 'puede_esperar'];
    const n = l.map((x) => orden.indexOf(x.prioridad));
    expect(n).toEqual([...n].sort((a, b) => a - b));
  });
  it('arriba del Tablero: lo muy urgente sin responsable y lo que espera revisión de esa persona', async () => {
    const pedir = async (s) => (await c.pedir(s, 'GET', '/api/reportes?estado=abiertos')).json().arriba;
    const r = await reportar(R, { prioridad: 'muy_urgente' });
    expect((await pedir(J)).sinAsignar.map((x) => x.id)).toContain(r.id);
    expect((await pedir(J)).revisar.n).toBe(0); // el bloque es de Recepción y del Administrador
    await accion(O, r.id, 'tomar');
    expect((await pedir(J)).sinAsignar.map((x) => x.id)).not.toContain(r.id);
    const antes = (await pedir(A)).revisar.n;
    await terminar(O, r.id);
    const { revisar } = await pedir(A);
    expect(revisar.n).toBe(antes + 1);
    expect(revisar.desde).toBeTruthy();
    expect(revisar.filas.length).toBeLessThanOrEqual(3);
  });
  it('los filtros «Sin asignar» y «En espera» se suman', async () => {
    const pedir = async (solo) => (await c.pedir(J, 'GET', `/api/reportes?estado=abiertos&limite=500&solo=${solo}`)).json().filas;
    const r = await reportar(R);
    expect((await pedir('sin')).map((x) => x.id)).toContain(r.id);
    expect((await pedir('sin')).every((x) => !x.responsableId)).toBe(true);
    expect(await pedir('sin,espera')).toHaveLength(0);
  });
  it('los cambios automáticos seguidos salen en una sola línea, como «automático»', async () => {
    for (let i = 0; i < 3; i++) await app.db.query(`insert into auditoria (accion, detalle) values ('nombres_ordenados', '{"marcas": 1}')`);
    const a = (await c.pedir(G, 'GET', '/api/auditoria')).json();
    expect(a.filas[0]).toMatchObject({ automatico: true, usuarioId: null });
    expect(a.filas[0].cambios.length).toBeGreaterThanOrEqual(3);
    expect(a.filas[1].automatico).toBe(false);
    const solo = (await c.pedir(G, 'GET', '/api/auditoria?usuario=auto')).json();
    expect(solo.filas).toHaveLength(1);
  });
  it('«television» trae primero los televisores', async () => {
    const clases = (await c.pedir(G, 'GET', '/api/catalogo')).json().clasesActivo;
    const crear = (sigla, nombre) => c.pedir(G, 'POST', '/api/activos', { unidadId: mot.id, ubicacionId: hab.id, claseId: clases.find((x) => x.sigla === sigla).id, nombre });
    await crear('MN', 'Base para televisor'); await crear('TV', 'Pantalla principal');
    const l = (await c.pedir(J, 'GET', '/api/activos/lista?q=television&orden=lugar')).json();
    expect(l).toMatchObject({ total: 2, primeros: 1 });
    expect(l.filas.map((x) => x.clase)[0]).toBe('TV');
    expect((await c.pedir(J, 'GET', '/api/buscar?q=television')).json().activos[0].nombre).toBe('Pantalla principal');
  });
});

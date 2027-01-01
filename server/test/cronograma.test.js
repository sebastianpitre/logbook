// Cronograma anual (fase 3 de mejoras): planes, fechas, ejecución activo por activo, reprogramación, verificación y PDF.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { iniciar, cliente, H } from './ayuda.js';
import { fechasDelAnio, generarSiguiente, estadoTarea, cumplimientoCronograma, validarRegistro, nombreTarea, semanaDelAnio } from '../src/logic/cronograma.js';
import { hoyBogota, sumarDias } from '../src/logic/fechas.js';

describe('lógica del cronograma', () => {
  it('fechas por frecuencia dentro del año', () => {
    expect(fechasDelAnio({ frecuencia: 'trimestral', inicio: '2027-02-15' }, 2027)).toEqual(['2027-02-15', '2027-05-15', '2027-08-15', '2027-11-15']);
    expect(fechasDelAnio({ frecuencia: 'trimestral', inicio: '2026-11-15' }, 2027)).toEqual(['2027-02-15', '2027-05-15', '2027-08-15', '2027-11-15']);
    expect(fechasDelAnio({ frecuencia: 'semestral', inicio: '2027-01-31' }, 2027)).toEqual(['2027-01-31', '2027-07-31']);
    expect(fechasDelAnio({ frecuencia: 'mensual', inicio: '2027-01-31' }, 2027)[1]).toBe('2027-02-28');
    expect(fechasDelAnio({ frecuencia: 'anual', inicio: '2025-06-10' }, 2027)).toEqual(['2027-06-10']);
    expect(fechasDelAnio({ frecuencia: 'semanal', inicio: '2027-01-04' }, 2027)).toHaveLength(52);
    expect(fechasDelAnio({ frecuencia: 'diaria', inicio: '2027-12-30' }, 2027)).toEqual(['2027-12-30', '2027-12-31']);
    expect(fechasDelAnio({ frecuencia: 'dias', cadaDias: 45, inicio: '2026-12-01' }, 2027)[0]).toBe('2027-01-15');
    expect(fechasDelAnio({ frecuencia: 'manual', fechasManual: ['05-20', '02-15', '2028-01-01', '02-31'] }, 2027)).toEqual(['2027-02-15', '2027-05-20']);
    expect(fechasDelAnio({ frecuencia: 'bimestral', inicio: '2028-01-01' }, 2027)).toEqual([]);
  });
  it('nombre, estado vencido y cumplimiento', () => {
    expect(nombreTarea('Aires', 'trimestral', 'Aladdin', '2027-02-15', 1)).toBe('Aires – Trimestre 1 – Aladdin');
    expect(nombreTarea('Filtros', 'mensual', 'Aladdin', '2027-03-01', 3)).toBe('Filtros – Marzo – Aladdin');
    expect(semanaDelAnio('2027-01-04')).toBe(1);
    expect(estadoTarea({ estado: 'programada', fecha: '2027-02-15', duracionDias: 5 }, '2027-02-19')).toBe('programada');
    expect(estadoTarea({ estado: 'en_ejecucion', fecha: '2027-02-15', duracionDias: 5 }, '2027-02-20')).toBe('vencida');
    const ts = [
      { estado: 'terminada', fecha: '2027-01-10', duracionDias: 2, terminadaEn: '2027-01-11T15:00:00Z' },
      { estado: 'terminada', fecha: '2027-02-10', duracionDias: 2, terminadaEn: '2027-02-20T15:00:00Z' },
      { estado: 'programada', fecha: '2027-03-10', duracionDias: 2 },
      { estado: 'programada', fecha: '2027-12-10', duracionDias: 2 },
      { estado: 'cancelada', fecha: '2027-01-02', duracionDias: 1 },
    ];
    expect(cumplimientoCronograma(ts, '2027-06-01')).toEqual({ total: 3, aTiempo: 1, pct: 33.3 });
  });
  it('valida el registro de cada activo', () => {
    const plan = { actividades: [{ clave: 'a1', texto: 'Lavar filtros' }], mediciones: [{ clave: 'psi', nombre: 'Presión', obligatoria: true }], fotos: 'opcionales' };
    expect(validarRegistro({ resultado: 'no_realizado' }, plan)).toMatch(/por qué/);
    expect(validarRegistro({ resultado: 'no_realizado', motivo: 'Habitación ocupada' }, plan)).toBeNull();
    expect(validarRegistro({ resultado: 'realizado', actividades: {} }, plan)).toMatch(/Lavar filtros/);
    expect(validarRegistro({ resultado: 'realizado', actividades: { a1: 'si' } }, plan)).toMatch(/Presión/);
    expect(validarRegistro({ resultado: 'realizado', actividades: { a1: 'si' }, mediciones: { psi: 'abc' } }, plan)).toMatch(/número/);
    expect(validarRegistro({ resultado: 'realizado', actividades: { a1: 'na' }, mediciones: { psi: '120,5' } }, plan)).toBeNull();
    expect(validarRegistro({ resultado: 'observacion', actividades: { a1: 'si' }, mediciones: { psi: 1 } }, plan)).toMatch(/observación/);
    expect(validarRegistro({ resultado: 'realizado', actividades: { a1: 'si' }, mediciones: { psi: 1 } }, { ...plan, fotos: 'obligatorias' })).toMatch(/foto/);
  });
});

let app, c, G, J, O, A, ald, hol, aires = [], claseAA, cats;
beforeAll(async () => {
  ({ app } = await iniciar());
  c = cliente(app);
  G = await c.primerIngreso('gerencia', 'Inicial123');
  ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Aladdin', sigla: 'ALD' })).json();
  hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Hollywood', sigla: 'HOL' })).json();
  await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['101', '102', '103'] });
  const cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
  cats = Object.fromEntries(cat.categorias.map((x) => [x.nombre, x.id]));
  claseAA = cat.clasesActivo.find((x) => x.sigla === 'AA').id;
  J = await c.crearUsuario(G, { usuario: 'jefe.c', nombre: 'Jefe C', rol: 'jefe', todas: true });
  O = await c.crearUsuario(G, { usuario: 'tecnico.c', nombre: 'Técnico C', rol: 'operador', unidades: [ald.id] });
  A = await c.crearUsuario(G, { usuario: 'admin.c', nombre: 'Admin C', rol: 'admin', unidades: [ald.id] });
  for (const n of ['101', '102', '103']) {
    const ub = cat.ubicaciones.find((u) => u.unidadId === ald.id && u.nombre === n);
    aires.push((await c.pedir(A, 'POST', '/api/activos', { unidadId: ald.id, ubicacionId: ub.id, claseId: claseAA, nombre: `Aire hab. ${n}`, serie: `S-${n}` })).json().id);
  }
});
afterAll(async () => { await app?.close(); });

describe('planes y tareas', () => {
  let plan, plantilla, tarea;
  const hoy = hoyBogota();
  const anio = Number(hoy.slice(0, 4));
  // El plan empieza dentro de 3 días: a fin de año su primera tarea ya es del año siguiente
  const anioPlan = Number(sumarDias(hoy, 3).slice(0, 4));
  it('hay plantillas iniciales; solo gerencia y jefe crean planes', async () => {
    const ps = (await c.pedir(J, 'GET', '/api/plantillas')).json();
    expect(ps.map((p) => p.codigo)).toContain('FMT-MTO-AA-01');
    plantilla = ps.find((p) => p.codigo === 'FMT-MTO-AA-01');
    const base = { unidadId: ald.id, nombre: 'Aires', claseId: claseAA, frecuencia: 'trimestral', inicio: sumarDias(hoy, 3), duracionDias: 5, responsableTipo: 'interno',
      responsableId: O.id, plantillaId: plantilla.id, actividades: plantilla.actividades.slice(0, 2), mediciones: [{ clave: 'psi', nombre: 'Presión', unidad: 'psi', obligatoria: true }], diasAviso: 7, costoEstimado: 50000 };
    expect((await c.pedir(O, 'POST', '/api/planes', base)).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', '/api/planes', { ...base, inicio: null })).statusCode).toBe(400);
    const r = await c.pedir(J, 'POST', '/api/planes', base);
    expect(r.statusCode, r.body).toBe(200);
    plan = r.json().id;
    const cr = (await c.pedir(O, 'GET', `/api/cronograma?unidad=${ald.id}&anio=${anioPlan}`)).json();
    expect(cr.planes[0]).toMatchObject({ nombre: 'Aires', nActivos: 3, nombreFrecuencia: 'Trimestral' });
    expect(cr.tareas[0]).toMatchObject({ nombre: expect.stringMatching(/^Aires – Trimestre 1 – Motel Aladdin$/), estadoVisible: 'programada', total: 3 });
    expect(cr.versiones[0].version).toBeGreaterThanOrEqual(1);
    tarea = cr.tareas[0].id;
    expect((await c.pedir(A, 'GET', `/api/cronograma?unidad=${ald.id}`)).statusCode).toBe(200);
    expect((await c.pedir(A, 'GET', `/api/cronograma?unidad=${hol.id}`)).statusCode).toBe(403);
  });
  it('aparece en el tablero X días antes y avisa al responsable', async () => {
    await app.cronograma.tareasDelCronograma();
    const prox = (await c.pedir(O, 'GET', '/api/tareas/proximas')).json();
    expect(prox.map((t) => t.id)).toContain(tarea);
    const n = (await c.pedir(O, 'GET', '/api/notificaciones')).json().filas.find((x) => x.tipo === 'tarea_proxima');
    expect(n).toMatchObject({ enlace: `/cronograma/tarea/${tarea}` });
  });
  it('mover una fecha deja auditoría con el motivo', async () => {
    expect((await c.pedir(O, 'POST', `/api/tareas/${tarea}/mover`, { fecha: sumarDias(hoy, 5), motivo: 'Hotel lleno' })).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', `/api/tareas/${tarea}/mover`, { fecha: sumarDias(hoy, 5), motivo: 'Hotel lleno el fin de semana' })).statusCode).toBe(200);
    const a = (await c.pedir(G, 'GET', '/api/auditoria?accion=tarea_movida')).json().filas[0];
    expect(a.detalle).toContain('Hotel lleno el fin de semana');
    expect(a.detalle).toContain(sumarDias(hoy, 5).split('-').reverse().join('/'));
    // Editar el plan no pisa la fecha movida
    expect((await c.pedir(J, 'PUT', `/api/planes/${plan}`, { duracionDias: 4 })).statusCode).toBe(200);
    expect((await c.pedir(J, 'GET', `/api/tareas/${tarea}`)).json()).toMatchObject({ fecha: sumarDias(hoy, 5), motivoCambio: 'Hotel lleno el fin de semana' });
  });
  it('el técnico marca activo por activo (en varios días); uno queda «No realizado»', async () => {
    const reg = (equipo, d) => c.pedir(O, 'PUT', `/api/tareas/${tarea}/activos/${equipo}`, d);
    const bien = { resultado: 'realizado', actividades: { a1: 'si', a2: 'na' }, mediciones: { psi: '120' }, materiales: [{ descripcion: 'Filtro', cantidad: 1, valorUnitario: 15000 }] };
    expect((await reg(aires[0], { ...bien, mediciones: {} })).statusCode).toBe(400);
    const f = await c.foto(O);
    expect((await reg(aires[0], { ...bien, fotosAntes: [f] })).statusCode).toBe(200);
    let d = (await c.pedir(O, 'GET', `/api/tareas/${tarea}`)).json();
    expect(d).toMatchObject({ estado: 'en_ejecucion', marcados: 1, total: 3 });
    expect(d.activos.find((x) => x.id === aires[0]).registro).toMatchObject({ resultado: 'realizado', costo: 15000, fotosAntes: [f] });
    // Día siguiente: los otros dos
    expect((await reg(aires[1], { resultado: 'observacion', actividades: { a1: 'si', a2: 'si' }, mediciones: { psi: 95 }, observaciones: 'Gotea un poco' })).statusCode).toBe(200);
    expect((await reg(aires[2], { resultado: 'no_realizado', motivo: 'Habitación ocupada' })).statusCode).toBe(200);
    expect((await reg(99999, bien)).statusCode).toBe(400);
    d = (await c.pedir(O, 'GET', `/api/tareas/${tarea}`)).json();
    expect(d.marcados).toBe(3);
  });
  it('crear pendiente desde un activo con observación', async () => {
    const r = await c.pedir(O, 'POST', `/api/tareas/${tarea}/activos/${aires[1]}/pendiente`, { titulo: 'El aire gotea', prioridad: 'normal', categoriaId: cats['Aire acondicionado'], fotos: [await c.foto(O)] });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ origen: 'cronograma', equipoId: aires[1] });
    const d = (await c.pedir(O, 'GET', `/api/tareas/${tarea}`)).json();
    expect(d.activos.find((x) => x.id === aires[1]).registro.reporteId).toBe(r.json().id);
  });
  it('terminar crea la reprogramación de lo no realizado; jefe verifica', async () => {
    const r = (await c.pedir(O, 'POST', `/api/tareas/${tarea}/terminar`, { nota: 'Listo' })).json();
    expect(r.pendientes).toBe(1);
    const rep = (await c.pedir(O, 'GET', `/api/tareas/${r.reprogramacion.id}`)).json();
    expect(rep).toMatchObject({ reprogramacionDe: tarea, total: 1, estado: 'programada' });
    expect(rep.activos.map((x) => x.id)).toEqual([aires[2]]);
    expect((await c.pedir(O, 'PUT', `/api/tareas/${tarea}/activos/${aires[2]}`, { resultado: 'no_realizado', motivo: 'x' })).statusCode).toBe(400);
    expect((await c.pedir(O, 'POST', `/api/tareas/${tarea}/verificar`)).statusCode).toBe(403);
    expect((await c.pedir(J, 'POST', `/api/tareas/${tarea}/verificar`)).statusCode).toBe(200);
    // Queda en la hoja de vida de cada activo atendido
    const h = (await c.pedir(J, 'GET', `/api/activos/${aires[0]}`)).json();
    expect(h.historial.find((x) => x.tipo === 'cronograma')).toMatchObject({ descripcion: expect.stringMatching(/^Aires – Trimestre 1/), costo: 15000, datos: { resultado: 'realizado' } });
    expect(h.indicadores.costoMantenimientos).toBe(15000);
    const cr = (await c.pedir(J, 'GET', `/api/cronograma?unidad=${ald.id}&anio=${sumarDias(hoy, 5).slice(0, 4)}`)).json();
    expect(cr.tareas.find((t) => t.id === tarea)).toMatchObject({ estado: 'verificada', marcados: 3, costo: 15000 });
  });
  it('responsable externo: pide el certificado para terminar', async () => {
    const pv = (await c.pedir(J, 'POST', '/api/proveedores', { nombre: 'Tanques Prueba' })).json();
    const claseTA = (await c.pedir(J, 'GET', '/api/catalogo')).json().clasesActivo.find((x) => x.sigla === 'TA').id;
    const tanque = (await c.pedir(A, 'POST', '/api/activos', { unidadId: ald.id, claseId: claseTA, nombre: 'Tanque' })).json().id;
    const p = (await c.pedir(J, 'POST', '/api/planes', { unidadId: ald.id, nombre: 'Lavado de tanques', alcance: 'seleccion', activos: [tanque], frecuencia: 'manual',
      fechasManual: [hoy.slice(5)], responsableTipo: 'externo', proveedorId: pv.id })).json();
    const t = (await c.pedir(J, 'GET', `/api/cronograma?unidad=${ald.id}&anio=${anio}`)).json().tareas.find((x) => x.planId === p.id);
    expect(t).toMatchObject({ responsable: 'Tanques Prueba', fecha: hoy });
    await c.pedir(J, 'PUT', `/api/tareas/${t.id}/activos/${tanque}`, { resultado: 'realizado' });
    expect((await c.pedir(J, 'POST', `/api/tareas/${t.id}/terminar`, {})).json().error).toMatch(/certificado/);
    const borde = '----x' + Math.random().toString(16).slice(2);
    const cuerpo = Buffer.concat([Buffer.from(`--${borde}\r\nContent-Disposition: form-data; name="archivo"; filename="cert.pdf"\r\nContent-Type: application/pdf\r\n\r\n`), Buffer.from('%PDF-1.4 prueba'), Buffer.from(`\r\n--${borde}--\r\n`)]);
    expect((await app.inject({ method: 'POST', url: `/api/tareas/${t.id}/documentos`, payload: cuerpo, headers: { ...H, cookie: J.cookie, 'content-type': `multipart/form-data; boundary=${borde}` } })).statusCode).toBe(200);
    expect((await c.pedir(J, 'POST', `/api/tareas/${t.id}/terminar`, {})).statusCode).toBe(200);
  });
  it('copiar a otra unidad, generar el año siguiente y PDF', async () => {
    const r = (await c.pedir(J, 'POST', '/api/cronograma/copiar', { deUnidad: ald.id, aUnidad: hol.id, planes: [plan] })).json();
    expect(r.planes).toBe(1);
    expect((await c.pedir(J, 'GET', `/api/planes?unidad=${hol.id}`)).json()[0]).toMatchObject({ nombre: 'Aires', alcance: 'todos' });
    const g = (await c.pedir(J, 'POST', '/api/cronograma/generar', { unidadId: ald.id, anio: anio + 1 })).json();
    // Desde noviembre el año siguiente ya se generó solo; volver a generar no duplica
    expect(g.tareas).toBe(generarSiguiente(hoy) ? 0 : 5); // 4 de «Aires» y 1 de «Lavado de tanques»
    expect((await c.pedir(J, 'GET', `/api/cronograma?unidad=${ald.id}&anio=${anio + 1}`)).json().tareas.filter((t) => t.planId === plan && !t.reprogramacionDe)).toHaveLength(4);
    expect((await c.pedir(O, 'GET', `/api/cronograma/pdf?unidad=${ald.id}&anio=${anio}`)).statusCode).toBe(403); // el técnico no exporta (9.3)
    const pdf = await c.pedir(A, 'GET', `/api/cronograma/pdf?unidad=${ald.id}&anio=${anio}`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const todo = await c.pedir(J, 'GET', `/api/cronograma/pdf?unidad=todas&anio=${anio}`);
    expect(todo.statusCode).toBe(200);
  });
  it('formatos para entes de control: PDF consolidado, por activo, por rango y hoja de vida', async () => {
    const esPdf = (r) => { expect(r.statusCode, r.body?.slice?.(0, 200)).toBe(200); expect(r.rawPayload.subarray(0, 5).toString()).toBe('%PDF-'); };
    esPdf(await c.pedir(J, 'GET', `/api/tareas/${tarea}/pdf`));
    expect((await c.pedir(O, 'GET', `/api/tareas/${tarea}/pdf`)).statusCode).toBe(403);
    esPdf(await c.pedir(A, 'GET', `/api/tareas/${tarea}/pdf?tipo=activos&fotos=1`));
    esPdf(await c.pedir(J, 'GET', `/api/tareas/${tarea}/pdf?tipo=activos&equipo=${aires[0]}`));
    esPdf(await c.pedir(J, 'GET', `/api/formatos/pdf?unidad=${ald.id}&desde=${anio}-01-01&hasta=${anio}-12-31`));
    expect((await c.pedir(J, 'GET', `/api/formatos/pdf?desde=${anio}-01-01`)).statusCode).toBe(400);
    esPdf(await c.pedir(J, 'GET', `/api/activos/${aires[0]}/pdf`));
    // El formato con el que se ejecutó queda guardado en la tarea
    const { rows: [t] } = await app.db.query('select formato from tareas_programadas where id = $1', [tarea]);
    expect(t.formato === null || typeof t.formato.codigo === 'string').toBe(true);
  });
  it('verificación pública del QR: auténtico, alterado e inexistente, sin sesión', async () => {
    const { claveVerificacion, firmar } = await import('../src/formatos.js');
    const clave = await claveVerificacion(app.db);
    const ver = (tipo, id, f) => app.inject({ method: 'GET', url: `/api/publico/verificar/${tipo}/${id}/${f}` });
    const ok = (await ver('t', tarea, firmar(clave, 't', tarea))).json();
    expect(ok).toMatchObject({ valido: true, tipo: 'Registro de mantenimiento', estado: 'verificada' });
    expect(JSON.stringify(ok)).not.toMatch(/cedula|Técnico C/);
    expect((await ver('a', aires[0], firmar(clave, 'a', aires[0]))).json()).toMatchObject({ valido: true, tipo: 'Hoja de vida del activo' });
    expect((await ver('t', tarea, firmar(clave, 't', tarea + 1))).json().valido).toBe(false);
    expect((await ver('t', 999999, firmar(clave, 't', 999999))).json().valido).toBe(false);
    expect((await ver('x', tarea, 'abc')).json().valido).toBe(false);
  });
  it('desactivar el plan cancela las tareas futuras que nadie ha tocado', async () => {
    expect((await c.pedir(J, 'PUT', `/api/planes/${plan}`, { activo: false })).statusCode).toBe(200);
    const cr = (await c.pedir(J, 'GET', `/api/cronograma?unidad=${ald.id}&anio=${anio + 1}`)).json();
    expect(cr.tareas.filter((t) => t.planId === plan && t.id !== tarea && !t.reprogramacionDe)).toHaveLength(0); // la ya ejecutada se conserva
    expect((await c.pedir(J, 'GET', `/api/tareas/${tarea}`)).json().estado).toBe('verificada');
  });
});

// Solicitud de mejoras del 30/12/2026, fase 3: computador y Superadministrador (§11), velocidad y seguridad (§13). Datos ficticios.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { iniciar, cliente, H } from './ayuda.js';
import { ordenarNombres } from '../src/ordenar.js';
import { avisarRespaldos, limpiarPantalla, limpiarTexto } from '../src/erroresApp.js';
import { distancia, marcasParecidas, nombreHabitacion, separarDuda, juntarDudas, sinCeros } from '../src/logic/nombres.js';
import { describirAuditoria, loginSinCedula, nombreAccion } from '../src/logic/auditoria.js';
import { periodoAnterior } from '../src/logic/indicadores.js';
import { hoyBogota } from '../src/logic/fechas.js';

describe('lógica', () => {
  it('habitaciones sin ceros a la izquierda', () => {
    expect(['05', 'Hab. 01', 'habitación 007', '1B', '10', '0', 'Suite 05', '01A'].map(nombreHabitacion)).toEqual(['5', '1', '7', '1B', '10', '0', 'Suite 05', '1A']);
    expect(sinCeros('Aire hab. 01 baño')).toBe('Aire hab. 1 baño');
    expect(sinCeros('Aire hab. 10')).toBe('Aire hab. 10');
  });
  it('las dudas salen de la serie y las series normales no cambian', () => {
    expect(separarDuda('MZ0245 (lectura dudosa)')).toEqual({ valor: 'MZ0245', duda: 'lectura dudosa' });
    expect(separarDuda('12AB45?')).toEqual({ valor: '12AB45', duda: 'lectura dudosa' });
    expect(separarDuda('ilegible')).toEqual({ valor: null, duda: 'ilegible' });
    expect(separarDuda('AB-12, por confirmar')).toEqual({ valor: 'AB-12', duda: 'por confirmar' });
    for (const s of ['AB-12 / 45', 'S/N 0045(B)', 'CT1235-AZ', 'Samsung – 40']) expect(separarDuda(s)).toEqual({ valor: s, duda: null });
    expect(juntarDudas('Serie: ilegible', [['Serie', 'ilegible'], ['Marca', 'por confirmar']])).toBe('Serie: ilegible · Marca: por confirmar');
  });
  it('marcas parecidas para que decida una persona', () => {
    expect(distancia('confortfresh', 'comfortfresh')).toBe(1);
    expect(marcasParecidas([{ nombre: 'Confortfresh', activos: 2 }, { nombre: 'ComfortFresh', activos: 9 }, { nombre: 'LG', activos: 4 }, { nombre: 'Samsung', activos: 1 }])).toEqual([['Confortfresh', 'ComfortFresh']]);
  });
  it('con qué se compara cada periodo', () => {
    expect(periodoAnterior('2026-12-01', '2026-12-31')).toEqual({ desde: '2026-11-01', hasta: '2026-11-30', mes: true });
    expect(periodoAnterior('2026-12-01', '2026-12-10')).toEqual({ desde: '2026-11-01', hasta: '2026-11-10', mes: true });
    expect(periodoAnterior('2026-03-01', '2026-03-30')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28', mes: true });
    expect(periodoAnterior('2026-02-01', '2026-02-28')).toEqual({ desde: '2026-01-01', hasta: '2026-01-31', mes: true });
    expect(periodoAnterior('2026-12-05', '2026-12-11')).toEqual({ desde: '2026-11-28', hasta: '2026-12-04', mes: false });
  });
  it('auditoría en palabras: sin nombres internos, [object Object] ni cédulas', () => {
    expect(nombreAccion('ingreso_dispositivo_nuevo')).toBe('Entró desde un equipo nuevo');
    expect(nombreAccion('algo_nuevo')).toBe('Algo nuevo');
    expect(loginSinCedula('1000000003')).toBeNull();
    expect(loginSinCedula('ana.perez')).toBe('ana.perez');
    const t = [describirAuditoria('usuario_editado', { nombre: 'Ana', cambios: ['unidadId', 'nombre'] }, {}), describirAuditoria('usuario_editado', { nombre: 'Ana', cambios: { 0: 'unidadId', 1: 'nombre' } }, {}),
      describirAuditoria('usuario_editado', { nombre: 'Ana', cambios: { cedula: '1000000009', permisos: { dados: ['pendientes.verificar'], quitados: [] }, x: { y: 1 } } }, {})];
    for (const x of t) { expect(x).not.toMatch(/object|unidadId|\b0:|1000000009|undefined/); expect(x).toContain('Ana'); }
    expect(t[1]).toContain('motel');
  });
  it('los errores se guardan sin correos, cédulas ni parámetros', () => {
    expect(limpiarTexto('Falló en https://logbook.x.co/assets/a.js?t=9:10:5 con ana@x.co y 1000000003')).toBe('Falló en /assets/a.js:10:5 con [correo] y #');
    expect(limpiarPantalla('/pendiente/123?volver=1')).toBe('/pendiente/#');
  });
});

let app, c, J, O, S, hol, ald, h1, h2, aire, tv, cat, dirFotos;
const pedir = async (s, m, u, b, codigo = 200) => { const r = await c.pedir(s, m, u, b); expect(r.statusCode, `${m} ${u}: ${r.body}`).toBe(codigo); return r.json(); };
beforeAll(async () => {
  ({ app, dirFotos } = await iniciar({ seguro: false }));
  c = cliente(app);
  // El primer usuario de una instalación es el Superadministrador
  S = await c.primerIngreso('gerencia', 'Inicial123');
  hol = await pedir(S, 'POST', '/api/unidades', { nombre: 'Hollywood', sigla: 'HOL' });
  ald = await pedir(S, 'POST', '/api/unidades', { nombre: 'Aladdin', sigla: 'ALD' });
  h1 = await pedir(S, 'POST', '/api/ubicaciones', { unidadId: hol.id, clase: 'habitacion', nombre: 'Hab. 01' });
  h2 = await pedir(S, 'POST', '/api/ubicaciones', { unidadId: hol.id, clase: 'habitacion', nombre: '2' });
  const k = await pedir(S, 'GET', '/api/catalogo');
  cat = k.categorias[1].id;
  aire = k.clasesActivo.find((x) => x.sigla === 'AA'); tv = k.clasesActivo.find((x) => x.sigla === 'TV');
  J = await c.crearUsuario(S, { usuario: 'jefe.p', nombre: 'Jefe Prueba', rol: 'jefe', unidades: [hol.id, ald.id] });
  await app.db.query(`update usuarios set permisos_mas = '{activos.crear,activos.editar,activos.documentos}' where id = $1`, [J.id]);
  O = await c.crearUsuario(S, { usuario: 'tec.p', nombre: 'Técnico Prueba', rol: 'operador', unidades: [hol.id] });
});
afterAll(async () => { await app?.close(); });

describe('§11.4 y §13 lista de activos', () => {
  const ids = [];
  it('una consulta: primeras filas resumidas, cuentas e ids; el resto por partes', async () => {
    expect(h1.nombre).toBe('1');
    for (let i = 0; i < 6; i++) ids.push((await pedir(J, 'POST', '/api/activos', { unidadId: hol.id, claseId: i < 4 ? aire.id : tv.id, nombre: `Equipo ${i}`, ubicacionId: i % 2 ? h1.id : h2.id, marca: 'Samsung', serie: i === 0 ? 'ZX9 (lectura dudosa)' : `S${i}` })).id);
    await pedir(J, 'POST', '/api/activos', { unidadId: ald.id, claseId: tv.id, nombre: 'Televisor' });
    const a = await pedir(J, 'GET', `/api/activos/lista?unidad=${hol.id}&limite=4`);
    expect(a).toMatchObject({ total: 6, enTodos: 7, desde: 0 });
    expect(a.filas).toHaveLength(4);
    expect(a.ids).toHaveLength(6);
    expect(a.porUnidad).toEqual({ [hol.id]: 6, [ald.id]: 1 });
    expect(a.lugares.reduce((n, x) => n + x.activos, 0)).toBe(6);
    expect(Object.keys(a.filas[0])).not.toContain('datos');
    const b = await pedir(J, 'GET', `/api/activos/lista?unidad=${hol.id}&limite=4&desde=4`);
    expect([...a.filas, ...b.filas].map((x) => x.id)).toEqual(a.ids);
    expect(b.ids).toBeUndefined();
    // Las clases van en orden alfabético
    expect(a.filas.map((x) => x.clase)).toEqual([...a.filas.map((x) => x.clase)].sort((x, y) => x.localeCompare(y, 'es')));
    const l = await pedir(J, 'GET', '/api/activos/lista?orden=lugar&q=samsung');
    expect(l.filas.map((x) => x.ubicacion)).toEqual(['1', '1', '1', '2', '2', '2']);
    // Quien no ve la lista de activos tampoco la recibe por partes, ni un motel ajeno
    expect((await c.pedir(O, 'GET', `/api/activos/lista?unidad=${ald.id}`)).statusCode).toBe(403);
  });
  it('la duda queda en «Dato por confirmar», no en la serie', async () => {
    const a = await pedir(J, 'GET', `/api/activos/${ids[0]}`);
    expect(a).toMatchObject({ serie: 'ZX9', porConfirmar: 'Serie: lectura dudosa' });
    expect((await pedir(J, 'GET', '/api/activos/lista?faltantes=1')).ids).toContain(ids[0]);
    await pedir(J, 'PUT', `/api/activos/${ids[0]}`, { porConfirmar: null });
    expect((await pedir(J, 'GET', `/api/activos/${ids[0]}`)).porConfirmar).toBeNull();
  });
  it('cambia marca, clase y estado de varios; lo dado de baja se informa; sin permiso no', async () => {
    await app.db.query(`update equipos set estado = 'dado_de_baja' where id = $1`, [ids[5]]);
    const r = await pedir(J, 'POST', '/api/activos/lote', { ids, campo: 'marca', valor: '  Sony ' });
    expect(r.cambiados).toBe(5); expect(r.omitidos).toHaveLength(1);
    await pedir(J, 'POST', '/api/activos/lote', { ids: ids.slice(0, 2), campo: 'estado', valor: 'en_reparacion' });
    await pedir(J, 'POST', '/api/activos/lote', { ids: ids.slice(0, 2), campo: 'clase', valor: tv.id });
    expect(await pedir(J, 'GET', `/api/activos/${ids[1]}`)).toMatchObject({ marca: 'Sony', estado: 'en_reparacion', claseId: tv.id });
    const { rows } = await app.db.query('select tipo from activo_historial where equipo_id = $1', [ids[1]]);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    await pedir(J, 'POST', '/api/activos/lote', { ids: ids.slice(0, 2), campo: 'estado', valor: 'dado_de_baja' }, 400);
    await pedir(O, 'POST', '/api/activos/lote', { ids: ids.slice(0, 2), campo: 'marca', valor: 'X' }, 403);
    await app.db.query(`update equipos set estado = 'operativo' where id = $1`, [ids[5]]);
  });
  it('una sola forma de escribir cada marca, y unir las que se parecen', async () => {
    const a = await pedir(J, 'POST', '/api/activos', { unidadId: hol.id, claseId: tv.id, nombre: 'Tele A', marca: 'Panasonyc' });
    const b = await pedir(J, 'POST', '/api/activos', { unidadId: hol.id, claseId: tv.id, nombre: 'Tele B', marca: 'SONY' });
    expect((await pedir(J, 'GET', `/api/activos/${b.id}`)).marca).toBe('Sony');
    await pedir(S, 'POST', '/api/marcas/unir', { de: 'Panasonyc', a: 'Panasonic' });
    expect((await pedir(J, 'GET', `/api/activos/${a.id}`)).marca).toBe('Panasonic');
    // La forma vieja ya se corrige sola
    const d = await pedir(J, 'POST', '/api/activos', { unidadId: hol.id, claseId: tv.id, nombre: 'Tele D', marca: 'panasonyc' });
    expect((await pedir(J, 'GET', `/api/activos/${d.id}`)).marca).toBe('Panasonic');
    await pedir(O, 'POST', '/api/marcas/unir', { de: 'Sony', a: 'LG' }, 403);
  });
});

describe('§11.5 y §11.6 nombres repetidos', () => {
  it('ordena una sola vez, sin perder activos ni unir habitaciones que chocan', async () => {
    const q = (s, v) => app.db.query(s, v).then((r) => r.rows);
    const clase = async (n, s) => (await q(`insert into clases_activo (nombre, sigla, grupo, campos) values ($1, $2, 'mobiliario', '[]') on conflict do nothing returning id`, [n, s]))[0]?.id || (await q('select id from clases_activo where nombre = $1', [n]))[0].id;
    const [cama, base, tf, tel] = [await clase('Cama', 'XC'), await clase('Base de cama', 'XB'), await clase('Teléfono fijo', 'XF'), await clase('Teléfono', 'XT')];
    const [h05] = await q(`insert into ubicaciones (unidad_id, clase, nombre) values ($1, 'habitacion', '05') returning id`, [ald.id]);
    await q(`insert into ubicaciones (unidad_id, clase, nombre) values ($1, 'habitacion', '7'), ($1, 'habitacion', '07')`, [ald.id]);
    const eq = async (cod, cl, m, s) => (await q(`insert into equipos (unidad_id, clase_id, codigo, nombre, tipo, marca, serie, ubicacion_id) values ($1,$2,$3,'Aire hab. 05','x',$4,$5,$6) returning id`, [ald.id, cl, cod, m, s, h05.id]))[0].id;
    const e1 = await eq('T-1', cama, 'Confortfresh', '77A?'), e2 = await eq('T-2', tf, 'ComfortFresh', '88');
    await q(`delete from ajustes where clave = 'nombres_ordenados'`);
    const cl = await app.db.connect();
    let h; try { h = await ordenarNombres(cl); expect(await ordenarNombres(cl)).toBeNull(); } finally { cl.release(); }
    expect(h.clases).toBe(2);
    const [a, b] = await q('select * from equipos where id = any($1) order by id', [[e1, e2]]);
    expect(a).toMatchObject({ clase_id: base, marca: 'ComfortFresh', serie: '77A', por_confirmar: 'Serie: lectura dudosa', nombre: 'Aire hab. 5', codigo: 'T-1' });
    expect(b).toMatchObject({ clase_id: tel, marca: 'ComfortFresh', serie: '88' });
    expect((await q('select activa from clases_activo where id = $1', [cama]))[0].activa).toBe(false);
    expect((await q('select nombre from ubicaciones where id = $1', [h05.id]))[0].nombre).toBe('5');
    // «7» y «07» existen las dos: no se tocan y se muestran para que alguien decida
    const rep = await pedir(S, 'GET', '/api/ubicaciones/repetidas');
    expect(rep).toHaveLength(1);
    expect(rep[0].nombres.map((x) => x.nombre).sort()).toEqual(['07', '7']);
    expect((await q(`select count(*)::int as n from activo_historial where equipo_id = $1`, [e1]))[0].n).toBe(2);
  });
  it('unir dos clases a mano', async () => {
    const x = await pedir(S, 'POST', '/api/clases-activo', { nombre: 'Clase de prueba', sigla: 'ZZ', grupo: 'mobiliario' });
    const a = await pedir(J, 'POST', '/api/activos', { unidadId: hol.id, claseId: x.id, nombre: 'Suelto' });
    expect(await pedir(S, 'POST', `/api/clases-activo/${x.id}/unir`, { con: tv.id })).toMatchObject({ activos: 1 });
    expect((await pedir(J, 'GET', `/api/activos/${a.id}`)).claseId).toBe(tv.id);
    await pedir(O, 'POST', `/api/clases-activo/${tv.id}/unir`, { con: aire.id }, 403);
  });
});

describe('§11.1 varios pendientes a la vez', () => {
  it('asigna y cambia la prioridad; lo que no se puede se informa', async () => {
    const f = () => c.foto(J);
    const nuevo = async (t) => (await pedir(J, 'POST', '/api/reportes', { ubicacionId: h1.id, categoriaId: cat, titulo: t, prioridad: 'normal', fotos: [await f()] })).id;
    const ids = [await nuevo('Fuga'), await nuevo('Luz')];
    expect(await pedir(J, 'POST', '/api/pendientes/lote', { ids: [...ids, 999999], accion: 'asignar', responsableId: O.id })).toMatchObject({ cambiados: 2, omitidos: [{ motivo: 'no existe o fue eliminado' }] });
    const r = await pedir(J, 'GET', `/api/reportes/${ids[0]}`);
    expect(r).toMatchObject({ estado: 'asignado', responsableId: O.id });
    const pr = (await pedir(J, 'GET', '/api/catalogo')).prioridades.find((p) => p.codigo !== r.prioridad).codigo;
    expect((await pedir(J, 'POST', '/api/pendientes/lote', { ids, accion: 'prioridad', prioridad: pr })).cambiados).toBe(2);
    expect((await pedir(J, 'GET', `/api/reportes/${ids[1]}`)).prioridad).toBe(pr);
    await pedir(O, 'POST', '/api/pendientes/lote', { ids, accion: 'prioridad', prioridad: pr }, 403);
  });
});

describe('§11.3 informe comparado con el periodo anterior', () => {
  it('trae lo mismo del mes anterior, en general y por motel', async () => {
    const hoy = hoyBogota(), desde = `${hoy.slice(0, 8)}01`;
    await app.db.query(`update reportes set creado = creado - interval '1 month' where id = (select min(id) from reportes)`);
    const r = await pedir(S, 'GET', `/api/informes?desde=${desde}&hasta=${hoy}`);
    expect(r.anterior.mes).toBe(true);
    expect(r.anterior.resumen).toHaveProperty('reportados');
    expect(Object.keys(r.anterior.porMotel).map(Number).sort()).toEqual([hol.id, ald.id].sort());
  });
});

describe('§11.7 a §11.9 Superadministrador', () => {
  it('auditoría: filtra por persona, motel y tipo; sin cédulas', async () => {
    await pedir(S, 'POST', '/api/usuarios', { usuario: '1000000777', cedula: '1000000777', nombre: 'Persona Prueba', rol: 'operador', unidades: [hol.id] });
    const r = await pedir(S, 'GET', '/api/auditoria');
    expect(JSON.stringify(r)).not.toMatch(/1000000777|object Object/);
    expect(r.filas.every((f) => typeof f.detalle === 'string' && f.nombreAccion)).toBe(true);
    const deJ = await pedir(S, 'GET', `/api/auditoria?usuario=${J.id}&tipo=activos&unidad=${hol.id}`);
    expect(deJ.filas.length).toBeGreaterThan(0);
    expect(deJ.filas.every((f) => f.usuarioId === J.id && f.unidadId === hol.id && /activo/i.test(f.nombreAccion))).toBe(true);
    expect((await c.pedir(J, 'GET', '/api/auditoria')).statusCode).toBe(404);
  });
  it('usuarios: el último uso cuenta la actividad, no solo el ingreso', async () => {
    await app.db.query(`update usuarios set ultimo_ingreso = now() - interval '60 days' where id = $1`, [O.id]);
    const u = (await pedir(S, 'GET', '/api/usuarios')).find((x) => x.id === O.id);
    expect(Date.now() - Date.parse(u.ultimoUso)).toBeLessThan(864e5);
  });
  it('quien ve todos los moteles nunca lee «No tiene acceso»', async () => {
    const { rows: [d] } = await app.db.query(`insert into unidades (nombre, sigla, demostracion) values ('Presentación', 'PRE', true) returning id`);
    const { rows: [e] } = await app.db.query(`insert into equipos (unidad_id, clase_id, codigo, nombre, tipo) values ($1, $2, 'PRE-1', 'x', 'x') returning id`, [d.id, tv.id]);
    expect(await pedir(S, 'GET', `/api/activos/${e.id}`, undefined, 404)).toMatchObject({ error: expect.stringMatching(/No existe o fue eliminado/) });
    expect((await pedir(S, 'GET', '/api/reportes/999999', undefined, 404)).error).toMatch(/no existe o fue eliminado/i);
    // Quien sí tiene moteles limitados sigue sin acceso
    expect((await c.pedir(O, 'GET', `/api/activos/${e.id}`)).statusCode).toBe(403);
    await app.db.query('delete from equipos where id = $1', [e.id]);
    await app.db.query('delete from unidades where id = $1', [d.id]);
  });
});

describe('§13 seguridad, fotos y errores', () => {
  it('cabeceras de seguridad', async () => {
    const r = await app.inject({ method: 'GET', url: '/' });
    expect(r.headers['content-security-policy']).toMatch(/default-src 'self'.*frame-ancestors 'none'/);
    expect(r.headers['content-security-policy']).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(r.headers['permissions-policy']).toMatch(/camera=\(self\).*geolocation=\(\)/);
    expect(r.headers['strict-transport-security']).toBeUndefined(); // sin HTTPS no se promete HTTPS
  });
  it('la versión pequeña de una foto pesa menos y se guarda', async () => {
    const grande = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#0E6E78' } }).jpeg().toBuffer();
    const a = (await pedir(J, 'GET', '/api/activos/lista')).filas[0];
    const borde = 'xx1';
    const cuerpo = Buffer.concat([Buffer.from(`--${borde}\r\nContent-Disposition: form-data; name="tipo"\r\n\r\nfoto\r\n--${borde}\r\nContent-Disposition: form-data; name="archivo"; filename="f.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), grande, Buffer.from(`\r\n--${borde}--\r\n`)]);
    const s = await app.inject({ method: 'POST', url: `/api/activos/${a.id}/documentos`, payload: cuerpo, headers: { ...H, cookie: J.cookie, 'content-type': `multipart/form-data; boundary=${borde}` } });
    expect(s.statusCode, s.body).toBe(200);
    const foto = (await pedir(J, 'GET', '/api/activos/lista')).filas.find((x) => x.id === a.id).fotoId;
    const pedirFoto = (m) => app.inject({ method: 'GET', url: `/api/documentos/${foto}${m}`, headers: { cookie: J.cookie } });
    const [o, m] = [await pedirFoto(''), await pedirFoto('?m=1')];
    expect(m.headers['content-type']).toBe('image/jpeg');
    expect((await sharp(m.rawPayload).metadata()).width).toBe(480);
    expect(m.rawPayload.length).toBeLessThan(o.rawPayload.length);
    expect(fs.existsSync(path.join(dirFotos, 'miniaturas'))).toBe(true);
  });
  it('registro de errores: agrupa, avisa una vez, solo lo ve el Superadministrador', async () => {
    const e = { mensaje: 'No se pudo leer x de undefined', pantalla: '/activo/HOL-TV-0001', pila: 'Error\n at a.js' };
    await pedir(O, 'POST', '/api/errores', e); await pedir(J, 'POST', '/api/errores', { ...e, pantalla: '/activo/HOL-TV-0002' });
    const l = await pedir(S, 'GET', '/api/errores');
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ veces: 2, pantalla: '/activo/#', pendiente: true, usuario: 'Jefe Prueba' });
    expect((await pedir(S, 'GET', '/api/notificaciones')).filas.filter((n) => n.tipo === 'error_app')).toHaveLength(1);
    await pedir(S, 'POST', `/api/errores/${l[0].id}/revisado`);
    expect((await pedir(S, 'GET', '/api/errores'))[0].pendiente).toBe(false);
    expect((await c.pedir(J, 'GET', '/api/errores')).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/errores', headers: H, payload: e })).statusCode).toBe(401);
  });
  it('avisa si el respaldo falló o está viejo, una vez al día', async () => {
    const poner = (v) => app.db.query(`insert into ajustes (clave, valor) values ('respaldos', $1) on conflict (clave) do update set valor = excluded.valor`, [JSON.stringify(v)]);
    const hoy = hoyBogota(), ya = new Date().toISOString();
    expect(await avisarRespaldos(app.db, app.notificar, hoy)).toBe(0);
    await poner({ ultimo: { en: ya, ok: true }, prueba: { en: ya, ok: true } });
    expect(await avisarRespaldos(app.db, app.notificar, hoy)).toBe(0);
    await poner({ ultimo: { en: ya, ok: true }, prueba: { en: ya, ok: false, mensaje: 'el archivo está dañado' } });
    expect(await avisarRespaldos(app.db, app.notificar, hoy)).toBe(1);
    expect(await avisarRespaldos(app.db, app.notificar, hoy)).toBe(0);
    expect((await pedir(S, 'GET', '/api/sistema')).respaldos.prueba.ok).toBe(false);
  });
});

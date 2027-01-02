// Fase 5 (sección 9): Superadministrador oculto, roles y permisos configurables, sesiones por computador y celular,
// alertas de ingreso y verificación en dos pasos. Datos de prueba ficticios.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { crearApp } from '../src/app.js';
import { URL, H, CLAVE, cliente } from './ayuda.js';
import { codigoTotp, verificarTotp, nuevoSecreto } from '../src/totp.js';
import { tipoEquipo, claveFuerte } from '../src/auth.js';

const CELULAR = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
const CELULAR2 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';

let app, c, G, Ge, J, O, A, R, ald, hol, hab, cat;
const valorCookie = (r, n) => r.cookies.find((x) => x.name === n)?.value;

/** Ingresa como un equipo concreto (navegador + cookie de equipo), igual que un celular o un computador reales. */
async function ingresar(usuario, clave, { ua = PC, equipo = null } = {}) {
  const cookie = equipo ? `logbook_equipo=${equipo}` : '';
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { ...H, 'user-agent': ua, cookie }, payload: { usuario, clave } });
  const eq = valorCookie(r, 'logbook_equipo') || equipo;
  const ses = valorCookie(r, 'logbook_sesion');
  return { r, equipo: eq, ua, cookie: `logbook_sesion=${ses}; logbook_equipo=${eq}` };
}
const pedir = (s, method, url, payload) => app.inject({ method, url, payload, headers: { ...H, cookie: s.cookie, 'user-agent': s.ua || PC } });

beforeAll(async () => {
  const cl = new pg.Client(URL);
  await cl.connect();
  await cl.query('drop schema public cascade; create schema public;');
  await cl.end();
  const dirFotos = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-seg-'));
  // Esta prueba deja la verificación en dos pasos del Superadministrador encendida, como en producción
  app = await crearApp({ databaseUrl: URL, logger: false, admin: { usuario: 'admin.sistema', clave: 'Inicial123' }, dirFotos, tareas: false, push: false });
  c = cliente(app);
});
afterAll(async () => { await app?.close(); });

describe('Superadministrador', () => {
  it('entra por la misma pantalla y debe configurar la app autenticadora', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: 'admin.sistema', clave: 'Inicial123' } });
    expect(r.statusCode).toBe(200);
    const j = r.json();
    expect(j).toMatchObject({ dosPasos: 'configurar' });
    expect(j.uri).toMatch(/^otpauth:\/\/totp\/Logbook/);
    expect(valorCookie(r, 'logbook_sesion')).toBeUndefined(); // sin código no hay sesión
    const mal = await app.inject({ method: 'POST', url: '/api/auth/dos-pasos', headers: H, payload: { reto: j.reto, codigo: '000000' } });
    expect(mal.statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/api/auth/dos-pasos', headers: H, payload: { reto: j.reto, codigo: codigoTotp(j.secreto) } });
    expect(ok.statusCode, ok.body).toBe(200);
    G = { cookie: `logbook_sesion=${valorCookie(ok, 'logbook_sesion')}`, secreto: j.secreto };
    // Clave fuerte obligatoria
    expect((await c.pedir(G, 'PUT', '/api/auth/clave', { actual: 'Inicial123', nueva: 'Corta12345' })).statusCode).toBe(400);
    expect((await c.pedir(G, 'PUT', '/api/auth/clave', { actual: 'Inicial123', nueva: CLAVE })).statusCode).toBe(200);
    // El siguiente ingreso ya pide el código (siempre, aunque el equipo sea conocido)
    const r2 = (await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: 'admin.sistema', clave: CLAVE } })).json();
    expect(r2).toEqual({ dosPasos: 'codigo', reto: expect.any(String) });
  });
  it('prepara la empresa y no aparece en listas ni en asignaciones', async () => {
    ald = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Aladdin', sigla: 'ALD' })).json();
    hol = (await c.pedir(G, 'POST', '/api/unidades', { nombre: 'Motel Hollywood', sigla: 'HOL' })).json();
    await c.pedir(G, 'POST', '/api/ubicaciones/lote', { unidadId: ald.id, clase: 'habitacion', nombres: ['101', '102'] });
    cat = (await c.pedir(G, 'GET', '/api/catalogo')).json();
    hab = cat.ubicaciones.find((u) => u.unidadId === ald.id && u.nombre === '101');
    Ge = await c.crearUsuario(G, { usuario: 'gerente.s', nombre: 'Gerente S', rol: 'gerencia' });
    J = await c.crearUsuario(G, { usuario: 'jefe.s', nombre: 'Jefe S', rol: 'jefe', todas: true });
    O = await c.crearUsuario(G, { usuario: 'tecnico.s', nombre: 'Técnico S', rol: 'operador', unidades: [ald.id] });
    A = await c.crearUsuario(G, { usuario: 'admin.ald', nombre: 'Admin Aladdin', rol: 'admin', unidades: [ald.id] });
    R = await c.crearUsuario(G, { usuario: 'recepcion.s', nombre: 'Recepción S', rol: 'recepcion', unidades: [ald.id] });
    const lista = (await c.pedir(G, 'GET', '/api/usuarios')).json();
    expect(lista.map((u) => u.usuario)).not.toContain('admin.sistema');
    const resp = (await c.pedir(J, 'GET', `/api/responsables?unidad=${ald.id}`)).json();
    expect(resp.map((x) => x.nombre).sort()).toEqual(['Jefe S', 'Técnico S']);
    // 12.11.2 No hace acciones operativas (reportar, tomar, iniciar…): no puede quedar como responsable
    const f = await c.foto(J);
    expect((await c.pedir(G, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cat.categorias[0].id, titulo: 'Prueba del sistema', prioridad: 'normal', fotos: [f] })).statusCode).toBe(403);
    const rep = (await c.pedir(J, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cat.categorias[0].id, titulo: 'Prueba del sistema', prioridad: 'normal', fotos: [f] })).json();
    for (const accion of ['tomar', 'iniciar']) expect((await c.pedir(G, 'POST', `/api/reportes/${rep.id}/${accion}`, {})).statusCode).not.toBe(200);
    const d = (await c.pedir(G, 'GET', `/api/reportes/${rep.id}`)).json();
    expect(d.acciones).toEqual([]);
    expect(JSON.stringify(d)).not.toMatch(/admin\.sistema/);
  });
  it('gerencia ya no administra: sin usuarios, roles, auditoría, empresa ni catálogos (9.5)', async () => {
    for (const [m, u] of [['GET', '/api/usuarios'], ['GET', '/api/roles'], ['GET', '/api/auditoria'], ['GET', '/api/permisos']]) {
      expect((await c.pedir(Ge, m, u)).statusCode).toBe(404);
    }
    expect((await c.pedir(Ge, 'PUT', '/api/empresa', { nit: '1' })).statusCode).toBe(403);
    expect((await c.pedir(Ge, 'POST', '/api/unidades', { nombre: 'Otro', sigla: 'OTR' })).statusCode).toBe(404);
    const yo = (await c.pedir(Ge, 'GET', '/api/auth/yo')).json().usuario;
    expect(yo.permisos).toContain('informes.costos');
    expect(yo.permisos).not.toContain('pendientes.trabajar');
    expect(yo.todas).toBe(true);
  });
});

describe('roles y permisos', () => {
  it('quitar «Verificar» a Recepción aplica de inmediato, sin volver a entrar', async () => {
    const f = await c.foto(O);
    const rep = (await c.pedir(R, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cat.categorias[0].id, titulo: 'Grifo suelto', prioridad: 'normal', fotos: [await c.foto(R)] })).json();
    await c.pedir(O, 'POST', `/api/reportes/${rep.id}/iniciar`, {});
    await c.pedir(O, 'POST', `/api/reportes/${rep.id}/terminar`, { nota: 'Ajustado', fotos: [f] });
    const roles = (await c.pedir(G, 'GET', '/api/roles')).json();
    const rec = roles.find((x) => x.codigo === 'recepcion');
    expect(rec.permisos).toContain('pendientes.verificar');
    expect((await c.pedir(G, 'PUT', '/api/roles/recepcion', { permisos: rec.permisos.filter((p) => p !== 'pendientes.verificar') })).statusCode).toBe(200);
    expect((await c.pedir(R, 'GET', '/api/auth/yo')).json().usuario.permisos).not.toContain('pendientes.verificar');
    expect((await c.pedir(R, 'POST', `/api/reportes/${rep.id}/verificar`, {})).statusCode).toBe(400);
    expect((await c.pedir(G, 'PUT', '/api/roles/recepcion', { permisos: rec.permisos })).statusCode).toBe(200);
    expect((await c.pedir(R, 'POST', `/api/reportes/${rep.id}/verificar`, {})).statusCode).toBe(200);
    const a = (await c.pedir(G, 'GET', '/api/auditoria?accion=rol_editado')).json().filas;
    expect(a[0].detalle).toBe('Recepción · dio «Verificar»');
  });
  it('bloquear el rol de técnicos les quita el acceso a todos; al desbloquear vuelven', async () => {
    expect((await c.pedir(G, 'POST', '/api/roles/operador/bloqueo', { bloqueado: true })).statusCode).toBe(400); // pide motivo
    expect((await c.pedir(G, 'POST', '/api/roles/operador/bloqueo', { bloqueado: true, motivo: 'Cambio de contratista' })).statusCode).toBe(200);
    const r = await c.pedir(O, 'GET', '/api/catalogo');
    expect(r.statusCode).toBe(401);
    expect(r.json()).toMatchObject({ codigo: 'sesion_cerrada', error: expect.stringMatching(/bloqueado/) });
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: 'tecnico.s', clave: CLAVE } })).statusCode).toBe(423);
    expect((await c.pedir(G, 'POST', '/api/roles/operador/bloqueo', { bloqueado: false })).statusCode).toBe(200);
    expect((await c.pedir(O, 'GET', '/api/catalogo')).statusCode).toBe(200);
  });
  it('un técnico puntual recibe «Imprimir etiquetas QR» sin cambiar de rol', async () => {
    expect((await c.pedir(O, 'GET', `/api/activos/etiquetas.pdf?unidad=${ald.id}`)).statusCode).toBe(403);
    const u = (await c.pedir(G, 'PUT', `/api/usuarios/${O.id}`, { permisosMas: ['activos.etiquetas', 'no.existe'] })).json();
    expect(u).toMatchObject({ rol: 'operador', personalizados: true, permisosMas: ['activos.etiquetas'] });
    expect(u.permisos).toContain('activos.etiquetas');
    expect((await c.pedir(O, 'GET', `/api/activos/etiquetas.pdf?unidad=${ald.id}`)).statusCode).toBe(200);
    // Quitar un permiso del rol solo a esa persona
    const u2 = (await c.pedir(G, 'PUT', `/api/usuarios/${O.id}`, { permisosMenos: ['chequeo.hacer'] })).json();
    expect(u2.permisos).not.toContain('chequeo.hacer');
    expect((await c.pedir(G, 'GET', '/api/auditoria?accion=permisos_usuario')).json().filas.length).toBeGreaterThan(0);
  });
  it('roles nuevos, con copia de permisos, y topes por unidad', async () => {
    const r = (await c.pedir(G, 'POST', '/api/roles', { nombre: 'Supervisor nocturno', copiarDe: 'jefe' })).json();
    expect(r).toMatchObject({ codigo: 'supervisor_nocturno', nombre: 'Supervisor nocturno' });
    expect(r.permisos).toContain('pendientes.asignar');
    expect((await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'admin.ald2', nombre: 'Otro Admin', rol: 'admin', unidades: [ald.id] })).json().error).toMatch(/ya tiene su administrador/);
    expect((await c.pedir(G, 'POST', '/api/usuarios', { usuario: 'admin.hol', nombre: 'Admin Hollywood', rol: 'admin', unidades: [hol.id] })).statusCode).toBe(200);
  });
  it('bloqueo temporal de un usuario, con motivo y fecha de fin', async () => {
    const s = await c.crearUsuario(G, { usuario: 'temporal.s', nombre: 'Temporal S', rol: 'recepcion', unidades: [ald.id] });
    expect((await c.pedir(G, 'POST', `/api/usuarios/${s.id}/bloqueo`, { bloqueado: true, motivo: 'Vacaciones', hasta: '2099-01-01' })).json()).toMatchObject({ suspendido: true });
    const r = await c.pedir(s, 'GET', '/api/catalogo');
    expect(r.statusCode).toBe(401);
    const ing = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: 'temporal.s', clave: CLAVE } });
    expect(ing.statusCode).toBe(423);
    expect(ing.json().error).toMatch(/bloqueado hasta el 01\/01\/2099/);
    await c.pedir(G, 'POST', `/api/usuarios/${s.id}/bloqueo`, { bloqueado: false });
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: 'temporal.s', clave: CLAVE } })).statusCode).toBe(200);
  });
});

describe('sesiones: un computador y un celular, sin vencimiento (9.6)', () => {
  let cel1, pc;
  it('el jefe mantiene el computador y el celular abiertos a la vez, por años', async () => {
    pc = await ingresar('jefe.s', CLAVE, { ua: PC });
    cel1 = await ingresar('jefe.s', CLAVE, { ua: CELULAR });
    expect((await pedir(pc, 'GET', '/api/auth/yo')).statusCode).toBe(200);
    expect((await pedir(cel1, 'GET', '/api/auth/yo')).statusCode).toBe(200);
    const { rows } = await app.db.query(`select tipo, expira > now() + interval '5 years' as larga from sesiones s join usuarios u on u.id = s.usuario_id where u.usuario = 'jefe.s' and s.equipo is not null`);
    expect(rows.map((x) => x.tipo).sort()).toEqual(['celular', 'computador']);
    expect(rows.every((x) => x.larga)).toBe(true);
    expect(tipoEquipo(CELULAR)).toBe('celular');
    expect(tipoEquipo(PC)).toBe('computador');
  });
  it('entrar en un segundo celular cierra el primero, con mensaje y auditoría', async () => {
    const cel2 = await ingresar('jefe.s', CLAVE, { ua: CELULAR2 });
    expect(cel2.r.json()).toMatchObject({ ok: true, nuevo: true });
    const r = await pedir(cel1, 'GET', '/api/auth/yo');
    expect(r.statusCode).toBe(401);
    expect(r.json()).toMatchObject({ codigo: 'sesion_cerrada' });
    expect(r.json().error).toMatch(/^Su sesión se cerró porque ingresó en otro dispositivo el \d{2}\/\d{2}\/\d{4} a las /);
    expect((await pedir(pc, 'GET', '/api/auth/yo')).statusCode).toBe(200); // el computador sigue
    const a = (await c.pedir(G, 'GET', '/api/auditoria?accion=sesion_cerrada_otro_dispositivo')).json().filas;
    expect(a[0].detalle).toBe('Se cerró: Android · Chrome');
    // Alerta de ingreso desde un dispositivo nuevo: ya no va a Avisos (12.9.1), queda en el panel del Superadministrador
    expect((await pedir(pc, 'GET', '/api/notificaciones')).json().filas.some((x) => x.tipo === 'ingreso_nuevo')).toBe(false);
    expect((await c.pedir(G, 'GET', '/api/usuarios/ingresos-nuevos')).json().some((x) => x.usuario === 'jefe.s')).toBe(true);
    // Volver a entrar desde el mismo celular no cuenta como dispositivo nuevo
    const otra = await ingresar('jefe.s', CLAVE, { ua: CELULAR2, equipo: cel2.equipo });
    expect(otra.r.json().nuevo).toBe(false);
  });
  it('la administración ve las sesiones y cierra cualquiera a distancia; puede dar más cupos', async () => {
    const ses = (await c.pedir(G, 'GET', `/api/usuarios/${J.id}/sesiones`)).json();
    expect(ses.length).toBeGreaterThanOrEqual(2);
    const delPc = ses.find((s) => s.tipo === 'computador' && s.dispositivo === 'Windows · Chrome');
    expect((await c.pedir(G, 'DELETE', `/api/usuarios/${J.id}/sesiones/${delPc.ref}`)).statusCode).toBe(200);
    const r = await pedir(pc, 'GET', '/api/auth/yo');
    expect(r.json().error).toMatch(/administración del sistema cerró/);
    // Recepción con dos celulares
    await c.pedir(G, 'PUT', `/api/usuarios/${R.id}`, { sesionesCelular: 2 });
    const a = await ingresar('recepcion.s', CLAVE, { ua: CELULAR });
    const b = await ingresar('recepcion.s', CLAVE, { ua: CELULAR2 });
    expect((await pedir(a, 'GET', '/api/auth/yo')).statusCode).toBe(200);
    expect((await pedir(b, 'GET', '/api/auth/yo')).statusCode).toBe(200);
    const tercero = await ingresar('recepcion.s', CLAVE, { ua: CELULAR });
    expect((await pedir(a, 'GET', '/api/auth/yo')).statusCode).toBe(401); // se cierra la más antigua
    expect((await pedir(tercero, 'GET', '/api/auth/yo')).statusCode).toBe(200);
  });
  it('«No fui yo» cierra esa sesión, bloquea la cuenta y avisa a la administración', async () => {
    const mia = await ingresar('tecnico.s', CLAVE, { ua: PC });
    const intruso = await ingresar('tecnico.s', CLAVE, { ua: CELULAR });
    const ref = (await pedir(mia, 'GET', '/api/auth/sesiones')).json().find((x) => !x.actual).ref;
    expect((await pedir(mia, 'POST', '/api/auth/no-fui-yo', { ref })).statusCode).toBe(200);
    expect((await pedir(intruso, 'GET', '/api/auth/yo')).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { usuario: 'tecnico.s', clave: CLAVE } })).statusCode).toBe(423);
    expect((await c.pedir(G, 'GET', '/api/usuarios/ingresos-nuevos')).json().some((x) => x.noFuiYo && x.usuario === 'tecnico.s')).toBe(true);
    expect((await c.pedir(G, 'GET', '/api/auditoria?accion=no_fui_yo')).json().filas).toHaveLength(1);
    await c.pedir(G, 'POST', `/api/usuarios/${O.id}/bloqueo`, { bloqueado: false });
  });
  it('verificación en dos pasos por usuario: pide código solo en equipos nuevos', async () => {
    await c.pedir(G, 'PUT', `/api/usuarios/${A.id}`, { dosPasos: true });
    const primero = await ingresar('admin.ald', CLAVE, { ua: PC });
    const j = primero.r.json();
    expect(j.dosPasos).toBe('configurar');
    const ok = await app.inject({ method: 'POST', url: '/api/auth/dos-pasos', headers: { ...H, cookie: `logbook_equipo=${primero.equipo}`, 'user-agent': PC }, payload: { reto: j.reto, codigo: codigoTotp(j.secreto) } });
    expect(ok.statusCode, ok.body).toBe(200);
    // Mismo equipo: entra directo
    const mismo = await ingresar('admin.ald', CLAVE, { ua: PC, equipo: primero.equipo });
    expect(mismo.r.json()).toMatchObject({ ok: true });
    // Equipo nuevo: pide el código
    expect((await ingresar('admin.ald', CLAVE, { ua: CELULAR })).r.json()).toEqual({ dosPasos: 'codigo', reto: expect.any(String) });
    // Reiniciar la verificación: la próxima vez la configura de nuevo
    await c.pedir(G, 'POST', `/api/usuarios/${A.id}/dos-pasos/reiniciar`);
    expect((await ingresar('admin.ald', CLAVE, { ua: PC, equipo: primero.equipo })).r.json().dosPasos).toBe('configurar');
  });
  it('la sesión del Superadministrador se cierra por inactividad', async () => {
    await app.db.query(`update sesiones set ultima_actividad = now() - interval '31 minutes' where usuario_id = (select id from usuarios where rol = 'superadmin')`);
    const r = await c.pedir(G, 'GET', '/api/usuarios');
    expect(r.statusCode).toBe(401);
    expect(r.json().error).toMatch(/inactividad/);
  });
});

describe('códigos TOTP y claves', () => {
  it('RFC 6238 y tolerancia de un paso', () => {
    expect(codigoTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59000)).toBe('287082');
    const s = nuevoSecreto();
    const t = Date.now();
    expect(verificarTotp(s, codigoTotp(s, t - 30000), t)).toBe(true);
    expect(verificarTotp(s, codigoTotp(s, t - 120000), t)).toBe(false);
    expect(verificarTotp(s, 'abc', t)).toBe(false);
    expect(claveFuerte('Clave.Nueva-2026')).toBe(true);
    expect(claveFuerte('clavesinmayus1!')).toBe(false);
  });
});

describe('escalamiento de pendientes sin responsable (10.2.2)', () => {
  it('un Muy urgente sin asignar avisa a gerencia y jefe después de 1 hora, una vez por día', async () => {
    const rep = (await c.pedir(Ge, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cat.categorias[0].id, titulo: 'Inundación', prioridad: 'muy_urgente', fotos: [await c.foto(Ge)] })).json();
    expect(await app.tareas.ejecutar()).toMatchObject({ escalados: 0 });
    await app.db.query(`update reportes set creado = now() - interval '61 minutes' where id = $1`, [rep.id]);
    expect((await app.tareas.ejecutar()).escalados).toBe(1);
    expect((await app.tareas.ejecutar()).escalados).toBe(0);
    const { rows } = await app.db.query(`select u.usuario from notificaciones n join usuarios u on u.id = n.usuario_id where n.reporte_id = $1 and n.tipo = 'sin_asignar' order by 1`, [rep.id]);
    expect(rows.map((x) => x.usuario)).toEqual(['gerente.s', 'jefe.s']);
    // Al día siguiente, si sigue sin responsable, vuelve a avisar
    await app.db.query(`update reportes set escalado_en = escalado_en - 1, creado = now() - interval '50 hours' where id = $1`, [rep.id]);
    expect((await app.tareas.ejecutar()).escalados).toBe(1);
    // 12.9.2 Un solo aviso por pendiente: se actualiza («hace 2 días») y vuelve a quedar sin leer
    const avisos = (await c.pedir(Ge, 'GET', '/api/notificaciones?grupo=pendientes')).json();
    const mios = avisos.filas.filter((x) => x.reporteId === rep.id && x.tipo === 'sin_asignar');
    expect(mios).toHaveLength(1);
    expect(mios[0]).toMatchObject({ veces: 2, leida: false, resuelta: false, unidad: 'Motel Aladdin' });
    expect(mios[0].texto).toMatch(/hace 2 días/);
    expect((await c.pedir(Ge, 'GET', '/api/notificaciones?grupo=cronograma')).json().filas).toHaveLength(0);
    // Marcar uno como leído
    await c.pedir(Ge, 'POST', '/api/notificaciones/leer', { ids: [mios[0].id] });
    expect((await c.pedir(Ge, 'GET', '/api/notificaciones?noLeidas=1')).json().filas.some((x) => x.id === mios[0].id)).toBe(false);
    // 12.9.4 Al asignarlo, el aviso queda resuelto
    const J2 = await ingresar('jefe.s', CLAVE, { ua: PC }); // la sesión anterior del jefe se cerró en otra prueba
    expect((await pedir(J2, 'POST', `/api/reportes/${rep.id}/tomar`, {})).statusCode).toBe(200);
    const despues = (await c.pedir(Ge, 'GET', '/api/notificaciones')).json().filas.find((x) => x.id === mios[0].id);
    expect(despues).toMatchObject({ resuelta: true, leida: true });
  });
});

describe('limpieza de datos de prueba (12.10)', () => {
  it('borra los pendientes pedidos con sus fotos e historial, reinicia la numeración y queda en auditoría', async () => {
    const { eliminarReportes, normalizarCodigo } = await import('../src/limpieza.js');
    expect(normalizarCodigo('ald-3')).toBe('ALD-0003');
    const { rows } = await app.db.query(`select codigo from reportes r join unidades u on u.id = r.unidad_id where u.sigla = 'ALD' order by numero`);
    const codigos = rows.map((x) => x.codigo);
    expect(codigos.length).toBeGreaterThan(0);
    const r = await eliminarReportes(app.db, [...codigos, 'ALD-9999']);
    expect(r.borrados.sort()).toEqual(codigos.sort());
    expect(r.noEncontrados).toEqual(['ALD-9999']);
    expect(r.consecutivos).toEqual([{ sigla: 'ALD', siguiente: 'ALD-0001' }]);
    const { rows: [n] } = await app.db.query(`select (select count(*) from reportes)::int as r, (select count(*) from reporte_fotos where reporte_id is not null)::int as f`);
    expect(n).toEqual({ r: 0, f: 0 });
    const J2 = await ingresar('jefe.s', CLAVE, { ua: PC });
    const nuevo = (await pedir(J2, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cat.categorias[0].id, titulo: 'Real', prioridad: 'normal', fotos: [await c.foto(J2)] })).json();
    expect(nuevo.codigo).toBe('ALD-0001');
    const { rows: au } = await app.db.query(`select detalle from auditoria where accion = 'datos_prueba_eliminados'`);
    expect(au).toHaveLength(1);
    expect(au[0].detalle.pendientes.sort()).toEqual(codigos.sort());
  });
  it('«borrar todos» deja usuarios, habitaciones y activos como estaban, y respeta lo que llegó después del resumen', async () => {
    const { eliminarReportes, resumenReportes } = await import('../src/limpieza.js');
    const { borrarFoto } = await import('../src/miniaturas.js');
    const { describirAuditoria, nombreAccion } = await import('../src/logic/auditoria.js');
    const q = async (sql, p) => (await app.db.query(sql, p)).rows;
    const J2 = await ingresar('jefe.s', CLAVE, { ua: PC });
    const claseId = cat.clasesActivo.find((x) => x.sigla === 'SC').id;
    const eq = (await c.pedir(Ge, 'POST', '/api/activos', { unidadId: hab.unidadId, ubicacionId: hab.id, claseId, nombre: 'Secadora de prueba' })).json();
    expect(eq.id, JSON.stringify(eq)).toBeTruthy();
    const nuevo = async (d = {}) => (await pedir(J2, 'POST', '/api/reportes', { ubicacionId: hab.id, categoriaId: cat.categorias[0].id, titulo: 'Ejemplo', prioridad: 'normal', fotos: [await c.foto(J2)], ...d })).json();
    const a = await nuevo({ equipoId: eq.id, fueraDeServicio: true, prioridad: 'muy_urgente' }), b = await nuevo();
    await pedir(J2, 'POST', `/api/reportes/${a.id}/tomar`, {});
    await pedir(J2, 'POST', `/api/reportes/${a.id}/comentarios`, { texto: 'Falta una pieza' });
    expect((await q('select estado from equipos where id = $1', [eq.id]))[0].estado).toBe('en_reparacion');
    const quedan = async () => (await q(`select (select count(*) from usuarios)::int as u, (select count(*) from ubicaciones)::int as l, (select count(*) from equipos)::int as e,
      (select count(*) from rutinas)::int as r, (select count(*) from unidades)::int as m, (select count(*) from repuestos)::int as p`))[0];
    const antes = await quedan();

    const res = await resumenReportes(app.db);
    expect(res.total).toBe((await q('select count(*)::int as n from reportes'))[0].n);
    expect(res.ultimo).toBe(b.id);
    const despues = await nuevo(); // llega mientras la persona confirma
    await expect(eliminarReportes(app.db, { todos: true })).rejects.toThrow('hasta cuál');
    const r = await eliminarReportes(app.db, { todos: true, hasta: res.ultimo });
    expect(r.borrados).toHaveLength(res.total);
    expect((await q('select id from reportes')).map((x) => x.id)).toEqual([despues.id]);
    expect((await pedir(J2, 'GET', `/api/reportes/${despues.id}`)).statusCode).toBe(200);

    await eliminarReportes(app.db, { todos: true, hasta: despues.id });
    expect(await resumenReportes(app.db)).toMatchObject({ total: 0, ultimo: 0, filas: [] });
    for (const t of ['reportes', 'bloqueos', 'comentarios', 'reporte_historial', 'materiales', 'acciones_deshacer']) expect((await q(`select count(*)::int as n from ${t}`))[0].n, t).toBe(0);
    expect(await quedan()).toEqual(antes);
    expect((await q('select estado from equipos where id = $1', [eq.id]))[0].estado).toBe('operativo');
    expect(await q(`select descripcion from activo_historial where equipo_id = $1 and datos->>'automatico' = 'true'`, [eq.id])).toEqual([]);
    expect((await nuevo()).codigo).toBe('ALD-0001');

    const { rows: [au] } = await app.db.query(`select detalle from auditoria where accion = 'datos_prueba_eliminados' order by id desc limit 1`);
    expect(nombreAccion('datos_prueba_eliminados')).toBe('Borró datos de ejemplo');
    expect(describirAuditoria('datos_prueba_eliminados', au.detalle)).toContain('Todos los reportes de daños hasta ese momento: 1');

    // Del disco se van la foto y sus versiones pequeñas; nada por fuera de la carpeta
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-borrar-'));
    const archivos = ['2027/x.jpg', 'miniaturas/2027/x.jpg', 'miniaturas/media/2027/x.jpg', 'miniaturas/tarjeta/2027/x.jpg', '2027/y.jpg'];
    for (const f of archivos) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'x'); }
    await borrarFoto(dir, '2027/x.jpg');
    await borrarFoto(path.join(dir, 'miniaturas'), '../2027/y.jpg');
    expect(archivos.filter((f) => fs.existsSync(path.join(dir, f)))).toEqual(['2027/y.jpg']);
  });
});

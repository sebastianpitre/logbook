import { describe, it, expect } from 'vitest';
import { ACCIONES, accionesDisponibles, motivoNoPuede, siguienteEstado, validarAccion } from '../src/logic/flujo.js';
import { semaforo, tiempoEspera, tiempoPropio, cumplio, duracionUnion, compararTablero } from '../src/logic/tiempos.js';
import { duracion, fechaBogota, formatoFecha, formatoFechaHora, inicioDia, lunesDe, siguienteFecha, sumarMeses, esFechaValida } from '../src/logic/fechas.js';
import { calcularIndicadores, mediana, promedio, agrupacionPara, clavesSerie, pendientesDe } from '../src/logic/indicadores.js';
import { leerPlaca } from '../src/logic/placa.js';
import { activoUnico, frasesArreglo, frasesDano } from '../src/logic/frases.js';
import { leerTabla, rolDesdeTexto, validarImportacion } from '../src/logic/importar.js';
import { quitarMetadatos, tieneExif, esJpeg } from '../src/logic/jpeg.js';
import { cedulaValida, codigoReporte, ESTADOS, PRIORIDADES_INICIALES, siglaValida, usuarioValido, limpiarUsuario } from '../src/logic/constantes.js';
import { plural, dispositivo } from '../src/logic/texto.js';
import { veUnidad, P, OPERATIVOS, permisosEfectivos, permisosPorDefecto, CLAVES } from '../src/logic/permisos.js';

const H = 3600e3;
const op = { id: 5, rol: 'operador' };
const otroOp = { id: 6, rol: 'operador' };
const jefe = { id: 2, rol: 'jefe' };
const ger = { id: 1, rol: 'gerencia' };
const adm = { id: 3, rol: 'admin' };
const rec = { id: 4, rol: 'recepcion' };

describe('flujo de estados', () => {
  it('cada acción lleva al estado correcto', () => {
    expect(siguienteEstado('asignar', 'reportado')).toBe('asignado');
    expect(siguienteEstado('asignar', 'en_proceso')).toBe('en_proceso'); // reasignar no cambia el estado
    expect(siguienteEstado('tomar', 'reportado')).toBe('asignado');
    expect(siguienteEstado('iniciar', 'asignado')).toBe('en_proceso');
    expect(siguienteEstado('esperar', 'en_proceso')).toBe('en_espera');
    expect(siguienteEstado('reanudar', 'en_espera')).toBe('en_proceso');
    expect(siguienteEstado('terminar', 'en_proceso')).toBe('terminado');
    expect(siguienteEstado('verificar', 'terminado')).toBe('verificado');
    expect(siguienteEstado('reabrir', 'terminado')).toBe('reabierto');
    expect(siguienteEstado('anular', 'reportado')).toBe('anulado');
    expect(siguienteEstado('prioridad', 'asignado')).toBe('asignado');
  });

  it('el operador solo trabaja lo suyo', () => {
    const r = { estado: 'asignado', responsableId: 5 };
    expect(motivoNoPuede('iniciar', r, op)).toBeNull();
    expect(motivoNoPuede('iniciar', r, otroOp)).toMatch(/otra persona/);
    expect(motivoNoPuede('terminar', { estado: 'en_proceso', responsableId: 5 }, otroOp)).toMatch(/otra persona/);
    expect(motivoNoPuede('esperar', { estado: 'en_proceso', responsableId: 5 }, op)).toBeNull();
    // el jefe puede actuar sobre cualquiera
    expect(motivoNoPuede('terminar', { estado: 'en_proceso', responsableId: 5 }, jefe)).toBeNull();
  });

  it('el operador puede iniciar algo reportado sin asignar y queda como responsable', () => {
    const v = validarAccion('iniciar', { estado: 'reportado', responsableId: null }, op);
    expect(v).toEqual({ estado: 'en_proceso', responsableId: 5 });
  });

  it('solo jefe y gerencia asignan; el operador no', () => {
    expect(motivoNoPuede('asignar', { estado: 'reportado' }, op)).toMatch(/permiso/);
    expect(motivoNoPuede('asignar', { estado: 'reportado' }, adm)).toMatch(/permiso/);
    expect(validarAccion('asignar', { estado: 'reportado' }, jefe, {})).toEqual({ error: 'Elija a quién se asigna.' });
    expect(validarAccion('asignar', { estado: 'reportado' }, jefe, { responsableId: 9 })).toEqual({ estado: 'asignado', responsableId: 9 });
  });

  it('verificar: administrador, recepción, jefe o gerencia; nunca el operador', () => {
    const t = { estado: 'terminado', responsableId: 5 };
    for (const u of [adm, rec, jefe, ger]) expect(motivoNoPuede('verificar', t, u)).toBeNull();
    expect(motivoNoPuede('verificar', t, op)).toMatch(/su propio trabajo/);
    expect(motivoNoPuede('verificar', { ...t, responsableId: 99 }, op)).toMatch(/permiso/);
    expect(motivoNoPuede('verificar', { estado: 'en_proceso' }, adm)).toMatch(/No se puede/);
  });

  it('terminar exige nota y al menos una foto', () => {
    const r = { estado: 'en_proceso', responsableId: 5 };
    expect(validarAccion('terminar', r, op, { fotos: [1] }).error).toMatch(/nota/);
    expect(validarAccion('terminar', r, op, { nota: 'Cambié el empaque', fotos: [] }).error).toMatch(/foto/);
    expect(validarAccion('terminar', r, op, { nota: 'x', fotos: [1, 2, 3, 4] }).error).toMatch(/Máximo/);
    expect(validarAccion('terminar', r, op, { nota: 'Cambié el empaque', fotos: [1] })).toEqual({ estado: 'terminado', responsableId: 5 });
  });

  it('espera, reapertura y anulación piden motivo o comentario', () => {
    expect(validarAccion('esperar', { estado: 'en_proceso', responsableId: 5 }, op, {}).error).toMatch(/motivo/);
    expect(validarAccion('reabrir', { estado: 'verificado' }, adm, { comentario: '  ' }).error).toMatch(/por qué/);
    expect(validarAccion('reabrir', { estado: 'terminado' }, adm, { comentario: 'Sigue goteando' }).error).toMatch(/foto/);
    expect(validarAccion('reabrir', { estado: 'terminado', responsableId: 5 }, adm, { fotos: [1] }).error).toMatch(/sigue dañado/);
    expect(validarAccion('reabrir', { estado: 'terminado', responsableId: 5 }, adm, { fotos: [1], comentario: 'Sigue goteando' })).toEqual({ estado: 'reabierto', responsableId: 5 });
    expect(validarAccion('anular', { estado: 'reportado' }, adm, {}).error).toMatch(/motivo/);
  });

  it('anular: solo administrador o gerencia (tabla 9.3), y nunca algo ya cerrado', () => {
    expect(motivoNoPuede('anular', { estado: 'reportado' }, jefe)).toMatch(/permiso/);
    expect(motivoNoPuede('anular', { estado: 'reportado' }, rec)).toMatch(/permiso/);
    expect(motivoNoPuede('anular', { estado: 'reportado' }, op)).toMatch(/permiso/);
    expect(motivoNoPuede('anular', { estado: 'verificado' }, ger)).toMatch(/No se puede/);
    expect(motivoNoPuede('anular', { estado: 'anulado' }, ger)).toMatch(/No se puede/);
  });

  it('recepción solo reabre lo terminado, no lo verificado', () => {
    expect(motivoNoPuede('reabrir', { estado: 'terminado' }, rec)).toBeNull();
    expect(motivoNoPuede('reabrir', { estado: 'verificado' }, rec)).toMatch(/Recepción/);
    expect(motivoNoPuede('reabrir', { estado: 'verificado' }, adm)).toBeNull();
  });

  it('ningún estado cerrado permite trabajar, y toda acción con estados usa estados válidos', () => {
    for (const a of Object.values(ACCIONES)) for (const e of a.de || []) expect(ESTADOS).toContain(e);
    expect(accionesDisponibles({ estado: 'anulado' }, ger)).toEqual([]);
    expect(accionesDisponibles({ estado: 'verificado' }, ger)).toEqual(['reabrir']);
    expect(accionesDisponibles({ estado: 'reportado' }, rec)).toEqual([]);
    expect(accionesDisponibles({ estado: 'reportado', responsableId: null }, op)).toEqual(['tomar', 'iniciar']);
  });

  it('cambiar prioridad: jefe y gerencia, y debe ser distinta', () => {
    expect(motivoNoPuede('prioridad', { estado: 'asignado' }, op)).toMatch(/permiso/);
    expect(validarAccion('prioridad', { estado: 'asignado', prioridad: 'normal' }, jefe, { prioridad: 'normal' }).error).toMatch(/ya tiene/);
    expect(validarAccion('prioridad', { estado: 'asignado', prioridad: 'normal' }, jefe, { prioridad: 'urgente' }).estado).toBe('asignado');
  });
});

describe('semáforo y tiempos', () => {
  const creado = Date.UTC(2026, 0, 10, 15);
  it('a tiempo, por vencer (más del 75 %) y vencido', () => {
    const r = { creado, horasObjetivo: 4, estado: 'reportado' };
    expect(semaforo(r, creado + 2 * H).estado).toBe('a_tiempo');
    expect(semaforo(r, creado + 3 * H).estado).toBe('por_vencer');
    expect(semaforo(r, creado + 4 * H + 1).estado).toBe('vencido');
    expect(semaforo(r, creado + 1 * H).restante).toBe(3 * H);
  });
  it('lo terminado se mide hasta que se terminó', () => {
    const r = { creado, horasObjetivo: 24, estado: 'terminado', terminadoEn: creado + 20 * H };
    expect(semaforo(r, creado + 100 * H).estado).toBe('cumplido');
    expect(semaforo({ ...r, terminadoEn: creado + 30 * H }, creado + 100 * H).estado).toBe('fuera_de_tiempo');
    expect(semaforo({ ...r, estado: 'anulado' })).toBeNull();
    expect(cumplio(r)).toBe(true);
    expect(cumplio({ ...r, terminadoEn: null })).toBeNull();
  });
  it('el tiempo en espera se acumula aparte', () => {
    expect(tiempoEspera({ estado: 'en_proceso', segundosEspera: 3600 })).toBe(H);
    expect(tiempoEspera({ estado: 'en_espera', segundosEspera: 3600, esperaDesde: creado }, creado + 2 * H)).toBe(3 * H);
  });
  it('orden del tablero: prioridad y luego antigüedad', () => {
    const orden = { muy_urgente: 1, urgente: 2, normal: 3 };
    const l = [
      { id: 1, prioridad: 'normal', creado: creado },
      { id: 2, prioridad: 'muy_urgente', creado: creado + H },
      { id: 3, prioridad: 'muy_urgente', creado: creado },
    ].sort((a, b) => compararTablero(a, b, orden));
    expect(l.map((x) => x.id)).toEqual([3, 2, 1]);
  });
  it('une intervalos que se cruzan', () => {
    expect(duracionUnion([[0, 10], [5, 20], [30, 40]])).toBe(30);
    expect(duracionUnion([])).toBe(0);
  });
});

describe('fechas en hora de Colombia', () => {
  it('cambia de día a las 7 p. m. UTC (medianoche en Bogotá)', () => {
    expect(fechaBogota(Date.UTC(2026, 2, 1, 4, 59))).toBe('2026-02-28');
    expect(fechaBogota(Date.UTC(2026, 2, 1, 5, 0))).toBe('2026-03-01');
    expect(inicioDia('2026-03-01')).toBe(Date.UTC(2026, 2, 1, 5));
  });
  it('formatos dd/mm/aaaa', () => {
    expect(formatoFecha('2026-07-04')).toBe('04/07/2026');
    expect(formatoFechaHora(Date.UTC(2026, 6, 4, 20, 5))).toBe('04/07/2026 3:05\u00a0p.\u00a0m.');
    expect(formatoFechaHora(Date.UTC(2026, 6, 4, 5, 0))).toBe('04/07/2026 12:00\u00a0a.\u00a0m.');
  });
  it('duraciones legibles', () => {
    expect(duracion(45 * 60e3)).toBe('45 min');
    expect(duracion(3 * H + 20 * 60e3)).toBe('3 h 20 min');
    expect(duracion(52 * H)).toBe('2 d 4 h');
    expect(duracion(-2 * H)).toBe('-2 h');
  });
  it('fechas de tareas que se repiten', () => {
    expect(siguienteFecha('2026-01-31', 1, 'meses')).toBe('2026-02-28');
    expect(sumarMeses('2026-11-30', 3)).toBe('2027-02-28');
    expect(siguienteFecha('2026-01-01', 2, 'semanas')).toBe('2026-01-15');
    expect(siguienteFecha('2026-01-01', 10, 'dias')).toBe('2026-01-11');
    expect(lunesDe('2026-12-06')).toBe('2026-11-30');
    expect(esFechaValida('2026-02-30')).toBe(false);
    expect(esFechaValida('2026-02-28')).toBe(true);
  });
});

describe('indicadores de gestión', () => {
  const t0 = Date.UTC(2026, 10, 2, 13); // 2 nov 2026, 8:00 a. m. Colombia
  const prioridades = PRIORIDADES_INICIALES.map((p) => ({ ...p, horasObjetivo: p.horas }));
  const base = { unidadId: 1, unidad: 'Motel A', categoriaId: 1, categoria: 'Plomería', ubicacionId: 10, ubicacion: '101', vecesReabierto: 0, costo: 0 };
  const reportes = [
    // resuelto a tiempo y verificado
    { ...base, id: 1, prioridad: 'urgente', horasObjetivo: 24, estado: 'verificado', creado: t0, iniciadoEn: t0 + 1 * H, terminadoEn: t0 + 5 * H, verificadoEn: t0 + 6 * H, responsableId: 7, responsable: 'Op', costo: 50000 },
    // resuelto fuera de tiempo, reabierto una vez
    { ...base, id: 2, prioridad: 'muy_urgente', horasObjetivo: 4, estado: 'verificado', creado: t0, iniciadoEn: t0 + 3 * H, terminadoEn: t0 + 9 * H, verificadoEn: t0 + 10 * H, responsableId: 7, responsable: 'Op', vecesReabierto: 1 },
    // pendiente vencido (muy urgente hace 2 días)
    { ...base, id: 3, ubicacionId: 11, ubicacion: '102', prioridad: 'muy_urgente', horasObjetivo: 4, estado: 'en_proceso', creado: t0 + 24 * H, iniciadoEn: t0 + 25 * H },
    // pendiente a tiempo
    { ...base, id: 4, categoriaId: 2, categoria: 'Eléctrico', prioridad: 'puede_esperar', horasObjetivo: 360, estado: 'reportado', creado: t0 + 48 * H },
    // terminado por verificar
    { ...base, id: 5, prioridad: 'normal', horasObjetivo: 72, estado: 'terminado', creado: t0 + 48 * H, iniciadoEn: t0 + 49 * H, terminadoEn: t0 + 50 * H, responsableId: 8, responsable: 'Op 2' },
    // anulado: no cuenta
    { ...base, id: 6, prioridad: 'normal', horasObjetivo: 72, estado: 'anulado', creado: t0 },
  ];
  const ahora = t0 + 72 * H;
  const bloqueos = [
    { ubicacionId: 10, ubicacion: '101', unidad: 'Motel A', desde: t0, hasta: t0 + 6 * H },
    { ubicacionId: 10, ubicacion: '101', unidad: 'Motel A', desde: t0 + 4 * H, hasta: t0 + 10 * H },
    { ubicacionId: 11, ubicacion: '102', unidad: 'Motel A', desde: t0 + 24 * H, hasta: null },
  ];
  const i = calcularIndicadores({ reportes, bloqueos, prioridades, desde: '2026-11-01', hasta: '2026-11-30', ahora });

  it('resumen', () => {
    expect(i.resumen.abiertos).toBe(2);
    expect(i.resumen.porVerificar).toBe(1);
    expect(i.resumen.vencidos).toBe(1);
    expect(i.resumen.reportados).toBe(5);
    expect(i.resumen.cerrados).toBe(2);
    expect(i.resumen.cerradosMes).toBe(2);
    expect(i.resumen.anulados).toBe(1);
  });
  it('tiempos con promedio y mediana', () => {
    expect(i.tiempos.respuesta).toEqual({ n: 4, promedio: 1.5, mediana: 1 });
    expect(i.tiempos.solucion).toEqual({ n: 3, promedio: 5.3, mediana: 5 });
    expect(i.tiempos.total).toEqual({ n: 2, promedio: 8, mediana: 8 });
  });
  it('cumplimiento y retrabajo', () => {
    expect(i.cumplimiento.n).toBe(3);
    expect(i.cumplimiento.cumplidos).toBe(2);
    expect(i.cumplimiento.pct).toBe(66.7);
    expect(i.cumplimiento.porPrioridad.find((p) => p.prioridad === 'muy_urgente').pct).toBe(0);
    expect(i.retrabajo).toEqual({ terminados: 3, reabiertos: 1, pct: 33.3 });
  });
  it('antigüedad, vencidos y ubicaciones', () => {
    expect(i.antiguedad.map((g) => g.n)).toEqual([1, 1, 0, 0]);
    expect(i.vencidos[0].id).toBe(3);
    expect(i.vencidos[0].horasVencido).toBe(44);
    expect(i.topUbicaciones[0]).toMatchObject({ clave: 10, n: 4 });
    expect(i.abiertosPor.estado.map((e) => e.clave).sort()).toEqual(['en_proceso', 'reportado']); // lo terminado va aparte, como «Por revisar»
    expect(i.resumen.abiertos).toBe(i.abiertosPor.estado.reduce((s, e) => s + e.n, 0));
  });
  it('operadores y costos', () => {
    expect(i.operadores[0]).toMatchObject({ responsableId: 7, cerrados: 2, promedioSolucion: 7, reabiertos: 1, pctReapertura: 50 });
    expect(i.costos.total).toBe(50000);
  });
  it('fuera de servicio: une intervalos y cuenta lo que sigue bloqueado', () => {
    expect(i.fueraServicio.habitaciones).toBe(2);
    expect(i.fueraServicio.detalle.find((d) => d.ubicacionId === 10).horas).toBe(10);
    expect(i.fueraServicio.detalle.find((d) => d.ubicacionId === 11).horas).toBe(48);
    expect(i.fueraServicio.ahora).toBe(1);
  });
  it('serie por día', () => {
    expect(i.rango.agrupacion).toBe('dia');
    expect(i.serie).toHaveLength(30);
    expect(i.serie.find((p) => p.clave === '2026-11-02')).toMatchObject({ reportados: 2, cerrados: 2 });
  });
  it('promedio, mediana y agrupación', () => {
    expect(mediana([5, 1, 3])).toBe(3);
    expect(mediana([1, 2, 3, 4])).toBe(2.5);
    expect(mediana([])).toBeNull();
    expect(promedio([1, 2, null])).toBe(1.5);
    expect(agrupacionPara('2026-01-01', '2026-03-31')).toBe('semana');
    expect(agrupacionPara('2026-01-01', '2026-12-31')).toBe('mes');
    expect(clavesSerie('2026-01-15', '2026-03-02', 'mes')).toEqual(['2026-01-01', '2026-02-01', '2026-03-01']);
  });
});

describe('importación desde Excel', () => {
  const unidades = [{ id: 1, sigla: 'ALD', nombre: 'Motel Aladdin' }, { id: 2, sigla: 'HOL', nombre: 'Motel Hollywood' }];
  it('encuentra los títulos aunque haya filas arriba', () => {
    const t = leerTabla([['Plantilla Logbook'], [], ['Unidad', 'Habitación', 'Tipo'], ['ALD', '101', 'Jacuzzi'], ['', '', ''], ['hol', '201', '']], 'habitaciones');
    expect(t.encontrada).toBe(true);
    expect(t.datos).toEqual([{ fila: 4, unidad: 'ALD', nombre: '101', tipo: 'Jacuzzi' }, { fila: 6, unidad: 'hol', nombre: '201', tipo: '' }]);
    expect(leerTabla([['nada']], 'usuarios').encontrada).toBe(false);
  });
  it('valida unidades, duplicados, cédulas y roles', () => {
    const r = validarImportacion({
      habitaciones: [{ fila: 2, unidad: 'ALD', nombre: '101' }, { fila: 3, unidad: 'ald', nombre: '101' }, { fila: 4, unidad: 'XYZ', nombre: '1' }],
      areas: [{ fila: 2, unidad: 'Hollywood', nombre: 'Cocina' }],
      usuarios: [
        { fila: 2, cedula: '1.065.000.111', nombre: 'Ana Prueba', rol: 'Recepción', unidades: 'ALD', compartido: 'sí' },
        { fila: 3, cedula: 'abc', nombre: 'X', rol: 'operador', unidades: 'ALD' },
        { fila: 4, cedula: '1065000222', nombre: 'Jefe', rol: 'Jefe de mantenimiento', unidades: 'todas' },
        { fila: 5, cedula: '1065000333', nombre: 'Rec', rol: 'recepcionista', unidades: 'ALD, HOL' },
        { fila: 6, cedula: '1065000444', nombre: 'Op', rol: 'piloto', unidades: 'ALD' },
      ],
    }, unidades);
    expect(r.registros.habitaciones).toHaveLength(1);
    expect(r.registros.areas[0]).toMatchObject({ unidadId: 2, nombre: 'Cocina' });
    // Sin columna «usuario», la cédula pasa a ser el usuario; una cuenta compartida no guarda cédula
    expect(r.registros.usuarios[0]).toMatchObject({ usuario: '1065000111', cedula: null, rol: 'recepcion', unidades: [1], compartido: true, todas: false });
    expect(r.registros.usuarios[1]).toMatchObject({ rol: 'jefe', todas: true });
    const msgs = r.errores.map((e) => `${e.hoja}:${e.fila}`);
    expect(msgs).toEqual(['habitaciones:3', 'habitaciones:4', 'usuarios:3', 'usuarios:5', 'usuarios:6']);
  });
  it('reconoce roles por nombre', () => {
    expect(rolDesdeTexto('Administrador de motel')).toBe('admin');
    expect(rolDesdeTexto('OPERADOR')).toBe('operador');
    expect(rolDesdeTexto('nada')).toBeNull();
  });
});

describe('fotos JPEG', () => {
  // JPEG mínimo con APP0 (JFIF), APP1 (EXIF con "GPS") y el inicio de los datos
  const app0 = [0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46];
  const app1 = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x47, 0x50];
  const sos = [0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x11, 0x22, 0xff, 0xd9];
  const jpeg = Uint8Array.from([0xff, 0xd8, ...app0, ...app1, ...sos]);
  it('quita el EXIF y conserva lo demás', () => {
    expect(esJpeg(jpeg)).toBe(true);
    expect(tieneExif(jpeg)).toBe(true);
    const limpio = quitarMetadatos(jpeg);
    expect(tieneExif(limpio)).toBe(false);
    expect([...limpio]).toEqual([0xff, 0xd8, ...app0, ...sos]);
  });
  it('no toca lo que no es JPEG', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
    expect(quitarMetadatos(png)).toBe(png);
  });
});

describe('constantes y permisos', () => {
  it('código, sigla y cédula', () => {
    expect(codigoReporte('ALD', 1)).toBe('ALD-0001');
    expect(codigoReporte('HOL', 12345)).toBe('HOL-12345');
    expect(siglaValida('ALD')).toBe(true);
    expect(siglaValida('al')).toBe(false);
    expect(cedulaValida('1.065.000.111')).toBe(true);
    expect(cedulaValida('12a45')).toBe(false);
  });
  it('permisos por defecto (tabla 9.3), excepciones por usuario y quién ve cada unidad', () => {
    expect(P.usuarios('gerencia')).toBe(false);
    expect(P.usuarios({ rol: 'superadmin' })).toBe(true);
    expect(P.editarActivos('jefe')).toBe(false);
    expect(P.mantenimientoActivo('jefe')).toBe(true);
    expect(P.crearActivos('admin')).toBe(true);
    expect(P.plantillas('hseq')).toBe(true);
    expect(P.plantillas('gerencia')).toBe(false);
    expect(P.costos('contabilidad')).toBe(true);
    expect(P.tablero('contratista')).toBe(false);
    const ef = permisosEfectivos({ rol: 'operador', permisosRol: permisosPorDefecto('operador'), mas: ['activos.etiquetas'], menos: ['chequeo.hacer'] });
    expect(ef).toContain('activos.etiquetas');
    expect(ef).not.toContain('chequeo.hacer');
    expect(permisosEfectivos({ rol: 'superadmin' })).toEqual(CLAVES.filter((k) => !OPERATIVOS.has(k)));
    expect(permisosEfectivos({ rol: 'superadmin' })).not.toContain('pendientes.trabajar');
    expect(veUnidad({ todas: true }, 9)).toBe(true);
    expect(veUnidad({ todas: false, unidades: [1] }, '1')).toBe(true);
    expect(veUnidad({ todas: false, unidades: [1] }, 2)).toBe(false);
  });
});

describe('usuarios, textos y reloj en espera (fase 1 de mejoras)', () => {
  it('el usuario es texto libre en minúscula, sin espacios', () => {
    expect(usuarioValido('recepcion.aladdin')).toBe(true);
    expect(usuarioValido('MTTO.Hollywood')).toBe(true);
    expect(limpiarUsuario(' MTTO.Hollywood ')).toBe('mtto.hollywood');
    expect(limpiarUsuario('1.000.000.001')).toBe('1000000001');
    expect(usuarioValido('ab')).toBe(false);
    // §12.1 Con mayúsculas, tildes o espacios de más se entiende igual
    expect(limpiarUsuario('  Recepción   Avenida ')).toBe('recepcion.avenida');
    expect(usuarioValido('con#signo')).toBe(false);
  });
  it('singular y plural', () => {
    expect(plural(1, 'habitación', 'habitaciones')).toBe('1 habitación');
    expect(plural(0, 'habitación', 'habitaciones')).toBe('0 habitaciones');
    expect(plural(1200, 'vez', 'veces')).toBe('1.200 veces');
  });
  it('describe el dispositivo', () => {
    expect(dispositivo('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('Android · Chrome');
    expect(dispositivo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Windows · Edge');
    expect(dispositivo('curl/8.5.0')).toBe('Programa (no navegador)');
    expect(dispositivo('')).toBeNull();
  });
  it('el reloj se pausa en espera y el cumplimiento usa el tiempo propio', () => {
    const creado = Date.UTC(2026, 0, 1, 12);
    const r = { creado, horasObjetivo: 4, estado: 'en_espera', esperaDesde: creado + 3 * H, segundosEspera: 0 };
    const s = semaforo(r, creado + 30 * H);
    expect(s).toMatchObject({ estado: 'por_vencer', pausado: true });
    expect(s.transcurrido).toBe(3 * H);
    // Terminado a las 30 h con 27 h de espera: 3 h propias de 4 → a tiempo
    const fin = { creado, horasObjetivo: 4, estado: 'terminado', terminadoEn: creado + 30 * H, segundosEspera: 27 * 3600 };
    expect(semaforo(fin).estado).toBe('cumplido');
    expect(cumplio(fin)).toBe(true);
    expect(tiempoPropio(fin)).toBe(3 * H);
  });
});

describe('fase 2: placa, frases e informe por partes', () => {
  it('lee marca, modelo, serie y datos técnicos de una placa', () => {
    expect(leerPlaca('SAMSUNG\nAIR CONDITIONER\nMODEL: AR12TXHQASIN\nSERIAL NO: 0B7WPAHT300123X\n220V~ 60Hz\n12.000 BTU/h R-410A'))
      .toEqual({ marca: 'Samsung', modelo: 'AR12TXHQASIN', serie: '0B7WPAHT300123X', refrigerante: 'R410A', capacidad: '12000 BTU', voltaje: '220 V' });
    expect(leerPlaca('Modelo\nXPT-55A1\nS/N\nZZ99-0012')).toMatchObject({ modelo: 'XPT-55A1', serie: 'ZZ99-0012' });
    expect(leerPlaca('')).toEqual({});
    expect(leerPlaca('texto que no es una placa')).toEqual({});
  });
  it('ofrece frases según la categoría y marca solo el único activo de esa clase', () => {
    expect(frasesDano('Aire acondicionado')).toContain('No enfría');
    expect(frasesDano('Plomería')).toContain('Sanitario tapado');
    expect(frasesArreglo('Otra cosa')).toContain('Se reparó');
    const l = [{ id: 1, claseSigla: 'AA' }, { id: 2, claseSigla: 'TV' }, { id: 3, claseSigla: 'TV' }];
    expect(activoUnico(l, 'Aire acondicionado')?.id).toBe(1);
    expect(activoUnico(l, 'TV y señal')).toBe(null);
    expect(activoUnico(l, 'Pintura')).toBe(null);
  });
  it('los costos del informe se abren por mes, motel y categoría', () => {
    const r = (x) => ({ estado: 'verificado', creado: '2026-05-01T12:00:00Z', terminadoEn: '2026-05-03T12:00:00Z', unidadId: 1, categoriaId: 7, costo: 1000, ...x });
    const base = { reportes: [r({ id: 1 }), r({ id: 2, costo: 0 }), r({ id: 3, unidadId: 2, terminadoEn: '2026-06-02T12:00:00Z' })], desde: '2026-05-01', hasta: '2026-06-30' };
    const ids = (grupo, clave) => pendientesDe({ ...base, grupo, clave }).map((x) => x.id).sort();
    expect(ids('costoMes', '2026-05')).toEqual([1]);
    expect(ids('costoUnidad', '2')).toEqual([3]);
    expect(ids('costoCategoria', '7')).toEqual([1, 3]);
    expect(pendientesDe({ ...base, grupo: 'constructor' })).toBe(null);
  });
});

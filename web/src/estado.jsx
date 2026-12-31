// Estado global: sesión, catálogo (guardado en el celular para usarlo sin señal), unidad elegida, tema,
// eventos en vivo, notificaciones y reloj para los semáforos.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, olvidarEnCamino } from './api.js';
import { borrarCopias } from './ui/copia.js';
import { fijarContextoExcel } from './ui/contextoExcel.js';
import { NOMBRE_ROL } from '@logica/constantes.js';
import { P, tiene } from '@logica/permisos.js';

/** Número en el ícono de la app (Android, y iPhone con la app agregada a la pantalla de inicio). */
export function ponerInsignia(n) { try { const p = n > 0 ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.(); p?.catch?.(() => {}); } catch { /* el equipo no lo permite */ } }

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function leerLocal(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }
export function guardarLocal(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } }

// ---------- Cuentas recordadas en este dispositivo (nunca una lista pública de usuarios)
const CUENTAS = 'logbook:cuentas';
export const cuentasDelDispositivo = () => (leerLocal(CUENTAS, []) || []).filter((c) => c && typeof c.usuario === 'string');
export function recordarCuenta(c) {
  const otras = cuentasDelDispositivo().filter((x) => x.usuario !== c.usuario);
  guardarLocal(CUENTAS, [{ usuario: c.usuario, nombre: c.nombre, compartido: !!c.compartido, nombres: c.nombres || [] }, ...otras].slice(0, 6));
}
export function olvidarCuenta(usuario) { guardarLocal(CUENTAS, cuentasDelDispositivo().filter((x) => x.usuario !== usuario)); }
/** Nombres que ya usaron una cuenta compartida en este dispositivo (para elegir rápido). */
export function recordarNombre(usuario, nombre) {
  if (!usuario || !nombre) return;
  const l = cuentasDelDispositivo();
  const c = l.find((x) => x.usuario === usuario);
  if (!c) return;
  c.nombres = [nombre, ...(c.nombres || []).filter((n) => n !== nombre)].slice(0, 8);
  guardarLocal(CUENTAS, l);
}

// §17.4.10 El tema sigue al del teléfono («auto») hasta que la persona elija otro
const CLAVE_TEMA = 'logbook:tema-elegido';
const oscuroDelSistema = () => window.matchMedia?.('(prefers-color-scheme: dark)');
const temaDe = (elegido) => (elegido === 'claro' || elegido === 'oscuro' ? elegido : oscuroDelSistema()?.matches ? 'oscuro' : 'claro');
export const temaInicial = () => temaDe(leerLocal(CLAVE_TEMA, 'auto'));

const CATALOGO_VACIO = { unidades: [], categorias: [], prioridades: [], ubicaciones: [], ajustes: {}, motivosEspera: [], tiposHabitacion: [], tiposEquipo: [], iconos: [], clasesActivo: [] };

export function ProveedorApp({ children }) {
  // §13 Se entra con la última sesión conocida y se confirma por detrás; si ya no vale, el servidor lo dice y se pide ingresar
  const [usuario, setUsuarioRaw] = useState(() => { const u = leerLocal('logbook:usuario'); return u && !u.debeCambiar && !(u.compartido && !u.persona) ? u : undefined; });
  const setUsuario = useCallback((v) => setUsuarioRaw((antes) => {
    const u = typeof v === 'function' ? v(antes) : v;
    // Al salir, o si entra otra persona, no queda nada de la anterior en este equipo
    if (u === null || (u && antes && u.id !== antes.id)) borrarCopias();
    if (u === null) { try { localStorage.removeItem('logbook:usuario'); } catch { /* sin almacenamiento */ } }
    return u && antes && JSON.stringify(u) === JSON.stringify(antes) ? antes : u;
  }), []);
  const [catalogo, setCatalogo] = useState(() => ({ ...CATALOGO_VACIO, ...leerLocal('logbook:catalogo', CATALOGO_VACIO) }));
  const [temaElegido, setTemaElegido] = useState(() => leerLocal(CLAVE_TEMA, 'auto'));
  const [tema, setTemaRaw] = useState(temaInicial);
  const setTema = useCallback((t) => { setTemaElegido(t); guardarLocal(CLAVE_TEMA, t); }, []);
  const [noLeidas, setNoLeidas] = useState(0);
  const [enLinea, setEnLinea] = useState(() => navigator.onLine);
  const [ahora, setAhora] = useState(Date.now());

  useEffect(() => {
    const poner = () => setTemaRaw(temaDe(temaElegido));
    poner();
    const m = oscuroDelSistema();
    m?.addEventListener?.('change', poner);
    return () => m?.removeEventListener?.('change', poner);
  }, [temaElegido]);
  useEffect(() => { document.documentElement.dataset.tema = tema; }, [tema]);
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 30000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const on = () => setEnLinea(true), off = () => setEnLinea(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const cargarSesion = useCallback(async () => {
    try {
      const r = await api.get('/api/auth/yo');
      setUsuario(r.usuario);
      guardarLocal('logbook:usuario', r.usuario);
    } catch (e) {
      // Sin señal: se trabaja con la última sesión conocida (el servidor valida al volver la conexión)
      if (e.status === 0 && leerLocal('logbook:usuario')) setUsuario({ ...leerLocal('logbook:usuario'), sinConexion: true });
      else setUsuario(null);
    }
  }, [setUsuario]);

  const cargarCatalogo = useCallback(async () => {
    const c = { ...CATALOGO_VACIO, ...(await api.get('/api/catalogo')) };
    setCatalogo(c);
    guardarLocal('logbook:catalogo', c);
  }, []);

  useEffect(() => { fijarContextoExcel({ catalogo, usuario }); }, [catalogo, usuario]);

  const cargarNoLeidas = useCallback(() => {
    // §3.9 El número del ícono: los asignados sin iniciar
    api.get('/api/insignia').then((r) => { setNoLeidas(r.noLeidas); ponerInsignia(r.n); }).catch(() => {});
  }, []);

  useEffect(() => { cargarSesion(); }, [cargarSesion]);
  useEffect(() => {
    if (usuario && !usuario.debeCambiar && !usuario.sinConexion) { cargarCatalogo().catch(() => {}); cargarNoLeidas(); }
  }, [usuario, cargarCatalogo, cargarNoLeidas]);
  useEffect(() => {
    const vencida = () => setUsuario(null);
    const cambiar = () => setUsuario((u) => (u ? { ...u, debeCambiar: true } : u));
    window.addEventListener('logbook:sesion-vencida', vencida);
    window.addEventListener('logbook:cambiar-clave', cambiar);
    return () => { window.removeEventListener('logbook:sesion-vencida', vencida); window.removeEventListener('logbook:cambiar-clave', cambiar); };
  }, [setUsuario]);
  // Al volver la señal se revisa la sesión de nuevo
  useEffect(() => { if (enLinea && usuario?.sinConexion) cargarSesion(); }, [enLinea, usuario, cargarSesion]);

  // Eventos en vivo (SSE): el tablero se actualiza solo
  useEffect(() => {
    if (!usuario || usuario.debeCambiar || usuario.sinConexion) return undefined;
    let fuente, reintento, cerrado = false, perdida = false, oculta = 0;
    const conectar = () => {
      fuente = new EventSource('/api/eventos');
      for (const tipo of ['reporte', 'catalogo', 'notificacion', 'permisos', 'activo', 'cronograma', 'inventario', 'rutina']) {
        fuente.addEventListener(tipo, (e) => {
          const d = JSON.parse(e.data);
          olvidarEnCamino();
          if (tipo === 'catalogo') cargarCatalogo().catch(() => {});
          // 9.4.6 La administración cambió roles o permisos: el menú y los botones se ajustan sin volver a entrar
          if (tipo === 'permisos') cargarSesion();
          if (tipo === 'notificacion' || tipo === 'reporte') cargarNoLeidas();
          window.dispatchEvent(new CustomEvent('logbook:evento', { detail: d }));
        });
      }
      // §13 Al abrir, cada pantalla ya pidió lo suyo: solo se vuelve a pedir si la conexión se había perdido
      fuente.onopen = () => { if (perdida) { perdida = false; olvidarEnCamino(); window.dispatchEvent(new CustomEvent('logbook:conectado')); } };
      fuente.onerror = () => { perdida = true; fuente.close(); if (!cerrado) reintento = setTimeout(conectar, 5000); };
    };
    conectar();
    // Al volver a la app (celular bloqueado, otra pestaña) se refresca todo, salvo que haya sido un momento
    const visible = () => {
      if (document.visibilityState !== 'visible') { oculta = Date.now(); return; }
      if (Date.now() - oculta < 15000 && fuente?.readyState === 1) return;
      olvidarEnCamino(); window.dispatchEvent(new CustomEvent('logbook:conectado')); cargarNoLeidas();
    };
    document.addEventListener('visibilitychange', visible);
    return () => { cerrado = true; fuente?.close(); clearTimeout(reintento); document.removeEventListener('visibilitychange', visible); };
  }, [usuario, cargarCatalogo, cargarNoLeidas, cargarSesion]);

  const valor = useMemo(() => {
    const rol = usuario?.rol;
    const unidadesActivas = catalogo.unidades.filter((u) => u.activa);
    const prioridadPorCodigo = Object.fromEntries(catalogo.prioridades.map((p) => [p.codigo, p]));
    const ordenPrioridad = Object.fromEntries(catalogo.prioridades.map((p) => [p.codigo, p.orden]));
    return {
      usuario, setUsuario, cargarSesion, catalogo, cargarCatalogo, tema, temaElegido, setTema,
      noLeidas, setNoLeidas, cargarNoLeidas, enLinea, ahora,
      rol, nombreRol: usuario?.nombreRol || NOMBRE_ROL[rol], puede: (permiso) => !!usuario && !!P[permiso]?.(usuario),
      /** ¿Tiene este permiso del catálogo (pendientes.asignar, activos.editar…)? */
      tiene: (clave) => tiene(usuario, clave),
      esSuper: rol === 'superadmin',
      /** Cuenta compartida: quién la está usando en este dispositivo (queda en la sesión y en el historial). */
      cambiarPersona: async (persona) => {
        const r = await api.put('/api/auth/persona', { persona });
        setUsuario((u) => ({ ...u, persona: r.persona }));
        guardarLocal('logbook:nombre-reportante', r.persona);
        recordarNombre(usuario?.usuario, r.persona);
        return r.persona;
      },
      unidadesActivas,
      unidad: (id) => catalogo.unidades.find((u) => u.id === id),
      prioridad: (c) => prioridadPorCodigo[c],
      ordenPrioridad,
      categoria: (id) => catalogo.categorias.find((x) => x.id === id),
      ubicacion: (id) => catalogo.ubicaciones.find((x) => x.id === id),
    };
  }, [usuario, setUsuario, catalogo, tema, temaElegido, setTema, noLeidas, enLinea, ahora, cargarSesion, cargarCatalogo, cargarNoLeidas]);
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

/**
 * §8.1 Motel elegido en ESTA pantalla: va en la dirección (?unidad=) y no cambia las demás.
 * Devuelve [id o null, fijar]. Quien solo tiene un motel no elige.
 */
export function useUnidadPantalla(clave = 'unidad') {
  const { unidadesActivas } = useApp();
  const [p, setP] = useSearchParams();
  const id = Number(p.get(clave)) || null;
  const fijar = useCallback((v) => setP((x) => { const n = new URLSearchParams(x); if (v) n.set(clave, v); else n.delete(clave); return n; }, { replace: true }), [setP, clave]);
  return [unidadesActivas.some((u) => u.id === id) ? id : null, fijar];
}

/** Ejecuta `fn` cuando llega un evento en vivo que cumple el filtro (o al reconectarse). */
export function useEvento(filtro, fn) {
  useEffect(() => {
    const h = (e) => { if (filtro(e.detail)) fn(e.detail); };
    const r = () => fn(null);
    window.addEventListener('logbook:evento', h);
    window.addEventListener('logbook:conectado', r);
    return () => { window.removeEventListener('logbook:evento', h); window.removeEventListener('logbook:conectado', r); };
  });
}

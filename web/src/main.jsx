import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import './styles.css';
import { ProveedorApp, useApp, temaInicial } from './estado.jsx';
import { ProveedorAvisos, Cargando } from './ui/componentes.jsx';
import Marco from './Marco.jsx';
import { Ventana } from './ui/ventana.jsx';
import { protegerSalida } from './ui/historia.js';
import { registrarServicio } from './pwa.js';
import { anotarVersionApk } from './ui/apk.jsx';
import { iniciarDeslizables } from './ui/deslizables.js';
import { Fallas, vigilarFallas } from './ui/fallas.jsx';
import { limpiarFotosBorrador } from './ui/fotosGuardadas.js';

// §13 Cada pantalla se descarga aparte. Las del trabajo diario van primero: la que se está abriendo, enseguida; el Tablero,
// Reportar y la ficha del pendiente, apenas carga la app (quedan guardadas para usarlas sin señal).
const DIARIAS = { tablero: () => import('./paginas/Tablero.jsx'), reportar: () => import('./paginas/Reportar.jsx'), detalle: () => import('./paginas/Detalle.jsx'), ingreso: () => import('./paginas/Ingreso.jsx') };
const primera = { '/': 'tablero', '/mis-tareas': 'tablero', '/reportar': 'reportar', '/ingresar': 'ingreso' }[location.pathname] || (location.pathname.startsWith('/pendiente/') ? 'detalle' : null);
if (primera) DIARIAS[primera]().catch(() => {});
const Ingreso = lazy(DIARIAS.ingreso);
const CambiarClave = lazy(() => import('./paginas/CambiarClave.jsx'));
const Tablero = lazy(DIARIAS.tablero);
const Reportar = lazy(DIARIAS.reportar);
const Detalle = lazy(DIARIAS.detalle);
const MisTareas = lazy(() => import('./paginas/MisTareas.jsx'));

const Completar = lazy(() => import('./paginas/Completar.jsx'));
const Escanear = lazy(() => import('./paginas/Escanear.jsx'));
const Rutina = lazy(() => import('./paginas/Rutina.jsx'));
const Entrar = lazy(() => import('./paginas/Entrar.jsx'));
const Ubicacion = lazy(() => import('./paginas/Ubicacion.jsx'));
const FueraServicio = lazy(() => import('./paginas/FueraServicio.jsx'));
const Notificaciones = lazy(() => import('./paginas/Notificaciones.jsx'));
const Configuracion = lazy(() => import('./paginas/Configuracion.jsx'));
const Ayuda = lazy(() => import('./paginas/Ayuda.jsx'));
const ListaInforme = lazy(() => import('./paginas/Informes.jsx').then((m) => ({ default: m.ListaInforme })));
const Informes = lazy(() => import('./paginas/Informes.jsx'));
const ImprimirInforme = lazy(() => import('./paginas/ImprimirInforme.jsx'));
const ImprimirLista = lazy(() => import('./paginas/ImprimirLista.jsx'));
const Auditoria = lazy(() => import('./paginas/Auditoria.jsx'));
const CodigosQR = lazy(() => import('./paginas/CodigosQR.jsx'));
const Activos = lazy(() => import('./paginas/Activos.jsx'));
const Activo = lazy(() => import('./paginas/Activo.jsx'));
const Chequeo = lazy(() => import('./paginas/Chequeo.jsx'));
const Verificar = lazy(() => import('./paginas/Verificar.jsx'));
const Cronograma = lazy(() => import('./paginas/Cronograma.jsx'));
const Tarea = lazy(() => import('./paginas/Tarea.jsx'));
const Cuenta = lazy(() => import('./paginas/Cuenta.jsx'));
const Catalogo = lazy(() => import('./paginas/Catalogo.jsx'));
const Herramientas = lazy(() => import('./paginas/Herramientas.jsx'));
const Herramienta = lazy(() => import('./paginas/Herramientas.jsx').then((m) => ({ default: m.Herramienta })));

document.documentElement.dataset.tema = temaInicial();
protegerSalida();
vigilarFallas();
limpiarFotosBorrador();
registrarServicio(() => Promise.all([DIARIAS.reportar(), DIARIAS.detalle(), DIARIAS.tablero()]));
anotarVersionApk();

function Protegida({ children }) {
  const { usuario } = useApp();
  const loc = useLocation();
  if (usuario === undefined) return <Cargando />;
  // Después de ingresar vuelve a donde iba (por ejemplo, el formulario abierto desde un código QR)
  if (!usuario) return <Navigate to="/ingresar" replace state={{ volver: loc.pathname + loc.search }} />;
  if (usuario.debeCambiar) return <CambiarClave obligatorio />;
  return children;
}

/** Quien no ve el tablero (contratista externo) entra a sus tareas. */
function Inicio() {
  const { puede } = useApp();
  if (!puede('tablero')) return <Navigate to={puede('misTareas') ? '/mis-tareas' : '/cuenta'} replace />;
  return <Tablero />;
}

/** Los enlaces, avisos y accesos de antes a «Mis tareas» abren el Tablero en «Míos». */
function RutaMisTareas() {
  const { puede, tiene } = useApp();
  const loc = useLocation();
  if (!puede('tablero')) return <MisTareas />;
  const q = new URLSearchParams(loc.search);
  if (tiene('pendientes.trabajar')) q.set('ver', 'mios');
  return <Navigate to={`/${q.toString() ? `?${q}` : ''}`} replace />;
}

function RedirigirEquipo() {
  const { id } = useParams();
  return <Navigate to={`/activos/${id}`} replace />;
}

/** §16.2 Fichas que se abren en una ventana sobre la lista. */
function FichaEnVentana() {
  const { usuario } = useApp();
  const loc = useLocation();
  if (!loc.state?.fondo || !usuario || usuario.debeCambiar) return null;
  return (
    <Ventana>
      <Suspense fallback={<Cargando />}>
        <Routes>
          <Route path="pendiente/:id" element={<Detalle />} />
          <Route path="ubicacion/:id" element={<Ubicacion />} />
          <Route path="activos/:id" element={<Activo />} />
          <Route path="activo/:codigo" element={<Activo />} />
          <Route path="herramienta/:ref" element={<Herramienta />} />
          <Route path="rutina/:id" element={<Rutina />} />
        </Routes>
      </Suspense>
    </Ventana>
  );
}

function App() {
  const loc = useLocation();
  return (<>
    <Suspense fallback={<Cargando />}>
      <Routes location={loc.state?.fondo || loc}>
        <Route path="/ingresar" element={<Ingreso />} />
        <Route path="/entrar" element={<Entrar />} />
        <Route path="/imprimir/informe" element={<Protegida><ImprimirInforme /></Protegida>} />
        <Route path="/imprimir/lista" element={<Protegida><ImprimirLista /></Protegida>} />
        <Route path="/verificar/:tipo/:id/:firma" element={<Verificar />} />
        <Route element={<Protegida><Marco /></Protegida>}>
          <Route index element={<Inicio />} />
          <Route path="cuenta" element={<Cuenta />} />
          <Route path="proveedores" element={<Catalogo cual="proveedores" />} />
          <Route path="repuestos" element={<Catalogo cual="repuestos" />} />
          <Route path="herramientas" element={<Herramientas />} />
          <Route path="herramienta/:ref" element={<Herramienta />} />
          <Route path="formatos" element={<Catalogo cual="formatos" />} />
          <Route path="reportar" element={<Reportar />} />
          <Route path="escanear" element={<Escanear />} />
          <Route path="pendiente/:id" element={<Detalle />} />
          <Route path="mis-tareas" element={<RutaMisTareas />} />
          <Route path="ubicacion/:id" element={<Ubicacion />} />
          <Route path="rutina/:id" element={<Rutina />} />
          <Route path="fuera-de-servicio" element={<FueraServicio />} />
          <Route path="notificaciones" element={<Notificaciones />} />
          <Route path="informes" element={<Informes />} />
          <Route path="informes/lista" element={<ListaInforme />} />
          <Route path="auditoria" element={<Auditoria />} />
          <Route path="preventivo" element={<Navigate to="/cronograma?vista=preventivos" replace />} />
          <Route path="qr" element={<CodigosQR />} />
          <Route path="activos" element={<Activos />} />
          <Route path="activos/completar" element={<Completar />} />
          <Route path="activos/:id" element={<Activo />} />
          <Route path="activo/:codigo" element={<Activo />} />
          <Route path="equipos" element={<Navigate to="/activos" replace />} />
          <Route path="equipos/:id" element={<RedirigirEquipo />} />
          <Route path="chequeo" element={<Chequeo />} />
          <Route path="cronograma" element={<Cronograma />} />
          <Route path="cronograma/tarea/:id" element={<Tarea />} />
          <Route path="configuracion/:seccion?" element={<Configuracion />} />
          <Route path="ayuda" element={<Ayuda />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
    <FichaEnVentana />
  </>);
}

createRoot(document.getElementById('raiz')).render(
  <StrictMode>
    <BrowserRouter>
      <ProveedorAvisos>
        <ProveedorApp>
          <Fallas><App /></Fallas>
        </ProveedorApp>
      </ProveedorAvisos>
    </BrowserRouter>
  </StrictMode>,
);
iniciarDeslizables();

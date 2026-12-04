import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import { ProveedorApp, useApp, temaInicial } from './estado.jsx';
import { ProveedorAvisos, Cargando } from './ui/componentes.jsx';
import Marco from './Marco.jsx';
import Ingreso from './paginas/Ingreso.jsx';
import CambiarClave from './paginas/CambiarClave.jsx';
import Tablero from './paginas/Tablero.jsx';
import Reportar from './paginas/Reportar.jsx';
import Detalle from './paginas/Detalle.jsx';
import { registrarServicio } from './pwa.js';

const MisTareas = lazy(() => import('./paginas/MisTareas.jsx'));
const Ubicacion = lazy(() => import('./paginas/Ubicacion.jsx'));
const FueraServicio = lazy(() => import('./paginas/FueraServicio.jsx'));
const Notificaciones = lazy(() => import('./paginas/Notificaciones.jsx'));
const Configuracion = lazy(() => import('./paginas/Configuracion.jsx'));
const Ayuda = lazy(() => import('./paginas/Ayuda.jsx'));
const Informes = lazy(() => import('./paginas/Informes.jsx'));
const ImprimirInforme = lazy(() => import('./paginas/ImprimirInforme.jsx'));
const ImprimirLista = lazy(() => import('./paginas/ImprimirLista.jsx'));
const Auditoria = lazy(() => import('./paginas/Auditoria.jsx'));

document.documentElement.dataset.tema = temaInicial();
registrarServicio();

function Protegida({ children }) {
  const { usuario } = useApp();
  if (usuario === undefined) return <Cargando />;
  if (!usuario) return <Navigate to="/ingresar" replace />;
  if (usuario.debeCambiar) return <CambiarClave obligatorio />;
  return children;
}

function App() {
  return (
    <Suspense fallback={<Cargando />}>
      <Routes>
        <Route path="/ingresar" element={<Ingreso />} />
        <Route path="/imprimir/informe" element={<Protegida><ImprimirInforme /></Protegida>} />
        <Route path="/imprimir/lista" element={<Protegida><ImprimirLista /></Protegida>} />
        <Route element={<Protegida><Marco /></Protegida>}>
          <Route index element={<Tablero />} />
          <Route path="reportar" element={<Reportar />} />
          <Route path="pendiente/:id" element={<Detalle />} />
          <Route path="mis-tareas" element={<MisTareas />} />
          <Route path="ubicacion/:id" element={<Ubicacion />} />
          <Route path="fuera-de-servicio" element={<FueraServicio />} />
          <Route path="notificaciones" element={<Notificaciones />} />
          <Route path="informes" element={<Informes />} />
          <Route path="auditoria" element={<Auditoria />} />
          <Route path="configuracion/:seccion?" element={<Configuracion />} />
          <Route path="ayuda" element={<Ayuda />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

createRoot(document.getElementById('raiz')).render(
  <StrictMode>
    <BrowserRouter>
      <ProveedorAvisos>
        <ProveedorApp>
          <App />
        </ProveedorApp>
      </ProveedorAvisos>
    </BrowserRouter>
  </StrictMode>,
);

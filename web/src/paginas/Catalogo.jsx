// Proveedores, repuestos y formatos tienen su propia página (ya no están dentro de Configuración, que es del Superadministrador).
import { Suspense, lazy } from 'react';
import { Cabecera } from '../Marco.jsx';
import { useApp } from '../estado.jsx';
import { Cargando } from '../ui/componentes.jsx';
import { NoDisponible } from './Configuracion.jsx';

const PAGINAS = {
  proveedores: { t: 'Proveedores', C: lazy(() => import('./config/Proveedores.jsx')), ver: (p) => p('verProveedores') || p('proveedores') },
  repuestos: { t: 'Repuestos', C: lazy(() => import('./config/Repuestos.jsx')), ver: (p) => p('verRepuestos') || p('repuestos') || p('movimientosRepuestos') },
  formatos: { t: 'Formatos de mantenimiento', C: lazy(() => import('./config/Formatos.jsx')), ver: (p) => p('plantillas') },
};

export default function Catalogo({ cual }) {
  const { puede } = useApp();
  const x = PAGINAS[cual];
  if (!x || !x.ver(puede)) return <NoDisponible />;
  return (
    <>
      <Cabecera titulo={x.t} />
      <div className="contenido"><Suspense fallback={<Cargando />}><x.C /></Suspense></div>
    </>
  );
}

// Encabezado y pie del estándar de documentos (12.6) para las hojas que se imprimen desde el navegador (informe de gestión).
import { useApp } from '../estado.jsx';
import { formatoFecha, formatoFechaHora, hoyBogota } from '@logica/fechas.js';

export function EncabezadoImpreso({ titulo, unidad = '', codigo = '', version = '01' }) {
  const { catalogo, usuario } = useApp();
  const e = catalogo.empresa || {};
  const quien = usuario?.rol === 'superadmin' ? 'Administración del sistema' : usuario?.nombre;
  return (
    <>
      <header className="impreso-cab">
        <img src="/marca/logo-horizontal.svg" alt="Logbook" height="34" />
        <div className="impreso-titulo">
          <h1>{titulo}</h1>
          <div className="empresa">{[e.razonSocial || 'Empresa', e.nit && `NIT ${e.nit}`].filter(Boolean).join(' · ')}</div>
          {unidad && <div className="unidad">{unidad}</div>}
        </div>
        <dl className="impreso-control">
          <div><dt>Código</dt><dd>{codigo || 'Sin código'}</dd></div>
          <div><dt>Versión</dt><dd>{version}</dd></div>
          <div><dt>Fecha</dt><dd>{formatoFecha(hoyBogota())}</dd></div>
        </dl>
      </header>
      <div className="impreso-pie">Generado por Logbook el {formatoFechaHora(Date.now())}{quien ? ` por ${quien}` : ''}</div>
    </>
  );
}

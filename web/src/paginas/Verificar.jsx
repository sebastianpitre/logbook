// Verificación pública de un documento de Logbook (el QR de los PDF). No pide sesión y no muestra datos personales.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Logo } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { formatoFecha, formatoFechaHora } from '@logica/fechas.js';

const ESTADO = { programada: 'Programada', en_ejecucion: 'En ejecución', terminada: 'Terminada', verificada: 'Verificada' };

export default function Verificar() {
  const { tipo, id, firma } = useParams();
  const [d, setD] = useState(null);
  useEffect(() => {
    fetch(`/api/publico/verificar/${encodeURIComponent(tipo)}/${encodeURIComponent(id)}/${encodeURIComponent(firma)}`).then((r) => r.json()).then(setD).catch(() => setD({ valido: false, error: true }));
  }, [tipo, id, firma]);
  const fila = (k, v) => (v == null || v === '' ? null : <div><span>{k}</span><strong>{v}</strong></div>);
  return (
    <div className="contenido estrecho" style={{ paddingTop: '2rem' }}>
      <div className="fila" style={{ marginBottom: '1rem' }}><Logo v="horizontal" alto={40} alt="Logbook" /><strong style={{ fontFamily: 'var(--fuente-titulo)', fontSize: '1.05rem' }}>Verificación de documentos</strong></div>
      {!d ? <p className="tenue">Verificando…</p> : d.valido ? (
        <section className="panel panel-cuerpo pila">
          <div className="banda ok"><Icon n="escudo" />Documento auténtico: fue generado por Logbook.</div>
          <h2>{d.tipo}</h2>
          <div className="datos">
            {fila('Empresa', d.empresa)}{fila('NIT', d.nit)}{fila('Unidad', d.unidad)}{fila('Código', d.codigo)}{fila('Nombre', d.nombre)}{fila('Formato', d.formato)}
            {fila('Clase', d.clase)}{fila('Fecha programada', d.fechaProgramada && formatoFecha(d.fechaProgramada))}{fila('Terminada', d.terminada && formatoFecha(d.terminada))}
            {fila('Verificada por mantenimiento', d.verificada && formatoFecha(d.verificada))}{fila('Estado', ESTADO[d.estado] || d.estado)}
            {fila('Activos atendidos', d.activos != null ? `${d.atendidos} de ${d.activos}` : null)}{fila('Mantenimientos registrados', d.mantenimientos)}
            {fila('Generado', d.generado && formatoFechaHora(d.generado))}
          </div>
          <p className="tenue peq">Compare estos datos con los del documento impreso. Si no coinciden, el documento fue alterado.</p>
        </section>
      ) : (
        <section className="panel panel-cuerpo"><div className="banda peligro"><Icon n="alerta" />{d.error ? 'No se pudo verificar ahora. Intente más tarde.' : 'Este código no corresponde a ningún documento de Logbook.'}</div></section>
      )}
    </div>
  );
}

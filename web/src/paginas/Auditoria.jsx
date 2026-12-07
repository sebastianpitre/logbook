// Bitácora de auditoría (gerencia): ingresos y cambios de configuración y usuarios.
import { useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, fechaHora } from '../ui/componentes.jsx';
import { plural } from '@logica/texto.js';
import { NOMBRE_ROL } from '@logica/constantes.js';

function resumen(d) {
  if (!d || typeof d !== 'object') return '';
  const partes = [];
  if (d.nombre) partes.push(d.nombre);
  if (d.cedula) partes.push(`cédula ${d.cedula}`);
  if (d.motivo) partes.push(d.motivo);
  if (d.persona) partes.push(d.persona);
  if (d.proveedor) partes.push(d.proveedor);
  if (d.sigla) partes.push(d.sigla);
  if (d.rol) partes.push(NOMBRE_ROL[d.rol] || d.rol);
  if (d.usuario) partes.push(`usuario ${d.usuario}`);
  if (d.cambios) partes.push(Object.entries(d.cambios).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' · '));
  if (d.habitaciones != null) partes.push([plural(d.habitaciones, 'habitación', 'habitaciones'), plural(d.areas, 'área', 'áreas'), plural(d.usuarios, 'usuario', 'usuarios')].join(', '));
  if (d.horasObjetivo != null) partes.push(`${d.codigo || ''} ${d.horasObjetivo} h`);
  if (d.horasVerificacionAuto != null) partes.push(`verificación automática ${d.horasVerificacionAuto} h`);
  if (d.cantidad != null) partes.push(`${d.cantidad} ${d.cantidad === 1 ? 'agregada' : 'agregadas'}`);
  if (d.activa === false || d.activo === false) partes.push('desactivado');
  return partes.join(' · ');
}

export default function Auditoria() {
  const [f, setF] = useState({ desde: '', hasta: '', accion: '', pagina: 1 });
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setD(null); api.get(`/api/auditoria?${qs(f)}`).then(setD).catch((e) => setError(e.message)); }, [f]);
  return (
    <>
      <Cabecera titulo="Auditoría" sub="Ingresos y cambios de configuración y usuarios" />
      <div className="contenido">
        <div className="rejilla-campos" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
          <label className="campo"><span>Desde</span><input className="entrada" type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value, pagina: 1 })} /></label>
          <label className="campo"><span>Hasta</span><input className="entrada" type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value, pagina: 1 })} /></label>
          <label className="campo"><span>Acción</span>
            <select className="entrada" value={f.accion} onChange={(e) => setF({ ...f, accion: e.target.value, pagina: 1 })}>
              <option value="">Todas</option>{Object.entries(d?.acciones || {}).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select></label>
        </div>
        {error && <div className="banda peligro">{error}</div>}
        {!d ? <Cargando /> : (
          <div className="panel tabla-envoltura">
            <table className="tabla">
              <thead><tr><th>Fecha</th><th>Quién</th><th>Qué</th><th>Detalle</th><th>IP y dispositivo</th></tr></thead>
              <tbody>
                {d.filas.map((x) => (
                  <tr key={x.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fechaHora(x.creado)}</td>
                    <td>{x.usuario || '—'}{x.login ? <span className="tenue mini" style={{ display: 'block' }}>{x.login}</span> : null}</td>
                    <td className={['ingreso_fallido', 'usuario_bloqueado'].includes(x.accion) ? 'texto-alta negrita' : 'negrita'}>{x.nombreAccion}</td>
                    <td className="peq suave">{resumen(x.detalle)}</td>
                    <td className="mini tenue">{x.ip || '—'}{x.dispositivo ? <span style={{ display: 'block' }}>{x.dispositivo}</span> : null}</td>
                  </tr>
                ))}
                {!d.filas.length && <tr><td colSpan={5} className="tenue">Sin registros.</td></tr>}
              </tbody>
            </table>
            <div className="panel-cuerpo fila-entre">
              <button className="btn btn-chico" disabled={f.pagina <= 1} onClick={() => setF({ ...f, pagina: f.pagina - 1 })}><Icon n="izq" t={15} />Anteriores</button>
              <span className="tenue peq">Página {d.pagina}</span>
              <button className="btn btn-chico" disabled={d.filas.length < 100} onClick={() => setF({ ...f, pagina: f.pagina + 1 })}>Siguientes<Icon n="der" t={15} /></button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

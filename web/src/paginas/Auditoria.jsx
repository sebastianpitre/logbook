// Auditoría (Superadministrador): quién hizo qué y cuándo, en palabras claras. Se filtra por persona, motel, tipo y fechas (§11.7).
import { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api.js';
import { useApp } from '../estado.jsx';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { Cargando, fechaHora } from '../ui/componentes.jsx';
import { Link } from 'react-router-dom';
import { NombreMotel } from '../ui/motel.jsx';

const LIMPIO = { desde: '', hasta: '', usuario: '', unidad: '', que: '', pagina: 1 };
const GRAVES = ['ingreso_fallido', 'usuario_bloqueado'];

export default function Auditoria() {
  const { catalogo } = useApp();
  const [f, setF] = useState(LIMPIO);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const vez = useRef(0);
  useEffect(() => {
    const n = ++vez.current;
    const { que, ...resto } = f;
    // «que» trae un tipo completo (t:ingresos) o una sola acción (a:ingreso_fallido)
    const filtro = que.startsWith('t:') ? { tipo: que.slice(2) } : que.startsWith('a:') ? { accion: que.slice(2) } : {};
    setError('');
    api.get(`/api/auditoria?${qs({ ...resto, ...filtro })}`).then((r) => { if (n === vez.current) setD(r); }).catch((e) => { if (n === vez.current) setError(e.message); });
  }, [f]);
  const poner = (c) => setF({ ...f, ...c, pagina: 1 });
  const filtrado = Object.keys(LIMPIO).some((k) => k !== 'pagina' && f[k]);
  return (
    <>
      <Cabecera titulo="Auditoría" sub="Quién hizo qué y cuándo" />
      <div className="contenido">
        <div className="filtros-auditoria">
          <label className="campo"><span>Persona</span>
            <select className="entrada" value={f.usuario} onChange={(e) => poner({ usuario: e.target.value })}>
              <option value="">Todas</option>{(d?.personas || []).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select></label>
          <label className="campo"><span>Motel</span>
            <select className="entrada" value={f.unidad} onChange={(e) => poner({ unidad: e.target.value })}>
              <option value="">Todos</option>{catalogo.unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select></label>
          <label className="campo campo-que"><span>Qué pasó</span>
            <select className="entrada" value={f.que} onChange={(e) => poner({ que: e.target.value })}>
              <option value="">Todo</option>
              {(d?.tipos || []).map((t) => (
                <optgroup key={t.k} label={t.t}><option value={`t:${t.k}`}>{t.t}: todo</option>{t.acciones.map(([k, n]) => <option key={k} value={`a:${k}`}>{n}</option>)}</optgroup>
              ))}
            </select></label>
          <label className="campo"><span>Desde</span><input className="entrada" type="date" value={f.desde} onChange={(e) => poner({ desde: e.target.value })} /></label>
          <label className="campo"><span>Hasta</span><input className="entrada" type="date" value={f.hasta} onChange={(e) => poner({ hasta: e.target.value })} /></label>
          {filtrado && <button className="btn" onClick={() => setF(LIMPIO)}><Icon n="cerrar" t={16} />Quitar filtros</button>}
        </div>
        {error && <div className="banda peligro"><Icon n="alerta" />{error}</div>}
        {!d ? !error && <Cargando /> : (
          <div className="panel tabla-envoltura">
            <table className="tabla tabla-auditoria">
              <thead><tr><th>Fecha</th><th>Quién</th><th>Qué hizo</th><th>Motel</th><th>Desde dónde</th></tr></thead>
              <tbody>
                {d.filas.map((x) => (
                  <tr key={x.id}>
                    <td className="aud-fecha num">{fechaHora(x.creado)}</td>
                    <td className="aud-quien">{x.usuarioId ? <Link to={`/configuracion/usuarios?id=${x.usuarioId}`}>{x.usuario}</Link> : x.usuario || 'Sin identificar'}</td>
                    <td className="aud-que"><strong className={GRAVES.includes(x.accion) ? 'texto-alta' : ''}>{x.nombreAccion}</strong>{x.detalle && <span className="peq suave">{x.detalle}</span>}</td>
                    <td className="aud-motel">{x.unidadId ? <NombreMotel id={x.unidadId} /> : <span className="tenue">General</span>}</td>
                    <td className="aud-donde mini tenue">{x.dispositivo || 'Equipo sin identificar'}{x.ip ? <span> · IP {x.ip}</span> : null}</td>
                  </tr>
                ))}
                {!d.filas.length && <tr><td colSpan={5} className="tenue">{filtrado ? 'Nada coincide con estos filtros.' : 'Todavía no hay registros.'}</td></tr>}
              </tbody>
            </table>
            {(d.pagina > 1 || d.hayMas) && (
              <div className="panel-cuerpo fila-entre">
                <button className="btn btn-chico" disabled={d.pagina <= 1} onClick={() => setF({ ...f, pagina: d.pagina - 1 })}><Icon n="izq" t={15} />Más recientes</button>
                <span className="tenue peq">Página {d.pagina}</span>
                <button className="btn btn-chico" disabled={!d.hayMas} onClick={() => setF({ ...f, pagina: d.pagina + 1 })}>Más antiguos<Icon n="der" t={15} /></button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

// Datos de la empresa para los PDF (cronograma y formatos): razón social, NIT, dirección de cada motel y logo.
import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import Icon from '../../ui/Icon.jsx';
import { Cargando, useAvisos } from '../../ui/componentes.jsx';

export default function Empresa() {
  const { catalogo } = useApp();
  const avisar = useAvisos();
  const [d, setD] = useState(null);
  const [v, setV] = useState(0);
  useEffect(() => { api.get('/api/empresa').then(setD).catch((e) => avisar(e.message, 'error')); }, [avisar]);
  if (!d) return <Cargando />;
  const set = (k, x) => setD({ ...d, [k]: x });
  const guardar = async () => {
    try {
      await api.put('/api/empresa', { razonSocial: d.razonSocial, nombreCorto: d.nombreCorto, nit: d.nit, direccion: d.direccion, telefono: d.telefono, unidades: d.unidades });
      avisar('Datos de la empresa guardados.');
    } catch (e) { avisar(e.message, 'error'); }
  };
  const logo = async (archivo) => {
    if (!archivo) return;
    const f = new FormData();
    f.append('archivo', archivo, archivo.name);
    const r = await fetch('/api/empresa/logo', { method: 'POST', body: f, credentials: 'same-origin', headers: { 'x-logbook': '1' } });
    if (!r.ok) return avisar((await r.json().catch(() => ({}))).error || 'No se pudo subir el logo.', 'error');
    setD({ ...d, tieneLogo: true }); setV(Date.now()); avisar('Logo actualizado.');
  };
  return (
    <section className="panel">
      <div className="panel-cab"><div><h2>Empresa</h2><p>Van en el encabezado de los PDF que se presentan a la Secretaría de Salud y otras autoridades.</p></div></div>
      <div className="panel-cuerpo pila">
        <div className="fila envolver">
          <div style={{ width: 84, height: 84, border: '1px solid var(--linea)', borderRadius: 12, display: 'grid', placeItems: 'center', background: '#fff', overflow: 'hidden' }}>
            {d.tieneLogo ? <img src={`/api/empresa/logo?v=${v}`} alt="Logo" style={{ maxWidth: '100%', maxHeight: '100%' }} /> : <Icon n="imagen" t={28} />}
          </div>
          <label className="btn"><Icon n="subir" />{d.tieneLogo ? 'Cambiar logo' : 'Subir logo'}<input type="file" accept="image/png,image/jpeg" hidden onChange={(e) => logo(e.target.files?.[0])} /></label>
          <span className="tenue peq">PNG o JPEG, hasta 2 MB.</span>
        </div>
        <div className="rejilla-campos">
          <label className="campo"><span>Razón social</span><input className="entrada" value={d.razonSocial} onChange={(e) => set('razonSocial', e.target.value)} maxLength={150} /></label>
          <label className="campo"><span>NIT</span><input className="entrada" value={d.nit} onChange={(e) => set('nit', e.target.value)} maxLength={30} /></label>
          <label className="campo"><span>Nombre corto (etiquetas QR)</span><input className="entrada" value={d.nombreCorto} onChange={(e) => set('nombreCorto', e.target.value)} maxLength={40} /></label>
          <label className="campo"><span>Teléfono</span><input className="entrada" value={d.telefono} onChange={(e) => set('telefono', e.target.value)} maxLength={40} /></label>
        </div>
        <label className="campo"><span>Dirección principal</span><input className="entrada" value={d.direccion} onChange={(e) => set('direccion', e.target.value)} maxLength={200} /></label>
        <div className="campo"><span>Dirección de cada motel</span>
          {catalogo.unidades.map((u) => (
            <label key={u.id} className="fila"><span style={{ width: 150 }} className="peq">{u.nombre}</span>
              <input className="entrada crece" value={d.unidades?.[u.id]?.direccion || ''} onChange={(e) => set('unidades', { ...d.unidades, [u.id]: { direccion: e.target.value } })} maxLength={200} /></label>
          ))}
        </div>
        <div><button className="btn btn-primario" onClick={guardar}>Guardar</button></div>
      </div>
    </section>
  );
}

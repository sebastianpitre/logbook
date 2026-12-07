// Carga inicial desde Excel: habitaciones, áreas y usuarios. Vista previa con errores antes de guardar.
import { useState } from 'react';
import { api } from '../../api.js';
import { useApp } from '../../estado.jsx';
import Icon from '../../ui/Icon.jsx';
import { useAvisos } from '../../ui/componentes.jsx';
import { leerXlsx, crearXlsx, descargar } from '../../ui/xlsx.js';
import { normalizar } from '@logica/importar.js';
import { NOMBRE_ROL } from '@logica/constantes.js';
import { plural } from '@logica/texto.js';

const HOJAS = { habitaciones: ['habitaciones', 'habitacion', 'cuartos'], areas: ['areas', 'area', 'zonas'], usuarios: ['usuarios', 'usuario', 'personal'] };

export default function Importar() {
  const { catalogo, cargarCatalogo } = useApp();
  const avisar = useAvisos();
  const [hojas, setHojas] = useState(null);
  const [archivo, setArchivo] = useState('');
  const [vista, setVista] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const plantilla = () => {
    const u = catalogo.unidades[0]?.sigla || 'ALD';
    descargar(crearXlsx([
      { nombre: 'Habitaciones', filas: [['Unidad', 'Habitación', 'Tipo'], [u, '101', 'Sencilla'], [u, '102', 'Jacuzzi']] },
      { nombre: 'Áreas', filas: [['Unidad', 'Área'], [u, 'Terraza']] },
      { nombre: 'Usuarios', filas: [['Usuario', 'Nombre', 'Rol', 'Unidades', 'Compartido', 'Cédula', 'Cargo'],
        [`recepcion.${u.toLowerCase()}`, `Recepción ${u}`, 'Recepción', u, 'sí', '', ''],
        ['nombre.apellido', 'Nombre Apellido', 'Operador de mantenimiento', u, '', '1000000002', 'Técnico'],
        ['jefe.mantenimiento', 'Nombre Apellido', 'Jefe de mantenimiento', 'todas', '', '', 'Jefe de mantenimiento']] },
    ]), 'plantilla-logbook.xlsx');
  };

  const elegir = async (f) => {
    if (!f) return;
    setOcupado(true); setVista(null); setResultado(null);
    try {
      const libro = await leerXlsx(f);
      const h = {};
      for (const [tipo, nombres] of Object.entries(HOJAS)) {
        const hoja = libro.find((x) => nombres.includes(normalizar(x.nombre)));
        if (hoja) h[tipo] = hoja.filas;
      }
      if (!Object.keys(h).length) throw new Error('No se encontraron hojas llamadas «Habitaciones», «Áreas» o «Usuarios». Use la plantilla.');
      setHojas(h); setArchivo(f.name);
      setVista(await api.post('/api/importar', { hojas: h }));
    } catch (e) { avisar(e.message, 'error'); } finally { setOcupado(false); }
  };
  const confirmar = async () => {
    setOcupado(true);
    try {
      const r = await api.post('/api/importar', { hojas, confirmar: true });
      setResultado(r); setVista(null); cargarCatalogo();
      avisar('Importación terminada.');
    } catch (e) { avisar(e.message, 'error'); } finally { setOcupado(false); }
  };
  const descargarClaves = () => descargar(crearXlsx([{ nombre: 'Claves iniciales', filas: [['Usuario', 'Nombre', 'Rol', 'Clave inicial'], ...resultado.claves.map((c) => [c.usuario, c.nombre, NOMBRE_ROL[c.rol], c.clave])] }]), 'claves-iniciales-logbook.xlsx');

  return (
    <div className="pila">
      <section className="panel panel-cuerpo pila">
        <h2>Importar desde Excel</h2>
        <p className="suave">Para la carga inicial. El archivo debe tener hojas llamadas <strong>Habitaciones</strong>, <strong>Áreas</strong> y/o <strong>Usuarios</strong>. Lo que ya existe se omite (no se duplica). Las unidades se escriben con su sigla.</p>
        <div className="fila envolver">
          <button className="btn" onClick={plantilla}><Icon n="descargar" />Descargar plantilla</button>
          <label className="btn btn-primario"><Icon n="subir" />{ocupado ? 'Leyendo…' : 'Elegir archivo .xlsx'}
            <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => { elegir(e.target.files[0]); e.target.value = ''; }} /></label>
          {archivo && <span className="tenue peq">{archivo}</span>}
        </div>
      </section>
      {vista && (
        <section className="panel panel-cuerpo pila">
          <h2>Vista previa</h2>
          <div className="fila envolver">
            <span className="pill">{plural(vista.resumen.habitaciones, 'habitación nueva', 'habitaciones nuevas')}</span>
            <span className="pill">{plural(vista.resumen.areas, 'área nueva', 'áreas nuevas')}</span>
            <span className="pill">{plural(vista.resumen.usuarios, 'usuario nuevo', 'usuarios nuevos')}</span>
          </div>
          {vista.errores.length > 0 && (
            <div className="banda peligro" style={{ alignItems: 'flex-start', flexDirection: 'column' }}>
              <span><Icon n="alerta" /> {vista.errores.length} error{vista.errores.length > 1 ? 'es' : ''}: corrija el archivo y vuelva a elegirlo.</span>
              <ul style={{ margin: 0, fontWeight: 400 }}>{vista.errores.slice(0, 30).map((e, i) => <li key={i}>{e.hoja}, fila {e.fila}: {e.mensaje}</li>)}</ul>
            </div>
          )}
          {vista.avisos.length > 0 && (
            <details><summary className="peq negrita">{vista.avisos.length} aviso{vista.avisos.length > 1 ? 's' : ''} (se omiten)</summary>
              <ul className="peq suave">{vista.avisos.slice(0, 60).map((e, i) => <li key={i}>{e.hoja}{e.fila ? `, fila ${e.fila}` : ''}: {e.mensaje}</li>)}</ul></details>
          )}
          {vista.nuevas.usuarios.length > 0 && (
            <div className="tabla-envoltura"><table className="tabla"><thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Unidades</th></tr></thead>
              <tbody>{vista.nuevas.usuarios.slice(0, 50).map((u) => <tr key={u.usuario}><td>{u.usuario}{u.compartido ? ' (compartida)' : ''}</td><td>{u.nombre}</td><td>{NOMBRE_ROL[u.rol]}</td><td>{u.todas ? 'Todas' : u.unidades.map((id) => catalogo.unidades.find((x) => x.id === id)?.sigla).join(', ')}</td></tr>)}</tbody></table></div>
          )}
          <div><button className="btn btn-primario" disabled={ocupado || vista.errores.length > 0 || !Object.values(vista.resumen).some(Boolean)} onClick={confirmar}><Icon n="check" />Importar todo</button></div>
        </section>
      )}
      {resultado && (
        <section className="panel panel-cuerpo pila">
          <div className="banda ok"><Icon n="check" />Se importaron {plural(resultado.resumen.habitaciones, 'habitación', 'habitaciones')}, {plural(resultado.resumen.areas, 'área', 'áreas')} y {plural(resultado.resumen.usuarios, 'usuario', 'usuarios')}.</div>
          {resultado.claves.length > 0 && (
            <>
              <p>Las claves iniciales se muestran <strong>solo ahora</strong>. Descárguelas y entréguelas a cada persona; deberán cambiarlas al entrar.</p>
              <div><button className="btn btn-primario" onClick={descargarClaves}><Icon n="descargar" />Descargar claves (.xlsx)</button></div>
            </>
          )}
        </section>
      )}
    </div>
  );
}

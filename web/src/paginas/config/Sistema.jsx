// §13 Estado del sistema (Superadministrador): si los respaldos se están haciendo, si la prueba mensual salió bien y qué errores ha tenido la app.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import Icon from '../../ui/Icon.jsx';
import { Cargando, numero, useAvisos } from '../../ui/componentes.jsx';
import { formatoFechaHora } from '@logica/fechas.js';
import { plural } from '@logica/texto.js';

const DIA = 864e5;
const tamano = (b) => (b == null ? '' : b > 1e9 ? `${numero(b / 1e9, 1)} GB` : `${numero(b / 1e6, b > 1e7 ? 0 : 1)} MB`);

/** Una línea con su estado: bien, por revisar o sin dato. */
function Estado({ titulo, dato, limite, ahora, vacio, bien, extra }) {
  const dias = dato?.en ? (Date.parse(ahora) - Date.parse(dato.en)) / DIA : null;
  const mal = dato && (!dato.ok || dias > limite);
  return (
    <li className="estado-sistema">
      <Icon n={!dato ? 'info' : mal ? 'alerta' : 'check'} className={!dato ? 'tenue' : mal ? 'texto-alta' : 'texto-bien'} />
      <span className="crece"><strong>{titulo}</strong>
        <span className={`peq ${mal ? 'texto-alta' : 'suave'}`}>{!dato ? vacio : !dato.ok ? `Falló el ${formatoFechaHora(dato.en)}${dato.mensaje ? `: ${dato.mensaje}` : '.'}`
          : `${dias > limite ? 'Está atrasado. El último fue el ' : bien} ${formatoFechaHora(dato.en)}${dato.bytes ? ` · ${tamano(dato.bytes)}` : ''}`}</span>
        {extra}</span>
    </li>
  );
}

export default function Sistema() {
  const avisar = useAvisos();
  const [s, setS] = useState(null);
  const [errores, setErrores] = useState(null);
  const [todos, setTodos] = useState(false);
  const cargar = useCallback(() => {
    api.get('/api/sistema').then(setS).catch((e) => avisar(e.message, 'error'));
    api.get('/api/errores').then(setErrores).catch(() => setErrores([]));
  }, [avisar]);
  useEffect(() => { cargar(); }, [cargar]);
  const revisado = async (id) => { try { await api.post(`/api/errores/${id}/revisado`); cargar(); } catch (e) { avisar(e.message, 'error'); } };
  if (!s || !errores) return <Cargando />;
  const lista = errores.filter((e) => todos || e.pendiente);
  const revisados = errores.length - errores.filter((e) => e.pendiente).length;
  return (
    <div className="pila">
      <section className="panel">
        <div className="panel-cab"><div><h2>Respaldos</h2><p>Cada noche se guarda una copia de los datos, las fotos y los documentos. El día 1 de cada mes se restaura en una base aparte para comprobar que sirve.</p></div></div>
        <ul className="lista-simple panel-cuerpo">
          <Estado titulo="Copia de cada noche" dato={s.respaldos?.ultimo} limite={2} ahora={s.ahora} bien="Se hizo el" vacio="Todavía no hay registro. Aparece después de la primera copia de la noche." />
          <Estado titulo="Prueba mensual" dato={s.respaldos?.prueba} limite={40} ahora={s.ahora} bien="La copia se restauró bien el" vacio="Todavía no se ha hecho. Se hace sola el día 1 a las 3:47 a. m."
            extra={!s.respaldos?.prueba && <span className="peq suave">Para hacerla ya, en el servidor: <code>sudo ./logbook.sh probar-respaldo</code></span>} />
          <li className="estado-sistema"><Icon n="caja" className="tenue" /><span className="crece"><strong>Tamaño de los datos</strong><span className="peq suave">{tamano(s.bytesBase)}, sin contar fotos ni documentos</span></span></li>
        </ul>
      </section>
      <section className="panel">
        <div className="panel-cab"><div><h2>Errores de la app</h2><p>Lo que falló en un celular, un computador o el servidor. No guarda lo que la persona escribió.</p></div></div>
        <ul className="lista-simple panel-cuerpo">
          {lista.map((e) => (
            <li key={e.id} className="error-app">
              <Icon n={e.pendiente ? 'alerta' : 'check'} className={e.pendiente ? 'texto-alta' : 'tenue'} />
              <span className="crece"><strong>{e.mensaje}</strong>
                <span className="peq suave">{[e.pantalla && `En ${e.pantalla}`, e.origen === 'servidor' ? 'Servidor' : e.dispositivo, e.usuario].filter(Boolean).join(' · ')}</span>
                <span className="peq suave">{plural(e.veces, 'vez', 'veces')} · la última, {formatoFechaHora(e.ultimo)}</span>
                {e.pila && <details><summary className="peq">Detalle técnico</summary><pre className="pila-error">{e.pila}</pre></details>}</span>
              {e.pendiente && <button className="btn btn-chico" onClick={() => revisado(e.id)}><Icon n="check" t={15} />Revisado</button>}
            </li>
          ))}
          {!lista.length && <li className="tenue">Sin errores por revisar.</li>}
        </ul>
        {revisados > 0 && <div className="panel-cuerpo"><button className="btn btn-chico" onClick={() => setTodos(!todos)}>{todos ? 'Ver solo los que faltan' : `Ver también ${plural(revisados, 'revisado', 'revisados')}`}</button></div>}
      </section>
    </div>
  );
}

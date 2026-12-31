// Acceso rápido «Escanear QR» del ícono de la app: abre el lector y lleva a donde diga el código.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Cabecera } from '../Marco.jsx';
import Icon from '../ui/Icon.jsx';
import { LectorQR, rutaDeQR } from '../ui/lectorQR.jsx';
import { alLiberar } from '../ui/historia.js';

export default function Escanear() {
  const nav = useNavigate();
  const [abierto, setAbierto] = useState(true);
  return (<>
    <Cabecera titulo="Escanear QR" volver="/" />
    <div className="contenido estrecho">
      <p className="suave">Apunte la cámara al código de la puerta, del equipo o de la herramienta.</p>
      <button className="btn btn-primario" onClick={() => setAbierto(true)}><Icon n="qr" />Abrir el lector</button>
    </div>
    {abierto && <LectorQR onCerrar={() => setAbierto(false)} onLeer={(t) => { const r = rutaDeQR(t); if (!r) return false; setAbierto(false); alLiberar(() => nav(r, { replace: true })); return true; }} />}
  </>);
}

// Gráficas propias en SVG/HTML, sin librerías: línea con cruz y globo, y barras horizontales.
// Colores de serie validados (CVD y contraste) para claro y oscuro: --serie-1 verde petróleo, --serie-2 coral profundo (12.3).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { numero } from './componentes.jsx';
import { EtiquetaUrgencia } from './urgencia.jsx';

function Globo({ g }) {
  if (!g) return null;
  const left = Math.max(8, Math.min(g.x + 14, window.innerWidth - 230));
  const top = Math.max(8, g.y - 70);
  return createPortal(<div className="globo" style={{ left, top }}><strong>{g.titulo}</strong>{g.lineas.map((l) => <div key={l.t}><i style={{ display: 'inline-block', width: 10, height: 3, background: l.c, marginRight: 6, verticalAlign: 'middle' }} />{l.t}: {l.v}</div>)}</div>, document.body);
}

export function escalaNice(max) {
  if (max <= 0) return { max: 1, pasos: [0, 1] };
  const exp = 10 ** Math.floor(Math.log10(max));
  const n = max / exp;
  const paso = (n <= 2 ? 0.5 : n <= 5 ? 1 : 2) * exp;
  const tope = Math.ceil(max / paso) * paso;
  const pasos = [];
  for (let v = 0; v <= tope + 1e-9; v += paso) pasos.push(Math.round(v * 1000) / 1000);
  return { max: tope, pasos };
}

/** Línea con varias series sobre las mismas x. series: [{ clave, nombre, color }] (color = variable CSS). */
export function LineaSeries({ puntos, series, titulo, alto = 220, onPunto = null }) {
  const [g, setG] = useState(null);
  const [hover, setHover] = useState(null);
  const ref = useRef(null);
  const caja = useRef(null);
  // El dibujo usa el ancho real del contenedor: así el texto conserva su tamaño también en el celular
  const [ancho, setAncho] = useState(640);
  useEffect(() => {
    const el = caja.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const o = new ResizeObserver(([e]) => setAncho(Math.max(280, Math.round(e.contentRect.width))));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const m = { t: 14, r: 40, b: 28, l: 34 };
  const w = ancho - m.l - m.r, h = alto - m.t - m.b;
  const max = Math.max(1, ...puntos.flatMap((p) => series.map((s) => p[s.clave])));
  const { max: tope, pasos } = escalaNice(max);
  const x = (i) => m.l + (puntos.length <= 1 ? w / 2 : (i * w) / (puntos.length - 1));
  const y = (v) => m.t + h - (v / tope) * h;
  const mover = (e) => {
    const r = ref.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * ancho;
    const i = Math.max(0, Math.min(puntos.length - 1, Math.round(((px - m.l) / w) * (puntos.length - 1))));
    setHover(i);
    setG({ x: e.clientX, y: e.clientY, titulo: puntos[i].etiqueta, lineas: series.map((s) => ({ t: s.nombre, v: numero(puntos[i][s.clave]), c: s.color })) });
  };
  const salto = Math.max(1, Math.ceil(puntos.length / Math.max(3, Math.floor(ancho / 90))));
  const conEtiqueta = (i) => i === puntos.length - 1 || (i % salto === 0 && puntos.length - 1 - i >= salto * 0.75);
  // Etiquetas directas al final de cada línea, sin chocar
  const finales = series.map((s) => ({ s, y: y(puntos.at(-1)?.[s.clave] ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < finales.length; i++) if (finales[i].y - finales[i - 1].y < 14) finales[i].y = finales[i - 1].y + 14;
  return (
    <div ref={caja}>
      <svg ref={ref} className="grafica" viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={titulo}
        onPointerMove={mover} onPointerDown={mover} onPointerLeave={() => { setG(null); setHover(null); }} onClick={() => { if (onPunto && hover != null) { setG(null); onPunto(puntos[hover]); } }} style={{ touchAction: 'pan-y', cursor: onPunto ? 'pointer' : undefined }}>
        {pasos.map((v) => <g key={v}><line className="reja" x1={m.l} x2={ancho - m.r} y1={y(v)} y2={y(v)} /><text x={m.l - 6} y={y(v) + 4} textAnchor="end">{numero(v)}</text></g>)}
        {puntos.map((p, i) => conEtiqueta(i) && <text key={p.clave} x={x(i)} y={alto - 8} textAnchor="middle">{p.etiqueta}</text>)}
        {series.map((s) => (
          <path key={s.clave} d={puntos.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[s.clave])}`).join('')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {puntos.length > 0 && finales.map(({ s, y: yy }) => <text key={s.clave} x={ancho - m.r + 6} y={yy + 4} style={{ fill: 'var(--tinta-2)', fontWeight: 700 }}>{numero(puntos.at(-1)[s.clave])}</text>)}
        {hover != null && (
          <>
            <line className="cruz" x1={x(hover)} x2={x(hover)} y1={m.t} y2={m.t + h} />
            {series.map((s) => <circle key={s.clave} cx={x(hover)} cy={y(puntos[hover][s.clave])} r={5} fill={s.color} stroke="var(--panel)" strokeWidth="2" />)}
          </>
        )}
        <rect x={m.l} y={m.t} width={w} height={h} fill="transparent" />
      </svg>
      <Globo g={g} />
    </div>
  );
}

export function Leyenda({ series }) {
  return <div className="leyenda">{series.map((s) => <span key={s.clave}><i style={{ '--c': s.color }} />{s.nombre}</span>)}</div>;
}

/** Barras horizontales en HTML. datos: [{ clave, nombre, n, color?, detalle? }]. §10 `onAbrir(d)`: la barra abre su lista. */
/** `urgencia` en un dato: su nombre va con la etiqueta fija de esa urgencia. */
export function BarrasLista({ datos, formato = (v) => numero(v), max, vacio = 'Sin datos en el periodo.', onAbrir = null }) {
  if (!datos.length) return <p className="tenue peq">{vacio}</p>;
  const tope = max ?? Math.max(1, ...datos.map((d) => d.n));
  return (
    <div className="barras-lista">
      {datos.map((d) => {
        const toca = onAbrir && d.n > 0;
        const T = toca ? 'button' : 'div';
        return (
          <T key={d.clave} className="item" {...(toca ? { type: 'button', onClick: () => onAbrir(d) } : {})} title={d.detalle || `${d.nombre}: ${formato(d.n)}`}>
            <span className="nombre">{d.urgencia ? <EtiquetaUrgencia codigo={d.urgencia} /> : d.nombre}</span>
            {/* §11.3 Una barra en 0 no dibuja nada */}
            <span className="barra-fondo">{d.n > 0 && <span style={{ width: `${Math.max(2, (100 * d.n) / tope)}%`, '--c': d.color || 'var(--serie-1)' }} />}</span>
            <span className="valor">{formato(d.n)}</span>
          </T>
        );
      })}
    </div>
  );
}

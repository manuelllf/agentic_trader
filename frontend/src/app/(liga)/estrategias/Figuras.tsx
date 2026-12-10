import type { CSSProperties } from "react";

// Figuras de las páginas de estrategia. Son ejemplos inventados: sus cifras no salen de la liga.

/** Pesos de una cartera de ejemplo frente al tope del 30 % al comprar. */
export function FiguraAlpha({ empresa, caja, pie }: { empresa: (letra: string) => string; caja: string; pie: string }) {
  const pesos = [
    { nombre: empresa("A"), peso: 28 },
    { nombre: empresa("B"), peso: 21 },
    { nombre: empresa("C"), peso: 17 },
    { nombre: empresa("D"), peso: 9 },
    { nombre: caja, peso: 25, esCaja: true },
  ];
  return (
    <figure className="est-fig">
      {pesos.map(p => (
        <div key={p.nombre} className="est-barra">
          <span>{p.nombre}</span>
          <div className={p.esCaja ? "est-pista caja" : "est-pista"}><i style={{ width: `${p.peso}%` }} /></div>
          <em>{p.peso} %</em>
        </div>
      ))}
      <figcaption>{pie}</figcaption>
    </figure>
  );
}

/** Un hueco de ejemplo: entra a 100, tras tres sesiones marca el objetivo y se vende en el día 11. */
export function FiguraOmega({ etiquetas, pie }: {
  etiquetas: { base: string; entrada: string; sesiones: string; objetivo: string; venta: string; dia0: string; tope: string; aria: string };
  pie: string;
}) {
  return (
    <figure className="est-fig">
      <svg viewBox="0 0 640 280" role="img" aria-label={etiquetas.aria}>
        <text className="t" x="40" y="20">{etiquetas.base}</text>
        <line className="ax" x1="40" y1="250" x2="600" y2="250" />
        <line className="ax d" x1="600" y1="40" x2="600" y2="250" />
        <line className="obj" x1="40" y1="80" x2="600" y2="80" />
        <path className="linea trazo" pathLength={1}
          d="M40,215 L46.2,207.5 L52.4,195 L58.7,185 L64.9,170 L71.1,155 L77.3,135 L83.6,120 L89.8,105 L96,90 L102.2,80 L108.4,77.5" />
        <circle className="pto" cx="40" cy="215" r="5" />
        <circle className="pto" cx="58.7" cy="185" r="5" />
        <circle className="pto" cx="108.4" cy="77.5" r="5" />
        <text className="t" x="48" y="236">{etiquetas.entrada}</text>
        <text className="t" x="70" y="206">{etiquetas.sesiones}</text>
        <text className="t" x="600" y="70" textAnchor="end">{etiquetas.objetivo}</text>
        <text className="t" x="122" y="112">{etiquetas.venta}</text>
        <text className="t" x="40" y="268">{etiquetas.dia0}</text>
        <text className="t" x="600" y="268" textAnchor="end">{etiquetas.tope}</text>
      </svg>
      <figcaption>{pie}</figcaption>
    </figure>
  );
}

const ELEGIDAS: Record<string, number> = { "1,0": 0.1, "4,1": 0.5, "7,2": 0.9, "2,3": 1.3, "8,4": 1.7 };

/** Cincuenta empresas; las cinco elegidas se marcan una a una y la barra de abajo muestra su peso igual. */
export function FiguraLambda({ aria, pie }: { aria: string; pie: string }) {
  const puntos = [];
  for (let fila = 0; fila < 5; fila++) {
    for (let columna = 0; columna < 10; columna++) {
      const retraso = ELEGIDAS[`${columna},${fila}`];
      const elegida = retraso !== undefined;
      puntos.push(
        <circle key={`${columna}-${fila}`} className={elegida ? "pt sel" : "pt"}
          style={elegida ? ({ "--d": `${retraso}s` } as CSSProperties) : undefined}
          cx={40 + columna * 60} cy={30 + fila * 40} r={elegida ? 9 : 7} />,
      );
    }
  }
  return (
    <figure className="est-fig">
      <svg viewBox="0 0 640 220" role="img" aria-label={aria}>{puntos}</svg>
      <div className="est-pesos" aria-hidden="true"><i /><i /><i /><i /><i /></div>
      <figcaption>{pie}</figcaption>
    </figure>
  );
}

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

// Curvas del ejemplo ilustrativo: línea y relleno salen de los mismos puntos, así que siempre cuadran.

export type Punto = { x: number; y: number };

export type Lienzo = { ancho: number; alto: number; margen: number; maximo: number; minimo?: number };

const r = (n: number) => n.toFixed(1);

/** Rentabilidades acumuladas (%) a puntos del lienzo: `minimo` % (0 por defecto) abajo y `maximo` % arriba, con margen. */
export function puntos(valores: readonly number[], l: Lienzo): Punto[] {
  const util = l.alto - 2 * l.margen;
  const minimo = l.minimo ?? 0;
  const paso = l.ancho / (valores.length - 1);
  return valores.map((v, i) => ({
    x: i * paso, y: l.alto - l.margen - ((v - minimo) / (l.maximo - minimo)) * util,
  }));
}

// Spline de Catmull-Rom pasada a Bézier: la curva atraviesa cada punto y se puede recorrer al revés.
function segmentos(p: readonly Punto[]): string {
  let d = "";
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(i - 1, 0)], b = p[i], c = p[i + 1], e = p[Math.min(i + 2, p.length - 1)];
    d += ` C${r(b.x + (c.x - a.x) / 6)} ${r(b.y + (c.y - a.y) / 6)} `
      + `${r(c.x - (e.x - b.x) / 6)} ${r(c.y - (e.y - b.y) / 6)} ${r(c.x)} ${r(c.y)}`;
  }
  return d;
}

export function trazo(p: readonly Punto[]): string {
  return `M${r(p[0].x)} ${r(p[0].y)}${segmentos(p)}`;
}

/** Zona entre las dos curvas: ida por la primera y vuelta por la segunda con el mismo trazado. */
export function area(a: readonly Punto[], b: readonly Punto[]): string {
  const vuelta = [...b].reverse();
  return `${trazo(a)} L${r(vuelta[0].x)} ${r(vuelta[0].y)}${segmentos(vuelta)} Z`;
}

/** Rentabilidad acumulada (%) del S&P 500 del ejemplo; es la misma en todos los gráficos. */
export const SP_EJEMPLO = [0, 0.9, 2.0, 2.2, 3.2, 3.4, 4.7, 4.2, 5.8, 6.4, 6.7, 8.3, 8.8, 9.3] as const;

/** Estrategias del ejemplo: cada una termina en la rentabilidad que muestra su tarjeta. */
export const EST_EJEMPLO = {
  calidad: [0, 1.1, 2.5, 3.8, 4.6, 5.2, 5.6, 6.9, 6.8, 8.0, 9.2, 10.4, 11.6, 12.4],
  alpha: [0, 1.2, 2.6, 3.5, 4.9, 6.0, 6.6, 8.0, 8.7, 10.2, 11.4, 12.3, 13.4, 14.2],
  omega: [0, 0.8, 1.6, 3.6, 3.2, 4.2, 6.4, 6.2, 8.4, 7.6, 9.9, 9.6, 9.8, 9.9],
  lambda: [0, 1.0, 2.2, 2.0, 3.6, 4.8, 6.0, 4.6, 5.5, 5.9, 6.6, 7.9, 8.0, 8.2],
} as const satisfies Record<string, readonly number[]>;

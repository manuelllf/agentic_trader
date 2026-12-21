// Curvas de la portada: línea y relleno salen de los mismos puntos, así que siempre cuadran.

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

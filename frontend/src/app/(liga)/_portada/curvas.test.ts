import { describe, expect, it } from "vitest";
import { area, puntos, trazo, type Lienzo } from "./curvas";

const L: Lienzo = { ancho: 120, alto: 44, margen: 5, maximo: 10 };

describe("curvas de la portada", () => {
  it("0 % queda abajo y el máximo arriba, respetando el margen", () => {
    const p = puntos([0, 10], L);
    expect(p[0]).toEqual({ x: 0, y: 39 });
    expect(p[1]).toEqual({ x: 120, y: 5 });
  });

  it("la línea y el relleno usan exactamente los mismos tramos", () => {
    const a = puntos([0, 2, 5, 4, 9], L);
    const b = puntos([0, 1, 3, 3.5, 6], L);
    const tramos = (d: string) => d.split(" C").slice(1).join(" C");
    // La ida del relleno es la línea de la estrategia, tramo por tramo.
    expect(area(a, b).startsWith(trazo(a))).toBe(true);
    // La vuelta recorre la del S&P al revés: mismos puntos extremos.
    expect(area(a, b)).toContain(`L${b[b.length - 1].x.toFixed(1)} ${b[b.length - 1].y.toFixed(1)}`);
    expect(tramos(area(a, b)).endsWith(`${b[0].x.toFixed(1)} ${b[0].y.toFixed(1)} Z`)).toBe(true);
  });

  it("cada serie de prueba produce un punto por valor y queda dentro del lienzo", () => {
    // Series de prueba locales: no son datos de mercado.
    const base = [0, 0.5, 1.5, 2.0, 3.0];
    const variantes = [
      [0, 0.8, 1.2, 2.4, 3.2],
      [0, 0.3, 1.1, 1.9, 2.7],
    ];
    for (const serie of [base, ...variantes]) {
      const p = puntos(serie, L);
      expect(p).toHaveLength(serie.length);
      expect(p[0]).toEqual({ x: 0, y: L.alto - L.margen });
      expect(p.at(-1)?.x).toBe(L.ancho);
      expect(p.every((pt) => pt.y >= L.margen && pt.y <= L.alto - L.margen)).toBe(true);
    }
  });
});

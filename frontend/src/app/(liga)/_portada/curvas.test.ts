import { describe, expect, it } from "vitest";
import { area, EST_EJEMPLO, puntos, SP_EJEMPLO, trazo, type Lienzo } from "./curvas";

const L: Lienzo = { ancho: 120, alto: 44, margen: 5, maximo: 10 };

describe("curvas del ejemplo", () => {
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

  it("cada serie del ejemplo arranca en 0 y acaba en la cifra de su tarjeta", () => {
    expect(SP_EJEMPLO[0]).toBe(0);
    expect(SP_EJEMPLO.at(-1)).toBe(9.3);
    const finales = { calidad: 12.4, alpha: 14.2, omega: 9.9, lambda: 8.2 };
    for (const [clave, fin] of Object.entries(finales)) {
      const serie = EST_EJEMPLO[clave as keyof typeof EST_EJEMPLO];
      expect(serie[0]).toBe(0);
      expect(serie.at(-1)).toBe(fin);
      expect(serie).toHaveLength(SP_EJEMPLO.length);
    }
  });
});

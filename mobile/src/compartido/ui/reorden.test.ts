import { describe, expect, it } from "vitest";
import { DURACION_REORDEN_MS, planReorden, type PosicionFila } from "./reorden";

const fila = (clave: string, y: number, alto: number): PosicionFila => ({ clave, y, alto });

describe("plan de reorden al cambiar de lista", () => {
  it("las filas presentes en ambas listas se deslizan de su sitio viejo al nuevo", () => {
    const previas = [fila("a", 0, 62), fila("b", 62, 62), fila("c", 124, 62)];
    const plan = planReorden(previas, ["c", "a", "b"], 62, new Map());
    expect(plan.movimientos).toEqual([
      { clave: "c", desde: 124, entra: false },
      { clave: "a", desde: -62, entra: false },
      { clave: "b", desde: -62, entra: false },
    ]);
    expect(plan.salientes).toEqual([]);
  });

  it("usa la altura medida de cada fila, no una altura fija", () => {
    const previas = [fila("a", 0, 80), fila("b", 80, 40)];
    const plan = planReorden(previas, ["b", "a"], 62, new Map());
    expect(plan.movimientos).toEqual([
      { clave: "b", desde: 80, entra: false },
      { clave: "a", desde: -40, entra: false },
    ]);
  });

  it("las que entran no se deslizan y las que salen quedan fuera con su sitio y alto", () => {
    const previas = [fila("a", 0, 62), fila("b", 62, 62)];
    const plan = planReorden(previas, ["b", "nueva"], 62, new Map());
    expect(plan.movimientos).toEqual([
      { clave: "b", desde: 62, entra: false },
      { clave: "nueva", desde: 0, entra: true },
    ]);
    expect(plan.salientes).toEqual([fila("a", 0, 62)]);
  });

  it("una fila nueva ocupa la altura por defecto al calcular el destino de las siguientes", () => {
    const previas = [fila("a", 0, 62), fila("b", 62, 62)];
    const plan = planReorden(previas, ["nueva", "b", "a"], 50, new Map());
    expect(plan.movimientos.find((m) => m.clave === "b")?.desde).toBe(12);
    expect(plan.movimientos.find((m) => m.clave === "a")?.desde).toBe(-112);
  });

  it("al interrumpir la animación parte del desplazamiento ya aplicado, sin saltos", () => {
    const previas = [fila("a", 0, 62), fila("b", 62, 62)];
    const plan = planReorden(previas, ["b", "a"], 62, new Map([["a", -20], ["b", 30]]));
    // b iba a 30 de su sitio viejo (92 visuales): hasta su nuevo sitio 0 quedan 92.
    expect(plan.movimientos.find((m) => m.clave === "b")?.desde).toBe(92);
    expect(plan.movimientos.find((m) => m.clave === "a")?.desde).toBe(-82);
  });

  it("sin lista previa todo entra y sin lista nueva todo sale", () => {
    expect(planReorden([], ["a"], 62, new Map())).toEqual({
      movimientos: [{ clave: "a", desde: 0, entra: true }],
      salientes: [],
    });
    expect(planReorden([fila("a", 0, 62)], [], 62, new Map())).toEqual({
      movimientos: [],
      salientes: [fila("a", 0, 62)],
    });
  });

  it("la duración no supera los 280 ms", () => {
    expect(DURACION_REORDEN_MS).toBeLessThanOrEqual(280);
    expect(DURACION_REORDEN_MS).toBeGreaterThan(0);
  });
});

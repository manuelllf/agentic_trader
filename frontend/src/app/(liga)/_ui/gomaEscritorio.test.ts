import { describe, expect, it } from "vitest";
import { desplazamientoGoma } from "./gomaEscritorio";

describe("desplazamientoGoma", () => {
  it("al tirar hacia arriba en el tope, el contenido baja con resistencia", () => {
    expect(desplazamientoGoma(0, -100, "tope")).toBeCloseTo(35);
    // La segunda pasada frena mas cuanto mas se ha estirado.
    expect(desplazamientoGoma(35, -100, "tope")).toBeLessThan(70);
    expect(desplazamientoGoma(35, -100, "tope")).toBeGreaterThan(35);
  });

  it("en el fondo el signo manda al reves y nunca pasa de 56 px", () => {
    expect(desplazamientoGoma(0, 100, "fondo")).toBeCloseTo(-35);
    expect(desplazamientoGoma(-50, 500, "fondo")).toBe(-56);
    expect(desplazamientoGoma(50, -500, "tope")).toBe(56);
  });

  it("al volver la rueda, el desplazamiento regresa hacia cero sin pasarse del borde contrario", () => {
    const vuelta = desplazamientoGoma(35, 100, "tope");
    expect(vuelta).toBeLessThan(35);
    expect(vuelta).toBeGreaterThanOrEqual(0);
    expect(desplazamientoGoma(0, 100, "tope")).toBe(0);
    expect(desplazamientoGoma(0, -100, "fondo")).toBe(0);
  });
});

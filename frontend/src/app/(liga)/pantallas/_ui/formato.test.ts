import { describe, expect, it } from "vitest";
import { formatearMetrica, perVisible, type Traductor } from "./formato";
import type { FilaPantalla } from "../datos";

const t: Traductor = (clave) => clave;

function fila(parcial: Partial<FilaPantalla>): FilaPantalla {
  return {
    ticker: "AZUL", nombre: "Azul", sector: "Industrials", nota: 50, nota_previa: null,
    delta: null, nueva: null, per: null, per_percentil: null, metricas: {}, ...parcial,
  };
}

describe("perVisible", () => {
  it("un PER positivo menor de 1 no se enseña", () => {
    expect(perVisible(0.000006)).toBeNull();
    expect(perVisible(0.5)).toBeNull();
    expect(perVisible(1)).toBe(1);
    expect(perVisible(12.5)).toBe(12.5);
    expect(perVisible(-3)).toBe(-3);
    expect(perVisible(null)).toBeNull();
  });

  it("la métrica PER desconocida sale como n/d y no como 0,0x", () => {
    expect(formatearMetrica("per_bajo", fila({ per: 0.000006 }), "es", t)).toBe("pantalla_per_sin_dato");
    expect(formatearMetrica("per_bajo", fila({ per: 12.5 }), "es", t)).toBe("pantalla_metrica_per");
  });
});

import { describe, expect, it } from "vitest";
import { CERRADA, RECIEN, VIVA } from "@vennett/liga-dominio/serieJornada.prueba";
import { indiceCercano, inicioPeriodo, periodosDisponibles, ventana } from "./grafica";
import type { PuntoSerie } from "./tipos";

const serieEjemplo: PuntoSerie[] = Array.from({ length: 10 }, (_, i) => ({
  dia: `2026-10-${String(i + 1).padStart(2, "0")}`,
  estrategia: i * 1.5,
  sp500: i * 0.5,
  provisional: false,
  jornada: i < 5 ? 1 : 2,
}));

describe("grafica de rendimiento", () => {
  it("calcula periodos disponibles según longitud y jornadas", () => {
    const disp = periodosDisponibles(serieEjemplo);
    expect(disp.dia).toBe(true);
    expect(disp.semana).toBe(true);
    expect(disp.mes).toBe(false);
    expect(disp.jornada).toBe(true);
    expect(disp.total).toBe(true);
  });

  it("rebasa la ventana a 0 % en el primer punto", () => {
    const v = ventana(serieEjemplo, "semana");
    expect(v).toHaveLength(6);
    expect(v[0]?.estrategia).toBeCloseTo(0, 6);
    expect(v[0]?.sp500).toBeCloseTo(0, 6);
    expect(v[v.length - 1]!.estrategia).toBeGreaterThan(0);
  });

  it("devuelve inicioPeriodo null si no hay al menos 2 puntos", () => {
    expect(inicioPeriodo(serieEjemplo.slice(0, 1), "total")).toBeNull();
  });

  it("acota indiceCercano a los extremos y tolera NaN", () => {
    expect(indiceCercano(-10, 0, 200, 10)).toBe(0);
    expect(indiceCercano(250, 0, 200, 10)).toBe(9);
    expect(indiceCercano(100, 0, 200, 10)).toBe(5);
    expect(indiceCercano(Number.NaN, 0, 200, 10)).toBe(0);
  });
});

describe("periodo «Jornada» de la ficha", () => {
  const fin = (serie: PuntoSerie[]) => ventana(serie, "jornada").at(-1)!;

  it("con la jornada cerrada o en juego acaba en la cifra del servidor", () => {
    expect(fin(CERRADA).estrategia).toBeCloseTo(11.1594, 4);
    expect(fin(VIVA).estrategia).toBeCloseTo(2.8077, 4);
  });

  it("recién empezada no lo ofrece", () => {
    expect(inicioPeriodo(RECIEN, "jornada")).toBeNull();
  });

  it("al volver a la jornada 1 con la temporada nueva no salta a la anterior", () => {
    const otra = VIVA.map((p) => (p.jornada === 3 ? { ...p, jornada: 1 } : p));
    expect(fin(otra).estrategia).toBeCloseTo(2.8077, 4);
  });
});

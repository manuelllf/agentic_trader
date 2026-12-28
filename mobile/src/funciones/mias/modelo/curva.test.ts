import { describe, expect, it } from "vitest";
import { CERRADA, RECIEN, VIVA } from "@vennett/liga-dominio/serieJornada.prueba";
import { calcularCurva, separarEtiquetas, tramoSerie, trazoCurva } from "./curva";
import type { PuntoSerie } from "./tipos";

const SERIE: PuntoSerie[] = [
  { dia: "2026-11-02", estrategia: 0, sp500: 0, jornada: 1 },
  { dia: "2026-11-06", estrategia: 4, sp500: 1, jornada: 2 },
  { dia: "2026-11-09", estrategia: 5.04, sp500: 2.01, jornada: 2 },
  { dia: "2026-11-13", estrategia: 6.08, sp500: 0, jornada: 2 },
];

describe("tramoSerie", () => {
  it("rebasea correctamente el tramo total y el de la última jornada", () => {
    const total = tramoSerie(SERIE, "T");
    expect(total).toHaveLength(4);
    expect(total[0]?.e).toBeCloseTo(0, 5);
    expect(total[3]?.e).toBeCloseTo(6.08, 2);

    const semana = tramoSerie(SERIE, "J");
    // La base es el cierre que abre la jornada 2, que ya lleva su número.
    expect(semana).toHaveLength(3);
    expect(semana[0]?.e).toBeCloseTo(0, 5);
    expect(semana[1]?.e).toBeCloseTo(1, 2);
  });

  it("devuelve vacío si hay menos de dos puntos", () => {
    expect(tramoSerie([], "T")).toEqual([]);
    expect(tramoSerie([SERIE[0]!], "T")).toEqual([]);
  });
});

describe("trazoCurva y separarEtiquetas", () => {
  it("genera un camino SVG válido con comandos M y C", () => {
    const d = trazoCurva([0, 2, 1, 4], 390, 200, 0, 4);
    expect(d.startsWith("M0.0 ")).toBe(true);
    expect(d).toContain("C");
    expect(d.endsWith("390.0 14.0")).toBe(true);
  });

  it("separa las etiquetas cuando quedan demasiado juntas", () => {
    const [ye, ys] = separarEtiquetas(48, 52);
    expect(Math.abs(ye - ys)).toBeGreaterThanOrEqual(17);
    expect(ye).toBeLessThan(ys);
  });

  it("respeta las posiciones si ya están suficientemente separadas", () => {
    expect(separarEtiquetas(20, 60)).toEqual([20, 60]);
  });

  it("calcula la curva completa y devuelve null con menos de 2 puntos", () => {
    const tramo = tramoSerie(SERIE, "T");
    const curva = calcularCurva(tramo);
    expect(curva).not.toBeNull();
    expect(curva?.diferencia).toBeCloseTo(6.08, 2);
    expect(curva?.caminoArea.endsWith("L390 200L0 200Z")).toBe(true);
    expect(calcularCurva([])).toBeNull();
  });
});

describe("«Semana» es la jornada del servidor, desde su cierre base", () => {
  const fin = (serie: PuntoSerie[]) => tramoSerie(serie, "J").at(-1)!;

  it("con la jornada cerrada coincide con liga.resultados", () => {
    expect(fin(CERRADA).e).toBeCloseTo(11.1594, 4);
    expect(fin(CERRADA).s).toBeCloseTo(1.9417, 4);
    expect(tramoSerie(CERRADA, "J")[0]!.dia).toBe("2026-11-27");
  });

  it("con la jornada en juego coincide con el ranking", () => {
    expect(fin(VIVA).e).toBeCloseTo(2.8077, 4);
    expect(fin(VIVA).s).toBeCloseTo(0.5714, 4);
  });

  it("recién empezada no enseña la semana anterior", () => {
    expect(tramoSerie(RECIEN, "J")).toEqual([]);
  });

  it("al volver a la jornada 1 con la temporada nueva no salta a la anterior", () => {
    const otra = VIVA.map((p) => (p.jornada === 3 ? { ...p, jornada: 1 } : p));
    expect(fin(otra).e).toBeCloseTo(2.8077, 4);
    expect(fin(otra).s).toBeCloseTo(0.5714, 4);
  });
});

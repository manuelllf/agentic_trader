import { describe, expect, it } from "vitest";
import { CERRADA, RECIEN, VIVA } from "@vennett/liga-dominio/serieJornada.prueba";
import appFichaEs from "@vennett/textos/messages/es/appFicha.json";
import type { FichaApi } from "./tipos";
import {
  coordenadasGrafica,
  extraerDatosTarjeta,
  modosDisponibles,
  nombreArchivoTarjeta,
  puedeCompartirFicha,
} from "./tarjeta";

const catalogo = appFichaEs as Record<string, string>;
function t(clave: string, valores?: Record<string, string | number>): string {
  const plantilla = catalogo[clave] ?? clave;
  return plantilla.replace(/\{(\w+)\}/g, (_, k) => String(valores?.[k] ?? `{${k}}`));
}

const fichaBase = {
  id: "est-1",
  nombre: "Calidad sin deuda",
  casa: null,
  autor: "Manuel",
  estado: "activa",
  visibilidad: "publicada",
  es_dueno: true,
  escudo: { forma: "escudo", dibujo: "liso", color1: "#0B6E68", color2: null, iniciales: "CS" },
  jornadas: [
    { numero: 1, jornada_total: 14, rentabilidad: "1.5", sp500: "0.8" },
    { numero: 2, jornada_total: 14, rentabilidad: "-0.4", sp500: "0.2" },
    { numero: 3, jornada_total: 14, rentabilidad: "3.8", sp500: "1.4" },
  ],
  posiciones: [
    { ticker: "MU", nombre: "Micron", peso: "20" },
    { ticker: "TSM", nombre: "TSMC", peso: "20" },
  ],
  receta: null,
  rendimiento: {
    estado: "disponible",
    metodologia: "",
    oficial_hasta: "2026-11-27",
    provisional_hasta: null,
    serie: [
      { dia: "2026-11-01", estrategia: 0, sp500: 0, provisional: false, jornada: 1 },
      { dia: "2026-11-10", estrategia: 4.2, sp500: 1.9, provisional: false, jornada: 2 },
      { dia: "2026-11-20", estrategia: 7.5, sp500: 3.1, provisional: false, jornada: 3 },
      { dia: "2026-11-27", estrategia: 11.4, sp500: 4.9, provisional: false, jornada: 3 },
    ],
    metricas: null,
  },
} as unknown as FichaApi;

describe("tarjeta compartible (mobile)", () => {
  it("detecta cuando la ficha no tiene resultados compartibles", () => {
    const vacia = { ...fichaBase, jornadas: [], mercado: null, rendimiento: null } as unknown as FichaApi;
    expect(puedeCompartirFicha(vacia)).toBe(false);
    expect(modosDisponibles(vacia)).toEqual([]);
  });

  it("extrae datos reales en semana con formato editorial sin puntos medios", () => {
    const datos = extraerDatosTarjeta(fichaBase, "semana", "es", t);
    expect(datos).not.toBeNull();
    expect(datos?.principal).toBe(3.8);
    expect(datos?.diff).toBeCloseTo(2.4, 5);
    expect(datos?.cifraGrande).toBe("+2,4");
    expect(datos?.subtitulo).toBe("puntos frente al S&P, jornada 3");
    expect(datos?.spTexto).toBe("S&P +1,4\u00A0%");
  });

  it("extrae datos reales en temporada con caída de mercado y diferencia positiva", () => {
    const bajista = {
      ...fichaBase,
      rendimiento: {
        estado: "disponible",
        metodologia: "",
        oficial_hasta: "2026-11-27",
        provisional_hasta: null,
        serie: [
          { dia: "2026-11-01", estrategia: 0, sp500: 0, provisional: false },
          { dia: "2026-11-27", estrategia: -1.9, sp500: -4.1, provisional: false },
        ],
        metricas: null,
      },
    } as unknown as FichaApi;
    const datos = extraerDatosTarjeta(bajista, "temporada", "es", t);
    expect(datos?.principal).toBe(-1.9);
    expect(datos?.diff).toBeCloseTo(2.2, 5);
    expect(datos?.cifraGrande).toBe("+2,2");
    expect(datos?.subtitulo).toBe("puntos frente al S&P, temporada");
  });

  it("calcula coordenadas válidas para la gráfica y limpia nombres de archivo", () => {
    const { est, sp, yCero } = coordenadasGrafica(
      [{ estrategia: 0, sp500: 0 }, { estrategia: 3.8, sp500: 1.4 }],
      192,
      114,
    );
    expect(est).toHaveLength(2);
    expect(sp).toHaveLength(2);
    expect(est[1]?.y).toBeLessThan(yCero);
    expect(nombreArchivoTarjeta("Acción y Márgenes")).toBe("vennett-accion-y-margenes.png");
  });
});

describe("minigráfica semanal de la tarjeta", () => {
  const con = (serie: unknown, numero: number, rentabilidad: number, sp500: number) =>
    ({
      ...fichaBase,
      jornadas: [{ numero, jornada_total: 12, rentabilidad, sp500 }],
      rendimiento: { ...fichaBase.rendimiento, serie },
    }) as unknown as FichaApi;
  const puntos = (ficha: FichaApi) => extraerDatosTarjeta(ficha, "semana", "es", t)!.puntos;

  it("con la jornada cerrada acaba en la cifra de liga.resultados", () => {
    const fin = puntos(con(CERRADA, 2, 11.1594, 1.9417)).at(-1)!;
    expect(fin.estrategia).toBeCloseTo(11.1594, 4);
    expect(fin.sp500).toBeCloseTo(1.9417, 4);
  });

  it("con la jornada en juego acaba en la cifra del ranking", () => {
    const fin = puntos(con(VIVA, 3, 2.8077, 0.5714)).at(-1)!;
    expect(fin.estrategia).toBeCloseTo(2.8077, 4);
    expect(fin.sp500).toBeCloseTo(0.5714, 4);
  });

  it("recién empezada no dibuja la semana anterior", () => {
    expect(puntos(con(RECIEN, 3, 0, 0))).toEqual([]);
  });

  it("al volver a la jornada 1 con la temporada nueva no arranca en la anterior", () => {
    const otra = VIVA.map((p) => (p.jornada === 3 ? { ...p, jornada: 1 } : p));
    const fin = puntos(con(otra, 1, 2.8077, 0.5714)).at(-1)!;
    expect(fin.estrategia).toBeCloseTo(2.8077, 4);
    expect(fin.sp500).toBeCloseTo(0.5714, 4);
  });
});

import { describe, expect, it } from "vitest";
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
    { numero: 1, jornada_total: 14, rentabilidad: "1.5", puntos: 3, sp500: "0.8" },
    { numero: 2, jornada_total: 14, rentabilidad: "-0.4", puntos: 0, sp500: "0.2" },
    { numero: 3, jornada_total: 14, rentabilidad: "3.8", puntos: 3, sp500: "1.4" },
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

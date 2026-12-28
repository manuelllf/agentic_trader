import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Ficha } from "@/lib/liga/api";
import estrategiasEs from "@vennett/textos/messages/es/strategies.json";
import { TarjetaResultado } from "./HojaCompartir";
import { nombreArchivoTarjeta } from "./dibujarTarjeta";
import { extraerDatosTarjeta, modosDisponibles, puedeCompartirFicha } from "./tarjetaDatos";
import { CERRADA } from "@vennett/liga-dominio/serieJornada.prueba";

const catalogo = estrategiasEs as Record<string, string>;
function t(clave: string, valores?: Record<string, string | number>): string {
  const plantilla = catalogo[clave] ?? clave;
  return plantilla.replace(/\{(\w+),\s*plural,\s*one\s*\{([^}]*)\}\s*other\s*\{([^}]*)\}\}/g, (_, k, uno, otro) => {
    const n = Number(valores?.[k] ?? 0);
    return (n === 1 ? uno : otro).replace("#", String(n));
  }).replace(/\{(\w+)\}/g, (_, k) => String(valores?.[k] ?? `{${k}}`));
}

const fichaBase: Ficha = {
  id: "est-1",
  nombre: "Calidad sin deuda",
  casa: null,
  autor: "Manuel",
  estado: "jugando",
  visibilidad: "publicada",
  es_dueno: true,
  escudo: { forma: "escudo", dibujo: "liso", color1: "#0B6E68", color2: null, iniciales: null },
  jornadas: [
    { numero: 1, jornada_total: 14, rentabilidad: 1.5, sp500: 0.8 },
    { numero: 2, jornada_total: 14, rentabilidad: -0.4, sp500: 0.2 },
    { numero: 3, jornada_total: 14, rentabilidad: 3.8, sp500: 1.4 },
  ],
  posiciones: [
    { ticker: "MU", peso: 20 },
    { ticker: "TSM", peso: 20 },
    { ticker: "ASML", peso: 20 },
    { ticker: "NVO", peso: 20 },
    { ticker: "COST", peso: 20 },
    { ticker: "AAPL", peso: 0 },
  ],
  receta: {
    id: 1,
    catalogo_version: 1,
    creada: "2026-01-01",
    idea: "",
    reglas: [
      { clave: "deuda", params: {} },
      { clave: "margen", params: {} },
      { clave: "roic", params: {} },
      { clave: "caja", params: {} },
    ],
    pesos: {},
    pregunta: null,
    n_empresas: 5,
    reparto: "igual",
    max_por_sector: 2,
    excluidas: [],
  },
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
};

describe("tarjetaDatos y TarjetaResultado", () => {
  it("detecta cuando una ficha no tiene resultados compartibles", () => {
    const vacia: Ficha = { ...fichaBase, jornadas: [], mercado: null, rendimiento: null };
    expect(puedeCompartirFicha(vacia)).toBe(false);
    expect(modosDisponibles(vacia)).toEqual([]);
  });

  it("expone semana y temporada cuando hay jornadas y serie", () => {
    expect(puedeCompartirFicha(fichaBase)).toBe(true);
    expect(modosDisponibles(fichaBase)).toEqual(["semana", "temporada"]);
  });

  it("extrae datos reales para modo semana y trunca a 5 tickers", () => {
    const datos = extraerDatosTarjeta(fichaBase, "semana", "es", t);
    expect(datos).not.toBeNull();
    expect(datos?.nombre).toBe("Calidad sin deuda");
    expect(datos?.periodo).toBe("Jornada 3");
    expect(datos?.principal).toBe(3.8);
    expect(datos?.diff).toBeCloseTo(2.4, 5);
    expect(datos?.diffSub).toBe("sobre S&P 500");
    expect(datos?.tickers).toBe("MU · TSM · ASML · NVO · COST");
    expect(datos?.dominio).toBe("vennett.app");
    expect(datos?.stats[1]).toEqual({ etiqueta: "Jornadas batidas", valor: "2 de 3" });
    expect(datos?.stats[2]).toEqual({ etiqueta: "Cartera", valor: "6 empresas" });
  });

  it("extrae datos reales para modo temporada con caída de mercado y alfa positivo", () => {
    const bajista: Ficha = {
      ...fichaBase,
      nombre: "Dividendo sostenible",
      rendimiento: {
        ...fichaBase.rendimiento!,
        serie: [
          { dia: "2026-11-01", estrategia: 0, sp500: 0, provisional: false },
          { dia: "2026-11-27", estrategia: -1.9, sp500: -4.1, provisional: false },
        ],
      },
    };
    const datos = extraerDatosTarjeta(bajista, "temporada", "es", t);
    expect(datos?.principal).toBe(-1.9);
    expect(datos?.diff).toBeCloseTo(2.2, 5);
    expect(datos?.diffSub).toBe("sobre S&P 500");
    expect(datos?.stats[0]).toEqual({ etiqueta: "Jornadas batidas", valor: "2 de 3" });
    expect(datos?.stats[1]).toEqual({ etiqueta: "Reglas activas", valor: "4 filtros" });
    expect(datos?.stats[2]).toEqual({ etiqueta: "Cartera", valor: "6 empresas" });

    const htmlPaper = renderToStaticMarkup(<TarjetaResultado datos={datos!} tema="paper" />);
    expect(htmlPaper).toContain('class="fi-tarj paper"');
    expect(htmlPaper).toContain('class="fi-tarj-num neg"');
    expect(htmlPaper).toContain('class="fi-tarj-delta pos"');
    expect(htmlPaper).toContain("MU · TSM · ASML · NVO · COST");
    expect(htmlPaper).toContain("vennett.app");
  });

  it("con la cartera y las reglas ocultas no repite ningún dato", () => {
    const oculta: Ficha = { ...fichaBase, posiciones: [], receta: null };
    for (const modo of ["semana", "temporada"] as const) {
      const etiquetas = extraerDatosTarjeta(oculta, modo, "es", t)!.stats.map((s) => s.etiqueta);
      expect(etiquetas).toHaveLength(3);
      expect(new Set(etiquetas).size).toBe(3);
    }
  });

  it("pinta la tarjeta en petróleo con gráfica SVG y marca Vennett", () => {
    const datos = extraerDatosTarjeta(fichaBase, "semana", "es", t)!;
    const html = renderToStaticMarkup(<TarjetaResultado datos={datos} tema="petrol" />);
    expect(html).toContain('class="fi-tarj petrol"');
    expect(html).toContain('aria-label="Vennett"');
    expect(html).toContain("<polyline");
    expect(html).toContain("Tu cartera");
  });

  it("limpia el nombre del archivo PNG al descargar", () => {
    expect(nombreArchivoTarjeta("Calidad sin deuda (2026)")).toBe("vennett-calidad-sin-deuda-2026.png");
    expect(nombreArchivoTarjeta("Acción y Márgenes")).toBe("vennett-accion-y-margenes.png");
  });
});

describe("minigráfica semanal de la tarjeta", () => {
  it("acaba en la misma cifra que da el servidor para la jornada", () => {
    const ficha: Ficha = {
      ...fichaBase,
      jornadas: [{ numero: 2, jornada_total: 12, rentabilidad: 11.1594, sp500: 1.9417 }],
      rendimiento: { ...fichaBase.rendimiento!, serie: CERRADA },
    };
    const fin = extraerDatosTarjeta(ficha, "semana", "es", t)!.puntos.at(-1)!;
    expect(fin.estrategia).toBeCloseTo(11.1594, 4);
    expect(fin.sp500).toBeCloseTo(1.9417, 4);
  });
});

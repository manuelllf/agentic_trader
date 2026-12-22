import { describe, expect, it } from "vitest";
import { cierreMercadoNY } from "./modelo";
import {
  costePosicion,
  fechaNoFutura,
  numeroCabeEnCompra,
  parsearDecimal,
  posicionSinCompras,
  posicionSinMovimientos,
  ultimoDiaLaborableNY,
} from "./seguimientoModelo";
import type { Posicion } from "./seguimientoApi";

describe("cierreMercadoNY", () => {
  it("cierra a las 16:00 de Nueva York en invierno (21:00 UTC)", () => {
    expect(cierreMercadoNY("2026-12-11")?.toISOString()).toBe("2026-12-11T21:00:00.000Z");
  });

  it("cierra a las 16:00 de Nueva York en verano (20:00 UTC)", () => {
    expect(cierreMercadoNY("2026-07-10")?.toISOString()).toBe("2026-07-10T20:00:00.000Z");
  });

  it("devuelve null con una fecha mal escrita", () => {
    expect(cierreMercadoNY("11/12/2026")).toBeNull();
  });
});

describe("seguimientoModelo (auditoría)", () => {
  it("B7 el decimal con punto de un broker americano se lee como decimal en ingles", () => {
    expect(parsearDecimal("1.234", "en")).toBe(1.234);
    expect(parsearDecimal("175.125", "en")).toBe(175.125);
    expect(parsearDecimal("1,234", "es")).toBe(1.234);
    expect(parsearDecimal("175,125", "es")).toBe(175.125);
  });

  it("un grupo de tres cifras es miles en el idioma que usa miles ahi", () => {
    expect(parsearDecimal("1,250", "en")).toBe(1250);
    expect(parsearDecimal("1.250", "es")).toBe(1250);
    expect(parsearDecimal("1.234")).toBe(1234);
    expect(parsearDecimal("1.234,56")).toBe(1234.56);
    expect(parsearDecimal("1,234.56")).toBe(1234.56);
    expect(parsearDecimal("1,234,567", "en")).toBe(1234567);
    expect(parsearDecimal("1.234.567", "es")).toBe(1234567);
  });

  it("el ultimo dia laborable retrocede el fin de semana", () => {
    expect(ultimoDiaLaborableNY(new Date("2026-12-19T15:00:00Z"))).toBe("2026-12-18");
    expect(ultimoDiaLaborableNY(new Date("2026-12-20T15:00:00Z"))).toBe("2026-12-18");
    expect(ultimoDiaLaborableNY(new Date("2026-12-21T15:00:00Z"))).toBe("2026-12-21");
  });

  it("B25 números que no caben en la BD no valen en el formulario", () => {
    expect(numeroCabeEnCompra("10000000000000")).toBe(false);
    expect(numeroCabeEnCompra("0,0000001")).toBe(false);
    expect(numeroCabeEnCompra("1.234")).toBe(true);
  });

  it("B26 domingo y año 1 no son fecha de compra", () => {
    expect(fechaNoFutura("2026-11-01")).toBe(false);
    expect(fechaNoFutura("0001-01-01")).toBe(false);
    expect(fechaNoFutura("2026-11-03")).toBe(true);
  });

  it("B6 al ocultar una compra, el valor baja con el coste", () => {
    const pos: Posicion = {
      ticker: "NVDA",
      nombre: null,
      acciones: "15",
      precio_medio: "133.33333333333334",
      valor: "2700",
      hoy_pct: "1",
      total_pct: "35",
      cerrada: false,
      movimientos: [],
      compras: [
        { id: "co1", tipo: "compra", acciones: "10", precio: "150", fecha: "2026-11-12", origen: "manual" },
        { id: "co2", tipo: "compra", acciones: "5", precio: "100", fecha: "2026-11-13", origen: "manual" },
      ],
    };
    const sin = posicionSinCompras(pos, new Set(["co1"]));
    expect(sin.acciones).toBe("5");
    expect(Number(sin.valor)).toBe(900);
    expect(sin.precio_medio).toBe("100");
  });

  it("con lotes de antes y despues de un split, quitar uno no inventa el resto", () => {
    const pos: Posicion = {
      ticker: "NVDA",
      nombre: null,
      acciones: "110",
      precio_medio: "60",
      valor: "19800",
      hoy_pct: "1",
      total_pct: "35",
      cerrada: false,
      movimientos: [],
      compras: [
        { id: "pre", tipo: "compra", acciones: "10", acciones_ajustadas: "100", precio: "480", fecha: "2024-01-02", origen: "manual" },
        { id: "post", tipo: "compra", acciones: "10", acciones_ajustadas: "10", precio: "180", fecha: "2026-12-01", origen: "manual" },
      ],
    };
    const sinPre = posicionSinCompras(pos, new Set(["pre"]));
    expect(sinPre.acciones).toBe("10");
    expect(Number(sinPre.valor)).toBe(1800);
    expect(sinPre.precio_medio).toBe("180");
    const sinPost = posicionSinCompras(pos, new Set(["post"]));
    expect(sinPost.acciones).toBe("100");
    expect(Number(sinPost.valor)).toBe(18000);
    expect(sinPost.precio_medio).toBe("48");
  });

  it("la vista previa de una venta usa el factor de su lote, no uno global", () => {
    const pos: Posicion = {
      ticker: "NVDA",
      nombre: null,
      acciones: "21",
      precio_medio: "50",
      valor: "1260",
      hoy_pct: "1",
      total_pct: "20",
      cerrada: false,
      compras: [],
      movimientos: [
        { id: "pre", tipo: "compra", acciones: "10", acciones_ajustadas: "20", precio: "100", fecha: "2026-12-10", origen: "manual" },
        { id: "post", tipo: "compra", acciones: "10", acciones_ajustadas: "10", precio: "50", fecha: "2026-12-11", origen: "manual" },
        { id: "v1", tipo: "venta", acciones: "9", precio: "60", fecha: "2026-12-14", origen: "manual" },
      ],
    };
    const sin = posicionSinMovimientos(pos, new Set());
    // La venta va en unidades posteriores al split: son 9 de las 30; medio 50.
    expect(sin.acciones).toBe("21");
    expect(sin.realizado).toBe("90");
    expect(sin.coste_restante).toBe("1050");
    const sinVenta = posicionSinMovimientos(pos, new Set(["v1"]));
    expect(sinVenta.acciones).toBe("30");
    expect(sinVenta.realizado).toBe("0");
  });

  it("la vista previa al deshacer no conserva el peso anterior", () => {
    const pos: Posicion = {
      ticker: "NVDA",
      nombre: null,
      acciones: "15",
      precio_medio: "133.333333",
      valor: "2700",
      hoy_pct: "1",
      total_pct: "35",
      peso: "48.6486",
      cerrada: false,
      movimientos: [],
      compras: [
        { id: "co1", tipo: "compra", acciones: "10", precio: "150", fecha: "2026-11-12", origen: "manual" },
        { id: "co2", tipo: "compra", acciones: "5", precio: "100", fecha: "2026-11-13", origen: "manual" },
      ],
    };
    const sin = posicionSinCompras(pos, new Set(["co1"]));
    expect(sin.peso ?? null).toBeNull();
  });

  it("fechaLarga lleva el año solo cuando no es el año en curso", async () => {
    const mod = await import("./seguimientoModelo") as Record<string, unknown>;
    const fechaLarga = mod.fechaLarga as (ymd: string, locale: "es" | "en") => string;
    const ano = new Date().getFullYear();
    expect(fechaLarga(`${ano}-12-28`, "es")).not.toContain(String(ano));
    expect(fechaLarga(`${ano - 1}-12-28`, "es")).toContain(String(ano - 1));
  });

  it("w4 el coste usa el coste_restante del servidor y el nulo no vale cero", () => {
    const base: Posicion = {
      ticker: "NVDA", nombre: null, acciones: "6", precio_medio: "100",
      valor: "900", hoy_pct: "1", total_pct: "50", cerrada: false,
      compras: [
        { id: "c1", tipo: "compra", acciones: "4", precio: "100", fecha: "2026-12-10", origen: "manual" },
        { id: "c2", tipo: "compra", acciones: "6", precio: "100", fecha: "2026-12-11", origen: "manual" },
      ],
      movimientos: [],
    };
    expect(costePosicion({ ...base, coste_restante: "300" })).toBe(300);
    expect(costePosicion({ ...base, coste_restante: null })).toBe(1000);
  });

  it("la vista previa de una venta usa sus acciones ajustadas si vienen", () => {
    const pos: Posicion = {
      ticker: "NVDA",
      nombre: null,
      acciones: "1",
      precio_medio: "50",
      valor: "60",
      hoy_pct: "1",
      total_pct: "20",
      cerrada: false,
      compras: [],
      movimientos: [
        { id: "post", tipo: "compra", acciones: "10", acciones_ajustadas: "10", precio: "50", fecha: "2026-12-11", origen: "manual" },
        { id: "v1", tipo: "venta", acciones: "9", acciones_ajustadas: "18", precio: "60", fecha: "2026-12-10", origen: "manual" },
      ],
    };
    const sin = posicionSinMovimientos(pos, new Set());
    // Con la ajustada de la venta (18) se vende todo lo abierto: 10 x (30 - 50) = -200.
    expect(sin.acciones).toBe("0");
    expect(sin.realizado).toBe("-200");
  });

  it("el peso se pinta sin signo: ni + ni menos", async () => {
    const mod = await import("./seguimientoModelo") as Record<string, unknown>;
    const pesoTexto = mod.pesoTexto as (valor: number, locale: "es" | "en") => string;
    expect(pesoTexto(48.6486, "es")).toBe("48,6\u00A0%");
    expect(pesoTexto(38.1498, "en")).toBe("38.1%");
    expect(pesoTexto(48.6486, "es")).not.toContain("+");
  });
});

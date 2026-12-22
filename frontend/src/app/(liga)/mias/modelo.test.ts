import { describe, expect, it } from "vitest";
import { cierreMercadoNY } from "./modelo";
import {
  fechaNoFutura,
  numeroCabeEnCompra,
  parsearDecimal,
  posicionSinCompras,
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
      compras: [
        { id: "co1", acciones: "10", precio: "150", fecha: "2026-11-12", origen: "manual" },
        { id: "co2", acciones: "5", precio: "100", fecha: "2026-11-13", origen: "manual" },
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
      compras: [
        { id: "pre", acciones: "10", acciones_ajustadas: "100", precio: "480", fecha: "2024-01-02", origen: "manual" },
        { id: "post", acciones: "10", acciones_ajustadas: "10", precio: "180", fecha: "2026-12-01", origen: "manual" },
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
      compras: [
        { id: "co1", acciones: "10", precio: "150", fecha: "2026-11-12", origen: "manual" },
        { id: "co2", acciones: "5", precio: "100", fecha: "2026-11-13", origen: "manual" },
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

  it("el peso se pinta sin signo: ni + ni menos", async () => {
    const mod = await import("./seguimientoModelo") as Record<string, unknown>;
    const pesoTexto = mod.pesoTexto as (valor: number, locale: "es" | "en") => string;
    expect(pesoTexto(48.6486, "es")).toBe("48,6\u00A0%");
    expect(pesoTexto(38.1498, "en")).toBe("38.1%");
    expect(pesoTexto(48.6486, "es")).not.toContain("+");
  });
});

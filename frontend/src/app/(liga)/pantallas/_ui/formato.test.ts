import { describe, expect, it } from "vitest";
import {
  formatearCap, formatearPerTxt, formatearPct, metricaNumero, nombreVisible, perVisible,
} from "./formato";

describe("perVisible", () => {
  it("un PER fuera de 1 a 200 no se enseña", () => {
    expect(perVisible(0.000006)).toBeNull();
    expect(perVisible(0.5)).toBeNull();
    expect(perVisible(1)).toBe(1);
    expect(perVisible(12.5)).toBe(12.5);
    expect(perVisible(200)).toBe(200);
    expect(perVisible(200.1)).toBeNull();
    expect(perVisible(326)).toBeNull();
    expect(perVisible(-3)).toBeNull();
    expect(perVisible(null)).toBeNull();
  });
});

describe("formatearPerTxt", () => {
  it("pinta el PER visible con x y respeta los decimales pedidos", () => {
    expect(formatearPerTxt(12.5, "es")).toBe("12,5x");
    expect(formatearPerTxt(1.63, "es", 2)).toBe("1,63x");
    expect(formatearPerTxt(12.5, "en")).toBe("12.5x");
    expect(formatearPerTxt(null, "es")).toBeNull();
    expect(formatearPerTxt(326, "es")).toBeNull();
  });
});

describe("formatearCap", () => {
  it("en corto redondea a entero bajo 1000 millones y a un decimal en MM", () => {
    expect(formatearCap(898_813_900_000, "es", true)).toBe("899 MM$");
    expect(formatearCap(40_800_000, "es", true)).toBe("41 M$");
    expect(formatearCap(3_436_000_000_000, "es", true)).toBe("3.436 MM$");
    expect(formatearCap(9_400_000, "es", true)).toBe("9 M$");
  });

  it("en largo conserva un decimal en millones pequeños", () => {
    expect(formatearCap(9_400_000, "es", false)).toBe("9,4 M$");
    expect(formatearCap(-43_700_000, "es", false)).toBe("-43,7 M$");
    expect(formatearCap(898_813_900_000, "es", false)).toBe("899 MM$");
  });

  it("en inglés usa M y B con el dólar delante", () => {
    expect(formatearCap(898_813_900_000, "en", true)).toBe("$899B");
    expect(formatearCap(40_800_000, "en", true)).toBe("$41M");
    expect(formatearCap(-43_700_000, "en", false)).toBe("-$43.7M");
    expect(formatearCap(null, "en", true)).toBeNull();
  });
});

describe("formatearPct y metricaNumero", () => {
  it("el porcentaje lleva espacio duro en español y pegado en inglés", () => {
    expect(formatearPct(27.4, "es", 0)).toBe("27 %");
    expect(formatearPct(27.4, "en", 0)).toBe("27%");
    expect(formatearPct(null, "es")).toBeNull();
  });

  it("lee números y cadenas numéricas de las métricas", () => {
    expect(metricaNumero({ caja_total: "100.5" }, "caja_total")).toBe(100.5);
    expect(metricaNumero({ caja_total: 100 }, "caja_total")).toBe(100);
    expect(metricaNumero({}, "caja_total")).toBeNull();
    expect(metricaNumero({ caja_total: "texto" }, "caja_total")).toBeNull();
  });
});

describe("nombreVisible", () => {
  it("un nombre sin letras o igual al ticker no se duplica", () => {
    expect(nombreVisible("AAA", "27762")).toBeNull();
    expect(nombreVisible("AAA", "AAA")).toBeNull();
    expect(nombreVisible("AAA", null)).toBeNull();
    expect(nombreVisible("AAA", "Alfa Inc.")).toBe("Alfa Inc.");
  });
});

import { describe, expect, it } from "vitest";
import { compararVersiones, debeActualizar } from "./version";

describe("compararVersiones", () => {
  it("compara por partes y no como texto", () => {
    expect(compararVersiones("1.10.0", "1.9.0")).toBeGreaterThan(0);
    expect(compararVersiones("1.0.0", "1.0.0")).toBe(0);
    expect(compararVersiones("1.0", "1.0.0")).toBe(0);
  });
});

describe("debeActualizar", () => {
  it("pide actualizar solo si la instalada es anterior a la mínima", () => {
    expect(debeActualizar("1.0.0", "1.1.0")).toBe(true);
    expect(debeActualizar("1.1.0", "1.1.0")).toBe(false);
    expect(debeActualizar("2.0.0", "1.1.0")).toBe(false);
  });
});

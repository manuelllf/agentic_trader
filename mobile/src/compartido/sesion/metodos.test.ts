import { describe, expect, it } from "vitest";
import type { FactorTotp } from "@/compartido/plataforma/puertos";
import { etiquetaMetodo, fechaLarga, fechaMetodo, subMetodo } from "./metodos";

const textos: Record<string, string> = {
  account_metodo_n: "Método {n}",
  account_metodo_hoy: "Añadido hoy",
  account_metodo_hoycorta: "Hoy",
  account_metodo_anadido: "Añadido el {fecha}",
};
const t = (clave: string, vars?: Record<string, string | number>) =>
  (textos[clave] ?? clave).replace(/\{\w+\}/g, (m) => String(vars?.[m.slice(1, -1)] ?? m));

const factor = (extra: Partial<FactorTotp>): FactorTotp => ({
  id: "f1", verificado: true, nombre: null, creadaEn: null, ...extra,
});

describe("etiqueta y subtítulo de un método", () => {
  it("el nombre visible manda; sin nombre va numerado por posición", () => {
    expect(etiquetaMetodo(factor({ nombre: "Gestor de claves" }), 1, t)).toBe("Gestor de claves");
    expect(etiquetaMetodo(factor({}), 0, t)).toBe("Método 1");
    expect(etiquetaMetodo(factor({}), 2, t)).toBe("Método 3");
  });

  it("la fecha de hoy se dice hoy; la antigua, con fecha corta; sin fecha, nada", () => {
    expect(subMetodo(factor({ creadaEn: new Date().toISOString() }), t, "es")).toBe("Añadido hoy");
    expect(subMetodo(factor({ creadaEn: "2026-12-01T10:00:00.000Z" }), t, "es")).toMatch(/^Añadido el /);
    expect(subMetodo(factor({}), t, "es")).toBe("");
  });

  it("la fecha corta de Cuenta va sin «Añadido» (como en la maqueta)", () => {
    expect(fechaMetodo(factor({ creadaEn: new Date().toISOString() }), t, "es")).toBe("Hoy");
    expect(fechaMetodo(factor({ creadaEn: "2026-12-01T10:00:00.000Z" }), t, "es")).toBe("1 dic 2026");
    expect(fechaMetodo(factor({}), t, "es")).toBe("");
  });

  it("la fecha larga de vuelta es «29 de diciembre» en es y «December 29» en en", () => {
    expect(fechaLarga("2026-12-29T10:00:00.000Z", "es")).toContain("diciembre");
    expect(fechaLarga("2026-12-29T10:00:00.000Z", "en")).toContain("December");
  });
});

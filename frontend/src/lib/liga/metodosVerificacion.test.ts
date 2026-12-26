import { describe, expect, it } from "vitest";
import { fechaMetodo, type MetodoTotp } from "./metodosVerificacion";

const textos: Record<string, string> = {
  account_metodo_hoy: "Añadido hoy",
  account_metodo_hoycorta: "Hoy",
  account_metodo_anadido: "Añadido el {fecha}",
};
const t = (clave: string, vars?: Record<string, unknown>) =>
  (textos[clave] ?? clave).replace(/\{(\w+)\}/g, (m, nombre: string) => String(vars?.[nombre] ?? m));

const metodo = (creado: string | null): MetodoTotp => ({
  id: "f1", nombre: "Móvil", creado,
});

describe("fechaMetodo: la fecha corta de la fila de Cuenta", () => {
  it("hoy se dice Hoy, sin añadido", () => {
    expect(fechaMetodo(metodo(new Date().toISOString()), t, "es")).toBe("Hoy");
  });

  it("otra fecha va sin el prefijo (como en la maqueta)", () => {
    expect(fechaMetodo(metodo("2026-12-06T10:00:00.000Z"), t, "es")).toBe("6 dic 2026");
  });

  it("sin fecha no inventa texto", () => {
    expect(fechaMetodo(metodo(null), t, "es")).toBe("");
  });
});

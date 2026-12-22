import { describe, expect, it } from "vitest";
import type { AvisoApp } from "../consultas/avisos";
import { textoAviso } from "./textoAviso";

const t = (clave: string) => clave;

function aviso(tipo: string, datos: Record<string, unknown>): AvisoApp {
  return {
    id: 1,
    tipo,
    creado: "2026-12-20T12:00:00Z",
    caduca: "2027-01-01T00:00:00Z",
    leido: false,
    datos,
  };
}

describe("textoAviso resumen_semanal", () => {
  it("lleva a Mis estrategias, como el resto de avisos de cartera", () => {
    const texto = textoAviso(
      aviso("resumen_semanal", { numero: 12, rentabilidad: "1.5", sp: "0.5", puesto_general: 3 }),
      t,
      "es",
    );
    expect(texto?.ir).toBe("cartera");
  });
});

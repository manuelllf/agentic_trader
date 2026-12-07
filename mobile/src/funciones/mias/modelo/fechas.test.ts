import { describe, expect, it } from "vitest";
import { cierreMercadoNY, formatearDiaHora, formatearDiaMesNumero } from "./fechas";

describe("fechas de cierre en Mías", () => {
  it("calcula el cierre de Nueva York (16:00 ET) respetando invierno y verano", () => {
    // Diciembre: EST (UTC-5) -> 16:00 ET = 21:00 UTC.
    const invierno = cierreMercadoNY("2026-12-11");
    expect(invierno?.toISOString()).toBe("2026-12-11T21:00:00.000Z");

    // Julio: EDT (UTC-4) -> 16:00 ET = 20:00 UTC.
    const verano = cierreMercadoNY("2026-07-10");
    expect(verano?.toISOString()).toBe("2026-07-10T20:00:00.000Z");
  });

  it("formatea día y hora y devuelve null ante fechas inválidas", () => {
    const res = formatearDiaHora("2026-12-14T14:00:00Z", "es");
    expect(res).not.toBeNull();
    expect(res?.hora).toMatch(/^\d{2}:\d{2}$/);
    expect(formatearDiaHora("no-es-fecha", "es")).toBeNull();
  });

  it("formatea el día de inicio con número", () => {
    const txt = formatearDiaMesNumero("2026-12-14", "es");
    expect(txt).toContain("14");
    expect(formatearDiaMesNumero("invalido", "es")).toBeNull();
  });
});

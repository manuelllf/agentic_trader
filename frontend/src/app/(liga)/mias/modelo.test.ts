import { describe, expect, it } from "vitest";
import { cierreMercadoNY } from "./modelo";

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

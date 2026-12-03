import { describe, expect, it } from "vitest";
import { horaLiga, ZONA_LIGA } from "@vennett/liga-dominio";

describe("horaLiga", () => {
  it("usa la zona de Nueva York, no la del proceso", () => {
    // 15:30 UTC en diciembre son las 10:30 en Nueva York (UTC-5).
    expect(horaLiga("2026-12-03T15:30:00Z")).toBe("10:30");
    expect(ZONA_LIGA).toBe("America/New_York");
  });

  it("sigue el horario de verano y usa 24 horas", () => {
    // 20:00 UTC en julio son las 16:00 en Nueva York (UTC-4).
    expect(horaLiga("2026-07-01T20:00:00Z")).toBe("16:00");
    // Medianoche en Nueva York se escribe 00:xx, no 24:xx.
    expect(horaLiga("2026-12-03T05:05:00Z")).toBe("00:05");
  });
});

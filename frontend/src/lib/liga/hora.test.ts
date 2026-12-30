import { describe, expect, it } from "vitest";
import { fecha, finDePlazo, horaLiga, ZONA_LIGA } from "@vennett/liga-dominio";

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

describe("finDePlazo", () => {
  it("lleva la medianoche local a las 23:59 del día anterior y deja igual lo demás", () => {
    const jueves = new Date(finDePlazo(new Date(2027, 0, 1, 0, 0).toISOString()));
    expect([jueves.getDate(), jueves.getHours(), jueves.getMinutes()]).toEqual([31, 23, 59]);
    const tarde = new Date(2027, 0, 1, 18, 30).toISOString();
    expect(finDePlazo(tarde)).toBe(tarde);
    expect(finDePlazo("no-es-fecha")).toBe("no-es-fecha");
  });

  it("juzga la medianoche en la zona dada, en invierno y en verano", () => {
    // 18:00 de Nueva York un viernes: las 00:00 del sábado en Madrid (invierno y verano).
    expect(finDePlazo("2027-01-01T23:00:00Z", "Europe/Madrid")).toBe("2027-01-01T22:59:00.000Z");
    expect(finDePlazo("2027-07-02T22:00:00Z", "Europe/Madrid")).toBe("2027-07-02T21:59:00.000Z");
    expect(finDePlazo("2027-01-01T23:00:00Z", "America/New_York")).toBe("2027-01-01T23:00:00Z");
    expect(finDePlazo("2027-07-02T22:00:00Z", "America/New_York")).toBe("2027-07-02T22:00:00Z");
  });

  it("una zona fija distinta de la local manda sobre la del proceso", () => {
    expect(finDePlazo("2027-01-01T00:00:00Z", "UTC")).toBe("2026-12-31T23:59:00.000Z");
    expect(finDePlazo("2027-01-01T00:00:00Z", "America/New_York")).toBe("2027-01-01T00:00:00Z");
    expect(finDePlazo("2027-01-01T23:00:00Z", "Europe/Madrid")).not.toBe("2027-01-01T23:00:00Z");
  });

  it("deja igual lo inválido, con zona o con una zona que no existe", () => {
    expect(finDePlazo("no-es-fecha", "Europe/Madrid")).toBe("no-es-fecha");
    expect(finDePlazo("2027-01-01T23:00:00Z", "Zona/Inventada")).toBe("2027-01-01T23:00:00Z");
  });
});

describe("fecha con zona", () => {
  it("sin zona es Europe/Madrid y con zona es la dada", () => {
    const ahora = new Date("2027-06-01T12:00:00Z");
    // 04:00 UTC del 1 de enero: 05:00 en Madrid y 23:00 del 31 de diciembre en Nueva York.
    expect(fecha("2027-01-01T04:00:00Z", ahora, "es")).toBe("1 de enero");
    expect(fecha("2027-01-01T04:00:00Z", ahora, "es", "Europe/Madrid")).toBe("1 de enero");
    expect(fecha("2027-01-01T04:00:00Z", ahora, "es", "America/New_York")).toBe("31 de diciembre de 2026");
  });
});

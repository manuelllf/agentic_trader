import { describe, expect, it } from "vitest";
import { fecha, finDePlazo, horaLiga, jornadaDeEntrada, plazoInscripcion, ZONA_LIGA } from "@vennett/liga-dominio";

describe("plazoInscripcion", () => {
  it("son las 09:00 de Nueva York del día de inicio, en invierno y en verano", () => {
    expect(plazoInscripcion("2027-01-04")).toBe("2027-01-04T14:00:00.000Z");
    expect(plazoInscripcion("2027-07-05")).toBe("2027-07-05T13:00:00.000Z");
    expect(horaLiga(plazoInscripcion("2027-01-04"))).toBe("09:00");
    expect(horaLiga(plazoInscripcion("2027-07-05"))).toBe("09:00");
  });

  it("con lunes festivo usa el martes de dia_inicio en invierno y verano", () => {
    expect(plazoInscripcion("2027-01-19")).toBe("2027-01-19T14:00:00.000Z");
    expect(plazoInscripcion("2027-09-07")).toBe("2027-09-07T13:00:00.000Z");
    expect(horaLiga(plazoInscripcion("2027-01-19"))).toBe("09:00");
    expect(horaLiga(plazoInscripcion("2027-09-07"))).toBe("09:00");
  });
});

describe("jornadaDeEntrada", () => {
  const j = (numero: number, dia_inicio: string, cierre_inscripcion: string, estado: string) => (
    { numero, dia_inicio, cierre_inscripcion, estado }
  );

  it("invierno: acierta los cuatro estados entre corte, formación y lunes 09:00 NY", () => {
    const anterior = j(1, "2026-12-28", "2026-12-25T23:00:00Z", "formada");
    const objetivo = j(2, "2027-01-04", "2027-01-01T23:00:00Z", "programada");
    const formada = { ...objetivo, estado: "formada" };
    const siguiente = j(3, "2027-01-11", "2027-01-08T23:00:00Z", "programada");

    // 1. Antes del corte del viernes (18:00 NY = 23:00Z).
    expect(jornadaDeEntrada({ en_juego: anterior, proxima: objetivo }, new Date("2027-01-01T22:59:00Z"))).toBe(objetivo);
    // 2. Tras el corte y antes de formar (sigue programada).
    expect(jornadaDeEntrada({ en_juego: null, proxima: objetivo }, new Date("2027-01-01T23:05:00Z"))).toBe(objetivo);
    // 3. Ya formada y antes del lunes 09:00 NY (14:00Z).
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-01-02T12:00:00Z"))).toBe(formada);
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-01-04T13:59:00Z"))).toBe(formada);
    // 4. Desde las 09:00 NY del lunes entra en la siguiente.
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-01-04T14:00:00Z"))).toBe(siguiente);
  });

  it("verano: acierta los cuatro estados con horario de verano (EDT, UTC-4)", () => {
    const anterior = j(26, "2027-06-28", "2027-06-25T22:00:00Z", "formada");
    const objetivo = j(27, "2027-07-05", "2027-07-02T22:00:00Z", "programada");
    const formada = { ...objetivo, estado: "formada" };
    const siguiente = j(28, "2027-07-12", "2027-07-09T22:00:00Z", "programada");

    // Corte viernes 18:00 EDT = 22:00Z; lunes 09:00 EDT = 13:00Z.
    expect(jornadaDeEntrada({ en_juego: anterior, proxima: objetivo }, new Date("2027-07-02T21:59:00Z"))).toBe(objetivo);
    expect(jornadaDeEntrada({ en_juego: null, proxima: objetivo }, new Date("2027-07-02T22:05:00Z"))).toBe(objetivo);
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-07-05T12:59:00Z"))).toBe(formada);
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-07-05T13:00:00Z"))).toBe(siguiente);
  });

  it("lunes festivo: el plazo acaba el martes a las 09:00 NY", () => {
    const formada = j(4, "2027-01-19", "2027-01-15T23:00:00Z", "formada");
    const siguiente = j(5, "2027-01-25", "2027-01-22T23:00:00Z", "programada");

    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-01-18T15:00:00Z"))).toBe(formada);
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-01-19T13:59:00Z"))).toBe(formada);
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-01-19T14:00:00Z"))).toBe(siguiente);
  });

  it("sin portada o sin jornada formada devuelve proxima o null", () => {
    const proxima = j(2, "2027-01-04", "2027-01-01T23:00:00Z", "programada");
    expect(jornadaDeEntrada(null)).toBeNull();
    expect(jornadaDeEntrada({ en_juego: null, proxima: null })).toBeNull();
    expect(jornadaDeEntrada({ en_juego: null, proxima })).toBe(proxima);
  });
});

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

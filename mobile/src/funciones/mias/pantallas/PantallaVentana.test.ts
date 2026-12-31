import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jornadaDeEntrada, plazoInscripcion } from "@vennett/liga-dominio";

const ventanaSrc = readFileSync(join(process.cwd(), "src/funciones/mias/pantallas/PantallaVentana.tsx"), "utf8");
const miasSrc = readFileSync(join(process.cwd(), "src/funciones/mias/pantallas/PantallaMias.tsx"), "utf8");
const estrategiasSrc = readFileSync(join(process.cwd(), "src/compartido/liga/estrategias.ts"), "utf8");

describe("PantallaVentana y ventana de cambios en la app", () => {
  it("deja editar la receta completa durante la fase de cambios, y solo la oculta mientras se forma", () => {
    expect(ventanaSrc).toContain("{!formando && (");
    expect(ventanaSrc).not.toContain("{!formando && !cambiable && (");
    expect(ventanaSrc).toContain("router.push(`/editar/${id}`)");
  });

  it("PantallaMias usa jornadaDeEntrada y plazoInscripcion, no cierre_inscripcion", () => {
    expect(miasSrc).toContain("jornadaDeEntrada");
    expect(miasSrc).toContain("plazoInscripcion");
    expect(miasSrc).not.toContain("cierre_inscripcion");
  });

  it("las mutaciones de estrategia invalidan ficha, portada y widget además de estrategias y ventana", () => {
    expect(estrategiasSrc).toContain('["liga", "ficha", id]');
    expect(estrategiasSrc).toContain('["liga", "ficha"]');
    expect(estrategiasSrc).toContain('queryKey: ["liga", "portada"]');
    expect(estrategiasSrc).toContain('queryKey: ["liga", "yo", "widget"]');
  });
});

describe("jornadaDeEntrada en invierno, verano y lunes festivo", () => {
  const j = (numero: number, dia_inicio: string, cierre_inscripcion: string, estado: string) => (
    { numero, dia_inicio, cierre_inscripcion, estado }
  );

  it("invierno y verano siguen las 09:00 NY del dia_inicio", () => {
    const formadaInv = j(2, "2027-01-04", "2027-01-01T23:00:00Z", "formada");
    const sigInv = j(3, "2027-01-11", "2027-01-08T23:00:00Z", "programada");
    expect(plazoInscripcion("2027-01-04")).toBe("2027-01-04T14:00:00.000Z");
    expect(jornadaDeEntrada({ en_juego: formadaInv, proxima: sigInv }, new Date("2027-01-04T13:59:00Z"))).toBe(formadaInv);
    expect(jornadaDeEntrada({ en_juego: formadaInv, proxima: sigInv }, new Date("2027-01-04T14:00:00Z"))).toBe(sigInv);

    const formadaVer = j(27, "2027-07-05", "2027-07-02T22:00:00Z", "formada");
    const sigVer = j(28, "2027-07-12", "2027-07-09T22:00:00Z", "programada");
    expect(plazoInscripcion("2027-07-05")).toBe("2027-07-05T13:00:00.000Z");
    expect(jornadaDeEntrada({ en_juego: formadaVer, proxima: sigVer }, new Date("2027-07-05T12:59:00Z"))).toBe(formadaVer);
    expect(jornadaDeEntrada({ en_juego: formadaVer, proxima: sigVer }, new Date("2027-07-05T13:00:00Z"))).toBe(sigVer);
  });

  it("lunes festivo mantiene abierta la formada hasta el martes a las 09:00 NY", () => {
    const formada = j(4, "2027-01-19", "2027-01-15T23:00:00Z", "formada");
    const siguiente = j(5, "2027-01-25", "2027-01-22T23:00:00Z", "programada");
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-01-18T16:00:00Z"))).toBe(formada);
    expect(jornadaDeEntrada({ en_juego: formada, proxima: siguiente }, new Date("2027-01-19T14:00:00Z"))).toBe(siguiente);
  });
});

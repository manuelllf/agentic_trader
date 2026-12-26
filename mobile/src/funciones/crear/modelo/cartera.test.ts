import { describe, expect, it } from "vitest";
import { vistaPreviaEstudio } from "./cartera";

describe("vistaPreviaEstudio", () => {
  it("sin datos y sin fallo está cargando (nunca un cero)", () => {
    expect(vistaPreviaEstudio({ hayDatos: false, fallo: false })).toBe("cargando");
  });

  it("sin datos y con fallo está en error", () => {
    expect(vistaPreviaEstudio({ hayDatos: false, fallo: true })).toBe("error");
  });

  it("con datos manda la cifra real, también recargando tras cambiar una regla", () => {
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "disponible", cumplen: 3 })).toBe("datos");
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: true, estado: "disponible", cumplen: 3 })).toBe("datos");
  });

  it("un 200 sin_datos con cumplen null no es un cero: es error con reintento", () => {
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "sin_datos", cumplen: null })).toBe("error");
  });

  it("un cero contado de verdad sí se enseña como cero", () => {
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "disponible", cumplen: 0 })).toBe("datos");
  });

  it("incompleto con cifra es datos; sin cifra, por nula que venga, es error", () => {
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "incompleto", cumplen: 7 })).toBe("datos");
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "incompleto", cumplen: null })).toBe("error");
  });
});

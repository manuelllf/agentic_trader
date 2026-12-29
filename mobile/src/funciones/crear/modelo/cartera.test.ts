import { describe, expect, it } from "vitest";
import { vistaListaHoy, vistaPreviaEstudio } from "./cartera";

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

  it("sin reglas, la cifra del mercado es un dato aunque la previa no haya llegado", () => {
    expect(vistaPreviaEstudio({ hayDatos: false, fallo: false, cumplenMercado: 5692 })).toBe("datos");
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "sin_datos", cumplen: null, cumplenMercado: 5692 })).toBe("datos");
  });
});

describe("vistaListaHoy", () => {
  it("sin previa y sin fallo está cargando", () => {
    expect(vistaListaHoy(null, false)).toBe("cargando");
  });

  it("sin previa con fallo o previa sin_datos está en error", () => {
    expect(vistaListaHoy(null, true)).toBe("error");
    expect(vistaListaHoy({ estado: "sin_datos", cumplen_reglas: null }, false)).toBe("error");
  });

  it("con previa válida y lista vacía es un cero real", () => {
    expect(vistaListaHoy({ estado: "disponible", cumplen_reglas: 0 }, false)).toBe("datos");
  });
});

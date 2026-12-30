import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { vistaListaHoy, vistaPreviaEstudio } from "./cartera";
import { cifraFija } from "./frase";

// `marca` también es la palabra Vennett de la cabecera: una regla sin acotar la pinta en gris.
describe("constructor.css", () => {
  it("no pinta .marca fuera del constructor", () => {
    const css = readFileSync(new URL("./constructor.css", import.meta.url), "utf8");
    expect(css).not.toMatch(/^\.lg \.marca/m);
  });
});

// `--bad` es salmón en oscuro: con letra blanca fija el botón no se lee.
describe("botones de peligro rellenos", () => {
  it.each([
    ["./constructor.css", /\.cr-btn-quitar \{([^}]*)\}/],
    ["../../(admin)/admin/datos/datos.css", /\.pd-lanzar\.peligro \{([^}]*)\}/],
  ])("%s: la letra cambia con el tema", (ruta, regla) => {
    const cuerpo = readFileSync(new URL(ruta, import.meta.url), "utf8").match(regla)?.[1] ?? "";
    expect(cuerpo).toMatch(/background: var\(--bad\)/);
    expect(cuerpo).toMatch(/(^|[ ;])color: var\(--bg\)/);
  });
});

describe("vistaPreviaEstudio", () => {
  it("sin datos y sin fallo está cargando (nunca un cero)", () => {
    expect(vistaPreviaEstudio({ hayDatos: false, fallo: false })).toBe("cargando");
  });

  it("sin datos y con fallo está en error", () => {
    expect(vistaPreviaEstudio({ hayDatos: false, fallo: true })).toBe("error");
  });

  it("un 200 sin_datos o con cumplen nulo es error, no un cero", () => {
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "sin_datos", cumplen: null })).toBe("error");
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "disponible", cumplen: null })).toBe("error");
  });

  it("un cero contado de verdad sí es dato", () => {
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "disponible", cumplen: 0 })).toBe("datos");
    expect(vistaPreviaEstudio({ hayDatos: true, fallo: false, estado: "incompleto", cumplen: 7 })).toBe("datos");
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

describe("cifraFija", () => {
  it("formatea con los decimales pedidos y ceros finales en es y en", () => {
    expect(cifraFija(1.2, 2, "es")).toBe("1,20");
    expect(cifraFija(1.2, 2, "en")).toBe("1.20");
    expect(cifraFija(1, 2, "es")).toBe("1,00");
    expect(cifraFija(1, 2, "en")).toBe("1.00");
    expect(cifraFija(0, 2, "es")).toBe("0,00");
  });
});

describe("crear no toma un cero cuando el mercado no ha cargado", () => {
  it("web y móvil dejan la cifra desconocida en null", () => {
    const web = readFileSync(new URL("./PantallaInicioCrear.tsx", import.meta.url), "utf8");
    expect(web).not.toContain("mercado?.n ?? 0");
    const movil = readFileSync(new URL("../../../../../mobile/src/funciones/crear/pantallas/PantallaCrear.tsx", import.meta.url), "utf8");
    expect(movil).not.toContain("mercado.data?.n ?? 0");
  });
});

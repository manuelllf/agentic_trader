import { describe, expect, it } from "vitest";
import {
  conQuery, destinoTrasAal2, debeCompletarCuenta, debeIrADosPasos, guardarDestinoAal2,
} from "./completar";

describe("debeCompletarCuenta", () => {
  it.each([
    [true, "/liga", true],
    [true, "/cuenta", true],
    [true, "/mias", true],
    [true, "/paginas/politica-editorial", true],
    [false, "/liga", false],
    [false, "/cuenta", false],
    [true, "/completar", false],
    [true, "/paginas/legal/privacidad", false],
    [true, "/paginas/legal", false],
    [true, "/cuenta/borrar", false],
    [true, "/callback", false],
    [true, "/acceso/callback", false],
    [true, "/entrar", false],
    [true, "/registrar", false],
    [true, "/restablecer", false],
    [true, "/enlace", false],
    [true, "/dos-pasos", false],
    [true, "/", false],
    [true, "/actualizar", false],
  ])("pendiente=%s, ruta=%s devuelve %s", (pendiente, ruta, esperado) => {
    expect(debeCompletarCuenta(pendiente, ruta)).toBe(esperado);
  });
});

describe("debeIrADosPasos", () => {
  it.each([
    ["aal1", "aal2", "/liga", true],
    ["aal1", "aal2", "/crear", true],
    ["aal2", "aal2", "/liga", false],
    ["aal1", "aal1", "/liga", false],
    ["aal1", null, "/liga", false],
    [null, "aal2", "/liga", false],
    ["aal1", "aal2", "/dos-pasos", false],
    ["aal1", "aal2", "/callback", false],
    ["aal1", "aal2", "/", false],
    ["aal1", "aal2", "/actualizar", false],
  ] as const)("actual=%s siguiente=%s ruta=%s devuelve %s", (actual, siguiente, ruta, esperado) => {
    expect(debeIrADosPasos(actual, siguiente, ruta)).toBe(esperado);
  });
});


describe("destino tras pasar el segundo paso (E4)", () => {
  it("guarda la pantalla actual y la devuelve una sola vez", () => {
    guardarDestinoAal2("/liga/abc");
    expect(destinoTrasAal2()).toBe("/liga/abc");
    expect(destinoTrasAal2()).toBeNull();
  });

  it("nunca guarda las rutas exentas (sin bucle desde el propio acceso) ni la raíz", () => {
    for (const ruta of ["/dos-pasos", "/entrar", "/callback", "/", ""]) {
      guardarDestinoAal2(ruta);
      expect(destinoTrasAal2()).toBeNull();
    }
  });

  it("una ruta exenta no borra un destino guardado antes", () => {
    guardarDestinoAal2("/crear");
    guardarDestinoAal2("/dos-pasos");
    expect(destinoTrasAal2()).toBe("/crear");
  });
});


describe("conQuery (el destino conserva la consulta)", () => {
  it("añade los parámetros y repite los de valor múltiple", () => {
    expect(conQuery("/liga/abc", { pestana: "cartera", tag: ["a", "b"] }))
      .toBe("/liga/abc?pestana=cartera&tag=a&tag=b");
    expect(conQuery("/crear", { idea: "bolsa y café" })).toBe("/crear?idea=bolsa+y+caf%C3%A9");
  });

  it("sin parámetros útiles deja la ruta igual", () => {
    expect(conQuery("/liga", {})).toBe("/liga");
    expect(conQuery("/liga", { nada: undefined })).toBe("/liga");
  });

  it("el destino guardado con query se devuelve entero y una sola vez", () => {
    guardarDestinoAal2(conQuery("/mias/seguimiento", { cartera: "c1" }));
    expect(destinoTrasAal2()).toBe("/mias/seguimiento?cartera=c1");
    expect(destinoTrasAal2()).toBeNull();
  });
});

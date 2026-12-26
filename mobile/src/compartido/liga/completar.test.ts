import { describe, expect, it } from "vitest";
import { debeCompletarCuenta, debeIrADosPasos } from "./completar";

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

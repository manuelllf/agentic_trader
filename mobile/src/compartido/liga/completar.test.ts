import { describe, expect, it } from "vitest";
import { debeCompletarCuenta } from "./completar";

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

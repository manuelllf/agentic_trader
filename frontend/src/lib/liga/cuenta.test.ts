import { describe, expect, it } from "vitest";
import { correoOculto, debeCompletarCuenta } from "./cuenta";

describe("debeCompletarCuenta", () => {
  it.each([
    [true, "/liga", true],
    [true, "/cuenta/borrar", false],
    [true, "/cuenta/datos", false],
    [true, "/cuenta/plan", true],
    [false, "/liga", false],
    [true, "/completar", false],
    [true, "/auth/callback?x", false],
    [true, "/legal/privacidad", false],
    [true, "/en/sign-in", false],
    [true, "/en/sign-up", false],
    [true, "/en/legal/privacy", false],
    [true, "/en/legal/terms", false],
    [true, "/en/legal/notice", false],
    [true, "/en/liga", true],
    [true, "/liga/", true],
    [true, "/en/liga/", true],
    [true, "/entrar/", false],
    [true, "/registrar/", false],
    [true, "/legal/terminos/", false],
    [true, "/en/sign-in/", false],
    [true, "/en/sign-up/", false],
    [true, "/en/legal/privacy/", false],
    [true, "/en/legal/terms/", false],
    [true, "/en/legal/", false],
    [true, "/cuenta/borrar/", false],
    [true, "/completar/", false],
    [true, "/cambiar-clave/", false],
    [true, "/en/cuenta/borrar", true],
    [true, "/en/cuenta/borrar/", true],
    [true, "/en/cuenta/datos", true],
    [true, "/en/completar", true],
    [true, "/en/completar/", true],
    [true, "/en/cambiar-clave", true],
    [true, "/en/auth/callback", true],
    [true, "/en/cuenta/plan", true],
    [true, "/entrarx", true],
    [true, "/en/sign-inx", true],
    [true, "/en/legalx", true],
  ])("pendiente=%s, ruta=%s devuelve %s", (pendiente, ruta, esperado) => {
    expect(debeCompletarCuenta(pendiente, ruta)).toBe(esperado);
  });
});

describe("correoOculto", () => {
  it.each([
    ["manuel@gmail.com", "m•••••@gmail.com"],
    ["a@vennett.com", "a•••••@vennett.com"],
    ["sin-arroba", "•••••"],
    ["", "•••••"],
  ])("oculta %s", (email, esperado) => {
    expect(correoOculto(email)).toBe(esperado);
  });
});

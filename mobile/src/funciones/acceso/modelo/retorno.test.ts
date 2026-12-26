import { describe, expect, it } from "vitest";
import { codigoDeAcceso, reescribirRetorno } from "./retorno";

describe("reescribirRetorno", () => {
  it.each([
    ["vennett://acceso/callback?code=abc123", "/callback?code=abc123"],
    ["vennett://acceso/callback", "/callback"],
    ["vennett://acceso/callback/?code=abc123", "/callback?code=abc123"],
    ["/acceso/callback?code=abc123", "/callback?code=abc123"],
    ["acceso/callback?code=abc123&error=sin_permiso", "/callback?code=abc123&error=sin_permiso"],
  ])("%s se reescribe a %s", (entrada, esperado) => {
    expect(reescribirRetorno(entrada)).toBe(esperado);
  });

  it.each([
    "vennett://callback?code=abc123",
    "vennett://acceso/callback2?code=abc123",
    "vennett://acceso/callback/extra?code=abc123",
    "vennett://acceso",
    "/liga",
    "/",
    "",
  ])("%s no se toca", (entrada) => {
    expect(reescribirRetorno(entrada)).toBeNull();
  });
});

describe("codigoDeAcceso", () => {
  it("un código de texto se usa tal cual", () => {
    expect(codigoDeAcceso("abc123")).toBe("abc123");
  });

  it.each([undefined, "", ["a", "b"], ["abc123"]] as const)("%j no es un código válido", (valor) => {
    expect(codigoDeAcceso(valor)).toBeNull();
  });
});

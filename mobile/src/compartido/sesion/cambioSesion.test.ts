import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { debeLimpiarPorCambio } from "./cambioSesion";

/**
 * Tabla de transiciones de sesión y qué limpia cada una al responder `true`
 * (olvidar el código canjeado + caché de consultas y su copia persistida):
 * - Arranque sin saber aún (undefined): la primera lectura no limpia nunca.
 * - Arranque con sesión guardada: `obtener()` fija el id sin pasar por aquí tampoco limpia.
 * - Sin sesión → A (primer inicio, también Google en Android): NO limpia; el canje del
 *   código sigue en curso cuando llega SIGNED_IN y la pantalla de vuelta comparte promesa.
 * - Sin sesión → sin sesión: no limpia.
 * - A → A por refresco de token: no limpia.
 * - A → B (cambia la cuenta): limpia.
 * - A → ninguna (cierre, también remoto): limpia.
 */
describe("debeLimpiarPorCambio", () => {
  it.each([
    [undefined, "a", false],
    [undefined, null, false],
    [null, "a", false],
    [null, null, false],
    ["a", "a", false],
    ["a", "b", true],
    ["a", null, true],
  ] as const)("anterior=%s siguiente=%s devuelve %s", (anterior, siguiente, esperado) => {
    expect(debeLimpiarPorCambio(anterior, siguiente)).toBe(esperado);
  });

  it("secuencia sin sesión al arrancar: el primer inicio no limpia y el cierre posterior sí", () => {
    // obtener() sin sesión fija null; SIGNED_IN del primer inicio no limpia; salir sí.
    expect(debeLimpiarPorCambio(null, "a")).toBe(false);
    expect(debeLimpiarPorCambio("a", null)).toBe(true);
  });

  it("secuencia con sesión guardada: el refresco no limpia y el cambio de cuenta sí", () => {
    expect(debeLimpiarPorCambio("a", "a")).toBe(false);
    expect(debeLimpiarPorCambio("a", "b")).toBe(true);
  });
});

describe("reacción central al cambiar de usuario", () => {
  const proveedor = readFileSync(join(process.cwd(), "src/compartido/sesion/SesionProvider.tsx"), "utf8");
  const proveedores = readFileSync(join(process.cwd(), "src/compartido/Proveedores.tsx"), "utf8");

  it("la sesión compara ids y avisa solo al cambiar o desaparecer el usuario", () => {
    expect(proveedor).toContain("debeLimpiarPorCambio");
    expect(proveedor).toContain("alCambiarDeUsuario");
  });

  it("al cambiar se olvida el código canjeado y se limpia la caché con su copia persistida", () => {
    expect(proveedores).toContain("olvidarCodigos()");
    expect(proveedores).toContain("cliente.clear()");
    expect(proveedores).toContain("removeClient()");
  });
});

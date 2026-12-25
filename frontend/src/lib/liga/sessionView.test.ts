import { describe, expect, it } from "vitest";
import { sessionViewKey } from "./sessionView";

describe("estado del formulario al establecer la sesión", () => {
  it.each(["/entrar", "/registrar", "/confirmar"])("conserva %s al aceptar credenciales", pathname => {
    expect(sessionViewKey(pathname, null)).toBe(sessionViewKey(pathname, "usuario-a"));
  });
  it.each(["/en/sign-in", "/en/sign-up"])("conserva %s al aceptar credenciales", pathname => {
    expect(sessionViewKey(pathname, null)).toBe(sessionViewKey(pathname, "usuario-a"));
  });
  it.each(["/cuenta", "/mias", "/crear", "/en/liga"])("separa las cuentas en %s", pathname => {
    expect(sessionViewKey(pathname, "usuario-a")).not.toBe(sessionViewKey(pathname, "usuario-b"));
    expect(sessionViewKey(pathname, null)).not.toBe(sessionViewKey(pathname, "usuario-a"));
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/arranque/PantallaArranque.tsx"), "utf8");

describe("PantallaArranque", () => {
  it("sin foco no redirige: el arranque en frío con enlace profundo manda la pantalla enfocada", () => {
    expect(codigo).toContain("useIsFocused()");
    const guarda = codigo.indexOf("if (!enfocada)");
    const reemplazo = codigo.indexOf('router.replace("/liga")');
    expect(guarda).toBeGreaterThan(-1);
    expect(reemplazo).toBeGreaterThan(guarda);
  });

  it("sin foco oculta la pantalla de inicio para que no tape a la pantalla enfocada", () => {
    expect(codigo).toContain("if (!enfocada) SplashScreen.hideAsync();");
  });

  it("la versión mínima manda también en frío por enlace, sustituyendo la pila entera", () => {
    expect(codigo).toContain("router.dismissAll()");
    const actualizar = codigo.indexOf('"/actualizar"');
    const guarda = codigo.indexOf("if (!enfocada) return;");
    expect(actualizar).toBeGreaterThan(-1);
    expect(guarda).toBeGreaterThan(actualizar);
  });
});

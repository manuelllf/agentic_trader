import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("cuenta sin sesion en la app", () => {
  it("muestra idioma, como funciona y legal reutilizando las filas con sesion", () => {
    const codigo = readFileSync(join(process.cwd(), "src/funciones/cuenta/pantallas/PantallaCuenta.tsx"), "utf8");
    const sinSesion = codigo.slice(codigo.indexOf("if (!dentro)"), codigo.indexOf("const salir"));
    expect(sinSesion).toContain("{filaIdioma}");
    expect(sinSesion).toContain("{filaComoFunciona}");
    expect(sinSesion).toContain("{filaLegal}");
    expect(sinSesion).toContain("{hojaIdiomaEl}");
  });
});

describe("salir de la cuenta en la app", () => {
  it.each(["PantallaCuenta", "PantallaBorrar"])("%s vacía la caché de consultas al cerrar sesión", (pantalla) => {
    const codigo = readFileSync(join(process.cwd(), `src/funciones/cuenta/pantallas/${pantalla}.tsx`), "utf8");
    expect(codigo).toContain("useQueryClient()");
    expect(codigo).toContain("cliente.clear()");
    expect(codigo.indexOf("cliente.clear()")).toBeGreaterThan(codigo.indexOf("sesiones.cerrar()"));
  });

  it.each(["PantallaCuenta", "PantallaBorrar"])("%s: si cerrar() rechaza enseña el error existente y no navega", (pantalla) => {
    const codigo = readFileSync(join(process.cwd(), `src/funciones/cuenta/pantallas/${pantalla}.tsx`), "utf8");
    expect(codigo).toContain('t("system_operation_failed")');
    // El aviso va en el catch del cierre, antes de limpiar la caché y de navegar.
    const aviso = codigo.indexOf('t("system_operation_failed")');
    expect(aviso).toBeGreaterThan(codigo.indexOf("sesiones.cerrar()"));
    expect(aviso).toBeLessThan(codigo.indexOf("cliente.clear()"));
  });
});

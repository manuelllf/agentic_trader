import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("salir de la cuenta en la app", () => {
  it.each(["PantallaCuenta", "PantallaBorrar"])("%s vacía la caché de consultas al cerrar sesión", (pantalla) => {
    const codigo = readFileSync(join(process.cwd(), `src/funciones/cuenta/pantallas/${pantalla}.tsx`), "utf8");
    expect(codigo).toContain("useQueryClient()");
    expect(codigo).toContain("cliente.clear()");
    expect(codigo.indexOf("cliente.clear()")).toBeGreaterThan(codigo.indexOf("sesiones.cerrar()"));
  });
});

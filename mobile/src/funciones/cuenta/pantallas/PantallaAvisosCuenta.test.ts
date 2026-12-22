import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/cuenta/pantallas/PantallaAvisosCuenta.tsx"), "utf8");

describe("push denegado en la app", () => {
  it("usa el texto de la app, no el del navegador, y ofrece abrir los ajustes del sistema", () => {
    expect(codigo).not.toContain("account_avisos_bloqueados");
    expect(codigo).toContain("app_cuenta_avisos_bloqueados");
    expect(codigo).toContain("Linking.openSettings");
  });

  it("al volver de ajustes con permiso concedido limpia el bloqueo aunque el interruptor este apagado", () => {
    expect(codigo).toContain("limpiaBloqueo");
    expect(codigo).not.toContain("if (!dentro || !activo) return;");
  });
});

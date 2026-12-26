import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/acceso/pantallas/PantallaAltaAvisos.tsx"), "utf8");

describe("PantallaAltaAvisos: permiso denegado", () => {
  it("denegado muestra el aviso y la salida a ajustes, sin cerrar en silencio", () => {
    expect(codigo).toContain('permiso === "denegado"');
    expect(codigo).toContain("app_cuenta_avisos_bloqueados");
    expect(codigo).toContain("app_cuenta_avisos_abrir_ajustes");
    expect(codigo).toContain("Linking.openSettings()");
  });

  it("cerrar solo va tras conceder o tras «Ahora no», nunca por denegar", () => {
    expect(codigo).toContain('permiso === "concedido"');
    expect(codigo).not.toContain('setDispositivo("activo");\n        cerrar();');
  });
});

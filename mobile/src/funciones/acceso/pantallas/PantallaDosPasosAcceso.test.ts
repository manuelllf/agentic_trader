import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(
  join(process.cwd(), "src/funciones/acceso/pantallas/PantallaDosPasosAcceso.tsx"),
  "utf8",
);

describe("PantallaDosPasosAcceso: salida sin el código", () => {
  it("ofrece cerrar sesión con el componente y el texto existentes", () => {
    expect(codigo).toContain("useSesiones");
    expect(codigo).toContain("sesiones.cerrar()");
    expect(codigo).toContain('t("account_salir")');
    expect(codigo).toContain("Boton");
  });

  it("al salir va a entrar y no abre ninguna otra puerta a la cuenta", () => {
    expect(codigo).toContain('"/(acceso)/entrar"');
    expect(codigo).not.toContain('"/liga"');
    expect(codigo).not.toContain('"/crear"');
  });

  it("si cerrar() rechaza enseña el error existente, no navega y puede reintentar", () => {
    expect(codigo).toContain('t("system_operation_failed")');
    const aviso = codigo.indexOf('t("system_operation_failed")');
    expect(aviso).toBeGreaterThan(codigo.indexOf("sesiones.cerrar()"));
    expect(aviso).toBeLessThan(codigo.indexOf('router.replace("/(acceso)/entrar")'));
    expect(codigo).toContain("setSaliendo(false)");
  });
});

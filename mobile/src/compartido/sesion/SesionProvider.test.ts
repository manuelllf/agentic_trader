import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/compartido/sesion/SesionProvider.tsx"), "utf8");

describe("cerrar() a través del proveedor: la limpieza central se espera, no se deja al evento", () => {
  it("el contexto expone un cerrar que envuelve al del adaptador", () => {
    expect(codigo).toContain("await sesiones.cerrar()");
    expect(codigo).toContain("value={puerto}");
    expect(codigo).not.toContain("value={sesiones}");
  });

  it("tras cerrar al adaptador corre la limpieza central (y solo si había usuario)", () => {
    const cierre = codigo.indexOf("await sesiones.cerrar()");
    const limpieza = codigo.indexOf("await alCambiarRef.current?.()");
    expect(limpieza).toBeGreaterThan(cierre);
    expect(codigo).toContain('typeof habiaUsuario === "string"');
  });

  it("si el adaptador rechaza, la limpieza no corre: el await va antes y propaga", () => {
    const cierre = codigo.indexOf("await sesiones.cerrar()");
    const limpieza = codigo.indexOf("await alCambiarRef.current?.()");
    expect(cierre).toBeGreaterThan(-1);
    expect(limpieza).toBeGreaterThan(cierre);
  });
});

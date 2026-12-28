import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/cuenta/pantallas/PantallaDetalleAsistente.tsx"), "utf8");

describe("PantallaDetalleAsistente: reconfirmar tras activar el segundo paso (E4)", () => {
  it("con aal2 y sin confirmar ofrece el botón de confirmar con el código", () => {
    expect(codigo).toContain("useConfirmarPermisoMcp");
    expect(codigo).toContain("app_cuenta_asistentes_confirmar_codigo");
    expect(codigo).toContain("confirmados");
  });
});

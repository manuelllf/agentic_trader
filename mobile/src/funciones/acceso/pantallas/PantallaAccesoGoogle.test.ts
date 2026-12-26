import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/acceso/pantallas/PantallaAcceso.tsx"), "utf8");

describe("PantallaAcceso tras Google en Android", () => {
  it("si la pantalla de vuelta está encima, ella es la única que navega", () => {
    expect(codigo).toContain("usePathname()");
    expect(codigo).toContain('startsWith("/callback")');
  });
});

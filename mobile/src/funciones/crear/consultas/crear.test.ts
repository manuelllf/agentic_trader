import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("consultas de Crear", () => {
  it("ninguna revalida siempre: todas declaran ventana de frescura", () => {
    const codigo = readFileSync(join(process.cwd(), "src/funciones/crear/consultas/crear.ts"), "utf8");
    expect(codigo).not.toContain("staleTime: 0");
  });

  it("la receta para editar comparte la clave de la ficha", () => {
    const codigo = readFileSync(join(process.cwd(), "src/funciones/crear/consultas/crear.ts"), "utf8");
    expect(codigo).toContain('queryKey: ["liga", "ficha", id]');
    expect(codigo).not.toContain("ficha-receta");
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/liga/pantallas/PantallaLiga.tsx"), "utf8");

describe("reorden animado de la Liga", () => {
  it("solo el Segmento de semana y clasificación avisa del cambio de vista", () => {
    const alElegir = codigo.slice(codigo.indexOf("alElegir={"), codigo.indexOf("alElegir={") + 300);
    expect(alElegir).toContain("reorden.alCambiarVista()");
    expect(alElegir).toContain("setVista(v)");
  });

  it("ciclar la métrica no reordena, solo cambia la cifra", () => {
    const ciclar = codigo.slice(codigo.indexOf("const ciclarSemana"), codigo.indexOf("const abrirEstrategia"));
    expect(ciclar).not.toContain("alCambiarVista");
    expect(ciclar).toContain("setDatoSemana");
    expect(ciclar).toContain("setDatoTabla");
  });
});

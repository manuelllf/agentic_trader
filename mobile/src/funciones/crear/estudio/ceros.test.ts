import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmar = readFileSync(join(process.cwd(), "src/funciones/crear/estudio/FaseFirmar.tsx"), "utf8");
const hoy = readFileSync(join(process.cwd(), "src/funciones/crear/estudio/BloqueHoyEntran.tsx"), "utf8");
const crear = readFileSync(join(process.cwd(), "src/funciones/crear/pantallas/PantallaCrear.tsx"), "utf8");
const editor = readFileSync(join(process.cwd(), "src/funciones/crear/pantallas/Editor.tsx"), "utf8");

describe("Estudio: los ceros desconocidos no se pintan como reales", () => {
  it("FaseFirmar no rellena con cero ni el total ni los que cumplen", () => {
    expect(firmar).not.toContain("previa?.evaluadas ?? 0");
    expect(firmar).not.toContain("previa?.cumplen_reglas ?? 0");
  });

  it("BloqueHoyEntran no anuncia que ninguna cumple sin previa válida", () => {
    expect(hoy).toContain("vistaListaHoy");
    expect(hoy).toContain('vista === "datos" && elegidas.length === 0');
    expect(hoy).not.toMatch(/\{elegidas\.length === 0 \?/);
  });

  it("PantallaCrear deja el mercado sin cargar en null", () => {
    expect(crear).not.toContain("mercado.data?.n ?? 0");
  });

  it("Editor no usa un cero por defecto en la cifra que cumplen", () => {
    expect(editor).not.toContain("cumplen ?? 0");
    expect(editor).not.toContain('cifra(cumplen, idioma) : "0"');
  });
});

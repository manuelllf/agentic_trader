import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/crear/pantallas/Editor.tsx"), "utf8");
const barra = readFileSync(join(process.cwd(), "src/funciones/crear/estudio/BarraInferior.tsx"), "utf8");

describe("Editor: la cifra de empresas que cumplen", () => {
  it("mientras carga no pinta un cero falso: esqueleto en su lugar", () => {
    expect(codigo).not.toContain('cifra(cumplen, idioma) : "0"');
    expect(codigo).toContain("vistaPreviaEstudio");
    expect(codigo).toContain("Esqueleto");
  });

  it("con la previa fallida ofrece reintentar, no un cero fijo", () => {
    expect(codigo).toContain("reintentarPrevia");
    expect(codigo).toContain("falloPrevia");
  });

  it("el botón nunca dice «añade una regla» cuando ya hay reglas", () => {
    expect(codigo).toContain("est.estado.reglas.length > 0");
    expect(codigo).toContain("app_crear_anade_una_regla");
  });

  it("la vista mira estado y cumplen_reglas de la previa, no solo que haya cuerpo", () => {
    expect(codigo).toContain("est.previa?.estado");
    expect(codigo).toContain("est.previa?.cumplen_reglas");
  });

  it("la barra inferior enseña el error en vez del esqueleto cuando la previa falla", () => {
    expect(codigo).toContain('fallo={vistaPrevia === "error"}');
    expect(barra).toContain("fallo");
    expect(barra).toContain("app_error_generico");
  });

  it("la barra inferior tampoco inventa el número mientras no hay previa", () => {
    expect(barra).toContain("Esqueleto");
    expect(barra).not.toContain("String(entran)");
  });
});

import { describe, expect, it, vi } from "vitest";
import { clavePreviewReceta, cuerpoPreviewReceta } from "./previewReceta";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

function receta(params: Record<string, unknown>) {
  return {
    id: "r1",
    reglas: [{ clave: "crece", params }],
    excluidas: [],
    pesos: {},
    n_empresas: 10,
    reparto: "igual",
    max_por_sector: null,
  } as never;
}

describe("clave de la previa de una receta", () => {
  it("es la misma para la misma receta en Mías y en la ficha", () => {
    expect(clavePreviewReceta("e1", receta({ minimo: 5 }))).toEqual(clavePreviewReceta("e1", receta({ minimo: 5 })));
  });

  it("cambia si cambia el contenido, aunque el id de la receta sea el mismo", () => {
    expect(clavePreviewReceta("e1", receta({ minimo: 5 }))).not.toEqual(clavePreviewReceta("e1", receta({ minimo: 9 })));
  });

  it("el cuerpo conserva lo que pide el servidor", () => {
    expect(cuerpoPreviewReceta(receta({ minimo: 5 }))).toMatchObject({
      reglas: [{ clave: "crece", params: { minimo: 5 } }],
      muro: false,
      usar_frescas: false,
      n_empresas: 10,
    });
  });
});

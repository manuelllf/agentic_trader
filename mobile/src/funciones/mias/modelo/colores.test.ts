import { describe, expect, it } from "vitest";
import { hexARgb, mezclarColores, tinteEscudo } from "./colores";

describe("colores del halo en Mías", () => {
  it("elige color2 cuando color1 es blanco o negro y no es liso", () => {
    expect(tinteEscudo({ color1: "#141414", color2: "#D4A359", dibujo: "diagonal" })).toBe("#D4A359");
    expect(tinteEscudo({ color1: "#FFFFFF", color2: "#3D8BD9", dibujo: "franja" })).toBe("#3D8BD9");
    expect(tinteEscudo({ color1: "#141414", color2: "#D4A359", dibujo: "liso" })).toBe("#7B8688");
    expect(tinteEscudo({ color1: "#0B6E68", color2: "#FFFFFF", dibujo: "liso" })).toBe("#0B6E68");
  });

  it("convierte hex a rgb e interpola entre páginas", () => {
    expect(hexARgb("#000000")).toEqual([0, 0, 0]);
    expect(hexARgb("#ffffff")).toEqual([255, 255, 255]);
    expect(mezclarColores(["#000000", "#ffffff"], 0)).toBe("#000000");
    expect(mezclarColores(["#000000", "#ffffff"], 0.5)).toBe("#808080");
    expect(mezclarColores(["#000000", "#ffffff"], 1)).toBe("#ffffff");
    expect(mezclarColores(["#0B6E68", "#1D3A6E"], -1)).toBe("#0b6e68");
    expect(mezclarColores(["#0B6E68", "#1D3A6E"], 5)).toBe("#1d3a6e");
  });
});

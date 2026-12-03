import { describe, expect, it } from "vitest";
import { columnasPara } from "./columnasPara";

describe("columnasPara", () => {
  it("un teléfono estrecho tiene una columna", () => {
    expect(columnasPara(375)).toBe(1);
    expect(columnasPara(320)).toBe(1);
  });

  it("dos columnas cuando caben dos mínimas con su separación", () => {
    // 2 * 340 + 16 + 2 * 16 = 728: a partir de ahí caben dos.
    expect(columnasPara(727)).toBe(1);
    expect(columnasPara(728)).toBe(2);
  });

  it("nunca baja de una columna aunque el ancho sea cero", () => {
    expect(columnasPara(0)).toBe(1);
  });

  it("no depende del tipo de dispositivo, solo del ancho", () => {
    expect(columnasPara(1024)).toBe(2);
    expect(columnasPara(1024)).toBe(columnasPara(1024));
  });
});

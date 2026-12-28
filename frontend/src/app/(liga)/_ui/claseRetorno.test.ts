import { describe, expect, it } from "vitest";
import { claseRetorno } from "./claseRetorno";

describe("claseRetorno", () => {
  it("devuelve neutro cuando la cifra mostrada redondea a 0,0", () => {
    expect(claseRetorno(0)).toBe("");
    expect(claseRetorno(-0)).toBe("");
    expect(claseRetorno(0.04)).toBe("");
    expect(claseRetorno(-0.04)).toBe("");
    expect(claseRetorno(0.004, 2)).toBe("");
    expect(claseRetorno(-0.004, 2)).toBe("");
  });

  it("pinta verde o rojo según la cifra redondeada, no el valor crudo", () => {
    expect(claseRetorno(0.05)).toBe("bien");
    expect(claseRetorno(-0.05)).toBe("mal");
    expect(claseRetorno(1.2)).toBe("bien");
    expect(claseRetorno(-1.2)).toBe("mal");
    expect(claseRetorno(0.005, 2)).toBe("bien");
    expect(claseRetorno(-0.005, 2)).toBe("mal");
  });

  it("devuelve neutro si falta el valor o no es finito", () => {
    expect(claseRetorno(null)).toBe("");
    expect(claseRetorno(undefined)).toBe("");
    expect(claseRetorno(Number.NaN)).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import { cifraFija } from "./numeros";

describe("cifraFija", () => {
  it("muestra siempre los decimales pedidos en es y en", () => {
    expect(cifraFija(1.2, 2, "es")).toBe("1,20");
    expect(cifraFija(1.2, 2, "en")).toBe("1.20");
    expect(cifraFija(1, 2, "es")).toBe("1,00");
    expect(cifraFija(1, 2, "en")).toBe("1.00");
    expect(cifraFija(0, 2, "es")).toBe("0,00");
  });
});

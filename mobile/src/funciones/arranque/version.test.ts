import { describe, expect, it } from "vitest";
import { compararVersiones, debeActualizar, destinoArranque } from "./version";

describe("compararVersiones", () => {
  it("compara por partes y no como texto", () => {
    expect(compararVersiones("1.10.0", "1.9.0")).toBeGreaterThan(0);
    expect(compararVersiones("1.0.0", "1.0.0")).toBe(0);
    expect(compararVersiones("1.0", "1.0.0")).toBe(0);
  });
});

describe("destinoArranque", () => {
  const base = { instalada: "1.2.0", sesion: "dentro" as const, bienvenida: "si" as const, restaurando: false };

  it("sin red y sin config en cache sigue a la liga en vez de esperar para siempre", () => {
    expect(destinoArranque({ ...base, minima: null, configLista: false, enLinea: false })).toBe("liga");
  });

  it("sin red pero con config en cache sigue exigiendo la version minima", () => {
    expect(destinoArranque({ ...base, minima: "2.0.0", configLista: false, enLinea: false })).toBe("actualizar");
  });

  it("con red espera a que la config llegue", () => {
    expect(destinoArranque({ ...base, minima: null, configLista: false, enLinea: true })).toBe("esperar");
  });

  it("con la sesion aun cargando siempre espera", () => {
    expect(
      destinoArranque({ ...base, sesion: "cargando", minima: "1.0.0", configLista: true, enLinea: false }),
    ).toBe("esperar");
  });

  it("sin sesion y sin haber visto la bienvenida va a la bienvenida", () => {
    expect(
      destinoArranque({ instalada: "1.2.0", sesion: "fuera", bienvenida: "no", minima: null, configLista: false, enLinea: false, restaurando: false }),
    ).toBe("bienvenida");
  });

  it("mientras se restaura la cache espera aunque no haya red ni config", () => {
    expect(destinoArranque({ ...base, minima: "2.0.0", configLista: false, enLinea: false, restaurando: true })).toBe("esperar");
    expect(destinoArranque({ ...base, minima: null, configLista: false, enLinea: false, restaurando: true })).toBe("esperar");
  });
});

describe("debeActualizar", () => {
  it("pide actualizar solo si la instalada es anterior a la mínima", () => {
    expect(debeActualizar("1.0.0", "1.1.0")).toBe(true);
    expect(debeActualizar("1.1.0", "1.1.0")).toBe(false);
    expect(debeActualizar("2.0.0", "1.1.0")).toBe(false);
  });
});

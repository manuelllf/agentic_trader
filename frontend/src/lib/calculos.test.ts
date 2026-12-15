import { describe, expect, it } from "vitest";
import {
  MESES_MAXIMO,
  aporteNecesario,
  comisionesFondos,
  interesCompuesto,
  leerNumero,
  mensual,
  mesesHastaObjetivo,
  objetivoFire,
  rentabilidadAnualizada,
  tasaReal,
  valorPresente,
} from "./calculos";

describe("mensual", () => {
  it("devuelve 0 para tasa anual 0", () => {
    expect(mensual(0)).toBe(0);
  });

  it("compone 12 meses para recuperar exactamente la tasa anual efectiva", () => {
    const m = mensual(0.07);
    expect(Math.pow(1 + m, 12) - 1).toBeCloseTo(0.07, 12);
  });

  it("maneja tasas negativas y valores no finitos igual que la maqueta", () => {
    expect(Math.pow(1 + mensual(-0.1), 12) - 1).toBeCloseTo(-0.1, 12);
    expect(mensual(-1)).toBe(-1);
    expect(Number.isNaN(mensual(-2))).toBe(true);
    expect(Number.isNaN(mensual(Number.NaN))).toBe(true);
    expect(mensual(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("interesCompuesto", () => {
  it("reproduce el ejemplo de arranque: 1.000 EUR/mes, 20 años al 7 %", () => {
    const r = interesCompuesto({ capital: 0, aporte: 1000, tasaAnual: 0.07, anios: 20 });
    expect(r.final).toBeCloseTo(507536.3765633723, 6);
    expect(r.aportado).toBe(240000);
    expect(r.intereses).toBeCloseTo(267536.3765633723, 6);
    expect(r.filas).toHaveLength(20);
    expect(r.filas[0]).toEqual({ anio: 1, saldo: r.filas[0].saldo, aportado: 12000 });
    expect(r.filas[19].anio).toBe(20);
    expect(r.filas[19].saldo).toBeCloseTo(r.final, 10);
  });

  it("con tasa 0 suma capital más aportaciones sin intereses", () => {
    const r = interesCompuesto({ capital: 1000, aporte: 100, tasaAnual: 0, anios: 5 });
    expect(r.final).toBe(7000);
    expect(r.aportado).toBe(7000);
    expect(r.intereses).toBe(0);
    expect(r.filas).toHaveLength(5);
  });

  it("con 0 años conserva el capital inicial y no genera filas", () => {
    const r = interesCompuesto({ capital: 1000, aporte: 100, tasaAnual: 0.07, anios: 0 });
    expect(r).toEqual({ final: 1000, aportado: 1000, intereses: 0, filas: [] });
  });

  it("conserva el comportamiento de la maqueta con valores negativos y NaN", () => {
    const negTasa = interesCompuesto({ capital: 1000, aporte: 0, tasaAnual: -0.05, anios: 2 });
    expect(negTasa.final).toBeCloseTo(902.5, 6);

    const negAnios = interesCompuesto({ capital: 1000, aporte: 100, tasaAnual: 0.05, anios: -5 });
    expect(negAnios).toEqual({ final: 1000, aportado: -5000, intereses: 6000, filas: [] });

    const nanAnios = interesCompuesto({ capital: 1000, aporte: 100, tasaAnual: 0.05, anios: Number.NaN });
    expect(nanAnios.final).toBe(1000);
    expect(Number.isNaN(nanAnios.aportado)).toBe(true);
    expect(nanAnios.filas).toEqual([]);
  });
});

describe("aporteNecesario", () => {
  it("calcula 307 EUR/mes (redondeo de la maqueta) para 100.000 EUR en 15 años al 6 % partiendo de 5.000 EUR", () => {
    const aporte = aporteNecesario({ capital: 5000, tasaAnual: 0.06, anios: 15, objetivo: 100000 });
    expect(aporte).toBeCloseTo(306.77433830730564, 10);
    expect(Math.ceil(aporte)).toBe(307);

    // Cruce inverso: invertir ese aporte mensual exacto alcanza los 100.000 EUR.
    const comprobacion = interesCompuesto({ capital: 5000, aporte, tasaAnual: 0.06, anios: 15 });
    expect(comprobacion.final).toBeCloseTo(100000, 8);
  });

  it("con tasa 0 reparte lo que falta en partes iguales por mes", () => {
    expect(aporteNecesario({ capital: 5000, tasaAnual: 0, anios: 10, objetivo: 17000 })).toBe(100);
  });

  it("devuelve 0 si el capital inicial ya llega al objetivo", () => {
    expect(aporteNecesario({ capital: 50000, tasaAnual: 0.06, anios: 15, objetivo: 100000 })).toBe(0);
    expect(aporteNecesario({ capital: 1000, tasaAnual: 0.05, anios: 0, objetivo: 1000 })).toBe(0);
  });

  it("con 0 años y capital insuficiente devuelve Infinity, y propaga NaN", () => {
    expect(aporteNecesario({ capital: 5000, tasaAnual: 0.06, anios: 0, objetivo: 10000 })).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(aporteNecesario({ capital: 0, tasaAnual: 0, anios: 0, objetivo: 1000 })).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(
      Number.isNaN(aporteNecesario({ capital: 0, tasaAnual: Number.NaN, anios: 5, objetivo: 1000 })),
    ).toBe(true);
  });

  it("admite tasa negativa igual que la maqueta", () => {
    const aporte = aporteNecesario({ capital: 1000, tasaAnual: -0.05, anios: 2, objetivo: 5000 });
    expect(aporte).toBeCloseTo(179.2527558056904, 10);
  });
});

describe("comisionesFondos", () => {
  it("reproduce 65.552 EUR de diferencia entre 1,5 % y 0,2 % durante 25 años al 7 % (500 EUR/mes, 0 inicial)", () => {
    const r = comisionesFondos({
      capital: 0,
      aporte: 500,
      tasaAnual: 0.07,
      anios: 25,
      comisionA: 0.015,
      comisionB: 0.002,
    });
    expect(r.fondoA.final).toBeCloseTo(314577.56893003604, 6);
    expect(r.fondoB.final).toBeCloseTo(380129.4490316866, 6);
    expect(r.coste).toBeCloseTo(65551.88010165055, 6);
    expect(Math.round(r.coste)).toBe(65552);

    // Equivalente en euros de hoy con la inflación de arranque de la maqueta (2,5 %).
    const hoy = valorPresente(r.coste, 0.025, 25);
    expect(hoy).toBeCloseTo(35358.06724753784, 6);
    expect(Math.round(hoy)).toBe(35358);
  });

  it("da coste negativo si el fondo A es más barato que el B y 0 si son iguales", () => {
    const barato = comisionesFondos({
      capital: 10000,
      aporte: 0,
      tasaAnual: 0.07,
      anios: 10,
      comisionA: 0.002,
      comisionB: 0.015,
    });
    expect(barato.coste).toBeLessThan(0);

    const iguales = comisionesFondos({
      capital: 10000,
      aporte: 200,
      tasaAnual: 0.07,
      anios: 10,
      comisionA: 0.005,
      comisionB: 0.005,
    });
    expect(iguales.coste).toBe(0);
  });
});

describe("rentabilidadAnualizada y tasaReal", () => {
  it("calcula +8,76 % anual y +6,11 % real (inflación 2,5 %) de 10.000 a 18.000 en 7 años", () => {
    const anual = rentabilidadAnualizada({ inicial: 10000, final: 18000, anios: 7 });
    const real = tasaReal(anual, 0.025);
    expect(anual).toBeCloseTo(0.08759574725442043, 12);
    expect(real).toBeCloseTo(0.06106902171162987, 12);
    expect((anual * 100).toFixed(2)).toBe("8.76");
    expect((real * 100).toFixed(2)).toBe("6.11");
  });

  it("maneja pérdida, estancamiento, valor final 0 y casos límite", () => {
    expect(rentabilidadAnualizada({ inicial: 10000, final: 5000, anios: 5 })).toBeCloseTo(
      -0.12944943670387588,
      12,
    );
    expect(rentabilidadAnualizada({ inicial: 10000, final: 10000, anios: 5 })).toBe(0);
    expect(rentabilidadAnualizada({ inicial: 1000, final: 0, anios: 5 })).toBe(-1);
    expect(rentabilidadAnualizada({ inicial: 1000, final: 2000, anios: 0 })).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(rentabilidadAnualizada({ inicial: 0, final: 1000, anios: 5 })).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(Number.isNaN(rentabilidadAnualizada({ inicial: -1000, final: 2000, anios: 5 }))).toBe(true);
    expect(Number.isNaN(rentabilidadAnualizada({ inicial: Number.NaN, final: 2000, anios: 5 }))).toBe(
      true,
    );
  });
});

describe("objetivoFire y mesesHastaObjetivo", () => {
  it("reproduce el ejemplo FIRE de arranque: 2.000 EUR/mes al 4 % = 600.000 EUR en 311 meses", () => {
    const objetivo = objetivoFire({ gastoMensual: 2000, retirada: 0.04 });
    expect(objetivo).toBe(600000);
    const real = tasaReal(0.07, 0.025);
    expect(real).toBeCloseTo(0.043902439024390505, 12);
    const meses = mesesHastaObjetivo({ capital: 10000, aporte: 1000, tasaAnual: real, objetivo });
    expect(meses).toBe(311);
  });

  it("devuelve 0 si ya se cumple el objetivo, meses exactos con tasa 0 y null si supera 100 años", () => {
    expect(mesesHastaObjetivo({ capital: 100000, aporte: 0, tasaAnual: 0.05, objetivo: 100000 })).toBe(0);
    expect(mesesHastaObjetivo({ capital: 0, aporte: 1000, tasaAnual: 0, objetivo: 12000 })).toBe(12);
    expect(mesesHastaObjetivo({ capital: 0, aporte: 0, tasaAnual: 0.05, objetivo: 100000 })).toBeNull();
    expect(mesesHastaObjetivo({ capital: 0, aporte: 1, tasaAnual: 0, objetivo: MESES_MAXIMO + 1 })).toBeNull();
  });

  it("conserva el comportamiento de la maqueta con negativos, 0 y no finitos", () => {
    expect(objetivoFire({ gastoMensual: 2000, retirada: 0 })).toBe(Number.POSITIVE_INFINITY);
    expect(objetivoFire({ gastoMensual: -1000, retirada: 0.04 })).toBe(-300000);
    expect(Number.isNaN(objetivoFire({ gastoMensual: 2000, retirada: Number.NaN }))).toBe(true);

    expect(mesesHastaObjetivo({ capital: 0, aporte: 0, tasaAnual: 0, objetivo: -100 })).toBe(0);
    expect(mesesHastaObjetivo({ capital: 1000, aporte: 0, tasaAnual: -0.05, objetivo: 2000 })).toBeNull();
    expect(mesesHastaObjetivo({ capital: 0, aporte: 100, tasaAnual: Number.NaN, objetivo: 1000 })).toBeNull();
  });
});

describe("valorPresente", () => {
  it("devuelve el mismo importe con inflación 0 o 0 años", () => {
    expect(valorPresente(10000, 0, 20)).toBe(10000);
    expect(valorPresente(10000, 0.025, 0)).toBe(10000);
  });
});

describe("leerNumero", () => {
  it.each([
    ["1.000", 1000],
    ["1000", 1000],
    ["7,5", 7.5],
    ["7.5", 7.5],
    ["1.000.000,50", 1000000.5],
    [" 1.000,50 ", 1000.5],
    ["1 000", 1000],
    ["-50", -50],
    ["1,000", 1],
    [1234.5, 1234.5],
    ["0.005", 0.005],
    ["0,005", 0.005],
    ["0.010", 0.01],
    ["0.075", 0.075],
    ["12,5", 12.5],
  ])("interpreta %s como %s", (entrada, esperado) => {
    expect(leerNumero(entrada)).toBe(esperado);
  });

  it.each([
    ["1,000,000", 1000000],
    ["10,000", 10000],
    ["10,000.5", 10000.5],
    ["0.005", 0.005],
    ["0,005", 0.005],
    ["12.5", 12.5],
    ["1.000", 1],
  ])("en inglés interpreta %s como %s", (entrada, esperado) => {
    expect(leerNumero(entrada, "en")).toBe(esperado);
  });

  it.each(["", "   ", "abc", "12a", "NaN", "Infinity", "1,2,3"])("devuelve null para %s", (entrada) => {
    expect(leerNumero(entrada)).toBeNull();
  });
});

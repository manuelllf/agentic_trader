import { describe, expect, it } from "vitest";
import { ordenSemana, ordenTabla, puedeVerse, sinResultado, valorDe, type Miembro } from "./ranking";

function miembro(over: Partial<Miembro> & { alias: string }): Miembro {
  return {
    es_yo: false,
    unido: "2026-01-01T00:00:00Z",
    estrategia: { id: `e-${over.alias}`, nombre: `E ${over.alias}`, visibilidad: "publicada", escudo: { forma: "circulo", dibujo: "liso", color1: "#000000" } },
    rentabilidad_mes: null,
    diferencia_mes: null,
    serie_semana: [],
    serie_temporada: [],
    puntos: null,
    movimiento: null,
    dif_sp: null,
    acumulado: null,
    ...over,
  };
}

describe("ordenSemana", () => {
  it("ordena por rentabilidad del mes de mayor a menor y deja fuera a quien no tiene", () => {
    const lista = [
      miembro({ alias: "ana", rentabilidad_mes: "1.2" }),
      miembro({ alias: "luis", rentabilidad_mes: "3.4" }),
      miembro({ alias: "marta", rentabilidad_mes: null }),
    ];
    expect(ordenSemana(lista).map((m) => m.alias)).toEqual(["luis", "ana"]);
  });

  it("desempata por alias", () => {
    const lista = [miembro({ alias: "zoe", rentabilidad_mes: "2" }), miembro({ alias: "ana", rentabilidad_mes: "2" })];
    expect(ordenSemana(lista).map((m) => m.alias)).toEqual(["ana", "zoe"]);
  });
});

describe("ordenTabla", () => {
  it("ordena por puntos y luego por diferencia con el S&P", () => {
    const lista = [
      miembro({ alias: "ana", puntos: 10, dif_sp: "1" }),
      miembro({ alias: "luis", puntos: 12, dif_sp: "-2" }),
      miembro({ alias: "marta", puntos: 10, dif_sp: "4" }),
    ];
    expect(ordenTabla(lista).map((m) => m.alias)).toEqual(["luis", "marta", "ana"]);
  });
});

describe("sinResultado", () => {
  it("en la semana cuenta como pendiente quien no tiene rentabilidad; en la tabla, quien no tiene estrategia", () => {
    const lista = [
      miembro({ alias: "ana", rentabilidad_mes: "1" }),
      miembro({ alias: "luis", estrategia: null }),
    ];
    expect(sinResultado(lista, "semana").map((m) => m.alias)).toEqual(["luis"]);
    expect(sinResultado(lista, "tabla").map((m) => m.alias)).toEqual(["luis"]);
  });
});

describe("puedeVerse", () => {
  it("la propia siempre; las ajenas, solo si su autor las publica", () => {
    const privada = miembro({ alias: "ana", estrategia: { id: "x", nombre: "x", visibilidad: "privada", escudo: { forma: "circulo", dibujo: "liso", color1: "#000000" } } });
    expect(puedeVerse(privada)).toBe(false);
    expect(puedeVerse({ ...privada, es_yo: true })).toBe(true);
    expect(puedeVerse(miembro({ alias: "luis" }))).toBe(true);
  });
});

describe("valorDe", () => {
  it("toma el dato que corresponde al panel y al modo", () => {
    const m = miembro({ alias: "ana", diferencia_mes: "0.5", rentabilidad_mes: "2.1", puntos: 7, dif_sp: "-1", acumulado: { rentabilidad: "4", diferencia_pp: "3" } });
    expect(valorDe(m, "semana", "vs").numero).toBe(0.5);
    expect(valorDe(m, "semana", "rent").porcentaje).toBe("2.1");
    expect(valorDe(m, "tabla", "vs").numero).toBe(3);
    expect(valorDe(m, "tabla", "rent").porcentaje).toBe("4");
    expect(valorDe(m, "tabla", "pts").puntos).toBe(7);
  });
});

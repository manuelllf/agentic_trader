import { describe, expect, it } from "vitest";
import {
  estrategiasApuntadas,
  ordenJornada,
  ordenSemana,
  ordenTabla,
  puedeVerse,
  resumenPuesto,
  sinResultado,
  sinResultadoJornada,
  valorDe,
  valorEnJornada,
  type Miembro,
} from "./ranking";

function miembro(over: Partial<Miembro> & { alias: string }): Miembro {
  return {
    es_yo: false,
    unido: "2026-01-01T00:00:00Z",
    estrategia: {
      id: `e-${over.alias}`,
      nombre: `E ${over.alias}`,
      visibilidad: "publicada",
      escudo: { forma: "circulo", dibujo: "liso", color1: "#000000" },
    },
    estrategia_fija: true,
    rentabilidad_mes: null,
    diferencia_mes: null,
    serie_semana: [],
    serie_temporada: [],
    por_jornada: [],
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

describe("ordenJornada", () => {
  it("en jornada cerrada ordena por por_jornada y deja fuera a quien no estuvo", () => {
    const lista = [
      miembro({ alias: "ana", por_jornada: [{ numero: 5, rentabilidad: "2.1", diferencia: "0.5", puntos: 3 }] }),
      miembro({ alias: "nacho", por_jornada: [{ numero: 5, rentabilidad: "3.6", diferencia: "2.0", puntos: 5 }] }),
      miembro({ alias: "lucia", por_jornada: [{ numero: 6, rentabilidad: "4.0", diferencia: "2.4", puntos: 5 }] }),
    ];
    expect(ordenJornada(lista, 5, false).map((m) => m.alias)).toEqual(["nacho", "ana"]);
  });

  it("en jornada en curso usa rentabilidad_mes", () => {
    const lista = [
      miembro({ alias: "ana", rentabilidad_mes: "2.0" }),
      miembro({ alias: "nacho", rentabilidad_mes: "2.4" }),
    ];
    expect(ordenJornada(lista, 7, true).map((m) => m.alias)).toEqual(["nacho", "ana"]);
  });
});

describe("ordenTabla", () => {
  it("ordena por rentabilidad acumulada y luego por diferencia con el S&P", () => {
    const lista = [
      miembro({ alias: "ana", acumulado: { rentabilidad: "4.0", diferencia_pp: "1" }, dif_sp: "1" }),
      miembro({ alias: "luis", acumulado: { rentabilidad: "6.5", diferencia_pp: "-2" }, dif_sp: "-2" }),
      miembro({ alias: "marta", acumulado: { rentabilidad: "4.0", diferencia_pp: "4" }, dif_sp: "4" }),
    ];
    expect(ordenTabla(lista).map((m) => m.alias)).toEqual(["luis", "marta", "ana"]);
  });
});

describe("sinResultado y sinResultadoJornada", () => {
  it("en la semana cuenta como pendiente quien no tiene rentabilidad; en la tabla, quien no tiene estrategia", () => {
    const lista = [
      miembro({ alias: "ana", rentabilidad_mes: "1" }),
      miembro({ alias: "luis", estrategia: null }),
    ];
    expect(sinResultado(lista, "semana").map((m) => m.alias)).toEqual(["luis"]);
    expect(sinResultado(lista, "tabla").map((m) => m.alias)).toEqual(["luis"]);
  });

  it("en jornada cerrada marca no_estaba para quien tiene estrategia sin resultado y sin_estrategia al final", () => {
    const lista = [
      miembro({ alias: "pablo", estrategia: null }),
      miembro({ alias: "ana", por_jornada: [{ numero: 5, rentabilidad: "1.5", diferencia: "0.2", puntos: 2 }] }),
      miembro({ alias: "lucia", por_jornada: [{ numero: 6, rentabilidad: "0.9", diferencia: "0.1", puntos: 1 }] }),
    ];
    const pend = sinResultadoJornada(lista, "semana", 5, false);
    expect(pend.map((p) => [p.miembro.alias, p.motivo])).toEqual([
      ["lucia", "no_estaba"],
      ["pablo", "sin_estrategia"],
    ]);
  });

  it("en jornada en curso marca esperando_cierre para quien tiene estrategia sin rentabilidad_mes", () => {
    const lista = [
      miembro({ alias: "ana", rentabilidad_mes: null }),
      miembro({ alias: "pablo", estrategia: null }),
    ];
    const pend = sinResultadoJornada(lista, "semana", 7, true);
    expect(pend.map((p) => [p.miembro.alias, p.motivo])).toEqual([
      ["ana", "esperando_cierre"],
      ["pablo", "sin_estrategia"],
    ]);
  });

  it("quien ya compitió y no está en la jornada en curso no espera su primer cierre", () => {
    const leo = miembro({ alias: "leo", rentabilidad_mes: null,
      por_jornada: [{ numero: 5, rentabilidad: "1.0", diferencia: "0.5", puntos: 1 }] });
    expect(sinResultadoJornada([leo], "semana", 6, true).map((p) => p.motivo)).toEqual(["no_estaba"]);
  });
});

describe("puedeVerse", () => {
  it("la propia siempre; las ajenas, solo si su autor las publica", () => {
    const privada = miembro({
      alias: "ana",
      estrategia: { id: "x", nombre: "x", visibilidad: "privada", escudo: { forma: "circulo", dibujo: "liso", color1: "#000000" } },
    });
    expect(puedeVerse(privada)).toBe(false);
    expect(puedeVerse({ ...privada, es_yo: true })).toBe(true);
    expect(puedeVerse(miembro({ alias: "luis" }))).toBe(true);
  });
});

describe("valorDe y valorEnJornada", () => {
  it("toma el dato que corresponde al panel y al modo", () => {
    const m = miembro({
      alias: "ana",
      diferencia_mes: "0.5",
      rentabilidad_mes: "2.1",
      puntos: 7,
      dif_sp: "-1",
      acumulado: { rentabilidad: "4", diferencia_pp: "3" },
      por_jornada: [{ numero: 5, rentabilidad: "-0.7", diferencia: "-1.3", puntos: 0 }],
    });
    expect(valorDe(m, "semana", "vs").numero).toBe(0.5);
    expect(valorDe(m, "semana", "rent").porcentaje).toBe("2.1");
    expect(valorDe(m, "tabla", "vs").numero).toBe(3);
    expect(valorDe(m, "tabla", "rent").porcentaje).toBe("4");
    expect(valorDe(m, "tabla", "pts").puntos).toBe(7);

    expect(valorEnJornada(m, "semana", "rent", 5, false)).toEqual({
      numero: null,
      porcentaje: "-0.7",
      puntos: null,
      signoValor: -0.7,
    });
    expect(valorEnJornada(m, "semana", "vs", 5, false)).toEqual({
      numero: -1.3,
      porcentaje: null,
      puntos: null,
      signoValor: -1.3,
    });
  });
});

describe("resumenPuesto", () => {
  it("calcula el margen detrás del líder en por jornada", () => {
    const lista = [
      miembro({ alias: "nacho", rentabilidad_mes: "2.4" }),
      miembro({ alias: "manuel", es_yo: true, rentabilidad_mes: "2.0" }),
      miembro({ alias: "lucia.r", rentabilidad_mes: "-0.7" }),
    ];
    const filas = ordenJornada(lista, 7, true);
    const res = resumenPuesto(filas, lista, "semana", 7, true);
    expect(res.participa).toBe(true);
    if (res.participa) {
      expect(res.puesto).toBe(2);
      expect(res.total).toBe(3);
      expect(res.esLider).toBe(false);
      expect(res.rival).toBe("nacho");
      expect(res.margen).toBeCloseTo(0.4, 5);
    }
  });

  it("calcula la ventaja del líder sobre el segundo", () => {
    const lista = [
      miembro({ alias: "manuel", es_yo: true, por_jornada: [{ numero: 5, rentabilidad: "3.5", diferencia: "1.0", puntos: 5 }] }),
      miembro({ alias: "nacho", por_jornada: [{ numero: 5, rentabilidad: "2.0", diferencia: "-0.5", puntos: 3 }] }),
    ];
    const filas = ordenJornada(lista, 5, false);
    const res = resumenPuesto(filas, lista, "semana", 5, false);
    expect(res.participa).toBe(true);
    if (res.participa) {
      expect(res.puesto).toBe(1);
      expect(res.esLider).toBe(true);
      expect(res.rival).toBe("nacho");
      expect(res.margen).toBeCloseTo(1.5, 5);
    }
  });

  it("en temporada calcula el margen por rentabilidad acumulada y devuelve no participa si no estás en la jornada", () => {
    const lista = [
      miembro({ alias: "nacho", acumulado: { rentabilidad: "5.2", diferencia_pp: "1.0" }, por_jornada: [{ numero: 4, rentabilidad: "1.0", diferencia: "0.0", puntos: 2 }] }),
      miembro({ alias: "manuel", es_yo: true, acumulado: { rentabilidad: "3.8", diferencia_pp: "-0.4" }, por_jornada: [] }),
    ];
    const tabla = ordenTabla(lista);
    const resTabla = resumenPuesto(tabla, lista, "tabla", 4, false);
    expect(resTabla.participa).toBe(true);
    if (resTabla.participa) {
      expect(resTabla.puesto).toBe(2);
      expect(resTabla.total).toBe(2);
      expect(resTabla.esLider).toBe(false);
      expect(resTabla.rival).toBe("nacho");
      expect(resTabla.margen).toBeCloseTo(1.4, 5);
    }

    const j4 = ordenJornada(lista, 4, false);
    const resJ4 = resumenPuesto(j4, lista, "semana", 4, false);
    expect(resJ4).toEqual({ participa: false, tieneEstrategia: true });
  });
});

describe("estrategiasApuntadas", () => {
  it("deja solo jugando y apuntada, poniendo jugando primero", () => {
    const lista = [
      { id: "1", nombre: "Borrador", estado: "borrador" },
      { id: "2", nombre: "Próxima", estado: "apuntada" },
      { id: "3", nombre: "Activa", estado: "jugando" },
      { id: "4", nombre: "Lista", estado: "borrador" },
    ];
    expect(estrategiasApuntadas(lista).map((e) => e.id)).toEqual(["3", "2"]);
  });
});

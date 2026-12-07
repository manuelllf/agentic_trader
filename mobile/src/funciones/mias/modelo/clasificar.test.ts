import { describe, expect, it } from "vitest";
import {
  cambioRevisionDe,
  clasificarEstrategias,
  estadoDeEstrategia,
  extremosCartera,
  filtrarEstrategias,
  ID_BORRADOR_NUEVA,
} from "./clasificar";
import type { BorradorNuevaApi, EstrategiaApi, VentanaApi } from "./tipos";

const ESCUDO = {
  forma: "escudo",
  dibujo: "liso",
  color1: "#0B6E68",
  color2: "#FFFFFF",
  iniciales: "CM",
};

function estrategia(parcial: Partial<EstrategiaApi>): EstrategiaApi {
  return {
    id: "e1",
    nombre: "Calidad",
    estado: "jugando",
    receta_id: 1,
    escudo: ESCUDO,
    cada_dia_1: "revisar",
    visibilidad: "privada",
    declara_posiciones: null,
    destacable: false,
    oculta: false,
    opta_premio: true,
    creada: "2026-01-01T00:00:00Z",
    actualizada: "2026-01-01T00:00:00Z",
    ...parcial,
  };
}

describe("estadoDeEstrategia", () => {
  it("clasifica jugando, apuntada, lista (borrador con receta) y borrador (sin receta)", () => {
    expect(estadoDeEstrategia({ estado: "jugando", receta_id: 1 })).toBe("jug");
    expect(estadoDeEstrategia({ estado: "apuntada", receta_id: 2 })).toBe("prox");
    expect(estadoDeEstrategia({ estado: "borrador", receta_id: 3 })).toBe("lista");
    expect(estadoDeEstrategia({ estado: "borrador", receta_id: null })).toBe("borr");
  });
});

describe("clasificarEstrategias y filtrarEstrategias", () => {
  it("ordena jugando -> apuntada -> lista -> borrador e incluye borrador nueva si tiene idea", () => {
    const lista = [
      estrategia({ id: "b1", estado: "borrador", receta_id: null, nombre: "Sin receta" }),
      estrategia({ id: "l1", estado: "borrador", receta_id: 9, nombre: "Lista" }),
      estrategia({ id: "p1", estado: "apuntada", receta_id: 8, nombre: "Próxima" }),
      estrategia({ id: "j1", estado: "jugando", receta_id: 7, nombre: "Jugando" }),
    ];
    const borradorNueva: BorradorNuevaApi = {
      actualizado: "2026-12-01T10:00:00Z",
      revision: 1,
      contenido: {
        cada_dia_1: "revisar",
        escudo: { forma: "hexagono", dibujo: "diagonal", color1: "#141414", color2: "#D4A359", iniciales: "VG" },
        etapa: 0,
        idea: "Empresas baratas con caja",
        nombre: "",
        visibilidad: "privada",
        receta: {
          excluidas: [],
          max_por_sector: 0,
          n_empresas: 5,
          pesos: { negocio: 25, precio: 25, deuda: 25, pronto: 25 },
          reglas: [],
          reparto: "igual",
        },
      },
    };

    const res = clasificarEstrategias(lista, borradorNueva, "Sin nombre");
    expect(res.map((e) => [e.id, e.estado])).toEqual([
      ["j1", "jug"],
      ["p1", "prox"],
      ["l1", "lista"],
      ["b1", "borr"],
      [ID_BORRADOR_NUEVA, "borr"],
    ]);
    expect(res[4]?.nombre).toBe("Sin nombre");

    expect(filtrarEstrategias(res, "todas")).toHaveLength(5);
    expect(filtrarEstrategias(res, "apun").map((e) => e.id)).toEqual(["j1", "p1"]);
    expect(filtrarEstrategias(res, "lista").map((e) => e.id)).toEqual(["l1"]);
    expect(filtrarEstrategias(res, "borr").map((e) => e.id)).toEqual(["b1", ID_BORRADOR_NUEVA]);
  });

  it("omite borrador nueva vacío", () => {
    const borradorVacio: BorradorNuevaApi = {
      actualizado: "2026-12-01T10:00:00Z",
      revision: 1,
      contenido: {
        cada_dia_1: "revisar",
        escudo: { forma: "circulo", dibujo: "liso", color1: "#0B6E68", color2: "#FFFFFF", iniciales: null },
        etapa: 0,
        idea: "   ",
        nombre: "",
        visibilidad: "privada",
        receta: {
          excluidas: [],
          max_por_sector: 0,
          n_empresas: 5,
          pesos: {},
          reglas: [],
          reparto: "igual",
        },
      },
    };
    expect(clasificarEstrategias([], borradorVacio, "Sin nombre")).toEqual([]);
  });
});

describe("cambioRevisionDe", () => {
  it("detecta saliente y entrante cuando proxima difiere de cartera", () => {
    const ventana: VentanaApi = {
      estrategia_id: "j1",
      jornada_id: 7,
      fase: "cambios",
      cierra: "2026-12-14T14:00:00Z",
      cartera: [
        { ticker: "QCOM", nombre: "Qualcomm", peso: "20", sector: "Technology" },
        { ticker: "NVO", nombre: "Novo Nordisk", peso: "20", sector: "Healthcare" },
      ],
      proxima: [
        { ticker: "QCOM", nombre: "Qualcomm", peso: "20", sector: "Technology" },
        { ticker: "EXPE", nombre: "Expedia", peso: "20", sector: "Consumer Cyclical" },
      ],
      motivos: { NVO: "PER 26, máximo 25", EXPE: "PER 19, margen 16 %" },
    };
    expect(cambioRevisionDe(ventana)).toEqual({
      sale: { ticker: "NVO", nombre: "Novo Nordisk", motivo: "PER 26, máximo 25" },
      entra: { ticker: "EXPE", nombre: "Expedia", motivo: "PER 19, margen 16 %" },
    });
  });

  it("devuelve null cuando la cartera próxima es idéntica", () => {
    const ventana: VentanaApi = {
      estrategia_id: "j1",
      jornada_id: 7,
      fase: "cambios",
      cierra: "2026-12-14T14:00:00Z",
      cartera: [{ ticker: "QCOM", nombre: "Qualcomm", peso: "20", sector: "Technology" }],
      proxima: [{ ticker: "QCOM", nombre: "Qualcomm", peso: "20", sector: "Technology" }],
    };
    expect(cambioRevisionDe(ventana)).toBeNull();
  });
});

describe("extremosCartera", () => {
  it("devuelve la empresa que más sube y la que menos con nombre corto", () => {
    const res = extremosCartera(
      [
        { ticker: "QCOM", nombre: "Qualcomm", peso: "20" },
        { ticker: "NVO", nombre: "Novo Nordisk", peso: "20" },
        { ticker: "ADBE", nombre: "Adobe", peso: "20" },
      ],
      {
        empresas: {
          QCOM: { rentabilidad: 5.1 },
          NVO: { rentabilidad: -1.3 },
          ADBE: { rentabilidad: 0.8 },
        },
      },
    );
    expect(res?.mejor).toEqual({ ticker: "QCOM", nombre: "Qualcomm", rentabilidad: 5.1 });
    expect(res?.peor).toEqual({ ticker: "NVO", nombre: "Novo Nordisk", rentabilidad: -1.3 });
  });
});

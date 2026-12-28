import { describe, expect, it } from "vitest";
import type { MiembroLiga } from "@/lib/liga/api";
import {
  ordenJornada, ordenTabla, resultadoEnJornada, resumenPuesto, sinResultadoJornada,
} from "./ranking";

const escudo = { forma: "circulo" as const, dibujo: "liso" as const, color1: "#0B6E68", color2: null, iniciales: null };

function miembro(
  alias: string,
  opts: Partial<MiembroLiga> & { estNombre?: string | null } = {},
): MiembroLiga {
  const { estNombre = `Est ${alias}`, ...rest } = opts;
  return {
    alias,
    es_yo: false,
    unido: "2026-11-01T10:00:00Z",
    jornadas: 0,
    dif_sp: null,
    acumulado: null,
    movimiento: null,
    estrategia: estNombre === null ? null : { id: `${alias}-e`, nombre: estNombre, visibilidad: "publicada", escudo },
    rentabilidad_mes: null,
    diferencia_mes: null,
    serie_semana: [],
    serie_temporada: [],
    por_jornada: [],
    ...rest,
  };
}

describe("modelo de ranking por jornada de Privadas", () => {
  it("ordena una jornada cerrada usando por_jornada y la actual usando *_mes", () => {
    const marta = miembro("Marta", {
      rentabilidad_mes: 2.4,
      diferencia_mes: 0.8,
      por_jornada: [{ numero: 5, rentabilidad: "-1.2", diferencia: "-2.0" }],
    });
    const dani = miembro("Dani", {
      es_yo: true,
      rentabilidad_mes: 0.9,
      diferencia_mes: -0.7,
      por_jornada: [{ numero: 5, rentabilidad: "3.5", diferencia: "2.7" }],
    });

    expect(ordenJornada([marta, dani], 6, true).map((m) => m.alias)).toEqual(["Marta", "Dani"]);
    expect(ordenJornada([marta, dani], 5, false).map((m) => m.alias)).toEqual(["Dani", "Marta"]);
    expect(resultadoEnJornada(dani, 5, false)).toEqual({ rentabilidad: 3.5, diferencia: 2.7 });
  });

  it("calcula el puesto y margen en jornada actual y en jornada cerrada", () => {
    const marta = miembro("Marta", {
      rentabilidad_mes: 2.4,
      por_jornada: [{ numero: 5, rentabilidad: "1.0", diferencia: "0.2" }],
    });
    const yo = miembro("Yo", {
      es_yo: true,
      rentabilidad_mes: 0.9,
      por_jornada: [{ numero: 5, rentabilidad: "3.5", diferencia: "2.7" }],
    });

    const actual = ordenJornada([marta, yo], 6, true);
    const resActual = resumenPuesto(actual, [marta, yo], "semana", 6, true);
    expect(resActual).toEqual({
      participa: true, puesto: 2, total: 2, esLider: false, margen: 1.5, rival: "Est Marta",
    });

    const cerrada = ordenJornada([marta, yo], 5, false);
    const resCerrada = resumenPuesto(cerrada, [marta, yo], "semana", 5, false);
    expect(resCerrada).toEqual({
      participa: true, puesto: 1, total: 2, esLider: true, margen: 2.5, rival: "Est Marta",
    });
  });

  it("distingue entre no estaba, esperando cierre y sin estrategia en pendientes", () => {
    const compitio = miembro("Ana", {
      por_jornada: [{ numero: 4, rentabilidad: "1.0", diferencia: "0.5" }],
    });
    const nueva = miembro("Luis", { por_jornada: [] });
    const sinEst = miembro("Carmen", { estNombre: null });

    expect(sinResultadoJornada([compitio, nueva, sinEst], "semana", 6, true).map((p) => [p.miembro.alias, p.motivo]))
      .toEqual([["Ana", "no_estaba"], ["Luis", "esperando_cierre"], ["Carmen", "sin_estrategia"]]);

    expect(sinResultadoJornada([compitio, nueva, sinEst], "semana", 5, false).map((p) => [p.miembro.alias, p.motivo]))
      .toEqual([["Ana", "no_estaba"], ["Luis", "no_estaba"], ["Carmen", "sin_estrategia"]]);

    expect(sinResultadoJornada([compitio, nueva, sinEst], "tabla", 6, true).map((p) => [p.miembro.alias, p.motivo]))
      .toEqual([["Ana", "esperando_cierre"], ["Luis", "esperando_cierre"], ["Carmen", "sin_estrategia"]]);
  });

  it("ordena temporada por rentabilidad acumulada, luego dif_sp y luego alias", () => {
    const baseAcum = { desde: "2026-10-01", hasta: "2026-12-11", periodos: 4, incompleta: false };
    const a = miembro("Beto", { acumulado: { ...baseAcum, rentabilidad: 4.5, sp500: 3.3, diferencia_pp: 1.2 }, dif_sp: 1.2 });
    const b = miembro("Ana", { acumulado: { ...baseAcum, rentabilidad: 4.5, sp500: 3.3, diferencia_pp: 1.2 }, dif_sp: 1.2 });
    const c = miembro("Carlos", { acumulado: { ...baseAcum, rentabilidad: 6.0, sp500: 6.5, diferencia_pp: -0.5 }, dif_sp: -0.5 });
    const sinCierre = miembro("Eva", { estNombre: "Sin cierres" });
    expect(ordenTabla([a, b, c, sinCierre]).map((m) => m.alias)).toEqual(["Carlos", "Ana", "Beto"]);
    expect(sinResultadoJornada([a, b, c, sinCierre], "tabla", 6, true).map((p) => [p.miembro.alias, p.motivo]))
      .toEqual([["Eva", "esperando_cierre"]]);
  });
});

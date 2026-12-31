import { describe, expect, it } from "vitest";
import {
  PERIODOS,
  caidaMaxima,
  decimalesDeTicks,
  fechaBasePeriodo,
  indiceCercano,
  inicioVentana,
  inicios,
  observaciones,
  puntosDia,
  recorteCalendario,
  serieDeJornadas,
  ticksLimpios,
  ventana,
  type PuntoSerie,
} from "./grafica";

function serie(estrategia: number[], sp500: number[], jornadas?: (number | null)[]): PuntoSerie[] {
  return estrategia.map((e, i) => ({
    dia: `2026-10-${String(i + 1).padStart(2, "0")}`,
    estrategia: e,
    sp500: sp500[i],
    provisional: false,
    salto: false,
    ...(jornadas ? { jornada: jornadas[i] } : {}),
  }));
}

const jornada = (numero: number, base: string, fin: string, rentabilidad: number | null, sp500: number | null) =>
  ({ numero, jornada_total: 10, dia_base: base, dia_fin: fin, rentabilidad, sp500 });

describe("serieDeJornadas", () => {
  const cerradas = [
    jornada(2, "2026-12-11", "2026-12-18", 10, -10), jornada(1, "2026-12-04", "2026-12-11", 50, 100),
  ];
  const mercado = { desde: "2026-12-18", dia: "2026-12-22", consultado: null, en_vivo: true,
    rentabilidad: -20, sp500: 0, diferencia: -20, empresas: {} };

  it("parte de 0 y encadena los resultados por fecha", () => {
    const puntos = serieDeJornadas({ jornadas: cerradas, mercado: null });
    expect(puntos.map((p) => p.dia)).toEqual(["2026-12-04", "2026-12-11", "2026-12-18"]);
    expect(puntos.map((p) => Math.round(p.estrategia))).toEqual([0, 50, 65]);
    expect(puntos.map((p) => Math.round(p.sp500))).toEqual([0, 100, 80]);
  });

  it("añade la jornada en curso como provisional", () => {
    const ultimo = serieDeJornadas({ jornadas: [...cerradas, jornada(3, "2026-12-18", "2026-12-24", null, null)], mercado }).at(-1)!;
    expect(ultimo).toMatchObject({ dia: "2026-12-22", provisional: true });
    expect(Math.round(ultimo.estrategia)).toBe(32);
  });

  it("sin fechas o sin resultados no dibuja nada", () => {
    expect(serieDeJornadas({ jornadas: [{ numero: 1, jornada_total: 10, rentabilidad: 1, sp500: 1 }], mercado: null })).toEqual([]);
    expect(serieDeJornadas({ jornadas: [], mercado })).toEqual([]);
  });
});

const dias = (n: number) => Array.from({ length: n }, (_, i) => i * 0.5);

describe("ticksLimpios", () => {
  it("cubre el máximo: la línea nunca se sale de la gráfica", () => {
    const ticks = ticksLimpios(-0.3, 2.6);
    expect(ticks[0]).toBeLessThanOrEqual(-0.3);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(2.6);
    expect(ticks).toContain(0);
  });

  it("usa pasos redondos y equidistantes", () => {
    const ticks = ticksLimpios(-1.4, 3.6);
    const pasos = ticks.slice(1).map((t, i) => Math.round((t - ticks[i]) * 1e6) / 1e6);
    expect(new Set(pasos).size).toBe(1);
    expect([0.5, 1, 2]).toContain(pasos[0]);
  });

  it("cada marca se escribe exacta con los decimales del eje, en cualquier rango", () => {
    for (const [min, max] of [[-0.3, 2.6], [0, 0.4], [-0.9, 0.2], [-3, 10], [-12, 47], [1.1, 2.9]]) {
      const ticks = ticksLimpios(min, max);
      const d = decimalesDeTicks(ticks);
      for (const tick of ticks) {
        expect(Number(tick.toFixed(d))).toBeCloseTo(tick, 9);
      }
    }
  });

  it("incluye el 0 % aunque todo sea positivo o negativo", () => {
    expect(ticksLimpios(1, 3)).toContain(0);
    expect(ticksLimpios(-3, -1)).toContain(0);
  });

  it("no se rompe con una serie plana", () => {
    const ticks = ticksLimpios(0, 0);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    expect(ticks).toContain(0);
  });
});

describe("periodos y ventanas por calendario", () => {
  const fechas = (diasIso: string[]): PuntoSerie[] => diasIso.map((dia, i) => ({
    dia, estrategia: i * 1.5, sp500: i * 0.5, provisional: false, salto: false,
  }));

  it("son siempre los seis periodos en el mismo orden", () => {
    expect(PERIODOS).toEqual(["dia", "semana", "mes", "ano", "lustro", "total"]);
  });

  it("historia corta: si es más joven que el periodo, se muestra entera desde el primer día", () => {
    const s = fechas(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
    expect(inicioVentana(s, "mes")).toBe(0);
    expect(inicioVentana(s, "ano")).toBe(0);
    expect(recorteCalendario(s, "lustro")).toEqual(s);
    expect(ventana(s, "lustro")).toHaveLength(4);
  });

  it("usa el último cierre en la fecha base exacta", () => {
    const s = fechas(["2026-02-01", "2026-03-03", "2026-03-10"]);
    expect(fechaBasePeriodo("2026-03-10", "semana")).toBe("2026-03-03");
    expect(inicioVentana(s, "semana")).toBe(1);
    const v = ventana(s, "semana");
    expect(v.map((p) => p.dia)).toEqual(["2026-03-03", "2026-03-10"]);
    expect(v[0]!.estrategia).toBe(0);
  });

  it("si la fecha base cae en un día sin cierre usa el último cierre anterior", () => {
    const s = fechas(["2026-02-27", "2026-03-02", "2026-03-10"]);
    expect(fechaBasePeriodo("2026-03-10", "semana")).toBe("2026-03-03");
    expect(inicioVentana(s, "semana")).toBe(1);
    expect(recorteCalendario(s, "semana").map((p) => p.dia)).toEqual(["2026-03-02", "2026-03-10"]);
  });

  it("29 de febrero cae a 28 de febrero al restar año o lustro", () => {
    expect(fechaBasePeriodo("2024-02-29", "ano")).toBe("2023-02-28");
    expect(fechaBasePeriodo("2024-02-29", "lustro")).toBe("2019-02-28");
    expect(fechaBasePeriodo("2026-03-31", "mes")).toBe("2026-02-28");
    const s = fechas(["2023-02-27", "2023-02-28", "2024-02-29"]);
    expect(recorteCalendario(s, "ano").map((p) => p.dia)).toEqual(["2023-02-28", "2024-02-29"]);
  });

  it("rebasa a 0 % componiendo, no restando", () => {
    const s = serie([0, 10, 21], [0, 5, 10.25]);
    const v = ventana(s, "total");
    expect(v).toHaveLength(3);
    expect(v[0].estrategia).toBeCloseTo(0, 10);
    expect(v[1].estrategia).toBeCloseTo(10, 10);
    expect(v[2].estrategia).toBeCloseTo(21, 10);
    expect(v[2].sp500).toBeCloseTo(10.25, 10);
  });

  it("ventana conserva los marcadores y devuelve vacío si hay menos de dos puntos", () => {
    const s = serie([0, 2, 1], [0, 1, 1], [1, 1, 2]);
    const v = ventana(s, "total");
    expect(v.map((p) => p.jornada)).toEqual([1, 1, 2]);
    expect(ventana(serie([0], [0]), "total")).toEqual([]);
  });

  it("puntosDia convierte porcentajes y descarta desconocidos sin inventar ceros", () => {
    const puntos = puntosDia({
      d: ["2026-12-24", "2026-12-24", "2026-12-24"],
      t: ["09:30", "11:00", "16:00"],
      e: ["0", "1.2", ""],
      s: ["0", "0.4", "0.9"],
    });
    expect(puntos).toHaveLength(2);
    expect(puntos[0]!.hora).toBe("09:30");
    expect(puntos[1]!.estrategia).toBeCloseTo(1.2, 6);
  });
});

describe("caída máxima", () => {
  it("mide desde el último máximo", () => {
    const v = ventana(serie([0, 10, -10, 5], [0, 0, 0, 0]), "total");
    expect(caidaMaxima(v)).toBeCloseTo(0.9 / 1.1 - 1, 10);
  });

  it("es cero si la curva solo sube", () => {
    expect(caidaMaxima(ventana(serie([0, 1, 2], [0, 0, 0]), "total"))).toBe(0);
  });
});

describe("observaciones e inicios", () => {
  it("los saltos no cuentan como retorno diario", () => {
    const s = serie(dias(4), dias(4));
    s[2].salto = true;
    expect(observaciones(s)).toBe(2);
  });

  it("marca el primer día de cada jornada nueva, no el primero de la serie", () => {
    const s = serie(dias(5), dias(5), [1, 1, 2, 2, 3]);
    expect(inicios(s)).toEqual([{ indice: 2, jornada: 2 }, { indice: 4, jornada: 3 }]);
  });
});

describe("indiceCercano", () => {
  it("se queda dentro de la serie", () => {
    expect(indiceCercano(-50, 40, 270, 10)).toBe(0);
    expect(indiceCercano(999, 40, 270, 10)).toBe(9);
    expect(indiceCercano(170, 40, 270, 10)).toBe(4);
  });
});

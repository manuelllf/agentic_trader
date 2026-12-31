import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FilaJornadaPublica, JornadaDetalle, SignosJornada } from "@/lib/liga/api";
import enAppLiga from "@vennett/textos/messages/en/appLiga.json";
import esAppLiga from "@vennett/textos/messages/es/appLiga.json";
import { jornadasDeLaTarjeta, semanaVisible, totalDeLaProxima, VistaJornada } from "./VistaJornada";

vi.mock("@/lib/liga/ficha", () => ({ precargarFicha: vi.fn() }));

vi.mock("next-intl", async () => {
  const [common, league, appLiga] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/league.json"),
    import("@vennett/textos/messages/es/appLiga.json"),
  ]);
  const catalogo = { ...common.default, ...league.default, ...appLiga.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{(\w+)\}/g, (_, nombre: string) => String(values?.[nombre] ?? `{${nombre}}`));
  return { useTranslations: () => t, useLocale: () => "es" };
});

const fila = (id: string | null, dif: number | null, rentabilidad: number | null = 1.5,
  serie: number[] = []): FilaJornadaPublica => ({
  equipo: { id, nombre: `Estrategia ${id}`, casa: null, autor: "ana",
    escudo: { forma: "circulo", dibujo: "liso", color1: "#0B6E68", color2: null, iniciales: null } },
  rentabilidad, dif_sp: dif, serie,
});
const detalle = (filas: FilaJornadaPublica[]): JornadaDetalle => ({
  jornada: { id: 1, temporada_id: 1, numero: 1, dia_inicio: "2026-10-01", dia_fin: "2026-10-30",
    cierre_inscripcion: "2026-09-30T13:00:00Z", estado: "en_juego", sp_rentabilidad: 0.4 },
  total: filas.length, filas,
});
const html = (filas: FilaJornadaPublica[], miAlias: string | null = null) =>
  renderToStaticMarkup(<VistaJornada detalle={detalle(filas)} miAlias={miAlias} onAbrir={() => {}} />);

describe("VistaJornada", () => {
  it("numera las estrategias con cifra en el orden que llega, sin grupos", () => {
    const salida = html([fila("a", 1.5), fila("b", 0), fila("c", -1)]);
    expect(salida.indexOf("Estrategia a")).toBeLessThan(salida.indexOf("Estrategia b"));
    expect(salida.indexOf("Estrategia b")).toBeLessThan(salida.indexOf("Estrategia c"));
    expect(salida).not.toContain("Ganando la semana");
    expect(salida).not.toContain("Perdiendo");
  });

  it("cabecera con el S&P de la semana y píldora con la diferencia frente al S&P", () => {
    const salida = html([fila("a", 1.5)]);
    expect(salida).toContain("El S&amp;P lleva");
    expect(salida).toMatch(/\+0,4.%/);
    expect(salida).toContain("+1,5");
    expect(salida).toContain("+1,5 vs S&amp;P");
    expect(salida).toContain('class="lv-c-vs bien"');
  });

  it("dibuja la gráfica de la semana cuando hay al menos dos sesiones", () => {
    expect(html([fila("a", 1.5, 1.5, [0, 1, 1.5])])).toContain("<polyline");
    expect(html([fila("a", 1.5, 1.5, [])])).not.toContain("<polyline");
  });

  it("marca la estrategia propia", () => {
    expect(html([fila("a", 1)], "ana")).toContain('class="lv-fila tuya"');
    expect(html([fila("a", 1)], "otra")).not.toContain("tuya");
  });

  it("sin ninguna rentabilidad enseña el aviso y ninguna lista", () => {
    const salida = html([fila("a", null, null)]);
    expect(salida).toContain("La tabla se rellena con el primer cierre de bolsa.");
    expect(salida).not.toContain("lv-lista");
  });
});

describe("semanaVisible (la jornada formada no parece en curso)", () => {
  const cerrada9: JornadaDetalle = {
    jornada: { id: 9, temporada_id: 1, numero: 9, dia_inicio: "2026-12-21", dia_fin: "2026-12-25",
      cierre_inscripcion: "2026-12-20T13:00:00Z", estado: "cerrada", sp_rentabilidad: 1.1 },
    total: 0, filas: [],
  };
  const formada10: JornadaDetalle = {
    jornada: { id: 10, temporada_id: 1, numero: 10, dia_inicio: "2026-12-28", dia_fin: "2027-01-02",
      cierre_inscripcion: "2026-12-25T23:00:00Z", estado: "formada", sp_rentabilidad: 0 },
    total: 0, filas: [], en_vivo: false,
  };
  const portada = {
    en_juego: formada10.jornada, ultima_cerrada: cerrada9,
  } as Parameters<typeof semanaVisible>[0];

  it("el viernes tras el cierre (25-dic festivo) manda la última cerrada, no la formada", () => {
    // 2026-12-26T01:00Z = viernes 25-dic 20:00 en Nueva York.
    expect(semanaVisible(portada, formada10, new Date("2026-12-26T01:00:00Z"))).toBe(cerrada9);
  });

  it("el lunes antes de la apertura a las 9:30 de Nueva York tampoco; a las 9:30 sí", () => {
    expect(semanaVisible(portada, formada10, new Date("2026-12-28T14:00:00Z"))).toBe(cerrada9);
    expect(semanaVisible(portada, formada10, new Date("2026-12-28T14:30:00Z"))).toBe(formada10);
    expect(semanaVisible(portada, formada10, new Date("2026-12-28T15:00:00Z"))).toBe(formada10);
  });

  it("manda el día de Nueva York, no el del navegador (domingo noche allí, lunes en Madrid)", () => {
    // 2026-12-28T02:00Z = domingo 27-dic 21:00 en Nueva York.
    expect(semanaVisible(portada, formada10, new Date("2026-12-28T02:00:00Z"))).toBe(cerrada9);
  });

  it("sin jornada formada manda la última cerrada, y sin ninguna, nada", () => {
    const sinEnJuego = { en_juego: null, ultima_cerrada: cerrada9 } as Parameters<typeof semanaVisible>[0];
    expect(semanaVisible(sinEnJuego, undefined, new Date("2026-12-26T01:00:00Z"))).toBe(cerrada9);
    const sinNada = { en_juego: null, ultima_cerrada: null } as Parameters<typeof semanaVisible>[0];
    expect(semanaVisible(sinNada, undefined, new Date("2026-12-26T01:00:00Z"))).toBeNull();
  });

  it("sin ninguna cerrada manda la formada pendiente, no la siguiente programada", () => {
    const sinCerrada = {
      en_juego: formada10.jornada, ultima_cerrada: null,
    } as Parameters<typeof semanaVisible>[0];
    expect(semanaVisible(sinCerrada, formada10, new Date("2026-12-26T01:00:00Z"))).toBe(formada10);
    expect(semanaVisible(sinCerrada, undefined, new Date("2026-12-26T01:00:00Z"))).toBeUndefined();
  });

  it("la tarjeta no mezcla la pendiente de la temporada nueva con las cerradas de la anterior", () => {
    const recientes: SignosJornada[] = Array.from({ length: 9 }, (_, i) => ({
      id: 100 + i, numero: i + 2, signos: ["+"], ganan: 1, total: 1, sp: 1,
    }));
    const portada = {
      temporada: { id: 1, nombre: "Pretemporada", cuenta: false, estado: "cerrada", n_jornadas: 10, clave: null },
      en_juego: { id: 99, temporada_id: 2, numero: 1, dia_inicio: "2027-01-04", dia_fin: "2027-01-08",
        cierre_inscripcion: "2026-12-31T23:00:00Z", estado: "formada", sp_rentabilidad: null },
    } as Parameters<typeof jornadasDeLaTarjeta>[1];
    const detalleNueva: JornadaDetalle = {
      jornada: portada.en_juego!, total: 1,
      filas: [{ equipo: fila("a", 1).equipo, rentabilidad: 0, dif_sp: 0, serie: [0] }],
    };
    const tarjeta = jornadasDeLaTarjeta(recientes, portada, detalleNueva, new Date("2027-01-02T12:00:00Z"));
    expect(tarjeta.map((j) => j.numero)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(tarjeta.some((j) => j.id === 99)).toBe(false);
  });

  it("al empezar la primera de la nueva temporada la tarjeta cambia entera a la nueva", () => {
    const portada = {
      temporada: { id: 2, nombre: "Temporada 1", cuenta: true, estado: "en_juego", n_jornadas: 52, clave: null },
      en_juego: { id: 99, temporada_id: 2, numero: 1, dia_inicio: "2027-01-04", dia_fin: "2027-01-08",
        cierre_inscripcion: "2026-12-31T23:00:00Z", estado: "formada", sp_rentabilidad: null },
    } as Parameters<typeof jornadasDeLaTarjeta>[1];
    const detalleNueva: JornadaDetalle = {
      jornada: portada.en_juego!, total: 1,
      filas: [{ equipo: fila("a", 1).equipo, rentabilidad: 0, dif_sp: 0, serie: [0] }],
    };
    const tarjeta = jornadasDeLaTarjeta([], portada, detalleNueva, new Date("2027-01-04T15:00:00Z"));
    expect(tarjeta).toEqual([expect.objectContaining({ id: 99, numero: 1, enJuego: true, pendiente: false })]);
  });

  it("la pendiente de la misma temporada sí sale en la tarjeta", () => {
    const portada = {
      temporada: { id: 1, nombre: "Pretemporada", cuenta: false, estado: "en_juego", n_jornadas: 52, clave: null },
      en_juego: { id: 11, temporada_id: 1, numero: 11, dia_inicio: "2026-12-28", dia_fin: "2027-01-02",
        cierre_inscripcion: "2026-12-25T23:00:00Z", estado: "formada", sp_rentabilidad: null },
    } as Parameters<typeof jornadasDeLaTarjeta>[1];
    const detalle: JornadaDetalle = {
      jornada: portada.en_juego!, total: 1,
      filas: [{ equipo: fila("a", 1).equipo, rentabilidad: 0, dif_sp: 0, serie: [0] }],
    };
    const recientes: SignosJornada[] = [{ id: 10, numero: 10, signos: ["+"], ganan: 1, total: 1, sp: 1 }];
    const tarjeta = jornadasDeLaTarjeta(recientes, portada, detalle, new Date("2026-12-26T12:00:00Z"));
    expect(tarjeta.map((j) => j.numero)).toEqual([10, 11]);
    expect(tarjeta[1]).toEqual(expect.objectContaining({ pendiente: true }));
  });

  it("el total junto a la próxima sale de la temporada de la próxima, no de la visible", () => {
    const temp = (id: number, n_jornadas: number) => (
      { id, nombre: `T${id}`, cuenta: true, estado: "en_juego", n_jornadas, clave: null });
    expect(totalDeLaProxima({ temporada: temp(1, 10), temporada_proxima: temp(2, 52) })).toBe(52);
    expect(totalDeLaProxima({ temporada: temp(2, 52), temporada_proxima: null })).toBe(52);
    expect(totalDeLaProxima({ temporada: temp(1, 10) })).toBe(10);
    expect(totalDeLaProxima({ temporada: null, temporada_proxima: null })).toBeUndefined();
  });

  it("las plantillas del S&P llevan el mismo espacio duro que el resto de cifras, en es y en", () => {
    const claves = ["app_liga_semana_sp", "app_liga_jornadas_resumen_sp",
      "app_liga_privadas_cab_semana_sp", "app_liga_privadas_cab_semana_sin_jor_sp",
      "app_liga_privadas_jornada_sub_sp", "app_liga_temporada_sp"] as const;
    for (const clave of claves) {
      expect(enAppLiga[clave]).toContain("{sp}\u00A0%");
      expect(enAppLiga[clave]).not.toContain("{sp} %");
      expect(esAppLiga[clave]).toContain("{sp}\u00A0%");
      expect(esAppLiga[clave]).not.toContain("{sp} %");
    }
  });
});

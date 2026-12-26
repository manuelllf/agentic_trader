import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TarjetaJornadas, type VistaJornadaTarjeta } from "./TarjetaJornadas";

vi.mock("next-intl", async () => {
  const [common, league, appLiga] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/league.json"),
    import("@vennett/textos/messages/es/appLiga.json"),
  ]);
  const catalogo = { ...common.default, ...league.default, ...appLiga.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{\w+\}/g, (m) => String(values?.[m.slice(1, -1)] ?? m));
  return { useTranslations: () => t, useLocale: () => "es" };
});

const jornada = (parcial: Partial<VistaJornadaTarjeta>): VistaJornadaTarjeta => ({
  id: 10, numero: 10, enJuego: false, signos: Array(9).fill("0"), ganan: 0, total: 9, sp: 0,
  ...parcial,
});
const html = (jornadas: VistaJornadaTarjeta[]) =>
  renderToStaticMarkup(<TarjetaJornadas jornadas={jornadas} />);

describe("TarjetaJornadas", () => {
  it("una jornada formada que aún no empieza dice cuándo empieza, sin ganador ni marca verde", () => {
    const salida = html([jornada({ pendiente: true, diaInicio: "2026-12-28" })]);
    expect(salida).toContain("empieza el 28 de diciembre");
    expect(salida).not.toContain("en curso");
    expect(salida).not.toContain("le ganan por ahora");
    expect(salida).toContain("marca nula");
  });

  it("una jornada en curso sí dice en curso y quién va ganando", () => {
    const salida = html([jornada({ enJuego: true, ganan: 4, sp: 0.4, signos: ["+", "+", "+", "+", "0", "-", "-", "-", "0"] })]);
    expect(salida).toContain("en curso");
    expect(salida).toContain("le ganan por ahora");
    expect(salida).toContain("marca bien");
  });

  it("una cerrada con el S&P a cero no lleva marca verde", () => {
    const salida = html([jornada({ numero: 9, sp: 0 })]);
    expect(salida).toContain("cerrada");
    expect(salida).toContain("marca nula");
    expect(salida).not.toContain("marca bien");
  });
});

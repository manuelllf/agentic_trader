import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { porcentaje } from "@vennett/liga-dominio";
import { FilaEquipo } from "./FilaEquipo";
import { escudoCasa } from "./Escudo";

vi.mock("next-intl", async () => {
  const [common, strategies, league] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/strategies.json"),
    import("@vennett/textos/messages/es/league.json"),
  ]);
  const catalogo = { ...common.default, ...strategies.default, ...league.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{(\w+)\}/g, (_, nombre: string) => String(values?.[nombre] ?? `{${nombre}}`));
  return { useTranslations: () => t, useLocale: () => "es" };
});

const acumulado = { rentabilidad: 12.4, sp500: 8.3, diferencia_pp: 4.1, desde: "2026-01-02", hasta: "2026-07-30", periodos: 6, incompleta: false };
const base = { puesto: 1, nombre: "Alpha", escudo: escudoCasa("alpha"), etiqueta: "de la casa", vsIndice: 4.1,
  movimiento: 2, acumulado, abrible: false };
const html = (props: Record<string, unknown>) => renderToStaticMarkup(<FilaEquipo {...base} {...props} />);

describe("FilaEquipo", () => {
  it("muestra rentabilidad, diferencia frente al S&P y movimiento sin puntos", () => {
    const salida = html({});
    expect(salida).toContain("↑2");
    expect(salida).toContain(porcentaje(12.4, 1, "es"));
    expect(salida).not.toContain("pts");
  });

  it("marca la estrategia propia con la clase de fila financiera", () => {
    const salida = html({ tipo: "mia" });
    expect(salida).toContain('tr me financiero');
    expect(salida).not.toContain("pts");
  });
});

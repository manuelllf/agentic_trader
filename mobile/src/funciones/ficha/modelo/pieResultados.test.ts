import { describe, expect, it } from "vitest";
import { pieSerieSinDuplicar } from "./pieResultados";

describe("pieSerieSinDuplicar", () => {
  it("deja 'Dividendos incluidos.' una sola vez en español cuando coinciden pocas sesiones y efectivo", () => {
    const res = pieSerieSinDuplicar({
      textoPocas: "Con menos de 60 sesiones, volatilidad, Sharpe y Sortino son orientativos. Dividendos incluidos.",
      textoEfectivo: "Dividendos incluidos. Efectivo 25,0 %.",
      textoProvisional: null,
      textoIncompleta: null,
      metodologia: "fallback",
    });
    expect(res).toBe("Con menos de 60 sesiones, volatilidad, Sharpe y Sortino son orientativos. Dividendos incluidos. Efectivo 25,0 %.");
    expect(res.match(/Dividendos incluidos\./g) ?? []).toHaveLength(1);
  });

  it("deja 'Dividends included.' una sola vez en inglés y lo conserva si no hay efectivo", () => {
    const conEfectivo = pieSerieSinDuplicar({
      textoPocas: "With fewer than 60 sessions, volatility, Sharpe and Sortino are indicative. Dividends included.",
      textoEfectivo: "Dividends included. Cash 12.5 %.",
      textoProvisional: null,
      textoIncompleta: null,
      metodologia: "fallback",
    });
    expect(conEfectivo.match(/Dividends included\./g) ?? []).toHaveLength(1);

    const sinEfectivo = pieSerieSinDuplicar({
      textoPocas: "With fewer than 60 sessions, volatility, Sharpe and Sortino are indicative. Dividends included.",
      textoEfectivo: null,
      textoProvisional: null,
      textoIncompleta: null,
      metodologia: "fallback",
    });
    expect(sinEfectivo.match(/Dividends included\./g) ?? []).toHaveLength(1);
  });
});

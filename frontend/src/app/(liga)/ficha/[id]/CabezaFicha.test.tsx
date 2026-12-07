// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ficha, JornadaFicha } from "@/lib/liga/api";
import { CabezaFicha } from "./CabezaFicha";

vi.mock("next-intl", async (importOriginal) => {
  const real = await importOriginal<typeof import("next-intl")>();
  const [estrategias, appFicha] = await Promise.all([
    import("@vennett/textos/messages/es/strategies.json"),
    import("@vennett/textos/messages/es/appFicha.json"),
  ]);
  const catalogo = { ...estrategias.default, ...appFicha.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{(\w+)\}/g, (_, nombre: string) => String(values?.[nombre] ?? `{${nombre}}`));
  return { ...real, useTranslations: () => t, useLocale: () => "es" };
});
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let div: HTMLDivElement;
beforeEach(() => { div = document.createElement("div"); document.body.appendChild(div); root = createRoot(div); });
afterEach(() => { act(() => root.unmount()); div.remove(); });

const jornada = (numero: number, rentabilidad: number | null, sp500: number | null): JornadaFicha =>
  ({ numero, jornada_total: 12, rentabilidad, puntos: null, sp500 });
const base = {
  id: "e1", nombre: "Dividendo", escudo: { forma: "escudo", dibujo: "liso", color1: "#0B6E68" }, casa: null, autor: "ana",
  estado: "jugando", visibilidad: "publicada", es_dueno: false, jornadas: [], receta: null, posiciones: [],
} as unknown as Ficha;
const mercado = (rentabilidad: number | null, sp500: number | null, diferencia: number | null, en_vivo = true) =>
  ({ desde: "", dia: "", consultado: null, en_vivo, rentabilidad, sp500, diferencia, empresas: {} });

function pintar(cambios: Partial<Ficha>) {
  act(() => root.render(<CabezaFicha ficha={{ ...base, ...cambios }} />));
}
const sub = () => div.querySelector(".fi-cabeza p")?.textContent;
const dif = () => div.querySelector(".fi-cifra-dif");

describe("CabezaFicha", () => {
  it("el subtítulo depende de casa, dueño y autor", () => {
    pintar({ casa: "alpha" });
    expect(sub()).toBe("De la casa");
    pintar({ casa: null, es_dueno: true });
    expect(sub()).toBe("La tuya");
    pintar({ es_dueno: false });
    expect(sub()).toBe("De ana");
    pintar({ autor: null });
    expect(sub()).toBe("Estrategia retirada");
  });

  it("la semana en curso enseña la cifra horizontal y pinta de bien la ventaja sobre el S&P", () => {
    pintar({ jornadas: [jornada(2, 1, 0.5), jornada(3, null, null)], mercado: mercado(2.5, 1, 1.5) });
    expect(div.querySelector(".fi-cifra b")?.textContent).toBe("+2,5\u00A0%");
    expect(div.querySelector(".fi-cifra-sub")?.textContent).toBe("esta semana");
    expect(dif()?.className).toContain("bien-t");
    expect(dif()?.textContent).toBe("+1,5 frente al S&P");
  });

  it("detrás del S&P sale mal-t y dentro de la banda igual-t", () => {
    pintar({ jornadas: [jornada(1, null, null)], mercado: mercado(0, 1, -1) });
    expect(dif()?.className).toContain("mal-t");
    pintar({ jornadas: [jornada(1, null, null)], mercado: mercado(1.1, 1, 0.1) });
    expect(dif()?.className).toContain("igual-t");
  });

  it("sin diferencia en el mercado la calcula con el S&P", () => {
    pintar({ jornadas: [jornada(1, null, null)], mercado: mercado(3, 1, null) });
    expect(dif()?.textContent).toBe("+2,0 frente al S&P");
  });

  it("sin mercado cae a la última jornada cerrada con rentabilidad", () => {
    pintar({ jornadas: [jornada(1, 4, 1), jornada(2, -2, 1), jornada(3, null, null)] });
    expect(div.querySelector(".fi-cifra-sub")?.textContent).toBe("semana cerrada");
    expect(div.querySelector(".fi-cifra b")?.textContent).toBe("−2,0\u00A0%");
    expect(dif()?.className).toContain("mal-t");
    expect(dif()?.textContent).toBe("−3,0 frente al S&P");
  });

  it("sin S&P no pinta la línea de comparación", () => {
    pintar({ jornadas: [jornada(1, 4, null)] });
    expect(div.querySelector(".fi-cifra b")).not.toBeNull();
    expect(dif()).toBeNull();
  });

  it("sin cifras enseña la frase de cartera que entraría hoy o el próximo lunes", () => {
    pintar({ estado: "borrador", jornadas: [jornada(1, null, null)] });
    expect(div.querySelector(".fi-cifra")).toBeNull();
    expect(div.querySelector(".fi-frase")?.textContent).toBe("Esta es la cartera que entraría hoy.");
    pintar({ estado: "apuntada", jornadas: [] });
    expect(div.querySelector(".fi-frase")?.textContent).toBe("Empieza a contar el próximo lunes. Esta es la cartera que entraría hoy.");
  });
});

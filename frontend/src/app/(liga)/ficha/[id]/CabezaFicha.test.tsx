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
  ({ numero, jornada_total: 12, rentabilidad, sp500 });
const base = {
  id: "e1", nombre: "Dividendo", escudo: { forma: "escudo", dibujo: "liso", color1: "#0B6E68" }, casa: null, autor: "ana",
  estado: "jugando", visibilidad: "publicada", es_dueno: false, jornadas: [], receta: null, posiciones: [],
} as unknown as Ficha;
const mercado = (rentabilidad: number | null, sp500: number | null, diferencia: number | null, en_vivo = true) =>
  ({ desde: "", dia: "", consultado: null, en_vivo, rentabilidad, sp500, diferencia, empresas: {} });

function pintar(cambios: Partial<Ficha>, cifra: { dif: number; propio: number; sp: number } | null = null) {
  act(() => root.render(<CabezaFicha ficha={{ ...base, ...cambios }} cifra={cifra} />));
}
const sub = () => div.querySelector(".fi-autor")?.textContent;
const flecha = () => div.querySelector(".fi-flecha");
const leyenda = () => div.querySelector(".fi-leyenda")?.textContent.replace(/\s+/g, " ").trim();

describe("CabezaFicha", () => {
  it("el subtítulo depende de casa, dueño y autor", () => {
    pintar({ casa: "alpha" });
    expect(sub()).toBeUndefined();
    pintar({ casa: null, es_dueno: true });
    expect(sub()).toBeUndefined();
    pintar({ es_dueno: false });
    expect(sub()).toBe("De ana");
    pintar({ autor: null });
    expect(sub()).toBe("Estrategia retirada");
  });

  it("la cifra protagonista es la diferencia del periodo, con su leyenda de una línea", () => {
    pintar({ mercado: mercado(2.5, 1, 1.5) }, { dif: 1.5, propio: 2.5, sp: 1 });
    expect(div.querySelector(".fi-cif-int")?.textContent).toBe("+1");
    expect(div.querySelector(".fi-cif-dec")?.textContent).toBe(",5");
    expect(div.querySelector(".fi-cif-unidad")?.textContent).toBe("puntos");
    expect(flecha()?.className).toContain("bien-t");
    expect(flecha()?.textContent).toContain("frente al S&P 500");
    expect(leyenda()).toBe("Dividendo+2,5 %S&P 500+1,0 %");
  });

  it("detrás del S&P sale mal-t y dentro de la banda igual-t", () => {
    pintar({}, { dif: -1, propio: 0, sp: 1 });
    expect(flecha()?.className).toContain("mal-t");
    pintar({}, { dif: 0.1, propio: 1.1, sp: 1 });
    expect(flecha()?.className).toContain("igual-t");
  });

  it("sin cifra de periodo cae a la última jornada cerrada con rentabilidad", () => {
    pintar({ jornadas: [jornada(1, 4, 1), jornada(2, -2, 1), jornada(3, null, null)] });
    expect(div.querySelector(".fi-cif-int")?.textContent).toBe("−3");
    expect(flecha()?.className).toContain("mal-t");
    expect(leyenda()).toBe("Dividendo−2,0 %S&P 500+1,0 %");
  });

  it("sin S&P no hay diferencia que pintar y sale la frase", () => {
    pintar({ jornadas: [jornada(1, 4, null)] });
    expect(div.querySelector(".fi-cifra")).toBeNull();
    expect(div.querySelector(".fi-frase")).not.toBeNull();
  });

  it("sin cifras enseña la frase de cartera que entraría hoy o el próximo lunes", () => {
    pintar({ estado: "borrador", jornadas: [jornada(1, null, null)] });
    expect(div.querySelector(".fi-cifra")).toBeNull(); // sin figura
    expect(div.querySelector(".fi-frase")?.textContent).toBe("Esta es la cartera que entraría hoy.");
    pintar({ estado: "apuntada", jornadas: [] });
    expect(div.querySelector(".fi-frase")?.textContent).toBe("Empieza a contar el próximo lunes. Esta es la cartera que entraría hoy.");
  });
});

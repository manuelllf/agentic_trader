// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AportesFicha as Aportes } from "@/lib/liga/api";
import { AportesFicha, filasVisibles } from "./AportesFicha";

vi.mock("next-intl", async (importOriginal) => {
  const original = await importOriginal<typeof import("next-intl")>();
  const appFicha = await import("@vennett/textos/messages/es/appFicha.json");
  const t = original.createTranslator({ locale: "es", messages: { ...appFicha.default } });
  return { ...original, useTranslations: () => t, useLocale: () => "es" };
});
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | undefined;
let host: HTMLDivElement | undefined;
function montar(aportes: Aportes | null, nombres: Record<string, string> = {}) {
  host = document.createElement("div");
  document.body.append(host);
  raiz = createRoot(host);
  act(() => raiz!.render(<AportesFicha aportes={aportes} nombres={nombres} />));
  return host;
}
afterEach(() => {
  if (raiz) act(() => raiz!.unmount());
  host?.remove();
  raiz = undefined;
  host = undefined;
});

const fila = (ticker: string, aporte: number) => ({ ticker, peso: 14.3, rentabilidad: aporte * 7, aporte });
const base = (filas: Aportes["filas"], oficial = true): Aportes => ({
  numero: 8, total: 10, oficial, dia: "2026-12-11", rentabilidad: filas.reduce((a, f) => a + f.aporte, 0), filas,
});
const siete = [fila("A", 0.82), fila("B", 0.59), fila("C", 0.46), fila("D", 0.1), fila("E", -0.05), fila("F", -0.16), fila("G", -0.51)];

describe("filasVisibles", () => {
  it("con cinco o menos las enseña todas", () => {
    expect(filasVisibles([1, 2, 3, 4, 5], false)).toEqual([1, 2, 3, 4, 5]);
  });
  it("con más, las tres que más suman y las dos que más restan", () => {
    expect(filasVisibles([1, 2, 3, 4, 5, 6, 7], false)).toEqual([1, 2, 3, 6, 7]);
    expect(filasVisibles([1, 2, 3, 4, 5, 6, 7], true)).toHaveLength(7);
  });
});

describe("AportesFicha", () => {
  it("no pinta nada sin aportes", () => {
    expect(montar(null).textContent).toBe("");
    expect(montar(base([])).textContent).toBe("");
  });

  it("jornada cerrada: título, aportes con signo, suma y desplegable", () => {
    const el = montar(base(siete), { A: "ExxonMobil" });
    expect(el.querySelector("h2")?.textContent).toBe("Qué movió el resultado");
    expect(el.textContent).toContain("Lo que cada empresa sumó o restó en la jornada 8, en puntos.");
    const filas = el.querySelectorAll("li");
    expect(filas).toHaveLength(5);
    expect(filas[0].textContent).toContain("ExxonMobil");
    expect(filas[0].textContent).toContain("+0,82");
    expect(filas[4].textContent).toContain("−0,51");
    expect(el.textContent).toContain("Suma de las 7 empresas");
    expect(el.textContent).not.toContain("Provisional");
    const ver = el.querySelector<HTMLButtonElement>(".fi-aportes-ver")!;
    expect(ver.textContent).toBe("Ver las 7 empresas");
    act(() => ver.click());
    expect(el.querySelectorAll("li")).toHaveLength(7);
    expect(ver.textContent).toBe("Ver menos");
  });

  it("jornada en curso: título propio y aviso de provisional; con pocas no hay desplegable", () => {
    const el = montar(base([fila("A", 0.3), fila("B", -0.1)], false));
    expect(el.querySelector("h2")?.textContent).toBe("Qué mueve el resultado ahora");
    expect(el.textContent).toContain("Provisional");
    expect(el.querySelector(".fi-aportes-ver")).toBeNull();
  });
});

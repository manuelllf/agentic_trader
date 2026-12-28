// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", async (importOriginal) => {
  const strategies = (await import("@vennett/textos/messages/es/strategies.json")).default as Record<string, string>;
  const appFicha = (await import("@vennett/textos/messages/es/appFicha.json")).default as Record<string, string>;
  const catalogo = { ...strategies, ...appFicha };
  const poner = (texto: string, valores?: Record<string, string | number>) =>
    texto.replace(/\{(\w+)\}/g, (_, nombre: string) => String(valores?.[nombre] ?? `{${nombre}}`));
  const t = Object.assign(
    (clave: string, valores?: Record<string, string | number>) => poner(catalogo[clave] ?? clave, valores),
    {
      rich: (clave: string, trozos?: Record<string, unknown>) => {
        const valores: Record<string, string | number> = {};
        for (const [nombre, valor] of Object.entries(trozos ?? {})) {
          if (typeof valor === "string" || typeof valor === "number") valores[nombre] = valor;
        }
        const texto = (catalogo[clave] ?? clave).replace(/<(\w+)>(.*?)<\/\1>/g, (_todo, _etiqueta: string, dentro: string) =>
          poner(dentro, valores));
        return poner(texto, valores);
      },
    },
  );
  return {
    ...(await importOriginal<object>()),
    useTranslations: () => t,
  };
});

import { GraficaRendimiento, SelectorPeriodos } from "./GraficaRendimiento";
import type { RendimientoFicha } from "@/lib/liga/api";

vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });

type Punto = RendimientoFicha["serie"][number];
const punto = (dia: string, estrategia: number, sp500: number): Punto =>
  ({ dia, estrategia, sp500, provisional: false, salto: false, jornada: 1 });

let raiz: Root;
let caja: HTMLDivElement;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});

afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
});

describe("SelectorPeriodos", () => {
  it("pinta los seis periodos en una sola fila con aria-pressed y nombre completo", () => {
    const onElegir = vi.fn();
    act(() => {
      raiz.render(<SelectorPeriodos valor="mes" onElegir={onElegir} />);
    });
    expect(caja.querySelector('[role="tablist"]')).toBeNull();
    expect(caja.querySelector('[role="tab"]')).toBeNull();
    const grupo = caja.querySelector('[role="group"]');
    expect(grupo?.getAttribute("aria-label")).toBe("Periodo");
    const botones = [...caja.querySelectorAll<HTMLButtonElement>("button")];
    expect(botones.map((b) => b.textContent)).toEqual(["1D", "1S", "1M", "1A", "5A", "TODO"]);
    expect(botones.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "true", "false", "false", "false"]);
    expect(botones[4]!.getAttribute("aria-label")).toBe("5A, últimos cinco años");
    expect(botones[4]!.getAttribute("aria-label")).toContain("5A");
    expect(caja.querySelector(".fi-periodo-pill")?.getAttribute("style")).toContain("--i: 2");
    act(() => botones[4]!.click());
    expect(onElegir).toHaveBeenCalledWith("lustro");
  });
});

describe("GraficaRendimiento", () => {
  it("sin puntero no hay lectura permanente; al arrastrar se lee fecha, ambas rentabilidades y diferencia por defecto", () => {
    act(() => {
      raiz.render(
        <GraficaRendimiento
          serie={[punto("2026-12-15", 0, 0), punto("2026-12-16", 2, 1), punto("2026-12-17", 3, 1)]}
          locale="es"
        />,
      );
    });
    expect(caja.querySelector(".fi-graf-lectura")).toBeNull();

    const svg = caja.querySelector("svg") as SVGSVGElement;
    svg.getBoundingClientRect = () => ({
      left: 0, top: 0, right: 320, bottom: 176, width: 320, height: 176, x: 0, y: 0, toJSON: () => ({}),
    }) as DOMRect;
    act(() => {
      svg.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 160 }));
    });
    const lectura = caja.querySelector(".fi-graf-lectura")!;
    expect(lectura).not.toBeNull();
    expect(lectura.textContent).toContain("16 dic");
    expect(lectura.textContent).toContain("+2,0");
    expect(lectura.textContent).toContain("diferencia");

    act(() => {
      svg.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 310, buttons: 1 }));
    });
    expect(caja.querySelector(".fi-graf-lectura")?.textContent).toContain("17 dic");
    expect(caja.querySelector(".fi-graf-lectura")?.textContent).toContain("+3,0");

    act(() => {
      svg.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 310 }));
    });
    expect(caja.querySelector(".fi-graf-lectura")).toBeNull();
  });

  // La ventana rebasa al primer punto: con todos iguales el único valor real es el 0 de la ventana.
  it("con la serie plana el chip dice solo el valor real, sin inventar máximo ni mínimo", () => {
    act(() => {
      raiz.render(
        <GraficaRendimiento
          serie={[punto("2026-12-15", 3, 3), punto("2026-12-16", 3, 3), punto("2026-12-17", 3, 3)]}
          locale="es"
        />,
      );
    });
    const chips = [...caja.querySelectorAll(".fi-graf-pastilla")];
    expect(chips).toHaveLength(1);
    expect(chips[0]!.textContent).toContain("0,0");
    expect(caja.textContent).not.toContain("1,0");
    expect(caja.textContent).not.toContain("-1");
  });
});

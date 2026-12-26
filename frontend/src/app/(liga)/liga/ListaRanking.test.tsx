// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListaRanking, type FilaRanking } from "./ListaRanking";

vi.mock("next-intl", async () => {
  const [common, league, strategies] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/league.json"),
    import("@vennett/textos/messages/es/strategies.json"),
  ]);
  const catalogo = { ...common.default, ...league.default, ...strategies.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{(\w+)\}/g, (_, nombre: string) => String(values?.[nombre] ?? `{${nombre}}`));
  return { useTranslations: () => t, useLocale: () => "es" };
});

const escudo = { forma: "circulo" as const, dibujo: "liso" as const, color1: "#0B6E68", color2: null, iniciales: null };
const fila = (clave: string, nombre: string, vs: number, rentabilidad: number, puesto = 1): FilaRanking => ({
  clave, puesto, nombre, sub: "Comunidad", escudo, serie: [0, 1, rentabilidad], vs, rentabilidad,
  onAbrir: () => {},
});
const modos = {
  vs: "vs S&P", rent: "Rentabilidad",
};

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const pintar = (entradas: Parameters<typeof ListaRanking>[0]["entradas"], modosVisibles: ("vs" | "rent")[]) => {
  act(() => {
    root.render(<ListaRanking cabecera="Temporada" modos={modosVisibles} etiquetas={modos} entradas={entradas} />);
  });
};
const pildoras = () => Array.from(container.querySelectorAll<HTMLButtonElement>("button.lv-pildora"));
const cabecera = () => container.querySelector(".lv-lista-cab b")?.textContent;

describe("ListaRanking", () => {
  it("la píldora cambia el dato de toda la lista a la vez y la cabecera dice cuál es", () => {
    pintar([fila("a", "Alpha", 2.1, 6.2), fila("b", "Lambda", -0.6, 2.9)], ["vs", "rent"]);
    expect(pildoras().map((b) => b.textContent)).toEqual(["+2,1", "−0,6"]);
    expect(cabecera()).toBe("vs S&P");

    act(() => pildoras()[0].click());

    const rentabilidades = pildoras().map((b) => b.textContent ?? "");
    expect(rentabilidades[0]).toMatch(/^\+6,2\s%$/);
    expect(rentabilidades[1]).toMatch(/^\+2,9\s%$/);
    expect(cabecera()).toBe("Rentabilidad");

    act(() => pildoras()[0].click());
    expect(pildoras()[0].textContent).toBe("+2,1");
  });

  it("el color sigue el resultado: verde si gana, rojo si pierde, neutro dentro de la banda", () => {
    pintar([
      fila("g", "Gana", 0.3, 1),
      fila("e", "Empata", 0.2, 1),
      fila("p", "Pierde", -0.3, 1),
    ], ["vs"]);
    expect(pildoras().map((b) => b.className)).toEqual(["lv-pildora bien", "lv-pildora", "lv-pildora mal"]);
  });

  it("al reordenar, las filas comunes se desplazan y las que salen quedan como fantasma que se desvanece", async () => {
    // Rectángulos controlados por clave: jsdom no mide la pantalla real.
    const tops = new Map<string, number>([["a", 0], ["b", 60], ["c", 120]]);
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = tops.get((this as HTMLElement).dataset?.clave ?? "") ?? 0;
      return { top, bottom: top + 60, left: 0, right: 300, width: 300, height: 60, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    try {
      pintar([fila("a", "Alpha", 2, 6), fila("b", "Beta", 1, 3), fila("c", "Gamma", 0, 1)], ["vs", "rent"]);
      // Nueva medición tras el reorden: b sube a 0, a baja a 60 y c sale de la lista.
      tops.set("a", 60); tops.set("b", 0); tops.delete("c");
      pintar([fila("b", "Beta", 1, 3), fila("a", "Alpha", 2, 6)], ["vs", "rent"]);
      const porClave = (clave: string) =>
        container.querySelector<HTMLElement>(`li[data-clave="${clave}"]`);
      // b estaba a 60 y ahora a 0: nace desplazada 60 hacia abajo y luego vuela a su sitio.
      expect(porClave("b")?.style.transform).toContain("translateY(60px)");
      expect(porClave("a")?.style.transform).toContain("translateY(-60px)");
      // La fila que sale sigue un instante como fantasma sin foco ni clic.
      const fantasma = container.querySelector('[aria-hidden="true"][data-saliente="c"]');
      expect(fantasma?.textContent).toContain("Gamma");
      await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
      expect(container.querySelector('[data-saliente="c"]')).toBeNull();
      // Ciclar el dato (píldora) no reordena ni desplaza nada.
      act(() => pildoras()[0].click());
      expect([...container.querySelectorAll<HTMLElement>("li[data-clave]")]
        .every((li) => li.style.transform === "")).toBe(true);
    } finally {
      rect.mockRestore();
    }
  });

  it("con movimiento reducido no hay desplazamiento ni fantasmas", () => {
    const original = window.matchMedia;
    window.matchMedia = (q: string) => ({ matches: q.includes("prefers-reduced-motion"), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null } as MediaQueryList);
    const tops = new Map<string, number>([["a", 0], ["b", 60]]);
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = tops.get((this as HTMLElement).dataset?.clave ?? "") ?? 0;
      return { top, bottom: top + 60, left: 0, right: 300, width: 300, height: 60, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    try {
      pintar([fila("a", "Alpha", 2, 6), fila("b", "Beta", 1, 3)], ["vs"]);
      tops.set("a", 60); tops.set("b", 0);
      pintar([fila("b", "Beta", 1, 3), fila("a", "Alpha", 2, 6)], ["vs"]);
      expect([...container.querySelectorAll<HTMLElement>("li[data-clave]")]
        .every((li) => li.style.transform === "")).toBe(true);
      expect(container.querySelector("[data-saliente]")).toBeNull();
    } finally {
      rect.mockRestore();
      window.matchMedia = original;
    }
  });

  it("los huecos entre filas se pintan como texto y no como botones", () => {
    pintar([fila("a", "Alpha", 2.1, 6.2), { hueco: "y 103 más" }], ["vs", "rent"]);
    expect(container.querySelector("li.lv-hueco")?.textContent).toBe("y 103 más");
    expect(pildoras()).toHaveLength(1);
  });

  it("con todo a cero no hay primero dorado, y con un único máximo positivo sí", () => {
    pintar([fila("a", "Alpha", 0, 0, 1), fila("b", "Beta", 0, 0, 2)], ["rent"]);
    expect(container.querySelector(".lv-pos.primero")).toBeNull();

    pintar([fila("a", "Alpha", 1, 2, 1), fila("b", "Beta", 0, 1, 2)], ["rent"]);
    expect(container.querySelector(".lv-pos.primero")?.textContent).toBe("1");

    pintar([fila("a", "Alpha", 1, 2, 1), fila("b", "Beta", 1, 2, 2)], ["rent"]);
    expect(container.querySelector(".lv-pos.primero")).toBeNull();
  });
});

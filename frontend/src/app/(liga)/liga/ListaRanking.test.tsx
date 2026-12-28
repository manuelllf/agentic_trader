// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListaRanking, type FilaRanking } from "./ListaRanking";

vi.mock("next-intl", async () => {
  const [common, league, strategies, appLiga] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/league.json"),
    import("@vennett/textos/messages/es/strategies.json"), import("@vennett/textos/messages/es/appLiga.json"),
  ]);
  const catalogo = { ...common.default, ...league.default, ...strategies.default, ...appLiga.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{(\w+)\}/g, (_, nombre: string) => String(values?.[nombre] ?? `{${nombre}}`));
  return { useTranslations: () => t, useLocale: () => "es" };
});

const escudo = { forma: "circulo" as const, dibujo: "liso" as const, color1: "#0B6E68", color2: null, iniciales: null };
const fila = (clave: string, nombre: string, vs: number, rentabilidad: number, puesto = 1): FilaRanking => ({
  clave, puesto, nombre, sub: "Comunidad", escudo, serie: [0, 1, rentabilidad], vs, rentabilidad,
  onAbrir: () => {},
});

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  // Sin escritorio en jsdom: la mini se pinta en su caja de móvil.
  window.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null } as MediaQueryList);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const pintar = (entradas: Parameters<typeof ListaRanking>[0]["entradas"], spBar?: number | null, planaSinSerie = false) => {
  act(() => {
    root.render(<ListaRanking cabecera="Temporada" entradas={entradas} spBar={spBar} planaSinSerie={planaSinSerie} />);
  });
};
const rents = () => [...container.querySelectorAll(".lv-c-rent")].map((s) => s.textContent ?? "");
const difs = () => [...container.querySelectorAll(".lv-c-vs")];

describe("ListaRanking", () => {
  it("las dos cifras se ven siempre, sin píldora ni cabecera visible", () => {
    pintar([fila("a", "Alpha", 2.1, 6.2), fila("b", "Lambda", -0.6, 2.9)]);
    expect(rents()[0]).toMatch(/^\+6,2\s%$/);
    expect(rents()[1]).toMatch(/^\+2,9\s%$/);
    expect(difs().map((s) => s.textContent)).toEqual(["+2,1 vs S&P", "−0,6 vs S&P"]);
    expect(container.querySelector("button.lv-pildora")).toBeNull();
    expect(container.querySelector(".lv-cab-ciclo")).toBeNull();
    expect(container.querySelector("p.sr-only")?.textContent).toBe("Temporada");
  });

  it("el color sigue el resultado: verde si gana, rojo si pierde, neutro dentro de la banda", () => {
    pintar([
      fila("g", "Gana", 0.3, 1),
      fila("e", "Empata", 0.2, 1),
      fila("p", "Pierde", -0.3, 1),
    ]);
    expect(difs().map((s) => s.className)).toEqual(["lv-c-vs bien", "lv-c-vs", "lv-c-vs mal"]);
  });

  it("al reordenar, las filas comunes se desplazan y las que salen quedan como fantasma que se desvanece", async () => {
    // Rectángulos controlados por clave: jsdom no mide la pantalla real.
    const tops = new Map<string, number>([["a", 0], ["b", 60], ["c", 120]]);
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = tops.get((this as HTMLElement).dataset?.clave ?? "") ?? 0;
      return { top, bottom: top + 60, left: 0, right: 300, width: 300, height: 60, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    try {
      pintar([fila("a", "Alpha", 2, 6), fila("b", "Beta", 1, 3), fila("c", "Gamma", 0, 1)]);
      // Nueva medición tras el reorden: b sube a 0, a baja a 60 y c sale de la lista.
      tops.set("a", 60); tops.set("b", 0); tops.delete("c");
      pintar([fila("b", "Beta", 1, 3), fila("a", "Alpha", 2, 6)]);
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
      pintar([fila("a", "Alpha", 2, 6), fila("b", "Beta", 1, 3)]);
      tops.set("a", 60); tops.set("b", 0);
      pintar([fila("b", "Beta", 1, 3), fila("a", "Alpha", 2, 6)]);
      expect([...container.querySelectorAll<HTMLElement>("li[data-clave]")]
        .every((li) => li.style.transform === "")).toBe(true);
      expect(container.querySelector("[data-saliente]")).toBeNull();
    } finally {
      rect.mockRestore();
      window.matchMedia = original;
    }
  });

  it("los huecos entre filas se pintan como texto y no como botones", () => {
    pintar([fila("a", "Alpha", 2.1, 6.2), { hueco: "y 103 más" }]);
    expect(container.querySelector("li.lv-hueco")?.textContent).toBe("y 103 más");
    expect(container.querySelectorAll(".lv-cifras")).toHaveLength(1);
  });

  it("con todo a cero no hay primero dorado, y con un único máximo positivo sí", () => {
    pintar([fila("a", "Alpha", 0, 0, 1), fila("b", "Beta", 0, 0, 2)]);
    expect(container.querySelector(".lv-pos.primero")).toBeNull();

    pintar([fila("a", "Alpha", 1, 2, 1), fila("b", "Beta", 0, 1, 2)]);
    expect(container.querySelector(".lv-pos.primero")?.textContent).toBe("1");

    pintar([fila("a", "Alpha", 1, 2, 1), fila("b", "Beta", 1, 2, 2)]);
    expect(container.querySelector(".lv-pos.primero")).toBeNull();
  });

  it("la línea del S&P se intercala en su puesto entre las filas", () => {
    pintar([fila("a", "Alpha", 2.0, 3.7, 1), fila("b", "Beta", 1.5, 3.2, 2), fila("c", "Gamma", -0.7, 1.0, 3)], 1.8);
    const lis = [...container.querySelectorAll(".lv-lista > li")];
    expect(lis.map((li) => li.className)).toEqual(["lv-fila", "lv-fila", "lv-fila-sp", "lv-fila"]);
    expect(container.querySelector(".lv-fila-sp")?.textContent).toContain("S&P 500");
    expect(container.querySelector(".lv-fila-sp")?.textContent).toContain("+1,8");
    expect(difs()[0].textContent).toContain("vs S&P");
  });

  it("sin dato del S&P no hay barra, y sin vista de semana la gráfica vacía se queda en su sitio", () => {
    pintar([{ ...fila("a", "Alpha", 2.0, 3.7, 1), serie: [] }]);
    expect(container.querySelector(".lv-fila-sp")).toBeNull();
    expect(container.querySelector("svg.lv-grafica")).toBeNull();
    expect(container.querySelector("span.lv-grafica")).not.toBeNull();
  });

  it("en semana, sin serie la mini línea es plana, neutra, centrada y decorativa", () => {
    pintar([{ ...fila("a", "Alpha", 2.0, 3.7, 1), serie: [] }], null, true);
    const svg = container.querySelector("svg.lv-grafica");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    const linea = svg?.querySelector("line");
    expect(linea?.getAttribute("y1")).toBe("14");
    expect(linea?.getAttribute("y2")).toBe("14");
    expect(linea?.style.stroke).toBe("var(--muted)");
  });

  it("en semana abierta con serie la mini línea es la suya, no la plana", () => {
    pintar([fila("a", "Alpha", 2.0, 3.7, 1)], null, true);
    expect(container.querySelector("svg.lv-grafica polyline")).not.toBeNull();
    expect(container.querySelector("svg.lv-grafica line")).toBeNull();
  });

  it("en semana abierta aún sin serie diaria también sale plana", () => {
    pintar([{ ...fila("a", "Alpha", 2.0, 3.7, 1), serie: [1.2] }], null, true);
    expect(container.querySelector("svg.lv-grafica line")?.getAttribute("y1")).toBe("14");
  });

  it("una serie exactamente plana es neutra aunque el vs sea negativo", () => {
    pintar([{ ...fila("a", "Alpha", -1.8, 0.0, 4), serie: [0, 0, 0, 0] }], null, true);
    const svg = container.querySelector("svg.lv-grafica");
    expect(svg?.querySelector("polyline")).toBeNull();
    const linea = svg?.querySelector("line");
    expect(linea?.getAttribute("y1")).toBe("14");
    expect(linea?.style.stroke).toBe("var(--muted)");
  });

  it("la fila propia conserva su marca tuya y sel sin tinte de escudo en linea", () => {
    const blanca: FilaRanking = { ...fila("w", "Blanca", 1, 2, 1), tuya: true, escudo: { forma: "circulo", dibujo: "liso", color1: "#FFFFFF" } };
    const color: FilaRanking = { ...fila("c", "Color", 1, 2, 4), tuya: true, escudo: { forma: "circulo", dibujo: "liso", color1: "#E4572E" } };
    act(() => {
      root.render(<ListaRanking cabecera="Temporada" entradas={[blanca, color]} seleccionada="c" />);
    });
    const w = container.querySelector<HTMLLIElement>('li[data-clave="w"]');
    const c = container.querySelector<HTMLLIElement>('li[data-clave="c"]');
    expect(w?.className).toContain("tuya");
    expect(c?.className).toContain("tuya sel");
    expect(w?.style.getPropertyValue("--tinte-escudo")).toBe("");
    expect(c?.style.getPropertyValue("--tinte-escudo")).toBe("");
  });
});

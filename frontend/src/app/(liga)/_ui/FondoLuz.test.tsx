// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { desplazamientoViaje, FondoLuz, progresoLuz } from "./FondoLuz";
import { mezclarColorHex } from "./HaloAmbiental";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("progresoLuz", () => {
  it("sube entre 0 y 480 px y se topa en los extremos", () => {
    expect(progresoLuz(0)).toBe(0);
    expect(progresoLuz(240)).toBe(0.5);
    expect(progresoLuz(480)).toBe(1);
    expect(progresoLuz(9999)).toBe(1);
    expect(progresoLuz(-10)).toBe(0);
  });

  it("el viaje sube con el scroll hasta 844 y se topa ahí", () => {
    expect(desplazamientoViaje(0)).toBe(0);
    expect(desplazamientoViaje(300)).toBe(300);
    expect(desplazamientoViaje(844)).toBe(844);
    expect(desplazamientoViaje(5000)).toBe(844);
    expect(desplazamientoViaje(-5)).toBe(0);
  });
});

describe("FondoLuz", () => {
  it("la capa profunda sigue al scroll del documento", () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 1; });
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    act(() => { raiz.render(<FondoLuz />); });
    const profunda = contenedor.querySelector<HTMLElement>(".luz-fondo-profundo")!;
    Object.defineProperty(window, "scrollY", { value: 240, configurable: true });
    act(() => { window.dispatchEvent(new Event("scroll")); });
    expect(profunda.style.opacity).toBe("0.5");
    expect(contenedor.querySelector<HTMLElement>(".luz-fondo-base")!.style.transform).toContain("-240px");
    act(() => { raiz.unmount(); });
  });

  it("con movimiento reducido la capa profunda no se mueve", () => {
    window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    act(() => { raiz.render(<FondoLuz />); });
    const profunda = contenedor.querySelector<HTMLElement>(".luz-fondo-profundo")!;
    Object.defineProperty(window, "scrollY", { value: 240, configurable: true });
    act(() => { window.dispatchEvent(new Event("scroll")); });
    expect(profunda.style.opacity).toBe("");
    act(() => { raiz.unmount(); });
  });

  it("redimensionar 1280 a 390 y volver activa, desactiva y limpia los estilos inline", () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 1; });
    const estado = { reducido: false, escritorio: true };
    const oyentes = new Map<string, Set<() => void>>();
    window.matchMedia = vi.fn((consulta: string) => {
      const oyentesDe = () => {
        if (!oyentes.has(consulta)) oyentes.set(consulta, new Set());
        return oyentes.get(consulta)!;
      };
      return {
        get matches() {
          return consulta.includes("prefers-reduced-motion") ? estado.reducido
            : consulta.includes("min-width: 1024px") ? estado.escritorio : false;
        },
        media: consulta,
        addEventListener: (_t: string, cb: () => void) => { oyentesDe().add(cb); },
        removeEventListener: (_t: string, cb: () => void) => { oyentesDe().delete(cb); },
        addListener: () => undefined,
        removeListener: () => undefined,
        onchange: null,
        dispatchEvent: () => false,
      };
    }) as unknown as typeof window.matchMedia;
    const cambiar = (cambio: Partial<typeof estado>) => {
      Object.assign(estado, cambio);
      act(() => {
        for (const [consulta, lista] of oyentes) {
          const coincide = consulta.includes("prefers-reduced-motion") ? cambio.reducido !== undefined
            : consulta.includes("min-width: 1024px") ? cambio.escritorio !== undefined : false;
          if (coincide) for (const cb of [...lista]) cb();
        }
      });
    };
    const href = window.location.href;
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    act(() => { raiz.render(<FondoLuz />); });
    const base = contenedor.querySelector<HTMLElement>(".luz-fondo-base")!;
    const profunda = contenedor.querySelector<HTMLElement>(".luz-fondo-profundo")!;
    Object.defineProperty(window, "scrollY", { value: 240, configurable: true });
    act(() => { window.dispatchEvent(new Event("scroll")); });
    expect(profunda.style.opacity).toBe("");
    expect(base.style.transform).toBe("");

    cambiar({ escritorio: false });
    expect(profunda.style.opacity).toBe("0.5");
    expect(base.style.transform).toContain("-240px");
    expect(window.location.href).toBe(href);

    cambiar({ escritorio: true });
    expect(profunda.style.opacity).toBe("");
    expect(base.style.transform).toBe("");
    expect(profunda.getAttribute("style")).toBeNull();
    expect(base.getAttribute("style")).toBeNull();
    act(() => { window.dispatchEvent(new Event("scroll")); });
    expect(profunda.style.opacity).toBe("");
    expect(window.location.href).toBe(href);

    cambiar({ escritorio: false });
    expect(profunda.style.opacity).toBe("0.5");
    cambiar({ reducido: true });
    expect(profunda.style.opacity).toBe("");

    act(() => { raiz.unmount(); });
    expect(profunda.style.opacity).toBe("");
    expect(base.style.transform).toBe("");
    contenedor.remove();
  });
});

describe("mezclarColorHex", () => {
  it("interpola rojo a azul en 0 %, 50 % y 100 %", () => {
    expect(mezclarColorHex("#FF0000", "#0000FF", 0)).toBe("#FF0000");
    expect(mezclarColorHex("#FF0000", "#0000FF", 0.5)).toBe("#800080");
    expect(mezclarColorHex("#FF0000", "#0000FF", 1)).toBe("#0000FF");
  });
});

// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearEstadoCapsula, pasoCapsula, useCapsulaEncolhe } from "./useCapsulaEncolhe";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let RUTA_ACTUAL = "/liga";
vi.mock("next/navigation", () => ({ usePathname: () => RUTA_ACTUAL }));

const ESCRITORIO = { valor: false };

beforeEach(() => {
  // jsdom no trae rAF: cada evento se resuelve en su fotograma al instante salvo en la prueba de coalescencia.
  window.requestAnimationFrame = ((cb: FrameRequestCallback) => { cb(0); return 1; }) as typeof window.requestAnimationFrame;
  window.cancelAnimationFrame = (() => {}) as typeof window.cancelAnimationFrame;
});

function fijarPagina(scrollY: number, maxScroll = 600, alto = 700) {
  Object.defineProperty(window, "innerHeight", { value: alto, configurable: true });
  Object.defineProperty(document.documentElement, "scrollHeight", { value: alto + maxScroll, configurable: true });
  Object.defineProperty(window, "scrollY", { value: scrollY, configurable: true });
  act(() => { window.dispatchEvent(new Event("scroll")); });
}

function montar() {
  window.matchMedia = vi.fn((consulta: string) => ({
    matches: consulta.includes("1024px") ? ESCRITORIO.valor : false,
    media: consulta,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  const contenedor = document.createElement("div");
  document.body.appendChild(contenedor);
  const raiz = createRoot(contenedor);
  function Barrita() {
    const [el, setEl] = useState<HTMLElement | null>(null);
    useCapsulaEncolhe(el);
    return <nav ref={setEl} className="tabbar" aria-label="Secciones" />;
  }
  act(() => { raiz.render(<Barrita />); });
  return { contenedor, raiz, barra: contenedor.querySelector<HTMLElement>(".tabbar")! };
}

afterEach(() => {
  ESCRITORIO.valor = false;
  RUTA_ACTUAL = "/liga";
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  document.body.innerHTML = "";
});

describe("pasoCapsula", () => {
  it("10 abajo + 5 arriba + 10 abajo reinicia acumulado y sigue entera", () => {
    let e = crearEstadoCapsula(100, 600);
    e = pasoCapsula(e, 110, 600);
    expect(e.compacta).toBe(false);
    e = pasoCapsula(e, 105, 600);
    expect(e.compacta).toBe(false);
    e = pasoCapsula(e, 115, 600);
    expect(e.compacta).toBe(false);
  });

  it("24 abajo pasa a compacta; 15 arriba sigue compacta; 16 arriba vuelve entera", () => {
    let e = crearEstadoCapsula(100, 600);
    e = pasoCapsula(e, 124, 600);
    expect(e.compacta).toBe(true);
    e = pasoCapsula(e, 109, 600);
    expect(e.compacta).toBe(true);
    e = pasoCapsula(e, 108, 600);
    expect(e.compacta).toBe(false);
  });

  it("rebote en el fondo no cambia el estado e ignora deltas menores de 1 px", () => {
    let e = crearEstadoCapsula(560, 600);
    e = pasoCapsula(e, 600, 600);
    expect(e.compacta).toBe(true);
    e = pasoCapsula(e, 645, 600);
    expect(e.compacta).toBe(true);
    e = pasoCapsula(e, 610, 600);
    expect(e.compacta).toBe(true);
    e = pasoCapsula(e, 599.4, 600);
    expect(e.compacta).toBe(true);
  });

  it("pagina corta o arriba del todo siempre se mantiene entera", () => {
    let e = crearEstadoCapsula(0, 100);
    e = pasoCapsula(e, 90, 100);
    expect(e.compacta).toBe(false);
    e = crearEstadoCapsula(100, 600);
    e = pasoCapsula(e, 124, 600);
    expect(e.compacta).toBe(true);
    e = pasoCapsula(e, 8, 600);
    expect(e.compacta).toBe(false);
  });
});

describe("useCapsulaEncolhe", () => {
  it("alterna una sola clase al cruzar los umbrales y expande con foco o toque en la barra", () => {
    const { barra, raiz } = montar();
    fijarPagina(100);
    expect(barra.classList.contains("capsula-compacta")).toBe(true);

    // Mientras el dedo esta en la barra no cambia el estado aunque haya scroll.
    act(() => { barra.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1 })); });
    expect(barra.classList.contains("capsula-compacta")).toBe(false);
    fijarPagina(200);
    expect(barra.classList.contains("capsula-compacta")).toBe(false);
    act(() => { window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 })); });

    fijarPagina(224);
    expect(barra.classList.contains("capsula-compacta")).toBe(true);
    act(() => { barra.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); });
    expect(barra.classList.contains("capsula-compacta")).toBe(false);
    act(() => { raiz.unmount(); });
  });

  it("vuelve entera al cambiar de ruta", () => {
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    function Barrita() {
      const [el, setEl] = useState<HTMLElement | null>(null);
      useCapsulaEncolhe(el);
      return <nav ref={setEl} className="tabbar" aria-label="Secciones" />;
    }
    act(() => { raiz.render(<Barrita />); });
    const barra = contenedor.querySelector<HTMLElement>(".tabbar")!;
    fijarPagina(120);
    expect(barra.classList.contains("capsula-compacta")).toBe(true);
    RUTA_ACTUAL = "/mias";
    act(() => { raiz.render(<Barrita />); });
    expect(barra.classList.contains("capsula-compacta")).toBe(false);
    act(() => { raiz.unmount(); });
  });

  it("un resize al fondo que encoge maxScroll no expande la capsula compacta", () => {
    const { barra, raiz } = montar();
    fijarPagina(200, 600, 700);
    fijarPagina(600, 600, 700);
    expect(barra.classList.contains("capsula-compacta")).toBe(true);
    // Crece innerHeight 50 px: maxScroll baja a 550 pero el usuario no subio.
    Object.defineProperty(window, "innerHeight", { value: 750, configurable: true });
    Object.defineProperty(document.documentElement, "scrollHeight", { value: 1300, configurable: true });
    Object.defineProperty(window, "scrollY", { value: 550, configurable: true });
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(barra.classList.contains("capsula-compacta")).toBe(true);
    act(() => { raiz.unmount(); });
  });

  it("redimensionar 1280 a 390 y volver sin navegar enciende y apaga la capsula sin estilos inline", () => {
    const estado = { escritorio: true };
    const oyentes = new Set<() => void>();
    window.matchMedia = vi.fn((consulta: string) => ({
      get matches() { return consulta.includes("1024px") ? estado.escritorio : false; },
      media: consulta,
      addEventListener: (_tipo: string, cb: () => void) => { if (consulta.includes("1024px")) oyentes.add(cb); },
      removeEventListener: (_tipo: string, cb: () => void) => { oyentes.delete(cb); },
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    const cambiar = (escritorio: boolean) => {
      estado.escritorio = escritorio;
      act(() => { for (const cb of oyentes) cb(); });
    };
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    function Barrita() {
      const [el, setEl] = useState<HTMLElement | null>(null);
      useCapsulaEncolhe(el);
      return <nav ref={setEl} className="tabbar" aria-label="Secciones" />;
    }
    try {
      act(() => { raiz.render(<Barrita />); });
      const barra = contenedor.querySelector<HTMLElement>(".tabbar")!;
      fijarPagina(100);
      expect(barra.classList.contains("capsula-compacta")).toBe(false);
      expect(barra.style.cssText).toBe("");

      cambiar(false);
      fijarPagina(140);
      expect(barra.classList.contains("capsula-compacta")).toBe(true);

      cambiar(true);
      expect(barra.classList.contains("capsula-compacta")).toBe(false);
      fijarPagina(200);
      expect(barra.classList.contains("capsula-compacta")).toBe(false);

      cambiar(false);
      fijarPagina(230);
      expect(barra.classList.contains("capsula-compacta")).toBe(true);
      expect(barra.style.cssText).toBe("");
    } finally {
      act(() => { raiz.unmount(); });
      contenedor.remove();
    }
  });

  it("varios scroll en el mismo fotograma leen el alto una sola vez", () => {
    const pendientes = new Map<number, FrameRequestCallback>();
    let siguiente = 0;
    const rafOriginal = window.requestAnimationFrame;
    const cafOriginal = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      siguiente += 1;
      pendientes.set(siguiente, cb);
      return siguiente;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => { pendientes.delete(id); }) as typeof window.cancelAnimationFrame;
    let lecturas = 0;
    const descriptor = Object.getOwnPropertyDescriptor(document.documentElement, "scrollHeight");
    Object.defineProperty(window, "innerHeight", { value: 700, configurable: true });
    const { barra, raiz } = montar();
    try {
      Object.defineProperty(document.documentElement, "scrollHeight", {
        configurable: true,
        get() { lecturas += 1; return 1300; },
      });
      Object.defineProperty(window, "scrollY", { value: 140, configurable: true });
      for (let i = 0; i < 5; i += 1) act(() => { window.dispatchEvent(new Event("scroll")); });
      expect(pendientes.size).toBe(1);
      expect(lecturas).toBe(0);
      const [id, cb] = [...pendientes.entries()][0]!;
      pendientes.delete(id);
      act(() => { cb(16); });
      expect(lecturas).toBe(1);
      expect(barra.classList.contains("capsula-compacta")).toBe(true);
    } finally {
      act(() => { raiz.unmount(); });
      if (descriptor) Object.defineProperty(document.documentElement, "scrollHeight", descriptor);
      else delete (document.documentElement as unknown as { scrollHeight?: number }).scrollHeight;
      window.requestAnimationFrame = rafOriginal;
      window.cancelAnimationFrame = cafOriginal;
    }
  });
});

// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TarjetaJornadas, type VistaJornadaTarjeta } from "./TarjetaJornadas";

vi.mock("next-intl", async () => {
  const [common, league, appLiga] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/league.json"),
    import("@vennett/textos/messages/es/appLiga.json"),
  ]);
  const catalogo = { ...common.default, ...league.default, ...appLiga.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{\w+\}/g, (m) => String(values?.[m.slice(1, -1)] ?? m));
  return { useTranslations: () => t, useLocale: () => "es" };
});

const jornada = (parcial: Partial<VistaJornadaTarjeta>): VistaJornadaTarjeta => ({
  id: 10, numero: 10, enJuego: false, signos: Array(9).fill("0"), ganan: 0, total: 9, sp: 0,
  ...parcial,
});
const html = (jornadas: VistaJornadaTarjeta[]) =>
  renderToStaticMarkup(<TarjetaJornadas jornadas={jornadas} />);

describe("TarjetaJornadas", () => {
  it("una jornada formada que aún no empieza dice cuándo empieza, sin ganador ni marca verde", () => {
    const salida = html([jornada({ pendiente: true, diaInicio: "2026-12-28" })]);
    expect(salida).toContain("empieza el 28 de diciembre");
    expect(salida).not.toContain("en curso");
    expect(salida).not.toContain("le ganan por ahora");
    expect(salida).toContain("marca nula");
  });

  it("una jornada en curso sí dice en curso y quién va ganando", () => {
    const salida = html([jornada({ enJuego: true, ganan: 4, sp: 0.4, signos: ["+", "+", "+", "+", "0", "-", "-", "-", "0"] })]);
    expect(salida).toContain("en curso");
    expect(salida).toContain("le ganan por ahora");
    expect(salida).toContain("marca bien");
  });

  it("una cerrada con el S&P a cero no lleva marca verde", () => {
    const salida = html([jornada({ numero: 9, sp: 0 })]);
    expect(salida).toContain("cerrada");
    expect(salida).toContain("marca nula");
    expect(salida).not.toContain("marca bien");
  });
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const htmlCabecera = (jornadas: VistaJornadaTarjeta[]) =>
  renderToStaticMarkup(<TarjetaJornadas jornadas={jornadas} cabecera subtitulo={<p className="lv-sub">Jornada 10 de 10</p>} />);

describe("TarjetaJornadas con cabecera", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("la cifra va partida y la línea dice jornada, estado y quién ganó", () => {
    const salida = htmlCabecera([jornada({ id: 9, numero: 9, sp: 1.8, ganan: 2 })]);
    expect(salida).toContain("lv-jor-cifra");
    expect(salida).toContain("lv-jor-dec");
    expect(salida).toContain("+1");
    expect(salida).toContain(",8");
    expect(salida).toContain("en la jornada 9 · 2 de 9 le ganaron");
    expect(salida).not.toContain("(cerrada)");
    expect(salida).toContain("Jornada 10 de 10");
    expect(salida).not.toContain("lv-jornadas-resumen");
  });

  it("la pendiente conserva su fecha y no inventa cifra", () => {
    const salida = htmlCabecera([jornada({ pendiente: true, diaInicio: "2026-12-28", sp: null })]);
    expect(salida).toContain("empieza el 28 de diciembre");
    expect(salida).not.toContain("lv-jor-cifra");
    expect(salida).not.toContain("le ganaron");
  });

  it("tocar una jornada cambia cifra y línea; al plegar quedan ambas", () => {
    const jornadas = [
      jornada({ id: 9, numero: 9, sp: 1.8, ganan: 2 }),
      jornada({ id: 10, numero: 10, enJuego: true, sp: -0.4, ganan: 4 }),
    ];
    function ConEstado() {
      const [elegida, setElegida] = useState<number | null>(null);
      return <TarjetaJornadas jornadas={jornadas} cabecera elegidaId={elegida} onElegir={setElegida}
        subtitulo={<p className="lv-sub">Jornada 10 de 10</p>} />;
    }
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    act(() => { raiz.render(<ConEstado />); });
    expect(contenedor.querySelector(".lv-jor-cifra")?.textContent).toContain("0,4");
    expect(contenedor.querySelector(".lv-jor-caption")?.textContent).toBe("S&P 500 en la jornada 10 · 4 de 9 le ganan");
    const boton9 = [...contenedor.querySelectorAll<HTMLButtonElement>(".lv-jornada-col")]
      .find((b) => b.getAttribute("aria-label") === "Jornada 9")!;
    act(() => { boton9.click(); });
    expect(contenedor.querySelector(".lv-jor-cifra")?.textContent).toContain("+1,8");
    expect(contenedor.querySelector(".lv-jor-caption")?.textContent).toBe("S&P 500 en la jornada 9 · 2 de 9 le ganaron");
    const cabecera = contenedor.querySelector<HTMLButtonElement>(".lv-jornadas-cab")!;
    expect(cabecera.getAttribute("aria-expanded")).toBe("true");
    act(() => { cabecera.click(); });
    expect(cabecera.getAttribute("aria-expanded")).toBe("false");
    // Plegada: la tira queda como miniatura decorativa, fuera del orden de tabulación y de los lectores.
    const seccion = contenedor.querySelector(".lv-jornadas")!;
    expect(seccion.classList.contains("plegada")).toBe(true);
    const mini = contenedor.querySelector(".lv-jornadas-cols")!;
    expect(mini).not.toBeNull();
    expect(mini.getAttribute("aria-hidden")).toBe("true");
    expect(contenedor.querySelector(".lv-jornada-col")?.getAttribute("tabindex")).toBe("-1");
    expect(contenedor.querySelector(".lv-jornada-col.elegida")?.getAttribute("aria-label")).toBe("Jornada 9");
    expect(contenedor.querySelector(".lv-jor-cifra")?.textContent).toContain("+1,8");
    expect(contenedor.querySelector(".lv-jor-caption")?.textContent).toContain("le ganaron");
    expect(contenedor.querySelector(".lv-jor-caption")?.textContent).not.toContain("estrategias");
    // Tocar la miniatura abre la tarjeta como el chevron.
    act(() => { (mini as HTMLElement).click(); });
    expect(cabecera.getAttribute("aria-expanded")).toBe("true");
    expect(seccion.classList.contains("plegada")).toBe(false);
    expect(contenedor.querySelector(".lv-jornadas-cols")?.getAttribute("aria-hidden")).toBeNull();
    expect(contenedor.querySelector(".lv-jornada-col")?.getAttribute("tabindex")).toBeNull();
    act(() => { raiz.unmount(); });
  });

  it("la memoria del alto solo guarda el expandido, nunca la miniatura", () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.closest?.(".plegada") ? 51 : 123;
      },
    });
    try {
      window.matchMedia = ((q: string) => ({ matches: q.includes("prefers-reduced-motion"), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null })) as typeof window.matchMedia;
      localStorage.clear();
      const contenedor = document.createElement("div");
      document.body.appendChild(contenedor);
      const raiz = createRoot(contenedor);
      act(() => {
        raiz.render(<TarjetaJornadas jornadas={[jornada({ id: 9, numero: 9, sp: 1.8, ganan: 2 })]} cabecera />);
      });
      expect(localStorage.getItem("vennett.jornadas-alto")).toBe("123");
      const cabecera = contenedor.querySelector<HTMLButtonElement>(".lv-jornadas-cab")!;
      act(() => { cabecera.click(); });
      expect(contenedor.querySelector(".lv-jornadas")?.classList.contains("plegada")).toBe(true);
      expect(localStorage.getItem("vennett.jornadas-alto")).toBe("123");
      act(() => { raiz.unmount(); });
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, "offsetHeight", original);
      else delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight;
      localStorage.clear();
    }
  });

  it("al ensanchar a escritorio la tarjeta se abre y la tira deja de ser decorativa", () => {
    let escucha: ((e: { matches: boolean }) => void) | null = null;
    let quitada = false;
    let esAncha = false;
    window.matchMedia = ((q: string) => ({
      matches: q.includes("prefers-reduced-motion") ? true : esAncha,
      media: q,
      addEventListener: (_tipo: string, cb: (e: { matches: boolean }) => void) => { escucha = cb; },
      removeEventListener: () => { quitada = true; escucha = null; },
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null,
    })) as unknown as typeof window.matchMedia;
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    act(() => {
      raiz.render(<TarjetaJornadas jornadas={[jornada({ id: 9, numero: 9, sp: 1.8, ganan: 2 })]} cabecera />);
    });
    const cabecera = contenedor.querySelector<HTMLButtonElement>(".lv-jornadas-cab")!;
    act(() => { cabecera.click(); });
    expect(contenedor.querySelector(".lv-jornadas")?.classList.contains("plegada")).toBe(true);
    expect(contenedor.querySelector(".lv-jornadas-cols")?.getAttribute("aria-hidden")).toBe("true");
    expect(contenedor.querySelector(".lv-jornada-col")?.getAttribute("tabindex")).toBe("-1");
    act(() => { esAncha = true; escucha?.({ matches: true }); });
    expect(cabecera.getAttribute("aria-expanded")).toBe("true");
    expect(contenedor.querySelector(".lv-jornadas")?.classList.contains("plegada")).toBe(false);
    expect(contenedor.querySelector(".lv-jornadas-cols")?.getAttribute("aria-hidden")).toBeNull();
    expect(contenedor.querySelector(".lv-jornada-col")?.getAttribute("tabindex")).toBeNull();
    act(() => { raiz.unmount(); });
    expect(quitada).toBe(true);
  });

  it("dos toques rápidos no dejan los estilos del primer viaje y al desmontar se cancela el temporizador", () => {
    vi.useFakeTimers();
    const originalAlto = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.closest?.(".plegada") ? 51 : 123;
      },
    });
    const espiaRect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ x: 0, y: 0, left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, toJSON: () => ({}) }) as DOMRect,
    );
    window.matchMedia = ((q: string) => ({
      matches: false, media: q,
      addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null,
    })) as typeof window.matchMedia;
    const idsViaje: unknown[] = [];
    const setOriginal = globalThis.setTimeout;
    const espiaSet = vi.spyOn(globalThis, "setTimeout").mockImplementation(
      ((handler: TimerHandler, timeout?: number, ...resto: unknown[]) => {
        const id = (setOriginal as (...a: unknown[]) => unknown)(handler, timeout, ...resto);
        if (timeout === 300) idsViaje.push(id);
        return id;
      }) as typeof setTimeout,
    );
    const espiaClear = vi.spyOn(globalThis, "clearTimeout");
    try {
      const contenedor = document.createElement("div");
      document.body.appendChild(contenedor);
      const raiz = createRoot(contenedor);
      act(() => {
        raiz.render(<TarjetaJornadas jornadas={[jornada({ id: 9, numero: 9, sp: 1.8, ganan: 2 })]} cabecera />);
      });
      const seccion = contenedor.querySelector<HTMLElement>(".lv-jornadas")!;
      const cabecera = contenedor.querySelector<HTMLButtonElement>(".lv-jornadas-cab")!;
      act(() => { cabecera.click(); });
      expect(seccion.style.height).toBe("200px");
      act(() => { vi.advanceTimersByTime(50); });
      act(() => { cabecera.click(); });
      act(() => { vi.advanceTimersByTime(260); });
      // Ya pasó el plazo del primer viaje: sus estilos no deben barrer el segundo.
      expect(seccion.style.height).not.toBe("");
      act(() => { vi.advanceTimersByTime(200); });
      expect(seccion.style.height).toBe("");
      act(() => { raiz.unmount(); });
      expect(idsViaje.length).toBeGreaterThan(0);
      expect(espiaClear.mock.calls.some(([id]) => idsViaje.includes(id))).toBe(true);
    } finally {
      espiaSet.mockRestore();
      espiaClear.mockRestore();
      espiaRect.mockRestore();
      if (originalAlto) Object.defineProperty(HTMLElement.prototype, "offsetHeight", originalAlto);
      vi.useRealTimers();
    }
  });

  it("al desmontar durante el viaje se cancela su temporizador", () => {
    vi.useFakeTimers();
    const originalAlto = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.closest?.(".plegada") ? 51 : 123;
      },
    });
    const espiaRect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ x: 0, y: 0, left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, toJSON: () => ({}) }) as DOMRect,
    );
    window.matchMedia = ((q: string) => ({
      matches: false, media: q,
      addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null,
    })) as typeof window.matchMedia;
    const idsViaje: unknown[] = [];
    const setOriginal = globalThis.setTimeout;
    const espiaSet = vi.spyOn(globalThis, "setTimeout").mockImplementation(
      ((handler: TimerHandler, timeout?: number, ...resto: unknown[]) => {
        const id = (setOriginal as (...a: unknown[]) => unknown)(handler, timeout, ...resto);
        if (timeout === 300) idsViaje.push(id);
        return id;
      }) as typeof setTimeout,
    );
    const espiaClear = vi.spyOn(globalThis, "clearTimeout");
    try {
      const contenedor = document.createElement("div");
      document.body.appendChild(contenedor);
      const raiz = createRoot(contenedor);
      act(() => {
        raiz.render(<TarjetaJornadas jornadas={[jornada({ id: 9, numero: 9, sp: 1.8, ganan: 2 })]} cabecera />);
      });
      act(() => { contenedor.querySelector<HTMLButtonElement>(".lv-jornadas-cab")!.click(); });
      expect(idsViaje.length).toBe(1);
      act(() => { raiz.unmount(); });
      expect(espiaClear.mock.calls.some(([id]) => idsViaje.includes(id))).toBe(true);
    } finally {
      espiaSet.mockRestore();
      espiaClear.mockRestore();
      espiaRect.mockRestore();
      if (originalAlto) Object.defineProperty(HTMLElement.prototype, "offsetHeight", originalAlto);
      vi.useRealTimers();
    }
  });

  it("la clásica sin cabecera se pliega como siempre: sin tira al cerrar", () => {
    const contenedor = document.createElement("div");
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    act(() => { raiz.render(<TarjetaJornadas jornadas={[jornada({ enJuego: true, ganan: 4, sp: 0.4 })]} />); });
    expect(contenedor.querySelector(".lv-jornadas-cols")).not.toBeNull();
    const cabecera = contenedor.querySelector<HTMLButtonElement>(".lv-jornadas-cab")!;
    act(() => { cabecera.click(); });
    expect(cabecera.getAttribute("aria-expanded")).toBe("false");
    expect(contenedor.querySelector(".lv-jornadas-cols")).toBeNull();
    expect(contenedor.querySelector(".lv-jornadas")?.classList.contains("plegada")).toBe(false);
    act(() => { raiz.unmount(); });
  });
});

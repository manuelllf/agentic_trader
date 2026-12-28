// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import miasEs from "@vennett/textos/messages/es/appMias.json";
import commonEs from "@vennett/textos/messages/es/common.json";
import segEs from "@vennett/textos/messages/es/seguimiento.json";

const esMessages = { ...commonEs, ...miasEs, ...segEs };

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let PARAMS = new URLSearchParams();
const replaceSpy = vi.fn((url: string) => {
  const qs = url.includes("?") ? url.split("?")[1]! : "";
  PARAMS = new URLSearchParams(qs);
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceSpy, push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/mias",
  useSearchParams: () => PARAMS,
}));

const ESTRATEGIAS = [
  { id: "e1", nombre: "Uno", estado: "jugando", escudo: { forma: "escudo", dibujo: "liso", color1: "#2F7D4F" } },
  { id: "e2", nombre: "Dos", estado: "jugando", escudo: { forma: "escudo", dibujo: "liso", color1: "#3B5BDB" } },
  { id: "e3", nombre: "Tres", estado: "jugando", escudo: { forma: "escudo", dibujo: "liso", color1: "#C92A2A" } },
];

vi.mock("next-intl", async () => {
  const actual = await vi.importActual<typeof import("next-intl")>("next-intl");
  return {
    ...actual,
    useTranslations: () => (k: string, vals?: Record<string, string | number>) => {
      const tpl = (esMessages as Record<string, string>)[k] ?? k;
      return vals ? tpl.replace(/\{(\w+)\}/g, (_, name: string) => String(vals[name] ?? "")) : tpl;
    },
  };
});
vi.mock("../_sesion/SesionContext", () => ({
  useSesionRequerida: () => ({ estado: "dentro", yo: { id: "u1", alias: "yo" } }),
  useSesion: () => ({ estado: "dentro", yo: { id: "u1", alias: "yo" }, cerrarSesion: vi.fn() }),
}));
vi.mock("../_ui/CabeceraApp", () => ({ CabeceraApp: () => null }));
const mediaMock = vi.hoisted(() => ({ valor: false as boolean | null }));
vi.mock("../_ui/useMedia", () => ({ useMedia: () => false, useMediaResuelta: () => mediaMock.valor }));
vi.mock("../_ui/BarraPestanas", () => ({ BarraPestanas: () => null }));
vi.mock("@/lib/liga/cache", () => ({
  mutar: vi.fn(),
  useCache: (clave: string | null) => {
    if (!clave) return { datos: undefined, fallo: false, refrescar: vi.fn() };
    if (clave === "mis-estrategias") return { datos: ESTRATEGIAS, fallo: false, refrescar: vi.fn() };
    if (clave === "portada") return { datos: { temporada: 2026, inscritas_en_juego: 10, en_juego: null }, fallo: false };
    if (clave?.startsWith("clasificacion:")) return { datos: { filas: [], mias: [], total: 10 }, fallo: false };
    if (clave?.startsWith("jornada:") || clave === "borrador:nueva" || clave === "catalogo-ampliado") return { datos: null, fallo: false };
    return { datos: [], fallo: false, refrescar: vi.fn() };
  },
}));
vi.mock("./PaginaMias", () => ({
  EsqueletoLista: () => null,
  BotonHojaAcciones: () => null,
  PaginaJugando: ({ elemento }: { elemento: { nombre: string } }) => <div>{elemento.nombre}</div>,
  PaginaTexto: ({ elemento }: { elemento: { nombre: string } }) => <div>{elemento.nombre}</div>,
}));
vi.mock("./Seguimiento", () => ({ VistaSeguimiento: () => <div className="sg-mock" /> }));

import Mias from "./page";

beforeEach(() => {
  PARAMS = new URLSearchParams();
  replaceSpy.mockClear();
  mediaMock.valor = false;
  window.matchMedia = vi.fn(() => ({
    matches: false, media: "", addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Mias luz y paginador", () => {
  it("limpia --mi-luz-color de .lg al desmontar Mias", async () => {
    const lg = document.createElement("div");
    lg.className = "lg";
    const mount = document.createElement("div");
    lg.appendChild(mount);
    document.body.appendChild(lg);
    const raiz = createRoot(mount);
    await act(async () => {
      raiz.render(
        <NextIntlClientProvider locale="es" messages={esMessages}>
          <Mias />
        </NextIntlClientProvider>,
      );
    });
    expect(lg.style.getPropertyValue("--mi-luz-color")).toBe("#2F7D4F");
    act(() => { raiz.unmount(); });
    expect(lg.style.getPropertyValue("--mi-luz-color")).toBe("");
  });

  it("al pulsar el punto 3 el scroll suave intermedio no escribe URL intermedia ni revierte pagina", async () => {
    const lg = document.createElement("div");
    lg.className = "lg";
    const mount = document.createElement("div");
    lg.appendChild(mount);
    document.body.appendChild(lg);
    const raiz = createRoot(mount);
    const renderizar = async () => {
      await act(async () => {
        raiz.render(
          <NextIntlClientProvider locale="es" messages={esMessages}>
            <Mias />
          </NextIntlClientProvider>,
        );
      });
    };
    await renderizar();
    const pag = lg.querySelector<HTMLDivElement>(".mi-paginador")!;
    Object.defineProperty(pag, "clientWidth", { value: 346, configurable: true });
    pag.scrollTo = vi.fn();
    const puntos = [...lg.querySelectorAll<HTMLButtonElement>(".mi-indicador .pg-punto")];
    expect(puntos).toHaveLength(3);
    act(() => { puntos[2]!.click(); });
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenLastCalledWith("/mias?estrategia=e3", { scroll: false });

    // Eventos intermedios del scroll suave no deben escribir e2 ni revertir a e2.
    Object.defineProperty(pag, "scrollLeft", { value: 346, configurable: true });
    act(() => { pag.dispatchEvent(new Event("scroll")); });
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    await renderizar();
    expect(lg.style.getPropertyValue("--mi-luz-color")).toBe("#C92A2A");
    act(() => { raiz.unmount(); });
  });

  async function montarMias(qs = "") {
    PARAMS = new URLSearchParams(qs);
    const lg = document.createElement("div");
    lg.className = "lg";
    const mount = document.createElement("div");
    lg.appendChild(mount);
    document.body.appendChild(lg);
    const raiz = createRoot(mount);
    const renderizar = async () => {
      await act(async () => {
        raiz.render(
          <NextIntlClientProvider locale="es" messages={esMessages}>
            <Mias />
          </NextIntlClientProvider>,
        );
      });
    };
    await renderizar();
    const pag = lg.querySelector<HTMLDivElement>(".mi-paginador")!;
    let scrollActual = 0;
    const scrolls: number[] = [];
    Object.defineProperty(pag, "clientWidth", { value: 346, configurable: true });
    Object.defineProperty(pag, "scrollLeft", {
      get: () => scrollActual,
      set: (v: number) => { scrollActual = v; scrolls.push(v); },
      configurable: true,
    });
    pag.scrollTo = vi.fn(({ left }: { left?: number }) => {
      if (typeof left === "number") { scrollActual = left; scrolls.push(left); }
    }) as typeof pag.scrollTo;
    const puntos = () => [...lg.querySelectorAll<HTMLButtonElement>(".mi-indicador .pg-punto")];
    const navegarExterno = async (nuevoQs: string) => {
      PARAMS = new URLSearchParams(nuevoQs);
      await renderizar();
    };
    const deslizar = async (left: number) => {
      scrollActual = left;
      await act(async () => { pag.dispatchEvent(new Event("scroll")); });
      await renderizar();
    };
    return { lg, raiz, pag, puntos, scrolls, renderizar, navegarExterno, deslizar, desmontar: () => act(() => { raiz.unmount(); }) };
  }

  it("(a) en ?estrategia=e1 pulsar punto activo, deslizar a e2 y aviso a e1 lleva vista, URL, puntos y luz a e1", async () => {
    const h = await montarMias("estrategia=e1");
    expect(h.puntos()[0]!.getAttribute("aria-current")).toBe("page");
    // Pulsar el punto ya activo no deja ninguna marca atascada.
    act(() => { h.puntos()[0]!.click(); });
    await h.renderizar();
    // Deslizar a e2.
    await h.deslizar(346);
    expect(h.puntos()[1]!.getAttribute("aria-current")).toBe("page");
    expect(h.lg.style.getPropertyValue("--mi-luz-color")).toBe("#3B5BDB");
    expect(PARAMS.get("estrategia")).toBe("e2");

    // Aviso navega de vuelta a e1.
    await h.navegarExterno("estrategia=e1");
    expect(PARAMS.get("estrategia")).toBe("e1");
    expect(h.puntos()[0]!.getAttribute("aria-current")).toBe("page");
    expect(h.lg.style.getPropertyValue("--mi-luz-color")).toBe("#2F7D4F");
    expect(h.scrolls.at(-1)).toBe(0);
    h.desmontar();
  });

  it("(b) deslizamiento rapido e1 -> e2 -> e3 y aviso a e1 sincroniza vista, scroll, puntos y luz", async () => {
    const h = await montarMias("estrategia=e1");
    await h.deslizar(346);
    await h.deslizar(692);
    expect(h.puntos()[2]!.getAttribute("aria-current")).toBe("page");
    expect(h.lg.style.getPropertyValue("--mi-luz-color")).toBe("#C92A2A");

    await h.navegarExterno("estrategia=e1");
    expect(h.puntos()[0]!.getAttribute("aria-current")).toBe("page");
    expect(h.lg.style.getPropertyValue("--mi-luz-color")).toBe("#2F7D4F");
    expect(h.scrolls.at(-1)).toBe(0);
    h.desmontar();
  });

  it("(c) Mias movil en e2 abre un aviso a e1 y mueve scroll, puntos y luz a e1", async () => {
    const h = await montarMias("estrategia=e2");
    expect(h.puntos()[1]!.getAttribute("aria-current")).toBe("page");
    expect(h.lg.style.getPropertyValue("--mi-luz-color")).toBe("#3B5BDB");

    await h.navegarExterno("estrategia=e1");
    expect(h.puntos()[0]!.getAttribute("aria-current")).toBe("page");
    expect(h.lg.style.getPropertyValue("--mi-luz-color")).toBe("#2F7D4F");
    expect(h.scrolls.at(-1)).toBe(0);
    h.desmontar();
  });

  it("(d) atras del navegador tras deslizar vuelve a la pagina de la URL", async () => {
    const h = await montarMias("estrategia=e1");
    await h.deslizar(346);
    expect(h.puntos()[1]!.getAttribute("aria-current")).toBe("page");
    // Atras devuelve la URL sin parametro (pagina inicial e1).
    await h.navegarExterno("");
    expect(h.puntos()[0]!.getAttribute("aria-current")).toBe("page");
    expect(h.lg.style.getPropertyValue("--mi-luz-color")).toBe("#2F7D4F");
    expect(h.scrolls.at(-1)).toBe(0);
    h.desmontar();
  });

  it("(f) pulsar el punto lejano e3 no pasa por e2", async () => {
    const h = await montarMias("estrategia=e1");
    replaceSpy.mockClear();
    // Sin scroll instantaneo en jsdom: simula eventos intermedios del scroll suave.
    h.pag.scrollTo = vi.fn();
    act(() => { h.puntos()[2]!.click(); });
    await h.renderizar();
    Object.defineProperty(h.pag, "scrollLeft", { get: () => 346, set: () => {}, configurable: true });
    act(() => { h.pag.dispatchEvent(new Event("scroll")); });
    await h.renderizar();
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenCalledWith("/mias?estrategia=e3", { scroll: false });
    expect(h.puntos()[2]!.getAttribute("aria-current")).toBe("page");
    expect(h.lg.style.getPropertyValue("--mi-luz-color")).toBe("#C92A2A");
    h.desmontar();
  });

  it("(g) pasar de Seguimiento a Estrategias borra empresa, pos y tab y conserva el resto", async () => {
    PARAMS = new URLSearchParams("vista=seguimiento&cartera=c1&pos=1&tab=empresa&empresa=KO&otro=1");
    replaceSpy.mockClear();
    const lg = document.createElement("div");
    lg.className = "lg";
    const mount = document.createElement("div");
    lg.appendChild(mount);
    document.body.appendChild(lg);
    const raiz = createRoot(mount);
    await act(async () => {
      raiz.render(
        <NextIntlClientProvider locale="es" messages={esMessages}>
          <Mias />
        </NextIntlClientProvider>,
      );
    });
    expect(lg.querySelector(".sg-mock")).not.toBeNull();
    const estrategias = [...lg.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => b.textContent?.trim() === "Estrategias")!;
    act(() => { estrategias.click(); });
    expect(replaceSpy).toHaveBeenCalledWith("/mias?otro=1", { scroll: false });
    expect(PARAMS.get("otro")).toBe("1");
    expect(PARAMS.get("vista")).toBeNull();
    expect(PARAMS.get("empresa")).toBeNull();
    expect(PARAMS.get("pos")).toBeNull();
    expect(PARAMS.get("tab")).toBeNull();
    expect(PARAMS.get("cartera")).toBeNull();
    act(() => { raiz.unmount(); });
    lg.remove();
  });

  it("(h) sin medida resuelta no pinta la vista movil ni deja la pantalla vacia; en escritorio pinta el panel", async () => {
    mediaMock.valor = null;
    const mount = () => {
      const lg = document.createElement("div");
      lg.className = "lg";
      const hijo = document.createElement("div");
      lg.appendChild(hijo);
      document.body.appendChild(lg);
      const raiz = createRoot(hijo);
      return { lg, raiz };
    };
    const a = mount();
    await act(async () => {
      a.raiz.render(
        <NextIntlClientProvider locale="es" messages={esMessages}>
          <Mias />
        </NextIntlClientProvider>,
      );
    });
    expect(a.lg.querySelector(".mi-esq")).not.toBeNull();
    expect(a.lg.querySelector(".mi-desk")).toBeNull();
    expect(a.lg.querySelector(".mi-movil")).toBeNull();
    act(() => { a.raiz.unmount(); });
    a.lg.remove();

    mediaMock.valor = true;
    const b = mount();
    await act(async () => {
      b.raiz.render(
        <NextIntlClientProvider locale="es" messages={esMessages}>
          <Mias />
        </NextIntlClientProvider>,
      );
    });
    expect(b.lg.querySelector(".mi-desk")).not.toBeNull();
    expect(b.lg.querySelector(".mi-movil")).toBeNull();
    act(() => { b.raiz.unmount(); });
    b.lg.remove();
  });
});

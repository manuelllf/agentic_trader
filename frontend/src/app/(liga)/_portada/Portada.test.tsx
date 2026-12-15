// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ valor: "fuera" as "cargando" | "fuera" | "dentro" }));
vi.mock("../_sesion/SesionContext", () => ({ useRedirigirSiHaySesion: () => sesion.valor }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("./portada.css", () => ({}));
vi.mock("../_ui/marco-publico.css", () => ({}));
vi.mock("@/components/selector-idioma.css", () => ({}));
vi.mock("@/components/aviso-idioma.css", () => ({}));
vi.mock("./globo/motor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./globo/motor")>();
  class GloboMock {
    encender = vi.fn();
    destruir = vi.fn();
  }
  return { ...actual, Globo: GloboMock };
});
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({ href, children, ...resto }: { href: string; children?: unknown }) =>
      React.createElement("a", { href, ...resto }, children as never),
  };
});

import esAccount from "@vennett/textos/messages/es/account.json";
import esBlog from "@vennett/textos/messages/es/blog.json";
import esBuilder from "@vennett/textos/messages/es/builder.json";
import esCommon from "@vennett/textos/messages/es/common.json";
import esEstrategias from "@vennett/textos/messages/es/estrategias.json";
import esLanding from "@vennett/textos/messages/es/landing.json";
import enAccount from "@vennett/textos/messages/en/account.json";
import enBlog from "@vennett/textos/messages/en/blog.json";
import enBuilder from "@vennett/textos/messages/en/builder.json";
import enCommon from "@vennett/textos/messages/en/common.json";
import enEstrategias from "@vennett/textos/messages/en/estrategias.json";
import enLanding from "@vennett/textos/messages/en/landing.json";
import type { EstadoCriptico } from "@/lib/criptico/estado";
import type { PortadaDemo } from "@/lib/liga/portada";
import { Portada } from "./Portada";
import type { ArticuloPortada } from "./Secciones";

const MENSAJES = {
  es: { ...esAccount, ...esBlog, ...esBuilder, ...esCommon, ...esEstrategias, ...esLanding },
  en: { ...enAccount, ...enBlog, ...enBuilder, ...enCommon, ...enEstrategias, ...enLanding },
};

const N = 5692;
const VACIO = "0".repeat(Math.ceil(N / 4));
const estilo = (pasan: number) => ({
  pasan,
  mapa: VACIO,
  cinco: [
    ["MU", "Micron Technology", 14, 82.7],
    ["SKHY", "SK hynix", 13, 81.8],
    ["FSM", "Fortuna Mining", 1800, 79.8],
    ["AU", "AngloGold Ashanti", 372, 79],
    ["SQM", "Sociedad Química y Minera", 680, 78.6],
  ].map(([ticker, nombre, rango, nota]) => ({
    ticker: ticker as string,
    nombre: nombre as string,
    rango: rango as number,
    nota: nota as number,
  })),
  reglas: [{ clave: "rentables", params: { roe_pct: 15 }, detalle: "ROE de al menos 15 %" }],
});

const DEMO: PortadaDemo = {
  foto_id: 2,
  notas_del: "2026-11-30T22:00:00+00:00",
  total: N,
  anillos: [{ rango: 162, musd: 100000 }, { rango: 900, musd: 10000 }, { rango: 2508, musd: 1000 }],
  estilos: Object.fromEntries(
    ["calidad", "dividendo", "crecimiento", "maduros", "balance", "castigadas", "pequenas"].map((c, i) => [c, estilo(412 - i * 10)]),
  ),
  semana: {
    dia_inicio: "2026-11-16",
    dia_fin: "2026-11-20",
    sp: -8.6,
    casa: [
      { casa: "alpha", rentabilidad: -10.2, dif_sp: -1.6, puntos: 0 },
      { casa: "lambda", rentabilidad: -18.5, dif_sp: -9.9, puntos: 0 },
      { casa: "omega", rentabilidad: -49.2, dif_sp: -40.6, puntos: 0 },
    ],
  },
};

const HOY: EstadoCriptico = { tipo: "hoy", id: 7, longitud: 6, pista: "Lo que se lleva abraza el noreste y tiene cara y cruz", numero: 39, nivel: "media" };
const ARTICULOS: ArticuloPortada[] = [
  { slug: "alpha-vendio-nvda", titulo: "Alpha vendió Nvidia", publicado_en: "2026-11-24T10:00:00Z" },
  { slug: "nvda-10q", titulo: "Nvidia presentó su 10-Q", publicado_en: "2026-12-09T10:00:00Z" },
];

function pintarSsr({ demo = DEMO, criptico = HOY, articulos = ARTICULOS, idioma = "es" }: {
  demo?: PortadaDemo | null; criptico?: EstadoCriptico; articulos?: ArticuloPortada[]; idioma?: "es" | "en";
} = {}) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <NextIntlClientProvider locale={idioma} messages={MENSAJES[idioma]} timeZone="Europe/Madrid">
      <Portada demo={demo} criptico={criptico} articulos={articulos} />
    </NextIntlClientProvider>,
  );
  return host;
}

describe("Portada", () => {
  let contenedor: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    sesion.valor = "fuera";
    contenedor = document.createElement("div");
    document.body.append(contenedor);
    root = createRoot(contenedor);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });

  afterEach(() => {
    act(() => root.unmount());
    contenedor.remove();
    vi.unstubAllGlobals();
  });

  function montar({ demo = DEMO, criptico = HOY, articulos = ARTICULOS, idioma = "es" }: {
    demo?: PortadaDemo | null; criptico?: EstadoCriptico; articulos?: ArticuloPortada[]; idioma?: "es" | "en";
  } = {}) {
    act(() => {
      root.render(
        <NextIntlClientProvider locale={idioma} messages={MENSAJES[idioma]} timeZone="Europe/Madrid">
          <Portada demo={demo} criptico={criptico} articulos={articulos} />
        </NextIntlClientProvider>,
      );
    });
  }

  it("con sesión no pinta nada: va a la liga", () => {
    sesion.valor = "dentro";
    expect(pintarSsr().innerHTML).toBe("");
  });

  it.each(["es", "en"] as const)("pinta cabecera pública, pie público, un único h1 y tres garantías en %s", (idioma) => {
    sesion.valor = "cargando";
    const el = pintarSsr({ idioma });
    expect(el.querySelectorAll("header.cp-cab")).toHaveLength(1);
    expect(el.querySelectorAll("footer.pp")).toHaveLength(1);
    expect(el.querySelectorAll("h1")).toHaveLength(1);
    expect(el.querySelectorAll(".garantias li")).toHaveLength(3);
    const ctaProbar = el.querySelector('.hero-texto a.btn.pri');
    expect(ctaProbar?.getAttribute("href")).toBe("#tu-idea");
    const ctaEstrategias = el.querySelector('.hero-texto a.btn:not(.pri)');
    expect(ctaEstrategias?.getAttribute("href")).toBe(idioma === "en" ? "/en/estrategias" : "/estrategias");
    expect(el.querySelector(".mock-pie")?.textContent).toBe(idioma === "en" ? "Illustrative example" : "Ejemplo ilustrativo");
  });

  it("selector de estilos funciona como radiogroup accesible por teclado y actualiza el enlace al estilo", () => {
    montar();
    const radios = [...contenedor.querySelectorAll<HTMLButtonElement>('.estilos[role="radiogroup"] [role="radio"]')];
    expect(radios).toHaveLength(7);
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(radios[0].tabIndex).toBe(0);
    expect(radios[1].tabIndex).toBe(-1);

    const verEstilo = () => contenedor.querySelector('.demo-panel a.btn')?.getAttribute("href");
    expect(verEstilo()).toBe("/estrategias/estrategia-calidad");

    act(() => {
      radios[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(radios[1].getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[1]);
    expect(verEstilo()).toBe("/estrategias/estrategia-dividendo");

    // Desde el primero hacia arriba salta al último (cíclico).
    act(() => {
      radios[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    act(() => {
      radios[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(radios[6].getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[6]);
    expect(verEstilo()).toBe("/estrategias/estrategia-pequenas");
  });

  it("la criba cambia N entre 3, 5, 7 y 10 con avisos en 3 y 10", () => {
    montar();
    const botonesN = [...contenedor.querySelectorAll<HTMLButtonElement>('.criba-n[role="group"] button')];
    expect(botonesN.map((b) => b.textContent)).toEqual(["3", "5", "7", "10"]);
    expect(botonesN[1].getAttribute("aria-pressed")).toBe("true");
    expect(contenedor.querySelectorAll(".cinco li")).toHaveLength(5);
    expect(contenedor.querySelector(".criba-aviso")).toBeNull();

    act(() => botonesN[0].click());
    expect(botonesN[0].getAttribute("aria-pressed")).toBe("true");
    expect(contenedor.querySelectorAll(".cinco li")).toHaveLength(3);
    expect(contenedor.querySelector(".criba-aviso")?.textContent).toContain("Con 3 empresas");

    act(() => botonesN[3].click());
    expect(botonesN[3].getAttribute("aria-pressed")).toBe("true");
    expect(contenedor.querySelectorAll(".cinco li")).toHaveLength(10);
    expect(contenedor.querySelector(".criba-aviso")?.textContent).toContain("Con 10 empresas");
  });

  it.each(["es", "en"] as const)("las filas de la casa enlazan sin descripción y enlazan a la clasificación en %s", (idioma) => {
    const el = pintarSsr({ idioma });
    const prefijo = idioma === "en" ? "/en" : "";
    const filas = [...el.querySelectorAll("a.fila-casa")];
    expect(filas.map((f) => f.getAttribute("href"))).toEqual([
      `${prefijo}/estrategias/alpha-agente-ia`,
      `${prefijo}/estrategias/omega-caidas-fuertes`,
      `${prefijo}/estrategias/lambda-puntuacion`,
    ]);
    expect(filas.map((f) => f.querySelector(".fc-texto b")?.textContent)).toEqual(["Alpha", "Omega", "Lambda"]);
    expect(filas.every((f) => f.querySelectorAll(".fc-texto > *").length === 2)).toBe(true);
    expect(el.querySelector(".nota-casa a")?.getAttribute("href")).toBe(`${prefijo}/liga`);
  });

  it("muestra la semana real si llega del backend y semana de ejemplo ilustrativo si no llega", () => {
    const real = pintarSsr();
    expect(real.querySelector("#semana-t")?.textContent).toBe("La semana pasada, ninguna de las tres de Vennett batió al S&P 500");
    expect(real.querySelector("#semana")?.textContent).toContain("El S&P 500 cayó un 8,6 % del 16 al 20 de noviembre.");

    const ejemplo = pintarSsr({ demo: { ...DEMO, semana: null } });
    expect(ejemplo.querySelector("#semana-t")?.textContent).toBe("La semana pasada, una de las tres de Vennett batió al S&P 500");
    expect(ejemplo.querySelector("#semana .nota")?.textContent).toContain("Ejemplo ilustrativo");
  });

  it.each(["es", "en"] as const)("enlaza boletín y crucigrama en %s", (idioma) => {
    const el = pintarSsr({ idioma });
    const prefijo = idioma === "en" ? "/en" : "";
    expect([...el.querySelectorAll("#blog a.tarjeta.art")].map((a) => a.getAttribute("href"))).toEqual([
      `${prefijo}/blog/alpha-vendio-nvda`,
      `${prefijo}/blog/nvda-10q`,
    ]);
    expect(el.querySelectorAll("#crucigrama .casilla")).toHaveLength(6);
    expect([...el.querySelectorAll("#crucigrama .acciones a")].map((a) => a.getAttribute("href"))).toEqual([
      `${prefijo}/criptico`,
      `${prefijo}/criptico/archivo`,
    ]);
  });

  it("sin datos de la demo no pinta canvas pero sí hero, estilos, criba ilustrativa y semana ilustrativa", () => {
    const el = pintarSsr({ demo: null });
    expect(el.querySelector("h1")?.textContent).toBe("Escribe tu idea. Vennett la pone a prueba contra el S&P 500.");
    expect(el.querySelector("canvas")).toBeNull();
    expect(el.querySelectorAll('.estilos [role="radio"]')).toHaveLength(7);
    expect(el.querySelector(".criba .nota")?.textContent).toContain("Ejemplo ilustrativo");
  });
});

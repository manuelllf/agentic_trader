// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ valor: "fuera" as "cargando" | "fuera" | "dentro" }));
const globoMock = vi.hoisted(() => ({
  encender: vi.fn(),
  senalar: vi.fn(),
  destruir: vi.fn(),
}));
const navegacion = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("../_sesion/SesionContext", () => ({ useRedirigirSiHaySesion: () => sesion.valor }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: navegacion.push, replace: vi.fn() }) }));
vi.mock("./portada.css", () => ({}));
vi.mock("../_ui/marco-publico.css", () => ({}));
vi.mock("@/components/selector-idioma.css", () => ({}));
vi.mock("@/components/aviso-idioma.css", () => ({}));
vi.mock("./globo/motor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./globo/motor")>();
  class GloboMock {
    encender = globoMock.encender;
    senalar = globoMock.senalar;
    destruir = globoMock.destruir;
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
import esCriptico from "@vennett/textos/messages/es/criptico.json";
import esEstrategias from "@vennett/textos/messages/es/estrategias.json";
import esLanding from "@vennett/textos/messages/es/landing.json";
import esPantallas from "@vennett/textos/messages/es/pantallas.json";
import enAccount from "@vennett/textos/messages/en/account.json";
import enBlog from "@vennett/textos/messages/en/blog.json";
import enBuilder from "@vennett/textos/messages/en/builder.json";
import enCommon from "@vennett/textos/messages/en/common.json";
import enCriptico from "@vennett/textos/messages/en/criptico.json";
import enEstrategias from "@vennett/textos/messages/en/estrategias.json";
import enLanding from "@vennett/textos/messages/en/landing.json";
import enPantallas from "@vennett/textos/messages/en/pantallas.json";
import type { EstadoCriptico } from "@/lib/criptico/estado";
import type { PortadaDemo } from "@/lib/liga/portada";
import { Portada } from "./Portada";
import type { ArticuloPortada } from "./Secciones";

const MENSAJES = {
  es: { ...esAccount, ...esBlog, ...esBuilder, ...esCommon, ...esCriptico, ...esEstrategias, ...esLanding, ...esPantallas },
  en: { ...enAccount, ...enBlog, ...enBuilder, ...enCommon, ...enCriptico, ...enEstrategias, ...enLanding, ...enPantallas },
};

const N = 5692;
const VACIO = "0".repeat(Math.ceil(N / 4));
const DIEZ_EMPRESAS = [
  ["MU", "Micron Technology", 14, 82.7],
  ["SKHY", "SK hynix", 13, 81.8],
  ["FSM", "Fortuna Mining", 1800, 79.8],
  ["AU", "AngloGold Ashanti", 372, 79],
  ["SQM", "Sociedad Química y Minera", 680, 78.6],
  ["NEM", "Newmont", 210, 78.1],
  ["KGC", "Kinross Gold", 490, 77.4],
  ["GFI", "Gold Fields", 520, 76.9],
  ["AEM", "Agnico Eagle Mines", 155, 76.3],
  ["WPM", "Wheaton Precious Metals", 230, 75.8],
].map(([ticker, nombre, rango, nota]) => ({
  ticker: ticker as string,
  nombre: nombre as string,
  rango: rango as number,
  nota: nota as number,
}));

const estilo = (pasan: number, cuantas = DIEZ_EMPRESAS.length) => {
  const elegidas = DIEZ_EMPRESAS.slice(0, cuantas);
  return {
    pasan,
    mapa: VACIO,
    cinco: elegidas.slice(0, 5),
    elegidas,
    reglas: [{ clave: "rentables", params: { roe_pct: 15 }, detalle: "ROE de al menos 15 %" }],
  };
};

const DEMO: PortadaDemo = {
  foto_id: 2,
  notas_del: "2026-11-30T22:00:00+00:00",
  total: N,
  anillos: [{ rango: 162, musd: 100000 }, { rango: 900, musd: 10000 }, { rango: 2508, musd: 1000 }],
  estilos: Object.fromEntries(
    ["calidad", "dividendo", "crecimiento", "maduros", "balance", "castigadas", "pequenas", "defensivas"].map((c, i) => [c, estilo(412 - i * 10)]),
  ),
  semana: {
    dia_inicio: "2026-11-16",
    dia_fin: "2026-11-20",
    sp: -8.6,
    casa: [
      { casa: "alpha", rentabilidad: -10.2, dif_sp: -1.6 },
      { casa: "lambda", rentabilidad: -18.5, dif_sp: -9.9 },
      { casa: "omega", rentabilidad: -49.2, dif_sp: -40.6 },
    ],
  },
  casa_acumulada: [
    { casa: "alpha", acumulado: 10.5, sp_acumulado: 4, dif_sp_acumulada: 6.5,
      desde: "2026-10-02", n_jornadas: 3, serie: [
        { dia_fin: "2026-10-09", rentabilidad: 2, sp: 1 },
        { dia_fin: "2026-10-16", rentabilidad: 5, sp: 2 },
        { dia_fin: "2026-10-23", rentabilidad: 10.5, sp: 4 },
      ] },
    { casa: "lambda", acumulado: -2.2, sp_acumulado: 4, dif_sp_acumulada: -6.2,
      desde: "2026-10-02", n_jornadas: 3, serie: [
        { dia_fin: "2026-10-09", rentabilidad: -1, sp: 1 },
        { dia_fin: "2026-10-16", rentabilidad: -2, sp: 2 },
        { dia_fin: "2026-10-23", rentabilidad: -2.2, sp: 4 },
      ] },
    { casa: "omega", acumulado: 1, sp_acumulado: 4, dif_sp_acumulada: -3,
      desde: "2026-10-02", n_jornadas: 3, serie: [
        { dia_fin: "2026-10-09", rentabilidad: 0.5, sp: 1 },
        { dia_fin: "2026-10-16", rentabilidad: 1.2, sp: 2 },
        { dia_fin: "2026-10-23", rentabilidad: 1, sp: 4 },
      ] },
  ],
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
    globoMock.encender.mockClear();
    globoMock.senalar.mockClear();
    globoMock.destruir.mockClear();
    navegacion.push.mockClear();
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
    const bajada = el.querySelector(".hero-texto .bajada")?.textContent ?? "";
    expect(bajada).toContain(idioma === "en" ? "more than 5,500 companies" : "más de 5.500 empresas");
    const ctaProbar = el.querySelector('.hero-texto a.btn.pri');
    expect(ctaProbar?.getAttribute("href")).toBe("#tu-idea");
    const ctaEstrategias = el.querySelector('.hero-texto a.btn:not(.pri)');
    expect(ctaEstrategias?.getAttribute("href")).toBe(idioma === "en" ? "/en/strategies" : "/estrategias");
    expect(el.querySelector("#pantallas")).toBeNull();
    expect(el.querySelector('footer.pp a[href="' + (idioma === "en" ? "/en/screener" : "/screener") + '"]')).not.toBeNull();
    expect(el.querySelector(".mock-pie")).toBeNull();
    const cifras = [...el.querySelectorAll(".mock .cuadro-resultado-cifras b")].map((b) => b.textContent);
    expect(cifras).toEqual(idioma === "en" ? ["5,692", "412", "5"] : ["5.692", "412", "5"]);
  });

  it("selector de estilos funciona como radiogroup accesible por teclado y actualiza el enlace al estilo", () => {
    montar();
    const radios = [...contenedor.querySelectorAll<HTMLButtonElement>('.estilos[role="radiogroup"] [role="radio"]')];
    expect(radios).toHaveLength(8);
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(radios[0].tabIndex).toBe(0);
    expect(radios[1].tabIndex).toBe(-1);

    const verEstilo = () => contenedor.querySelector('.demo-panel a.btn:not(.pri)')?.getAttribute("href");
    const crearEstilo = () => contenedor.querySelector('.demo-panel a.btn.pri')?.getAttribute("href");
    expect(verEstilo()).toBe("/estrategias/estrategia-calidad");
    expect(crearEstilo()).toBe("/registrar?next=%2Fcrear%3Festilo%3Dcalidad");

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
    expect(radios[7].getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[7]);
    expect(verEstilo()).toBe("/estrategias/estrategia-defensivas");
  });

  it("la criba cambia N entre 3, 5, 7 y 10 con empresas reales y actualiza el globo", () => {
    montar();
    const botonesN = [...contenedor.querySelectorAll<HTMLButtonElement>('.criba-n[role="group"] button')];
    const nombresFilas = () => [...contenedor.querySelectorAll(".cinco li span")].map((s) => s.textContent);

    expect(botonesN.map((b) => b.textContent)).toEqual(["3", "5", "7", "10"]);
    expect(botonesN.every((b) => b.getAttribute("aria-disabled") === null)).toBe(true);
    expect(botonesN[1].getAttribute("aria-pressed")).toBe("true");
    expect(nombresFilas()).toEqual(DIEZ_EMPRESAS.slice(0, 5).map((e) => e.nombre));
    expect(contenedor.querySelector(".criba-aviso")).toBeNull();
    expect(globoMock.encender).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      DIEZ_EMPRESAS.slice(0, 5).map(({ ticker, rango }) => ({ ticker, rango })),
      412,
    );

    act(() => botonesN[0].click());
    expect(botonesN[0].getAttribute("aria-pressed")).toBe("true");
    expect(nombresFilas()).toEqual(DIEZ_EMPRESAS.slice(0, 3).map((e) => e.nombre));
    expect(contenedor.querySelector(".criba-aviso")?.textContent).toContain("Con 3 empresas");
    expect(globoMock.encender).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      DIEZ_EMPRESAS.slice(0, 3).map(({ ticker, rango }) => ({ ticker, rango })),
      412,
    );

    act(() => botonesN[2].click());
    expect(botonesN[2].getAttribute("aria-pressed")).toBe("true");
    expect(nombresFilas()).toEqual(DIEZ_EMPRESAS.slice(0, 7).map((e) => e.nombre));
    expect(contenedor.querySelector(".criba-aviso")).toBeNull();
    expect(globoMock.encender).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      DIEZ_EMPRESAS.slice(0, 7).map(({ ticker, rango }) => ({ ticker, rango })),
      412,
    );

    act(() => botonesN[3].click());
    expect(botonesN[3].getAttribute("aria-pressed")).toBe("true");
    expect(nombresFilas()).toEqual(DIEZ_EMPRESAS.map((e) => e.nombre));
    expect(contenedor.querySelector(".criba-aviso")?.textContent).toContain("Con 10 empresas");
    expect(contenedor.querySelector(".criba .nota")?.textContent).toContain("30 de noviembre");
    expect(globoMock.encender).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      DIEZ_EMPRESAS.map(({ ticker, rango }) => ({ ticker, rango })),
      412,
    );

    const septimaFila = contenedor.querySelectorAll<HTMLLIElement>(".cinco li")[6];
    act(() => septimaFila.click());
    expect(globoMock.senalar).toHaveBeenCalledWith(6, -1);
  });

  it("si un estilo trae menos empresas que las opciones de N, muestra solo las reales y deshabilita las opciones imposibles", () => {
    const demoCorta: PortadaDemo = {
      ...DEMO,
      estilos: { ...DEMO.estilos, calidad: estilo(4, 4) },
    };
    montar({ demo: demoCorta });

    const botonesN = [...contenedor.querySelectorAll<HTMLButtonElement>('.criba-n[role="group"] button')];
    expect(botonesN[0].getAttribute("aria-disabled")).toBeNull();
    expect(botonesN[1].getAttribute("aria-disabled")).toBe("true");
    expect(botonesN[2].getAttribute("aria-disabled")).toBe("true");
    expect(botonesN[3].getAttribute("aria-disabled")).toBe("true");

    const avisoId = botonesN[1].getAttribute("aria-describedby");
    expect(avisoId).toBeTruthy();
    expect(document.getElementById(avisoId!)?.textContent).toContain("4 empresas disponibles");
    expect([...contenedor.querySelectorAll(".cinco li span")].map((s) => s.textContent)).toEqual(
      DIEZ_EMPRESAS.slice(0, 4).map((e) => e.nombre),
    );
    expect(globoMock.encender).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      DIEZ_EMPRESAS.slice(0, 4).map(({ ticker, rango }) => ({ ticker, rango })),
      4,
    );

    // Pulsar una opción deshabilitada no cambia la selección ni inventa filas.
    act(() => botonesN[3].click());
    expect(contenedor.querySelectorAll(".cinco li")).toHaveLength(4);

    // Pulsar una opción válida (3) sí recorta a 3 y actualiza el globo.
    act(() => botonesN[0].click());
    expect(botonesN[0].getAttribute("aria-pressed")).toBe("true");
    expect(contenedor.querySelectorAll(".cinco li")).toHaveLength(3);
    expect(globoMock.encender).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      DIEZ_EMPRESAS.slice(0, 3).map(({ ticker, rango }) => ({ ticker, rango })),
      4,
    );
  });

  it.each(["es", "en"] as const)("las filas de la casa enlazan sin descripción y enlazan a la clasificación en %s", (idioma) => {
    const el = pintarSsr({ idioma });
    const prefijo = idioma === "en" ? "/en" : "";
    const filas = [...el.querySelectorAll("a.fila-casa")];
    expect(filas.map((f) => f.getAttribute("href"))).toEqual(idioma === "en" ? [
      `${prefijo}/strategies/alpha-ai-agent`,
      `${prefijo}/strategies/omega-sharp-drops`,
      `${prefijo}/strategies/lambda-score`,
    ] : [
      "/estrategias/alpha-agente-ia",
      "/estrategias/omega-caidas-fuertes",
      "/estrategias/lambda-puntuacion",
    ]);
    expect(filas.map((f) => f.querySelector(".fc-texto b")?.textContent)).toEqual(["Alpha", "Omega", "Lambda"]);
    expect(filas.every((f) => f.querySelectorAll(".fc-texto > *").length === 2)).toBe(true);
    expect(filas[0].querySelector(".fc-cifras b")?.textContent).toContain(idioma === "en" ? "+10.5%" : "+10,5");
    expect(filas[0].querySelector(".fc-cifras small")?.textContent).toContain(idioma === "en"
      ? "vs S&P 500 +6.5" : "frente al S&P 500 +6,5");
    expect(filas[0].querySelector(".fc-periodo")?.textContent).toBe(idioma === "en"
      ? "since October 2, 3 rounds · S&P 500 +4.0%" : "desde 2 de octubre, 3 jornadas · S&P 500 +4,0\u00a0%");
    expect(filas[0].querySelector(".fc-periodo")?.parentElement).toBe(filas[0]);
    expect(el.querySelectorAll(".fila-casa .horquilla-mini")).toHaveLength(3);
    expect(el.querySelector(".nota-casa a")?.getAttribute("href")).toBe(`${prefijo}/liga`);
    expect(el.querySelector(".nota-casa")?.textContent).not.toContain(idioma === "en" ? "+4.0" : "+4,0");
  });

  it("muestra el S&P 500 de cada casa en su propio periodo cuando empiezan en fechas distintas", () => {
    const demoDistintos: PortadaDemo = {
      ...DEMO,
      casa_acumulada: [
        { casa: "alpha", acumulado: 5.0, sp_acumulado: 1.5, dif_sp_acumulada: 3.5,
          desde: "2026-12-04", n_jornadas: 1, serie: [
            { dia_fin: "2026-12-11", rentabilidad: 5.0, sp: 1.5 },
          ] },
        { casa: "lambda", acumulado: -2.2, sp_acumulado: 4.0, dif_sp_acumulada: -6.2,
          desde: "2026-10-02", n_jornadas: 3, serie: [
            { dia_fin: "2026-10-09", rentabilidad: -1, sp: 1 },
            { dia_fin: "2026-10-16", rentabilidad: -2, sp: 2 },
            { dia_fin: "2026-10-23", rentabilidad: -2.2, sp: 4 },
          ] },
        { casa: "omega", acumulado: 1.0, sp_acumulado: 4.0, dif_sp_acumulada: -3.0,
          desde: "2026-10-02", n_jornadas: 3, serie: [
            { dia_fin: "2026-10-09", rentabilidad: 0.5, sp: 1 },
            { dia_fin: "2026-10-16", rentabilidad: 1.2, sp: 2 },
            { dia_fin: "2026-10-23", rentabilidad: 1, sp: 4 },
          ] },
      ],
    };
    const el = pintarSsr({ demo: demoDistintos, idioma: "es" });
    const filas = [...el.querySelectorAll("a.fila-casa")];
    expect(filas[0].querySelector(".fc-periodo")?.textContent).toContain("+1,5");
    expect(filas[1].querySelector(".fc-periodo")?.textContent).toContain("+4,0");
    expect(filas[2].querySelector(".fc-periodo")?.textContent).toContain("+4,0");
    expect(el.querySelector(".nota-casa")?.textContent).not.toContain("+1,5");
    expect(el.querySelector(".nota-casa")?.textContent).not.toContain("+4,0");
  });

  it("no muestra cifras inventadas y usa las reales de la demo", () => {
    const el = pintarSsr();
    const html = el.innerHTML;
    for (const inventada of ["14,2 %", "12,4 %", "11,8", "9,3 %", "3,1"]) {
      expect(html).not.toContain(inventada);
    }
    expect(html).not.toContain("Ejemplo ilustrativo");
    const hero = [...el.querySelectorAll(".mock .cuadro-resultado-cifras b")].map((b) => b.textContent);
    expect(hero).toEqual(["5.692", "412", "5"]);
    const filas = [...el.querySelectorAll("a.fila-casa")];
    expect(filas[1].querySelector(".fc-cifras b")?.textContent).toContain("+1,0");
    expect(filas[2].querySelector(".fc-cifras b")?.textContent).toContain("−2,2");
  });

  it("muestra el problema antes de la demo y la confianza con datos reales", () => {
    const el = pintarSsr();
    expect(el.querySelector("#problema-t")?.textContent).toBe("Probar tu idea no debería exigir un bróker.");
    expect(el.querySelector("#confianza-t")?.textContent).toBe("Sin conectar tu banco ni tu bróker.");
    expect(el.querySelectorAll("#confianza img")).toHaveLength(0);
    expect(el.querySelector(".confianza-tarjeta")?.getAttribute("aria-label")).toBe("Tarjeta oscura con el recuento real de empresas que pasan cada estilo");
    expect(el.querySelector(".confianza-pill")).toBeNull();
    expect(el.querySelector(".confianza-chips span")?.textContent).toBe("Sin banco ni bróker");
    expect(el.querySelector(".confianza-marca")?.getAttribute("aria-label")).toBe("Vennett");
    expect(el.querySelectorAll(".confianza-fila")).toHaveLength(3);
    expect(el.querySelector(".confianza-fila .cf-nombre")?.textContent).toBe("Calidad a precio razonable");
    const valores = [...el.querySelectorAll(".confianza-fila .cf-valor")].map((v) => v.textContent);
    expect(valores).toEqual(["412", "402", "392"]);
    expect(el.querySelector(".confianza-fila .cf-barra i")?.getAttribute("style")).toContain("width:100%");
    expect(el.querySelector(".confianza-pie")?.textContent).toBe("Recuento real de empresas que pasan cada filtro en la foto activa.");
    expect(el.querySelector("#semana")).toBeNull();
  });

  it("ofrece el campo de idea propia junto a los ejemplos", () => {
    const el = pintarSsr();
    const campo = el.querySelector<HTMLInputElement>(".idea-propia input");
    expect(campo?.getAttribute("placeholder")).toBe("Escribe tu idea");
    expect(campo?.hasAttribute("disabled")).toBe(false);
    const boton = el.querySelector<HTMLButtonElement>(".idea-propia button");
    expect(boton?.textContent).toBe("Probar mi idea");
    expect(boton?.hasAttribute("disabled")).toBe(true);
    expect(el.querySelector("#estilos-pista")?.textContent).toBe("O prueba uno de estos ejemplos:");
  });

  it("al enviar la idea propia lleva al registro conservando el texto para Crear", () => {
    montar();
    const campo = contenedor.querySelector<HTMLInputElement>(".idea-propia input")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(campo, "  dividendos que no estén caras  ");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const boton = contenedor.querySelector<HTMLButtonElement>(".idea-propia button")!;
    expect(boton.disabled).toBe(false);
    act(() => {
      contenedor.querySelector<HTMLFormElement>(".idea-propia")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(navegacion.push).toHaveBeenCalledWith(
      `/registrar?next=${encodeURIComponent(`/crear?idea=${encodeURIComponent("dividendos que no estén caras")}`)}`,
    );
  });

  it.each(["es", "en"] as const)("explica la semana de la liga y las dudas en su sitio en %s", (idioma) => {
    const el = pintarSsr({ idioma });
    const orden = [...el.querySelectorAll("main section.seccion")].map((s) => s.id || s.getAttribute("aria-labelledby"));
    expect(orden.indexOf("liga-semana")).toBe(orden.indexOf("tu-idea") + 1);
    expect(orden.indexOf("tu-idea")).toBe(orden.indexOf("problema") + 1);
    expect(orden.indexOf("faq")).toBe(orden.indexOf("confianza") + 1);
    expect(el.querySelectorAll("#liga-semana li")).toHaveLength(3);
    expect(el.querySelectorAll("#liga-semana .btn")).toHaveLength(0);
    expect(el.querySelector("#liga-semana a")?.getAttribute("href")).toBe(idioma === "en" ? "/en/how-it-works" : "/como-funciona");
    expect(el.querySelectorAll("#faq details")).toHaveLength(6);
    expect(el.querySelector("#confianza")?.classList.contains("sand")).toBe(false);
    expect(el.querySelectorAll("main .ceja")).toHaveLength(0);
  });

  it.each(["es", "en"] as const)("enlaza tres listas del screener y el índice en %s", (idioma) => {
    const el = pintarSsr({ idioma });
    expect([...el.querySelectorAll("#listas a")].map((a) => a.getAttribute("href"))).toEqual(idioma === "en"
      ? ["/en/screener/cheapest-semiconductor-stocks-vs-sector", "/en/screener/low-pe-us-stocks", "/en/screener/top-rated-sp500-stocks", "/en/screener"]
      : ["/screener/semiconductores-baratas-sector", "/screener/acciones-per-bajo-eeuu", "/screener/mejores-sp500", "/screener"]);
    expect(el.querySelector("#listas")?.textContent).not.toContain("pantalla_");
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
      idioma === "en" ? "/en/criptico/archive" : "/criptico/archivo",
    ]);
    const previa = el.querySelector("#crucigrama .cruci-previa");
    expect(previa?.getAttribute("aria-hidden")).toBe("true");
    expect(previa?.querySelectorAll(".cruci-previa-fila")).toHaveLength(4);
    expect(previa?.querySelectorAll("a, button")).toHaveLength(0);
  });

  it("en estado proximo el crucigrama omite pista y casillas pero mantiene botones y muestra decorativa", () => {
    const el = pintarSsr({ criptico: { tipo: "proximo", fecha: "2026-12-16" } });
    expect(el.querySelector("#crucigrama .pista")).toBeNull();
    expect(el.querySelectorAll("#crucigrama .casilla")).toHaveLength(0);
    expect(el.querySelector("#crucigrama .bajada")?.textContent).toContain("16 de diciembre");
    expect(el.querySelectorAll("#crucigrama .acciones a")).toHaveLength(2);
    expect(el.querySelectorAll("#crucigrama .cruci-previa-fila")).toHaveLength(4);
  });

  it("sin datos de la demo no pinta canvas ni cifras inventadas pero sí hero, estilos y confianza", () => {
    const el = pintarSsr({ demo: null });
    expect(el.querySelector("h1")?.textContent).toBe("Tu idea de inversión, a prueba contra el S&P 500, sin banco ni bróker.");
    expect(el.querySelector(".mock-pie")).toBeNull();
    expect(el.querySelector(".cuadro-resultado-cifras")).toBeNull();
    expect(el.querySelector(".mock .nota")?.textContent).toContain("Sin datos de la foto");
    expect(el.querySelector("canvas")).toBeNull();
    expect(el.querySelectorAll('.estilos [role="radio"]')).toHaveLength(8);
    expect(el.querySelectorAll(".cinco li")).toHaveLength(0);
    expect([...el.querySelectorAll(".criba-num b")].map((b) => b.textContent)).toEqual([
      "Sin datos", "Sin datos", "Sin datos",
    ]);
    expect(el.querySelector(".criba .nota")?.textContent).toContain("Sin datos de la foto");
    expect(el.querySelector("#confianza .confianza-pie")?.textContent).toBe("Recuento real de empresas que pasan cada filtro en la foto activa.");
    expect([...el.querySelectorAll(".confianza-fila .cf-valor")].map((v) => v.textContent)).toEqual([
      "Sin datos", "Sin datos", "Sin datos",
    ]);
    expect([...el.querySelectorAll(".fila-casa .fc-cifras b")].map((b) => b.textContent)).toEqual([
      "Sin datos", "Sin datos", "Sin datos",
    ]);
    expect(el.querySelectorAll(".fila-casa .fc-mini")).toHaveLength(0);
    expect(el.textContent).not.toMatch(/5\.692|412|14,2|12,4/);
  });
});

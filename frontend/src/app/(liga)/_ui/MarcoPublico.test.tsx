// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import account from "@vennett/textos/messages/es/account.json";
import accountEn from "@vennett/textos/messages/en/account.json";
import builder from "@vennett/textos/messages/es/builder.json";
import builderEn from "@vennett/textos/messages/en/builder.json";
import common from "@vennett/textos/messages/es/common.json";
import commonEn from "@vennett/textos/messages/en/common.json";

const ruta = vi.hoisted(() => ({ valor: "/" }));
const sesion = vi.hoisted(() => ({ estado: "fuera" }));
vi.mock("../_sesion/SesionContext", () => ({ useSesion: () => sesion }));
vi.mock("next/navigation", () => ({ usePathname: () => ruta.valor }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children, ...resto }: { href: string; children?: unknown }) =>
    React.createElement("a", { href, ...resto }, children as never) };
});
vi.mock("./marco-publico.css", () => ({}));
vi.mock("@/components/selector-idioma.css", () => ({}));
vi.mock("@/components/aviso-idioma.css", () => ({}));

import { CabeceraPublica } from "./CabeceraPublica";
import { CabeceraPublicaLiga } from "./MarcoPublicoLiga";
import { PiePublico, textoCopyright } from "./PiePublico";

const MENSAJES = { es: { ...account, ...builder, ...common }, en: { ...accountEn, ...builderEn, ...commonEn } };
let root: Root;
let contenedor: HTMLDivElement;

function pintar(idioma: "es" | "en", pagina: string, elemento: React.ReactElement) {
  ruta.valor = pagina;
  act(() => root.render(<NextIntlClientProvider locale={idioma} messages={MENSAJES[idioma]}>{elemento}</NextIntlClientProvider>));
}
const textos = (selector: string) => [...contenedor.querySelectorAll(selector)].map((n) => n.textContent);

beforeEach(() => {
  contenedor = document.createElement("div");
  document.body.append(contenedor);
  root = createRoot(contenedor);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
  act(() => root.unmount());
  contenedor.remove();
  document.body.classList.remove("cp-sin-scroll");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("CabeceraPublica", () => {
  it("lleva icono y nombre de Vennett y el menú de la maqueta en su orden", () => {
    pintar("es", "/", <CabeceraPublica />);
    const marca = contenedor.querySelector("a.wordmark");
    expect(marca?.getAttribute("href")).toBe("/");
    expect(marca?.querySelector('svg[aria-label="Vennett"]')).not.toBeNull();
    expect(textos("nav.cp-nav a")).toEqual(["Inicio", "Estrategias", "Clasificación", "Aprender", "Boletín", "Críptico", "Calculadoras", "Screener"]);
    expect(contenedor.querySelector('nav.cp-nav a[href="/blog"]')?.textContent).toBe("Boletín");
    expect(contenedor.querySelector('nav.cp-nav a[href="/calculadoras"]')).not.toBeNull();
    expect(contenedor.querySelector('nav.cp-nav a[href="/screener"]')).not.toBeNull();
  });

  it("marca la sección actual y no repite Sistema de diseño ni Iconos", () => {
    pintar("es", "/blog/mi-articulo", <CabeceraPublica />);
    expect(contenedor.querySelector('nav.cp-nav a[aria-current="page"]')?.textContent).toBe("Boletín");
    expect(contenedor.textContent).not.toMatch(/Sistema de dise|Iconos/);
  });

  it("ofrece Entrar, Crear una estrategia y el selector de idioma a la derecha", () => {
    pintar("es", "/aprender", <CabeceraPublica />);
    expect(contenedor.querySelector("a.cp-acceso")?.getAttribute("href")).toBe("/entrar");
    expect(contenedor.querySelector("a.cp-acceso")?.textContent).toBe("Entrar");
    expect(contenedor.querySelector("a.cp-crear")?.textContent).toBe("Crear una estrategia");
    expect(contenedor.querySelector("a.cp-crear")?.getAttribute("href")).toBe("/registrar?next=/crear");
    const idiomas = [...contenedor.querySelectorAll(".cp-idioma .selector-idioma a")];
    expect(idiomas.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["EN", "/en/learn"], ["ES", "/aprender"]]);
  });

  it("con sesión cambia Entrar por Cuenta", () => {
    pintar("es", "/aprender", <CabeceraPublica conSesion />);
    expect(contenedor.querySelector("a.cp-acceso")?.textContent).toBe("Cuenta");
    expect(contenedor.querySelector("a.cp-acceso")?.getAttribute("href")).toBe("/cuenta");
  });

  it("en inglés traduce el menú y lleva todo a /en, salvo lo que no tiene versión inglesa", () => {
    pintar("en", "/en/criptico", <CabeceraPublica conSesion />);
    expect(textos("nav.cp-nav a")).toEqual(["Home", "Strategies", "Leaderboard", "Learn", "Newsletter", "Cryptic", "Calculators", "Screener"]);
    expect(contenedor.querySelector('nav.cp-nav a[href="/en/blog"]')).not.toBeNull();
    expect(contenedor.querySelector('nav.cp-nav a[href="/en/screener"]')).not.toBeNull();
    expect(contenedor.querySelector('nav.cp-nav a[aria-current="page"]')?.textContent).toBe("Cryptic");
    expect(contenedor.querySelector("a.wordmark")?.getAttribute("href")).toBe("/en");
    expect(contenedor.querySelector("a.cp-crear")?.getAttribute("href")).toBe("/en/sign-up?next=/crear");
    expect(contenedor.querySelector("a.cp-acceso")?.getAttribute("href")).toBe("/cuenta");
  });

  it("abre la hoja del menú, bloquea el scroll y la cierra con Escape o al pulsar un enlace", () => {
    pintar("es", "/", <CabeceraPublica />);
    const boton = contenedor.querySelector<HTMLButtonElement>("button.cp-menu-btn")!;
    const hoja = contenedor.querySelector<HTMLElement>("#cp-hoja")!;
    expect(hoja.hidden).toBe(true);
    expect(boton.getAttribute("aria-expanded")).toBe("false");
    expect(contenedor.querySelector(".cp-cab.cp-abierta")).toBeNull();
    act(() => boton.click());
    expect(hoja.hidden).toBe(false);
    expect(contenedor.querySelector(".cp-cab.cp-abierta")).not.toBeNull();
    expect(boton.getAttribute("aria-expanded")).toBe("true");
    expect(boton.getAttribute("aria-label")).toBe("Cerrar menú");
    expect(document.body.classList.contains("cp-sin-scroll")).toBe(true);
    expect([...hoja.querySelectorAll("a.cp-fila")].map((a) => a.textContent)).toEqual(
      ["Inicio", "Estrategias", "Clasificación", "Aprender", "Boletín", "Críptico", "Calculadoras", "Screener"]);
    expect(hoja.querySelector('a.cp-fila[href="/screener"]')).not.toBeNull();
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(hoja.hidden).toBe(true);
    expect(document.body.classList.contains("cp-sin-scroll")).toBe(false);
    act(() => boton.click());
    act(() => hoja.querySelector<HTMLAnchorElement>('a[href="/blog"]')!.click());
    expect(hoja.hidden).toBe(true);
  });
});

describe("CabeceraPublicaLiga", () => {
  it.each([["fuera", "/liga", true], ["fuera", "/en/liga", true], ["dentro", "/liga", false],
    ["fuera", "/privadas", false], ["fuera", "/aprender", true], ["dentro", "/aprender", true]])(
    "con sesión %s en %s sale: %s", (estado, pagina, sale) => {
      sesion.estado = estado;
      pintar("es", pagina, <CabeceraPublicaLiga />);
      expect(contenedor.querySelector(".cp-cab") !== null).toBe(sale);
      expect(contenedor.querySelector(".cp-cab.cp-liga") !== null).toBe(sale && !pagina.includes("aprender"));
    });
});

describe("PiePublico", () => {
  it("tiene cuatro grupos sin perder ningún enlace", () => {
    pintar("es", "/", <PiePublico />);
    expect(textos(".pp-grupos .pp-titulo")).toEqual(["Vennett", "Estrategias", "Aprender", "Calculadoras"]);
    const grupo = (n: number) => [...contenedor.querySelectorAll(".pp-grupos nav")[n].querySelectorAll("a")];
    expect(grupo(0).map((a) => a.getAttribute("href"))).toEqual(
      ["/", "/estrategias", "/liga", "/screener", "/privadas", "/quienes-somos", "/politica-editorial", "/contacto"]);
    expect(grupo(1).map((a) => a.textContent)).toEqual(["Alpha", "Omega", "Lambda", "Calidad a precio razonable",
      "Dividendo sostenible", "Crecimiento rentable", "Negocios maduros", "Balance sin deuda", "Castigadas y baratas",
      "Pequeñas con margen", "Defensivas"]);
    expect(grupo(2).map((a) => a.textContent)).toEqual(
      ["Tu primer mes", "Qué es Vennett", "Cómo funciona", "Boletín", "Críptico", "Archivo del críptico"]);
    expect(grupo(3).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Interés compuesto", "/calculadoras/interes-compuesto"], ["Ahorro mensual", "/calculadoras/ahorro-mensual-objetivo"],
      ["FIRE", "/calculadoras/fire"], ["Comisiones de fondos", "/calculadoras/comisiones-fondos"],
      ["Rentabilidad anualizada", "/calculadoras/rentabilidad-anualizada"], ["Activos", "/calculadoras/activos"]]);
  });

  it("lleva lo legal, el selector de idioma, el aviso y no la línea de Sistema de diseño", () => {
    pintar("es", "/", <PiePublico />);
    expect(textos(".pp-legal-enlaces a")).toEqual(["Términos", "Privacidad", "Cookies", "Aviso legal"]);
    expect(contenedor.querySelectorAll(".pp .selector-idioma a")).toHaveLength(2);
    const aviso = contenedor.querySelector(".pp-aviso")?.textContent ?? "";
    expect(aviso).toContain("Sin conectar banco ni bróker y sin dinero real. Vennett no es asesoramiento financiero.");
    const anioMadrid = Number(new Intl.DateTimeFormat("en", { timeZone: "Europe/Madrid", year: "numeric" }).format(new Date()));
    expect(aviso).toContain(anioMadrid <= 2026 ? "© 2026 Vennett" : `© 2026-${anioMadrid} Vennett`);
    expect(contenedor.textContent).not.toMatch(/Sistema de dise|Iconos/);
  });

  it.each([
    ["2026-06-15T10:00:00Z", "2026"],
    ["2027-06-15T10:00:00Z", "2026-2027"],
    ["2028-06-15T10:00:00Z", "2026-2028"],
    ["2026-12-31T22:59:59Z", "2026"],
    ["2026-12-31T23:00:00Z", "2026-2027"],
  ])("el año del copyright con reloj fijo %s en Madrid es %s", (instante, esperado) => {
    expect(textoCopyright(new Date(instante))).toBe(esperado);
  });

  it("con el reloj en 2027 el pie enseña 2026-2027 y no rompe la hidratación", () => {
    const instante = Date.UTC(2027, 5, 15, 10, 0, 0);
    const FechaReal = Date;
    class FechaFija extends FechaReal {
      constructor(value?: number | string | Date) {
        super(value ?? instante);
      }
      static now() { return instante; }
    }
    vi.stubGlobal("Date", FechaFija);
    try {
      pintar("es", "/", <PiePublico />);
      expect(contenedor.querySelector(".pp-aviso")?.textContent).toContain("© 2026-2027 Vennett");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("en inglés traduce los textos y apunta a /en", () => {
    pintar("en", "/en/blog", <PiePublico />);
    expect(contenedor.querySelector(".pp-aviso")?.textContent).toContain(
      "No bank or broker connection and no real money. Vennett is not financial advice.");
    expect(contenedor.querySelector('.pp-grupos a[href="/en/blog"]')?.textContent).toBe("Newsletter");
    expect(contenedor.querySelector('.pp-grupos a[href="/en/calculators/fire"]')?.textContent).toBe("FIRE");
    expect(contenedor.querySelector('.pp-legal-enlaces a[href="/en/legal/terms"]')?.textContent).toBe("Terms");
  });

  it("oculta el enlace de activos cuando conActivos es false", () => {
    pintar("es", "/", <PiePublico conActivos={false} />);
    const grupoCalc = [...contenedor.querySelectorAll(".pp-grupos nav")[3].querySelectorAll("a")];
    expect(grupoCalc.map((a) => a.getAttribute("href"))).toEqual([
      "/calculadoras/interes-compuesto",
      "/calculadoras/ahorro-mensual-objetivo",
      "/calculadoras/fire",
      "/calculadoras/comisiones-fondos",
      "/calculadoras/rentabilidad-anualizada",
    ]);
    expect(contenedor.querySelector('a[href="/calculadoras/activos"]')).toBeNull();
  });

  it("añade el servidor MCP en el grupo Vennett solo con el flag activo y en el idioma de la página", () => {
    pintar("es", "/", <PiePublico />);
    expect(contenedor.querySelector('.pp-grupos a[href="/mcp"]')).toBeNull();

    vi.stubEnv("NEXT_PUBLIC_MCP_PERSONAL_ENABLED", "true");
    pintar("es", "/", <PiePublico />);
    expect(textos('.pp-grupos nav')[0]).toContain("Servidor MCP");
    expect(contenedor.querySelector('.pp-grupos a[href="/mcp"]')?.textContent).toBe("Servidor MCP");
    pintar("en", "/en/blog", <PiePublico />);
    expect(contenedor.querySelector('.pp-grupos a[href="/en/mcp"]')?.textContent).toBe("MCP server");
  });
});

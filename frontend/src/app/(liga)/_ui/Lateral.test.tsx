// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import comunesEs from "@vennett/textos/messages/es/common.json";
import comunesEn from "@vennett/textos/messages/en/common.json";
import cuentaEs from "@vennett/textos/messages/es/account.json";
import cuentaEn from "@vennett/textos/messages/en/account.json";
import ligaEs from "@vennett/textos/messages/es/league.json";
import ligaEn from "@vennett/textos/messages/en/league.json";
import appLigaEs from "@vennett/textos/messages/es/appLiga.json";
import appLigaEn from "@vennett/textos/messages/en/appLiga.json";
import appEs from "@vennett/textos/messages/es/app.json";
import appEn from "@vennett/textos/messages/en/app.json";
import * as LateralMod from "./Lateral";
import * as navegacionMod from "./navegacionLiga";
import { Lateral } from "./Lateral";
import { fijar, invalidar } from "@/lib/liga/cache";
import { guardarVolver, leerVolver } from "@/lib/liga/volver";
import type { JornadaDetalle, Portada } from "@/lib/liga/api";

const mensajesEs = { ...comunesEs, ...cuentaEs, ...ligaEs, ...appLigaEs, ...appEs };
const mensajesEn = { ...comunesEn, ...cuentaEn, ...ligaEn, ...appLigaEn, ...appEn };

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navegacion = vi.hoisted(() => ({ ruta: "/liga", busqueda: "", prefetch: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => navegacion.ruta,
  useRouter: () => ({ prefetch: navegacion.prefetch, push: navegacion.push }),
  useSearchParams: () => new URLSearchParams(navegacion.busqueda),
}));
const sesion = vi.hoisted(() => ({
  estado: "fuera" as string, yo: null as null | { alias: string; admin: boolean; aal2: boolean },
  cerrarSesion: vi.fn(async () => {}),
}));
vi.mock("../_sesion/SesionContext", () => ({ useSesion: () => sesion }));
const enlace = vi.hoisted(() => ({ pendiente: false }));
vi.mock("next/link", async (original) => ({
  ...await original<typeof import("next/link")>(),
  useLinkStatus: () => ({ pending: enlace.pendiente }),
}));

const escudo = { forma: "circulo" as const, dibujo: "liso" as const, color1: "#0B6E68", color2: "#0B6E68", iniciales: "AB" };
const filaJornada = (nombre: string, dif: number | null, id = `id-${nombre}`) => ({
  equipo: { id, nombre, escudo, casa: null, autor: "mia" },
  rentabilidad: 1, dif_sp: dif, serie: [0, 1],
});

function sembrarJornada(filas: JornadaDetalle["filas"]) {
  const portada: Portada = {
    temporada: null, proxima: null,
    en_juego: {
      id: 9, temporada_id: 1, numero: 9, dia_inicio: "2026-12-21", dia_fin: "2026-12-25",
      cierre_inscripcion: "2026-12-20", estado: "en_juego", sp_rentabilidad: 0.6,
    },
    ultima_cerrada: null,
  };
  fijar("portada", portada);
  fijar("jornada:9", {
    jornada: portada.en_juego!, total: filas.length, filas,
  } satisfies JornadaDetalle);
}

const pintar = (idioma: "es" | "en" = "es") => renderToStaticMarkup(
  <NextIntlClientProvider locale={idioma} messages={idioma === "es" ? mensajesEs : mensajesEn}>
    <Lateral />
  </NextIntlClientProvider>,
);

beforeEach(() => {
  invalidar("portada", "jornada:9", "avisos");
  sesion.estado = "fuera";
  sesion.yo = null;
  navegacion.ruta = "/liga";
  navegacion.busqueda = "";
  enlace.pendiente = false;
  navegacion.push.mockClear();
  (LateralMod as { reiniciarBarraParaPruebas?: () => void }).reiniciarBarraParaPruebas?.();
  (navegacionMod as { reiniciarPendienteParaPruebas?: () => void }).reiniciarPendienteParaPruebas?.();
});

afterEach(() => {
  sesion.cerrarSesion.mockClear();
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset.barra;
  vi.restoreAllMocks();
});

// jsdom no trae showModal ni close.
const dialogo = HTMLElement.prototype as unknown as { showModal?: () => void; close?: () => void };
dialogo.showModal ??= function (this: HTMLElement) { this.setAttribute("open", ""); };
dialogo.close ??= function (this: HTMLElement) { this.removeAttribute("open"); };

describe("Lateral", () => {
  it("el orden en el HTML es alternar, Crear, secciones, jornada, Avisos, Panel, Cuenta y Salir", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: true, aal2: true };
    fijar("avisos", { sin_leer: 2, avisos: [] });
    sembrarJornada([filaJornada("PrimeraMia", 1.4), filaJornada("SegundaMia", -0.8)]);
    const html = pintar();
    const orden = [
      "rl-alternar",
      'href="/crear"',
      'href="/liga"',
      'href="/privadas"',
      'href="/mias"',
      "PrimeraMia",
      "SegundaMia",
      "Avisos, 2 nuevos",
      'href="/admin"',
      'href="/cuenta"',
      mensajesEs.account_salir,
    ];
    let anterior = -1;
    for (const marca of orden) {
      const posicion = html.indexOf(marca);
      expect(posicion, marca).toBeGreaterThan(anterior);
      anterior = posicion;
    }
    expect(html).toContain('<span class="rl-num">2</span>');
  });

  it("el bloque de la jornada enseña cinco filas y Ver las N con más de cinco", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada(["A1", "A2", "A3", "A4", "A5", "A6", "A7"].map((n) => filaJornada(n, 0.5)));
    const html = pintar();
    expect(html).toContain("Ver las 7");
    expect(html).toContain('href="/mias"');
    const bloque = html.slice(html.indexOf("rl-jornada"));
    expect((bloque.match(/href="\/ficha\/id-A/g) ?? []).length).toBe(5);
    expect(bloque).not.toContain("A6");
    expect(bloque).not.toContain("A7");
  });

  it("una fila sin id no se pinta nunca: sin id no hay ficha a la que volver", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada([
      filaJornada("ConId", 0.5, "id-con-id"),
      filaJornada("SinId", 0.5, null as unknown as string),
    ]);
    const html = pintar();
    expect(html).toContain('href="/ficha/id-con-id"');
    expect(html).not.toContain("SinId");
    expect(html).not.toContain('href="/ficha"');
  });

  it("la diferencia se tiñe en verde, rojo o neutro y la nula es un guion", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada([
      filaJornada("VerdeOk", 1.4), filaJornada("RojaOk", -0.8),
      filaJornada("NeutraOk", 0.1), filaJornada("NulaOk", null),
    ]);
    const html = pintar();
    const trozo = (nombre: string) => html.slice(html.indexOf(nombre), html.indexOf(nombre) + 1600);
    expect(trozo("VerdeOk")).toContain("rl-dif bien");
    expect(trozo("RojaOk")).toContain("rl-dif mal");
    expect(trozo("NeutraOk")).toContain("rl-dif");
    expect(trozo("NeutraOk")).not.toContain("rl-dif bien");
    expect(trozo("NulaOk")).toContain("rl-dif");
    expect(trozo("NulaOk")).toContain(">-<");
  });

  it("sin sesión enseña Cuenta y Entrar; con sesión, Cuenta y Salir; cargando, ninguno de los dos", () => {
    const sinSesion = pintar();
    expect(sinSesion).toContain('href="/cuenta"');
    expect(sinSesion).toContain('href="/entrar"');
    expect(sinSesion).not.toContain(mensajesEs.account_salir);
    expect(sinSesion).not.toContain("rl-jornada");

    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    const dentro = pintar();
    expect(dentro).toContain('href="/cuenta"');
    expect(dentro).toContain(mensajesEs.account_salir);
    expect(dentro).not.toContain('href="/entrar"');

    sesion.estado = "cargando";
    sesion.yo = null;
    const cargando = pintar();
    expect(cargando).not.toContain('href="/entrar"');
    expect(cargando).not.toContain(mensajesEs.account_salir);
  });

  it.each([false, true])("el Panel del admin respeta la verificación (aal2: %s)", (aal2) => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: true, aal2 };
    expect(pintar()).toContain(`href="${aal2 ? "/admin" : "/cuenta/verificacion?next=/admin"}"`);
  });

  it("/crear dice Crear y /crear/x dice Editar, ambas activas", () => {
    const alrededor = (html: string) => {
      const i = html.indexOf('href="/crear"');
      return html.slice(Math.max(0, i - 300), i + 600);
    };
    navegacion.ruta = "/crear";
    let crear = alrededor(pintar());
    expect(crear).toContain(mensajesEs.common_crear);
    expect(crear).toContain('aria-current="page"');

    navegacion.ruta = "/crear/abc123";
    crear = alrededor(pintar());
    expect(crear).toContain(mensajesEs.common_editar);
    expect(crear).toContain('aria-current="page"');
  });

  it("el enlace de Mías conserva vista=seguimiento", () => {
    navegacion.ruta = "/mias";
    navegacion.busqueda = "vista=seguimiento";
    expect(pintar()).toContain('href="/mias?vista=seguimiento"');
  });

  it("en la ficha tuya la fila activa es la estrategia; en la ajena, la sección de origen", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada([filaJornada("MiaUna", 0.5, "ficha-mia")]);
    guardarVolver("Mías", "/mias", "ficha-mia");
    navegacion.ruta = "/ficha/ficha-mia";
    let html = pintar();
    expect((html.match(/aria-current="page"/g) ?? []).length).toBe(1);
    const mia = html.slice(html.indexOf('href="/mias"'), html.indexOf('href="/mias"') + 400);
    expect(mia).not.toContain('aria-current="page"');
    expect(html.slice(html.indexOf("MiaUna") - 400, html.indexOf("MiaUna"))).toContain('aria-current="page"');

    guardarVolver("Liga", "/liga", "ficha-ajena");
    navegacion.ruta = "/ficha/ficha-ajena";
    html = pintar();
    expect((html.match(/aria-current="page"/g) ?? []).length).toBe(1);
    const iLiga = html.indexOf('href="/liga"');
    const liga = html.slice(Math.max(0, iLiga - 300), iLiga + 400);
    expect(liga).toContain('aria-current="page"');
  });

  it("contraer recuerda el estado, marca el documento y no falla con el almacenamiento bloqueado", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const boton = contenedor.querySelector<HTMLButtonElement>(".rl-alternar")!;
      expect(boton.getAttribute("aria-expanded")).toBe("true");
      act(() => boton.click());
      expect(localStorage.getItem("liga-barra")).toBe("contraida");
      expect(document.documentElement.dataset.barra).toBe("contraida");
      expect(boton.getAttribute("aria-expanded")).toBe("false");
      act(() => boton.click());
      expect(localStorage.getItem("liga-barra")).toBe("abierta");
      expect(document.documentElement.dataset.barra).toBeUndefined();
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
      act(() => boton.click());
      expect(document.documentElement.dataset.barra).toBe("contraida");
      expect(boton.getAttribute("aria-expanded")).toBe("false");
      act(() => boton.click());
      expect(document.documentElement.dataset.barra).toBeUndefined();
      expect(boton.getAttribute("aria-expanded")).toBe("true");
      act(() => boton.click());
      expect(boton.getAttribute("aria-expanded")).toBe("false");
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("en inglés enseña los textos en inglés y los enlaces con /en", () => {
    navegacion.ruta = "/en/liga";
    const html = pintar("en");
    expect(html).toContain(mensajesEn.common_liga);
    expect(html).toContain('href="/en/liga"');
    expect(html).toContain('href="/crear"');
  });

  it("la cabecera de la jornada dice Jornada 9 en español y Round 9 en inglés", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada([filaJornada("Una", 0.5)]);
    expect(pintar()).toContain("<span>Jornada 9</span>");
    navegacion.ruta = "/en/liga";
    expect(pintar("en")).toContain("<span>Round 9</span>");
  });

  it("con la ficha de la sexta estrategia abierta, la sección activa sigue siendo suya", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada(["S1", "S2", "S3", "S4", "S5", "S6"].map((n) => filaJornada(n, 0.5, `ficha-${n}`)));
    guardarVolver("Mías", "/mias", "ficha-S6");
    navegacion.ruta = "/ficha/ficha-S6";
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const activas = contenedor.querySelectorAll('a[aria-current="page"]');
      expect(activas).toHaveLength(1);
      expect(activas[0].getAttribute("href")).toBe("/mias");
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("el globo no sale con el foco si no es :focus-visible, y sí con el ratón estando contraído", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    localStorage.setItem("liga-barra", "contraida");
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const globo = contenedor.querySelector(".rl-globo")!;
      const liga = contenedor.querySelector<HTMLAnchorElement>('.rl-centro a[href="/liga"]')!;
      act(() => { liga.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); });
      expect(globo.hasAttribute("data-visible")).toBe(false);
      act(() => { liga.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
      expect(globo.hasAttribute("data-visible")).toBe(true);
      expect(globo.textContent).toBe(mensajesEs.common_liga);
      act(() => { liga.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })); });
      expect(globo.hasAttribute("data-visible")).toBe(false);
      // jsdom no distingue el foco de teclado del de ratón: se simula que el navegador lo marca :focus-visible.
      const original = liga.matches.bind(liga);
      function matchesSimulado(selectors: string): boolean;
      function matchesSimulado<K extends keyof HTMLElementTagNameMap>(selectors: K): this is HTMLElementTagNameMap[K];
      function matchesSimulado<K extends keyof SVGElementTagNameMap>(selectors: K): this is SVGElementTagNameMap[K];
      function matchesSimulado<K extends keyof MathMLElementTagNameMap>(selectors: K): this is MathMLElementTagNameMap[K];
      function matchesSimulado(selectors: string): boolean {
        return selectors === ":focus-visible" ? true : original(selectors);
      }
      liga.matches = matchesSimulado;
      act(() => { liga.focus(); liga.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); });
      expect(globo.hasAttribute("data-visible")).toBe(true);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("al pulsar una pestaña inactiva se marca pendiente y el segundo clic no navega otra vez", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    enlace.pendiente = false;
    navegacion.ruta = "/privadas";
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const liga = contenedor.querySelector<HTMLAnchorElement>('.rl-centro a[href="/liga"]')!;
      act(() => { liga.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(navegacion.push).toHaveBeenCalledTimes(1);
      expect(liga.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(liga.textContent).toContain(mensajesEs.common_liga);
      act(() => { liga.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(navegacion.push).toHaveBeenCalledTimes(1);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("el pendiente se apaga al cambiar de ruta, también volviendo atrás", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    navegacion.ruta = "/privadas";
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const liga = contenedor.querySelector<HTMLAnchorElement>('.rl-centro a[href="/liga"]')!;
      act(() => { liga.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(liga.querySelector('[aria-busy="true"]')).not.toBeNull();
      navegacion.ruta = "/cuenta";
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      expect(liga.querySelector('[aria-busy="true"]')).toBeNull();
      // También con un cambio solo de búsqueda, sin cambiar de página.
      act(() => { liga.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(liga.querySelector('[aria-busy="true"]')).not.toBeNull();
      navegacion.busqueda = "vista=seguimiento";
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      expect(liga.querySelector('[aria-busy="true"]')).toBeNull();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("pulsar la pestaña ya activa no enciende aria-busy aunque el enlace esté pendiente", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    enlace.pendiente = true;
    navegacion.ruta = "/liga";
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const liga = contenedor.querySelector<HTMLAnchorElement>('.rl-centro a[href="/en/liga"], .rl-centro a[href="/liga"]')!;
      act(() => { liga.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(liga.querySelector('[aria-busy="true"]')).toBeNull();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("monta abierto si lo guardado en el almacenamiento es abierta", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    localStorage.setItem("liga-barra", "abierta");
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      expect(contenedor.querySelector(".rl-alternar")?.getAttribute("aria-expanded")).toBe("true");
      expect(document.documentElement.dataset.barra).toBeUndefined();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("abrir una estrategia desde una ficha abierta sin vuelta guardada vuelve a Liga, con su etiqueta", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada([filaJornada("Una", 0.5, "id-una")]);
    navegacion.ruta = "/ficha/directa";
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const fila = contenedor.querySelector<HTMLAnchorElement>('.rl-jornada a[href="/ficha/id-una"]')!;
      act(() => { fila.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(leerVolver("id-una")).toMatchObject({ texto: mensajesEs.common_liga, ruta: "/liga" });
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("al montar contraído no anima la primera carga: el documento lleva barra-listo tras el primer fotograma", async () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    localStorage.setItem("liga-barra", "contraida");
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      await act(async () => { await new Promise((res) => setTimeout(res, 60)); });
      expect(document.documentElement.dataset.barra).toBe("contraida");
      expect(document.documentElement.classList.contains("barra-listo")).toBe(true);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("el globo se oculta cuando el centro se desplaza, sin burbuja de scroll", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    localStorage.setItem("liga-barra", "contraida");
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const globo = contenedor.querySelector(".rl-globo")!;
      const liga = contenedor.querySelector<HTMLAnchorElement>('.rl-centro a[href="/liga"]')!;
      act(() => { liga.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
      expect(globo.hasAttribute("data-visible")).toBe(true);
      const centro = contenedor.querySelector(".rl-centro")!;
      act(() => { centro.dispatchEvent(new Event("scroll")); });
      expect(globo.hasAttribute("data-visible")).toBe(false);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it.each([
    ["/mias", "vista=seguimiento", "/mias?vista=seguimiento"],
    ["/cuenta/seguridad", "", "/cuenta/seguridad"],
    ["/privadas/liga-123", "", "/privadas/liga-123"],
    ["/crear/abc123", "", "/crear/abc123"],
  ])("abrir una estrategia desde %s guarda la vuelta a esa misma página", (ruta, busqueda, esperada) => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada([filaJornada("Una", 0.5, "id-una")]);
    navegacion.ruta = ruta;
    navegacion.busqueda = busqueda;
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const fila = contenedor.querySelector<HTMLAnchorElement>('.rl-jornada a[href="/ficha/id-una"]')!;
      act(() => { fila.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(leerVolver("id-una")?.ruta).toBe(esperada);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("abrir una estrategia desde otra ficha conserva la vuelta guardada de esa ficha", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada([filaJornada("Una", 0.5, "id-una")]);
    guardarVolver("Privadas", "/privadas/liga-9", "otra-ficha");
    navegacion.ruta = "/ficha/otra-ficha";
    sessionStorage.clear();
    guardarVolver("Privadas", "/privadas/liga-9", "otra-ficha");
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const fila = contenedor.querySelector<HTMLAnchorElement>('.rl-jornada a[href="/ficha/id-una"]')!;
      act(() => { fila.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(leerVolver("id-una")?.ruta).toBe("/privadas/liga-9");
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("cerrar Avisos con el ratón devuelve el foco al botón de la campana", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    fijar("avisos", { sin_leer: 0, avisos: [] });
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      const campana = contenedor.querySelector<HTMLButtonElement>(".rl-pie .campana, .rl-pie button.rl-fila")!;
      act(() => { campana.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      const listo = document.querySelector<HTMLButtonElement>("dialog.hoja-liga .hoja-liga-acc.der")!;
      expect(listo).not.toBeNull();
      act(() => { listo.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(document.activeElement).toBe(campana);
      act(() => { campana.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(document.querySelector("dialog.hoja-liga")).not.toBeNull();
      act(() => { document.querySelector("dialog.hoja-liga")!.dispatchEvent(new Event("cancel", { cancelable: true })); });
      expect(document.querySelector("dialog.hoja-liga")).toBeNull();
      expect(document.activeElement).toBe(campana);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("no llama a la red al montar en cliente: el bloque sale solo de la caché", () => {
    sesion.estado = "dentro";
    sesion.yo = { alias: "mia", admin: false, aal2: false };
    sembrarJornada([filaJornada("Una", 0.5)]);
    const espia = vi.spyOn(globalThis, "fetch");
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(
        <NextIntlClientProvider locale="es" messages={mensajesEs}><Lateral /></NextIntlClientProvider>,
      ));
      expect(contenedor.querySelector(".rl-jornada")).not.toBeNull();
      expect(espia).not.toHaveBeenCalled();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });
});

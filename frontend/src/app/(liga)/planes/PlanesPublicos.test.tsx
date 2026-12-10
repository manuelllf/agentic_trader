// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ estado: "fuera" as "cargando" | "fuera" | "dentro" }));
const pagos = vi.hoisted(() => ({ abrirPago: vi.fn(), leerSuscripcion: vi.fn() }));
vi.mock("../_sesion/SesionContext", () => ({ useSesion: () => sesion }));
vi.mock("@/lib/liga/pagos", () => pagos);
vi.mock("next/link", () => ({ default: (props: ComponentProps<"a">) => createElement("a", props) }));
vi.mock("@/components/AvisoIdioma", () => ({ AvisoIdioma: () => null }));
vi.mock("@/i18n/Provider", () => ({ useLanguage: () => ({ locale: "es", changing: false, selectLocale: () => {} }) }));
vi.mock("next-intl", async () => {
  const es = (await import("@vennett/textos/messages/es/planes.json")).default as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (es[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? `{${name}}`));
  return { useTranslations: () => t, useLocale: () => "es" };
});
import { PlanesPublicos } from "./PlanesPublicos";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let host: HTMLDivElement | undefined;

function montar(estado: "cargando" | "fuera" | "dentro") {
  sesion.estado = estado;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(createElement(PlanesPublicos)));
  return host;
}
const elegir = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLAnchorElement>("a")].filter((a) => a.textContent === "Elegir");

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  sesion.estado = "fuera";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("PlanesPublicos", () => {
  it("reserva los precios de la columna de escritorio sin cambiar los enlaces secundarios", () => {
    const el = montar("fuera");
    const precios = [...el.querySelectorAll<HTMLElement>(".planes-precio")];
    expect(precios.map((precio) => precio.textContent)).toEqual([
      "4,99 € al mes", "25 € por 6 meses", "49 € por 12 meses", "25 € por 12 meses",
    ]);
    expect(precios.every((precio) => precio.hidden)).toBe(true);
    expect(elegir(el).every((enlace) => !enlace.classList.contains("pri"))).toBe(true);
  });

  it("enseña los cuatro planes con sus precios", () => {
    const el = montar("fuera");
    expect(el.querySelector("h1")?.textContent).toBe("Planes");
    expect(el.textContent).toContain("Pro te deja ver la cartera de la casa en directo");
    expect(el.textContent).not.toContain("hasta tres estrategias");
    const filas = [...el.querySelectorAll("li.cuenta-plan-fila")].map((f) => [
      f.querySelector(".cuenta-plan-fila-nombre")?.textContent,
      f.querySelector(".cuenta-plan-fila-detalle")?.textContent,
    ]);
    expect(filas).toEqual([
      ["Pro · Mensual", "4,99 € al mes · se renueva cada mes"],
      ["Pro · Media temporada", "25 € por 6 meses · 4,17 € al mes"],
      ["Pro · Temporada", "49 € por 12 meses · 4,08 € al mes"],
      ["Pase de liga", "25 € por 12 meses · suma una liga privada"],
    ]);
  });

  it("al visitante le lleva a crear cuenta y de ahí al plan", () => {
    const enlaces = elegir(montar("fuera"));
    expect(enlaces).toHaveLength(4);
    for (const enlace of enlaces) expect(enlace.getAttribute("href")).toBe("/registrar?next=/cuenta/plan");
  });

  it("antes de saber si hay sesión deja el enlace de crear cuenta", () => {
    const enlaces = elegir(montar("cargando"));
    expect(enlaces).toHaveLength(4);
    for (const enlace of enlaces) expect(enlace.getAttribute("href")).toBe("/registrar?next=/cuenta/plan");
  });

  it("con sesión lleva a elegir el plan en la cuenta", () => {
    const enlaces = elegir(montar("dentro"));
    expect(enlaces).toHaveLength(4);
    for (const enlace of enlaces) expect(enlace.getAttribute("href")).toBe("/cuenta/plan");
  });

  it("no llama a la API para enseñar los precios", () => {
    const fetchFalso = vi.fn();
    vi.stubGlobal("fetch", fetchFalso);
    const el = montar("fuera");
    // Los botones de idioma van en el pie; el contenido de los planes no lleva ninguno.
    expect(el.querySelectorAll(".ajustes button")).toHaveLength(0);
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(pagos.abrirPago).not.toHaveBeenCalled();
    expect(pagos.leerSuscripcion).not.toHaveBeenCalled();
  });

  it("deja volver a la portada desde la marca", () => {
    const el = montar("fuera");
    expect(el.querySelector("header a.wordmark")?.getAttribute("href")).toBe("/");
  });
});

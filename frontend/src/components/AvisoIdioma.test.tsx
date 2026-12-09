// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./aviso-idioma.css", () => ({}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: (p: Record<string, unknown>) => React.createElement("a", p) };
});
const estado = vi.hoisted(() => ({ ruta: "/como-funciona", locale: "es" }));
vi.mock("next/navigation", () => ({ usePathname: () => estado.ruta }));
vi.mock("next-intl", async (importOriginal) => {
  const textos = (await import("@vennett/textos/messages/es/common.json")).default as Record<string, string>;
  return { ...(await importOriginal<object>()), useLocale: () => estado.locale, useTranslations: () => (clave: string) => textos[clave] ?? clave };
});
import { AvisoIdioma } from "./AvisoIdioma";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
function montar() {
  host = document.createElement("div");
  document.body.append(host);
  act(() => { createRoot(host).render(createElement(AvisoIdioma)); });
  return host;
}

beforeEach(() => {
  estado.ruta = "/como-funciona";
  estado.locale = "es";
  document.body.dataset.idiomaDispositivo = "en";
  document.cookie = "vennett_locale=; path=/; max-age=0";
  sessionStorage.clear();
});
afterEach(() => {
  act(() => { host?.remove(); });
  document.body.removeAttribute("data-idioma-dispositivo");
});

describe("AvisoIdioma", () => {
  it("sale en una página pública en español con el dispositivo en inglés, y enlaza a su versión en inglés", () => {
    estado.ruta = "/como-funciona";
    montar();
    const enlace = host.querySelector<HTMLAnchorElement>("a.aviso-idioma-principal");
    expect(host.textContent).toContain("Esta página también está en inglés.");
    expect(enlace?.getAttribute("href")).toBe("/en/como-funciona");
  });

  it("en el blog y el críptico también sale, con su versión en inglés", () => {
    estado.ruta = "/criptico/12";
    montar();
    expect(host.querySelector("a.aviso-idioma-principal")?.getAttribute("href")).toBe("/en/criptico/12");
  });

  it("no sale en la app, en /liga ni en /planes", () => {
    for (const ruta of ["/liga", "/planes", "/cuenta", "/mias"]) {
      estado.ruta = ruta;
      montar();
      expect(host.querySelector(".aviso-idioma")).toBeNull();
      act(() => { host.remove(); });
    }
  });

  it("no sale si el dispositivo está en español, si la página ya está en inglés o si hay elección guardada", () => {
    document.body.dataset.idiomaDispositivo = "es";
    montar();
    expect(host.querySelector(".aviso-idioma")).toBeNull();
    act(() => { host.remove(); });
    document.body.dataset.idiomaDispositivo = "en";
    estado.locale = "en";
    montar();
    expect(host.querySelector(".aviso-idioma")).toBeNull();
    act(() => { host.remove(); });
    estado.locale = "es";
    document.cookie = "vennett_locale=es; path=/";
    montar();
    expect(host.querySelector(".aviso-idioma")).toBeNull();
  });

  it("«Seguir en español» guarda la elección y oculta el aviso", () => {
    montar();
    const seguir = [...host.querySelectorAll("button")].find((b) => b.textContent === "Seguir en español")!;
    act(() => { seguir.click(); });
    expect(host.querySelector(".aviso-idioma")).toBeNull();
    expect(document.cookie).toContain("vennett_locale=es");
  });

  it("«×» oculta el aviso solo en esta sesión", () => {
    montar();
    const cerrar = host.querySelector<HTMLButtonElement>("button.aviso-idioma-cerrar")!;
    act(() => { cerrar.click(); });
    expect(host.querySelector(".aviso-idioma")).toBeNull();
    expect(sessionStorage.getItem("vennett-aviso-idioma-cerrado")).toBe("1");
    expect(document.cookie).not.toContain("vennett_locale=es");
  });
});

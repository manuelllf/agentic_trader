// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./aviso-idioma.css", () => ({}));
vi.mock("@/i18n/documento", () => ({ cargarDocumento: vi.fn() }));
import { cargarDocumento } from "@/i18n/documento";
import { AvisoIdioma } from "./AvisoIdioma";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const idiomasDelNavegador = (languages: string[]) =>
  Object.defineProperty(navigator, "languages", { value: languages, configurable: true });

let raiz: Root | undefined;
let host: HTMLDivElement | undefined;

function montar(props: Parameters<typeof AvisoIdioma>[0]) {
  host = document.createElement("div");
  document.body.append(host);
  raiz = createRoot(host);
  act(() => { raiz!.render(createElement(AvisoIdioma, props)); });
  return host;
}

afterEach(() => {
  if (raiz) act(() => raiz?.unmount());
  raiz = undefined;
  host?.remove();
  host = undefined;
  document.cookie = "vennett_locale=; Path=/; Max-Age=0";
  vi.mocked(cargarDocumento).mockClear();
});

describe("AvisoIdioma", () => {
  it("sale si el dispositivo está en otro idioma que la página, en el idioma del visitante", () => {
    idiomasDelNavegador(["en-US", "en"]);
    const el = montar({ idioma: "es", enlaces: { es: "/como-funciona", en: "/en/como-funciona" } });
    const aviso = el.querySelector(".aviso-idioma")!;
    expect(aviso.querySelector(".aviso-idioma-texto")!.textContent)
      .toBe("You're reading this page in Spanish. Switch to English?");
    expect(aviso.querySelector(".aviso-idioma-si")!.textContent).toBe("Yes, switch to English");
  });

  it("en una página en inglés con el dispositivo en español, el aviso sale en español", () => {
    idiomasDelNavegador(["es-ES", "es"]);
    const el = montar({ idioma: "en", enlaces: { es: "/como-funciona", en: "/en/como-funciona" } });
    expect(el.querySelector(".aviso-idioma-texto")!.textContent)
      .toBe("Estás viendo esta página en inglés. ¿Quieres cambiar a español?");
    expect(el.querySelector(".aviso-idioma-si")!.textContent).toBe("Sí, cambiar a español");
  });

  it("no sale si el dispositivo ya está en el idioma de la página", () => {
    idiomasDelNavegador(["es-ES", "es"]);
    const el = montar({ idioma: "es", enlaces: { es: "/como-funciona", en: "/en/como-funciona" } });
    expect(el.querySelector(".aviso-idioma")).toBeNull();
  });

  it("no sale si el visitante ya eligió alguna vez", () => {
    idiomasDelNavegador(["en-US"]);
    document.cookie = "vennett_locale=es; Path=/";
    const el = montar({ idioma: "es", enlaces: { es: "/como-funciona", en: "/en/como-funciona" } });
    expect(el.querySelector(".aviso-idioma")).toBeNull();
  });

  it("«No» deja la página como está y guarda la elección para no volver a salir", () => {
    idiomasDelNavegador(["en-US"]);
    const el = montar({ idioma: "es", enlaces: { es: "/como-funciona", en: "/en/como-funciona" } });
    const no = el.querySelector<HTMLButtonElement>(".aviso-idioma-no")!;
    act(() => { no.click(); });
    expect(el.querySelector(".aviso-idioma")).toBeNull();
    expect(document.cookie).toContain("vennett_locale=es");
    expect(cargarDocumento).not.toHaveBeenCalled();
  });

  it("«Sí» con enlaces guarda el idioma nuevo y carga la otra versión entera", () => {
    idiomasDelNavegador(["en-US"]);
    const el = montar({ idioma: "es", enlaces: { es: "/como-funciona", en: "/en/como-funciona" } });
    const si = el.querySelector<HTMLButtonElement>(".aviso-idioma-si")!;
    act(() => { si.click(); });
    expect(document.cookie).toContain("vennett_locale=en");
    expect(cargarDocumento).toHaveBeenCalledExactlyOnceWith("/en/como-funciona");
  });

  it("«Sí» sin enlaces avisa con el idioma elegido", () => {
    idiomasDelNavegador(["en-US"]);
    const onElegir = vi.fn();
    const el = montar({ idioma: "es", onElegir });
    act(() => { el.querySelector<HTMLButtonElement>(".aviso-idioma-si")!.click(); });
    expect(onElegir).toHaveBeenCalledWith("en");
    expect(cargarDocumento).not.toHaveBeenCalled();
  });
});

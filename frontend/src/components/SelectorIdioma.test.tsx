// @vitest-environment jsdom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./selector-idioma.css", () => ({}));
vi.mock("@/i18n/documento", () => ({ cargarDocumento: vi.fn() }));
import { cargarDocumento } from "@/i18n/documento";
import { SelectorIdioma } from "./SelectorIdioma";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function montar(props: Parameters<typeof SelectorIdioma>[0]) {
  const host = document.createElement("div");
  document.body.append(host);
  act(() => { createRoot(host).render(createElement(SelectorIdioma, props)); });
  return host;
}

describe("SelectorIdioma", () => {
  it("con enlaces: EN a la izquierda y el activo marcado", () => {
    const host = montar({ actual: "es", etiqueta: "Idioma", enlaces: { es: "/blog", en: "/en/blog" } });
    const enlaces = [...host.querySelectorAll("a")];
    expect(enlaces.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")]))
      .toEqual([["EN", "/en/blog", null], ["ES", "/blog", "true"]]);
    expect(host.querySelector(".selector-idioma")!.getAttribute("aria-label")).toBe("Idioma");
  });

  it("con botones: avisa solo al elegir otro idioma", () => {
    const onElegir = vi.fn();
    const host = montar({ actual: "es", etiqueta: "Idioma", onElegir });
    const [en, es] = [...host.querySelectorAll("button")];
    expect([en.getAttribute("aria-pressed"), es.getAttribute("aria-pressed")]).toEqual(["false", "true"]);
    act(() => { es.click(); });
    expect(onElegir).not.toHaveBeenCalled();
    act(() => { en.click(); });
    expect(onElegir).toHaveBeenCalledWith("en");
  });

  // Con enlace normal, el clic no apila historial: la versión nueva reemplaza la actual y atrás vuelve a la página de antes.
  it("con enlaces: un clic normal carga la otra versión reemplazando la entrada", () => {
    vi.mocked(cargarDocumento).mockClear();
    const host = montar({ actual: "es", etiqueta: "Idioma", enlaces: { es: "/como-funciona", en: "/en/como-funciona" } });
    const en = host.querySelectorAll("a")[0];
    const evento = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    act(() => { en.dispatchEvent(evento); });
    expect(evento.defaultPrevented).toBe(true);
    expect(cargarDocumento).toHaveBeenCalledExactlyOnceWith("/en/como-funciona");
  });

  it("con enlaces: Ctrl+clic deja que el navegador abra la pestaña", () => {
    vi.mocked(cargarDocumento).mockClear();
    const host = montar({ actual: "es", etiqueta: "Idioma", enlaces: { es: "/blog", en: "/en/blog" } });
    const en = host.querySelectorAll("a")[0];
    const evento = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    act(() => { en.dispatchEvent(evento); });
    expect(evento.defaultPrevented).toBe(false);
    expect(cargarDocumento).not.toHaveBeenCalled();
  });
});

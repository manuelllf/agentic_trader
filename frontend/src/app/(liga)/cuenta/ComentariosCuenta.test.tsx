// @vitest-environment jsdom
import { act, createElement, Fragment, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { llamar } = vi.hoisted(() => ({ llamar: vi.fn() }));
vi.mock("next-intl", async (importOriginal) => {
  const cuenta = (await import("@vennett/textos/messages/es/account.json")).default as Record<string, string>;
  const comun = (await import("@vennett/textos/messages/es/common.json")).default as Record<string, string>;
  const es = { ...cuenta, ...comun };
  return {
    ...(await importOriginal<object>()),
    useTranslations: () => (key: string, values?: Record<string, string>) =>
      (es[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? `{${name}}`),
  };
});
vi.mock("@/lib/liga/api", () => ({ llamar: (...args: unknown[]) => llamar(...args) }));
import { FilaComentarios, HojaComentarios } from "./ComentariosCuenta";
import { desmontarCuenta, montarEnCuenta, navFalsa } from "./pruebas";

function Sonda() {
  const [abierta, setAbierta] = useState(false);
  return createElement(
    Fragment,
    null,
    createElement("ul", null, createElement(FilaComentarios, { onAbrir: () => setAbierta(true) })),
    createElement(HojaComentarios, { abierta, onCerrar: () => setAbierta(false) }),
  );
}

const clic = (b: Element) =>
  act(() => {
    b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

const escribir = (area: HTMLTextAreaElement, valor: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, valor);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });

function abrirHoja() {
  const { el, nav } = montarEnCuenta(createElement(Sonda), navFalsa());
  const fila = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("Enviar comentarios"))!;
  expect(fila.querySelector(".cu-ico")?.getAttribute("data-glifo")).toBe("bug");
  clic(fila);
  const dialogo = el.querySelector("dialog.hoja-liga")!;
  return { el, nav, dialogo };
}

beforeEach(() => {
  llamar.mockReset();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(desmontarCuenta);

describe("HojaComentarios", () => {
  it("abre con título, texto, Cancelar, Enviar y el pie de privacidad", () => {
    const { dialogo } = abrirHoja();
    expect(dialogo.hasAttribute("open")).toBe(true);
    expect(dialogo.querySelector("h2")?.textContent).toBe("Enviar comentarios");
    expect(dialogo.querySelector("textarea")?.getAttribute("placeholder")).toBe("Cuéntanos qué falla o qué mejorarías");
    expect(dialogo.querySelector(".cu-pie")?.textContent).toBe("Se envía solo a Vennett, sin publicarse.");
    const botones = [...dialogo.querySelectorAll(".hoja-liga-acc")].map((b) => b.textContent);
    expect(botones).toEqual(["Cancelar", "Enviar"]);
  });

  it("con texto vacío o solo espacios muestra el error en línea y no envía", () => {
    const { dialogo } = abrirHoja();
    const enviar = dialogo.querySelector(".hoja-liga-acc.der")!;
    clic(enviar);
    const error = dialogo.querySelector('[role="alert"]')!;
    expect(error.textContent).toBe("Escribe tu comentario antes de enviar.");
    expect(dialogo.querySelector(".cm-campo")?.classList.contains("mal")).toBe(true);
    expect(dialogo.hasAttribute("open")).toBe(true);
    expect(llamar).not.toHaveBeenCalled();
    clic(enviar);
    escribir(dialogo.querySelector("textarea")!, "   ");
    clic(enviar);
    expect(dialogo.querySelector('[role="alert"]')?.textContent).toBe("Escribe tu comentario antes de enviar.");
    expect(llamar).not.toHaveBeenCalled();
  });

  it("envía el texto recortado, cierra la hoja y muestra el aviso", async () => {
    llamar.mockResolvedValue({ id: 1 });
    const { dialogo, nav } = abrirHoja();
    escribir(dialogo.querySelector("textarea")!, "  El gráfico se corta en móvil  ");
    await act(async () => {
      clic(dialogo.querySelector(".hoja-liga-acc.der")!);
    });
    expect(llamar).toHaveBeenCalledWith("/liga/yo/comentarios", {
      method: "POST",
      body: JSON.stringify({ texto: "El gráfico se corta en móvil" }),
    });
    expect(dialogo.hasAttribute("open")).toBe(false);
    expect(nav.avisar).toHaveBeenCalledWith("Comentario enviado");
  });

  it("si la API falla conserva el texto y muestra el error en línea", async () => {
    llamar.mockResolvedValue("El comentario es demasiado largo");
    const { dialogo, nav } = abrirHoja();
    const area = dialogo.querySelector("textarea")!;
    escribir(area, "Un comentario válido");
    await act(async () => {
      clic(dialogo.querySelector(".hoja-liga-acc.der")!);
    });
    expect(dialogo.hasAttribute("open")).toBe(true);
    expect(area.value).toBe("Un comentario válido");
    expect(dialogo.querySelector('[role="alert"]')?.textContent).toBe("El comentario es demasiado largo");
    expect(nav.avisar).not.toHaveBeenCalled();
  });

  it("Cancelar cierra la hoja sin enviar y limpia el texto", () => {
    const { dialogo } = abrirHoja();
    escribir(dialogo.querySelector("textarea")!, "Borrador");
    clic(dialogo.querySelector(".hoja-liga-acc:not(.der)")!);
    expect(dialogo.hasAttribute("open")).toBe(false);
    expect(llamar).not.toHaveBeenCalled();
    clic([...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Enviar comentarios"))!);
    expect(dialogo.querySelector("textarea")?.value).toBe("");
  });
});

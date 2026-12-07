// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardarVolver } from "@/lib/liga/volver";
import { CabeceraFicha } from "./CabeceraFicha";

const atrasMock = vi.fn();
const empujarMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: atrasMock, push: empujarMock }) }));
vi.mock("next-intl", async () => {
  const [estrategias, app, appMias] = await Promise.all([
    import("@vennett/textos/messages/es/strategies.json"),
    import("@vennett/textos/messages/es/app.json"),
    import("@vennett/textos/messages/es/appMias.json"),
  ]);
  const catalogo = { ...estrategias.default, ...app.default, ...appMias.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{(\w+)\}/g, (_, nombre: string) => String(values?.[nombre] ?? `{${nombre}}`));
  return { useTranslations: () => t, useLocale: () => "es" };
});
vi.mock("next/link", () => ({ default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => <a href={href} {...resto}>{children}</a> }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let div: HTMLDivElement;
beforeEach(() => {
  div = document.createElement("div");
  document.body.appendChild(div);
  root = createRoot(div);
  atrasMock.mockClear();
  empujarMock.mockClear();
  window.sessionStorage.clear();
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

function pintar(props: Partial<React.ComponentProps<typeof CabeceraFicha>> = {}) {
  const onCopiar = vi.fn();
  const onReportar = vi.fn();
  act(() => root.render(
    <CabeceraFicha
      nombre="Dividendo"
      idEstrategia="e1"
      esDueno={false}
      puedeCopiar
      ocupado={false}
      onCopiar={onCopiar}
      onReportar={onReportar}
      {...props}
    />,
  ));
  return { onCopiar, onReportar };
}

describe("CabeceraFicha", () => {
  it("el dueño ve Editar con enlace a Crear y ningún menú de tres puntos", () => {
    pintar({ esDueno: true });
    const enlace = div.querySelector("a.fi-accion") as HTMLAnchorElement;
    expect(enlace.getAttribute("href")).toBe("/crear/e1");
    expect(enlace.getAttribute("aria-label")).toBe("Editar");
    expect(div.querySelector(".fi-copiar")).toBeNull();
    expect(div.querySelector(".fi-reportar")).toBeNull();
  });

  it("una ajena publicada muestra acciones directas Copiar y ajustar y Reportar sin menú de tres puntos", () => {
    const { onCopiar, onReportar } = pintar();
    const copiar = div.querySelector("button.fi-copiar") as HTMLButtonElement;
    const reportar = div.querySelector("button.fi-reportar") as HTMLButtonElement;
    expect(copiar.getAttribute("aria-label")).toBe("Copiar y ajustar");
    expect(reportar.getAttribute("aria-label")).toBe("Reportar");
    act(() => copiar.click());
    expect(onCopiar).toHaveBeenCalledTimes(1);
    act(() => reportar.click());
    expect(onReportar).toHaveBeenCalledTimes(1);
  });

  it("sin puedeCopiar solo queda Reportar", () => {
    pintar({ puedeCopiar: false });
    expect(div.querySelector("button.fi-copiar")).toBeNull();
    expect(div.querySelector("button.fi-reportar")).not.toBeNull();
  });

  it("ocupado deshabilita las acciones directas", () => {
    pintar({ ocupado: true });
    expect((div.querySelector("button.fi-copiar") as HTMLButtonElement).disabled).toBe(true);
    expect((div.querySelector("button.fi-reportar") as HTMLButtonElement).disabled).toBe(true);
  });

  it("el botón atrás dice Liga por defecto y lo guardado si lo hay", () => {
    pintar();
    expect(div.querySelector(".fi-atras span")?.textContent).toBe("Liga");
    expect(div.querySelector(".fi-atras")?.getAttribute("aria-label")).toBe("Volver a Liga");
    act(() => root.unmount());
    root = createRoot(div);
    guardarVolver("Mías", "/mias", "e1");
    pintar();
    expect(div.querySelector(".fi-atras span")?.textContent).toBe("Mías");
  });

  it("atrás vuelve en el historial, o va a la ruta guardada si no hay historial", () => {
    guardarVolver("Mías", "/mias", "e1");
    pintar();
    const boton = div.querySelector(".fi-atras") as HTMLButtonElement;
    vi.spyOn(window.history, "length", "get").mockReturnValue(3);
    act(() => boton.click());
    expect(atrasMock).toHaveBeenCalledTimes(1);
    vi.spyOn(window.history, "length", "get").mockReturnValue(1);
    act(() => boton.click());
    expect(empujarMock).toHaveBeenCalledWith("/mias");
  });

  it("enseña el botón de compartir si recibe onCompartir y lo dispara al pulsar", () => {
    const onCompartir = vi.fn();
    pintar({ esDueno: true, onCompartir });
    const boton = div.querySelector(".fi-compartir") as HTMLButtonElement;
    expect(boton).not.toBeNull();
    expect(boton.getAttribute("aria-label")).toBe("Compartir resultado de Dividendo");
    act(() => boton.click());
    expect(onCompartir).toHaveBeenCalledTimes(1);
  });
});

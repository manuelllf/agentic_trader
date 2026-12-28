// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardarVolver } from "@/lib/liga/volver";
import { CabeceraFicha } from "./CabeceraFicha";

const atrasMock = vi.fn();
const empujarMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: atrasMock, push: empujarMock }), usePathname: () => "/ficha/e1" }));
vi.mock("next-intl", async () => {
  const [estrategias, app, appMias, appFicha] = await Promise.all([
    import("@vennett/textos/messages/es/strategies.json"),
    import("@vennett/textos/messages/es/app.json"),
    import("@vennett/textos/messages/es/appMias.json"),
    import("@vennett/textos/messages/es/appFicha.json"),
  ]);
  const catalogo = { ...estrategias.default, ...app.default, ...appMias.default, ...appFicha.default } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    (catalogo[key] ?? key).replace(/\{(\w+)\}/g, (_, nombre: string) => String(values?.[nombre] ?? `{${nombre}}`));
  return { useTranslations: () => t, useLocale: () => "es" };
});
vi.mock("next/link", () => ({ default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => <a href={href} {...resto}>{children}</a> }));
vi.mock("../../_avisos/Campana", () => ({ Campana: () => null }));
vi.mock("../../_sesion/Sesion", () => ({ Sesion: () => null }));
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

const opciones = () => Array.from(div.querySelectorAll<HTMLElement>(".fi-hoja-opcion"));
const opcion = (aria: string) => div.querySelector<HTMLElement>(`.fi-hoja-opcion[aria-label="${aria}"]`);

describe("CabeceraFicha", () => {
  it("la × de cierre solo está con alCerrar y avisa al pulsarla", () => {
    pintar();
    expect(div.querySelector(".fi-cerrar")).toBeNull();
    const alCerrar = vi.fn();
    pintar({ alCerrar });
    const boton = div.querySelector<HTMLButtonElement>(".fi-cerrar");
    expect(boton?.getAttribute("aria-label")).toBe("Cerrar la ficha");
    act(() => boton?.click());
    expect(alCerrar).toHaveBeenCalledTimes(1);
  });
  it("el dueño encuentra Editar en el menú de tres puntos, con enlace a Crear", () => {
    pintar({ esDueno: true });
    expect(div.querySelector(".fi-mas")?.getAttribute("aria-label")).toBe("Más opciones");
    const enlace = opcion("Editar") as HTMLAnchorElement;
    expect(enlace.getAttribute("href")).toBe("/crear/e1");
    expect(opcion("Copiar y ajustar")).toBeNull();
    expect(opcion("Reportar")).toBeNull();
  });

  it("una ajena publicada guarda Copiar y ajustar y Reportar en el menú", () => {
    const { onCopiar, onReportar } = pintar();
    const copiar = opcion("Copiar y ajustar") as HTMLButtonElement;
    const reportar = opcion("Reportar") as HTMLButtonElement;
    expect(copiar).not.toBeNull();
    expect(reportar).not.toBeNull();
    act(() => copiar.click());
    expect(onCopiar).toHaveBeenCalledTimes(1);
    act(() => reportar.click());
    expect(onReportar).toHaveBeenCalledTimes(1);
  });

  it("sin puedeCopiar el menú solo guarda Reportar", () => {
    pintar({ puedeCopiar: false });
    expect(opcion("Copiar y ajustar")).toBeNull();
    expect(opcion("Reportar")).not.toBeNull();
    expect(opciones()).toHaveLength(1);
  });

  it("ocupado deshabilita las opciones del menú", () => {
    pintar({ ocupado: true });
    expect((opcion("Copiar y ajustar") as HTMLButtonElement).disabled).toBe(true);
    expect((opcion("Reportar") as HTMLButtonElement).disabled).toBe(true);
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

  it("atrás vuelve en el historial solo si vino de una ruta interna; si entró directo usa la ruta guardada", () => {
    guardarVolver("Mías", "/mias", "e1");
    window.history.replaceState({}, "", "/ficha/e1");
    pintar();
    const boton = div.querySelector(".fi-atras") as HTMLButtonElement;
    vi.spyOn(window.history, "length", "get").mockReturnValue(5);
    act(() => boton.click());
    expect(atrasMock).not.toHaveBeenCalled();
    expect(empujarMock).toHaveBeenCalledWith("/mias");

    empujarMock.mockClear();
    window.history.replaceState({ __vennettDesde: "/mias" }, "", "/ficha/e1");
    act(() => boton.click());
    expect(atrasMock).toHaveBeenCalledTimes(1);
    expect(empujarMock).not.toHaveBeenCalled();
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

// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invalidar } from "@/lib/liga/cache";
import { HojaUnirse, HojaMiembros, HojaCrear } from "./Hojas";

const unirseLiga = vi.fn();
const crearLiga = vi.fn();
vi.mock("@/lib/liga/api", () => ({
  unirseLiga: (...a: unknown[]) => unirseLiga(...a),
  crearLiga: (...a: unknown[]) => crearLiga(...a),
}));
vi.mock("@/lib/liga/cache", () => ({ invalidar: vi.fn() }));
vi.mock("next/link", async () => {
  const react = await import("react");
  return { default: ({ children, href }: { children: React.ReactNode; href: string }) => react.createElement("a", { href }, children) };
});

vi.mock("next-intl", async () => {
  const [common, privadas] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/privateLeagues.json"),
  ]);
  const catalogo = { ...common.default, ...privadas.default } as Record<string, string>;
  const t = (key: string) => catalogo[key] ?? key;
  return { useTranslations: () => t, useLocale: () => "es" };
});

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom no implementa <dialog>: lo sustituimos por un atributo para que la hoja se abra.
  const proto = HTMLElement.prototype as unknown as { showModal?: () => void; close?: () => void };
  proto.showModal ??= function (this: HTMLElement) { this.setAttribute("open", ""); };
  proto.close ??= function (this: HTMLElement) { this.removeAttribute("open"); };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  unirseLiga.mockReset();
  crearLiga.mockReset();
  vi.mocked(invalidar).mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const entrada = () => container.querySelector("input") as HTMLInputElement;
const boton = (texto: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === texto) as HTMLButtonElement;

function escribir(valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(entrada(), valor);
  entrada().dispatchEvent(new Event("input", { bubbles: true }));
}

function pintar() {
  act(() => {
    root.render(<HojaUnirse abierta onCerrar={() => {}} onUnida={() => {}} />);
  });
}

function diferida<T>() {
  let resolver!: (valor: T) => void;
  const promesa = new Promise<T>((r) => { resolver = r; });
  return { promesa, resolver };
}

describe("HojaUnirse", () => {
  it("deja el botón apagado hasta tener 8 caracteres válidos y los escribe en mayúsculas", () => {
    pintar();
    expect(boton("Unirme").disabled).toBe(true);
    act(() => escribir("k7m2-qx p4"));
    expect(entrada().value).toBe("K7M2QXP4");
    expect(boton("Unirme").disabled).toBe(false);
  });

  it("no admite las letras que el código no usa (I, O, 0, 1)", () => {
    pintar();
    act(() => escribir("IO01"));
    expect(entrada().value).toBe("");
  });

  it("muestra el error que devuelve el servidor y no sale de la hoja", async () => {
    unirseLiga.mockResolvedValue("Ese código no existe.");
    pintar();
    act(() => escribir("ABCD2345"));
    await act(async () => { boton("Unirme").click(); });
    expect(container.textContent).toContain("Ese código no existe.");
    expect(entrada().value).toBe("ABCD2345");
  });

  it("cancelar mientras envia no navega despues y refresca la lista", async () => {
    const d = diferida<{ id: string } | string>();
    unirseLiga.mockReturnValue(d.promesa);
    const onUnida = vi.fn();
    function Envoltorio() {
      const [abierta, setAbierta] = useState(true);
      return <HojaUnirse abierta={abierta} onCerrar={() => setAbierta(false)} onUnida={onUnida} />;
    }
    act(() => { root.render(<Envoltorio />); });
    act(() => escribir("ABCD2345"));
    await act(async () => { boton("Unirme").click(); });
    expect(unirseLiga).toHaveBeenCalledWith("ABCD2345");
    act(() => boton("Cancelar").click());
    await act(async () => {
      d.resolver({ id: "liga-9" });
      await d.promesa;
      await Promise.resolve();
    });
    expect(onUnida).not.toHaveBeenCalled();
    expect(vi.mocked(invalidar)).toHaveBeenCalledWith("mis-ligas");
  });
});

describe("HojaCrear", () => {
  it("cancelar mientras envia no navega despues y refresca la lista", async () => {
    const d = diferida<{ id: string } | string>();
    crearLiga.mockReturnValue(d.promesa);
    const onCreada = vi.fn();
    function Envoltorio() {
      const [abierta, setAbierta] = useState(true);
      return <HojaCrear abierta={abierta} onCerrar={() => setAbierta(false)} onCreada={onCreada} />;
    }
    act(() => { root.render(<Envoltorio />); });
    act(() => escribir("Mi liga"));
    await act(async () => { boton("Crear").click(); });
    expect(crearLiga).toHaveBeenCalledWith("Mi liga");
    act(() => boton("Cancelar").click());
    await act(async () => {
      d.resolver({ id: "liga-10" });
      await d.promesa;
      await Promise.resolve();
    });
    expect(onCreada).not.toHaveBeenCalled();
    expect(vi.mocked(invalidar)).toHaveBeenCalledWith("mis-ligas");
  });
});

describe("HojaMiembros", () => {
  it("solo muestra el nombre y, si organizas, expulsar a los demás", () => {
    const liga = {
      id: "liga-1", nombre: "Los del martes", codigo: "K7M2QXP4", es_dueno: true, n_miembros: 2,
      miembros: [
        { alias: "ana", es_yo: true, unido: "2026-01-01T00:00:00Z", estrategia: { nombre: "Estrella" } },
        { alias: "luis", es_yo: false, unido: "2026-01-02T00:00:00Z", estrategia: { nombre: "Otra" } },
      ],
    };
    act(() => {
      root.render(<HojaMiembros abierta onCerrar={() => {}} liga={liga as never} aviso={null} onExpulsar={() => {}} />);
    });
    expect(container.textContent).toContain("ana");
    expect(container.textContent).toContain("luis");
    expect(container.textContent).not.toContain("Estrella");
    expect(container.textContent).not.toContain("Otra");
    expect(container.textContent).not.toContain("(tú)");
    expect(container.textContent).not.toContain("Organizas");
    expect(container.textContent).not.toContain("Desde el");
    const expulsar = [...container.querySelectorAll("button")].filter((b) => b.textContent === "Expulsar");
    expect(expulsar).toHaveLength(1);
    expect(expulsar[0].closest(".pv-miembro")?.textContent).toContain("luis");
  });
});

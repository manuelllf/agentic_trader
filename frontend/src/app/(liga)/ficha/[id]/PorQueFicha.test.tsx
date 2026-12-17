// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { vistaPorQue, type DatosPorQue } from "@vennett/liga-dominio";
import mensajes from "@vennett/textos/messages/es/appFicha.json";
import { PorQueFicha } from "./PorQueFicha";

const api = vi.hoisted(() => ({ buscarUniverso: vi.fn(), porQue: vi.fn() }));
vi.mock("@/lib/liga/api", () => api);
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const base: DatosPorQue = {
  ticker: "AAPL", motivo: "no entra: PER de 36.", estado: "regla", puesto: null, nota: 66.3,
  reglas: [
    { detalle: "PER por debajo de 25", cumple: false, motivo: "PER de 36, pides 25" },
    { detalle: "Caja neta positiva", cumple: true, motivo: null },
  ],
};

describe("vistaPorQue", () => {
  it("si no cumple una regla dice cuál y queda fuera", () => {
    const v = vistaPorQue(base, null, "es");
    expect(v.pildora).toBe("fuera");
    expect(v.linea).toEqual({ texto: "PER de 36, pides 25" });
  });
  it("sin cartera formada no habla de la de este mes", () => {
    const d = { ...base, estado: "entra" as const, puesto: 3,
      reglas: [{ detalle: "x", cumple: true, motivo: null }] };
    expect(vistaPorQue(d, null, "es").linea).toEqual({ clave: "app_porque_no_este_mes" });
    expect(vistaPorQue(d, null, "es", false).linea).toEqual({ clave: "app_porque_cumple", valores: { count: 1 } });
  });
  it("si la tiene enseña su peso", () => {
    const v = vistaPorQue({ ...base, estado: "entra", puesto: 1, reglas: [] }, 20, "es");
    expect(v.pildora).toEqual({ peso: 20 });
  });
  it("bajo el corte enseña puesto y nota y que cumple", () => {
    const v = vistaPorQue({ ...base, estado: "corte", puesto: 9, nota: 61.2,
      reglas: [{ detalle: "x", cumple: true, motivo: null }] }, null, "es");
    expect(v.sub).toEqual({ clave: "app_porque_puesto", valores: { puesto: 9, nota: "61,2" } });
    expect(v.linea).toEqual({ clave: "app_porque_cumple", valores: { count: 1 } });
  });
});

let raiz: Root | undefined;
let caja: HTMLDivElement;

function pintar() {
  caja = document.createElement("div");
  document.body.append(caja);
  raiz = createRoot(caja);
  act(() => raiz!.render(
    <NextIntlClientProvider locale="es" messages={mensajes}>
      <PorQueFicha id="e1" pesos={new Map()} nombres={new Map()} />
    </NextIntlClientProvider>,
  ));
}

async function escribir(valor: string) {
  const campo = caja.querySelector("input")!;
  const poner = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    poner.call(campo, valor);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
}

async function pulsar(texto: string) {
  const boton = [...caja.querySelectorAll("button")].find((b) => b.textContent?.includes(texto))!;
  await act(async () => { boton.click(); });
}

describe("PorQueFicha", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.buscarUniverso.mockResolvedValue([{ ticker: "AAPL", nombre: "Apple Inc.", corto: "Apple", sector: null }]);
    api.porQue.mockResolvedValue({ ...base, nombre: "Apple", dia: "2026-11-30", n: 5, peso: null, ultima: null });
  });
  afterEach(() => {
    if (raiz) act(() => raiz!.unmount());
    raiz = undefined;
    caja.remove();
    vi.useRealTimers();
  });

  it("busca, explica y despliega las reglas", async () => {
    pintar();
    await escribir("app");
    await pulsar("Apple");
    expect(api.porQue).toHaveBeenCalledWith("e1", "AAPL");
    expect(caja.textContent).toContain("Fuera");
    expect(caja.textContent).toContain("PER de 36, pides 25");
    expect(caja.textContent).toContain("Datos del 30 nov");
    expect(caja.textContent).not.toContain("Caja neta positiva");
    await pulsar("Ver reglas");
    expect(caja.textContent).toContain("Caja neta positiva");
  });

  it("sin resultados lo dice y un error se enseña", async () => {
    api.buscarUniverso.mockResolvedValue([]);
    pintar();
    await escribir("inditex");
    expect(caja.textContent).toContain("Solo miramos cotizadas en EE. UU.");
    api.buscarUniverso.mockResolvedValue("Demasiadas búsquedas seguidas.");
    await escribir("x");
    expect(caja.textContent).toContain("Demasiadas búsquedas seguidas.");
  });
});

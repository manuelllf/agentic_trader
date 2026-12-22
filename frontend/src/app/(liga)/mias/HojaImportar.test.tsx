// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { llamar, tokenSesion } = vi.hoisted(() => ({ llamar: vi.fn(), tokenSesion: vi.fn() }));

function traducir(catalogo: Record<string, string>, clave: string, valores?: Record<string, string | number>) {
  let texto = catalogo[clave] ?? clave;
  texto = texto.replace(/\{(\w+), plural, one \{((?:[^{}]|\{[^{}]*\})*)\} other \{((?:[^{}]|\{[^{}]*\})*)\}\}/g, (_, nombre: string, uno: string, otros: string) => {
    const n = Number(valores?.[nombre] ?? 0);
    return (n === 1 ? uno : otros).replace(/#/g, String(n));
  });
  return texto.replace(/\{(\w+)\}/g, (_, nombre: string) => String(valores?.[nombre] ?? `{${nombre}}`));
}

vi.mock("next-intl", async (importOriginal) => {
  const seguimiento = (await import("@vennett/textos/messages/es/seguimiento.json")).default as Record<string, string>;
  const es = { ...seguimiento };
  return {
    ...(await importOriginal<object>()),
    useLocale: () => "es",
    useTranslations: () => (clave: string, valores?: Record<string, string | number>) => traducir(es, clave, valores),
  };
});
vi.mock("@/lib/liga/api", () => ({
  llamar: (...args: unknown[]) => llamar(...args),
  buscarUniverso: vi.fn(async () => []),
}));
vi.mock("@/lib/liga/supabase", () => ({
  tokenSesion: (...args: unknown[]) => tokenSesion(...args),
  sesionCaducada: vi.fn(),
}));

import { HojaImportar } from "./HojasSeguimiento";

const PREVIEW = {
  separador: ";",
  codificacion: "utf-8-sig",
  filas_ok: [{ fila: 2, ticker: "NVDA", acciones: "10", precio: "172.4", fecha: "2026-11-12" }],
  filas_error: [{ fila: 5, motivo: "ticker_desconocido" }],
  duplicadas: [7],
  error: null,
};

let raiz: Root;
let caja: HTMLDivElement;
const fetchFalso = vi.fn();

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  llamar.mockReset();
  tokenSesion.mockReset();
  tokenSesion.mockResolvedValue({ token: "t", uid: "u", aal: "aal1" });
  fetchFalso.mockReset();
  fetchFalso.mockResolvedValue({ ok: true, status: 200, json: async () => PREVIEW });
  vi.stubGlobal("fetch", fetchFalso);
});

afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("HojaImportar", () => {
  it("muestra la vista previa con el motivo traducido y confirma la importación con los conteos", async () => {
    const onCerrar = vi.fn();
    const onImportada = vi.fn();
    const onAvisar = vi.fn();
    act(() => {
      raiz.render(<HojaImportar abierta onCerrar={onCerrar} onImportada={onImportada} onAvisar={onAvisar} />);
    });

    const entrada = caja.querySelector('input[type="file"]') as HTMLInputElement;
    expect(entrada).toBeTruthy();
    const fichero = new File(["ticker;acciones;precio;fecha\nNVDA;10;172,4;2026-11-12"], "compras.csv", { type: "text/csv" });
    Object.defineProperty(entrada, "files", { value: [fichero], configurable: true });
    await act(async () => {
      entrada.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(fetchFalso).toHaveBeenCalledWith(
      expect.stringContaining("/liga/yo/seguimiento/importar/previsualizar"),
      expect.objectContaining({ method: "POST" }),
    );
    expect(caja.textContent).toContain("Esa empresa no está en el catálogo.");
    expect(caja.textContent).toContain("Fila 5");
    expect(caja.textContent).toContain("1 fila con errores");
    expect(caja.textContent).toContain("1 fila duplicada");
    const nombre = caja.querySelector('input[type="text"]') as HTMLInputElement;
    expect(nombre.value).toBe("Cartera importada");

    llamar.mockResolvedValue({ cartera_id: "c9", importadas: 1, rechazadas: [] });
    await act(async () => {
      (caja.querySelector(".hoja-liga-acc.der") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(llamar).toHaveBeenCalledWith("/liga/yo/seguimiento/importar", {
      method: "POST",
      body: JSON.stringify({
        nombre: "Cartera importada",
        filas: [{ fila: 2, ticker: "NVDA", tipo: "compra", acciones: "10", precio: "172.4", fecha: "2026-11-12" }],
      }),
    });
    expect(caja.textContent).toContain("1 operación importada");
    expect(onImportada).toHaveBeenCalledWith("c9");
    expect(onAvisar).toHaveBeenCalledWith("1 operación importada");
  });

  it("F5 puede importar en una cartera existente sin pedir nombre nuevo", async () => {
    const onCerrar = vi.fn();
    const onImportada = vi.fn();
    const onAvisar = vi.fn();
    act(() => {
      raiz.render(
        <HojaImportar
          abierta
          onCerrar={onCerrar}
          carteras={[{ id: "c1", nombre: "Mi cartera" }]}
          onImportada={onImportada}
          onAvisar={onAvisar}
        />,
      );
    });
    const entrada = caja.querySelector('input[type="file"]') as HTMLInputElement;
    const fichero = new File(["ticker;acciones;precio;fecha\nNVDA;10;172,4;2026-11-12"], "compras.csv", { type: "text/csv" });
    Object.defineProperty(entrada, "files", { value: [fichero], configurable: true });
    await act(async () => {
      entrada.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(caja.textContent).toContain("Destino");
    const botonCartera = [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Mi cartera")) as HTMLButtonElement;
    expect(botonCartera).toBeTruthy();
    act(() => botonCartera.click());
    await flushMicro();
    expect(caja.querySelector('input[type="text"]')).toBeNull();
    llamar.mockResolvedValue({ cartera_id: "c1", importadas: 1, rechazadas: [] });
    await act(async () => {
      (caja.querySelector(".hoja-liga-acc.der") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    });
    const cuerpo = JSON.parse((llamar.mock.calls[0][1] as RequestInit).body as string) as Record<string, unknown>;
    expect(cuerpo.cartera_id).toBe("c1");
    expect(onImportada).toHaveBeenCalledWith("c1");
  });

  it("w3 el resultado muestra las omitidas que devuelve la confirmación", async () => {
    act(() => {
      raiz.render(<HojaImportar abierta onCerrar={vi.fn()} onImportada={vi.fn()} onAvisar={vi.fn()} />);
    });
    const entrada = caja.querySelector('input[type="file"]') as HTMLInputElement;
    const fichero = new File(["ticker;acciones;precio;fecha\nNVDA;10;172,4;2026-11-12"], "compras.csv", { type: "text/csv" });
    Object.defineProperty(entrada, "files", { value: [fichero], configurable: true });
    await act(async () => {
      entrada.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 0));
    });
    llamar.mockResolvedValue({
      cartera_id: "c9",
      importadas: 1,
      rechazadas: [],
      omitidas: [{ fila: 3, motivo: "split_omitido", contenido: "AAPL · 1 · 2 · 2026-11-12" }],
    });
    await act(async () => {
      (caja.querySelector(".hoja-liga-acc.der") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(caja.textContent).toContain("1 fila omitida automáticamente");
    expect(caja.textContent).toContain("Los splits se aplican solos, no se importan");
    expect(caja.textContent).toContain("Fila 3");
  });
});

async function flushMicro() {
  await act(async () => { await Promise.resolve(); });
}

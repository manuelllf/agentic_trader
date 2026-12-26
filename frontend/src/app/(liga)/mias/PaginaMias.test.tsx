// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import appMiasEs from "@vennett/textos/messages/es/appMias.json";
import commonEs from "@vennett/textos/messages/es/common.json";
import type { Ficha } from "@/lib/liga/api";
import { invalidar } from "@/lib/liga/cache";
import { escudoAleatorio } from "../_ui/Escudo";
import { PaginaJugando, type AccionesElemento } from "./PaginaMias";
import type { ElementoMias } from "./modelo";

const api = vi.hoisted(() => ({ getFicha: vi.fn() }));
vi.mock("@/lib/liga/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/api")>();
  return { ...real, getFicha: api.getFicha };
});
vi.mock("@/lib/liga/ficha", () => ({ precargarFicha: vi.fn() }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const messages = { ...commonEs, ...appMiasEs };
const acciones: AccionesElemento = {
  alEditar: vi.fn(), alApuntar: vi.fn(), alCadaMes: vi.fn(),
  alQuitar: vi.fn(), alBorrar: vi.fn(), alAbrirVentana: vi.fn(), alAceptarRevision: vi.fn(),
};
const elemento = (id: string): ElementoMias => ({
  id, esNueva: false, estado: "jug", nombre: "Foso", escudo: escudoAleatorio(),
  cadaDia1: "revisar", recetaId: 1,
});

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  api.getFicha.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function pintar(id: string) {
  invalidar(`ficha:${id}`);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <PaginaJugando
          elemento={elemento(id)}
          cercana
          periodo="T"
          alCambiarPeriodo={vi.fn()}
          ocupada={false}
          acciones={acciones}
        />
      </NextIntlClientProvider>,
    );
  });
}

describe("PaginaJugando sin datos de ficha", () => {
  it("si la ficha falla enseña el error con reintento, no huecos vacíos", async () => {
    api.getFicha.mockResolvedValue("Error de red");
    await pintar("e-error");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("No hemos podido cargar tus estrategias");
    const reintentar = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Reintentar")!;
    expect(reintentar).toBeTruthy();
    await act(async () => reintentar.click());
    expect(api.getFicha.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("mientras la ficha carga no afirma que no hay sesiones ni deja huecos", async () => {
    api.getFicha.mockImplementation(() => new Promise(() => {}));
    await pintar("e-cargando");
    expect(container.textContent).not.toContain("Todavía no hay sesiones cerradas");
    expect(container.querySelector(".mi-curva-vacia")).toBeNull();
  });

  it("un empate a cero se lee igual que el índice, no por encima", async () => {
    const ficha = {
      id: "e-empate", nombre: "Foso", escudo: escudoAleatorio(), casa: null, autor: null,
      estado: "jugando", visibilidad: "privada", es_dueno: true, jornadas: [], receta: null,
      posiciones: [],
      rendimiento: { serie: [
        { dia: "2026-12-21", estrategia: 1, sp500: 1, provisional: false },
        { dia: "2026-12-22", estrategia: 2, sp500: 2, provisional: false },
      ] },
      mercado: null,
    } as unknown as Ficha;
    api.getFicha.mockResolvedValue(ficha);
    await pintar("e-empate");
    expect(container.querySelector(".mi-cifra")?.textContent).toContain("0,0");
    expect(container.textContent).toContain("en empate");
    expect(container.textContent).not.toContain("sobre");
  });

  it("si la ficha llega sin diferencia ni extremos enseña un guion visible", async () => {
    const ficha = {
      id: "e-vacia", nombre: "Foso", escudo: escudoAleatorio(), casa: null, autor: null,
      estado: "jugando", visibilidad: "privada", es_dueno: true, jornadas: [], receta: null,
      posiciones: [], rendimiento: { serie: [] }, mercado: null,
    } as unknown as Ficha;
    api.getFicha.mockResolvedValue(ficha);
    await pintar("e-vacia");
    expect(container.querySelector(".mi-cifra")?.textContent).toBe("-");
    expect(container.querySelector(".mi-mv-vacio")?.textContent).toContain("-");
  });
});

// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import appMiasEs from "@vennett/textos/messages/es/appMias.json";
import commonEs from "@vennett/textos/messages/es/common.json";
import strategiesEs from "@vennett/textos/messages/es/strategies.json";
import appFichaEs from "@vennett/textos/messages/es/appFicha.json";
import appMiasEn from "@vennett/textos/messages/en/appMias.json";
import commonEn from "@vennett/textos/messages/en/common.json";
import strategiesEn from "@vennett/textos/messages/en/strategies.json";
import appFichaEn from "@vennett/textos/messages/en/appFicha.json";
import type { Ficha } from "@/lib/liga/api";
import { invalidar } from "@/lib/liga/cache";
import type { Periodo } from "@/lib/liga/grafica";
import { escudoAleatorio } from "../_ui/Escudo";
import { PaginaJugando, type AccionesElemento } from "./PaginaMias";
import type { ElementoMias } from "./modelo";

const api = vi.hoisted(() => ({ getFicha: vi.fn(), getFichaDia: vi.fn() }));
vi.mock("@/lib/liga/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/api")>();
  return { ...real, getFicha: api.getFicha, getFichaDia: api.getFichaDia };
});
vi.mock("@/lib/liga/ficha", () => ({ precargarFicha: vi.fn(), useTrasIdle: () => true }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const messages = { ...commonEs, ...appMiasEs, ...strategiesEs, ...appFichaEs };
const messagesEn = { ...commonEn, ...appMiasEn, ...strategiesEn, ...appFichaEn };
const acciones: AccionesElemento = {
  alEditar: vi.fn(), alAcercarEdicion: vi.fn(), alApuntar: vi.fn(), alCadaMes: vi.fn(),
  alQuitar: vi.fn(), alBorrar: vi.fn(), alAbrirVentana: vi.fn(), alAceptarRevision: vi.fn(),
};
const elemento = (id: string): ElementoMias => ({
  id, esNueva: false, estado: "jug", nombre: "Foso", escudo: escudoAleatorio(),
  cadaDia1: "revisar", recetaId: 1,
});

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  // La gráfica compartida mide su ancho y jsdom no trae el observador.
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  api.getFicha.mockReset();
  api.getFichaDia.mockReset();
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
          periodo="total"
          alCambiarPeriodo={vi.fn()}
          ocupada={false}
          acciones={acciones}
        />
      </NextIntlClientProvider>,
    );
  });
}

function fichaConSerie(id: string): Ficha {
  return {
    id, nombre: "Foso", escudo: escudoAleatorio(), casa: null, autor: null,
    estado: "jugando", visibilidad: "privada", es_dueno: true, jornadas: [], receta: null,
    posiciones: [],
    rendimiento: {
      estado: "disponible", metodologia: "", oficial_hasta: null, provisional_hasta: null,
      serie: [
        { dia: "2026-12-15", estrategia: 0, sp500: 0, provisional: false, salto: false },
        { dia: "2026-12-16", estrategia: 1, sp500: 0.5, provisional: false, salto: false },
        { dia: "2026-12-17", estrategia: 3, sp500: 1, provisional: false, salto: false },
      ],
      metricas: null,
    },
    mercado: null,
  } as unknown as Ficha;
}

function JugandoConEstado({ id, textos, locale }: {
  id: string; textos: typeof messages; locale: "es" | "en";
}) {
  const [periodo, setPeriodo] = useState<Periodo>("total");
  return (
    <NextIntlClientProvider locale={locale} messages={textos}>
      <PaginaJugando
        elemento={elemento(id)}
        cercana
        periodo={periodo}
        alCambiarPeriodo={setPeriodo}
        ocupada={false}
        acciones={acciones}
      />
    </NextIntlClientProvider>
  );
}

describe("PaginaJugando con los seis periodos", () => {
  it("en español e inglés pinta 1D 1S 1M 1A 5A TODO y su aria completo", async () => {
    api.getFicha.mockResolvedValue(fichaConSerie("e-periodos"));
    invalidar("ficha:e-periodos");
    await act(async () => {
      root.render(<JugandoConEstado id="e-periodos" textos={messages} locale="es" />);
      await Promise.resolve();
      await Promise.resolve();
    });
    let botones = [...container.querySelectorAll<HTMLButtonElement>(".fi-periodo-btn")];
    expect(botones.map((b) => b.textContent)).toEqual(["1D", "1S", "1M", "1A", "5A", "TODO"]);
    expect(botones[5]!.getAttribute("aria-pressed")).toBe("true");
    expect(botones[4]!.getAttribute("aria-label")).toBe("5A, últimos cinco años");

    invalidar("ficha:e-periodos");
    await act(async () => {
      root.render(<JugandoConEstado id="e-periodos" textos={messagesEn} locale="en" />);
      await Promise.resolve();
      await Promise.resolve();
    });
    botones = [...container.querySelectorAll<HTMLButtonElement>(".fi-periodo-btn")];
    expect(botones.map((b) => b.textContent)).toEqual(["1D", "1W", "1M", "1Y", "5Y", "ALL"]);
    expect(botones[4]!.getAttribute("aria-label")).toBe("5Y, last five years");
  });

  it("al elegir 1D carga A3, mantiene la curva previa atenuada y muestra Reintentar si falla", async () => {
    api.getFicha.mockResolvedValue(fichaConSerie("e-dia"));
    let resolverDia!: (valor: unknown) => void;
    api.getFichaDia.mockImplementation(() => new Promise((resolver) => { resolverDia = resolver; }));
    invalidar("ficha:e-dia", "ficha:dia:e-dia");
    await act(async () => {
      root.render(<JugandoConEstado id="e-dia" textos={messages} locale="es" />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const boton = (texto: string) => [...container.querySelectorAll<HTMLButtonElement>(".fi-periodo-btn")]
      .find((b) => b.textContent === texto)!;
    await act(async () => {
      boton("1D").click();
      await Promise.resolve();
    });
    expect(api.getFichaDia).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".fi-graf.atenuada")).not.toBeNull();
    await act(async () => {
      resolverDia("Fallo de 1D");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector(".fi-graf-error")?.textContent).toContain("Fallo de 1D");
    expect(container.querySelector(".fi-graf-reintentar")).not.toBeNull();
    expect(boton("1M")).toBeTruthy();
    act(() => boton("1M").click());
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector(".fi-graf-error")).toBeNull();
    expect(container.querySelector(".fi-graf svg")).not.toBeNull();
  });
});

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

  it("en la que mejor y peor va, un valor que redondea a 0,0 queda neutro y no verde", async () => {
    const ficha = {
      id: "e-cero", nombre: "Foso", escudo: escudoAleatorio(), casa: null, autor: null,
      estado: "jugando", visibilidad: "privada", es_dueno: true, jornadas: [], receta: null,
      posiciones: [
        { ticker: "AAA", nombre: "Alfa", peso: 50, retorno: 0.02 },
        { ticker: "BBB", nombre: "Beta", peso: 50, retorno: -0.02 },
      ],
      rendimiento: { serie: [] }, mercado: null,
    } as unknown as Ficha;
    api.getFicha.mockResolvedValue(ficha);
    await pintar("e-cero");
    const datos = [...container.querySelectorAll(".mi-mv-dato")];
    expect(datos).toHaveLength(2);
    for (const d of datos) {
      expect(d.textContent).toContain("0,0");
      expect(d.classList.contains("bien")).toBe(false);
      expect(d.classList.contains("mal")).toBe(false);
    }
  });
});

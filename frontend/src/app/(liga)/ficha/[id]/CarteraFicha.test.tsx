// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import type { Ficha } from "@/lib/liga/api";
import type { EvidenciaFormacion } from "@/lib/liga/evidencia";
import appFicha from "@vennett/textos/messages/es/appFicha.json";
import builder from "@vennett/textos/messages/es/builder.json";
import league from "@vennett/textos/messages/es/league.json";
import strategies from "@vennett/textos/messages/es/strategies.json";
import { CarteraFicha } from "./CarteraFicha";

vi.mock("next/link", () => ({ default: ({ children, ...props }: ComponentProps<"a">) => <a {...props}>{children}</a> }));
vi.mock("@/lib/liga/cache", () => ({
  clavePreviewHoy: (id: string, receta: string) => `preview-hoy:${id}:${receta}`,
  useCache: () => ({ datos: undefined, cargando: false, fallo: false, refrescar: vi.fn() }),
}));
vi.mock("@/lib/liga/api", async (importOriginal) => ({ ...(await importOriginal<object>()), getNotasEmpresa: vi.fn() }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; };

const mensajes = { ...strategies, ...league, ...builder, ...appFicha };
let raiz: Root | undefined;
let contenedor: HTMLDivElement | undefined;
afterEach(() => {
  if (raiz) act(() => raiz!.unmount());
  raiz = undefined; contenedor?.remove(); contenedor = undefined;
});

function pintar(ficha: Ficha, nuevas: string[] = []): HTMLDivElement {
  contenedor = document.createElement("div");
  document.body.append(contenedor);
  raiz = createRoot(contenedor);
  act(() => raiz!.render(
    <NextIntlClientProvider locale="es" messages={mensajes}>
      <CarteraFicha ficha={ficha} nuevas={nuevas} />
    </NextIntlClientProvider>,
  ));
  return contenedor;
}

const rend = (diff: number | null) => ({
  estado: "disponible" as const, desde: "2026-10-31", hasta: "2026-11-13", rentabilidad_pct: 4, sp500_pct: 2,
  diferencia_pp: diff, incompleta: false,
});
const regla = (cumple: boolean | null) => [{ clave: "deuda", titulo: "Deuda baja", cumple, motivo: null }];

function evidencia(extra: Partial<EvidenciaFormacion> = {}): EvidenciaFormacion {
  return {
    formacion: {
      inscripcion_id: 1, jornada_id: 1, jornada_numero: 7, jornada_total: 12, desde: "2026-10-31", hasta: "2026-11-27",
      metodo: "seleccion", receta_id: 1, receta_vigente: true, estado_foto: "disponible", estado_reglas: "disponible",
      idea: "Empresas sólidas", pregunta: null, pesos: { negocio: 3, precio: 1 }, reglas: [{ clave: "deuda", titulo: "Deuda baja", detalle: "máx. 2" }],
      n_empresas: 5, reparto: "igual", max_por_sector: null,
    },
    posiciones: [
      { ticker: "AAA", peso: 60, origen: "seleccion", reglas: regla(true), rendimiento: rend(2) },
      { ticker: "BBB", peso: 40, origen: "mantenida", reglas: regla(true), rendimiento: rend(-1) },
    ],
    cambios: null,
    ...extra,
  };
}

function base(extra: Partial<Ficha> = {}): Ficha {
  return {
    id: "e1", nombre: "Foso", escudo: { forma: "escudo", dibujo: "liso", color1: "#0B6E68", color2: null, iniciales: null },
    casa: null, autor: "Ana", estado: "jugando", visibilidad: "publicada", es_dueno: false, jornadas: [], receta: null,
    posiciones: [
      { ticker: "AAA", nombre: "Alpha Corp", peso: 60 },
      { ticker: "BBB", nombre: "Beta Inc", peso: 40 },
    ],
    rendimiento: {
      estado: "disponible", metodologia: "x", oficial_hasta: null, provisional_hasta: null, serie: [], metricas: null,
      evidencia: evidencia(),
    },
    mercado: {
      desde: "2026-10-31", dia: "2026-11-13", consultado: "2026-11-13T15:05:00Z", en_vivo: true, rentabilidad: 1.5, sp500: 1, diferencia: 0.5,
      empresas: { AAA: { precio: 498.12, rentabilidad: 3, dia: "2026-11-13" }, BBB: { precio: 10, rentabilidad: 0.5, dia: "2026-11-13" } },
    },
    ...extra,
  };
}

it("cambia el dato de toda la lista con la píldora y enseña nombre y subtítulo como la app", () => {
  const c = pintar(base());
  const pildoras = () => Array.from(c.querySelectorAll<HTMLButtonElement>(".lv-pildora"));
  expect(c.querySelector(".fi-lista-cab")?.textContent).toContain("1 por encima del S&P");
  expect(c.querySelector(".fi-cab-ciclo")?.textContent).toBe("Semana");
  expect(pildoras().map((p) => p.className)).toEqual(["lv-pildora bien", "lv-pildora mal"]);
  expect(c.querySelector(".fi-emp-abre b")?.textContent).toBe("Alpha Corp");
  expect(c.querySelector(".fi-emp-abre small")?.textContent).toBe("AAA, 498,12\u00A0$");
  act(() => pildoras()[0]!.click());
  expect(c.querySelector(".fi-cab-ciclo")?.textContent).toBe("Peso");
  expect(pildoras().map((p) => p.textContent)).toEqual(["60,0\u00A0%", "40,0\u00A0%"]);
  expect(pildoras().every((p) => p.className === "lv-pildora")).toBe(true);
  act(() => pildoras()[0]!.click());
  expect(c.querySelector(".fi-cab-ciclo")?.textContent).toBe("vs S&P");
  expect(pildoras().map((p) => p.textContent)).toEqual(["+2,0", "−1,0"]);
  expect(pildoras().map((p) => p.className)).toEqual(["lv-pildora bien", "lv-pildora mal"]);
  act(() => pildoras()[0]!.click());
  expect(c.querySelector(".fi-cab-ciclo")?.textContent).toBe("Semana");
});

it("marca la empresa nueva en petróleo con el texto de la app", () => {
  const c = pintar(base(), ["BBB"]);
  const filas = c.querySelectorAll(".fi-emp-fila");
  expect(filas[1]!.querySelector("small")?.className).toBe("nuevo");
  expect(filas[1]!.querySelector("small")?.textContent).toBe("BBB, entra esta jornada");
  expect(filas[0]!.querySelector("small")?.className).toBe("");
});

it("enseña el bloque privado plano cuando la cartera es privada", () => {
  const c = pintar(base({ posiciones: [], rendimiento: { estado: "privado", metodologia: "x", oficial_hasta: null, provisional_hasta: null, serie: [], metricas: null } }));
  expect(c.querySelector(".fi-privado h2")?.textContent).toBe("Cartera privada");
  expect(c.querySelector(".fi-privado p")?.textContent).toBe("Quien la creó solo comparte el resultado.");
  expect(c.querySelector(".fi-lista-plana")).toBeNull();
});

it("en Omega el tercer dato es Desde la compra y respeta el signo", () => {
  const c = pintar(base({
    casa: "omega", rendimiento: null,
    posiciones: [{ ticker: "AAA", nombre: "Alpha Corp", peso: 20, precio: 11, retorno: 12.5, entrada_dia: "2026-11-04", entrada_precio: 9.8 }],
  }));
  expect(c.querySelector(".fi-lista-cab")?.textContent).toContain("1 empresa");
  const pildora = c.querySelector<HTMLButtonElement>(".lv-pildora")!;
  act(() => pildora.click());
  act(() => pildora.click());
  expect(c.querySelector(".fi-cab-ciclo")?.textContent).toBe("Desde la compra");
  expect(pildora.textContent).toBe("+12,5\u00A0%");
  expect(pildora.className).toBe("lv-pildora bien");
  expect(c.querySelector(".fi-pie")?.textContent).not.toContain("recomendación");
});

it("lista los cambios con el motivo de la primera regla que falla", () => {
  const c = pintar(base({
    rendimiento: {
      estado: "disponible", metodologia: "x", oficial_hasta: null, provisional_hasta: null, serie: [], metricas: null,
      evidencia: evidencia({
        cambios: {
          desde_inscripcion_id: 0, metodologia_cambio: false, entradas: ["CCC"],
          salidas: [
            { ticker: "DDD", causa: "regla_no_cumplida", reglas: regla(false) },
            { ticker: "EEE", causa: "sigue_elegible_sin_entrar", reglas: [] },
          ],
        },
      }),
    },
  }));
  expect(c.querySelector(".fi-cambios h2")?.textContent).toMatch(/^Cambios del 31 oct/);
  const filas = Array.from(c.querySelectorAll(".fi-cambios .fi-emp-izq")).map((x) => x.textContent);
  expect(filas).toEqual([
    "CCCEntra",
    "DDDSale: No cumple «Deuda baja»",
    "EEESale: Sigue siendo elegible, pero no entra en la nueva cartera.",
  ]);
  expect(c.textContent).toContain("Estrategia de un usuario");
});

it("con la receta no vigente avisa y abre el método histórico en una hoja", () => {
  const ev = evidencia();
  ev.formacion.receta_vigente = false;
  ev.formacion.estado_foto = "sin_datos";
  const c = pintar(base({ rendimiento: { estado: "disponible", metodologia: "x", oficial_hasta: null, provisional_hasta: null, serie: [], metricas: null, evidencia: ev } }));
  expect(c.textContent).toContain("La metodología guardada cambió después");
  const boton = Array.from(c.querySelectorAll<HTMLButtonElement>("button.fi-fila-enlace")).find((b) => b.textContent === "Método con el que se formó")!;
  act(() => boton.click());
  const dialogo = Array.from(c.querySelectorAll("dialog")).find((d) => d.open)!;
  expect(dialogo.textContent).toContain("Empresas sólidas");
  expect(dialogo.textContent).toContain("máx. 2");
  expect(dialogo.textContent).toContain("Calidad del negocio");
  expect(dialogo.textContent).toContain("75");
});

it("abre la hoja de la empresa con su nombre al tocar la fila", () => {
  const c = pintar(base());
  act(() => c.querySelector<HTMLButtonElement>(".fi-emp-abre")!.click());
  const dialogo = Array.from(c.querySelectorAll("dialog")).find((d) => d.open)!;
  expect(dialogo.querySelector("h2")?.textContent).toBe("Alpha Corp");
});

it("muestra la fila de Caja cuando las posiciones suman menos de 100 % y la oculta al 100 %", () => {
  const llena = pintar(base({ rendimiento: null, posiciones: [{ ticker: "AAA", nombre: "Alpha Corp", peso: 100 }] }));
  expect(llena.textContent).not.toContain("Caja");

  const conCaja = pintar(base({ rendimiento: null, posiciones: [{ ticker: "AAA", nombre: "Alpha Corp", peso: 60 }] }));
  expect(conCaja.textContent).toContain("Caja");
  expect(conCaja.textContent).toContain("Sin invertir · 0 %");
});

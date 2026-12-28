// @vitest-environment jsdom
// Comprueba Privadas en móvil/tablet (paginador horizontal y selector en el título) y en escritorio
// (maestro y detalle con lista fija, clasificación y panel lateral). Datos de ejemplo.
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LigaDetalle, LigaResumen } from "@/lib/liga/api";

let datosCache: unknown = null;
let detallesPorClave: Record<string, unknown> = {};
let esEscritorioMock = false;
let paramsMock: { id?: string } = {};
const pushMock = vi.fn();
const replaceMock = vi.fn();

vi.mock("next-intl", async () => {
  const [common, league, strategies, privadas, app, appLiga] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"), import("@vennett/textos/messages/es/league.json"),
    import("@vennett/textos/messages/es/strategies.json"), import("@vennett/textos/messages/es/privateLeagues.json"),
    import("@vennett/textos/messages/es/app.json"), import("@vennett/textos/messages/es/appLiga.json"),
  ]);
  const catalogo = { ...common.default, ...league.default, ...strategies.default, ...privadas.default,
    ...app.default, ...appLiga.default } as Record<string, string>;
  const t = (key: string, valores?: Record<string, string | number>) => {
    const plantilla = catalogo[key] ?? key;
    if (key === "private_leagues_people" || key === "private_leagues_people_with") {
      const n = Number(valores?.count ?? 0);
      const base = n === 1 ? "1 persona" : `${n} personas`;
      return key === "private_leagues_people_with" ? `${base}, con ${valores?.strategy}` : base;
    }
    return plantilla.replace(/\{(\w+)\}/g, (_, nombre: string) => String(valores?.[nombre] ?? `{${nombre}}`));
  };
  return { useTranslations: () => t, useLocale: () => "es" };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  useParams: () => paramsMock,
}));
vi.mock("next/link", async () => {
  const react = await import("react");
  return {
    default: ({ children, href, className, ...rest }: { children: ReactNode; href: string; className?: string }) =>
      react.createElement("a", { href, className, ...rest }, children),
  };
});
let puedeCrear = true;
vi.mock("../_sesion/SesionContext", () => ({
  useSesionRequerida: () => ({ estado: "dentro", yo: { puede_crear_liga: puedeCrear } }),
}));
vi.mock("../_sesion/Sesion", () => ({ Sesion: () => null }));
vi.mock("../_avisos/Campana", () => ({ Campana: () => null }));
vi.mock("../_ui/useMedia", () => ({
  useMedia: () => esEscritorioMock,
  useMediaResuelta: () => esEscritorioMock,
}));
vi.mock("@/components/Confirmar", () => ({ useConfirmar: () => ({ confirmar: async () => false, dialogo: null }) }));
vi.mock("@/lib/liga/ficha", () => ({ precargarFicha: vi.fn() }));
vi.mock("@/lib/liga/api", () => ({
  misLigas: vi.fn(), verLiga: vi.fn(), crearLiga: vi.fn(), unirseLiga: vi.fn(),
  rotarCodigoLiga: vi.fn(), expulsarDeLiga: vi.fn(), salirLiga: vi.fn(),
}));
vi.mock("@/lib/liga/cache", () => ({
  invalidar: vi.fn(),
  useCache: (clave: string | null) => ({
    datos: clave === "mis-ligas" ? datosCache : clave ? detallesPorClave[clave] : undefined,
    cargando: false,
    fallo: false,
    refrescar: vi.fn(),
  }),
}));
vi.mock("../_ui", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  BarraPestanas: () => null,
}));

import { MarcoPrivadas } from "./MarcoPrivadas";
import { PaginadorLigas } from "./PaginadorLigas";
import Privadas from "./page";
import PrivadaDetalle from "./[id]/page";

const escudo = { forma: "circulo" as const, dibujo: "liso" as const, color1: "#0B6E68", color2: null, iniciales: null };
const liga = (id: string, nombre: string, puesto: number | null, n: number): LigaResumen =>
  ({ id, nombre, cupo: 50, oculta: false, creada: "2026-11-01", es_dueno: true, codigo: "K7M2QXP4",
    n_miembros: n, mio: null, puesto, sp500_mes: null, lider: null } as unknown as LigaResumen);

const miembro = (alias: string, est: string, mes: number | null, yo = false, sinEstrategia = false) => ({
  alias, es_yo: yo, unido: "2026-11-01T10:00:00Z", jornadas: 1, dif_sp: 0.5, provisional: false,
  acumulado: null, movimiento: null,
  estrategia: sinEstrategia ? null : { id: `${alias}-e`, nombre: est, visibilidad: "publicada", escudo },
  rentabilidad_mes: mes, diferencia_mes: mes == null ? null : mes + 1.6,
  serie_semana: mes == null ? [] : [0, mes], serie_temporada: [],
});

const detalleEjemplo = (id = "liga-1", nombre = "Los del martes"): LigaDetalle => ({
  id, nombre, cupo: 50, oculta: false, creada: "2026-11-01", es_dueno: true,
  codigo: "K7M2QXP4", n_miembros: 4, jornada_numero: 7, jornada_total: 12, datos_hasta: "2026-11-12",
  sp500_mes: -1.6, en_vivo: true, consultado: "2026-11-12T17:30:00Z",
  jornadas: [
    { numero: 6, estado: "cerrada", sp_rentabilidad: "1.2", dia_inicio: "2026-11-02", dia_fin: "2026-11-06" },
    { numero: 7, estado: "formada", sp_rentabilidad: "-1.6", dia_inicio: "2026-11-09", dia_fin: "2026-11-13" },
  ],
  miembros: [
    { ...miembro("Marta", "Brújula verde", 2.4), por_jornada: [{ numero: 6, rentabilidad: "0.5", diferencia: "-0.7" }] },
    { ...miembro("Tú", "Mi cartera", -0.4, true), por_jornada: [{ numero: 6, rentabilidad: "3.1", diferencia: "1.9" }] },
    { ...miembro("Dani", "Cartera tranquila", 0.9), por_jornada: [] },
    miembro("Carmen", "", null, false, true),
  ],
} as unknown as LigaDetalle);

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const proto = HTMLElement.prototype as unknown as { showModal?: () => void; close?: () => void; scrollTo?: () => void };
  proto.showModal ??= function (this: HTMLElement) { this.setAttribute("open", ""); };
  proto.close ??= function (this: HTMLElement) { this.removeAttribute("open"); };
  proto.scrollTo ??= () => {};
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  esEscritorioMock = false;
  paramsMock = {};
  puedeCrear = true;
  datosCache = null;
  detallesPorClave = {};
  pushMock.mockReset();
  replaceMock.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const texto = () => container.textContent ?? "";
const boton = (nombre: string) => [...container.querySelectorAll("button")].find(
  (b) => b.getAttribute("aria-label") === nombre || b.textContent?.trim() === nombre,
) as HTMLButtonElement | undefined;

describe("Privadas en móvil y tablet (como la app)", () => {
  it("abre directamente la primera liga en un paginador horizontal con la página final Otra liga", () => {
    datosCache = [liga("liga-1", "Los del martes", 3, 4), liga("liga-2", "Pádel y bolsa", 2, 3)];
    detallesPorClave = {
      "liga:liga-1": detalleEjemplo("liga-1", "Los del martes"),
      "liga:liga-2": detalleEjemplo("liga-2", "Pádel y bolsa"),
    };
    act(() => root.render(<MarcoPrivadas><Privadas /></MarcoPrivadas>));

    expect(container.querySelectorAll(".pv-paginador .pv-pagina")).toHaveLength(3);
    expect(container.querySelectorAll(".pv-puntos .pg-punto")).toHaveLength(3);
    expect(texto()).toContain("Los del martes");
    expect(texto()).toContain("Brújula verde");
    expect(texto()).toContain("Otra liga");
  });

  it("como la app, el título es fijo y se cambia de liga con los puntos del paginador", () => {
    datosCache = [liga("liga-1", "Los del martes", 3, 4), liga("liga-2", "Pádel y bolsa", 2, 3)];
    detallesPorClave = {
      "liga:liga-1": detalleEjemplo("liga-1", "Los del martes"),
      "liga:liga-2": detalleEjemplo("liga-2", "Pádel y bolsa"),
    };
    act(() => root.render(<MarcoPrivadas><Privadas /></MarcoPrivadas>));

    expect(container.querySelector(".pv-titulo-btn")).toBeNull();
    expect(container.querySelector(".pv-movil .cab-titulo")?.textContent).toBe("Ligas privadas");
    expect(container.querySelectorAll(".pv-puntos .pg-punto")).toHaveLength(3);
  });

  it("ofrece unirse y crear desde el «+» de la cabecera", () => {
    datosCache = [];
    act(() => root.render(<MarcoPrivadas><Privadas /></MarcoPrivadas>));

    const mas = boton("Unirme o crear una liga");
    expect(mas).toBeDefined();
    act(() => mas?.click());
    expect(texto()).toContain("Unirme con código");
    expect(texto()).toContain("Crear liga");
  });

  it("sin ligas muestra el estado vacío Compite con tu grupo", () => {
    datosCache = [];
    act(() => root.render(<MarcoPrivadas><Privadas /></MarcoPrivadas>));
    expect(texto()).toContain("Compite con tu grupo");
    expect(boton("Unirme con código")).toBeDefined();
  });

  it("cuando solo hay una persona en la liga muestra el bloque Solo estás tú con el código", () => {
    datosCache = [liga("liga-solo", "Oficina", 1, 1)];
    detallesPorClave = {
      "liga:liga-solo": {
        ...detalleEjemplo("liga-solo", "Oficina"),
        n_miembros: 1,
        miembros: [miembro("Tú", "Mi cartera", 1.2, true)],
      },
    };
    act(() => root.render(<MarcoPrivadas><Privadas /></MarcoPrivadas>));
    expect(texto()).toContain("Solo estás tú");
    expect(texto()).toContain("K7M2QXP4");
    expect(texto()).toContain("Copiar código");
  });

  it("(g) un cambio externo de idInicial sincroniza scroll y puntos en Privadas", () => {
    datosCache = [liga("liga-1", "Los del martes", 3, 4), liga("liga-2", "Pádel y bolsa", 2, 3)];
    detallesPorClave = {
      "liga:liga-1": detalleEjemplo("liga-1", "Los del martes"),
      "liga:liga-2": detalleEjemplo("liga-2", "Pádel y bolsa"),
    };
    act(() => root.render(<MarcoPrivadas><PaginadorLigas idInicial="liga-2" /></MarcoPrivadas>));
    const pag = container.querySelector<HTMLDivElement>(".pv-paginador")!;
    let scrollActual = 0;
    const scrolls: number[] = [];
    Object.defineProperty(pag, "clientWidth", { value: 346, configurable: true });
    Object.defineProperty(pag, "scrollLeft", {
      get: () => scrollActual,
      set: (v: number) => { scrollActual = v; scrolls.push(v); },
      configurable: true,
    });
    const puntos = () => [...container.querySelectorAll<HTMLButtonElement>(".pv-puntos .pg-punto")];
    expect(puntos()[1]!.getAttribute("aria-current")).toBe("page");

    // Deslizar a la pagina Otra liga (indice 2), luego un cambio externo vuelve a liga-1 (indice 0).
    scrollActual = 692;
    act(() => { pag.dispatchEvent(new Event("scroll")); });
    expect(puntos()[2]!.getAttribute("aria-current")).toBe("page");

    act(() => root.render(<MarcoPrivadas><PaginadorLigas idInicial="liga-1" /></MarcoPrivadas>));
    expect(puntos()[0]!.getAttribute("aria-current")).toBe("page");
    expect(scrolls.at(-1)).toBe(0);
  });
});

describe("Privadas en escritorio (>= 1024 px, maestro y detalle)", () => {
  beforeEach(() => {
    esEscritorioMock = true;
  });

  it("muestra la lista maestra a la izquierda con la liga abierta marcada y abre la primera en /privadas", () => {
    datosCache = [liga("liga-1", "Los del martes", 3, 4), liga("liga-2", "Pádel y bolsa", 2, 3)];
    detallesPorClave = { "liga:liga-1": detalleEjemplo("liga-1", "Los del martes") };
    act(() => root.render(<MarcoPrivadas><Privadas /></MarcoPrivadas>));

    const maestro = container.querySelector(".pv-maestro");
    expect(maestro).not.toBeNull();
    const filas = maestro?.querySelectorAll(".pv-fila");
    expect(filas).toHaveLength(2);
    expect(filas?.[0].classList.contains("activa")).toBe(true);
    expect(filas?.[0].getAttribute("aria-current")).toBe("page");
    expect(replaceMock).toHaveBeenCalledWith("/privadas/liga-1");
    expect(texto()).toContain("Brújula verde");
    expect(texto()).toContain("Invitar");
  });

  it("en /privadas sin ligas muestra el estado vacío con crear y unirse", () => {
    datosCache = [];
    act(() => root.render(<MarcoPrivadas><Privadas /></MarcoPrivadas>));
    expect(container.querySelector(".pv-vacio-esc")).not.toBeNull();
    expect(texto()).toContain("Compite con tu grupo");
    expect(boton("Crear liga")).toBeDefined();
    expect(boton("Unirme con código")).toBeDefined();
  });

  it("pinta el ranking, selector de jornada, pendientes, panel lateral y abre la hoja de invitar", () => {
    paramsMock = { id: "liga-1" };
    datosCache = [liga("liga-1", "Los del martes", 3, 4)];
    detallesPorClave = { "liga:liga-1": detalleEjemplo("liga-1", "Los del martes") };
    act(() => root.render(<MarcoPrivadas><PrivadaDetalle /></MarcoPrivadas>));

    expect(texto()).toContain("Los del martes");
    expect(texto()).toContain("Jornada 7 de 12");
    expect(texto()).toContain("Brújula verde");
    expect(texto()).toContain("Mi cartera");
    expect(container.querySelectorAll("li.lv-fila")).toHaveLength(3);
    expect(texto()).toContain("Sin resultado");
    expect(texto()).toContain("Cómo se compara");

    // Retroceder a la jornada 6 cerrada actualiza el selector, el puesto hero y los pendientes.
    act(() => boton("Jornada anterior")?.click());
    expect(texto()).toContain("Jornada 6 de 12");
    expect(texto()).toContain("Cerrada");
    expect(texto()).toContain("de 2 en la jornada 6");
    expect(texto()).toContain("No estaba en la jornada 6");
    expect(container.querySelectorAll("li.lv-fila")).toHaveLength(2);

    act(() => boton("Invitar")?.click());
    expect(texto()).toContain("K7M2QXP4");
    expect(texto()).toContain("Copiar código");
    expect(texto()).toContain("Cambiar código de invitación");
  });
});

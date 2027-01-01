// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ valor: "fuera" as "cargando" | "fuera" | "dentro" }));
const navegacion = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("../_sesion/SesionContext", () => ({ useRedirigirSiHaySesion: () => sesion.valor }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: navegacion.push, replace: vi.fn() }) }));
vi.mock("@/components/TurnstileWidget", () => ({ default: () => null }));
vi.mock("./portada.css", () => ({}));
vi.mock("../_ui/marco-publico.css", () => ({}));
vi.mock("@/components/selector-idioma.css", () => ({}));
vi.mock("@/components/aviso-idioma.css", () => ({}));
vi.mock("./globo/motor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./globo/motor")>();
  class GloboMock {
    encender = vi.fn();
    senalar = vi.fn();
    destruir = vi.fn();
  }
  return { ...actual, Globo: GloboMock };
});
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({ href, children, onClick, ...resto }: { href: string; children?: unknown; onClick?: (ev: unknown) => void }) =>
      React.createElement("a", { href, onClick, ...resto }, children as never),
  };
});

import esAccount from "@vennett/textos/messages/es/account.json";
import esBlog from "@vennett/textos/messages/es/blog.json";
import esBuilder from "@vennett/textos/messages/es/builder.json";
import esCommon from "@vennett/textos/messages/es/common.json";
import esCriptico from "@vennett/textos/messages/es/criptico.json";
import esEstrategias from "@vennett/textos/messages/es/estrategias.json";
import esLanding from "@vennett/textos/messages/es/landing.json";
import esPantallas from "@vennett/textos/messages/es/pantallas.json";
import { verRecetaPortada } from "@/lib/liga/ideaPortada";
import type { IdeaPublicaOut } from "@/lib/liga/ideaPublica";
import { ORDEN_ESTILOS, type PortadaDemo } from "@/lib/liga/portada";
import { ESTILOS } from "../estrategias/estilos";
import { CLAVE_RESULTADO_PORTADA } from "./Demo";
import { Portada } from "./Portada";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MENSAJES_ES = {
  ...esAccount, ...esBlog, ...esBuilder, ...esCommon, ...esCriptico, ...esEstrategias, ...esLanding, ...esPantallas,
};

const N = 5692;
const VACIO = "0".repeat(Math.ceil(N / 4));
const DIEZ_EMPRESAS = Array.from({ length: 10 }, (_, i) => ({
  ticker: `T${i + 1}`,
  nombre: `Empresa ${i + 1}`,
  rango: i + 1,
  nota: 90 - i,
}));

const DEMO: PortadaDemo = {
  foto_id: 2,
  notas_del: "2026-11-30T22:00:00+00:00",
  total: N,
  anillos: [],
  estilos: Object.fromEntries(
    ORDEN_ESTILOS.map((clave, i) => [clave, {
      pasan: 200 - i * 10,
      mapa: VACIO,
      cinco: DIEZ_EMPRESAS.slice(0, 5),
      elegidas: DIEZ_EMPRESAS,
      reglas: [],
    }]),
  ),
  semana: null,
  casa_acumulada: [],
};

const IDEA_OK: IdeaPublicaOut = {
  frase: "Empresas rentables, con poca deuda y que paguen dividendo",
  reglas: [
    { clave: "rentables", titulo: "Muy rentables", detalle: "mín. 15 %", params: { roe_pct: 15 }, fragmento: "rentables" },
    { clave: "deuda", titulo: "Poca deuda", detalle: "máx. 2", params: { anios: 2 }, fragmento: "con poca deuda" },
    { clave: "dividendo", titulo: "Reparte dividendo", detalle: "mín. 3 %", params: { dividendo_pct: 3 }, fragmento: "que paguen dividendo" },
  ],
  sin_aplicar: ["buena reputación"],
  total: N,
  pasan: 35,
  elegidas: DIEZ_EMPRESAS.slice(0, 7),
  mapa: VACIO,
};

describe("Portada con ideaPortada real", () => {
  let contenedor: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    navegacion.push.mockClear();
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    contenedor = document.createElement("div");
    document.body.append(contenedor);
    root = createRoot(contenedor);
  });

  afterEach(() => {
    act(() => root.unmount());
    contenedor.remove();
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function montar() {
    act(() => {
      root.render(
        <NextIntlClientProvider locale="es" messages={MENSAJES_ES} timeZone="Europe/Madrid">
          <Portada demo={DEMO} criptico={null} />
        </NextIntlClientProvider>,
      );
    });
  }

  it("los 8 estilos guardados desde la portada vuelven intactos en verRecetaPortada()", () => {
    montar();
    const radios = [...contenedor.querySelectorAll<HTMLButtonElement>('.pi-estilos [role="radio"]')];
    expect(radios).toHaveLength(ORDEN_ESTILOS.length);

    ORDEN_ESTILOS.forEach((clave, idx) => {
      act(() => radios[idx].click());
      act(() => contenedor.querySelector<HTMLAnchorElement>(".pi-res-acciones a.btn.pri")!.click());

      const guardada = verRecetaPortada();
      const catalogo = ESTILOS.find((e) => e.clave === clave)!;
      expect(guardada).not.toBeNull();
      expect(guardada).toEqual({
        idea: "",
        estilo: clave,
        reglas: catalogo.reglas,
        pesos: catalogo.pesos,
        n_empresas: 5,
        reparto: catalogo.reparto,
        max_por_sector: catalogo.max_por_sector,
        resumen: { reglas: catalogo.reglas.length, empresas: 5 },
      });
    });
  });

  it("una idea propia guardada vuelve intacta en verRecetaPortada() y se restaura tras volver sin llamar a la API", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(IDEA_OK), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    montar();

    const campo = contenedor.querySelector<HTMLTextAreaElement>(".pi-input")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    act(() => {
      setter.call(campo, IDEA_OK.frase);
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      contenedor.querySelector<HTMLFormElement>(".pi-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Cambiar tamaño a 7 y guardar.
    const botonesN = [...contenedor.querySelectorAll<HTMLButtonElement>('.criba-n[role="group"] button')];
    act(() => botonesN[2].click());
    act(() => contenedor.querySelector<HTMLAnchorElement>(".pi-res-acciones a.btn.pri")!.click());

    const guardada = verRecetaPortada();
    expect(guardada).toEqual({
      idea: IDEA_OK.frase,
      reglas: IDEA_OK.reglas.map(({ clave, params }) => ({ clave, params })),
      pesos: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 },
      n_empresas: 7,
      reparto: "igual",
      max_por_sector: 2,
      resumen: { reglas: 3, empresas: 7 },
    });

    // Simular vuelta desde registro ("Volver al resultado" o Atrás): remonta sin llamar a la API.
    act(() => root.unmount());
    root = createRoot(contenedor);
    fetchSpy.mockClear();
    montar();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(contenedor.querySelector<HTMLTextAreaElement>(".pi-input")?.value).toBe(IDEA_OK.frase);
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 35 y entran 7.");
    expect(contenedor.querySelectorAll(".pi-elegida")).toHaveLength(7);
    expect(contenedor.querySelector(".pi-sin-aplicar")?.textContent).toBe("Sin aplicar: buena reputación");
  });

  it("restaura un estilo y tamaño guardados y descarta datos corruptos en sessionStorage", () => {
    montar();
    const radios = [...contenedor.querySelectorAll<HTMLButtonElement>('.pi-estilos [role="radio"]')];
    act(() => radios[3].click());
    const botonesN = [...contenedor.querySelectorAll<HTMLButtonElement>('.criba-n[role="group"] button')];
    act(() => botonesN[3].click());
    act(() => contenedor.querySelector<HTMLAnchorElement>(".pi-res-acciones a.btn.pri")!.click());

    act(() => root.unmount());
    root = createRoot(contenedor);
    montar();

    const radiosTras = [...contenedor.querySelectorAll<HTMLButtonElement>('.pi-estilos [role="radio"]')];
    expect(radiosTras[3].getAttribute("aria-checked")).toBe("true");
    expect(contenedor.querySelectorAll(".pi-elegida")).toHaveLength(10);

    // Datos corruptos: se borran y arranca en el primer estilo.
    act(() => root.unmount());
    window.sessionStorage.setItem(CLAVE_RESULTADO_PORTADA, "{no-es-json");
    root = createRoot(contenedor);
    montar();
    expect(window.sessionStorage.getItem(CLAVE_RESULTADO_PORTADA)).toBeNull();
    expect(contenedor.querySelectorAll<HTMLButtonElement>('.pi-estilos [role="radio"]')[0].getAttribute("aria-checked")).toBe("true");
  });
});

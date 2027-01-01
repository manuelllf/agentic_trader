// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ valor: "fuera" as "cargando" | "fuera" | "dentro" }));
const globoMock = vi.hoisted(() => ({
  encender: vi.fn(),
  senalar: vi.fn(),
  destruir: vi.fn(),
}));
const navegacion = vi.hoisted(() => ({ push: vi.fn() }));
const guardarRecetaMock = vi.hoisted(() => vi.fn());
const turnstileMock = vi.hoisted(() => ({
  onToken: null as null | ((tok: string) => void),
  onInteractive: undefined as undefined | (() => void),
  props: [] as { action?: string; enabled?: boolean; resetKey?: number }[],
}));

vi.mock("../_sesion/SesionContext", () => ({ useRedirigirSiHaySesion: () => sesion.valor }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: navegacion.push, replace: vi.fn() }) }));
vi.mock("@/lib/liga/ideaPortada", () => ({ guardarRecetaPortada: guardarRecetaMock }));
vi.mock("@/components/TurnstileWidget", async () => {
  const React = await import("react");
  return {
    default: (props: { onToken: (tok: string) => void; onInteractive?: () => void; action?: string; enabled?: boolean; resetKey?: number }) => {
      turnstileMock.onToken = props.onToken;
      turnstileMock.onInteractive = props.onInteractive;
      turnstileMock.props.push({ action: props.action, enabled: props.enabled, resetKey: props.resetKey });
      return React.createElement("div", {
        "data-turnstile-mock": "",
        "data-action": props.action ?? "",
        "data-enabled": String(Boolean(props.enabled)),
        "data-reset": String(props.resetKey ?? 0),
      });
    },
  };
});
vi.mock("./portada.css", () => ({}));
vi.mock("../_ui/marco-publico.css", () => ({}));
vi.mock("@/components/selector-idioma.css", () => ({}));
vi.mock("@/components/aviso-idioma.css", () => ({}));
vi.mock("./globo/motor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./globo/motor")>();
  class GloboMock {
    encender = globoMock.encender;
    senalar = globoMock.senalar;
    destruir = globoMock.destruir;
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
import enAccount from "@vennett/textos/messages/en/account.json";
import enBlog from "@vennett/textos/messages/en/blog.json";
import enBuilder from "@vennett/textos/messages/en/builder.json";
import enCommon from "@vennett/textos/messages/en/common.json";
import enCriptico from "@vennett/textos/messages/en/criptico.json";
import enEstrategias from "@vennett/textos/messages/en/estrategias.json";
import enLanding from "@vennett/textos/messages/en/landing.json";
import enPantallas from "@vennett/textos/messages/en/pantallas.json";
import type { EstadoCriptico } from "@/lib/criptico/estado";
import type { IdeaPublicaOut } from "@/lib/liga/ideaPublica";
import type { PortadaDemo } from "@/lib/liga/portada";
import { Portada } from "./Portada";
import type { ArticuloPortada } from "./Secciones";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MENSAJES = {
  es: { ...esAccount, ...esBlog, ...esBuilder, ...esCommon, ...esCriptico, ...esEstrategias, ...esLanding, ...esPantallas },
  en: { ...enAccount, ...enBlog, ...enBuilder, ...enCommon, ...enCriptico, ...enEstrategias, ...enLanding, ...enPantallas },
};

const N = 5692;
const VACIO = "0".repeat(Math.ceil(N / 4));
const DIEZ_EMPRESAS = [
  ["MU", "Micron Technology", 14, 82.7],
  ["SKHY", "SK hynix", 13, 81.8],
  ["FSM", "Fortuna Mining", 1800, 79.8],
  ["AU", "AngloGold Ashanti", 372, 79],
  ["SQM", "Sociedad Química y Minera", 680, 78.6],
  ["NEM", "Newmont", 210, 78.1],
  ["KGC", "Kinross Gold", 490, 77.4],
  ["GFI", "Gold Fields", 520, 76.9],
  ["AEM", "Agnico Eagle Mines", 155, 76.3],
  ["WPM", "Wheaton Precious Metals", 230, 75.8],
].map(([ticker, nombre, rango, nota]) => ({
  ticker: ticker as string,
  nombre: nombre as string,
  rango: rango as number,
  nota: nota as number,
}));

const IDEA_PROPIA_OK: IdeaPublicaOut = {
  frase: "Empresas rentables, con poca deuda y que paguen dividendo",
  reglas: [
    { clave: "rentables", titulo: "Muy rentables", detalle: "mín. 15 %", params: { roe_pct: 15 }, fragmento: "rentables" },
    { clave: "deuda", titulo: "Poca deuda", detalle: "máx. 2", params: { anios: 2 }, fragmento: "con poca deuda" },
    { clave: "dividendo", titulo: "Reparte dividendo", detalle: "mín. 3 %", params: { dividendo_pct: 3 }, fragmento: "que paguen dividendo" },
  ],
  sin_aplicar: [],
  total: N,
  pasan: 35,
  elegidas: DIEZ_EMPRESAS.slice(0, 7),
  mapa: VACIO,
};

const estilo = (pasan: number, cuantas = DIEZ_EMPRESAS.length) => {
  const elegidas = DIEZ_EMPRESAS.slice(0, cuantas);
  return {
    pasan,
    mapa: VACIO,
    cinco: elegidas.slice(0, 5),
    elegidas,
    reglas: [{ clave: "rentables", params: { roe_pct: 15 }, detalle: "ROE de al menos 15 %" }],
  };
};

const DEMO: PortadaDemo = {
  foto_id: 2,
  notas_del: "2026-11-30T22:00:00+00:00",
  total: N,
  anillos: [{ rango: 162, musd: 100000 }, { rango: 900, musd: 10000 }, { rango: 2508, musd: 1000 }],
  estilos: Object.fromEntries(
    ["calidad", "dividendo", "crecimiento", "maduros", "balance", "castigadas", "pequenas", "defensivas"].map((c, i) => [c, estilo(412 - i * 10)]),
  ),
  semana: {
    dia_inicio: "2026-11-16",
    dia_fin: "2026-11-20",
    sp: -8.6,
    casa: [
      { casa: "alpha", rentabilidad: -10.2, dif_sp: -1.6 },
      { casa: "lambda", rentabilidad: -18.5, dif_sp: -9.9 },
      { casa: "omega", rentabilidad: -49.2, dif_sp: -40.6 },
    ],
  },
  casa_acumulada: [
    { casa: "alpha", acumulado: 10.5, sp_acumulado: 4, dif_sp_acumulada: 6.5,
      desde: "2026-10-02", n_jornadas: 3, serie: [
        { dia_fin: "2026-10-09", rentabilidad: 2, sp: 1 },
        { dia_fin: "2026-10-16", rentabilidad: 5, sp: 2 },
        { dia_fin: "2026-10-23", rentabilidad: 10.5, sp: 4 },
      ] },
    { casa: "lambda", acumulado: -2.2, sp_acumulado: 4, dif_sp_acumulada: -6.2,
      desde: "2026-10-02", n_jornadas: 3, serie: [
        { dia_fin: "2026-10-09", rentabilidad: -1, sp: 1 },
        { dia_fin: "2026-10-16", rentabilidad: -2, sp: 2 },
        { dia_fin: "2026-10-23", rentabilidad: -2.2, sp: 4 },
      ] },
    { casa: "omega", acumulado: 1, sp_acumulado: 4, dif_sp_acumulada: -3,
      desde: "2026-10-02", n_jornadas: 3, serie: [
        { dia_fin: "2026-10-09", rentabilidad: 0.5, sp: 1 },
        { dia_fin: "2026-10-16", rentabilidad: 1.2, sp: 2 },
        { dia_fin: "2026-10-23", rentabilidad: 1, sp: 4 },
      ] },
  ],
};

const HOY: EstadoCriptico = { tipo: "hoy", id: 7, longitud: 6, pista: "Lo que se lleva abraza el noreste y tiene cara y cruz", numero: 39, nivel: "media" };
const ARTICULOS: ArticuloPortada[] = [
  { slug: "alpha-vendio-nvda", titulo: "Alpha vendió Nvidia", publicado_en: "2026-11-24T10:00:00Z" },
  { slug: "nvda-10q", titulo: "Nvidia presentó su 10-Q", publicado_en: "2026-12-09T10:00:00Z" },
];

function pintarSsr({ demo = DEMO, criptico = HOY, articulos = ARTICULOS, idioma = "es" }: {
  demo?: PortadaDemo | null; criptico?: EstadoCriptico; articulos?: ArticuloPortada[]; idioma?: "es" | "en";
} = {}) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <NextIntlClientProvider locale={idioma} messages={MENSAJES[idioma]} timeZone="Europe/Madrid">
      <Portada demo={demo} criptico={criptico} articulos={articulos} />
    </NextIntlClientProvider>,
  );
  return host;
}

function escribirIdea(contenedor: HTMLElement, texto: string) {
  const campo = contenedor.querySelector<HTMLTextAreaElement>(".pi-input")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    campo.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
    setter.call(campo, texto);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function enviarForm(contenedor: HTMLElement) {
  const form = contenedor.querySelector<HTMLFormElement>(".pi-form")!;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Portada", () => {
  let contenedor: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    sesion.valor = "fuera";
    globoMock.encender.mockClear();
    globoMock.senalar.mockClear();
    globoMock.destruir.mockClear();
    navegacion.push.mockClear();
    guardarRecetaMock.mockClear();
    turnstileMock.onToken = null;
    turnstileMock.props = [];
    window.sessionStorage.clear();
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    contenedor = document.createElement("div");
    document.body.append(contenedor);
    root = createRoot(contenedor);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });

  afterEach(() => {
    act(() => root.unmount());
    contenedor.remove();
    window.sessionStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function montar({ demo = DEMO, criptico = HOY, articulos = ARTICULOS, idioma = "es" }: {
    demo?: PortadaDemo | null; criptico?: EstadoCriptico; articulos?: ArticuloPortada[]; idioma?: "es" | "en";
  } = {}) {
    act(() => {
      root.render(
        <NextIntlClientProvider locale={idioma} messages={MENSAJES[idioma]} timeZone="Europe/Madrid">
          <Portada demo={demo} criptico={criptico} articulos={articulos} />
        </NextIntlClientProvider>,
      );
    });
  }

  it("con sesión no pinta nada: va a la liga", () => {
    sesion.valor = "dentro";
    expect(pintarSsr().innerHTML).toBe("");
  });

  it.each(["es", "en"] as const)("pinta hero con textarea, garantías, línea de privacidad y resultado inicial en %s", (idioma) => {
    sesion.valor = "cargando";
    const el = pintarSsr({ idioma });
    expect(el.querySelectorAll("header.cp-cab")).toHaveLength(1);
    expect(el.querySelectorAll("footer.pp")).toHaveLength(1);
    expect(el.querySelectorAll("h1")).toHaveLength(1);
    expect(el.querySelectorAll(".pi-garantias li")).toHaveLength(3);
    const bajada = el.querySelector(".pi-bajada")?.textContent ?? "";
    expect(bajada).toContain(idioma === "en" ? "5,692 real companies" : "5.692 empresas reales");

    const textarea = el.querySelector<HTMLTextAreaElement>("textarea.pi-input");
    expect(textarea).not.toBeNull();
    expect(textarea?.maxLength).toBe(300);
    const label = el.querySelector(`label[for="${textarea?.id}"]`);
    expect(label?.textContent?.trim()).toBeTruthy();

    const priv = el.querySelector(".pi-privacidad");
    expect(priv?.textContent).toBe(idioma === "en" ? "By testing it you accept the privacy policy." : "Al probarla aceptas la política de privacidad.");
    expect(priv?.querySelector("a")?.getAttribute("href")).toBe(
      idioma === "en" ? "/en/legal/privacy" : "/legal/privacidad",
    );

    const verEstrategias = el.querySelector("a.pi-link-discreto");
    expect(verEstrategias?.getAttribute("href")).toBe(idioma === "en" ? "/en/strategies" : "/estrategias");

    const tituloRes = el.querySelector(".pi-res-titulo")?.textContent ?? "";
    expect(tituloRes).toBe(
      idioma === "en" ? "Of 5,692 companies, 412 pass and 5 make the cut." : "De 5.692 empresas pasan 412 y entran 5.",
    );
    expect(el.querySelector(".pi-resultado")?.getAttribute("aria-live")).toBe("polite");
    expect(el.querySelector(".pi-res-pie")?.textContent).toContain(idioma === "en" ? "November 30" : "30 de noviembre");

    const orden = [...el.querySelectorAll("main > section")].map((s) => s.id || s.getAttribute("aria-labelledby"));
    expect(orden[0]).toBe("tu-idea");
    expect(orden[1]).toBe("problema");
    expect(orden[2]).toBe("liga-semana");
  });

  it("no llama a la API al cargar ni al escribir, y Turnstile permanece inactivo hasta enfocar", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    montar();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(turnstileMock.props.at(-1)).toMatchObject({ action: "idea_portada", enabled: false });

    const campo = contenedor.querySelector<HTMLTextAreaElement>(".pi-input")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    act(() => {
      setter.call(campo, "Empresas rentables");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(turnstileMock.props.at(-1)).toMatchObject({ action: "idea_portada", enabled: true });
  });

  it("evita envíos duplicados con doble clic y muestra estado leyendo mientras espera", async () => {
    let resolver!: (res: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      () => new Promise<Response>((r) => { resolver = r; }),
    );
    montar();
    escribirIdea(contenedor, "Empresas rentables con poca deuda");

    const form = contenedor.querySelector<HTMLFormElement>(".pi-form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const btn = contenedor.querySelector<HTMLButtonElement>(".pi-form button[type='submit']")!;
    expect(btn.disabled).toBe(true);
    expect(btn.textContent).toBe("Leyendo tu idea");
    expect(contenedor.querySelector(".pi-resultado")?.getAttribute("data-leyendo")).toBe("true");
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 412 y entran 5.");

    await act(async () => { resolver(jsonResponse(IDEA_PROPIA_OK)); });
    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toBe("Probar mi idea");
    expect(contenedor.querySelector(".pi-resultado")?.getAttribute("data-leyendo")).toBe("false");
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 35 y entran 5.");
    expect([...contenedor.querySelectorAll(".pi-dicho mark")].map((m) => m.textContent)).toEqual([
      "rentables",
      "con poca deuda",
      "que paguen dividendo",
    ]);
  });

  it("muestra resultado parcial con sin_aplicar", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      ...IDEA_PROPIA_OK,
      sin_aplicar: ["buena reputación internacional"],
    }));
    montar();
    escribirIdea(contenedor, "Empresas rentables y buena reputación internacional");
    await enviarForm(contenedor);
    expect(contenedor.querySelector(".pi-sin-aplicar")?.textContent).toBe("Sin aplicar: buena reputación internacional");
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 35 y entran 5.");
  });

  it("cuando pasan menos de 3 empresas, oculta el corte y deja Cambiar la idea como acción principal", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      ...IDEA_PROPIA_OK,
      pasan: 2,
      elegidas: DIEZ_EMPRESAS.slice(0, 2),
    }));
    montar();
    escribirIdea(contenedor, "Empresas grandes con dividendo del 8 %");
    await enviarForm(contenedor);
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 2. Hacen falta al menos 3.");
    expect(contenedor.querySelector(".pi-corte-izq")).toBeNull();
    expect(contenedor.querySelector(".pi-globo-wrap")?.hasAttribute("hidden")).toBe(true);
    const accion = contenedor.querySelector<HTMLButtonElement>(".pi-res-acciones .btn.pri")!;
    expect(accion.textContent).toBe("Cambiar la idea");
  });

  it("cuando no se reconoce ninguna regla, avisa bajo el campo y mantiene el resultado anterior", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
      ...IDEA_PROPIA_OK,
      reglas: [],
      pasan: 0,
      elegidas: [],
    }));
    montar();
    escribirIdea(contenedor, "Empresas que vayan a subir mucho");
    await enviarForm(contenedor);
    expect(contenedor.querySelector(".pi-form-msg")?.textContent).toContain("No hemos sacado ninguna regla");
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 412 y entran 5.");
  });

  it.each([
    [404, "Not Found"],
    [429, JSON.stringify({ detail: { codigo: "demasiadas_peticiones" } })],
    [503, JSON.stringify({ detail: { codigo: "idea_no_disponible" } })],
  ])("trata HTTP %i como sin cupo, mantiene el resultado y los estilos siguen funcionando", async (status, body) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, { status }));
    montar();
    escribirIdea(contenedor, "Empresas rentables");
    await enviarForm(contenedor);
    const msg = contenedor.querySelector(".pi-form-msg")!;
    expect(msg.textContent).toContain("Ahora no se pueden probar más ideas escritas");
    expect(msg.querySelector("a")?.getAttribute("href")).toBe("/registrar?next=/crear");
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 412 y entran 5.");

    // Elegir un estilo sigue funcionando localmente y limpia el aviso.
    const radios = [...contenedor.querySelectorAll<HTMLButtonElement>('.pi-estilos [role="radio"]')];
    act(() => radios[1].click());
    expect(radios[1].getAttribute("aria-checked")).toBe("true");
    expect(contenedor.querySelector(".pi-form-msg")?.hasAttribute("hidden")).toBe(true);
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 402 y entran 5.");
  });

  it("en error o 403 mantiene el resultado anterior, permite reintentar y resetea el token", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "test-key");
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ detail: "captcha" }, 403))
      .mockResolvedValueOnce(jsonResponse(IDEA_PROPIA_OK));

    montar();
    escribirIdea(contenedor, "Empresas rentables");
    act(() => turnstileMock.onToken?.("tok-1"));
    await enviarForm(contenedor);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(contenedor.querySelector(".pi-form-msg")?.textContent).toContain("No se ha podido leer tu idea");
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 412 y entran 5.");
    expect(turnstileMock.props.at(-1)?.resetKey).toBe(1);

    // Reintentar con nuevo token envía de nuevo y actualiza el panel.
    act(() => turnstileMock.onToken?.("tok-2"));
    await act(async () => {
      contenedor.querySelector<HTMLButtonElement>(".pi-form-msg-accion")!.click();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchSpy.mock.calls[1][1]?.body)).turnstile).toBe("tok-2");
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 35 y entran 5.");
    expect(turnstileMock.props.at(-1)?.resetKey).toBe(2);
  });

  it("si se envía antes de llegar el token, espera en estado leyendo y envía al recibirlo", async () => {
    vi.useFakeTimers();
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "test-key");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(IDEA_PROPIA_OK));

    montar();
    escribirIdea(contenedor, "Empresas rentables");
    await enviarForm(contenedor);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(contenedor.querySelector<HTMLButtonElement>(".pi-form button[type='submit']")?.textContent).toBe("Leyendo tu idea");

    await act(async () => {
      turnstileMock.onToken?.("tok-tarde");
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)).turnstile).toBe("tok-tarde");
    expect(contenedor.querySelector(".pi-res-titulo")?.textContent).toBe("De 5.692 empresas pasan 35 y entran 5.");
  });

  it("si el token no llega tras 12 s, sale de leyendo y muestra error", async () => {
    vi.useFakeTimers();
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "test-key");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    montar();
    escribirIdea(contenedor, "Empresas rentables");
    await enviarForm(contenedor);
    expect(contenedor.querySelector(".pi-resultado")?.getAttribute("data-leyendo")).toBe("true");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(contenedor.querySelector(".pi-resultado")?.getAttribute("data-leyendo")).toBe("false");
    expect(contenedor.querySelector(".pi-form-msg")?.textContent).toContain("No se ha podido leer tu idea");
  });

  it("cambiar el tamaño entre 3, 5, 7 y 10 actualiza empresas, globo y la receta guardada", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(IDEA_PROPIA_OK));
    montar();
    escribirIdea(contenedor, IDEA_PROPIA_OK.frase);
    await enviarForm(contenedor);

    const botonesN = [...contenedor.querySelectorAll<HTMLButtonElement>('.criba-n[role="group"] button')];
    expect(botonesN.map((b) => b.textContent)).toEqual(["3", "5", "7", "10"]);
    expect(botonesN[3].getAttribute("aria-disabled")).toBe("true");

    act(() => botonesN[2].click());
    expect(contenedor.querySelectorAll(".pi-elegida")).toHaveLength(7);
    expect(globoMock.encender).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      DIEZ_EMPRESAS.slice(0, 7).map(({ ticker, rango }) => ({ ticker, rango })),
      35,
      true,
      -1,
    );

    act(() => {
      contenedor.querySelector<HTMLAnchorElement>(".pi-res-acciones a.btn.pri")!.click();
    });
    expect(guardarRecetaMock).toHaveBeenCalledWith({
      idea: IDEA_PROPIA_OK.frase,
      reglas: IDEA_PROPIA_OK.reglas.map(({ clave, params }) => ({ clave, params })),
      pesos: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 },
      n_empresas: 7,
      reparto: "igual",
      max_por_sector: 2,
      resumen: { reglas: 3, empresas: 7 },
    });
    expect(navegacion.push).toHaveBeenCalledWith("/registrar?next=/crear");
  });

  it.each([[4, 3], [6, 5]])("con %i empresas disponibles guarda la cartera válida de %i que se enseña", async (hay, n) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ ...IDEA_PROPIA_OK, elegidas: DIEZ_EMPRESAS.slice(0, hay) }));
    montar();
    act(() => [...contenedor.querySelectorAll<HTMLButtonElement>(".criba-n button")][3].click());
    escribirIdea(contenedor, IDEA_PROPIA_OK.frase);
    await enviarForm(contenedor);

    expect(contenedor.querySelectorAll(".pi-elegida")).toHaveLength(n);
    expect(contenedor.querySelector('.criba-n [aria-pressed="true"]')?.textContent).toBe(String(n));
    act(() => contenedor.querySelector<HTMLAnchorElement>(".pi-res-acciones a.btn.pri")!.click());
    expect(guardarRecetaMock).toHaveBeenCalledWith(expect.objectContaining({ n_empresas: n }));
  });

  it.each(["antes", "después"])("si Cloudflare pide la casilla %s de enviar, espera sin error y envía al marcarla", async (cuando) => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "clave");
    vi.useFakeTimers();
    const pedir = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(IDEA_PROPIA_OK));
    montar();
    escribirIdea(contenedor, IDEA_PROPIA_OK.frase);
    if (cuando === "antes") act(() => turnstileMock.onInteractive!());
    await enviarForm(contenedor);
    if (cuando === "después") act(() => turnstileMock.onInteractive!());
    await act(async () => { vi.advanceTimersByTime(60_000); });

    expect(contenedor.querySelector(".pi-form-msg")?.textContent).toBe("Marca la casilla y probamos tu idea.");
    expect(pedir).not.toHaveBeenCalled();
    await act(async () => turnstileMock.onToken!("marcada"));
    expect(pedir).toHaveBeenCalledTimes(1);
  });

  it("elegir un estilo con una idea en curso descarta su token y el siguiente envío espera otro", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "clave");
    const pedir = vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
    montar();
    escribirIdea(contenedor, IDEA_PROPIA_OK.frase);
    act(() => turnstileMock.onToken!("uno"));
    await enviarForm(contenedor);
    act(() => contenedor.querySelectorAll<HTMLButtonElement>(".pi-estilo")[1].click());
    await enviarForm(contenedor);
    expect(pedir).toHaveBeenCalledTimes(1);

    await act(async () => turnstileMock.onToken!("dos"));
    expect(pedir).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(pedir.mock.calls[1][1]?.body)).turnstile).toBe("dos");
  });

  it("selector de estilos funciona por teclado y guarda la receta completa del estilo con el tamaño elegido", () => {
    montar();
    const radios = [...contenedor.querySelectorAll<HTMLButtonElement>('.pi-estilos [role="radio"]')];
    expect(radios).toHaveLength(8);
    expect(radios[0].getAttribute("aria-checked")).toBe("true");

    act(() => {
      radios[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(radios[7].getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[7]);

    const botonesN = [...contenedor.querySelectorAll<HTMLButtonElement>('.criba-n[role="group"] button')];
    act(() => botonesN[0].click());
    expect(contenedor.querySelectorAll(".pi-elegida")).toHaveLength(3);

    act(() => {
      contenedor.querySelector<HTMLAnchorElement>(".pi-res-acciones a.btn.pri")!.click();
    });
    expect(guardarRecetaMock).toHaveBeenCalledWith(expect.objectContaining({
      idea: "",
      estilo: "defensivas",
      n_empresas: 3,
      reparto: "igual",
      max_por_sector: 2,
      pesos: { negocio: 35, precio: 20, deuda: 35, pronto: 10, pregunta: 0 },
      resumen: { reglas: 6, empresas: 3 },
    }));
    expect(navegacion.push).toHaveBeenCalledWith("/registrar?next=%2Fcrear%3Festilo%3Ddefensivas");
  });

  it("muestra el problema después de la portada de idea y mantiene confianza, faq, screener, boletín y críptico", () => {
    const el = pintarSsr();
    expect(el.querySelector("#problema-t")?.textContent).toBe("Probar tu idea no debería exigir un bróker.");
    expect(el.querySelector("#confianza-t")?.textContent).toBe("Sin conectar tu banco ni tu bróker.");
    expect(el.querySelectorAll(".confianza-fila")).toHaveLength(3);
    expect(el.querySelectorAll("#faq details")).toHaveLength(6);
    expect(el.querySelectorAll("#listas a")).toHaveLength(4);
    expect(el.querySelectorAll("#blog a.tarjeta.art")).toHaveLength(2);
    expect(el.querySelectorAll("#crucigrama .casilla")).toHaveLength(6);
  });

  it("sin datos de la demo no pinta canvas ni cifras inventadas pero sí hero, formulario y estilos", () => {
    const el = pintarSsr({ demo: null });
    expect(el.querySelector("h1")?.textContent).toBe("Tu idea de inversión, a prueba contra el S&P 500, sin banco ni bróker.");
    expect(el.querySelector("canvas")).toBeNull();
    expect(el.querySelectorAll('.pi-estilos [role="radio"]')).toHaveLength(8);
    expect(el.querySelector(".pi-res-titulo")?.textContent).toContain("Sin datos de la foto");
    expect(el.textContent).not.toMatch(/5\.692|412|14,2|12,4/);
  });
});

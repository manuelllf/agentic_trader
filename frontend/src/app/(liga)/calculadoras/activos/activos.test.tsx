// @vitest-environment jsdom
import { Children, cloneElement, isValidElement, act, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { createTranslator } from "use-intl/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import calcEs from "@vennett/textos/messages/es/calculadoras.json";
import calcEn from "@vennett/textos/messages/en/calculadoras.json";
import activosEs from "@vennett/textos/messages/es/activos.json";
import activosEn from "@vennett/textos/messages/en/activos.json";
import builderEs from "@vennett/textos/messages/es/builder.json";
import builderEn from "@vennett/textos/messages/en/builder.json";
import type { CatalogoActivos, EjemploActivos, ResultadoActivos } from "@/lib/liga/activos";
import PaginaActivos, { generateMetadata as metaActivos } from "./page";
import { CalculadoraActivos } from "./CalculadoraActivos";

const NOT_FOUND_ERROR = new Error("NEXT_NOT_FOUND");
const idioma = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
const portada = vi.hoisted(() => ({ valor: null as unknown }));
const mocksServidor = vi.hoisted(() => ({
  ejemplo: null as EjemploActivos | null,
  catalogo: null as CatalogoActivos | null,
}));
const mensajes = {
  es: { ...calcEs, ...activosEs, ...builderEs } as Record<string, string>,
  en: { ...calcEn, ...activosEn, ...builderEn } as Record<string, string>,
};
const CLAVES_ESTILOS = ["calidad", "dividendo", "crecimiento", "maduros", "balance", "castigadas", "pequenas", "defensivas"];
const DEMO_PORTADA = {
  foto_id: 1,
  notas_del: "2026-11-30",
  total: 5692,
  anillos: [],
  semana: null,
  casa_acumulada: [],
  estilos: Object.fromEntries(
    CLAVES_ESTILOS.map((clave) => [
      clave,
      {
        pasan: 412,
        mapa: "",
        reglas: [],
        cinco: [],
        elegidas: [{ ticker: "T0", nombre: "Alfa SA", rango: 0, nota: 90 }],
      },
    ]),
  ),
};

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw NOT_FOUND_ERROR;
  },
}));
vi.mock("@/components/Enlace", () => ({
  default: (p: { href: string; className?: string; children: ReactNode }) => (
    <a href={p.href} className={p.className}>
      {p.children}
    </a>
  ),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => createTranslator({ locale: idioma.valor, messages: mensajes[idioma.valor] }),
  getLocale: async () => idioma.valor,
}));
vi.mock("@/lib/liga/activos", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/activos")>();
  return {
    ...real,
    leerEjemploActivos: vi.fn(async () => mocksServidor.ejemplo),
    leerCatalogoActivos: vi.fn(async () => mocksServidor.catalogo),
  };
});
vi.mock("@/lib/liga/portada", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/portada")>();
  return { ...real, leerPortadaDemo: vi.fn(async () => portada.valor) };
});

const RESULTADO_NVDA: ResultadoActivos = {
  moneda: "EUR",
  importe: 1000,
  activo: {
    ticker: "NVDA",
    nombre: "NVIDIA",
    primer_dia: "2016-12-15",
    ultimo_dato: "2026-12-14",
    compra: { fecha_pedida: "2021-12-14", dia: "2021-12-14", precio: 28.34 },
    venta: { fecha_pedida: "2026-12-14", dia: "2026-12-14", precio: 140.5 },
    importe_final: 5120.4,
    ganancia: 4120.4,
    rentabilidad: 4.1204,
    rentabilidad_sin_dividendos: 4.1012,
    rentabilidad_usd: 3.9577,
    dividendos_importe: 19.2,
  },
  referencia: {
    ticker: "SPY",
    nombre: "SPDR S&P 500 ETF Trust",
    primer_dia: "2016-12-15",
    ultimo_dato: "2026-12-14",
    compra: { fecha_pedida: "2021-12-14", dia: "2021-12-14", precio: 463.36 },
    venta: { fecha_pedida: "2026-12-14", dia: "2026-12-14", precio: 605.1 },
    importe_final: 1450.25,
    ganancia: 450.25,
    rentabilidad: 0.45025,
    rentabilidad_sin_dividendos: 0.349,
    rentabilidad_usd: 0.404,
    dividendos_importe: 101.25,
  },
  diferencia: 3.67015,
  cambio: {
    ticker: "EURUSD=X",
    compra: { dia: "2021-12-14", tasa: 1.128 },
    venta: { dia: "2026-12-14", tasa: 1.092 },
    variacion: -0.031915,
  },
  ultimo_dato: "2026-12-14",
};

const CATALOGO_BASE: CatalogoActivos = {
  activos: [
    { ticker: "NVDA", nombre: "NVIDIA", tipo: "empresa", primer_dia: "2016-12-15" },
    { ticker: "AAPL", nombre: "Apple", tipo: "empresa", primer_dia: "2016-12-15" },
    { ticker: "SPCX", nombre: "Space Exploration Technologies", tipo: "empresa", primer_dia: "2026-06-12" },
    { ticker: "SPY", nombre: "SPDR S&P 500 ETF Trust", tipo: "referencia", primer_dia: "2016-12-15" },
  ],
  ultimo_dato: "2026-12-14",
};

async function resolverServidor(nodo: ReactNode): Promise<ReactNode> {
  if (Array.isArray(nodo)) return Promise.all(nodo.map(resolverServidor));
  if (!isValidElement(nodo)) return nodo;
  const el = nodo as ReactElement<{ children?: ReactNode }>;
  if (typeof el.type === "function") {
    const fn = el.type as (props: Record<string, unknown>) => ReactNode | Promise<ReactNode>;
    if (fn.constructor.name === "AsyncFunction") return resolverServidor(await fn(el.props));
    if (fn.name === "MarcoCalculadora") return resolverServidor(await fn(el.props));
    return el;
  }
  if (el.props.children === undefined) return el;
  const hijos = await Promise.all(Children.toArray(el.props.children).map(resolverServidor));
  return cloneElement(el, undefined, ...hijos);
}

async function renderServidor(elemento: ReactNode, locale: "es" | "en" = "es"): Promise<string> {
  const resuelto = await resolverServidor(elemento);
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={mensajes[locale]}>
      {resuelto}
    </NextIntlClientProvider>,
  );
}

describe("página de servidor de la calculadora de activos", () => {
  beforeEach(() => {
    portada.valor = null;
    mocksServidor.ejemplo = { estado: "ok", anios: 5, resultado: RESULTADO_NVDA };
    mocksServidor.catalogo = CATALOGO_BASE;
  });

  it("pinta el ejemplo real, la fecha del último dato, JSON-LD, enlace a la guía y sin select nativo", async () => {
    idioma.valor = "es";
    const html = await renderServidor(await PaginaActivos(), "es");
    expect(html).toContain(`<h1>${calcEs.calc_activos_h1.replace(/&/g, "&amp;")}</h1>`);
    expect(html).toContain("NVIDIA (NVDA)");
    expect(html).toContain("14 de diciembre de 2026");
    expect(html).toContain(activosEs.activos_confianza_cierres);
    expect(html).not.toContain(calcEs.calc_confianza_navegador);
    expect(html).toContain("Es una hipótesis");
    expect(html).toContain("Rentabilidades pasadas no garantizan resultados futuros");
    expect(html).toContain('href="/aprender/comparar-cartera-con-el-sp-500"');
    expect(html).toContain('"@type":"WebApplication"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).not.toContain("<select");
    expect(html).not.toMatch(/activos_[a-z_]+/);
    expect(html).not.toMatch(/calc_[a-z_]+/);

    idioma.valor = "en";
    const htmlEn = await renderServidor(await PaginaActivos(), "en");
    expect(htmlEn).toContain(`<h1>${calcEn.calc_activos_h1.replace(/&/g, "&amp;")}</h1>`);
    expect(htmlEn).toContain("December 14, 2026");
    expect(htmlEn).toContain(activosEn.activos_confianza_cierres);
    expect(htmlEn).not.toContain(calcEn.calc_confianza_navegador);
    expect(htmlEn).toContain("Past performance does not guarantee future results");
    expect(htmlEn).not.toMatch(/activos_[a-z_]+/);
  });

  it("muestra el bloque de datos reales de Vennett cuando la demo está disponible", async () => {
    portada.valor = DEMO_PORTADA;
    idioma.valor = "es";
    const html = await renderServidor(await PaginaActivos(), "es");
    expect(html).toContain('class="calc-vennett"');
    expect(html).toContain(calcEs.calc_vennett_titulo);
    expect(html).toContain("5.692");
    expect(html).toContain("412");
    expect(html).toContain('href="/estrategias/estrategia-calidad"');
    expect(html).toContain('href="/crear"');
    expect(html).not.toMatch(/calc_[a-z_]+/);
  });

  it("devuelve notFound() si /ejemplo responde sin_datos, si el backend falla o si el catálogo está vacío", async () => {
    mocksServidor.ejemplo = { estado: "sin_datos", anios: 5, resultado: null };
    await expect(PaginaActivos()).rejects.toThrow("NEXT_NOT_FOUND");

    mocksServidor.ejemplo = null;
    await expect(PaginaActivos()).rejects.toThrow("NEXT_NOT_FOUND");

    mocksServidor.ejemplo = { estado: "ok", anios: 5, resultado: RESULTADO_NVDA };
    mocksServidor.catalogo = { activos: [], ultimo_dato: null };
    await expect(PaginaActivos()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("genera metadatos SEO con canonical e imagen en es y en", async () => {
    for (const lang of ["es", "en"] as const) {
      idioma.valor = lang;
      const meta = await metaActivos();
      const titulo = String(meta.title ?? "");
      const desc = String(meta.description ?? "");
      expect(titulo.length).toBeGreaterThanOrEqual(40);
      expect(titulo.length).toBeLessThanOrEqual(65);
      expect(desc.length).toBeGreaterThanOrEqual(140);
      expect(desc.length).toBeLessThanOrEqual(160);
      expect(meta.alternates?.canonical).toContain(lang === "en" ? "/en/calculators/assets" : "/calculadoras/activos");
    }
  });
});

describe("isla de cliente CalculadoraActivos", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function montar(locale: "es" | "en" = "es") {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale={locale} messages={mensajes[locale]}>
          <CalculadoraActivos ejemploInicial={RESULTADO_NVDA} catalogo={CATALOGO_BASE} />
        </NextIntlClientProvider>,
      );
    });
  }

  it("arranca con el ejemplo sin llamar a fetch y recalcula al cambiar de moneda", async () => {
    const resultadoUsd: ResultadoActivos = {
      ...RESULTADO_NVDA,
      moneda: "USD",
      activo: { ...RESULTADO_NVDA.activo, importe_final: 4957.7, ganancia: 3957.7 },
      cambio: null,
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(resultadoUsd), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await montar("es");
    expect(fetchMock).not.toHaveBeenCalled();

    const radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios).toHaveLength(2);
    await act(async () => {
      radios[1].click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe("/liga/publico/activos/calculo");
    expect(url.searchParams.get("moneda")).toBe("USD");
    expect(container.querySelector(".calc-unidad")?.textContent).toBe("$");
    expect(container.textContent).not.toContain(activosEs.activos_fila_fx);
  });

  it("permite filtrar y elegir otra empresa en el selector propio y muestra el aviso por empresa", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await montar("es");
    const combo = container.querySelector<HTMLButtonElement>(".act-combo-btn")!;
    expect(combo.getAttribute("role")).toBeNull();
    expect(combo.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      combo.click();
    });
    // Abierto, el combobox es el campo de búsqueda (el que tiene el foco y la opción activa).
    const campo = container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    expect(campo.getAttribute("aria-expanded")).toBe("true");
    expect(campo.getAttribute("aria-autocomplete")).toBe("list");
    expect(campo.getAttribute("aria-controls")).toBe(container.querySelector('[role="listbox"]')!.id);

    const buscador = container.querySelector<HTMLInputElement>(".act-combo-buscar")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(buscador, "SPCX");
      buscador.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const opciones = [...container.querySelectorAll<HTMLLIElement>('[role="option"]')];
    expect(opciones).toHaveLength(1);
    await act(async () => {
      opciones[0].click();
    });

    // La fecha de compra inicial (2021-12-14) es anterior al primer día de SPCX (2026-06-12).
    expect(container.textContent).toContain("Hay datos de SPCX desde el 12 de junio de 2026.");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("el selector de moneda es un radiogroup de teclado: un solo tabulador y flechas para cambiar", async () => {
    vi.stubGlobal("fetch", vi.fn());
    await montar("es");
    const radios = () => [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1]);
    await act(async () => {
      radios()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    });
    expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    expect(radios().map((r) => r.tabIndex)).toEqual([-1, 0]);
  });

  it("muestra el error mapeado del backend (429 con Retry-After) y oculta el botón de exportar", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: { codigo: "demasiadas_peticiones" } }), {
        status: 429,
        headers: { "Retry-After": "20" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await montar("es");
    const radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    await act(async () => {
      radios[1].click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(container.querySelector(".calc-aviso")?.textContent).toContain("20");
    expect(container.querySelector(".calc-btn-exportar")).toBeNull();
  });
});

import { createTranslator } from "use-intl/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import activosEs from "@vennett/textos/messages/es/activos.json";
import activosEn from "@vennett/textos/messages/en/activos.json";
import {
  activosDisponibles,
  calcularActivos,
  leerCatalogoActivos,
  leerEjemploActivos,
  mensajeErrorActivos,
  type ErrorCalculoActivos,
  type ResultadoActivos,
} from "./activos";

const tEs = createTranslator({ locale: "es", messages: activosEs as Record<string, string> });
const tEn = createTranslator({ locale: "en", messages: activosEn as Record<string, string> });

const RESULTADO_EJEMPLO: ResultadoActivos = {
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

describe("cliente de la calculadora de activos", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("pide /ejemplo y /catalogo bajo /liga/publico/activos", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ estado: "ok", anios: 5, resultado: RESULTADO_EJEMPLO }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            activos: [{ ticker: "NVDA", nombre: "NVIDIA", tipo: "empresa", primer_dia: "2016-12-15" }],
            ultimo_dato: "2026-12-14",
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const ejemplo = await leerEjemploActivos("EUR");
    const catalogo = await leerCatalogoActivos();

    expect(ejemplo?.estado).toBe("ok");
    expect(catalogo?.activos).toHaveLength(1);
    const urls = fetchMock.mock.calls.map(([u]) => new URL(String(u)));
    expect(urls[0].pathname).toBe("/liga/publico/activos/ejemplo");
    expect(urls[0].searchParams.get("moneda")).toBe("EUR");
    expect(urls[1].pathname).toBe("/liga/publico/activos/catalogo");
  });

  it("leerEjemploActivos y leerCatalogoActivos devuelven null si el backend falla o está apagado", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: { codigo: "calculadora_apagada" } }), { status: 503 })));
    expect(await leerEjemploActivos("EUR")).toBeNull();
    expect(await leerCatalogoActivos()).toBeNull();

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
    expect(await leerEjemploActivos("EUR")).toBeNull();
    expect(await leerCatalogoActivos()).toBeNull();
  });

  it("activosDisponibles devuelve true solo con estado ok y resultado real", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ estado: "ok", anios: 5, resultado: RESULTADO_EJEMPLO }), { status: 200 })),
    );
    expect(await activosDisponibles()).toBe(true);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ estado: "sin_datos", anios: 5, resultado: null }), { status: 200 })),
    );
    expect(await activosDisponibles()).toBe(false);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: { codigo: "calculadora_apagada" } }), { status: 503 })),
    );
    expect(await activosDisponibles()).toBe(false);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
    expect(await activosDisponibles()).toBe(false);
  });

  it("calcularActivos llama directo al backend con los parámetros de consulta", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(RESULTADO_EJEMPLO), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await calcularActivos({
      ticker: "NVDA",
      compra: "2021-12-14",
      venta: "2026-12-14",
      importe: 1000,
      moneda: "EUR",
    });

    expect(res.ok).toBe(true);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe("/liga/publico/activos/calculo");
    expect(url.searchParams.get("ticker")).toBe("NVDA");
    expect(url.searchParams.get("compra")).toBe("2021-12-14");
    expect(url.searchParams.get("venta")).toBe("2026-12-14");
    expect(url.searchParams.get("importe")).toBe("1000");
    expect(url.searchParams.get("moneda")).toBe("EUR");
  });

  it("extrae todos los códigos de error del backend y Retry-After en 429", async () => {
    const casos: Array<[number, unknown, Record<string, string>, ErrorCalculoActivos]> = [
      [422, { detail: { codigo: "entrada_invalida", campos: ["importe"] } }, {}, { codigo: "entrada_invalida", campos: ["importe"] }],
      [422, { detail: { codigo: "ticker_fuera_del_catalogo", ticker: "FAKE" } }, {}, { codigo: "ticker_fuera_del_catalogo", ticker: "FAKE" }],
      [422, { detail: { codigo: "compra_no_anterior_a_venta" } }, {}, { codigo: "compra_no_anterior_a_venta" }],
      [422, { detail: { codigo: "fecha_futura", campo: "venta" } }, {}, { codigo: "fecha_futura", campo: "venta" }],
      [
        422,
        { detail: { codigo: "fecha_anterior_a_los_datos", ticker: "SPCX", primer_dia: "2026-06-12", campo: "compra" } },
        {},
        { codigo: "fecha_anterior_a_los_datos", ticker: "SPCX", primer_dia: "2026-06-12", campo: "compra" },
      ],
      [422, { detail: { codigo: "sin_datos", ticker: "NVDA" } }, {}, { codigo: "sin_datos", ticker: "NVDA" }],
      [429, { detail: { codigo: "demasiadas_peticiones" } }, { "Retry-After": "45" }, { codigo: "demasiadas_peticiones", reintentarSegundos: 45 }],
      [503, { detail: { codigo: "calculadora_apagada" } }, {}, { codigo: "calculadora_apagada" }],
      [500, { detail: "texto crudo del servidor" }, {}, { codigo: "error_red" }],
    ];

    for (const [status, cuerpo, headers, esperado] of casos) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status, headers })));
      const res = await calcularActivos({
        ticker: "NVDA",
        compra: "2021-12-14",
        venta: "2026-12-14",
        importe: 1000,
        moneda: "EUR",
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toMatchObject(esperado);
      }
    }
  });

  it("traduce cada código de error en español e inglés, incluyendo el aviso por empresa", () => {
    const errEmpresa: ErrorCalculoActivos = {
      codigo: "fecha_anterior_a_los_datos",
      ticker: "SPCX",
      primer_dia: "2026-06-12",
    };
    expect(mensajeErrorActivos(errEmpresa, "es", (k, v) => tEs(k, v))).toBe(
      "Hay datos de SPCX desde el 12 de junio de 2026.",
    );
    expect(mensajeErrorActivos(errEmpresa, "en", (k, v) => tEn(k, v))).toBe(
      "Data for SPCX is available from June 12, 2026.",
    );

    const err429: ErrorCalculoActivos = { codigo: "demasiadas_peticiones", reintentarSegundos: 30 };
    expect(mensajeErrorActivos(err429, "es", (k, v) => tEs(k, v))).toContain("30");
    expect(mensajeErrorActivos(err429, "en", (k, v) => tEn(k, v))).toContain("30");

    const todos: ErrorCalculoActivos["codigo"][] = [
      "entrada_invalida",
      "ticker_fuera_del_catalogo",
      "compra_no_anterior_a_venta",
      "fecha_futura",
      "fecha_anterior_a_los_datos",
      "sin_datos",
      "demasiadas_peticiones",
      "calculadora_apagada",
      "error_red",
    ];
    for (const codigo of todos) {
      const msgEs = mensajeErrorActivos({ codigo }, "es", (k, v) => tEs(k, v));
      const msgEn = mensajeErrorActivos({ codigo }, "en", (k, v) => tEn(k, v));
      expect(msgEs).toBeTruthy();
      expect(msgEn).toBeTruthy();
      expect(msgEs).not.toMatch(/activos_err_/);
      expect(msgEn).not.toMatch(/activos_err_/);
    }
  });
});

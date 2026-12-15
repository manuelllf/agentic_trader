import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CABECERA_IDIOMA_RUTA } from "@/i18n/locale";
import { leerCiclo, leerMercado } from "@/lib/aprender";
import { leerPublicado } from "@/lib/blog/publico";
import { leerCatalogoActivos, leerEjemploActivos } from "@/lib/liga/activos";
import { GET } from "./route";

vi.mock("@/lib/aprender", () => ({ leerCiclo: vi.fn(), leerMercado: vi.fn() }));
vi.mock("@/lib/blog/publico", () => ({ leerPublicado: vi.fn() }));
vi.mock("@/lib/liga/activos", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/liga/activos")>();
  return { ...actual, leerEjemploActivos: vi.fn(), leerCatalogoActivos: vi.fn() };
});

beforeEach(() => {
  vi.mocked(leerCiclo).mockReset().mockResolvedValue(null);
  vi.mocked(leerMercado).mockReset().mockResolvedValue(null);
  vi.mocked(leerPublicado).mockReset().mockResolvedValue(null);
  vi.mocked(leerEjemploActivos).mockReset().mockResolvedValue(null);
  vi.mocked(leerCatalogoActivos).mockReset().mockResolvedValue(null);
});

const pedir = (ruta: string[], idioma: "es" | "en" = "es") =>
  GET(
    new NextRequest(`https://vennett.app/md/${ruta.join("/")}`, {
      headers: { [CABECERA_IDIOMA_RUTA]: idioma },
    }),
    { params: Promise.resolve({ ruta }) },
  );

describe("GET /md/[...ruta]", () => {
  it("sirve el índice de calculadoras y las calculadoras puras con Content-Type text/markdown", async () => {
    const rIndice = await pedir(["calculadoras"], "es");
    expect(rIndice.status).toBe(200);
    expect(rIndice.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(rIndice.headers.get("content-language")).toBe("es");
    expect(rIndice.headers.get("cache-control")).toContain("s-maxage=");
    expect(await rIndice.text()).toContain("# Calculadoras");

    const rFireEn = await pedir(["calculadoras", "fire"], "en");
    expect(rFireEn.status).toBe(200);
    expect(rFireEn.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(rFireEn.headers.get("content-language")).toBe("en");
    expect(await rFireEn.text()).toContain("https://vennett.app/en/calculadoras/fire");
  });

  it("activos devuelve 404 sin datos reales y 200 con datos reales", async () => {
    const sinDatos = await pedir(["calculadoras", "activos"], "es");
    expect(sinDatos.status).toBe(404);

    vi.mocked(leerEjemploActivos).mockResolvedValue({
      estado: "ok",
      anios: 5,
      resultado: {
        moneda: "EUR",
        importe: 1000,
        ultimo_dato: "2026-12-14",
        activo: {
          ticker: "AAPL",
          nombre: "Apple Inc.",
          primer_dia: "2016-12-15",
          ultimo_dato: "2026-12-14",
          compra: { dia: "2020-01-02", fecha_pedida: "2020-01-02", precio: 75 },
          venta: { dia: "2025-01-02", fecha_pedida: "2025-01-02", precio: 243.85 },
          importe_final: 3420.5,
          ganancia: 2420.5,
          rentabilidad: 2.4205,
          rentabilidad_sin_dividendos: 2.31,
          dividendos_importe: 110.5,
          rentabilidad_usd: 2.25,
        },
        referencia: {
          ticker: "SPY",
          nombre: "SPDR S&P 500 ETF Trust",
          primer_dia: "2016-12-15",
          ultimo_dato: "2026-12-14",
          compra: { dia: "2020-01-02", fecha_pedida: "2020-01-02", precio: 324.87 },
          venta: { dia: "2025-01-02", fecha_pedida: "2025-01-02", precio: 584.64 },
          importe_final: 1980.2,
          ganancia: 980.2,
          rentabilidad: 0.9802,
          rentabilidad_sin_dividendos: 0.85,
          dividendos_importe: 130.2,
          rentabilidad_usd: 0.9,
        },
        diferencia: 1.4403,
        cambio: {
          ticker: "EURUSD=X",
          compra: { dia: "2020-01-02", tasa: 1.12 },
          venta: { dia: "2025-01-02", tasa: 1.03 },
          variacion: -0.08,
        },
      },
    });
    vi.mocked(leerCatalogoActivos).mockResolvedValue({
      ultimo_dato: "2026-12-14",
      activos: [{ ticker: "AAPL", nombre: "Apple Inc.", primer_dia: "2016-01-04", tipo: "empresa" }],
    });

    const conDatos = await pedir(["calculadoras", "activos"], "es");
    expect(conDatos.status).toBe(200);
    expect(conDatos.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(await conDatos.text()).toContain("Apple Inc. (AAPL)");
  });

  it("sirve guías existentes y devuelve 404 para guías desconocidas", async () => {
    const ok = await pedir(["aprender", "que-es-vennett"], "es");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(await ok.text()).toContain("# Qué es Vennett");

    const okEn = await pedir(["aprender", "leer-un-10-q"], "en");
    expect(okEn.status).toBe(200);
    expect(okEn.headers.get("content-language")).toBe("en");

    const falta = await pedir(["aprender", "no-existe"], "es");
    expect(falta.status).toBe(404);
  });

  it("sirve artículos del Boletín, 404 si no existe y 503 si la API falla", async () => {
    vi.mocked(leerPublicado).mockResolvedValueOnce({
      slug: "mi-articulo",
      titulo: "Título de prueba",
      resumen: "Resumen de prueba.",
      publicado_en: "2026-12-10T10:00:00Z",
      palabras: 400,
      cuerpo: "Cuerpo del artículo.",
    });
    const ok = await pedir(["blog", "mi-articulo"], "es");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(await ok.text()).toContain("# Título de prueba");

    vi.mocked(leerPublicado).mockResolvedValueOnce(null);
    const falta = await pedir(["blog", "inexistente"], "en");
    expect(falta.status).toBe(404);

    vi.mocked(leerPublicado).mockRejectedValueOnce(new Error("Blog API unavailable"));
    const error = await pedir(["blog", "caido"], "es");
    expect(error.status).toBe(503);
  });

  it("devuelve 404 en rutas desconocidas", async () => {
    expect((await pedir(["calculadoras", "desconocida"])).status).toBe(404);
    expect((await pedir(["otra", "ruta"])).status).toBe(404);
  });
});

import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { leerPublicado, listarPublicados } from "@/lib/blog/publico";
import { Herramientas, Leccion, Listado, metadataBlog } from "./paginas";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/blog/publico", async orig => ({
  ...(await orig<typeof import("@/lib/blog/publico")>()),
  leerPublicado: vi.fn(),
  listarPublicados: vi.fn(),
}));

const articulo = {
  slug: "prueba", titulo: "Título", resumen: "Resumen del artículo.", cuerpo: "Cuerpo.",
  publicado_en: "2026-12-01T10:00:00Z", palabras: 200,
};

beforeEach(() => {
  vi.mocked(leerPublicado).mockReset();
  vi.mocked(listarPublicados).mockReset();
});

describe("metadataBlog", () => {
  it("con pareja en el otro idioma, x-default es la URL inglesa", async () => {
    vi.mocked(leerPublicado).mockResolvedValue(articulo);
    const meta = await metadataBlog("es", "prueba");
    expect(meta.alternates?.languages).toEqual({
      es: "https://vennett.app/blog/prueba",
      en: "https://vennett.app/en/blog/prueba",
      "x-default": "https://vennett.app/en/blog/prueba",
    });
  });

  it("sin pareja en el otro idioma, no emite languages", async () => {
    vi.mocked(leerPublicado).mockImplementation(async (_slug, idioma) => idioma === "es" ? articulo : null);
    const meta = await metadataBlog("es", "prueba");
    expect(meta.alternates?.languages).toBeUndefined();
  });

  it("propaga el error si falla el backend en artículo o listado (5xx, no 200 cacheable)", async () => {
    vi.mocked(leerPublicado).mockRejectedValue(new Error("Blog API unavailable"));
    vi.mocked(listarPublicados).mockRejectedValue(new Error("Blog API unavailable"));
    await expect(metadataBlog("es", "prueba")).rejects.toThrow("Blog API unavailable");
    await expect(Leccion({ idioma: "es", slug: "prueba" })).rejects.toThrow("Blog API unavailable");
    await expect(Listado({ idioma: "es" })).rejects.toThrow("Blog API unavailable");
  });

  it.each([
    ["es", ["/calculadoras/activos", "/screener/mejores-sp500"]],
    ["en", ["/en/calculators/assets", "/en/screener/top-rated-sp500-stocks"]],
  ] as const)("el artículo enlaza su calculadora y su lista en %s", async (idioma, enlaces) => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale={idioma} messages={{}}>{await Herramientas({ idioma, slug: "activos-vs-sp500" })}</NextIntlClientProvider>,
    );
    expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(enlaces);
    expect(html).not.toMatch(/blog_herramienta|calc_|pantalla_/);
  });

  it.each([
    ["interes-compuesto-duplicar-dinero", "es", ["/calculadoras/interes-compuesto", "/calculadoras/comisiones-fondos"]],
    ["interes-compuesto-duplicar-dinero", "en", ["/en/calculators/compound-interest", "/en/calculators/fund-fees"]],
    ["rentabilidad-anual-buena", "es", ["/calculadoras/rentabilidad-anualizada", "/calculadoras/comisiones-fondos"]],
    ["rentabilidad-anual-buena", "en", ["/en/calculators/annualized-return", "/en/calculators/fund-fees"]],
  ] as const)("el artículo %s enlaza las dos calculadoras en %s, la suya primero", async (slug, idioma, enlaces) => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale={idioma} messages={{}}>{await Herramientas({ idioma, slug })}</NextIntlClientProvider>,
    );
    expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(enlaces);
  });

  it("un artículo sin herramienta no pinta el bloque", async () => {
    expect(await Herramientas({ idioma: "es", slug: "prueba" })).toBeNull();
  });

  it("un 404 real sigue llamando a notFound()", async () => {
    vi.mocked(leerPublicado).mockResolvedValue(null);
    await expect(metadataBlog("es", "no-existe")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(Leccion({ idioma: "es", slug: "no-existe" })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

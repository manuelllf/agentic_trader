import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "use-intl/core";
import { describe, expect, it, vi } from "vitest";
import estrategiasEs from "@vennett/textos/messages/es/estrategias.json";
import estrategiasEn from "@vennett/textos/messages/en/estrategias.json";
import learnEs from "@vennett/textos/messages/es/learn.json";
import learnEn from "@vennett/textos/messages/en/learn.json";
import landingEs from "@vennett/textos/messages/es/landing.json";
import landingEn from "@vennett/textos/messages/en/landing.json";
import { ESTRATEGIAS_CASA, estrategiaPorSlug, otrasEstrategias } from "./casas";
import { CuerpoEstrategia } from "./Cuerpos";
import PaginaEstrategia, { generateMetadata } from "./[estrategia]/page";
import Estrategias from "./page";

const catalogos = vi.hoisted(() => ({ es: {} as Record<string, string>, en: {} as Record<string, string> }));
Object.assign(catalogos.es, estrategiasEs, learnEs, landingEs);
Object.assign(catalogos.en, estrategiasEn, learnEn, landingEn);
const idioma = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/sitio", () => ({
  metadataCompartir: (p: { titulo: string; descripcion: string; ruta: string }) => ({ title: p.titulo, description: p.descripcion, ruta: p.ruta }),
  URL_PUBLICA: "https://vennett.app",
}));
vi.mock("@/components/Enlace", () => ({ default: (p: { href: string; className?: string; children: unknown }) => <a href={p.href} className={p.className}>{p.children as never}</a> }));
vi.mock("../_ui/CabeceraPagina", () => ({ CabeceraPagina: () => null }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => createTranslator({ locale: idioma.valor, messages: catalogos[idioma.valor] }),
  getLocale: async () => idioma.valor,
}));

const traducir = () => createTranslator({ locale: "es", messages: catalogos.es });

describe("casas de estrategias", () => {
  it("cada estrategia tiene un slug distinto, una clave de casa y se busca por slug", () => {
    expect(new Set(ESTRATEGIAS_CASA.map(e => e.slug)).size).toBe(3);
    expect(estrategiaPorSlug("omega-caidas-fuertes")?.clave).toBe("omega");
    expect(estrategiaPorSlug("no-existe")).toBeUndefined();
  });

  it("el «Lee también» deja fuera la propia estrategia", () => {
    expect(otrasEstrategias("alpha-agente-ia").map(e => e.clave)).toEqual(["omega", "lambda"]);
  });
});

describe("textos de estrategias", () => {
  it("cada clave está en español y en inglés", () => {
    const claves = Object.keys(estrategiasEs);
    expect(Object.keys(estrategiasEn).sort()).toEqual([...claves].sort());
    for (const clave of claves) expect(clave.startsWith("estr_") || clave === "help_estrategias").toBe(true);
  });

  it("ninguna página muestra una clave sin traducir", () => {
    for (const e of ESTRATEGIAS_CASA) {
      const html = renderToStaticMarkup(<CuerpoEstrategia clave={e.clave} t={traducir() as never} />);
      expect(html).not.toMatch(/estr_|learn_/);
    }
  });
});

describe("páginas de estrategia", () => {
  it.each(ESTRATEGIAS_CASA.map(e => [e.slug, e.clave] as const))("%s tiene título, descripción y ruta propias", async (slug, clave) => {
    idioma.valor = "es";
    const meta = await generateMetadata({ params: Promise.resolve({ estrategia: slug }) });
    expect(meta.title).toBe(estrategiasEs[`estr_${clave}_titulo`]);
    expect(meta.description).toBe(estrategiasEs[`estr_${clave}_descripcion`]);
    expect((meta as { ruta?: string }).ruta).toBe(`/estrategias/${slug}`);
  });

  it("una ruta que no existe da 404", async () => {
    await expect(generateMetadata({ params: Promise.resolve({ estrategia: "no-existe" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(PaginaEstrategia({ params: Promise.resolve({ estrategia: "no-existe" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it.each(ESTRATEGIAS_CASA.map(e => [e.slug, e.clave] as const))("%s se pinta con su h1, su enlace a la liga y sus guías", async (slug, clave) => {
    idioma.valor = "es";
    const html = renderToStaticMarkup(await PaginaEstrategia({ params: Promise.resolve({ estrategia: slug }) }));
    expect(html).toContain(`<h1>${estrategiasEs[`estr_${clave}_h1`]}</h1>`);
    expect(html).toContain('href="/liga"');
    expect(html).toContain('href="/aprender/comparar-cartera-con-el-sp-500"');
    expect(html).toContain('application/ld+json');
  });

  it("en inglés el enlace de la guía va con /en", async () => {
    idioma.valor = "en";
    const html = renderToStaticMarkup(await PaginaEstrategia({ params: Promise.resolve({ estrategia: "lambda-puntuacion" }) }));
    expect(html).toMatch(/<h1>Lambda: /);
    expect(html).not.toMatch(/estr_|learn_/);
  });
});

describe("hub de estrategias", () => {
  it("lista las tres estrategias y sus guías", async () => {
    idioma.valor = "es";
    const html = renderToStaticMarkup(await Estrategias());
    expect(html).toContain(`<h1>${estrategiasEs.estr_hub_h1}</h1>`);
    for (const e of ESTRATEGIAS_CASA) expect(html).toContain(`href="/estrategias/${e.slug}"`);
    expect(html).toContain('href="/aprender/leer-un-10-q"');
  });
});

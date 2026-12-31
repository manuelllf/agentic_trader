import { afterEach, expect, it, vi } from "vitest";
import { articulosPorSlug, datosArticulo, escaparJsonLd, leerPublicado, listarPublicados } from "./publico";
import { slugsDeCalculadora } from "./enlaces";

afterEach(() => { vi.unstubAllGlobals(); });

it("los relacionados son solo publicados, tres como mucho, y sin API no sale ninguno", async () => {
  const datos = ["a", "b", "c", "d", "e"].map((slug) => ({ slug }));
  vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(datos)))));
  expect((await articulosPorSlug(["e", "sin-publicar", "b"], "es")).map((a) => a.slug)).toEqual(["e", "b"]);
  expect(await articulosPorSlug(["a", "b", "c", "d"], "es")).toHaveLength(3);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  expect(await articulosPorSlug(["a"], "es")).toEqual([]);
});

it("la página de comisiones muestra como mucho tres artículos y primero los suyos", async () => {
  const datos = ["interes-compuesto-duplicar-dinero", "rentabilidad-anual-buena", "gestion-activa-aritmetica-sharpe", "comisiones-fondos-importan"].map(
    (slug) => ({ slug }),
  );
  vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(datos)))));
  const relacionados = await articulosPorSlug(slugsDeCalculadora("comisiones"), "es");
  expect(relacionados.map((a) => a.slug)).toEqual([
    "comisiones-fondos-importan",
    "gestion-activa-aritmetica-sharpe",
    "rentabilidad-anual-buena",
  ]);
});

it("lista el idioma solicitado con cinco minutos de revalidación", async () => {
  const datos = [{ slug: "leccion", titulo: "Lesson", resumen: "Summary", palabras: 401, publicado_en: "2026-01-01T10:00:00Z" }];
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(datos)));
  vi.stubGlobal("fetch", fetch);
  expect(await listarPublicados("en")).toEqual(datos);
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/blog/articulos?idioma=en"), { next: { revalidate: 300 } });
});

it("codifica el slug y devuelve el cuerpo publicado en español", async () => {
  const datos = { slug: "a/b", cuerpo: "## Texto", palabras: 200 };
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(datos)));
  vi.stubGlobal("fetch", fetch);
  expect(await leerPublicado("a/b", "es")).toEqual(datos);
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/blog/articulos/a%2Fb?idioma=es"), { next: { revalidate: 300 } });
});

it("devuelve null solo cuando el artículo responde 404", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  expect(await leerPublicado("ausente", "en")).toBeNull();
});

it("propaga errores HTTP de lista y artículo", async () => {
  vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(new Response(null, { status: 503 }))));
  await expect(listarPublicados("es")).rejects.toThrow();
  await expect(leerPublicado("leccion", "en")).rejects.toThrow();
});

it("propaga errores de red y JSON inválido", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  await expect(listarPublicados("en")).rejects.toThrow("offline");
  await expect(leerPublicado("leccion", "es")).rejects.toThrow("offline");
  vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(new Response("invalid"))));
  await expect(listarPublicados("es")).rejects.toThrow();
  await expect(leerPublicado("leccion", "en")).rejects.toThrow();
});

it("incluye al autor público y conserva los datos del artículo sin fecha de modificación", () => {
  const articulo = { slug: "leccion", titulo: "Lesson", resumen: "Summary", palabras: 401, publicado_en: "2026-01-01T10:00:00Z" };
  expect(datosArticulo({ articulo, idioma: "en", url: "https://vennett.app/en/blog/leccion" })).toEqual({
    "@context": "https://schema.org", "@type": "BlogPosting", headline: "Lesson", description: "Summary",
    datePublished: articulo.publicado_en, inLanguage: "en", mainEntityOfPage: "https://vennett.app/en/blog/leccion",
    wordCount: 401,
    image: "https://vennett.app/en/blog/leccion/imagen",
    author: { "@type": "Person", name: "Manuel Llao", url: "https://vennett.app/en/about-us",
      sameAs: ["https://x.com/maanufr_", "https://www.linkedin.com/in/manuel-llao-freire-a10b69278"] },
    publisher: { "@type": "Organization", name: "Vennett", url: "https://vennett.app",
      logo: { "@type": "ImageObject", url: "https://vennett.app/icon-512.png" } },
  });
});

it("escapa todos los signos menor que sin alterar los datos del JSON-LD", () => {
  const datos = { headline: "</script><script>alert(1)</script>", description: "a < b" };
  const json = escaparJsonLd(datos);
  expect(json).not.toContain("<");
  expect(json).toContain("\\u003c/script>");
  expect(JSON.parse(json)).toEqual(datos);
});

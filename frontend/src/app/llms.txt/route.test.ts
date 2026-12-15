import { beforeEach, describe, expect, it, vi } from "vitest";
import { listarPublicados } from "@/lib/blog/publico";
import { listarPublicados as listarCripticos } from "@/lib/criptico/publico";
import sitemap from "../sitemap";
import { GET } from "./route";

vi.mock("@/lib/blog/publico", () => ({ listarPublicados: vi.fn() }));
vi.mock("@/lib/criptico/publico", () => ({ listarPublicados: vi.fn() }));

beforeEach(() => {
  vi.mocked(listarPublicados).mockReset();
  vi.mocked(listarCripticos).mockReset().mockResolvedValue([]);
});

describe("GET /llms.txt", () => {
  it("cumple el formato llms.txt v2 y todos sus enlaces existen en el sitemap", async () => {
    vi.mocked(listarPublicados).mockImplementation(async (idioma) => [
      {
        slug: idioma === "es" ? "articulo-es" : "article-en",
        titulo: idioma === "es" ? "Artículo en español" : "Article in English",
        resumen: idioma === "es" ? "Resumen en español." : "Summary in English.",
        publicado_en: "2026-12-10",
        palabras: 500,
      },
    ]);

    const [respuesta, entradasSitemap] = await Promise.all([GET(), sitemap()]);
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(respuesta.headers.get("cache-control")).toContain("s-maxage=");

    const texto = await respuesta.text();
    expect(texto).toMatch(/^# Vennett\n\n> .+/);
    expect(texto).toContain("## Calculadoras");
    expect(texto).toContain("## Guías de Aprender");
    expect(texto).toContain("## Boletín");
    expect(texto).toContain("## English versions");
    expect(texto).toContain("## Optional");
    expect(texto).not.toMatch(/[—–]/);

    const urlsSitemap = new Set(entradasSitemap.map((e) => e.url));
    const enlaces = [...texto.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map((m) => m[1]);
    expect(enlaces.length).toBeGreaterThan(20);
    for (const enlace of enlaces) {
      const urlHtml = enlace.endsWith(".md") ? enlace.slice(0, -3) : enlace;
      expect(urlsSitemap.has(urlHtml), `Enlace fuera del sitemap: ${enlace}`).toBe(true);
    }
  });

  it("responde 200 aunque la API del boletín falle", async () => {
    vi.mocked(listarPublicados).mockRejectedValue(new Error("API caída"));
    const respuesta = await GET();
    expect(respuesta.status).toBe(200);
    const texto = await respuesta.text();
    expect(texto).toContain("# Vennett");
    expect(texto).toContain("## Calculadoras");
    expect(texto).not.toContain("## Boletín");
  });
});

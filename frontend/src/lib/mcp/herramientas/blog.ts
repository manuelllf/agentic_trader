import { z } from "zod";
import { rutaBlog } from "@/app/(blog)/_blog/componentes";
import { leerPublicado, listarPublicados } from "@/lib/blog/publico";
import { markdownArticulo } from "@/lib/markdown/blog";
import { traductorMarkdown } from "@/lib/markdown/traductor";
import { URL_PUBLICA } from "@/lib/sitio";
import { idiomaSchema } from "../comun";
import { conAviso } from "../descargo";
import type { DefinicionHerramienta } from "../herramienta";

const sinTildes = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

const esquemaBusqueda = z.strictObject({
  query: z.string().max(120).default("").describe('Keywords to search in the title and summary. String, max 120 characters. Default: "" (empty, matches all).'),
  lang: idiomaSchema,
  limit: z.number().int().min(1).max(10).default(5).describe("Maximum number of articles to return. Integer from 1 to 10. Default: 5."),
});

export const buscarArticulos: DefinicionHerramienta<typeof esquemaBusqueda> = {
  nombre: "search_blog_articles",
  titulo: "Search the Vennett blog",
  descripcion: "Search published Vennett blog articles by keywords in title and summary. Returns metadata plus HTML and Markdown links.",
  esquema: esquemaBusqueda,
  async ejecutar({ query, lang, limit }) {
    const palabras = sinTildes(query).split(/\s+/).filter(Boolean);
    const encontrados = (await listarPublicados(lang)).filter((a) => {
      const texto = sinTildes(`${a.titulo} ${a.resumen}`);
      return palabras.every((p) => texto.includes(p));
    });
    return {
      datos: conAviso(
        {
          total_matches: encontrados.length,
          articles: encontrados.slice(0, limit).map((a) => ({
            slug: a.slug,
            title: a.titulo,
            summary: a.resumen,
            published: a.publicado_en,
            words: a.palabras,
            url: `${URL_PUBLICA}${rutaBlog(lang, a.slug)}`,
            markdown_url: `${URL_PUBLICA}${rutaBlog(lang, a.slug)}.md`,
          })),
        },
        lang,
        `${URL_PUBLICA}${rutaBlog(lang)}`,
      ),
    };
  },
};

const esquemaArticulo = z.strictObject({
  slug: z.string().regex(/^[a-z0-9-]+$/).max(120).describe("Article slug: lowercase letters, digits and hyphens only, max 120 characters. Required. Get it from search_blog_articles."),
  lang: idiomaSchema,
});

export const leerArticulo: DefinicionHerramienta<typeof esquemaArticulo> = {
  nombre: "get_blog_article",
  titulo: "Read a Vennett blog article",
  descripcion: "Full text (Markdown) of one published Vennett blog article, by slug.",
  esquema: esquemaArticulo,
  async ejecutar({ slug, lang }) {
    const articulo = await leerPublicado(slug, lang);
    const url = `${URL_PUBLICA}${rutaBlog(lang, slug)}`;
    if (!articulo) return { datos: conAviso({ found: false, slug }, lang, url), error: true };
    const markdown = markdownArticulo({ articulo, idioma: lang, t: await traductorMarkdown(lang) });
    return {
      datos: conAviso({ found: true, slug, title: articulo.titulo, published: articulo.publicado_en, markdown }, lang, url, articulo.publicado_en),
    };
  },
};

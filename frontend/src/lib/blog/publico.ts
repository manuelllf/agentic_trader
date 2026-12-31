import { AUTOR_PUBLICO, PERFILES_PUBLICOS, URL_PUBLICA } from "@/lib/sitio";
import type { Locale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";

export type ArticuloResumen = { slug: string; titulo: string; resumen: string; publicado_en: string; palabras: number };
export type Articulo = ArticuloResumen & { cuerpo: string };
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export async function listarPublicados(idioma: Locale): Promise<ArticuloResumen[]> {
  const respuesta = await fetch(`${API_URL}/blog/articulos?idioma=${idioma}`, { next: { revalidate: 300 } });
  if (!respuesta.ok) throw new Error("Blog API unavailable");
  return respuesta.json();
}

export async function leerPublicado(slug: string, idioma: Locale): Promise<Articulo | null> {
  const respuesta = await fetch(`${API_URL}/blog/articulos/${encodeURIComponent(slug)}?idioma=${idioma}`, { next: { revalidate: 300 } });
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error("Blog API unavailable");
  return respuesta.json();
}

/** Los artículos publicados de esa lista, en el orden pedido y como mucho tres. Son secundarios: si la API falla, no salen. */
export async function articulosPorSlug(slugs: readonly string[], idioma: Locale): Promise<ArticuloResumen[]> {
  if (!slugs.length) return [];
  try {
    const publicados = new Map((await listarPublicados(idioma)).map((a) => [a.slug, a]));
    return slugs.flatMap((slug) => publicados.get(slug) ?? []).slice(0, 3);
  } catch {
    return [];
  }
}

export function datosArticulo({ articulo, idioma, url }: {
  articulo: ArticuloResumen; idioma: Locale; url: string;
}) {
  return {
    "@context": "https://schema.org", "@type": "BlogPosting",
    headline: articulo.titulo, description: articulo.resumen,
    datePublished: articulo.publicado_en,
    inLanguage: idioma, mainEntityOfPage: url,
    wordCount: articulo.palabras,
    image: `${url}/imagen`,
    author: { "@type": "Person", name: AUTOR_PUBLICO, url: urlsDeIdiomas(URL_PUBLICA, "/quienes-somos")[idioma], sameAs: PERFILES_PUBLICOS },
    publisher: { "@type": "Organization", name: "Vennett", url: URL_PUBLICA, logo: { "@type": "ImageObject", url: `${URL_PUBLICA}/icon-512.png` } },
  };
}

export function escaparJsonLd(datos: unknown): string {
  return JSON.stringify(datos).replace(/</g, "\\u003c");
}

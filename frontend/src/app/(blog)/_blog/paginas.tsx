import type { Metadata } from "next";
import { createTranslator } from "next-intl";
import { notFound } from "next/navigation";
import Link from "next/link";
import { loadMessages } from "@/i18n/messages";
import type { Locale } from "@/i18n/locale";
import { listarPublicados, leerPublicado, datosArticulo, escaparJsonLd, type Articulo } from "@/lib/blog/publico";
import type { ReactNode } from "react";
import FirmaAutor, { LineaAutor, enlacesFirma } from "@/components/FirmaAutor";
import { AUTOR_PUBLICO, LINKEDIN_AUTOR, LINK_X_AUTOR, URL_PUBLICA, tituloSeo } from "@/lib/sitio";
import { herramientasDe } from "@/lib/blog/enlaces";
import { calculadoraPorClave } from "@/app/(liga)/calculadoras/catalogo";
import { PANTALLAS, claveTexto } from "@/app/(liga)/pantallas/catalogo";
import { hrefPublico } from "@/app/(liga)/_ui/enlacesPublicos";
import Boletin from "./Boletin";
import { Cuerpo, Destacado, Fila, VolverALista, rutaBlog, type Textos } from "./componentes";

type Traductor = (clave: string, valores?: Record<string, string | number>) => string;

async function traductor(idioma: Locale): Promise<Traductor> {
  const messages = await loadMessages(idioma, "blog");
  return createTranslator({ locale: idioma, messages: { blog: messages }, namespace: "blog" }) as unknown as Traductor;
}

async function textosBlog(idioma: Locale): Promise<Textos> {
  const t = await traductor(idioma);
  const claves = ["title", "seo", "intro", "empty", "error", "previous", "next"];
  return { ...Object.fromEntries(claves.map(key => [key, t(`blog_${key}`)])), minutes: t("blog_minutes", { count: "{count}" }),
    por_autor: t("blog_por_autor", { autor: AUTOR_PUBLICO }), x: t("blog_autor_x"),
    perfiles: t("blog_autor_perfiles", { autor: AUTOR_PUBLICO }) };
}

// Con sus dos enlaces, así que no es una cadena como el resto de textos del blog.
async function firmaBlog(idioma: Locale) {
  const messages = await loadMessages(idioma, "blog");
  const t = createTranslator({ locale: idioma, messages: { blog: messages }, namespace: "blog" }) as unknown as {
    rich: (clave: string, valores: Record<string, unknown>) => ReactNode;
  };
  return t.rich("firma_articulo", { autor: AUTOR_PUBLICO, ...enlacesFirma(idioma) });
}

export async function Herramientas({ idioma, slug }: { idioma: Locale; slug: string }) {
  const { calculadoras, pantalla } = herramientasDe(slug);
  const calcs = (calculadoras ?? []).map((clave) => calculadoraPorClave(clave));
  const lista = PANTALLAS.find((p) => p.id === pantalla);
  if (!calcs.length && !lista) return null;
  const t = await traductor(idioma);
  return <nav className="blog-vecinos" aria-label={t("blog_herramientas_aria")}>
    {calcs.map((calc) => <Link key={calc.clave} prefetch={false} href={hrefPublico(calc.ruta, idioma)}><span className="blog-etiqueta">{t("blog_herramienta_calculadora")}</span><span className="blog-vecino-titulo">{t(calc.claveH1)}</span></Link>)}
    {lista && <Link prefetch={false} href={hrefPublico(`/screener/${lista.slug}`, idioma)}><span className="blog-etiqueta">{t("blog_herramienta_lista")}</span><span className="blog-vecino-titulo">{t(claveTexto(lista.id, "titulo"))}</span></Link>}
  </nav>;
}

async function Formulario({ idioma, titulo }: { idioma: Locale; titulo: "blog_newsletter_title" | "blog_newsletter_article_title" }) {
  const t = await traductor(idioma);
  return <Boletin idioma={idioma} textos={{
    titulo: t(titulo), nota: t("blog_newsletter_note"),
    correo: t("blog_newsletter_email"), boton: t("blog_newsletter_button"), revisaTitulo: t("blog_newsletter_check_title"),
    revisaTexto: t("blog_newsletter_check_text"), error: t("blog_newsletter_error"), correoInvalido: t("blog_newsletter_invalid"),
  }} />;
}

export async function metadataBlog(idioma: Locale, slug?: string): Promise<Metadata> {
  const textos = await textosBlog(idioma);
  let articulo: Articulo | null = null;
  let tieneAlternativo = true;
  if (slug) {
    const otro: Locale = idioma === "es" ? "en" : "es";
    // Si falla el artículo principal, se propaga para responder 5xx y no cachear un 200 con noindex.
    const [actual, alterno] = await Promise.all([leerPublicado(slug, idioma), leerPublicado(slug, otro).catch(() => null)]);
    articulo = actual;
    tieneAlternativo = alterno !== null;
    if (!articulo) notFound();
  }
  const title = articulo?.titulo ?? textos.seo;
  const description = articulo?.resumen ?? textos.intro;
  const url = `${URL_PUBLICA}${rutaBlog(idioma, slug)}`;
  const urlEs = `${URL_PUBLICA}${rutaBlog("es", slug)}`;
  const urlEn = `${URL_PUBLICA}${rutaBlog("en", slug)}`;
  const imagen = articulo ? `${url}/imagen` : `${URL_PUBLICA}/og-vennett-${idioma}.png`;
  return {
    title: tituloSeo(title), description,
    alternates: {
      canonical: url,
      ...(tieneAlternativo && { languages: { es: urlEs, en: urlEn, "x-default": urlEn } }),
      ...(slug && { types: { "text/markdown": `${url}.md` } }),
    },
    openGraph: {
      type: articulo ? "article" : "website",
      title, description, url, siteName: "Vennett",
      locale: idioma === "es" ? "es_ES" : "en_GB",
      ...(articulo ? { publishedTime: articulo.publicado_en } : {}),
      images: [{ url: imagen, width: 1200, height: 630 }],
    },
    twitter: { card: "summary_large_image", title, description, images: [imagen] },
  };
}

export async function Listado({ idioma }: { idioma: Locale }) {
  const textos = await textosBlog(idioma);
  const articulos = await listarPublicados(idioma);
  const [destacado, ...resto] = articulos;
  const datos = { "@context": "https://schema.org", "@type": "Blog", name: textos.title, url: `${URL_PUBLICA}${rutaBlog(idioma)}`,
    inLanguage: idioma, publisher: { "@type": "Organization", name: "Vennett", url: URL_PUBLICA } };
  return <main lang={idioma} className="blog-listado">
    <script type="application/ld+json">{escaparJsonLd(datos)}</script>
    <h1 className="blog-titulo-grande">{textos.title}</h1>
    <Formulario idioma={idioma} titulo="blog_newsletter_title" />
    {articulos.length === 0 ? <p>{textos.empty}</p> : <>
      {destacado && <Destacado articulo={destacado} idioma={idioma} textos={textos} />}
      {resto.length > 0 && <ul className="blog-lista">{resto.map(articulo => <Fila key={articulo.slug} articulo={articulo} idioma={idioma} textos={textos} />)}</ul>}
    </>}
  </main>;
}

export async function Leccion({ idioma, slug }: { idioma: Locale; slug: string }) {
  const textos = await textosBlog(idioma);
  // Los vecinos son secundarios; si falla el artículo principal se propaga para responder 5xx.
  const articulo = await leerPublicado(slug, idioma);
  if (!articulo) notFound();
  let articulos;
  try { articulos = await listarPublicados(idioma); } catch { articulos = null; }
  const indice = articulos?.findIndex(item => item.slug === slug) ?? -1;
  const anterior = indice >= 0 ? articulos?.[indice + 1] : undefined;
  const siguiente = indice > 0 ? articulos?.[indice - 1] : undefined;
  const urlArticulo = `${URL_PUBLICA}${rutaBlog(idioma, slug)}`;
  const datos = [
    datosArticulo({ articulo, idioma, url: urlArticulo }),
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: `${URL_PUBLICA}${idioma === "en" ? "/en" : "/"}` },
        { "@type": "ListItem", position: 2, name: textos.title, item: `${URL_PUBLICA}${rutaBlog(idioma)}` },
        { "@type": "ListItem", position: 3, name: articulo.titulo, item: urlArticulo },
      ],
    },
  ];
  // La fecha va dentro de la línea de autoría para que ambas se lean como un solo crédito.
  const fecha = new Intl.DateTimeFormat(idioma, { dateStyle: "long", timeZone: "Europe/Madrid" }).format(new Date(articulo.publicado_en));
  const minutos = textos.minutes.replace("{count}", String(Math.max(1, Math.round(articulo.palabras / 200))));
  const prefijo = textos.por_autor.endsWith(AUTOR_PUBLICO) ? textos.por_autor.slice(0, -AUTOR_PUBLICO.length).trimEnd() : "";
  return <main lang={idioma}><VolverALista idioma={idioma} textos={textos} />
    <article className="blog-articulo">
      <h1>{articulo.titulo}</h1>
      <LineaAutor clase="blog-autor" detalle={<><time dateTime={articulo.publicado_en}>{fecha}</time> · {minutos}</>}
        nombre={<a href={LINKEDIN_AUTOR} target="_blank" rel="me noopener noreferrer">{prefijo && <span className="firma-prefijo">{`${prefijo} `}</span>}<strong>{prefijo ? AUTOR_PUBLICO : textos.por_autor}</strong></a>}
        enlaces={<a href={LINK_X_AUTOR} target="_blank" rel="me noopener noreferrer">{textos.x}</a>} etiquetaEnlaces={textos.perfiles} />
      <p className="blog-entradilla">{articulo.resumen}</p><Cuerpo cuerpo={articulo.cuerpo} idioma={idioma} />
      {await Herramientas({ idioma, slug })}
      <FirmaAutor>{await firmaBlog(idioma)}</FirmaAutor>
      <Formulario idioma={idioma} titulo="blog_newsletter_article_title" />
      {articulos === null && <p role="alert">{textos.error}</p>}
      <nav className="blog-vecinos">
        {anterior && <Link prefetch={false} href={rutaBlog(idioma, anterior.slug)}><span className="blog-etiqueta">{textos.previous}</span><span className="blog-vecino-titulo">{anterior.titulo}</span></Link>}
        {siguiente && <Link prefetch={false} href={rutaBlog(idioma, siguiente.slug)}><span className="blog-etiqueta">{textos.next}</span><span className="blog-vecino-titulo">{siguiente.titulo}</span></Link>}
      </nav>
      <script type="application/ld+json">{escaparJsonLd(datos)}</script>
    </article></main>;
}

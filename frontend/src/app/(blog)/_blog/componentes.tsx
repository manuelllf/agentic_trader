import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Locale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { medioPropio } from "@/lib/blog/imagenes";
import type { ArticuloResumen } from "@/lib/blog/publico";

export type Textos = Record<string, string>;
export const rutaBlog = (idioma: Locale, slug?: string) => `${idioma === "en" ? "/en" : ""}/blog${slug ? `/${encodeURIComponent(slug)}` : ""}`;

// Volver a la lista desde un artículo. La cabecera y el pie son los de todo el sitio (layout).
export function VolverALista({ idioma, textos }: { idioma: Locale; textos: Textos }) {
  return <Link prefetch={false} href={rutaBlog(idioma)} className="blog-atras"><span aria-hidden="true">‹</span> {textos.title}</Link>;
}

// En las listas, solo la fecha corta; en el artículo, la fecha completa y el tiempo de lectura.
export function Fecha({ articulo, idioma, textos, corta = false }: { articulo: ArticuloResumen; idioma: Locale; textos: Textos; corta?: boolean }) {
  const opciones: Intl.DateTimeFormatOptions = corta ? { day: "numeric", month: "short" } : { dateStyle: "long" };
  const fecha = new Intl.DateTimeFormat(idioma, { ...opciones, timeZone: "Europe/Madrid" }).format(new Date(articulo.publicado_en));
  if (corta) return <time className="blog-fecha" dateTime={articulo.publicado_en}>{fecha}</time>;
  const minutos = String(Math.max(1, Math.round(articulo.palabras / 200)));
  return <p className="blog-meta"><time dateTime={articulo.publicado_en}>{fecha}</time> · {textos.minutes.replace("{count}", minutos)}</p>;
}

export function Destacado({ articulo, idioma, textos }: { articulo: ArticuloResumen; idioma: Locale; textos: Textos }) {
  const minutos = String(Math.max(1, Math.round(articulo.palabras / 200)));
  return <Link prefetch={false} className="blog-destacado" href={rutaBlog(idioma, articulo.slug)}>
    <div className="blog-destacado-cuerpo">
      <h2 className="blog-titulo">{articulo.titulo}</h2>
      <p className="blog-resumen">{articulo.resumen}</p>
      <span className="blog-destacado-meta">
        <Fecha articulo={articulo} idioma={idioma} textos={textos} corta />
        <span className="blog-lectura"> · {textos.minutes.replace("{count}", minutos)}</span>
      </span>
    </div>
    <span className="blog-destacado-media" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- imagen servida por la ruta /imagen del propio artículo */}
      <img src={`${rutaBlog(idioma, articulo.slug)}/imagen`} alt="" width={1200} height={630} decoding="async" />
    </span>
  </Link>;
}

export function Fila({ articulo, idioma, textos }: { articulo: ArticuloResumen; idioma: Locale; textos: Textos }) {
  return <li className="blog-fila"><Link prefetch={false} href={rutaBlog(idioma, articulo.slug)}>
    <h2 className="blog-titulo">{articulo.titulo}</h2>
    <p className="blog-resumen">{articulo.resumen}</p>
    <Fecha articulo={articulo} idioma={idioma} textos={textos} corta />
  </Link></li>;
}

type NodoMarkdown = { type: string; alt?: string; url?: string; value?: string; children?: NodoMarkdown[] };
// Solo se muestran los medios de nuestra carpeta (`medioPropio`); cualquier otra imagen queda en su texto alternativo.
function imagenesAjenasComoTexto() {
  return (arbol: NodoMarkdown) => {
    function recorrer(nodo: NodoMarkdown) {
      if (nodo.type === "imageReference" || (nodo.type === "image" && !medioPropio(nodo.url))) {
        nodo.type = "text";
        nodo.value = nodo.alt ?? "";
      }
      nodo.children?.forEach(recorrer);
    }
    recorrer(arbol);
  };
}

// Imagen o vídeo propios; con título, `![alt](/blog/img/a.png "pie")` lleva su pie. Todo en spans: va dentro de un párrafo.
function Medio({ src, alt, title }: { src?: string; alt?: string; title?: string }) {
  const medio = medioPropio(src);
  if (!medio) return <span>{alt}</span>;
  const pieza = medio.tipo === "video"
    ? <video src={medio.src} aria-label={alt} autoPlay muted loop playsInline controls preload="metadata" />
    // eslint-disable-next-line @next/next/no-img-element -- medios fijos de /public; el SVG animado no pasa por el optimizador
    : <img src={medio.src} alt={alt ?? ""} loading="lazy" decoding="async" />;
  return title ? <span className="blog-fig">{pieza}<span className="blog-fig-pie">{title}</span></span> : pieza;
}

// Ruta interna pedible con Link: relativa de una sola barra inicial, o absoluta del propio dominio (vennett.app o www).
// El punto tras el dominio queda fuera a propósito: vennett.app.ejemplo.com es externo.
const PROPIO = /^(?:https?:)?\/\/(?:www\.)?vennett\.app(?=[/?#]|$)/i;
// Una sola "/" al empezar y sin barras invertidas: "//x.com" es externo y "\" (o %5C) el navegador lo lee como barra.
const RELATIVA = /^\/(?!\/|\\)(?!.*(?:\\|%5c))/i;
function rutaInterna(href: string | undefined): string | null {
  if (!href) return null;
  if (RELATIVA.test(href)) return href;
  if (!PROPIO.test(href)) return null;
  try {
    const url = new URL(href.startsWith("//") ? `https:${href}` : href);
    const destino = `${url.pathname}${url.search}${url.hash}`;
    // El dominio propio puede llevar a un pathname "//x.com" (vennett.app//evil.com): eso es externo.
    return RELATIVA.test(destino) ? destino : null;
  } catch {
    return null;
  }
}

export function Cuerpo({ cuerpo, idioma = "es" }: { cuerpo: string; idioma?: Locale }) {
  return <div className="blog-markdown"><ReactMarkdown remarkPlugins={[remarkGfm, imagenesAjenasComoTexto]}
    components={{
      a: ({ href, children }) => {
        const ruta = rutaInterna(href);
        return ruta
          ? <Link prefetch={false} href={rutaEnIdioma(ruta, idioma)}>{children}</Link>
          : <a href={href} rel={href && /^(https?:)?[\\/][\\/]/i.test(href) ? "noopener noreferrer" : undefined}>{children}</a>;
      },
      img: ({ src, alt, title }) => <Medio src={typeof src === "string" ? src : undefined} alt={alt} title={title} />,
    }}
  >{cuerpo}</ReactMarkdown></div>;
}

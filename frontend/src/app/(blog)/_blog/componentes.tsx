import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Marca } from "@/app/(liga)/_ui/Marca";
import type { Locale } from "@/i18n/locale";
import { medioPropio } from "@/lib/blog/imagenes";
import type { ArticuloResumen } from "@/lib/blog/publico";
import { AvisoIdioma } from "@/components/AvisoIdioma";
import { SelectorIdioma } from "@/components/SelectorIdioma";

export type Textos = Record<string, string>;
export const rutaBlog = (idioma: Locale, slug?: string) => `${idioma === "en" ? "/en" : ""}/blog${slug ? `/${encodeURIComponent(slug)}` : ""}`;
// El enlace de idioma conserva el token del correo: cambiar de idioma no lo pierde.
export const consultaToken = (token: string | string[] | undefined) => typeof token === "string" && token ? `?token=${encodeURIComponent(token)}` : "";

// Cabecera de un artículo: volver a la lista o, en la lista, el logotipo. El idioma va en el pie.
export function Cabecera({ idioma, textos, atras = false }: { idioma: Locale; textos: Textos; atras?: boolean }) {
  return <>
    <header className="blog-header">
      {atras
        ? <Link href={rutaBlog(idioma)} className="blog-atras"><span aria-hidden="true">‹</span> {textos.title}</Link>
        : <Link href="/" className="wordmark"><Marca /></Link>}
    </header>
  </>;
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
  return <Link className="blog-destacado" href={rutaBlog(idioma, articulo.slug)}>
    <h2 className="blog-titulo">{articulo.titulo}</h2>
    <p className="blog-resumen">{articulo.resumen}</p>
    <Fecha articulo={articulo} idioma={idioma} textos={textos} corta />
  </Link>;
}

export function Fila({ articulo, idioma, textos }: { articulo: ArticuloResumen; idioma: Locale; textos: Textos }) {
  return <li className="blog-fila"><Link href={rutaBlog(idioma, articulo.slug)}>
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

export function Cuerpo({ cuerpo }: { cuerpo: string }) {
  return <div className="blog-markdown"><ReactMarkdown remarkPlugins={[remarkGfm, imagenesAjenasComoTexto]}
    components={{ a: ({ href, children }) => <a href={href} rel={href && /^(https?:)?\/\//i.test(href) ? "noopener noreferrer" : undefined}>{children}</a>,
      img: ({ src, alt, title }) => <Medio src={typeof src === "string" ? src : undefined} alt={alt} title={title} /> }}
  >{cuerpo}</ReactMarkdown></div>;
}

// Pie con lo legal y el idioma; el enlace a la liga va en el artículo, no en cada página.
export function Pie({ textos, idioma, enlaces, articulo = false }: {
  textos: Textos; idioma: Locale; enlaces: Record<Locale, string>; articulo?: boolean;
}) {
  return <footer className="blog-pie"><nav><Link href="/legal/terminos">{textos.terms}</Link><Link href="/legal/privacidad">{textos.privacy}</Link><Link href="/legal/aviso">{textos.legal}</Link></nav>
    <p>{articulo ? textos.article_disclaimer : textos.disclaimer}</p>
    <SelectorIdioma actual={idioma} enlaces={enlaces} etiqueta={textos.language_label} />
    <AvisoIdioma idioma={idioma} enlaces={enlaces} />
  </footer>;
}

import type { Metadata } from "next";
import { normalizeLocale } from "@/i18n/locale";
import { esRutaTraducible, urlsDeIdiomas } from "@/i18n/rutas";
import es from "@vennett/textos/messages/es/system.json";
import en from "@vennett/textos/messages/en/system.json";

export const AUTOR_PUBLICO = "Manuel Llao";
// Perfiles del autor visibles en la firma de los artículos y las estrategias.
export const LINKEDIN_AUTOR = "https://www.linkedin.com/in/manuel-llao-freire-a10b69278";
export const LINK_X_AUTOR = "https://x.com/maanufr_";
// Perfiles públicos del proyecto y de su autor (cuentas personales): van en los datos estructurados como `sameAs`.
export const PERFILES_PUBLICOS = [LINK_X_AUTOR, LINKEDIN_AUTOR];
export const URL_PUBLICA = "https://vennett.app";
// Día de la última revisión de la política editorial: se cambia al tocar su contenido.
export const FECHA_EDITORIAL = "2026-11-17";
// Fecha de la última tanda de cambios en las páginas fijas: la que indica el sitemap.
export const FECHA_SITIO = "2026-12-25";

const MAX_TITULO_SEO = 60;

/** Título para la etiqueta `<title>`: si pasa de 60 caracteres se corta en una palabra y termina en «…». */
export function tituloSeo(titulo: string): string {
  if (titulo.length <= MAX_TITULO_SEO) return titulo;
  const corte = titulo.slice(0, MAX_TITULO_SEO - 1);
  const ultimoEspacio = corte.lastIndexOf(" ");
  return `${(ultimoEspacio > 30 ? corte.slice(0, ultimoEspacio) : corte).replace(/[\s,;:.\-]+$/, "")}…`;
}

export function metadataCompartir({ titulo, descripcion, idioma, ruta, indexar = true, markdown = false, imagenPropia }: {
  titulo: string; descripcion: string; idioma: string; ruta: string; indexar?: boolean; markdown?: boolean;
  imagenPropia?: { ruta: string; alt: string };
}): Metadata {
  const locale = normalizeLocale(idioma) ?? "es";
  const textos = locale === "en" ? en : es;
  const imagen = {
    url: `${URL_PUBLICA}${imagenPropia?.ruta ?? `/og-vennett-${locale}.png`}`, width: 1200, height: 630,
    alt: imagenPropia?.alt ?? textos.system_imagen_compartir_alt,
  };
  // Las páginas con versión en cada idioma se anuncian entre sí y cada una es su propia canónica.
  const versiones = indexar && esRutaTraducible(ruta) ? urlsDeIdiomas(URL_PUBLICA, ruta) : null;
  const url = versiones ? versiones[locale] : `${URL_PUBLICA}${ruta}`;
  return {
    title: titulo, description: descripcion, robots: { index: indexar, follow: indexar },
    ...(versiones && { alternates: { canonical: url,
      languages: { es: versiones.es, en: versiones.en, "x-default": versiones.en },
      ...(markdown && { types: { "text/markdown": `${url}.md` } }) } }),
    openGraph: {
      title: titulo, description: descripcion, siteName: "Vennett", type: "website",
      url, locale: locale === "en" ? "en_US" : "es_ES", images: [imagen],
    },
    twitter: { card: "summary_large_image", title: titulo, description: descripcion, images: [imagen] },
  };
}

// Páginas de sesión o de paso: título propio y fuera de los buscadores, sin imagen al compartir.
export function metadataSinIndexar(titulo: string): Metadata {
  return { title: titulo, robots: { index: false, follow: false } };
}

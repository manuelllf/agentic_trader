import type { Locale } from "@/i18n/locale";
import type { Articulo } from "@/lib/blog/publico";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { AUTOR_PUBLICO, LINKEDIN_AUTOR, URL_PUBLICA } from "@/lib/sitio";
import { rutaBlog } from "@/app/(blog)/_blog/componentes";
import type { TraductorMd } from "./traductor";

export function markdownArticulo({
  articulo,
  idioma,
  t,
}: {
  articulo: Articulo;
  idioma: Locale;
  t: TraductorMd;
}): string {
  const fecha = new Intl.DateTimeFormat(idioma, {
    dateStyle: "long",
    timeZone: "Europe/Madrid",
  }).format(new Date(articulo.publicado_en));
  const minutos = Math.max(1, Math.round(articulo.palabras / 200));
  const lectura = t.t("blog_minutes", { count: minutos });
  const urlHtml = `${URL_PUBLICA}${rutaBlog(idioma, articulo.slug)}`;
  const firma = t.markup("firma_articulo", {
    autor: AUTOR_PUBLICO,
    nombre: (chunks) => `[${chunks}](${LINKEDIN_AUTOR})`,
    quienes: (chunks) => `[${chunks}](${urlsDeIdiomas(URL_PUBLICA, "/quienes-somos")[idioma]})`,
    politica: (chunks) => `[${chunks}](${urlsDeIdiomas(URL_PUBLICA, "/politica-editorial")[idioma]})`,
  });

  const lineas: string[] = [
    `# ${articulo.titulo}`,
    "",
    `${fecha} · ${lectura} · ${AUTOR_PUBLICO}`,
    "",
    articulo.resumen,
    "",
    articulo.cuerpo.trim(),
    "",
    firma,
    "",
    t.t("blog_article_disclaimer"),
    "",
    `- [${t.t("blog_title")}](${URL_PUBLICA}${rutaBlog(idioma)})`,
    "",
    `HTML: ${urlHtml}`,
  ];
  return `${lineas.join("\n")}\n`;
}

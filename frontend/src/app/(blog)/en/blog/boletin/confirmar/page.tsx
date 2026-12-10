import type { Metadata } from "next";
import { createTranslator } from "next-intl";
import Link from "next/link";
import { loadMessages } from "@/i18n/messages";
import ConfirmarBoletin from "../../../../_blog/ConfirmarBoletin";
import { AvisoIdioma } from "@/components/AvisoIdioma";
import { SelectorIdioma } from "@/components/SelectorIdioma";
import { Cabecera, consultaToken, rutaBlog } from "../../../../_blog/componentes";

async function traductor() {
  const messages = await loadMessages("en");
  return createTranslator({ locale: "en", messages: { blog: messages }, namespace: "blog" }) as unknown as (clave: string, valores?: Record<string, string | number>) => string;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await traductor();
  return { title: t("blog_confirm_title"), robots: { index: false, follow: false } };
}

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const t = await traductor();
  const consulta = consultaToken((await searchParams).token);
  return <main lang="en">
    <Cabecera idioma="en" textos={{ language_label: t("blog_language_label") }} />
    <h1>{t("blog_confirm_title")}</h1><p>{t("blog_confirm_intro")}</p>
    <ConfirmarBoletin textos={{ boton: t("blog_confirm_button"), espera: t("blog_confirm_wait"), exito: t("blog_confirm_success"),
      invalido: t("blog_confirm_invalid"), error: t("blog_newsletter_error") }} />
    <footer><Link href="/legal/privacidad" style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>{t("blog_privacy")}</Link>
      <SelectorIdioma actual="en" etiqueta={t("blog_language_label")} enlaces={{ es: `${rutaBlog("es")}/boletin/confirmar${consulta}`, en: `${rutaBlog("en")}/boletin/confirmar${consulta}` }} />
      <AvisoIdioma idioma="en" enlaces={{ es: `${rutaBlog("es")}/boletin/confirmar${consulta}`, en: `${rutaBlog("en")}/boletin/confirmar${consulta}` }} /></footer>
  </main>;
}

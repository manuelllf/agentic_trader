import { getLocale, getTranslations } from "next-intl/server";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { JsonLd, migasJsonLd } from "@/lib/jsonLd";
import { normalizeLocale } from "@/i18n/locale";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { ProveedorHojaCuenta } from "../cuenta/HojaCuenta";
import { Lateral } from "../_ui/Lateral";

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({
    titulo: `${t("league_titulo")} · Vennett`, descripcion: t("meta_liga_descripcion"), idioma, ruta: "/liga",
  });
}

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const url = `${URL_PUBLICA}${idioma === "en" ? "/en" : ""}/liga`;
  const datos = [
    migasJsonLd(idioma, [{ nombre: t("league_titulo"), ruta: "/liga" }]),
    {
      "@context": "https://schema.org", "@type": "CollectionPage", name: t("league_titulo"),
      description: t("meta_liga_descripcion"), url, inLanguage: idioma,
      isPartOf: { "@type": "WebSite", name: "Vennett", url: URL_PUBLICA },
    },
  ];
  return (
    <MensajesCliente ambito="liga">
      <JsonLd datos={datos} />
      <Lateral />
      <ProveedorHojaCuenta>{children}</ProveedorHojaCuenta>
    </MensajesCliente>
  );
}

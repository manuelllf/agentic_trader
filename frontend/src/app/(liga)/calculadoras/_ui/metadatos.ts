import type { Metadata } from "next";
import { normalizeLocale } from "@/i18n/locale";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import type { Calculadora } from "../catalogo";
import type { TraductorCalc } from "./formato";

export function urlImagenCalculadora(slug: string, idioma: string): string {
  const locale = normalizeLocale(idioma) ?? "es";
  const sufijo = locale === "en" ? "?lang=en" : "";
  return `${URL_PUBLICA}/calculadoras/${slug}/imagen${sufijo}`;
}

export function metadataCalculadora(calculadora: Calculadora, idioma: string, t: TraductorCalc): Metadata {
  const titulo = t(calculadora.claveMetaTitulo);
  const descripcion = t(calculadora.claveMetaDescripcion);
  const base = metadataCompartir({ titulo, descripcion, idioma, ruta: calculadora.ruta, markdown: true });
  const imagen = {
    url: urlImagenCalculadora(calculadora.slug, idioma),
    width: 1200,
    height: 630,
    alt: t("calc_og_alt", { titulo: t(calculadora.claveH1) }),
  };
  return {
    ...base,
    openGraph: { ...base.openGraph, images: [imagen] },
    twitter: { ...base.twitter, images: [imagen] },
  };
}

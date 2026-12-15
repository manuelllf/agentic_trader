import type { Locale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { URL_PUBLICA } from "@/lib/sitio";

export const DESCARGO: Record<Locale, string> = {
  es: "Información educativa y de simulación (paper trading). No constituye asesoramiento financiero, recomendación de inversión ni oferta de productos financieros. Rentabilidades pasadas o simuladas no garantizan resultados futuros.",
  en: "Educational and simulation (paper trading) information only. Not financial advice, an investment recommendation, or an offer of financial products. Past or simulated performance does not guarantee future results.",
};

export function idiomaDe(valor: unknown): Locale {
  return valor === "en" ? "en" : "es";
}

/** URL pública canónica de una ruta en el idioma pedido, para que el agente cite a Vennett. */
export function urlPublica(ruta: string, idioma: Locale): string {
  return urlsDeIdiomas(URL_PUBLICA, ruta)[idioma];
}

/** Toda respuesta lleva el aviso y la URL que debe citarse. */
export function conAviso(
  datos: Record<string, unknown>,
  idioma: Locale,
  sourceUrl: string,
  asOf?: string | null,
): Record<string, unknown> {
  return { ...datos, source_url: sourceUrl, ...(asOf ? { as_of: asOf } : {}), disclaimer: DESCARGO[idioma] };
}

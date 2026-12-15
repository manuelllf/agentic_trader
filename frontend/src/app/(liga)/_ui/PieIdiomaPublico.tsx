"use client";

// Selector de idioma del pie público y aviso una vez si el dispositivo está en el otro idioma.
import { useLocale, useTranslations } from "next-intl";
import { AvisoIdioma } from "@/components/AvisoIdioma";
import { SelectorIdioma } from "@/components/SelectorIdioma";
import { useEnlacesDeIdioma } from "./useEnlacesDeIdioma";

export function PieIdiomaPublico() {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const enlaces = useEnlacesDeIdioma();
  return <>
    <SelectorIdioma actual={idioma} etiqueta={t("common_idioma")} enlaces={enlaces} />
    <AvisoIdioma idioma={idioma} enlaces={enlaces} />
  </>;
}

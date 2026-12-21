import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { interesCompuesto } from "@/lib/calculos";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { calculadoraPorClave } from "../catalogo";
import { crearFormateadores } from "../_ui/formato";
import { MarcoCalculadora } from "../_ui/MarcoCalculadora";
import { metadataCalculadora } from "../_ui/metadatos";
import { CalculadoraInteres } from "./CalculadoraInteres";
import { INICIO_INTERES } from "../inicios";

const CALC = calculadoraPorClave("interes");

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCalculadora(CALC, idioma, (c, v) => t(c, v));
}

export default async function PaginaInteresCompuesto() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const fmt = crearFormateadores(idioma);
  const demo = await leerPortadaDemo(idioma);

  const inicial = interesCompuesto({
    capital: INICIO_INTERES.capital,
    aporte: INICIO_INTERES.aporte,
    tasaAnual: INICIO_INTERES.tasa / 100,
    anios: INICIO_INTERES.anios,
  });

  const ejemploResuelto = t("calc_interes_ejemplo", {
    aporte: fmt.eur.format(INICIO_INTERES.aporte),
    anios: INICIO_INTERES.anios,
    tasa: fmt.pct(INICIO_INTERES.tasa),
    final: fmt.eur.format(inicial.final),
  });

  return (
    <MarcoCalculadora
      calculadora={CALC}
      idioma={idioma}
      t={(c, v) => t(c, v)}
      ejemploResuelto={ejemploResuelto}
      nota={t("calc_interes_nota")}
      demo={demo}
    >
      <CalculadoraInteres />
    </MarcoCalculadora>
  );
}

import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { aporteNecesario } from "@/lib/calculos";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { calculadoraPorClave } from "../catalogo";
import { ComoSeCalcula } from "../_ui/ComoSeCalcula";
import { crearFormateadores } from "../_ui/formato";
import { MarcoCalculadora } from "../_ui/MarcoCalculadora";
import { PreguntasFrecuentes, preguntasDeCalculadora } from "../_ui/FaqCalculadora";
import { metadataCalculadora } from "../_ui/metadatos";
import { CalculadoraObjetivo } from "./CalculadoraObjetivo";
import { INICIO_OBJETIVO } from "../inicios";

const CALC = calculadoraPorClave("objetivo");

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCalculadora(CALC, idioma, (c, v) => t(c, v));
}

export default async function PaginaAhorroObjetivo() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const fmt = crearFormateadores(idioma);
  const demo = await leerPortadaDemo(idioma);

  const aporte = aporteNecesario({
    capital: INICIO_OBJETIVO.capital,
    tasaAnual: INICIO_OBJETIVO.tasa / 100,
    anios: INICIO_OBJETIVO.anios,
    objetivo: INICIO_OBJETIVO.objetivo,
  });

  const ejemploResuelto = t("calc_objetivo_ejemplo", {
    objetivo: fmt.eur.format(INICIO_OBJETIVO.objetivo),
    anios: INICIO_OBJETIVO.anios,
    capital: fmt.eur.format(INICIO_OBJETIVO.capital),
    tasa: fmt.pct(INICIO_OBJETIVO.tasa),
    aporte: fmt.eur.format(Math.ceil(aporte)),
  });

  const parrafosComo = [
    t.rich("calc_objetivo_como_2", { sup: (chunks) => <sup>{chunks}</sup> }),
    t("calc_objetivo_como_3"),
    t("calc_objetivo_como_4"),
  ];
  const faq = preguntasDeCalculadora(CALC.clave, (c, v) => t(c, v));

  return (
    <MarcoCalculadora
      calculadora={CALC}
      idioma={idioma}
      t={(c, v) => t(c, v)}
      ejemploResuelto={ejemploResuelto}
      nota={t("calc_objetivo_nota")}
      demo={demo}
      faq={faq}
      comoSeCalcula={
        <>
          <ComoSeCalcula
            titulo={t("calc_como_titulo")}
            textoVer={t("calc_ver")}
            textoOcultar={t("calc_ocultar")}
            parrafos={parrafosComo}
          />
          <PreguntasFrecuentes titulo={t("calc_faq_titulo")} faq={faq} />
        </>
      }
    >
      <CalculadoraObjetivo />
    </MarcoCalculadora>
  );
}

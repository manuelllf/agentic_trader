import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { comisionesFondos } from "@/lib/calculos";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { calculadoraPorClave } from "../catalogo";
import { ComoSeCalcula } from "../_ui/ComoSeCalcula";
import { crearFormateadores } from "../_ui/formato";
import { MarcoCalculadora } from "../_ui/MarcoCalculadora";
import { PreguntasFrecuentes, preguntasDeCalculadora } from "../_ui/FaqCalculadora";
import { metadataCalculadora } from "../_ui/metadatos";
import { CalculadoraComisiones } from "./CalculadoraComisiones";
import { INICIO_COMISIONES } from "../inicios";

const CALC = calculadoraPorClave("comisiones");

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCalculadora(CALC, idioma, (c, v) => t(c, v));
}

export default async function PaginaComisionesFondos() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const fmt = crearFormateadores(idioma);
  const demo = await leerPortadaDemo(idioma);

  const inicial = comisionesFondos({
    capital: INICIO_COMISIONES.capital,
    aporte: INICIO_COMISIONES.aporte,
    tasaAnual: INICIO_COMISIONES.tasa / 100,
    anios: INICIO_COMISIONES.anios,
    comisionA: INICIO_COMISIONES.comA / 100,
    comisionB: INICIO_COMISIONES.comB / 100,
  });

  const ejemploResuelto = t("calc_comisiones_ejemplo", {
    aporte: fmt.eur.format(INICIO_COMISIONES.aporte),
    anios: INICIO_COMISIONES.anios,
    tasa: fmt.pct(INICIO_COMISIONES.tasa),
    comA: fmt.pct(INICIO_COMISIONES.comA),
    comB: fmt.pct(INICIO_COMISIONES.comB),
    coste: fmt.eur.format(Math.abs(inicial.coste)),
  });

  const parrafosComo = [
    t("calc_comisiones_como_1"),
    t("calc_comisiones_como_2"),
    t("calc_comisiones_como_3"),
    t("calc_comisiones_como_4"),
  ];
  const faq = preguntasDeCalculadora(CALC.clave, (c, v) => t(c, v));

  return (
    <MarcoCalculadora
      calculadora={CALC}
      idioma={idioma}
      t={(c, v) => t(c, v)}
      bajada={t("calc_comisiones_bajada")}
      ejemploResuelto={ejemploResuelto}
      nota={t("calc_comisiones_nota")}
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
      <CalculadoraComisiones />
    </MarcoCalculadora>
  );
}

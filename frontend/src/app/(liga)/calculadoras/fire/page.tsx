import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { mesesHastaObjetivo, objetivoFire, tasaReal } from "@/lib/calculos";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { calculadoraPorClave } from "../catalogo";
import { ComoSeCalcula } from "../_ui/ComoSeCalcula";
import { crearFormateadores, formatearDuracion } from "../_ui/formato";
import { MarcoCalculadora } from "../_ui/MarcoCalculadora";
import { PreguntasFrecuentes, preguntasDeCalculadora } from "../_ui/FaqCalculadora";
import { metadataCalculadora } from "../_ui/metadatos";
import { CalculadoraFire } from "./CalculadoraFire";
import { INICIO_FIRE } from "../inicios";

const CALC = calculadoraPorClave("fire");

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCalculadora(CALC, idioma, (c, v) => t(c, v));
}

export default async function PaginaFire() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const fmt = crearFormateadores(idioma);
  const demo = await leerPortadaDemo(idioma);
  const traductor = (c: string, v?: Record<string, string | number>) => t(c, v);

  const objetivo = objetivoFire({ gastoMensual: INICIO_FIRE.gasto, retirada: INICIO_FIRE.retirada / 100 });
  const real = tasaReal(INICIO_FIRE.tasa / 100, INICIO_FIRE.inflacion / 100);
  const meses = mesesHastaObjetivo({
    capital: INICIO_FIRE.capital,
    aporte: INICIO_FIRE.aporte,
    tasaAnual: real,
    objetivo,
  });

  const tiempo =
    meses === null ? t("calc_fire_nunca") : meses === 0 ? t("calc_fire_ya") : formatearDuracion(meses, traductor);

  const ejemploResuelto = t("calc_fire_ejemplo", {
    gasto: fmt.eur.format(INICIO_FIRE.gasto),
    retirada: fmt.pct(INICIO_FIRE.retirada),
    objetivo: fmt.eur.format(objetivo),
    capital: fmt.eur.format(INICIO_FIRE.capital),
    aporte: fmt.eur.format(INICIO_FIRE.aporte),
    tasa: fmt.pct(INICIO_FIRE.tasa),
    tiempo,
  });

  const hoy = new Date();
  const parrafosComo = [
    t("calc_fire_como_1"),
    t("calc_fire_como_2"),
    t("calc_fire_como_3"),
    t("calc_fire_como_4"),
  ];
  const faq = preguntasDeCalculadora(CALC.clave, traductor);

  return (
    <MarcoCalculadora
      calculadora={CALC}
      idioma={idioma}
      t={traductor}
      ejemploResuelto={ejemploResuelto}
      nota={t("calc_fire_nota")}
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
      <CalculadoraFire anioBase={hoy.getUTCFullYear()} mesBase={hoy.getUTCMonth()} />
    </MarcoCalculadora>
  );
}

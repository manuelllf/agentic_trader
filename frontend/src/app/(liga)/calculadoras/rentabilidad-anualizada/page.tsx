import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { rentabilidadAnualizada, tasaReal } from "@/lib/calculos";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { calculadoraPorClave } from "../catalogo";
import { ComoSeCalcula } from "../_ui/ComoSeCalcula";
import { crearFormateadores } from "../_ui/formato";
import { MarcoCalculadora } from "../_ui/MarcoCalculadora";
import { PreguntasFrecuentes, preguntasDeCalculadora } from "../_ui/FaqCalculadora";
import { metadataCalculadora } from "../_ui/metadatos";
import { CalculadoraRentabilidad } from "./CalculadoraRentabilidad";
import { INICIO_RENTABILIDAD } from "../inicios";

const CALC = calculadoraPorClave("rentabilidad");

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCalculadora(CALC, idioma, (c, v) => t(c, v));
}

export default async function PaginaRentabilidadAnualizada() {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const idioma = normalizeLocale(locale) ?? "es";
  const fmt = crearFormateadores(idioma);
  const demo = await leerPortadaDemo(idioma);

  const anual = rentabilidadAnualizada({
    inicial: INICIO_RENTABILIDAD.inicial,
    final: INICIO_RENTABILIDAD.final,
    anios: INICIO_RENTABILIDAD.anios,
  });
  const real = tasaReal(anual, INICIO_RENTABILIDAD.inflacion / 100);
  const signoPct = (x: number) => `${x > 0 ? "+" : ""}${fmt.pct(x * 100)}`;

  const ejemploResuelto = t("calc_rentabilidad_ejemplo", {
    inicial: fmt.eur.format(INICIO_RENTABILIDAD.inicial),
    final: fmt.eur.format(INICIO_RENTABILIDAD.final),
    anios: INICIO_RENTABILIDAD.anios,
    aniosFmt: fmt.num.format(INICIO_RENTABILIDAD.anios),
    anual: signoPct(anual),
    real: signoPct(real),
    inflacion: fmt.pct(INICIO_RENTABILIDAD.inflacion),
  });

  const parrafosComo = [
    t.rich("calc_rentabilidad_como_1", { sup: (chunks) => <sup>{chunks}</sup> }),
    t("calc_rentabilidad_como_2"),
    t("calc_rentabilidad_como_3"),
  ];
  const faq = preguntasDeCalculadora(CALC.clave, (c, v) => t(c, v));

  return (
    <MarcoCalculadora
      calculadora={CALC}
      idioma={idioma}
      t={(c, v) => t(c, v)}
      bajada={t("calc_rentabilidad_bajada")}
      ejemploResuelto={ejemploResuelto}
      nota={t("calc_rentabilidad_nota")}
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
      <CalculadoraRentabilidad />
    </MarcoCalculadora>
  );
}

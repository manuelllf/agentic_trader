import { getLocale, getTranslations } from "next-intl/server";
import Link from "@/components/Enlace";
import { normalizeLocale } from "@/i18n/locale";
import { interesCompuesto } from "@/lib/calculos";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { calculadoraPorClave } from "../catalogo";
import { crearFormateadores } from "../_ui/formato";
import { IconoLibro } from "../_ui/IconosCalc";
import { MarcoCalculadora } from "../_ui/MarcoCalculadora";
import { metadataCalculadora } from "../_ui/metadatos";
import { CalculadoraInteres } from "./CalculadoraInteres";
import { INICIO_INTERES } from "../inicios";

const CALC = calculadoraPorClave("interes");

const FAQ_CLAVES = [
  ["calc_interes_faq1_q", "calc_interes_faq1_d"],
  ["calc_interes_faq2_q", "calc_interes_faq2_d"],
  ["calc_interes_faq3_q", "calc_interes_faq3_d"],
] as const;

const FEATURE_CLAVES = [
  "calc_interes_feature_1",
  "calc_interes_feature_2",
  "calc_interes_feature_3",
  "calc_interes_feature_4",
  "calc_interes_feature_5",
] as const;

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

  const faq = FAQ_CLAVES.map(([q, d]) => ({ titulo: t(q), texto: t(d) }));
  const featureList = FEATURE_CLAVES.map((c) => t(c));

  return (
    <MarcoCalculadora
      calculadora={CALC}
      idioma={idioma}
      t={(c, v) => t(c, v)}
      ejemploResuelto={ejemploResuelto}
      nota={t("calc_interes_nota")}
      demo={demo}
      faq={faq}
      featureList={featureList}
      comoSeCalcula={
        <>
          <section className="calc-faq" aria-label={t("calc_interes_faq_titulo")}>
            <h2>{t("calc_interes_faq_titulo")}</h2>
            {faq.map((p) => (
              <div key={p.titulo} className="calc-faq-item">
                <h3>{p.titulo}</h3>
                <p>{p.texto}</p>
              </div>
            ))}
          </section>
          <div className="calc-guia">
            <Link className="calc-tarjeta" href="/aprender/que-es-el-interes-compuesto">
              <span className="calc-tile">
                <IconoLibro />
              </span>
              <h3>{t("calc_interes_guia_t")}</h3>
              <p>{t("calc_interes_guia_d")}</p>
              <span className="calc-enlace-texto">{t("calc_interes_guia_enlace")}</span>
            </Link>
          </div>
        </>
      }
    >
      <CalculadoraInteres />
    </MarcoCalculadora>
  );
}
